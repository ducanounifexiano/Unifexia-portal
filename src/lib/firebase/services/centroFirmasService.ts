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
} from 'firebase/firestore';
import { auth, db } from '../config';
import { handleFirestoreError, OperationType } from '../errorHandler';
import { uploadProtectedFile } from '../storage';
import { generateSafeId, sanitizeText } from '../../validation/schemas';
import { normalizeInstitutionalBrandName } from '../../portalTheme';
import { writeAuditLog } from './adminService';
import type {
  DocumentCategory,
  GraphicResourceVersionEntry,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  IssuingActorRecord,
  IssuingActorType,
  IssuingCenterDependencyReport,
  IssuingCenterHistoryEntry,
  IssuingCenterOperationType,
  IssuingCenterResourceType,
  IssuingDependencyDetailItem,
  IssuingResourceStatus,
  ResourceModificationEntry,
} from '../../../types/portal';

function toMillis(ts: { toMillis?: () => number } | null | undefined): number {
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

export const ISSUING_ACTOR_TYPE_LABELS: Record<IssuingActorType, string> = {
  authority: 'Autoridad emisora',
  entity: 'Entidad emisora',
  institution: 'Institución emisora',
};

export const RESOURCE_STATUS_LABELS: Record<IssuingResourceStatus, string> = {
  active: 'Activo',
  disabled: 'Deshabilitado',
  suspended: 'Suspendido',
  revoked: 'Revocado',
  expired: 'Vencido',
  archived: 'Archivado',
};

export const ISSUING_CENTER_OPERATION_LABELS: Record<IssuingCenterOperationType, string> = {
  create: 'Registro inicial',
  update: 'Edición de datos',
  image_replace: 'Reemplazo o recorte gráfico',
  owner_change: 'Reasignación de titularidad / relación',
  disable: 'Deshabilitación operativa',
  suspend: 'Suspensión operativa',
  reactivate: 'Reactivación operativa',
  revoke: 'Revocación definitiva',
  archive: 'Archivo institucional',
  delete: 'Eliminación física (sin uso)',
};

export const ISSUING_CENTER_RESOURCE_LABELS: Record<IssuingCenterResourceType, string> = {
  actor: 'Autoridad / Entidad / Institución',
  signature: 'Firma gráfica',
  seal: 'Sello institucional',
};

export function mapStatusToOperation(
  nextStatus: IssuingResourceStatus,
  fallback: IssuingCenterOperationType = 'update',
): IssuingCenterOperationType {
  if (nextStatus === 'disabled') return 'disable';
  if (nextStatus === 'suspended') return 'suspend';
  if (nextStatus === 'active') return 'reactivate';
  if (nextStatus === 'revoked') return 'revoke';
  if (nextStatus === 'archived') return 'archive';
  return fallback;
}

export function isIssuingResourceCurrentlyUsable(
  resource: Pick<
    GraphicSignatureRecord | InstitutionalSealRecord,
    'status' | 'validFrom' | 'validUntil' | 'allowedDocumentCategories'
  >,
  documentCategory?: DocumentCategory | DocumentCategory[],
  ownerActor?: Pick<IssuingActorRecord, 'status' | 'name'> | null,
): { usable: boolean; reason?: string } {
  if (ownerActor && ownerActor.status !== 'active') {
    const stLabel =
      RESOURCE_STATUS_LABELS[ownerActor.status as IssuingResourceStatus] ||
      ownerActor.status;
    return {
      usable: false,
      reason: `Emisor propietario (${ownerActor.name}) con estado: ${stLabel}.`,
    };
  }
  if (resource.status !== 'active') {
    return {
      usable: false,
      reason: `Estado actual: ${RESOURCE_STATUS_LABELS[resource.status] || resource.status}.`,
    };
  }
  const todayISO = new Date().toISOString().slice(0, 10);
  const from = (resource.validFrom || '').trim().slice(0, 10);
  const until = (resource.validUntil || '').trim().slice(0, 10);
  if (from && todayISO < from) {
    return { usable: false, reason: `Vigencia inicia el ${from}.` };
  }
  if (until && todayISO > until) {
    return { usable: false, reason: `Venció el ${until}.` };
  }
  const cats = Array.isArray(documentCategory)
    ? documentCategory.filter(Boolean)
    : documentCategory
      ? [documentCategory]
      : [];
  if (cats.includes('religious') && !cats.includes('clergy')) cats.push('clergy');
  if (cats.includes('clergy') && !cats.includes('religious')) cats.push('religious');

  if (
    cats.length > 0 &&
    Array.isArray(resource.allowedDocumentCategories) &&
    resource.allowedDocumentCategories.length > 0 &&
    !cats.some((cat) => resource.allowedDocumentCategories.includes(cat))
  ) {
    return {
      usable: false,
      reason: 'Restringido para esta categoría de documento.',
    };
  }
  return { usable: true };
}

interface RawBackendDependencyReport {
  canDelete: boolean;
  canReassignRelation?: boolean;
  historicalUsageDetected?: boolean;
  reasons?: string[];
  resourceUsageCounts?: Record<string, number>;
  details?: IssuingDependencyDetailItem[];
  counts?: {
    childActors?: number;
    signatures?: number;
    seals?: number;
    documentServices?: number;
    institutionalDocTypes?: number;
    issuedDocuments?: number;
    institutionalDocuments?: number;
    downloadableDocuments?: number;
    communications?: number;
    pendingOperations?: number;
  };
}

interface CentroFirmasValidationResponse {
  ok: boolean;
  error?: string;
  report?: RawBackendDependencyReport;
  ownerTransferred?: boolean;
  relationChanged?: boolean;
  previousOwnerActorId?: string;
  previousOwnerName?: string;
  previousStatus?: string;
  operatorName: string;
  operatorEmail: string;
  adminAccountLabel: string;
  serverNowISO: string;
}

function mapRawBackendReport(
  raw: RawBackendDependencyReport,
  resourceType: IssuingCenterResourceType,
  resourceId: string,
): IssuingCenterDependencyReport {
  const c = raw.counts || {};
  const issuedDocs = c.issuedDocuments || 0;
  const instDocs = c.institutionalDocuments || 0;
  const dlDocs = c.downloadableDocuments || 0;
  const comms = c.communications || 0;
  return {
    canDelete: Boolean(raw.canDelete),
    canReassignRelation: raw.canReassignRelation,
    resourceType,
    resourceId,
    historicalUsageCount: issuedDocs + instDocs + dlDocs + comms,
    activeServiceCount: c.documentServices || 0,
    childActorCount: c.childActors || 0,
    signatureCount: c.signatures || 0,
    sealCount: c.seals || 0,
    communicationCount: comms,
    institutionalDocCount: instDocs,
    downloadableDocCount: dlDocs,
    docTypeCount: c.institutionalDocTypes || 0,
    pendingOperationCount: c.pendingOperations || 0,
    resourceUsageCounts: raw.resourceUsageCounts || {},
    details: raw.details || [],
    reasons: raw.reasons || [],
  };
}

async function callCentroFirmasValidationEndpoint(
  payload: Record<string, unknown>,
): Promise<CentroFirmasValidationResponse> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Se requiere una sesión administrativa autenticada y verificada.');
  }
  const token = await current.getIdToken();
  const res = await fetch('/api/centro-firmas/validate-action', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const json = (await res.json().catch(() => ({}))) as Partial<CentroFirmasValidationResponse> & {
    error?: string;
  };
  if (!res.ok) {
    const err = new Error(
      json.error || 'El servidor rechazó la operación en Centro de Firmas y Sellos.',
    ) as Error & { dependencyReport?: IssuingCenterDependencyReport };
    if (json.report) {
      const rType = (payload.resourceType as IssuingCenterResourceType) || 'actor';
      const rId =
        String(payload.resourceId || payload.actorId || payload.signatureId || payload.sealId || '');
      err.dependencyReport = mapRawBackendReport(json.report, rType, rId);
    }
    throw err;
  }
  return {
    ok: Boolean(json.ok),
    report: json.report as RawBackendDependencyReport | undefined,
    ownerTransferred: json.ownerTransferred,
    relationChanged: json.relationChanged,
    previousOwnerActorId: json.previousOwnerActorId,
    previousOwnerName: json.previousOwnerName,
    previousStatus: json.previousStatus,
    operatorName: json.operatorName || current.displayName || current.email || '',
    operatorEmail: json.operatorEmail || current.email || '',
    adminAccountLabel: json.adminAccountLabel || current.displayName || current.email || current.uid,
    serverNowISO: json.serverNowISO || new Date().toISOString(),
  };
}

