import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../config';
import { handleFirestoreError, OperationType } from '../errorHandler';
import { generateSafeId, sanitizeText, stripUndefinedDeep } from '../../validation/schemas';
import {
  mapLegacyCategoryToOfficial,
  normalizeServiceCategories,
  normalizeVerificationCodeId,
} from '../../documentLabels';
import {
  assertTemplateHasNoForbiddenVariables,
  buildImmutableRenderedSnapshot,
  buildResolvedVariableMap,
  createDefaultFolioConfig,
  createDefaultTemplateConfig,
  normalizeTemplatePages,
} from '../../documentUtils/documentRenderer';
import {
  buildDocumentNumberLookupKey,
  createDefaultDateConfig,
  createDefaultDocumentNumberConfig,
  createDefaultValidityConfig,
  normalizeDateConfig,
  normalizeDocumentNumberConfig,
  normalizeDocumentValidityConfig,
  normalizeIdentificationMode,
  serviceUsesDocumentNumber,
  serviceUsesFolio,
  validateDocumentNumberString,
} from '../../documentUtils/documentFormats';
import { deriveVisibilityScopeFromLocations } from '../../../components/institutional/TargetLocationPicker';
import {
  buildAuditLogEntry,
  isIssuingResourceCurrentlyUsable,
} from './centroFirmasHelperBridge';
import { writeAuditLog } from './adminService';
import {
  triggerAutomaticStatusForEvent,
  type AutomaticStatusExecutionResult,
} from './statusesService';
import {
  createDefaultServiceInstitutionalEffects,
  normalizeServiceInstitutionalEffects,
} from '../../statusRules';
import { normalizeInstitutionalBrandName } from '../../portalTheme';
import type {
  AccountCategory,
  DocServiceStatus,
  DocumentAccessTier,
  DocumentCategory,
  DocumentDateConfig,
  DocumentDateFormatPreset,
  DocumentEmissionRules,
  DocumentFolioConfig,
  DocumentIdentificationMode,
  DocumentNumberConfig,
  DocumentRecord,
  DocumentServiceInstitutionalEffects,
  DocumentServicePermissions,
  DocumentServiceRecord,
  DocumentStatusHistoryEntry,
  DocumentTemplateConfig,
  DocumentValidityConfig,
  DocumentValidityMode,
  DynamicFormField,
  DynamicFormSection,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  OfficialDocumentCategory,
  TargetLocationEntry,
} from '../../../types/portal';

function toMillis(ts: { toMillis?: () => number } | null | undefined): number {
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

async function getIdTokenOrThrow(): Promise<string> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Se requiere una sesión autenticada.');
  }
  return current.getIdToken();
}

export const DOC_SERVICE_STATUS_LABELS: Record<DocServiceStatus, string> = {
  created: 'Creado (pendiente de configuración)',
  configured: 'Configurado (sin habilitar)',
  enabled: 'Habilitado (uso interno / manual)',
  published: 'Publicado',
  disabled: 'Deshabilitado',
  archived: 'Archivado',
};

export const DOC_EMISSION_MODE_LABELS = {
  manual: 'Emisión manual por operador autorizado',
  automatic: 'Emisión automática',
  immediate_after_approval: 'Emisión inmediata tras aprobación',
  semi_automatic: 'Emisión semiautomática con revisión previa',
} as const;

export function createDefaultEmissionRules(): DocumentEmissionRules {
  return {
    allowedModes: ['manual'],
    requiresPriorRequest: true,
    requiresReview: true,
    requiresApproval: true,
    allowedEmitterCategories: ['master_admin', 'governmental_admin'],
    allowedApproverCategories: ['master_admin', 'governmental_admin'],
    allowedAnnullerCategories: ['master_admin'],
    allowedReissuerCategories: ['master_admin', 'governmental_admin'],
    defaultAccessTier: 'private_owner',
    folioPrefix: 'UNX-DOC',
  };
}

export function createDefaultServicePermissions(): DocumentServicePermissions {
  return {
    allowManualByAdminUids: [],
    allowApproverAdminUids: [],
    allowAnnullerAdminUids: [],
    allowReissuerAdminUids: [],
    allowedApplicantCategories: [],
    publicVisibilityNote: '',
  };
}

function normalizeDocumentServiceBrand(svc: DocumentServiceRecord): DocumentServiceRecord {
  return {
    ...svc,
    name: normalizeInstitutionalBrandName(svc.name) || svc.name,
    shortDescription:
      normalizeInstitutionalBrandName(svc.shortDescription) || svc.shortDescription,
    eyebrow: normalizeInstitutionalBrandName(svc.eyebrow) || svc.eyebrow,
    generalRules: normalizeInstitutionalBrandName(svc.generalRules) || svc.generalRules,
    issuerEntityName:
      normalizeInstitutionalBrandName(svc.issuerEntityName) || svc.issuerEntityName,
  };
}

