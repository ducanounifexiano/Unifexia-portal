import {
  collection,
  doc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../config';
import { handleFirestoreError, OperationType } from '../errorHandler';
import { CANONICAL_INSTITUTIONAL_SERVICES } from '../../institutionalServicesCatalog';
import {
  createDefaultFolioConfig,
  createDefaultTemplateConfig,
} from '../../documentUtils/documentRenderer';
import {
  LEGACY_CONSOLIDATION_DISMISS_ACTION,
  LEGACY_CONSOLIDATION_DISMISS_TARGET_ID,
  LEGACY_CONSOLIDATION_MIGRATE_ACTION,
  buildDismissalAuditSummary,
  resolveDismissedLegacyServiceKeys,
  type ConsolidationAuditLogLike,
} from '../../documentUtils/legacyConsolidationState';
import { mapLegacyCategoryToOfficial } from '../../documentLabels';
import { generateSafeId, sanitizeText } from '../../validation/schemas';
import {
  createDefaultEmissionRules,
  createDefaultServicePermissions,
} from './documentationService';
import type {
  DocumentCategory,
  DocumentServiceRecord,
  DynamicFormField,
  InstitutionalCallRecord,
  InstitutionalServiceRecord,
  IssuingActorRecord,
  OfficialDocumentCategory,
  TargetLocationEntry,
} from '../../../types/portal';

export interface MigrationExecutionReport {
  alreadyMigratedCount: number;
  migratedToDocumentationCount: number;
  migratedToCallsCount: number;
  seededIssuingActorsCount: number;
  citizenshipPreservedIds: string[];
  details: string[];
}

function mapLegacySectionToTargetLocations(
  section: string,
  legacyServiceId: string,
): TargetLocationEntry[] {
  if (legacyServiceId === 'svc_official_certificate') {
    return [
      {
        scope: 'public_page',
        routeKey: 'inicio',
        label: 'Portal Público — Inicio',
      },
      {
        scope: 'public_section',
        routeKey: 'ciudadania',
        label: 'Portal Público — Ciudadanía y Documentación',
      },
      {
        scope: 'member_space',
        routeKey: 'mis-solicitudes',
        label: 'Mi Espacio — Mis Solicitudes',
      },
    ];
  }

  switch (section) {
    case 'ciudadania':
      return [
        {
          scope: 'public_section',
          routeKey: 'ciudadania',
          label: 'Portal Público — Ciudadanía y Documentación',
        },
        {
          scope: 'member_space',
          routeKey: 'mis-solicitudes',
          label: 'Mi Espacio — Mis Solicitudes',
        },
      ];
    case 'nobleza':
      return [
        {
          scope: 'public_section',
          routeKey: 'nobleza',
          label: 'Portal Público — Nobleza',
        },
      ];
    case 'clero':
      return [
        {
          scope: 'public_section',
          routeKey: 'clero',
          label: 'Portal Público — Clero',
        },
      ];
    case 'fuerzas-ducanes':
      return [
        {
          scope: 'public_section',
          routeKey: 'fuerzas-ducanes',
          label: 'Portal Público — Fuerzas Ducanes',
        },
      ];
    default:
      return [
        {
          scope: 'public_section',
          routeKey: 'ciudadania',
          label: 'Portal Público — Ciudadanía y Documentación',
        },
      ];
  }
}

function inferDocCategoryFromLegacy(svc: InstitutionalServiceRecord): DocumentCategory {
  if (svc.serviceId === 'svc_citizen_credential') return 'citizen_credential';
  if (svc.serviceId === 'svc_official_certificate') return 'certificate';
  return 'institutional';
}

function inferDefaultFieldsForDocService(svc: InstitutionalServiceRecord): DynamicFormField[] {
  if (svc.serviceId === 'svc_citizen_credential') {
    return [
      {
        fieldId: 'fld_cred_nombre',
        label: 'Nombre legal verificado del ciudadano',
        variableKey: 'nombre_legal',
        type: 'text',
        required: true,
        placeholder: 'Nombre completo tal como obra en padrón',
      },
      {
        fieldId: 'fld_cred_registro',
        label: 'Número de registro ciudadano',
        variableKey: 'numero_registro',
        type: 'text',
        required: false,
        placeholder: 'Ej. UNX-CIT-0001 (si ya posee registro)',
      },
      {
        fieldId: 'fld_cred_foto',
        label: 'Fotografía o enlace institucional de respaldo',
        variableKey: 'foto_titular',
        type: 'photo',
        required: false,
        placeholder: 'URL HTTPS o referencia de retrato',
      },
    ];
  }
  return [
    {
      fieldId: 'fld_cert_motivo',
      label: 'Objeto o constancia solicitada',
      variableKey: 'objeto_certificado',
      type: 'text',
      required: true,
      placeholder: 'Ej. Constancia de ciudadanía activa / certificación oficial',
    },
    {
      fieldId: 'fld_cert_detalle',
      label: 'Observaciones o respaldo documental',
      variableKey: 'detalle_respaldo',
      type: 'text',
      required: false,
      placeholder: 'Datos adicionales para la autoridad emisora',
    },
  ];
}

/**
 * Migra de manera idempotente y sin pérdida de datos los registros existentes del antiguo
 * módulo Servicios (`institutionalServices` + catálogo canónico previo) hacia Documentación,
 * Convocatorias y entidades base de Centro de Firmas y Sellos.
 * Nunca borra documentos históricos de `institutionalServices`.
 */
export async function migrateLegacyServicesToNewModules(input: {
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<MigrationExecutionReport> {
  const report: MigrationExecutionReport = {
    alreadyMigratedCount: 0,
    migratedToDocumentationCount: 0,
    migratedToCallsCount: 0,
    seededIssuingActorsCount: 0,
    citizenshipPreservedIds: ['svc_citizenship', 'svc_identity_correction'],
    details: [],
  };

  try {
    const [legacySnap, docServicesSnap, callsSnap, actorsSnap] = await Promise.all([
      getDocs(collection(db, 'institutionalServices')),
      getDocs(collection(db, 'documentServices')),
      getDocs(collection(db, 'calls')),
      getDocs(collection(db, 'issuingActors')),
    ]);

    const existingDocServices = docServicesSnap.docs.map(
      (d) => d.data() as DocumentServiceRecord,
    );
    const existingCalls = callsSnap.docs.map((d) => d.data() as InstitutionalCallRecord);
    const existingActors = actorsSnap.docs.map((d) => d.data() as IssuingActorRecord);

    const migratedDocLegacyIds = new Set(
      existingDocServices
        .map((s) => s.migratedFromLegacyServiceId)
        .filter((x): x is string => Boolean(x)),
    );
    const migratedCallLegacyIds = new Set(
      existingCalls
        .map((c) => c.migratedFromLegacyServiceId)
        .filter((x): x is string => Boolean(x)),
    );

    // Combinar registros persistidos en Firestore con el catálogo canónico previo
    const legacyById = new Map<string, InstitutionalServiceRecord>();
    for (const d of legacySnap.docs) {
      const rec = d.data() as InstitutionalServiceRecord;
      legacyById.set(rec.serviceId, rec);
    }
    for (const c of CANONICAL_INSTITUTIONAL_SERVICES) {
      if (!legacyById.has(c.serviceId)) {
        legacyById.set(c.serviceId, {
          ...c,
          updatedByUid: 'canonical_migration',
          updatedAt: null,
        });
      }
    }

    const batch = writeBatch(db);
    let hasWrites = false;

    // 1. Asegurar actores emisores institucionales base en Centro de Firmas y Sellos si no existen
    const defaultEntityId = 'act_entidad_unifexia';
    const defaultAuthorityId = 'act_aut_centro_firmas';
    const existingActorIds = new Set(existingActors.map((a) => a.actorId));
    const nowISO = new Date().toISOString();

    if (!existingActorIds.has(defaultEntityId)) {
      hasWrites = true;
      report.seededIssuingActorsCount++;
      batch.set(doc(db, 'issuingActors', defaultEntityId), {
        actorId: defaultEntityId,
        actorType: 'institution',
        code: 'UNX-INST-01',
        name: 'Ducanado Republicano Samaritano Soberano de Unifexia',
        officialTitle: 'Institución Soberana Emisora',
        holderName: '',
        parentEntityId: '',
        parentEntityName: '',
        linkedAuthorityRecordId: '',
        description:
          'Entidad institucional principal migrada automáticamente para respaldo documental oficial.',
        status: 'active',
        modificationHistory: [
          {
            action: 'migracion_inicial',
            status: 'active',
            note: 'Entidad base creada durante la reorganización de módulos institucionales.',
            changedByUid: input.actorUid,
            changedByName: sanitizeText(input.operatorName || input.actorEmail, 120),
            changedAtISO: nowISO,
          },
        ],
        createdByUid: input.actorUid,
        updatedByUid: input.actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (!existingActorIds.has(defaultAuthorityId)) {
      hasWrites = true;
      report.seededIssuingActorsCount++;
      batch.set(doc(db, 'issuingActors', defaultAuthorityId), {
        actorId: defaultAuthorityId,
        actorType: 'authority',
        code: 'UNX-AUT-DOC',
        name: 'Autoridad Documental Central',
        officialTitle: 'Dirección del Centro de Firmas y Sellos',
        holderName: 'Titular Designado por el Ducanado',
        parentEntityId: defaultEntityId,
        parentEntityName: 'Ducanado Republicano Samaritano Soberano de Unifexia',
        linkedAuthorityRecordId: '',
        description:
          'Autoridad emisora base creada durante la reorganización de Oficina Documental a Centro de Firmas y Sellos.',
        status: 'active',
        modificationHistory: [
          {
            action: 'migracion_inicial',
            status: 'active',
            note: 'Autoridad base creada durante la migración sin firmas ni sellos simulados.',
            changedByUid: input.actorUid,
            changedByName: sanitizeText(input.operatorName || input.actorEmail, 120),
            changedAtISO: nowISO,
          },
        ],
        createdByUid: input.actorUid,
        updatedByUid: input.actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // 2. Migrar cada servicio legado
    for (const svc of legacyById.values()) {
      // Ciudadanía e Identidad se mantienen operativas directamente como trámites registrales ciudadanos
      if (
        svc.serviceId === 'svc_citizenship' ||
        svc.serviceId === 'svc_identity_correction'
      ) {
        report.details.push(
          `${svc.code} (${svc.title}): conservado como procedimiento registral directo en Ciudadanía y Documentación / Solicitudes.`,
        );
        continue;
      }

      const isDocumentary =
        svc.applicationType === 'documentation' ||
        svc.serviceId === 'svc_citizen_credential' ||
        svc.serviceId === 'svc_official_certificate';

      if (isDocumentary) {
        if (migratedDocLegacyIds.has(svc.serviceId)) {
          report.alreadyMigratedCount++;
          continue;
        }
        const docServiceId = `dsvc_${svc.serviceId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const locations = mapLegacySectionToTargetLocations(svc.section, svc.serviceId);
        const category = inferDocCategoryFromLegacy(svc);
        const mappedOfficial = mapLegacyCategoryToOfficial(category);
        const categories: OfficialDocumentCategory[] = mappedOfficial
          ? [mappedOfficial]
          : [];
        const folioPrefix =
          svc.serviceId === 'svc_citizen_credential' ? 'UNX-CRED' : 'UNX-CERT';
        const emissionConfig = {
          ...createDefaultEmissionRules(),
          allowedModes: ['manual', 'semi_automatic'] as DocumentServiceRecord['emissionConfig']['allowedModes'],
          folioPrefix,
          defaultAccessTier:
            svc.serviceId === 'svc_citizen_credential'
              ? ('citizen' as const)
              : ('private_owner' as const),
        };

        hasWrites = true;
        report.migratedToDocumentationCount++;
        report.details.push(
          `${svc.code} (${svc.title}) -> migrado a Documentación (${docServiceId})${
            mappedOfficial ? '' : ' [requiere revisión de categoría oficial]'
          }.`,
        );

        batch.set(doc(db, 'documentServices', docServiceId), {
          serviceId: docServiceId,
          code: sanitizeText(svc.code, 48).toUpperCase(),
          name: sanitizeText(svc.title, 180),
          category,
          categories,
          needsCategoryReview: !mappedOfficial,
          shortDescription: sanitizeText(svc.summary, 1200),
          eyebrow: sanitizeText(svc.eyebrow || 'Documentación oficial', 80),
          ctaLabel: sanitizeText(svc.ctaLabel, 100),
          visibilityScope: 'public',
          locations,
          allowedAccountCategories: [],
          status:
            svc.availabilityStatus === 'suspended'
              ? 'disabled'
              : svc.isPubliclyVisible
                ? 'published'
                : 'enabled',
          generalRules: sanitizeText(
            `${svc.requirementsNote}\nResponsable heredado: ${svc.responsibleBody}`,
            2000,
          ),
          issuerEntityId: defaultEntityId,
          issuerEntityName: 'Ducanado Republicano Samaritano Soberano de Unifexia',
          issuerAuthorityId: defaultAuthorityId,
          issuerAuthorityName: 'Autoridad Documental Central',
          issuerAuthorityTitle: 'Dirección del Centro de Firmas y Sellos',
          requiresForm: true,
          formFields: inferDefaultFieldsForDocService(svc),
          formSections: [],
          folioConfig: createDefaultFolioConfig(folioPrefix),
          templateConfig: createDefaultTemplateConfig(svc.title),
          emissionConfig,
          servicePermissions: createDefaultServicePermissions(),
          migratedFromLegacyServiceId: svc.serviceId,
          orderIndex: svc.orderIndex,
          createdByUid: input.actorUid,
          updatedByUid: input.actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        // Servicios de postulación / ámbitos corporativos -> Convocatorias independientes
        if (migratedCallLegacyIds.has(svc.serviceId)) {
          report.alreadyMigratedCount++;
          continue;
        }
        const callId = `call_${svc.serviceId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
        const callCategory: InstitutionalCallRecord['category'] =
          svc.applicationType === 'nobility'
            ? 'nobility'
            : svc.applicationType === 'clergy'
              ? 'clergy'
              : svc.applicationType === 'ducanes_forces'
                ? 'ducanes_forces'
                : 'administrative';

        hasWrites = true;
        report.migratedToCallsCount++;
        report.details.push(
          `${svc.code} (${svc.title}) -> migrado a Convocatorias (${callId}).`,
        );

        batch.set(doc(db, 'calls', callId), {
          callId,
          code: sanitizeText(svc.code, 48).toUpperCase(),
          title: sanitizeText(svc.title, 200),
          category: callCategory,
          description: sanitizeText(svc.summary, 4000),
          requirements: sanitizeText(svc.requirementsNote, 3000),
          openDate: nowISO.slice(0, 10),
          closeDate: '',
          evaluationDeadline: '',
          resultsPublishDate: '',
          status:
            svc.availabilityStatus === 'suspended'
              ? 'closed'
              : svc.isPubliclyVisible
                ? 'published'
                : 'enabled',
          visibilityScope: 'public',
          locations: mapLegacySectionToTargetLocations(svc.section, svc.serviceId),
          allowedAccountCategories: [],
          responsibleBody: sanitizeText(svc.responsibleBody, 160),
          ctaLabel: sanitizeText(svc.ctaLabel, 100),
          requiresForm: true,
          formFields: [
            {
              fieldId: 'fld_call_motivo',
              label: 'Exposición de motivos y antecedentes',
              variableKey: 'exposicion_motivos',
              type: 'text',
              required: true,
              placeholder: 'Describa su trayectoria, méritos o solicitud formal',
            },
          ],
          evaluationCriteria: [
            {
              criterionId: 'crit_cumplimiento',
              name: 'Cumplimiento de requisitos institucionales',
              maxScore: 50,
              weight: 50,
              description: 'Verificación de elegibilidad y documentación presentada.',
            },
            {
              criterionId: 'crit_idoneidad',
              name: 'Idoneidad y evaluación de autoridad competente',
              maxScore: 50,
              weight: 50,
              description: 'Valoración del órgano evaluador correspondiente.',
            },
          ],
          resultsPublished: false,
          resultsSummary: '',
          permissions: {
            allowEvaluatorCategories: ['master_admin', 'governmental_admin', 'honorific_admin'],
            allowResultPublisherCategories: ['master_admin', 'governmental_admin'],
            allowEvaluatorAdminUids: [],
            allowPublisherAdminUids: [],
          },
          migratedFromLegacyServiceId: svc.serviceId,
          createdByUid: input.actorUid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    if (hasWrites) {
      const logId = generateSafeId('log');
      batch.set(doc(db, 'auditLogs', logId), {
        logId,
        actorUid: input.actorUid,
        actorEmail: input.actorEmail.slice(0, 254),
        adminAccountLabel: 'Administración',
        operatorId: input.actorUid,
        operatorName: sanitizeText(input.operatorName || input.actorEmail, 120),
        operatorEmail: input.actorEmail.slice(0, 254),
        action: LEGACY_CONSOLIDATION_MIGRATE_ACTION,
        module: 'documents',
        targetCollection: 'documentServices',
        targetId: 'legacy_services_migration',
        summary: `Migración integral desde Servicios: ${report.migratedToDocumentationCount} a Documentación, ${report.migratedToCallsCount} a Convocatorias, ${report.seededIssuingActorsCount} actores emisores base.`,
        createdAt: serverTimestamp(),
      });
      await batch.commit();
    }

    clearLocalDismissedLegacyMirror();
    return report;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'documentServices');
  }
}

const LOCAL_DISMISSED_LEGACY_STORAGE_KEY = 'unifexia_dismissed_legacy_doc_keys_v1';

function readLocalDismissedLegacyMirror(): Set<string> {
  if (typeof window === 'undefined' || !window.localStorage) return new Set();
  try {
    const raw = window.localStorage.getItem(LOCAL_DISMISSED_LEGACY_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((item): item is string => typeof item === 'string'));
  } catch {
    return new Set();
  }
}

function writeLocalDismissedLegacyMirror(keys: Iterable<string>): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      LOCAL_DISMISSED_LEGACY_STORAGE_KEY,
      JSON.stringify(Array.from(new Set(keys))),
    );
  } catch {
    // Ignorar errores de almacenamiento local restringido
  }
}

function clearLocalDismissedLegacyMirror(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(LOCAL_DISMISSED_LEGACY_STORAGE_KEY);
  } catch {
    // Ignorar errores de almacenamiento local restringido
  }
}

/**
 * Consulta las claves de consolidación heredada descartadas voluntariamente
 * desde los asientos de auditoría en Firestore (con respaldo local si falla lectura).
 */
export async function fetchDismissedLegacyServiceKeys(): Promise<Set<string>> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'auditLogs'),
        where('action', 'in', [
          LEGACY_CONSOLIDATION_DISMISS_ACTION,
          LEGACY_CONSOLIDATION_MIGRATE_ACTION,
        ]),
      ),
    );
    const logs = snap.docs.map((d) => d.data() as ConsolidationAuditLogLike);
    const resolved = resolveDismissedLegacyServiceKeys(logs);
    if (resolved.size > 0) {
      writeLocalDismissedLegacyMirror(resolved);
    } else {
      clearLocalDismissedLegacyMirror();
    }
    return resolved;
  } catch {
    return readLocalDismissedLegacyMirror();
  }
}

/**
 * Registra que el administrador decidió «No consolidar» tras eliminar un servicio
 * de forma voluntaria, ocultando el aviso de forma persistente sin recrear servicios.
 */
export async function dismissPendingLegacyServiceConsolidation(input: {
  actorUid: string;
  actorEmail: string;
  operatorName: string;
  dismissedKeys: string[];
}): Promise<void> {
  const cleanKeys = Array.from(new Set(input.dismissedKeys.filter(Boolean)));
  const existingLocal = readLocalDismissedLegacyMirror();
  for (const key of cleanKeys) existingLocal.add(key);
  writeLocalDismissedLegacyMirror(existingLocal);

  const logId = generateSafeId('log');
  try {
    await setDoc(doc(db, 'auditLogs', logId), {
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail.slice(0, 254),
      adminAccountLabel: 'Administración',
      operatorId: input.actorUid,
      operatorName: sanitizeText(input.operatorName || input.actorEmail, 120),
      operatorEmail: input.actorEmail.slice(0, 254),
      action: LEGACY_CONSOLIDATION_DISMISS_ACTION,
      module: 'documents',
      targetCollection: 'documentServices',
      targetId: LEGACY_CONSOLIDATION_DISMISS_TARGET_ID,
      summary: buildDismissalAuditSummary(cleanKeys),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'auditLogs');
  }
}