async function recordIssuingCenterHistoryEntry(input: {
  resourceType: IssuingCenterResourceType;
  resourceId: string;
  resourceLabel: string;
  ownerActorId: string;
  ownerActorName: string;
  operation: IssuingCenterOperationType;
  timestampISO: string;
  adminAccountUid: string;
  adminAccountLabel: string;
  operatorName: string;
  operatorEmail: string;
  reason: string;
  previousStatus: string;
  newStatus: string;
  details: string;
}): Promise<void> {
  const entryId = generateSafeId('ich');
  const currentUid = auth.currentUser?.uid || input.adminAccountUid;
  const payload: Omit<IssuingCenterHistoryEntry, 'createdAt'> & {
    createdAt: ReturnType<typeof serverTimestamp>;
  } = {
    entryId,
    resourceType: input.resourceType,
    resourceId: sanitizeText(input.resourceId, 128),
    resourceLabel: sanitizeText(input.resourceLabel, 200),
    ownerActorId: sanitizeText(input.ownerActorId, 128),
    ownerActorName: sanitizeText(input.ownerActorName, 200),
    operation: input.operation,
    timestampISO: sanitizeText(input.timestampISO, 40),
    adminAccountUid: sanitizeText(currentUid, 128),
    adminAccountLabel: sanitizeText(input.adminAccountLabel, 160),
    operatorName: sanitizeText(input.operatorName, 140),
    operatorEmail: sanitizeText(input.operatorEmail, 254),
    reason: sanitizeText(input.reason, 600),
    previousStatus: sanitizeText(input.previousStatus, 40),
    newStatus: sanitizeText(input.newStatus, 40),
    details: sanitizeText(input.details, 1500),
    createdAt: serverTimestamp(),
  };
  await setDoc(doc(db, 'issuingCenterHistory', entryId), payload);
}

async function saveGraphicResourceVersionEntry(input: {
  resourceType: 'signature' | 'seal';
  resourceId: string;
  ownerActorId: string;
  versionNumber: number;
  captureMethod: 'drawn_canvas' | 'uploaded_cleaned';
  originalFileUrl: string;
  transparentPngUrl: string;
  imageDataUrl: string;
  storagePath: string;
  reason: string;
  createdByUid: string;
  createdByName: string;
  createdAtISO: string;
}): Promise<void> {
  const versionId = generateSafeId('grv');
  const currentUid = auth.currentUser?.uid || input.createdByUid;
  await setDoc(doc(db, 'issuingResourceVersions', versionId), {
    versionId,
    resourceType: input.resourceType,
    resourceId: sanitizeText(input.resourceId, 128),
    ownerActorId: sanitizeText(input.ownerActorId, 128),
    versionNumber: Math.max(1, Math.min(1000, Math.round(input.versionNumber))),
    captureMethod: input.captureMethod,
    originalFileUrl: sanitizeText(input.originalFileUrl || '', 2048),
    transparentPngUrl: sanitizeText(input.transparentPngUrl || '', 2048),
    imageDataUrl: input.imageDataUrl,
    storagePath: sanitizeText(input.storagePath || '', 512),
    reason: sanitizeText(input.reason || 'Versión gráfica conservada', 600),
    createdByUid: sanitizeText(currentUid, 128),
    createdByName: sanitizeText(input.createdByName || 'Operador', 140),
    createdAtISO: sanitizeText(input.createdAtISO || new Date().toISOString(), 40),
    createdAt: serverTimestamp(),
  });
}