export async function fetchAllDocumentServices(): Promise<DocumentServiceRecord[]> {
  const path = 'documentServices';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => normalizeDocumentServiceBrand(d.data() as DocumentServiceRecord))
      .sort((a, b) => a.orderIndex - b.orderIndex || toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublishedPublicDocumentServices(): Promise<DocumentServiceRecord[]> {
  const path = 'documentServices';
  try {
    const q = query(
      collection(db, path),
      where('status', '==', 'published'),
      where('visibilityScope', '==', 'public'),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => normalizeDocumentServiceBrand(d.data() as DocumentServiceRecord))
      .sort((a, b) => a.orderIndex - b.orderIndex);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMemberVisibleDocumentServices(): Promise<DocumentServiceRecord[]> {
  const path = 'documentServices';
  try {
    const q = query(
      collection(db, path),
      where('status', '==', 'published'),
      where('visibilityScope', 'in', ['public', 'member_only']),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => normalizeDocumentServiceBrand(d.data() as DocumentServiceRecord))
      .sort((a, b) => a.orderIndex - b.orderIndex);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Crea un servicio documental inicial en estado `created` sin publicarlo ni habilitarlo automáticamente.
 */
export async function createDocumentServiceShell(input: {
  name: string;
  code: string;
  category?: DocumentCategory;
  categories?: OfficialDocumentCategory[];
  shortDescription: string;
  eyebrow: string;
  ctaLabel: string;
  locations: TargetLocationEntry[];
  allowedAccountCategories: AccountCategory[];
  folioPrefix?: string;
  actorUid: string;
  actorEmail: string;
}): Promise<DocumentServiceRecord> {
  const serviceId = generateSafeId('dsvc');
  const visibilityScope = deriveVisibilityScopeFromLocations(input.locations);

  const cleanCategories: OfficialDocumentCategory[] =
    Array.isArray(input.categories) && input.categories.length > 0
      ? Array.from(new Set(input.categories)).slice(0, 7)
      : (() => {
          const mapped = mapLegacyCategoryToOfficial(input.category);
          return mapped ? [mapped] : ['civil'];
        })();

  const primaryCategory: DocumentCategory =
    cleanCategories[0] || input.category || 'civil';
  const cleanCode = sanitizeText(input.code, 48).toUpperCase();
  const initialPrefix = (input.folioPrefix || cleanCode || 'UNX-DOC')
    .trim()
    .toUpperCase()
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .slice(0, 24);

  const defaultEmission = createDefaultEmissionRules();
  defaultEmission.folioPrefix = initialPrefix;

  const payload = {
    serviceId,
    code: cleanCode,
    name: sanitizeText(input.name, 180),
    category: primaryCategory,
    categories: cleanCategories,
    needsCategoryReview: false,
    shortDescription: sanitizeText(input.shortDescription, 1200),
    eyebrow: sanitizeText(input.eyebrow || 'Servicio documental', 80),
    ctaLabel: sanitizeText(input.ctaLabel || 'Solicitar documento', 100),
    visibilityScope,
    locations: input.locations.slice(0, 20),
    allowedAccountCategories: input.allowedAccountCategories.slice(0, 10),
    requiredStatusIds: [] as string[],
    status: 'created' as const,
    generalRules: '',
    issuerEntityId: '',
    issuerEntityName: '',
    issuerAuthorityId: '',
    issuerAuthorityName: '',
    issuerAuthorityTitle: '',
    requiresForm: false,
    formFields: [] as DynamicFormField[],
    formSections: [] as DynamicFormSection[],
    identificationMode: 'folio_only' as DocumentIdentificationMode,
    folioConfig: createDefaultFolioConfig(initialPrefix),
    documentNumberConfig: createDefaultDocumentNumberConfig('U'),
    dateConfig: createDefaultDateConfig(),
    validityConfig: createDefaultValidityConfig(),
    templateConfig: createDefaultTemplateConfig(input.name),
    emissionConfig: defaultEmission,
    servicePermissions: createDefaultServicePermissions(),
    institutionalEffects: createDefaultServiceInstitutionalEffects(),
    orderIndex: 50,
    createdByUid: input.actorUid,
    updatedByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `documentServices/${serviceId}`;
  try {
    await setDoc(doc(db, 'documentServices', serviceId), stripUndefinedDeep(payload));
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'create_doc_service_shell',
      module: 'documents',
      targetCollection: 'documentServices',
      targetId: serviceId,
      summary: `Servicio documental "${payload.name}" (${payload.code}) creado en estado inicial "creado".`,
    });
    return { ...payload, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function saveDocumentServiceConfig(
  service: DocumentServiceRecord,
  patch: Partial<Omit<DocumentServiceRecord, 'serviceId' | 'createdByUid' | 'createdAt'>>,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const nextTemplate: DocumentTemplateConfig =
    patch.templateConfig || service.templateConfig;
  assertTemplateHasNoForbiddenVariables(nextTemplate);

  const nextLocations = patch.locations ?? service.locations;
  const nextVisibilityScope = deriveVisibilityScopeFromLocations(nextLocations);
  const nextStatus = patch.status ?? service.status;

  if (
    (nextStatus === 'enabled' || nextStatus === 'published') &&
    (!((patch.issuerEntityId ?? service.issuerEntityId).trim()) ||
      !((patch.issuerAuthorityId ?? service.issuerAuthorityId).trim()))
  ) {
    throw new Error(
      'Antes de habilitar o publicar el servicio debe seleccionar una entidad emisora y una autoridad emisora activas del Centro de Firmas y Sellos.',
    );
  }

  const nextEmission: DocumentEmissionRules =
    patch.emissionConfig ?? service.emissionConfig;
  if (nextEmission.defaultAccessTier === 'public') {
    throw new Error(
      'Por privacidad institucional, un servicio documental no puede configurarse con acceso público abierto por defecto.',
    );
  }

  const nextCategories: OfficialDocumentCategory[] = Array.isArray(patch.categories)
    ? Array.from(new Set(patch.categories)).slice(0, 7)
    : Array.isArray(service.categories) && service.categories.length > 0
      ? service.categories
      : (() => {
          const mapped = mapLegacyCategoryToOfficial(patch.category ?? service.category);
          return mapped ? [mapped] : [];
        })();

  const primaryCategory: DocumentCategory =
    nextCategories[0] || patch.category || service.category;

  const nextFolioConfig: DocumentFolioConfig = {
    ...createDefaultFolioConfig(nextEmission.folioPrefix || service.code || 'UNX-DOC'),
    ...(service.folioConfig || {}),
    ...(patch.folioConfig || {}),
  };
  nextEmission.folioPrefix = nextFolioConfig.prefix;

  const nextIdentificationMode = normalizeIdentificationMode(
    patch.identificationMode ?? service.identificationMode,
  );
  const nextDocNumConfig: DocumentNumberConfig = normalizeDocumentNumberConfig(
    {
      ...(service.documentNumberConfig || {}),
      ...(patch.documentNumberConfig || {}),
    },
    'U',
  );
  const nextDateConfig: DocumentDateConfig = normalizeDateConfig({
    ...(service.dateConfig || {}),
    ...(patch.dateConfig || {}),
  });
  const nextValidityConfig: DocumentValidityConfig = normalizeDocumentValidityConfig({
    ...(service.validityConfig || {}),
    ...(patch.validityConfig || {}),
  });

  const normalizedPages = normalizeTemplatePages(nextTemplate);
  const templateToSave: DocumentTemplateConfig = {
    ...nextTemplate,
    pages: normalizedPages,
    elements: normalizedPages[0]?.elements || nextTemplate.elements || [],
    pageOrientation: normalizedPages[0]?.pageOrientation || nextTemplate.pageOrientation,
    widthMm: normalizedPages[0]?.widthMm || nextTemplate.widthMm,
    heightMm: normalizedPages[0]?.heightMm || nextTemplate.heightMm,
    backgroundColor: normalizedPages[0]?.backgroundColor || nextTemplate.backgroundColor,
    backgroundUrl: normalizedPages[0]?.backgroundUrl || nextTemplate.backgroundUrl,
  };

  let validatedEffects: DocumentServiceInstitutionalEffects | undefined;
  const shouldValidateEffects = patch.institutionalEffects !== undefined;
  const candidateEffects = shouldValidateEffects
    ? normalizeServiceInstitutionalEffects(patch.institutionalEffects)
    : undefined;
  const existingEffects = normalizeServiceInstitutionalEffects(service.institutionalEffects);
  const effectsChanged =
    Boolean(candidateEffects) &&
    JSON.stringify(candidateEffects) !== JSON.stringify(existingEffects);

  const token = await getIdTokenOrThrow();
  const valRes = await fetch('/api/documents/validate-service-config', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      serviceId: service.serviceId,
      identificationMode: nextIdentificationMode,
      documentNumberConfig: nextDocNumConfig,
      dateConfig: nextDateConfig,
      validityConfig: nextValidityConfig,
      ...(shouldValidateEffects &&
      (effectsChanged || candidateEffects?.mode === 'grant_statuses')
        ? { institutionalEffects: candidateEffects }
        : {}),
    }),
  });
  if (!valRes.ok) {
    const err = (await valRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      err.error ||
        'El servidor rechazó la configuración del servicio documental.',
    );
  }
  const valJson = (await valRes.json()) as {
    institutionalEffects?: DocumentServiceInstitutionalEffects;
    identificationMode?: DocumentIdentificationMode;
    documentNumberConfig?: DocumentNumberConfig;
    dateConfig?: DocumentDateConfig;
    validityConfig?: DocumentValidityConfig;
  };
  if (shouldValidateEffects) {
    validatedEffects = valJson.institutionalEffects ?? candidateEffects;
  }

  const finalIdMode = valJson.identificationMode ?? nextIdentificationMode;
  const finalDocNumConfig = valJson.documentNumberConfig ?? nextDocNumConfig;
  const finalDateConfig = valJson.dateConfig ?? nextDateConfig;
  const finalValidityConfig = valJson.validityConfig ?? nextValidityConfig;

  const path = `documentServices/${service.serviceId}`;
  try {
    await updateDoc(
      doc(db, 'documentServices', service.serviceId),
      stripUndefinedDeep({
        code: sanitizeText(patch.code ?? service.code, 48).toUpperCase(),
        name: sanitizeText(patch.name ?? service.name, 180),
        category: primaryCategory,
        categories: nextCategories,
        needsCategoryReview:
          patch.needsCategoryReview !== undefined
            ? patch.needsCategoryReview
            : nextCategories.length === 0,
        shortDescription: sanitizeText(
          patch.shortDescription ?? service.shortDescription,
          1200,
        ),
        eyebrow: sanitizeText(patch.eyebrow ?? service.eyebrow, 80),
        ctaLabel: sanitizeText(patch.ctaLabel ?? service.ctaLabel, 100),
        visibilityScope: nextVisibilityScope,
        locations: nextLocations.slice(0, 20),
        allowedAccountCategories: (
          patch.allowedAccountCategories ?? service.allowedAccountCategories
        ).slice(0, 10),
        requiredStatusIds: Array.from(
          new Set(
            (patch.requiredStatusIds ?? service.requiredStatusIds ?? [])
              .map((id) => sanitizeText(id, 128))
              .filter(Boolean),
          ),
        ).slice(0, 15),
        status: nextStatus,
        generalRules: sanitizeText(patch.generalRules ?? service.generalRules, 2000),
        issuerEntityId: sanitizeText(patch.issuerEntityId ?? service.issuerEntityId, 128),
        issuerEntityName: sanitizeText(
          patch.issuerEntityName ?? service.issuerEntityName,
          180,
        ),
        issuerAuthorityId: sanitizeText(
          patch.issuerAuthorityId ?? service.issuerAuthorityId,
          128,
        ),
        issuerAuthorityName: sanitizeText(
          patch.issuerAuthorityName ?? service.issuerAuthorityName,
          180,
        ),
        issuerAuthorityTitle: sanitizeText(
          patch.issuerAuthorityTitle ?? service.issuerAuthorityTitle,
          160,
        ),
        requiresForm: patch.requiresForm ?? service.requiresForm,
        formFields: (patch.formFields ?? service.formFields).slice(0, 40),
        formSections: (patch.formSections ?? service.formSections ?? []).slice(0, 20),
        identificationMode: finalIdMode,
        folioConfig: nextFolioConfig,
        documentNumberConfig: finalDocNumConfig,
        dateConfig: finalDateConfig,
        validityConfig: finalValidityConfig,
        templateConfig: templateToSave,
        emissionConfig: nextEmission,
        ...(validatedEffects !== undefined
          ? { institutionalEffects: validatedEffects }
          : {}),
        servicePermissions: patch.servicePermissions ?? service.servicePermissions,
        ...(nextStatus === 'archived'
          ? {
              archivedAtISO:
                patch.archivedAtISO ||
                service.archivedAtISO ||
                new Date().toISOString(),
              archivedByUid: patch.archivedByUid || service.archivedByUid || actorUid,
            }
          : {}),
        orderIndex: patch.orderIndex ?? service.orderIndex,
        updatedByUid: actorUid,
        updatedAt: serverTimestamp(),
      }),
    );

    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'update_doc_service_config',
      module: 'documents',
      targetCollection: 'documentServices',
      targetId: service.serviceId,
      summary: `Configuración del servicio "${patch.name ?? service.name}" guardada (estado: ${nextStatus}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function transitionDocumentServiceStatus(
  service: DocumentServiceRecord,
  nextStatus: DocServiceStatus,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  if (
    (nextStatus === 'enabled' || nextStatus === 'published') &&
    (!service.issuerEntityId.trim() || !service.issuerAuthorityId.trim())
  ) {
    throw new Error(
      'Antes de habilitar o publicar este servicio debe configurar una entidad y autoridad emisora activas en Configuracion General.',
    );
  }

  if (nextStatus === 'enabled' || nextStatus === 'published') {
    const [entitySnap, authSnap] = await Promise.all([
      getDoc(doc(db, 'issuingActors', service.issuerEntityId)).catch(() => null),
      getDoc(doc(db, 'issuingActors', service.issuerAuthorityId)).catch(() => null),
    ]);
    if (!entitySnap?.exists() || entitySnap.data()?.status !== 'active') {
      throw new Error(
        'La entidad emisora asignada no existe o no se encuentra activa en el Centro de Firmas y Sellos.',
      );
    }
    if (!authSnap?.exists() || authSnap.data()?.status !== 'active') {
      throw new Error(
        'La autoridad emisora asignada no existe o no se encuentra activa en el Centro de Firmas y Sellos.',
      );
    }
  }

  const nowISO = new Date().toISOString();
  const path = `documentServices/${service.serviceId}`;
  try {
    await updateDoc(doc(db, 'documentServices', service.serviceId), {
      status: nextStatus,
      ...(nextStatus === 'archived'
        ? { archivedAtISO: nowISO, archivedByUid: actorUid }
        : {}),
      updatedByUid: actorUid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: `doc_service_${nextStatus}`,
      module: 'documents',
      targetCollection: 'documentServices',
      targetId: service.serviceId,
      summary: `Servicio documental "${service.name}" (${service.code}) cambió a estado: ${DOC_SERVICE_STATUS_LABELS[nextStatus]}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function validateServiceDeletionOnServer(serviceId: string): Promise<{
  canDelete: boolean;
  reason: string;
  counts: {
    hasDocuments: boolean;
    hasApplications: boolean;
    issuedCounter: number;
    issuedDocNumberCounter?: number;
  };
}> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/documents/validate-service-delete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ serviceId }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      err.error || 'No fue posible validar en el servidor la eliminación del servicio.',
    );
  }
  return (await res.json()) as {
    canDelete: boolean;
    reason: string;
    counts: {
      hasDocuments: boolean;
      hasApplications: boolean;
      issuedCounter: number;
      issuedDocNumberCounter?: number;
    };
  };
}

export async function deleteDocumentServiceSafe(
  service: DocumentServiceRecord,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  if (service.status === 'published') {
    throw new Error(
      'Retire la publicación del servicio antes de intentar eliminarlo o archivarlo.',
    );
  }
  const validation = await validateServiceDeletionOnServer(service.serviceId);
  if (!validation.canDelete) {
    throw new Error(validation.reason);
  }

  const path = `documentServices/${service.serviceId}`;
  try {
    await deleteDoc(doc(db, 'documentServices', service.serviceId));
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'delete_doc_service',
      module: 'documents',
      targetCollection: 'documentServices',
      targetId: service.serviceId,
      summary: `Servicio documental "${service.name}" (${service.code}) eliminado permanentemente sin historial asociado.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function allocateNextFolioFromServer(
  serviceId: string,
  allowForReissue = false,
  specificExpirationDate?: string,
): Promise<{
  identificationMode: DocumentIdentificationMode;
  folio: string;
  documentNumber: string;
  sequenceNumber: number;
  docNumberSequenceNumber: number;
  year: number;
  serverIssueDate: string;
  serverIssuedAtISO: string;
  expiresAtISO: string;
  validityMode: DocumentValidityMode;
  validitySummary: string;
}> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/documents/next-folio', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ serviceId, allowForReissue, specificExpirationDate }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      err.error ||
        'No fue posible asignar el siguiente identificador oficial consecutivo del servicio.',
    );
  }
  return (await res.json()) as {
    identificationMode: DocumentIdentificationMode;
    folio: string;
    documentNumber: string;
    sequenceNumber: number;
    docNumberSequenceNumber: number;
    year: number;
    serverIssueDate: string;
    serverIssuedAtISO: string;
    expiresAtISO: string;
    validityMode: DocumentValidityMode;
    validitySummary: string;
  };
}

export async function checkIdentifierAvailabilityFromServer(input: {
  folio?: string;
  documentNumber?: string;
  excludeDocId?: string;
}): Promise<{ available: boolean; reason?: string }> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/documents/check-identifier-availability', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      folio: (input.folio || '').trim(),
      documentNumber: (input.documentNumber || '').trim(),
      excludeDocId: (input.excludeDocId || '').trim(),
    }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      err.error || 'No fue posible validar la disponibilidad del identificador en el servidor.',
    );
  }
  return (await res.json()) as { available: boolean; reason?: string };
}

export async function issueDocumentFromService(input: {
  service: DocumentServiceRecord;
  folio?: string;
  documentNumber?: string;
  recipientFullName: string;
  recipientUid?: string;
  recipientReference?: string;
  recipientContactEmail?: string;
  issueDate: string;
  specificExpirationDate?: string;
  accessTierOverride?: DocumentAccessTier;
  folioOverridden?: boolean;
  documentNumberOverridden?: boolean;
  folioOverrideReason?: string;
  formValues: Record<string, string | boolean>;
  signatures: GraphicSignatureRecord[];
  seals: InstitutionalSealRecord[];
  operation: 'manual_issue' | 'approve_and_issue' | 'reissue';
  linkedApplicationId?: string;
  reissuedFromDocument?: DocumentRecord;
  annulOriginalOnReissue?: boolean;
  reissueReason?: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<
  DocumentRecord & { statusExecution?: AutomaticStatusExecutionResult }
> {
  assertTemplateHasNoForbiddenVariables(input.service.templateConfig);

  const effectiveAccessTier: DocumentAccessTier =
    input.accessTierOverride ||
    input.service.emissionConfig.defaultAccessTier ||
    'private_owner';
  if (effectiveAccessTier === 'public') {
    throw new Error(
      'Por privacidad y protección de datos personales, ningún documento nuevo puede emitirse con acceso público abierto.',
    );
  }

  const identificationMode = normalizeIdentificationMode(input.service.identificationMode);
  const usesFolio = serviceUsesFolio(identificationMode);
  const usesDocNum = serviceUsesDocumentNumber(identificationMode);

  const cleanFolio = usesFolio
    ? sanitizeText(input.folio || '', 64).replace(/[^a-zA-Z0-9_-]/g, '-')
    : '';
  if (usesFolio && (!cleanFolio || cleanFolio.length < 3)) {
    throw new Error('El folio debe tener al menos 3 caracteres válidos.');
  }

  let cleanDocumentNumber = '';
  if (usesDocNum) {
    const checkDocNum = validateDocumentNumberString(input.documentNumber || '');
    if (!checkDocNum.valid) {
      throw new Error(
        checkDocNum.reason || 'El número de documento no tiene un formato válido.',
      );
    }
    cleanDocumentNumber = checkDocNum.normalized;
  }

  const serviceCats = normalizeServiceCategories(input.service);
  const categoryListForCheck: DocumentCategory[] = Array.from(
    new Set<DocumentCategory>([input.service.category, ...serviceCats]),
  );

  // Validación previa en cliente de firmas y sellos elegidos en todas las páginas de la plantilla
  const signatureIds: string[] = [];
  const sealIds: string[] = [];
  const sigMap = new Map(input.signatures.map((s) => [s.signatureId, s]));
  const sealMap = new Map(input.seals.map((s) => [s.sealId, s]));
  const pages = normalizeTemplatePages(input.service.templateConfig);

  for (const page of pages) {
    for (const el of page.elements) {
      if (el.kind === 'signature' && el.resourceId) {
        const sig = sigMap.get(el.resourceId);
        if (!sig) {
          throw new Error(
            `La firma seleccionada (${el.resourceId}) no fue localizada en Centro de Firmas y Sellos.`,
          );
        }
        const usable = isIssuingResourceCurrentlyUsable(sig, categoryListForCheck);
        if (!usable.usable) {
          throw new Error(`Firma "${sig.label}" bloqueada para emisión: ${usable.reason}`);
        }
        if (!signatureIds.includes(sig.signatureId)) {
          signatureIds.push(sig.signatureId);
        }
      }
      if (el.kind === 'seal' && el.resourceId) {
        const seal = sealMap.get(el.resourceId);
        if (!seal) {
          throw new Error(
            `El sello seleccionado (${el.resourceId}) no fue localizado en Centro de Firmas y Sellos.`,
          );
        }
        const usable = isIssuingResourceCurrentlyUsable(seal, categoryListForCheck);
        if (!usable.usable) {
          throw new Error(`Sello "${seal.label}" bloqueado para emisión: ${usable.reason}`);
        }
        if (!sealIds.includes(seal.sealId)) {
          sealIds.push(seal.sealId);
        }
      }
    }
  }

  const primaryDocCategory: DocumentCategory =
    serviceCats[0] || input.service.category;

  // Validación estricta en servidor (modalidad, identificadores, fechas, vigencia, override autorizado, firmas/sellos activos)
  const token = await getIdTokenOrThrow();
  const validateRes = await fetch('/api/documents/validate-issuance', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      operation: input.operation,
      serviceId: input.service.serviceId,
      identificationMode,
      folio: cleanFolio,
      documentNumber: cleanDocumentNumber,
      title: input.service.name,
      category: primaryDocCategory,
      accessTier: effectiveAccessTier,
      issuingAuthority:
        input.service.issuerAuthorityName ||
        input.service.issuerEntityName ||
        'Ducanado Republicano Samaritano Soberano de Unifexia',
      issuerEntityId: input.service.issuerEntityId || '',
      issuerAuthorityId: input.service.issuerAuthorityId || '',
      issueDate: input.issueDate,
      specificExpirationDate: input.specificExpirationDate || '',
      folioOverridden: Boolean(input.folioOverridden),
      documentNumberOverridden: Boolean(input.documentNumberOverridden),
      overrideReason: sanitizeText(input.folioOverrideReason || '', 400),
      signatureIds,
      sealIds,
      templateSerialized: JSON.stringify(input.service.templateConfig),
    }),
  });

  if (!validateRes.ok) {
    const errBody = (await validateRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      errBody.error || 'El servidor rechazó la validación de emisión documental.',
    );
  }

  const integrity = (await validateRes.json()) as {
    identificationMode?: DocumentIdentificationMode;
    folio?: string;
    documentNumber?: string;
    sha256Checksum: string;
    verificationCode: string;
    issueDate: string;
    serverIssueDate?: string;
    validityStartDate?: string;
    expiresAtISO?: string;
    validityMode?: DocumentValidityMode;
    validitySummary?: string;
    dateFormatPreset?: DocumentDateFormatPreset;
    dateFormatPattern?: string;
    formattedIssueDate?: string;
    formattedExpirationDate?: string;
  };

  const finalMode = integrity.identificationMode || identificationMode;
  const finalFolio = serviceUsesFolio(finalMode)
    ? integrity.folio || cleanFolio
    : '';
  const finalDocNumber = serviceUsesDocumentNumber(finalMode)
    ? integrity.documentNumber || cleanDocumentNumber
    : '';
  const finalIssueDate = sanitizeText(integrity.issueDate || input.issueDate, 40);
  const finalExpiresAtISO = sanitizeText(integrity.expiresAtISO || '', 40);
  const finalValidityStartDate = sanitizeText(
    integrity.validityStartDate || finalIssueDate,
    40,
  );
  const finalDateConfig = normalizeDateConfig(input.service.dateConfig);
  const finalValidityConfig = normalizeDocumentValidityConfig(input.service.validityConfig);

  const documentId = generateSafeId('doc');
  const officeRecordId = generateSafeId('ofc');
  const logId = generateSafeId('log');
  const issuedAtISO = new Date().toISOString();
  const normalizedCode = normalizeVerificationCodeId(integrity.verificationCode);

  const resolvedVars = buildResolvedVariableMap({
    issuerEntityName: input.service.issuerEntityName,
    issuerAuthorityName: input.service.issuerAuthorityName,
    issuerAuthorityTitle: input.service.issuerAuthorityTitle,
    folio: finalFolio,
    documentNumber: finalDocNumber,
    verificationCode: integrity.verificationCode,
    issueDate: finalIssueDate,
    expiresAtISO: finalExpiresAtISO,
    validityConfig: finalValidityConfig,
    dateConfig: finalDateConfig,
    recipientFullName: input.recipientFullName,
    formValues: input.formValues,
    formFields: input.service.formFields,
  });

  const renderedSnapshot = buildImmutableRenderedSnapshot({
    templateConfig: input.service.templateConfig,
    resolvedVariables: resolvedVars,
    signatures: input.signatures,
    seals: input.seals,
    issuerEntityName: input.service.issuerEntityName,
    issuerAuthorityName: input.service.issuerAuthorityName,
    issuerAuthorityTitle: input.service.issuerAuthorityTitle,
  });

  const ownerUid = sanitizeText(input.recipientUid || '', 128);
  const deliveryStatus = ownerUid
    ? ('delivered_to_account' as const)
    : ('custodied_for_delivery' as const);

  const originType = input.reissuedFromDocument
    ? ('reissued' as const)
    : input.operation === 'approve_and_issue'
      ? ('application_approved' as const)
      : ('manual_module' as const);

  const cleanOverrideReason = sanitizeText(input.folioOverrideReason || '', 400);
  const isOverridden =
    Boolean(input.folioOverridden) ||
    Boolean(input.documentNumberOverridden) ||
    Boolean(integrity.serverIssueDate && finalIssueDate !== integrity.serverIssueDate);

  const primaryIdentifierLabel =
    finalFolio && finalDocNumber
      ? `folio ${finalFolio} y número ${finalDocNumber}`
      : finalFolio
        ? `folio ${finalFolio}`
        : `número ${finalDocNumber}`;

  const origIdentifierLabel = input.reissuedFromDocument
    ? input.reissuedFromDocument.folio || input.reissuedFromDocument.documentNumber || input.reissuedFromDocument.documentId
    : '';

  const statusNote = input.reissuedFromDocument
    ? `Reexpedición de ${origIdentifierLabel} (${primaryIdentifierLabel}): ${
        input.reissueReason || 'Actualización o reposición oficial'
      }.`
    : `Emisión oficial (${primaryIdentifierLabel}) desde servicio "${input.service.name}" por ${input.operatorName}.${
        isOverridden && cleanOverrideReason
          ? ` [Sobrescritura autorizada: ${cleanOverrideReason}]`
          : ''
      }`;

  const initialHistory: DocumentStatusHistoryEntry[] = [
    {
      status: 'active',
      reason: statusNote,
      changedByUid: input.actorUid,
      changedByName: sanitizeText(input.operatorName || input.actorEmail, 120),
      changedAtISO: issuedAtISO,
    },
  ];

  const docPayload = {
    documentId,
    folio: finalFolio,
    ...(finalDocNumber ? { documentNumber: finalDocNumber } : {}),
    identificationMode: finalMode,
    verificationCode: integrity.verificationCode,
    sha256Checksum: integrity.sha256Checksum,
    title: sanitizeText(input.service.name, 200),
    category: primaryDocCategory,
    accessTier: effectiveAccessTier,
    ownerUid,
    issuingAuthority: sanitizeText(
      input.service.issuerAuthorityName
        ? `${input.service.issuerAuthorityName} — ${input.service.issuerEntityName}`
        : input.service.issuerEntityName || 'Ducanado Republicano Samaritano Soberano de Unifexia',
      160,
    ),
    issuedByUid: input.actorUid,
    issueDate: finalIssueDate,
    validityStartDate: finalValidityStartDate,
    expiresAtISO: finalExpiresAtISO,
    validityMode: integrity.validityMode || finalValidityConfig.mode,
    validitySummary: sanitizeText(integrity.validitySummary || '', 160),
    dateFormatPreset: integrity.dateFormatPreset || finalDateConfig.preset,
    dateFormatPattern: sanitizeText(integrity.dateFormatPattern || '', 80),
    formattedIssueDate: sanitizeText(integrity.formattedIssueDate || '', 120),
    formattedExpirationDate: sanitizeText(integrity.formattedExpirationDate || '', 120),
    fileUrl: '',
    storagePath: '',
    status: 'active' as const,
    officeRecordId,
    serviceId: input.service.serviceId,
    serviceName: sanitizeText(input.service.name, 180),
    originType,
    emitterEntityId: input.service.issuerEntityId,
    emitterEntityName: sanitizeText(input.service.issuerEntityName, 180),
    emitterAuthorityId: input.service.issuerAuthorityId,
    emitterAuthorityName: sanitizeText(input.service.issuerAuthorityName, 180),
    emitterAuthorityTitle: sanitizeText(input.service.issuerAuthorityTitle, 160),
    formValues: input.formValues,
    renderedSnapshot,
    templateVersionUsed: input.service.templateConfig.templateVersion || 1,
    ...(isOverridden
      ? {
          folioOverridden: Boolean(input.folioOverridden) || (Boolean(integrity.serverIssueDate) && finalIssueDate !== integrity.serverIssueDate),
          ...(input.documentNumberOverridden ? { documentNumberOverridden: true } : {}),
          folioOverrideReason: cleanOverrideReason,
        }
      : {}),
    ...(input.reissuedFromDocument
      ? { reissuedFromDocumentId: input.reissuedFromDocument.documentId }
      : {}),
    lastStatusReason: statusNote,
    lastStatusChangedAtISO: issuedAtISO,
    lastStatusChangedByUid: input.actorUid,
    lastStatusChangedByName: sanitizeText(input.operatorName || input.actorEmail, 120),
    statusHistory: initialHistory,
    issuanceMode: ownerUid ? ('standard' as const) : ('manual_third_party' as const),
    managedByAdminUid: input.actorUid,
    issuedByOperatorName: sanitizeText(input.operatorName, 120),
    issuedByOperatorEmail: input.actorEmail.slice(0, 254),
    recipientFullName: sanitizeText(input.recipientFullName, 120),
    recipientReference: sanitizeText(input.recipientReference || '', 240),
    recipientContactEmail: sanitizeText(input.recipientContactEmail || '', 254).toLowerCase(),
    linkedApplicationId: sanitizeText(input.linkedApplicationId || '', 128),
    deliveryStatus,
    ...(ownerUid
      ? {
          deliveredToUid: ownerUid,
          deliveredToEmail: sanitizeText(input.recipientContactEmail || '', 254).toLowerCase(),
          deliveredAtISO: issuedAtISO,
          deliveredByOperatorName: sanitizeText(input.operatorName, 120),
        }
      : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const verificationPayload = {
    folio: finalFolio,
    ...(finalDocNumber ? { documentNumber: finalDocNumber } : {}),
    identificationMode: finalMode,
    verificationCode: integrity.verificationCode,
    documentId,
    officeRecordId,
    title: docPayload.title,
    category: docPayload.category,
    issuingAuthority: docPayload.issuingAuthority,
    issueDate: docPayload.issueDate,
    expiresAtISO: finalExpiresAtISO,
    validityMode: docPayload.validityMode,
    validitySummary: docPayload.validitySummary,
    formattedIssueDate: docPayload.formattedIssueDate,
    formattedExpirationDate: docPayload.formattedExpirationDate,
    sha256Checksum: integrity.sha256Checksum,
    status: 'active' as const,
    statusReason: '',
    statusChangedAtISO: issuedAtISO,
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'documents', documentId), docPayload);
  const verifLookupId = finalFolio || documentId;
  batch.set(doc(db, 'documentVerifications', verifLookupId), verificationPayload);
  batch.set(doc(db, 'documentVerificationCodes', normalizedCode), verificationPayload);

  if (finalDocNumber) {
    const docNumKey = buildDocumentNumberLookupKey(finalDocNumber);
    if (docNumKey) {
      batch.set(doc(db, 'documentVerificationNumbers', docNumKey), verificationPayload);
    }
  }

  batch.set(doc(db, 'documentaryOffice', officeRecordId), {
    recordId: officeRecordId,
    folio: finalFolio || finalDocNumber || officeRecordId,
    ...(finalDocNumber ? { documentNumber: finalDocNumber } : {}),
    recordType: 'issuance',
    linkedDocumentId: documentId,
    subject: `${docPayload.title} — ${docPayload.recipientFullName}`,
    issuingAuthority: docPayload.issuingAuthority,
    status: 'certified',
    notes: `${statusNote} Código: ${integrity.verificationCode}.`,
    handledByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (input.reissuedFromDocument) {
    const orig = input.reissuedFromDocument;
    const nextOrigStatus = input.annulOriginalOnReissue ? ('revoked' as const) : orig.status;
    const origReason = input.annulOriginalOnReissue
      ? `Sustituido y anulado por reexpedición bajo ${primaryIdentifierLabel}.`
      : `Reexpedido con copia vinculada bajo ${primaryIdentifierLabel}.`;
    const origHistory: DocumentStatusHistoryEntry[] = [
      ...(orig.statusHistory || []).slice(-48),
      {
        status: nextOrigStatus,
        reason: origReason,
        changedByUid: input.actorUid,
        changedByName: sanitizeText(input.operatorName || input.actorEmail, 120),
        changedAtISO: issuedAtISO,
      },
    ];
    batch.update(doc(db, 'documents', orig.documentId), {
      status: nextOrigStatus,
      reissuedToDocumentId: documentId,
      ...(input.annulOriginalOnReissue ? { annulledReason: origReason } : {}),
      lastStatusReason: origReason,
      lastStatusChangedAtISO: issuedAtISO,
      lastStatusChangedByUid: input.actorUid,
      lastStatusChangedByName: sanitizeText(input.operatorName || input.actorEmail, 120),
      statusHistory: origHistory,
      updatedAt: serverTimestamp(),
    });

    if (input.annulOriginalOnReissue) {
      const origVerifKey = orig.folio || orig.documentId;
      const origVerSnap = await getDoc(doc(db, 'documentVerifications', origVerifKey)).catch(
        () => null,
      );
      if (origVerSnap?.exists()) {
        batch.update(doc(db, 'documentVerifications', origVerifKey), {
          status: 'revoked',
          statusReason: origReason,
          statusChangedAtISO: issuedAtISO,
          updatedAt: serverTimestamp(),
        });
      }
      const origCodeKey = normalizeVerificationCodeId(orig.verificationCode);
      const origCodeSnap = await getDoc(
        doc(db, 'documentVerificationCodes', origCodeKey),
      ).catch(() => null);
      if (origCodeSnap?.exists()) {
        batch.update(doc(db, 'documentVerificationCodes', origCodeKey), {
          status: 'revoked',
          statusReason: origReason,
          statusChangedAtISO: issuedAtISO,
          updatedAt: serverTimestamp(),
        });
      }
      if (orig.documentNumber) {
        const origDocNumKey = buildDocumentNumberLookupKey(orig.documentNumber);
        if (origDocNumKey) {
          const origNumSnap = await getDoc(
            doc(db, 'documentVerificationNumbers', origDocNumKey),
          ).catch(() => null);
          if (origNumSnap?.exists()) {
            batch.update(doc(db, 'documentVerificationNumbers', origDocNumKey), {
              status: 'revoked',
              statusReason: origReason,
              statusChangedAtISO: issuedAtISO,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    }
  }

  if (input.linkedApplicationId) {
    batch.update(doc(db, 'applications', input.linkedApplicationId), {
      linkedDocumentId: documentId,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditLogEntry({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      operatorName: input.operatorName,
      action: input.reissuedFromDocument
        ? 'reissue_document'
        : isOverridden
          ? 'issue_doc_service_override'
          : 'issue_doc_service',
      module: 'documents',
      targetCollection: 'documents',
      targetId: documentId,
      summary: `${
        input.reissuedFromDocument
          ? `Reexpedición (anterior ${origIdentifierLabel}) -> `
          : ''
      }Emisión ${primaryIdentifierLabel} (${docPayload.title}) para ${docPayload.recipientFullName}.${
        isOverridden ? ` [Override identificador/fecha: ${cleanOverrideReason}]` : ''
      }`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `documents/${documentId}`);
  }

  // Disparadores automáticos de Estados Institucionales solo cuando el documento emitido es vigente ('active')
  const combinedStatusExecution: AutomaticStatusExecutionResult = {
    grantedNames: [],
    reversedNames: [],
    flaggedNames: [],
    keptActiveByOtherSourceNames: [],
    skippedReasons: [],
  };

  if (docPayload.status === 'active' && ownerUid) {
    try {
      const issuedExec = await triggerAutomaticStatusForEvent({
        triggerEventType: 'document_issued',
        targetUid: ownerUid,
        documentId,
        serviceId: input.service.serviceId,
        isReissue: Boolean(input.reissuedFromDocument),
        actorUid: input.actorUid,
        actorEmail: input.actorEmail,
        operatorName: input.operatorName,
      });
      combinedStatusExecution.grantedNames.push(...issuedExec.grantedNames);
      combinedStatusExecution.skippedReasons.push(...issuedExec.skippedReasons);
      if (issuedExec.warning) {
        combinedStatusExecution.warning = issuedExec.warning;
      }
    } catch (err) {
      combinedStatusExecution.warning =
        err instanceof Error
          ? `Documento emitido, pero falló la evaluación de estados institucionales: ${err.message}`
          : 'Documento emitido, pero falló la evaluación automática de estados institucionales.';
    }
  }
  if (input.reissuedFromDocument && input.annulOriginalOnReissue) {
    const origTargetUid = (
      input.reissuedFromDocument.deliveredToUid ||
      input.reissuedFromDocument.ownerUid ||
      ''
    ).trim();
    if (origTargetUid) {
      try {
        const revExec = await triggerAutomaticStatusForEvent({
          triggerEventType: 'document_annulled',
          targetUid: origTargetUid,
          documentId: input.reissuedFromDocument.documentId,
          serviceId: input.reissuedFromDocument.serviceId || '',
          actorUid: input.actorUid,
          actorEmail: input.actorEmail,
          operatorName: input.operatorName,
        });
        combinedStatusExecution.reversedNames.push(...revExec.reversedNames);
        combinedStatusExecution.flaggedNames.push(...revExec.flaggedNames);
        combinedStatusExecution.keptActiveByOtherSourceNames.push(
          ...revExec.keptActiveByOtherSourceNames,
        );
        if (revExec.warning) {
          combinedStatusExecution.warning = [
            combinedStatusExecution.warning,
            revExec.warning,
          ]
            .filter(Boolean)
            .join(' ');
        }
      } catch (err) {
        combinedStatusExecution.warning = [
          combinedStatusExecution.warning,
          err instanceof Error
            ? `No se pudo evaluar la reversión de estados del documento sustituido: ${err.message}`
            : 'No se pudo evaluar la reversión de estados del documento sustituido.',
        ]
          .filter(Boolean)
          .join(' ');
      }
    }
  }

  return {
    ...docPayload,
    createdAt: null,
    updatedAt: null,
    statusExecution: combinedStatusExecution,
  };
}

export async function annulOrToggleIssuedDocumentStatus(input: {
  document: DocumentRecord;
  nextStatus: 'active' | 'revoked';
  reason: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<AutomaticStatusExecutionResult | undefined> {
  const token = await getIdTokenOrThrow();
  const checkRes = await fetch('/api/documents/validate-state-transition', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      action: 'annul',
      serviceId: input.document.serviceId || '',
    }),
  });
  if (!checkRes.ok) {
    const err = (await checkRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      err.error || 'No cuenta con permiso para cambiar la vigencia de este documento.',
    );
  }

  const cleanReason = sanitizeText(input.reason, 400);
  if (cleanReason.length < 4) {
    throw new Error('Especifique el motivo administrativo de la anulación o reactivación.');
  }

  const nowISO = new Date().toISOString();
  const nextHistory: DocumentStatusHistoryEntry[] = [
    ...(input.document.statusHistory || []).slice(-48),
    {
      status: input.nextStatus,
      reason: cleanReason,
      changedByUid: input.actorUid,
      changedByName: sanitizeText(input.operatorName || input.actorEmail, 120),
      changedAtISO: nowISO,
    },
  ];

  const batch = writeBatch(db);
  batch.update(doc(db, 'documents', input.document.documentId), {
    status: input.nextStatus,
    ...(input.nextStatus === 'revoked' ? { annulledReason: cleanReason } : {}),
    lastStatusReason: cleanReason,
    lastStatusChangedAtISO: nowISO,
    lastStatusChangedByUid: input.actorUid,
    lastStatusChangedByName: sanitizeText(input.operatorName || input.actorEmail, 120),
    statusHistory: nextHistory,
    updatedAt: serverTimestamp(),
  });

  const verifKey = input.document.folio || input.document.documentId;
  const verRef = doc(db, 'documentVerifications', verifKey);
  const verSnap = await getDoc(verRef).catch(() => null);
  if (verSnap?.exists()) {
    batch.update(verRef, {
      status: input.nextStatus,
      statusReason: cleanReason,
      statusChangedAtISO: nowISO,
      updatedAt: serverTimestamp(),
    });
  }

  const codeKey = normalizeVerificationCodeId(input.document.verificationCode);
  const codeRef = doc(db, 'documentVerificationCodes', codeKey);
  const codeSnap = await getDoc(codeRef).catch(() => null);
  if (codeSnap?.exists()) {
    batch.update(codeRef, {
      status: input.nextStatus,
      statusReason: cleanReason,
      statusChangedAtISO: nowISO,
      updatedAt: serverTimestamp(),
    });
  }

  if (input.document.documentNumber) {
    const docNumKey = buildDocumentNumberLookupKey(input.document.documentNumber);
    if (docNumKey) {
      const numRef = doc(db, 'documentVerificationNumbers', docNumKey);
      const numSnap = await getDoc(numRef).catch(() => null);
      if (numSnap?.exists()) {
        batch.update(numRef, {
          status: input.nextStatus,
          statusReason: cleanReason,
          statusChangedAtISO: nowISO,
          updatedAt: serverTimestamp(),
        });
      }
    }
  }

  const docIdentLabel =
    input.document.folio && input.document.documentNumber
      ? `Folio ${input.document.folio} / N° ${input.document.documentNumber}`
      : input.document.folio
        ? `Folio ${input.document.folio}`
        : `N° ${input.document.documentNumber || input.document.documentId}`;

  const logId = generateSafeId('log');
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditLogEntry({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      operatorName: input.operatorName,
      action: input.nextStatus === 'revoked' ? 'annul_document' : 'reactivate_document',
      module: 'documents',
      targetCollection: 'documents',
      targetId: input.document.documentId,
      summary: `${docIdentLabel} ${
        input.nextStatus === 'revoked' ? 'ANULADO' : 'REACTIVADO'
      }: ${cleanReason}`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `documents/${input.document.documentId}`,
    );
  }

  const targetUid = (
    input.document.deliveredToUid ||
    input.document.ownerUid ||
    ''
  ).trim();
  if (input.nextStatus === 'revoked' && targetUid) {
    try {
      return await triggerAutomaticStatusForEvent({
        triggerEventType: 'document_annulled',
        targetUid,
        documentId: input.document.documentId,
        serviceId: input.document.serviceId || '',
        actorUid: input.actorUid,
        actorEmail: input.actorEmail,
        operatorName: input.operatorName,
      });
    } catch (err) {
      return {
        grantedNames: [],
        reversedNames: [],
        flaggedNames: [],
        keptActiveByOtherSourceNames: [],
        skippedReasons: [],
        warning:
          err instanceof Error
            ? `Documento anulado, pero falló la actualización de estados vinculados: ${err.message}`
            : 'Documento anulado, pero falló la actualización de estados vinculados.',
      };
    }
  }
  return undefined;
}
