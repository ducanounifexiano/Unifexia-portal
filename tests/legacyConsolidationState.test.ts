/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_CATALOG_LEGACY_KEY,
  LEGACY_CONSOLIDATION_DISMISS_ACTION,
  LEGACY_CONSOLIDATION_MIGRATE_ACTION,
  buildDismissalAuditSummary,
  computePendingLegacyServiceKeys,
  filterUndismissedLegacyServiceKeys,
  parseDismissalAuditSummary,
  resolveDismissedLegacyServiceKeys,
} from '../src/lib/documentUtils/legacyConsolidationState.ts';
import type {
  DocumentServiceRecord,
  InstitutionalServiceRecord,
} from '../src/types/portal.ts';

function makeLegacyService(
  serviceId: string,
  applicationType: InstitutionalServiceRecord['applicationType'] = 'documentation',
): InstitutionalServiceRecord {
  return {
    serviceId,
    code: 'UNX-SVC',
    title: serviceId,
    section: 'ciudadania',
    applicationType,
    targetPath: '/',
    ctaLabel: 'Solicitar',
    eyebrow: 'Servicio',
    summary: 'Resumen',
    requirementsNote: 'Requisitos',
    responsibleBody: 'Oficina Documental',
    availabilityStatus: 'available',
    isPubliclyVisible: true,
    orderIndex: 1,
    updatedByUid: 'admin_1',
    updatedAt: null,
  };
}

function makeDocService(
  serviceId: string,
  migratedFromLegacyServiceId?: string,
): DocumentServiceRecord {
  return {
    serviceId,
    code: 'CODE',
    name: serviceId,
    category: 'certificate',
    categories: ['civil'],
    shortDescription: 'Desc',
    eyebrow: 'Oficial',
    ctaLabel: 'Solicitar',
    visibilityScope: 'public',
    locations: [],
    allowedAccountCategories: [],
    status: 'configured',
    generalRules: '',
    issuerEntityId: 'e1',
    issuerEntityName: 'Entidad',
    issuerAuthorityId: 'a1',
    issuerAuthorityName: 'Autoridad',
    issuerAuthorityTitle: 'Cargo',
    requiresForm: false,
    formFields: [],
    formSections: [],
    folioConfig: {
      prefix: 'UNX',
      pattern: 'UNX-{YYYY}-{NNNN}',
      separator: '-',
      includeYear: true,
      padding: 4,
      nextConsecutive: 1,
      annualReset: true,
      allowManualOverride: false,
    },
    templateConfig: {
      pageOrientation: 'portrait',
      widthMm: 210,
      heightMm: 297,
      backgroundUrl: '',
      backgroundColor: '#ffffff',
      elements: [],
    },
    emissionConfig: {
      allowedModes: ['manual'],
      requiresPriorRequest: false,
      requiresReview: false,
      requiresApproval: false,
      allowedEmitterCategories: ['master_admin'],
      allowedApproverCategories: ['master_admin'],
      allowedAnnullerCategories: ['master_admin'],
      allowedReissuerCategories: ['master_admin'],
      defaultAccessTier: 'private_owner',
      folioPrefix: 'UNX',
    },
    servicePermissions: {
      allowManualByAdminUids: [],
      allowApproverAdminUids: [],
      allowAnnullerAdminUids: [],
      allowReissuerAdminUids: [],
      allowedApplicantCategories: [],
      publicVisibilityNote: '',
    },
    migratedFromLegacyServiceId,
    orderIndex: 1,
    createdByUid: 'u1',
    updatedByUid: 'u1',
    createdAt: null,
    updatedAt: null,
  };
}

test('Detecta servicios heredados pendientes y catálogo vacío en Oficina Documental', () => {
  const legacyList = [
    makeLegacyService('svc_citizen_credential', 'documentation'),
    makeLegacyService('svc_official_certificate', 'documentation'),
    makeLegacyService('svc_nobility', 'nobility'),
  ];

  // Si ambos servicios documentales existen migrados, no hay nada pendiente
  const fullCatalog = [
    makeDocService('dsvc_1', 'svc_citizen_credential'),
    makeDocService('dsvc_2', 'svc_official_certificate'),
  ];
  assert.deepEqual(computePendingLegacyServiceKeys(legacyList, fullCatalog), []);

  // Si se elimina Credencial Ciudadana, aparece pendiente su ID
  const withoutCred = [makeDocService('dsvc_2', 'svc_official_certificate')];
  assert.deepEqual(computePendingLegacyServiceKeys(legacyList, withoutCred), [
    'svc_citizen_credential',
  ]);

  // Si se eliminan todos los servicios, también incluye empty_catalog
  assert.deepEqual(computePendingLegacyServiceKeys(legacyList, []), [
    EMPTY_CATALOG_LEGACY_KEY,
    'svc_citizen_credential',
    'svc_official_certificate',
  ]);
});

test('Opción "No consolidar" persiste el descarte voluntario y oculta el aviso sin afectar eliminaciones posteriores de otros servicios', () => {
  const summary = buildDismissalAuditSummary(['svc_citizen_credential']);
  assert.ok(summary.length <= 500);
  assert.deepEqual(parseDismissalAuditSummary(summary), ['svc_citizen_credential']);

  const logs = [
    {
      action: LEGACY_CONSOLIDATION_DISMISS_ACTION,
      summary,
      createdAt: { seconds: 1000, nanoseconds: 0 },
    },
  ];
  const dismissed = resolveDismissedLegacyServiceKeys(logs);
  assert.equal(dismissed.has('svc_citizen_credential'), true);

  // Al recargar tras eliminación voluntaria de Credencial Ciudadana, no vuelve a mostrarse
  assert.deepEqual(
    filterUndismissedLegacyServiceKeys(['svc_citizen_credential'], dismissed),
    [],
  );

  // Si más adelante se borra otro servicio distinto (involuntariamente), sí vuelve a mostrarse para ese servicio
  assert.deepEqual(
    filterUndismissedLegacyServiceKeys(
      ['svc_citizen_credential', 'svc_official_certificate'],
      dismissed,
    ),
    ['svc_official_certificate'],
  );
});

test('Ejecutar "Consolidar" posteriormente limpia las omisiones previas en la línea de tiempo de auditoría', () => {
  const logs = [
    {
      action: LEGACY_CONSOLIDATION_DISMISS_ACTION,
      summary: buildDismissalAuditSummary(['svc_citizen_credential', EMPTY_CATALOG_LEGACY_KEY]),
      createdAt: { seconds: 1000, nanoseconds: 0 },
    },
    {
      action: LEGACY_CONSOLIDATION_MIGRATE_ACTION,
      summary: 'Migración integral desde Servicios',
      createdAt: { seconds: 2000, nanoseconds: 0 },
    },
  ];

  const dismissed = resolveDismissedLegacyServiceKeys(logs);
  assert.equal(dismissed.size, 0);
});