export async function fetchGraphicResourceVersions(
  resourceId: string,
): Promise<GraphicResourceVersionEntry[]> {
  const path = 'issuingResourceVersions';
  try {
    const q = query(
      collection(db, path),
      where('resourceId', '==', resourceId),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as GraphicResourceVersionEntry)
      .sort((a, b) => (b.versionNumber || 0) - (a.versionNumber || 0));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchIssuingCenterHistory(): Promise<IssuingCenterHistoryEntry[]> {
  const path = 'issuingCenterHistory';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as IssuingCenterHistoryEntry)
      .sort((a, b) => (b.timestampISO || '').localeCompare(a.timestampISO || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function checkIssuingResourceDependencies(
  resourceType: IssuingCenterResourceType,
  resourceId: string,
): Promise<IssuingCenterDependencyReport> {
  const res = await callCentroFirmasValidationEndpoint({
    action: 'check_dependencies',
    resourceType,
    resourceId,
  });
  if (!res.report) {
    throw new Error('No se recibió el informe de dependencias desde el servidor.');
  }
  const c = res.report.counts || {};
  const issuedDocs = c.issuedDocuments || 0;
  const instDocs = c.institutionalDocuments || 0;
  const dlDocs = c.downloadableDocuments || 0;
  const comms = c.communications || 0;
  return {
    canDelete: Boolean(res.report.canDelete),
    canReassignRelation: res.report.canReassignRelation,
    resourceType,
    resourceId,
    historicalUsageCount: issuedDocs + instDocs + dlDocs + comms,
    activeServiceCount: c.documentServices || 0,
    childActorCount: c.childActors || 0,
    signatureCount: c.signatures || 0,
    sealCount: c.seals || 0,
    communicationCount: comms,
    institutionalDocCount: instDocs,
    downloadableDocCount: dlDocs,
    docTypeCount: c.institutionalDocTypes || 0,
    pendingOperationCount: c.pendingOperations || 0,
    resourceUsageCounts: res.report.resourceUsageCounts || {},
    details: res.report.details || [],
    reasons: res.report.reasons || [],
  };
}

function normalizeIssuingActorBrand(actor: IssuingActorRecord): IssuingActorRecord {
  return {
    ...actor,
    name: normalizeInstitutionalBrandName(actor.name) || actor.name,
    parentEntityName:
      normalizeInstitutionalBrandName(actor.parentEntityName) || actor.parentEntityName,
    description: normalizeInstitutionalBrandName(actor.description) || actor.description,
  };
}

export async function fetchAllIssuingActors(): Promise<IssuingActorRecord[]> {
  const path = 'issuingActors';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => normalizeIssuingActorBrand(d.data() as IssuingActorRecord))
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveIssuingActor(input: {
  actorId?: string;
  customActorId?: string;
  actorType: IssuingActorType;
  code: string;
  name: string;
  officialTitle: string;
  holderName: string;
  parentEntityId: string;
  parentEntityName: string;
  linkedAuthorityRecordId?: string;
  description: string;
  complementaryInfo?: string;
  status: 'active' | 'disabled' | 'suspended' | 'revoked' | 'archived';
  note?: string;
  confirmRelationChange?: boolean;
  relationChangeReason?: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<string> {
  const isEditing = Boolean(input.actorId?.trim());
  const requestedActorId = isEditing
    ? input.actorId!.trim()
    : input.customActorId?.trim() || generateSafeId('act');

  const validation = await callCentroFirmasValidationEndpoint({
    action: isEditing ? 'edit_actor' : 'create_actor',
    actorId: requestedActorId,
    actorType: input.actorType,
    code: input.code,
    name: input.name,
    parentEntityId: input.parentEntityId,
    status: input.status,
    confirmRelationChange: input.confirmRelationChange === true,
    relationChangeReason: input.relationChangeReason || '',
  });

  const actorId = requestedActorId;
  const path = `issuingActors/${actorId}`;
  const nowISO = validation.serverNowISO;
  const resolvedOperatorName = validation.operatorName || input.operatorName || input.actorEmail;

  try {
    const ref = doc(db, 'issuingActors', actorId);
    const snap = await getDoc(ref);
    const existingData = snap.exists() ? (snap.data() as IssuingActorRecord) : null;
    const existingHistory: ResourceModificationEntry[] = existingData
      ? (existingData.modificationHistory || []).slice(-48)
      : [];

    const entryNote = sanitizeText(
      input.note ||
        (validation.relationChanged && input.relationChangeReason
          ? `Cambio de relación institucional: ${input.relationChangeReason}`
          : snap.exists()
            ? `Actualización de datos (${RESOURCE_STATUS_LABELS[input.status] || input.status}).`
            : `Registro inicial en Centro de Firmas y Sellos (${ISSUING_ACTOR_TYPE_LABELS[input.actorType]}).`),
      300,
    );

    const entry: ResourceModificationEntry = {
      action: snap.exists()
        ? validation.relationChanged
          ? 'cambio_relacion_institucional'
          : 'actualizacion_actor'
        : 'registro_inicial',
      status: input.status,
      note: entryNote,
      changedByUid: input.actorUid,
      changedByName: sanitizeText(resolvedOperatorName, 120),
      changedAtISO: nowISO,
    };

    const payload = {
      actorId,
      actorType: input.actorType,
      code: sanitizeText(input.code, 48).toUpperCase(),
      name: sanitizeText(input.name, 180),
      officialTitle: sanitizeText(input.officialTitle, 160),
      holderName: sanitizeText(input.holderName, 140),
      parentEntityId: sanitizeText(input.parentEntityId, 128),
      parentEntityName: sanitizeText(input.parentEntityName, 180),
      linkedAuthorityRecordId: sanitizeText(input.linkedAuthorityRecordId || '', 128),
      description: sanitizeText(input.description, 2000),
      complementaryInfo: sanitizeText(input.complementaryInfo || '', 1500),
      status: input.status,
      registeredAtISO: existingData?.registeredAtISO || nowISO,
      statusReason: entryNote,
      statusChangedAtISO: nowISO,
      statusChangedByUid: input.actorUid,
      statusChangedByName: sanitizeText(resolvedOperatorName, 140),
      modificationHistory: [...existingHistory, entry],
      createdByUid: existingData ? existingData.createdByUid : input.actorUid,
      updatedByUid: input.actorUid,
      createdAt: existingData ? existingData.createdAt || serverTimestamp() : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (snap.exists()) {
      await updateDoc(ref, {
        actorType: payload.actorType,
        code: payload.code,
        name: payload.name,
        officialTitle: payload.officialTitle,
        holderName: payload.holderName,
        parentEntityId: payload.parentEntityId,
        parentEntityName: payload.parentEntityName,
        linkedAuthorityRecordId: payload.linkedAuthorityRecordId,
        description: payload.description,
        complementaryInfo: payload.complementaryInfo,
        status: payload.status,
        statusReason: payload.statusReason,
        statusChangedAtISO: payload.statusChangedAtISO,
        statusChangedByUid: payload.statusChangedByUid,
        statusChangedByName: payload.statusChangedByName,
        modificationHistory: payload.modificationHistory,
        updatedByUid: payload.updatedByUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, payload);
    }

    await recordIssuingCenterHistoryEntry({
      resourceType: 'actor',
      resourceId: actorId,
      resourceLabel: `${payload.name} (${payload.code})`,
      ownerActorId: actorId,
      ownerActorName: payload.name,
      operation: existingData
        ? validation.relationChanged
          ? 'owner_change'
          : 'update'
        : 'create',
      timestampISO: nowISO,
      adminAccountUid: input.actorUid,
      adminAccountLabel: validation.adminAccountLabel,
      operatorName: resolvedOperatorName,
      operatorEmail: validation.operatorEmail || input.actorEmail,
      reason: entry.note,
      previousStatus: existingData?.status || 'new',
      newStatus: payload.status,
      details: `${ISSUING_ACTOR_TYPE_LABELS[payload.actorType]} · ${payload.parentEntityName ? `Dependencia: ${payload.parentEntityName} · ` : ''}Titular: ${payload.holderName || 'N/D'} · Cargo: ${payload.officialTitle || 'N/D'}`,
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: snap.exists() ? 'update_issuing_actor' : 'create_issuing_actor',
      module: 'documentary_office',
      targetCollection: 'issuingActors',
      targetId: actorId,
      summary: `${ISSUING_ACTOR_TYPE_LABELS[input.actorType]} "${payload.name}" (${payload.code}) en estado ${payload.status}.`,
    });

    return actorId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function changeIssuingActorStatus(input: {
  actor: IssuingActorRecord;
  nextStatus: 'active' | 'disabled' | 'suspended' | 'revoked' | 'archived';
  reason: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  const validation = await callCentroFirmasValidationEndpoint({
    action: 'actor_state',
    actorId: input.actor.actorId,
    nextStatus: input.nextStatus,
    reason: input.reason,
  });

  const path = `issuingActors/${input.actor.actorId}`;
  const nowISO = validation.serverNowISO;
  const resolvedOperatorName = validation.operatorName || input.operatorName || input.actorEmail;

  const entry: ResourceModificationEntry = {
    action: `estado_${input.nextStatus}`,
    status: input.nextStatus,
    note: sanitizeText(input.reason, 300),
    changedByUid: input.actorUid,
    changedByName: sanitizeText(resolvedOperatorName, 120),
    changedAtISO: nowISO,
  };

  try {
    await updateDoc(doc(db, 'issuingActors', input.actor.actorId), {
      status: input.nextStatus,
      statusReason: sanitizeText(input.reason, 600),
      statusChangedAtISO: nowISO,
      statusChangedByUid: input.actorUid,
      statusChangedByName: sanitizeText(resolvedOperatorName, 140),
      modificationHistory: [...(input.actor.modificationHistory || []).slice(-48), entry],
      updatedByUid: input.actorUid,
      updatedAt: serverTimestamp(),
    });

    await recordIssuingCenterHistoryEntry({
      resourceType: 'actor',
      resourceId: input.actor.actorId,
      resourceLabel: `${input.actor.name} (${input.actor.code})`,
      ownerActorId: input.actor.actorId,
      ownerActorName: input.actor.name,
      operation: mapStatusToOperation(input.nextStatus),
      timestampISO: nowISO,
      adminAccountUid: input.actorUid,
      adminAccountLabel: validation.adminAccountLabel,
      operatorName: resolvedOperatorName,
      operatorEmail: validation.operatorEmail || input.actorEmail,
      reason: input.reason,
      previousStatus: validation.previousStatus || input.actor.status,
      newStatus: input.nextStatus,
      details: `Cambio de estado operativo de ${ISSUING_ACTOR_TYPE_LABELS[input.actor.actorType]} de "${input.actor.status}" a "${input.nextStatus}".`,
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `issuing_actor_${input.nextStatus}`,
      module: 'documentary_office',
      targetCollection: 'issuingActors',
      targetId: input.actor.actorId,
      summary: `Emisor "${input.actor.name}" (${input.actor.code}) actualizado a ${input.nextStatus}: ${entry.note}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteIssuingActorSafely(input: {
  actor: IssuingActorRecord;
  reason: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  const cleanReason = sanitizeText(
    input.reason || 'Eliminación administrativa de registro emisor sin uso ni dependencias.',
    500,
  );
  const validation = await callCentroFirmasValidationEndpoint({
    action: 'delete_actor',
    actorId: input.actor.actorId,
  });

  const path = `issuingActors/${input.actor.actorId}`;
  try {
    await deleteDoc(doc(db, 'issuingActors', input.actor.actorId));

    await recordIssuingCenterHistoryEntry({
      resourceType: 'actor',
      resourceId: input.actor.actorId,
      resourceLabel: `${input.actor.name} (${input.actor.code})`,
      ownerActorId: input.actor.actorId,
      ownerActorName: input.actor.name,
      operation: 'delete',
      timestampISO: validation.serverNowISO,
      adminAccountUid: input.actorUid,
      adminAccountLabel: validation.adminAccountLabel,
      operatorName: validation.operatorName || input.operatorName || input.actorEmail,
      operatorEmail: validation.operatorEmail || input.actorEmail,
      reason: cleanReason,
      previousStatus: input.actor.status,
      newStatus: 'deleted',
      details: `Eliminación física verificada sin dependencias (${ISSUING_ACTOR_TYPE_LABELS[input.actor.actorType]}).`,
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'delete_issuing_actor',
      module: 'documentary_office',
      targetCollection: 'issuingActors',
      targetId: input.actor.actorId,
      summary: `Actor emisor eliminado sin dependencias: "${input.actor.name}" (${input.actor.code}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAllGraphicSignatures(): Promise<GraphicSignatureRecord[]> {
  const path = 'institutionalSignatures';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => {
        const s = d.data() as GraphicSignatureRecord;
        return {
          ...s,
          ownerName: normalizeInstitutionalBrandName(s.ownerName) || s.ownerName,
        };
      })
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllInstitutionalSeals(): Promise<InstitutionalSealRecord[]> {
  const path = 'institutionalSeals';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => {
        const s = d.data() as InstitutionalSealRecord;
        return {
          ...s,
          ownerName: normalizeInstitutionalBrandName(s.ownerName) || s.ownerName,
        };
      })
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

async function tryUploadAssetPair(input: {
  folder: 'signatures' | 'seals';
  baseName: string;
  transparentPngBlob: Blob;
  originalFile?: File | null;
}): Promise<{ originalFileUrl: string; transparentPngUrl: string; storagePath: string }> {
  let transparentPngUrl = '';
  let originalFileUrl = '';
  let storagePath = '';

  try {
    const pngFile = new File([input.transparentPngBlob], `${input.baseName}_clean.png`, {
      type: 'image/png',
    });
    const uploadedClean = await uploadProtectedFile(
      `restricted/centro-firmas-sellos/${input.folder}`,
      pngFile,
    );
    transparentPngUrl = uploadedClean.downloadUrl;
    storagePath = uploadedClean.storagePath;

    if (input.originalFile) {
      const uploadedOrig = await uploadProtectedFile(
        `restricted/centro-firmas-sellos/${input.folder}-original`,
        input.originalFile,
      );
      originalFileUrl = uploadedOrig.downloadUrl;
    } else {
      originalFileUrl = uploadedClean.downloadUrl;
    }
  } catch {
    // Si Storage no está activado aún en Firebase Console, el sistema conserva el PNG transparente optimizado en imageDataUrl sin bloquear el flujo.
  }

  return { originalFileUrl, transparentPngUrl, storagePath };
}

export async function saveGraphicSignature(input: {
  ownerActor: IssuingActorRecord;
  label: string;
  description?: string;
  captureMethod: 'drawn_canvas' | 'uploaded_cleaned';
  transparentPngBlob: Blob;
  imageDataUrl: string;
  originalFile?: File | null;
  status: IssuingResourceStatus;
  validFrom: string;
  validUntil: string;
  usageConditions: string;
  allowedDocumentCategories: DocumentCategory[];
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<string> {
  if (input.imageDataUrl.length > 340000) {
    throw new Error(
      'La imagen procesada excede el tamaño seguro para incrustación documental. Reduzca el recorte o dimensión.',
    );
  }

  const validation = await callCentroFirmasValidationEndpoint({
    action: 'create_signature',
    ownerActorId: input.ownerActor.actorId,
    label: input.label,
    status: input.status,
    validFrom: input.validFrom,
    validUntil: input.validUntil,
  });

  const signatureId = generateSafeId('sig');
  const uploaded = await tryUploadAssetPair({
    folder: 'signatures',
    baseName: signatureId,
    transparentPngBlob: input.transparentPngBlob,
    originalFile: input.originalFile,
  });

  const nowISO = validation.serverNowISO;
  const resolvedOperatorName = validation.operatorName || input.operatorName || input.actorEmail;
  const ownerDisplay = input.ownerActor.holderName || input.ownerActor.name;
  const payload = {
    signatureId,
    ownerActorId: input.ownerActor.actorId,
    ownerActorType: input.ownerActor.actorType,
    ownerName: ownerDisplay,
    ownerTitle: input.ownerActor.officialTitle || input.ownerActor.name,
    label: sanitizeText(input.label, 160),
    description: sanitizeText(input.description || '', 1000),
    captureMethod: input.captureMethod,
    originalFileUrl: uploaded.originalFileUrl,
    transparentPngUrl: uploaded.transparentPngUrl,
    imageDataUrl: input.imageDataUrl,
    storagePath: uploaded.storagePath,
    isCryptographic: false as const,
    status: input.status,
    validFrom: sanitizeText(input.validFrom, 40),
    validUntil: sanitizeText(input.validUntil, 40),
    usageConditions: sanitizeText(input.usageConditions, 1000),
    allowedDocumentCategories: input.allowedDocumentCategories.slice(0, 10),
    registeredAtISO: nowISO,
    currentVersionNumber: 1,
    graphicVersionsCount: 1,
    statusReason: `Registro inicial (${RESOURCE_STATUS_LABELS[input.status] || input.status}).`,
    statusChangedAtISO: nowISO,
    statusChangedByUid: input.actorUid,
    statusChangedByName: sanitizeText(resolvedOperatorName, 140),
    modificationHistory: [
      {
        action: 'registro_firma_grafica',
        status: input.status,
        note: `Firma manuscrita digital registrada (${
          input.captureMethod === 'drawn_canvas' ? 'trazo en lienzo' : 'subida digitalizada'
        }).`,
        changedByUid: input.actorUid,
        changedByName: sanitizeText(resolvedOperatorName, 120),
        changedAtISO: nowISO,
      },
    ],
    createdByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `institutionalSignatures/${signatureId}`;
  try {
    await setDoc(doc(db, 'institutionalSignatures', signatureId), payload);

    await saveGraphicResourceVersionEntry({
      resourceType: 'signature',
      resourceId: signatureId,
      ownerActorId: input.ownerActor.actorId,
      versionNumber: 1,
      captureMethod: input.captureMethod,
      originalFileUrl: uploaded.originalFileUrl,
      transparentPngUrl: uploaded.transparentPngUrl,
      imageDataUrl: input.imageDataUrl,
      storagePath: uploaded.storagePath,
      reason: 'Registro gráfico inicial (v1).',
      createdByUid: input.actorUid,
      createdByName: resolvedOperatorName,
      createdAtISO: nowISO,
    });

    await recordIssuingCenterHistoryEntry({
      resourceType: 'signature',
      resourceId: signatureId,
      resourceLabel: payload.label,
      ownerActorId: input.ownerActor.actorId,
      ownerActorName: ownerDisplay,
      operation: 'create',
      timestampISO: nowISO,
      adminAccountUid: input.actorUid,
      adminAccountLabel: validation.adminAccountLabel,
      operatorName: resolvedOperatorName,
      operatorEmail: validation.operatorEmail || input.actorEmail,
      reason: `Registro inicial de firma gráfica (${payload.captureMethod === 'drawn_canvas' ? 'lienzo' : 'archivo digitalizado'}).`,
      previousStatus: 'new',
      newStatus: payload.status,
      details: `Titular: ${ownerDisplay} (${input.ownerActor.code}). Vigencia: ${payload.validFrom || 'inmediata'} -> ${payload.validUntil || 'sin término'}.`,
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'register_graphic_signature',
      module: 'documentary_office',
      targetCollection: 'institutionalSignatures',
      targetId: signatureId,
      summary: `Firma gráfica "${payload.label}" registrada para ${payload.ownerName}.`,
    });
    return signatureId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateGraphicSignatureFull(input: {
  signature: GraphicSignatureRecord;
  ownerActor: IssuingActorRecord;
  label: string;
  description: string;
  status: IssuingResourceStatus;
  validFrom: string;
  validUntil: string;
  usageConditions: string;
  allowedDocumentCategories: DocumentCategory[];
  ownerTransferReason?: string;
  reason: string;
  replacementGraphic?: {
    captureMethod: 'drawn_canvas' | 'uploaded_cleaned';
    transparentPngBlob: Blob;
    imageDataUrl: string;
    originalFile?: File | null;
  } | null;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  if (input.replacementGraphic && input.replacementGraphic.imageDataUrl.length > 340000) {
    throw new Error(
      'La nueva imagen procesada excede el tamaño seguro para incrustación documental.',
    );
  }

  const validation = await callCentroFirmasValidationEndpoint({
    action: 'edit_signature',
    signatureId: input.signature.signatureId,
    ownerActorId: input.ownerActor.actorId,
    label: input.label,
    status: input.status,
    validFrom: input.validFrom,
    validUntil: input.validUntil,
    ownerTransferReason: input.ownerTransferReason || '',
  });

  const nowISO = validation.serverNowISO;
  const resolvedOperatorName = validation.operatorName || input.operatorName || input.actorEmail;
  const cleanLabel = sanitizeText(input.label, 160);
  const cleanDesc = sanitizeText(input.description, 1000);
  const ownerChanged = input.ownerActor.actorId !== input.signature.ownerActorId;
  const imageReplaced = Boolean(input.replacementGraphic);

  let nextOriginalUrl = input.signature.originalFileUrl;
  let nextTransparentUrl = input.signature.transparentPngUrl;
  let nextDataUrl = input.signature.imageDataUrl;
  let nextStoragePath = input.signature.storagePath;
  let nextCaptureMethod = input.signature.captureMethod;
  const currentVersion = input.signature.currentVersionNumber || 1;
  let nextVersionNumber = currentVersion;
  let nextVersionsCount = input.signature.graphicVersionsCount || currentVersion;

  if (input.replacementGraphic) {
    // Si es un recurso anterior sin versión archivada aún, preservamos v1 antes de reemplazar
    const existingVersions = await fetchGraphicResourceVersions(input.signature.signatureId);
    if (existingVersions.length === 0 && input.signature.imageDataUrl) {
      await saveGraphicResourceVersionEntry({
        resourceType: 'signature',
        resourceId: input.signature.signatureId,
        ownerActorId: input.signature.ownerActorId,
        versionNumber: 1,
        captureMethod: input.signature.captureMethod,
        originalFileUrl: input.signature.originalFileUrl || '',
        transparentPngUrl: input.signature.transparentPngUrl || '',
        imageDataUrl: input.signature.imageDataUrl,
        storagePath: input.signature.storagePath || '',
        reason: 'Versión original conservada antes de reemplazo gráfico.',
        createdByUid: input.signature.createdByUid || input.actorUid,
        createdByName: input.signature.ownerName || resolvedOperatorName,
        createdAtISO: input.signature.registeredAtISO || nowISO,
      });
    }

    nextVersionNumber = Math.max(currentVersion + 1, existingVersions.length + 1);
    nextVersionsCount = nextVersionNumber;

    const uploaded = await tryUploadAssetPair({
      folder: 'signatures',
      baseName: `${input.signature.signatureId}_v${nextVersionNumber}_${Date.now()}`,
      transparentPngBlob: input.replacementGraphic.transparentPngBlob,
      originalFile: input.replacementGraphic.originalFile,
    });
    nextOriginalUrl = uploaded.originalFileUrl || input.signature.originalFileUrl;
    nextTransparentUrl = uploaded.transparentPngUrl || '';
    nextStoragePath = uploaded.storagePath || '';
    nextDataUrl = input.replacementGraphic.imageDataUrl;
    nextCaptureMethod = input.replacementGraphic.captureMethod;

    await saveGraphicResourceVersionEntry({
      resourceType: 'signature',
      resourceId: input.signature.signatureId,
      ownerActorId: input.ownerActor.actorId,
      versionNumber: nextVersionNumber,
      captureMethod: nextCaptureMethod,
      originalFileUrl: nextOriginalUrl,
      transparentPngUrl: nextTransparentUrl,
      imageDataUrl: nextDataUrl,
      storagePath: nextStoragePath,
      reason: input.reason.trim() || `Sustitución gráfica (v${nextVersionNumber}).`,
      createdByUid: input.actorUid,
      createdByName: resolvedOperatorName,
      createdAtISO: nowISO,
    });
  }

  const nextOwnerName = input.ownerActor.holderName || input.ownerActor.name;
  const nextOwnerTitle = input.ownerActor.officialTitle || input.ownerActor.name;

  const noteParts: string[] = [];
  if (input.reason.trim()) noteParts.push(input.reason.trim());
  if (ownerChanged) {
    noteParts.push(
      `Reasignación de titular: ${input.signature.ownerName} -> ${nextOwnerName} (Motivo: ${input.ownerTransferReason || 'autorizado'}).`,
    );
  }
  if (imageReplaced) {
    noteParts.push(`Sustitución gráfica v${nextVersionNumber} (versión anterior preservada).`);
  }
  const combinedNote = sanitizeText(
    noteParts.join(' · ') || 'Actualización administrativa de firma.',
    300,
  );

  const entry: ResourceModificationEntry = {
    action: ownerChanged
      ? 'reasignacion_titular'
      : imageReplaced
        ? 'reemplazo_imagen_firma'
        : 'edicion_firma',
    status: input.status,
    note: combinedNote,
    changedByUid: input.actorUid,
    changedByName: sanitizeText(resolvedOperatorName, 120),
    changedAtISO: nowISO,
  };

  const statusChanged = input.status !== input.signature.status;
  const path = `institutionalSignatures/${input.signature.signatureId}`;
  try {
    await updateDoc(doc(db, 'institutionalSignatures', input.signature.signatureId), {
      ownerActorId: input.ownerActor.actorId,
      ownerActorType: input.ownerActor.actorType,
      ownerName: nextOwnerName,
      ownerTitle: nextOwnerTitle,
      label: cleanLabel,
      description: cleanDesc,
      captureMethod: nextCaptureMethod,
      originalFileUrl: nextOriginalUrl,
      transparentPngUrl: nextTransparentUrl,
      imageDataUrl: nextDataUrl,
      storagePath: nextStoragePath,
      status: input.status,
      validFrom: sanitizeText(input.validFrom, 40),
      validUntil: sanitizeText(input.validUntil, 40),
      usageConditions: sanitizeText(input.usageConditions, 1000),
      allowedDocumentCategories: input.allowedDocumentCategories.slice(0, 10),
      currentVersionNumber: nextVersionNumber,
      graphicVersionsCount: nextVersionsCount,
      ...(imageReplaced ? { lastGraphicReplacedAtISO: nowISO } : {}),
      ...(statusChanged
        ? {
            statusReason: combinedNote,
            statusChangedAtISO: nowISO,
            statusChangedByUid: input.actorUid,
            statusChangedByName: sanitizeText(resolvedOperatorName, 140),
            ...(input.status === 'suspended' || input.status === 'disabled'
              ? { suspendedAtISO: nowISO }
              : {}),
            ...(input.status === 'revoked' ? { revokedAtISO: nowISO } : {}),
          }
        : {}),
      modificationHistory: [...(input.signature.modificationHistory || []).slice(-48), entry],
      updatedAt: serverTimestamp(),
    });

    const primaryOp: IssuingCenterOperationType = ownerChanged
      ? 'owner_change'
      : imageReplaced
        ? 'image_replace'
        : statusChanged
          ? mapStatusToOperation(input.status)
          : 'update';

    await recordIssuingCenterHistoryEntry({
      resourceType: 'signature',
      resourceId: input.signature.signatureId,
      resourceLabel: cleanLabel,
      ownerActorId: input.ownerActor.actorId,
      ownerActorName: nextOwnerName,
      operation: primaryOp,
      timestampISO: nowISO,
      adminAccountUid: input.actorUid,
      adminAccountLabel: validation.adminAccountLabel,
      operatorName: resolvedOperatorName,
      operatorEmail: validation.operatorEmail || input.actorEmail,
      reason: ownerChanged ? input.ownerTransferReason || combinedNote : combinedNote,
      previousStatus: input.signature.status,
      newStatus: input.status,
      details: `${ownerChanged ? `Titular anterior: ${input.signature.ownerName} -> Nuevo titular: ${nextOwnerName}. ` : ''}${imageReplaced ? `Versión gráfica actualizada a v${nextVersionNumber} (versiones previas preservadas). ` : ''}Datos y condiciones actualizados.`,
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: primaryOp === 'owner_change' ? 'transfer_signature_owner' : 'update_graphic_signature',
      module: 'documentary_office',
      targetCollection: 'institutionalSignatures',
      targetId: input.signature.signatureId,
      summary: `Firma "${cleanLabel}" actualizada (${combinedNote}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateGraphicSignatureStatus(input: {
  signature: GraphicSignatureRecord;
  nextStatus: IssuingResourceStatus;
  validFrom?: string;
  validUntil?: string;
  usageConditions?: string;
  allowedDocumentCategories?: DocumentCategory[];
  note: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  const nextValidFrom =
    input.validFrom !== undefined ? input.validFrom : input.signature.validFrom;
  const nextValidUntil =
    input.validUntil !== undefined ? input.validUntil : input.signature.validUntil;

  const validation = await callCentroFirmasValidationEndpoint({
    action: 'signature_state',
    signatureId: input.signature.signatureId,
    nextStatus: input.nextStatus,
    validFrom: nextValidFrom,
    validUntil: nextValidUntil,
    reason: input.note,
  });

  const path = `institutionalSignatures/${input.signature.signatureId}`;
  const nowISO = validation.serverNowISO;
  const resolvedOperatorName = validation.operatorName || input.operatorName || input.actorEmail;
  const cleanNote = sanitizeText(input.note || `Estado actualizado a ${input.nextStatus}.`, 300);
  const entry: ResourceModificationEntry = {
    action: 'cambio_estado_o_vigencia',
    status: input.nextStatus,
    note: cleanNote,
    changedByUid: input.actorUid,
    changedByName: sanitizeText(resolvedOperatorName, 120),
    changedAtISO: nowISO,
  };

  try {
    await updateDoc(doc(db, 'institutionalSignatures', input.signature.signatureId), {
      status: input.nextStatus,
      validFrom: sanitizeText(nextValidFrom, 40),
      validUntil: sanitizeText(nextValidUntil, 40),
      usageConditions: sanitizeText(
        input.usageConditions !== undefined
          ? input.usageConditions
          : input.signature.usageConditions,
        1000,
      ),
      allowedDocumentCategories: (
        input.allowedDocumentCategories ?? input.signature.allowedDocumentCategories
      ).slice(0, 10),
      statusReason: sanitizeText(input.note, 600),
      statusChangedAtISO: nowISO,
      statusChangedByUid: input.actorUid,
      statusChangedByName: sanitizeText(resolvedOperatorName, 140),
      ...(input.nextStatus === 'suspended' || input.nextStatus === 'disabled'
        ? { suspendedAtISO: nowISO }
        : {}),
      ...(input.nextStatus === 'revoked' ? { revokedAtISO: nowISO } : {}),
      modificationHistory: [...(input.signature.modificationHistory || []).slice(-48), entry],
      updatedAt: serverTimestamp(),
    });

    await recordIssuingCenterHistoryEntry({
      resourceType: 'signature',
      resourceId: input.signature.signatureId,
      resourceLabel: input.signature.label,
      ownerActorId: input.signature.ownerActorId,
      ownerActorName: input.signature.ownerName,
      operation: mapStatusToOperation(input.nextStatus),
      timestampISO: nowISO,
      adminAccountUid: input.actorUid,
      adminAccountLabel: validation.adminAccountLabel,
      operatorName: resolvedOperatorName,
      operatorEmail: validation.operatorEmail || input.actorEmail,
      reason: cleanNote,
      previousStatus: validation.previousStatus || input.signature.status,
      newStatus: input.nextStatus,
      details: `Vigencia: ${nextValidFrom || 'inmediata'} -> ${nextValidUntil || 'sin término'}.`,
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `signature_status_${input.nextStatus}`,
      module: 'documentary_office',
      targetCollection: 'institutionalSignatures',
      targetId: input.signature.signatureId,
      summary: `Firma "${input.signature.label}" actualizada a ${input.nextStatus}: ${cleanNote}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteGraphicSignatureSafely(input: {
  signature: GraphicSignatureRecord;
  reason: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  const cleanReason = sanitizeText(
    input.reason || 'Eliminación de firma gráfica sin uso documental ni vinculación en servicios.',
    500,
  );
  const validation = await callCentroFirmasValidationEndpoint({
    action: 'delete_signature',
    signatureId: input.signature.signatureId,
  });

  const path = `institutionalSignatures/${input.signature.signatureId}`;
  try {
    const versions = await fetchGraphicResourceVersions(input.signature.signatureId).catch(() => []);
    for (const v of versions) {
      await deleteDoc(doc(db, 'issuingResourceVersions', v.versionId)).catch(() => {});
    }
    await deleteDoc(doc(db, 'institutionalSignatures', input.signature.signatureId));

    await recordIssuingCenterHistoryEntry({
      resourceType: 'signature',
      resourceId: input.signature.signatureId,
      resourceLabel: input.signature.label,
      ownerActorId: input.signature.ownerActorId,
      ownerActorName: input.signature.ownerName,
      operation: 'delete',
      timestampISO: validation.serverNowISO,
      adminAccountUid: input.actorUid,
      adminAccountLabel: validation.adminAccountLabel,
      operatorName: validation.operatorName || input.operatorName || input.actorEmail,
      operatorEmail: validation.operatorEmail || input.actorEmail,
      reason: cleanReason,
      previousStatus: input.signature.status,
      newStatus: 'deleted',
      details: `Eliminación física individual verificada sin dependencias (Titular: ${input.signature.ownerName}).`,
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'delete_graphic_signature',
      module: 'documentary_office',
      targetCollection: 'institutionalSignatures',
      targetId: input.signature.signatureId,
      summary: `Firma gráfica eliminada sin uso: "${input.signature.label}" (${input.signature.ownerName}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveInstitutionalSeal(input: {
  ownerActor: IssuingActorRecord;
  label: string;
  purpose: string;
  description: string;
  captureMethod?: 'drawn_canvas' | 'uploaded_cleaned';
  transparentPngBlob: Blob;
  imageDataUrl: string;
  originalFile?: File | null;
  status: IssuingResourceStatus;
  validFrom: string;
  validUntil: string;
  usageConditions: string;
  allowedDocumentCategories: DocumentCategory[];
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<string> {
  if (input.imageDataUrl.length > 340000) {
    throw new Error(
      'La imagen del sello excede el tamaño seguro para incrustación documental.',
    );
  }

  const validation = await callCentroFirmasValidationEndpoint({
    action: 'create_seal',
    ownerActorId: input.ownerActor.actorId,
    label: input.label,
    purpose: input.purpose,
    status: input.status,
    validFrom: input.validFrom,
    validUntil: input.validUntil,
  });

  const sealId = generateSafeId('seal');
  const uploaded = await tryUploadAssetPair({
    folder: 'seals',
    baseName: sealId,
    transparentPngBlob: input.transparentPngBlob,
    originalFile: input.originalFile,
  });

  const nowISO = validation.serverNowISO;
  const resolvedOperatorName = validation.operatorName || input.operatorName || input.actorEmail;
  const captureMethod = input.captureMethod || 'uploaded_cleaned';
  const payload = {
    sealId,
    ownerActorId: input.ownerActor.actorId,
    ownerActorType: input.ownerActor.actorType,
    ownerName: input.ownerActor.name,
    label: sanitizeText(input.label, 160),
    purpose: sanitizeText(input.purpose, 160),
    description: sanitizeText(input.description, 1000),
    originalFileUrl: uploaded.originalFileUrl,
    transparentPngUrl: uploaded.transparentPngUrl,
    imageDataUrl: input.imageDataUrl,
    storagePath: uploaded.storagePath,
    status: input.status,
    validFrom: sanitizeText(input.validFrom, 40),
    validUntil: sanitizeText(input.validUntil, 40),
    usageConditions: sanitizeText(input.usageConditions, 1000),
    allowedDocumentCategories: input.allowedDocumentCategories.slice(0, 10),
    registeredAtISO: nowISO,
    currentVersionNumber: 1,
    graphicVersionsCount: 1,
    statusReason: `Registro inicial (${RESOURCE_STATUS_LABELS[input.status] || input.status}).`,
    statusChangedAtISO: nowISO,
    statusChangedByUid: input.actorUid,
    statusChangedByName: sanitizeText(resolvedOperatorName, 140),
    modificationHistory: [
      {
        action: 'registro_sello_institucional',
        status: input.status,
        note: `Sello registrado para ${input.ownerActor.name} (${input.purpose}).`,
        changedByUid: input.actorUid,
        changedByName: sanitizeText(resolvedOperatorName, 120),
        changedAtISO: nowISO,
      },
    ],
    createdByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `institutionalSeals/${sealId}`;
  try {
    await setDoc(doc(db, 'institutionalSeals', sealId), payload);

    await saveGraphicResourceVersionEntry({
      resourceType: 'seal',
      resourceId: sealId,
      ownerActorId: input.ownerActor.actorId,
      versionNumber: 1,
      captureMethod,
      originalFileUrl: uploaded.originalFileUrl,
      transparentPngUrl: uploaded.transparentPngUrl,
      imageDataUrl: input.imageDataUrl,
      storagePath: uploaded.storagePath,
      reason: 'Registro gráfico inicial del sello (v1).',
      createdByUid: input.actorUid,
      createdByName: resolvedOperatorName,
      createdAtISO: nowISO,
    });

    await recordIssuingCenterHistoryEntry({
      resourceType: 'seal',
      resourceId: sealId,
      resourceLabel: payload.label,
      ownerActorId: input.ownerActor.actorId,
      ownerActorName: input.ownerActor.name,
      operation: 'create',
      timestampISO: nowISO,
      adminAccountUid: input.actorUid,
      adminAccountLabel: validation.adminAccountLabel,
      operatorName: resolvedOperatorName,
      operatorEmail: validation.operatorEmail || input.actorEmail,
      reason: `Registro inicial de sello institucional (${payload.purpose}).`,
      previousStatus: 'new',
      newStatus: payload.status,
      details: `Titular: ${input.ownerActor.name} (${input.ownerActor.code}). Vigencia: ${payload.validFrom || 'inmediata'} -> ${payload.validUntil || 'sin término'}.`,
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'register_institutional_seal',
      module: 'documentary_office',
      targetCollection: 'institutionalSeals',
      targetId: sealId,
      summary: `Sello "${payload.label}" (${payload.purpose}) registrado para ${payload.ownerName}.`,
    });
    return sealId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateInstitutionalSealFull(input: {
  seal: InstitutionalSealRecord;
  ownerActor: IssuingActorRecord;
  label: string;
  purpose: string;
  description: string;
  status: IssuingResourceStatus;
  validFrom: string;
  validUntil: string;
  usageConditions: string;
  allowedDocumentCategories: DocumentCategory[];
  ownerTransferReason?: string;
  reason: string;
  replacementGraphic?: {
    captureMethod?: 'drawn_canvas' | 'uploaded_cleaned';
    transparentPngBlob: Blob;
    imageDataUrl: string;
    originalFile?: File | null;
  } | null;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  if (input.replacementGraphic && input.replacementGraphic.imageDataUrl.length > 340000) {
    throw new Error(
      'La nueva imagen del sello excede el tamaño seguro para incrustación documental.',
    );
  }

  const validation = await callCentroFirmasValidationEndpoint({
    action: 'edit_seal',
    sealId: input.seal.sealId,
    ownerActorId: input.ownerActor.actorId,
    label: input.label,
    purpose: input.purpose,
    status: input.status,
    validFrom: input.validFrom,
    validUntil: input.validUntil,
    ownerTransferReason: input.ownerTransferReason || '',
  });

  const nowISO = validation.serverNowISO;
  const resolvedOperatorName = validation.operatorName || input.operatorName || input.actorEmail;
  const cleanLabel = sanitizeText(input.label, 160);
  const cleanPurpose = sanitizeText(input.purpose, 160);
  const cleanDescription = sanitizeText(input.description, 1000);
  const ownerChanged = input.ownerActor.actorId !== input.seal.ownerActorId;
  const imageReplaced = Boolean(input.replacementGraphic);

  let nextOriginalUrl = input.seal.originalFileUrl;
  let nextTransparentUrl = input.seal.transparentPngUrl;
  let nextDataUrl = input.seal.imageDataUrl;
  let nextStoragePath = input.seal.storagePath;
  const currentVersion = input.seal.currentVersionNumber || 1;
  let nextVersionNumber = currentVersion;
  let nextVersionsCount = input.seal.graphicVersionsCount || currentVersion;

  if (input.replacementGraphic) {
    const existingVersions = await fetchGraphicResourceVersions(input.seal.sealId);
    if (existingVersions.length === 0 && input.seal.imageDataUrl) {
      await saveGraphicResourceVersionEntry({
        resourceType: 'seal',
        resourceId: input.seal.sealId,
        ownerActorId: input.seal.ownerActorId,
        versionNumber: 1,
        captureMethod: 'uploaded_cleaned',
        originalFileUrl: input.seal.originalFileUrl || '',
        transparentPngUrl: input.seal.transparentPngUrl || '',
        imageDataUrl: input.seal.imageDataUrl,
        storagePath: input.seal.storagePath || '',
        reason: 'Versión original conservada antes de sustitución gráfica.',
        createdByUid: input.seal.createdByUid || input.actorUid,
        createdByName: input.seal.ownerName || resolvedOperatorName,
        createdAtISO: input.seal.registeredAtISO || nowISO,
      });
    }

    nextVersionNumber = Math.max(currentVersion + 1, existingVersions.length + 1);
    nextVersionsCount = nextVersionNumber;

    const uploaded = await tryUploadAssetPair({
      folder: 'seals',
      baseName: `${input.seal.sealId}_v${nextVersionNumber}_${Date.now()}`,
      transparentPngBlob: input.replacementGraphic.transparentPngBlob,
      originalFile: input.replacementGraphic.originalFile,
    });
    nextOriginalUrl = uploaded.originalFileUrl || input.seal.originalFileUrl;
    nextTransparentUrl = uploaded.transparentPngUrl || '';
    nextStoragePath = uploaded.storagePath || '';
    nextDataUrl = input.replacementGraphic.imageDataUrl;

    await saveGraphicResourceVersionEntry({
      resourceType: 'seal',
      resourceId: input.seal.sealId,
      ownerActorId: input.ownerActor.actorId,
      versionNumber: nextVersionNumber,
      captureMethod: input.replacementGraphic.captureMethod || 'uploaded_cleaned',
      originalFileUrl: nextOriginalUrl,
      transparentPngUrl: nextTransparentUrl,
      imageDataUrl: nextDataUrl,
      storagePath: nextStoragePath,
      reason: input.reason.trim() || `Sustitución gráfica del sello (v${nextVersionNumber}).`,
      createdByUid: input.actorUid,
      createdByName: resolvedOperatorName,
      createdAtISO: nowISO,
    });
  }

  const noteParts: string[] = [];
  if (input.reason.trim()) noteParts.push(input.reason.trim());
  if (ownerChanged) {
    noteParts.push(
      `Reasignación de titularidad: ${input.seal.ownerName} -> ${input.ownerActor.name} (Motivo: ${input.ownerTransferReason || 'autorizado'}).`,
    );
  }
  if (imageReplaced) {
    noteParts.push(`Sustitución gráfica v${nextVersionNumber} (versión anterior preservada).`);
  }
  const combinedNote = sanitizeText(
    noteParts.join(' · ') || 'Actualización administrativa del sello.',
    300,
  );

  const entry: ResourceModificationEntry = {
    action: ownerChanged
      ? 'reasignacion_titular_sello'
      : imageReplaced
        ? 'reemplazo_imagen_sello'
        : 'edicion_sello',
    status: input.status,
    note: combinedNote,
    changedByUid: input.actorUid,
    changedByName: sanitizeText(resolvedOperatorName, 120),
    changedAtISO: nowISO,
  };

  const statusChanged = input.status !== input.seal.status;
  const path = `institutionalSeals/${input.seal.sealId}`;
  try {
    await updateDoc(doc(db, 'institutionalSeals', input.seal.sealId), {
      ownerActorId: input.ownerActor.actorId,
      ownerActorType: input.ownerActor.actorType,
      ownerName: input.ownerActor.name,
      label: cleanLabel,
      purpose: cleanPurpose,
      description: cleanDescription,
      originalFileUrl: nextOriginalUrl,
      transparentPngUrl: nextTransparentUrl,
      imageDataUrl: nextDataUrl,
      storagePath: nextStoragePath,
      status: input.status,
      validFrom: sanitizeText(input.validFrom, 40),
      validUntil: sanitizeText(input.validUntil, 40),
      usageConditions: sanitizeText(input.usageConditions, 1000),
      allowedDocumentCategories: input.allowedDocumentCategories.slice(0, 10),
      currentVersionNumber: nextVersionNumber,
      graphicVersionsCount: nextVersionsCount,
      ...(imageReplaced ? { lastGraphicReplacedAtISO: nowISO } : {}),
      ...(statusChanged
        ? {
            statusReason: combinedNote,
            statusChangedAtISO: nowISO,
            statusChangedByUid: input.actorUid,
            statusChangedByName: sanitizeText(resolvedOperatorName, 140),
            ...(input.status === 'suspended' || input.status === 'disabled'
              ? { suspendedAtISO: nowISO }
              : {}),
            ...(input.status === 'revoked' ? { revokedAtISO: nowISO } : {}),
          }
        : {}),
      modificationHistory: [...(input.seal.modificationHistory || []).slice(-48), entry],
      updatedAt: serverTimestamp(),
    });

    const primaryOp: IssuingCenterOperationType = ownerChanged
      ? 'owner_change'
      : imageReplaced
        ? 'image_replace'
        : statusChanged
          ? mapStatusToOperation(input.status)
          : 'update';

    await recordIssuingCenterHistoryEntry({
      resourceType: 'seal',
      resourceId: input.seal.sealId,
      resourceLabel: cleanLabel,
      ownerActorId: input.ownerActor.actorId,
      ownerActorName: input.ownerActor.name,
      operation: primaryOp,
      timestampISO: nowISO,
      adminAccountUid: input.actorUid,
      adminAccountLabel: validation.adminAccountLabel,
      operatorName: resolvedOperatorName,
      operatorEmail: validation.operatorEmail || input.actorEmail,
      reason: ownerChanged ? input.ownerTransferReason || combinedNote : combinedNote,
      previousStatus: input.seal.status,
      newStatus: input.status,
      details: `Propósito: ${cleanPurpose}. ${ownerChanged ? `Titular anterior: ${input.seal.ownerName} -> ${input.ownerActor.name}. ` : ''}${imageReplaced ? `Versión gráfica actualizada a v${nextVersionNumber} (anteriores preservadas).` : ''}`,
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: primaryOp === 'owner_change' ? 'transfer_seal_owner' : 'update_institutional_seal',
      module: 'documentary_office',
      targetCollection: 'institutionalSeals',
      targetId: input.seal.sealId,
      summary: `Sello "${cleanLabel}" actualizado (${combinedNote}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateInstitutionalSealStatus(input: {
  seal: InstitutionalSealRecord;
  nextStatus: IssuingResourceStatus;
  purpose?: string;
  description?: string;
  validFrom?: string;
  validUntil?: string;
  usageConditions?: string;
  allowedDocumentCategories?: DocumentCategory[];
  note: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  const nextValidFrom = input.validFrom !== undefined ? input.validFrom : input.seal.validFrom;
  const nextValidUntil =
    input.validUntil !== undefined ? input.validUntil : input.seal.validUntil;

  const validation = await callCentroFirmasValidationEndpoint({
    action: 'seal_state',
    sealId: input.seal.sealId,
    nextStatus: input.nextStatus,
    validFrom: nextValidFrom,
    validUntil: nextValidUntil,
    reason: input.note,
  });

  const path = `institutionalSeals/${input.seal.sealId}`;
  const nowISO = validation.serverNowISO;
  const resolvedOperatorName = validation.operatorName || input.operatorName || input.actorEmail;
  const cleanNote = sanitizeText(input.note || `Estado actualizado a ${input.nextStatus}.`, 300);
  const entry: ResourceModificationEntry = {
    action: 'cambio_estado_o_condiciones',
    status: input.nextStatus,
    note: cleanNote,
    changedByUid: input.actorUid,
    changedByName: sanitizeText(resolvedOperatorName, 120),
    changedAtISO: nowISO,
  };

  try {
    await updateDoc(doc(db, 'institutionalSeals', input.seal.sealId), {
      status: input.nextStatus,
      purpose: sanitizeText(
        input.purpose !== undefined ? input.purpose : input.seal.purpose,
        160,
      ),
      description: sanitizeText(
        input.description !== undefined ? input.description : input.seal.description,
        1000,
      ),
      validFrom: sanitizeText(nextValidFrom, 40),
      validUntil: sanitizeText(nextValidUntil, 40),
      usageConditions: sanitizeText(
        input.usageConditions !== undefined
          ? input.usageConditions
          : input.seal.usageConditions,
        1000,
      ),
      allowedDocumentCategories: (
        input.allowedDocumentCategories ?? input.seal.allowedDocumentCategories
      ).slice(0, 10),
      statusReason: sanitizeText(input.note, 600),
      statusChangedAtISO: nowISO,
      statusChangedByUid: input.actorUid,
      statusChangedByName: sanitizeText(resolvedOperatorName, 140),
      ...(input.nextStatus === 'suspended' || input.nextStatus === 'disabled'
        ? { suspendedAtISO: nowISO }
        : {}),
      ...(input.nextStatus === 'revoked' ? { revokedAtISO: nowISO } : {}),
      modificationHistory: [...(input.seal.modificationHistory || []).slice(-48), entry],
      updatedAt: serverTimestamp(),
    });

    await recordIssuingCenterHistoryEntry({
      resourceType: 'seal',
      resourceId: input.seal.sealId,
      resourceLabel: input.seal.label,
      ownerActorId: input.seal.ownerActorId,
      ownerActorName: input.seal.ownerName,
      operation: mapStatusToOperation(input.nextStatus),
      timestampISO: nowISO,
      adminAccountUid: input.actorUid,
      adminAccountLabel: validation.adminAccountLabel,
      operatorName: resolvedOperatorName,
      operatorEmail: validation.operatorEmail || input.actorEmail,
      reason: cleanNote,
      previousStatus: validation.previousStatus || input.seal.status,
      newStatus: input.nextStatus,
      details: `Vigencia: ${nextValidFrom || 'inmediata'} -> ${nextValidUntil || 'sin término'}.`,
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `seal_status_${input.nextStatus}`,
      module: 'documentary_office',
      targetCollection: 'institutionalSeals',
      targetId: input.seal.sealId,
      summary: `Sello "${input.seal.label}" actualizado a ${input.nextStatus}: ${cleanNote}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInstitutionalSealSafely(input: {
  seal: InstitutionalSealRecord;
  reason: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  const cleanReason = sanitizeText(
    input.reason || 'Eliminación individual de sello sin uso documental ni en servicios.',
    500,
  );
  const validation = await callCentroFirmasValidationEndpoint({
    action: 'delete_seal',
    sealId: input.seal.sealId,
  });

  const path = `institutionalSeals/${input.seal.sealId}`;
  try {
    const versions = await fetchGraphicResourceVersions(input.seal.sealId).catch(() => []);
    for (const v of versions) {
      await deleteDoc(doc(db, 'issuingResourceVersions', v.versionId)).catch(() => {});
    }
    await deleteDoc(doc(db, 'institutionalSeals', input.seal.sealId));

    await recordIssuingCenterHistoryEntry({
      resourceType: 'seal',
      resourceId: input.seal.sealId,
      resourceLabel: input.seal.label,
      ownerActorId: input.seal.ownerActorId,
      ownerActorName: input.seal.ownerName,
      operation: 'delete',
      timestampISO: validation.serverNowISO,
      adminAccountUid: input.actorUid,
      adminAccountLabel: validation.adminAccountLabel,
      operatorName: validation.operatorName || input.operatorName || input.actorEmail,
      operatorEmail: validation.operatorEmail || input.actorEmail,
      reason: cleanReason,
      previousStatus: input.seal.status,
      newStatus: 'deleted',
      details: `Eliminación física individual verificada sin dependencias (Titular: ${input.seal.ownerName}, Propósito: ${input.seal.purpose}).`,
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'delete_institutional_seal',
      module: 'documentary_office',
      targetCollection: 'institutionalSeals',
      targetId: input.seal.sealId,
      summary: `Sello institucional eliminado sin uso: "${input.seal.label}" (${input.seal.ownerName}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
