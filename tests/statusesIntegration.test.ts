/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveMemberTiersForAccount,
  resolveUserInstitutionalSections,
} from '../src/lib/documentLabels.ts';
import {
  buildStatusConsistencyReport,
  computeUserDerivedStatusSnapshot,
  createDefaultServiceInstitutionalEffects,
  evaluateStatusAccessConditions,
  matchesAutomaticStatusRule,
  normalizeServiceInstitutionalEffects,
  resolveAssignmentEffectiveLifecycle,
  resolveEffectiveReversalPolicy,
  serviceEffectMatchesTriggerEvent,
} from '../src/lib/statusRules.ts';
import type {
  CitizenRecord,
  DocumentServiceRecord,
  InstitutionalStatusRecord,
  StatusAssignmentRecord,
  UserAccountRecord,
} from '../src/types/portal.ts';

function makeUser(overrides: Partial<UserAccountRecord> = {}): UserAccountRecord {
  return {
    uid: 'user_1',
    username: 'ciudadano_uno',
    displayName: 'Ciudadano Uno',
    email: 'uno@unifexia.test',
    avatarPreset: 'crest-neutral',
    accountCategory: 'registered_user',
    institutionalStatusId: '',
    institutionalStatusLabel: '',
    institutionalStatusIds: [],
    isCitizen: false,
    legalNameVerified: false,
    citizenRecordId: '',
    allowedDocTiers: [],
    preferredLocale: 'es',
    emailNotifications: true,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeStatus(
  overrides: Partial<InstitutionalStatusRecord> = {},
): InstitutionalStatusRecord {
  return {
    statusId: 'st_diplo',
    code: 'DIPLOMATICO_TITULAR',
    name: 'Diplomático Titular',
    category: 'government',
    description: 'Acreditación diplomática oficial.',
    isActive: true,
    validityMode: 'indefinite',
    defaultValidityDays: 0,
    grantsInstitutionalSections: ['diplomatic'],
    grantsMemberDocTiers: ['diplomatic'],
    assignmentMode: 'both',
    createdByUid: 'admin_1',
    createdAtISO: '2026-01-01T00:00:00.000Z',
    updatedAt: null,
    ...overrides,
  };
}

function makeAssignment(
  overrides: Partial<StatusAssignmentRecord> = {},
): StatusAssignmentRecord {
  return {
    assignmentId: 'asg_1',
    uid: 'user_1',
    username: 'ciudadano_uno',
    accountDisplayName: 'Ciudadano Uno',
    statusId: 'st_diplo',
    statusCode: 'DIPLOMATICO_TITULAR',
    statusNameSnapshot: 'Diplomático Titular',
    grantsSectionsSnapshot: ['diplomatic'],
    grantsCitizenTierSnapshot: false,
    origin: 'automatic',
    status: 'active',
    grantedByUid: 'admin_1',
    grantedByName: 'Operador Maestro',
    reason: 'Emisión oficial acreditada.',
    validFromISO: '2026-01-01',
    validUntilISO: '',
    history: [],
    createdAt: null,
    updatedAt: null,
    ...overrides,
  };
}

function makeCitizen(overrides: Partial<CitizenRecord> = {}): CitizenRecord {
  return {
    citizenId: 'cit_1',
    uid: 'user_1',
    registryNumber: 'UNX-2026-0001',
    verifiedFullName: 'Ciudadano Uno Legal',
    affiliationCategory: 'civil',
    titlesOrRanks: [],
    institutionalStatusId: '',
    institutionalStatusLabel: 'Ciudadano Aprobado',
    isPubliclyListed: false,
    approvedAt: null,
    approvedByUid: 'admin_1',
    updatedAt: null,
    ...overrides,
  };
}

test('Separación conceptual: ninguna condición ni tier residual otorga nivel ciudadano a no ciudadanos', () => {
  const nonCitizen = makeUser({
    isCitizen: false,
    accountCategory: 'registered_user',
    allowedDocTiers: ['citizen', 'diplomatic'],
    institutionalStatusId: 'st_citizen_legacy',
    institutionalStatusIds: ['st_citizen_legacy'],
  });
  const legacyStatusWithCitizenTier = makeStatus({
    statusId: 'st_citizen_legacy',
    grantsInstitutionalSections: ['diplomatic'],
    grantsMemberDocTiers: ['citizen', 'diplomatic'],
  });
  const asg = makeAssignment({
    statusId: 'st_citizen_legacy',
    grantsCitizenTierSnapshot: true,
  });

  const tiers = resolveMemberTiersForAccount(
    nonCitizen,
    [legacyStatusWithCitizenTier],
    [asg],
    '2026-06-01',
  );
  assert.equal(tiers.includes('citizen'), false);
  assert.equal(tiers.includes('diplomatic'), true);

  const derived = computeUserDerivedStatusSnapshot(
    nonCitizen,
    [legacyStatusWithCitizenTier],
    [asg],
    '2026-06-01',
  );
  assert.equal(derived.allowedDocTiers.includes('citizen'), false);
  assert.equal(derived.allowedDocTiers.includes('diplomatic'), true);

  const approvedCitizen = makeUser({
    isCitizen: true,
    accountCategory: 'approved_citizen',
  });
  const citizenDerived = computeUserDerivedStatusSnapshot(
    approvedCitizen,
    [],
    [],
    '2026-06-01',
  );
  assert.deepEqual(citizenDerived.allowedDocTiers, ['citizen']);
  assert.equal(citizenDerived.institutionalStatusLabel, 'Ciudadano Aprobado');
});

test('Normalización y disparo de Efectos Institucionales en DocumentServiceRecord', () => {
  const defaults = createDefaultServiceInstitutionalEffects();
  assert.equal(defaults.mode, 'none');
  assert.deepEqual(defaults.grantStatusIds, []);

  // Si mode='grant_statuses' pero no hay statusIds, debe degradarse de forma segura a 'none'
  const emptyGrant = normalizeServiceInstitutionalEffects({
    mode: 'grant_statuses',
    grantStatusIds: ['  ', ''],
  });
  assert.equal(emptyGrant.mode, 'none');
  assert.deepEqual(emptyGrant.grantStatusIds, []);

  const validEffects = normalizeServiceInstitutionalEffects({
    mode: 'grant_statuses',
    grantStatusIds: ['st_diplo', 'st_diplo', 'st_noble'],
    triggerEvent: 'either',
    requiresPriorApproval: true,
    reversalPolicy: 'flag_review',
    allowOnReissue: false,
    allowedGrantApproverCategories: ['master_admin', 'governmental_admin'],
    notes: 'Requiere refrendo previo.',
  });
  assert.equal(validEffects.mode, 'grant_statuses');
  assert.deepEqual(validEffects.grantStatusIds, ['st_diplo', 'st_noble']);
  assert.equal(validEffects.triggerEvent, 'either');
  assert.equal(validEffects.requiresPriorApproval, true);
  assert.equal(validEffects.reversalPolicy, 'flag_review');
  assert.equal(validEffects.allowOnReissue, false);

  const svcStub: Pick<DocumentServiceRecord, 'institutionalEffects'> = {
    institutionalEffects: validEffects,
  };
  assert.deepEqual(serviceEffectMatchesTriggerEvent(svcStub, 'document_issued'), [
    'st_diplo',
    'st_noble',
  ]);
  assert.deepEqual(serviceEffectMatchesTriggerEvent(svcStub, 'application_approved'), [
    'st_diplo',
    'st_noble',
  ]);
  assert.deepEqual(serviceEffectMatchesTriggerEvent(svcStub, 'citizenship_approved'), []);
});

test('Política de reversión al anular documento respeta override de servicio o regla del estado', () => {
  const statusKeepActive = makeStatus({
    automaticRule: {
      enabled: true,
      eventType: 'document_issued',
      serviceId: 'svc_1',
      serviceName: 'Servicio 1',
      applicationType: '',
      preventDuplicates: true,
      onEventReversed: 'keep_active',
    },
  });
  assert.equal(
    resolveEffectiveReversalPolicy({ reversalPolicy: 'status_default' }, statusKeepActive),
    'keep_active',
  );
  assert.equal(
    resolveEffectiveReversalPolicy({ reversalPolicy: 'flag_review' }, statusKeepActive),
    'flag_review',
  );
  assert.equal(
    resolveEffectiveReversalPolicy(undefined, makeStatus()),
    'keep_history_and_revoke',
  );
});

test('Elegibilidad previa y evaluación de reglas automáticas en Estados Institucionales', () => {
  const statusReqCitizen = makeStatus({
    statusId: 'st_senador',
    accessConditions: {
      requireVerifiedAccount: true,
      requireApprovedCitizenship: true,
      allowedAccountCategories: ['approved_citizen'],
      requiredExistingStatusIds: ['st_diplo'],
      notes: '',
    },
    automaticRule: {
      enabled: true,
      eventType: 'document_issued',
      serviceId: 'svc_senado',
      serviceName: 'Senado',
      applicationType: '',
      preventDuplicates: true,
      onEventReversed: 'keep_history_and_revoke',
    },
  });

  const nonCitizen = makeUser({ isCitizen: false, accountCategory: 'registered_user' });
  const failRes = evaluateStatusAccessConditions(statusReqCitizen, nonCitizen, []);
  assert.equal(failRes.eligible, false);
  assert.equal(failRes.reasons.length, 3);

  const eligibleUser = makeUser({
    isCitizen: true,
    accountCategory: 'approved_citizen',
  });
  const okRes = evaluateStatusAccessConditions(statusReqCitizen, eligibleUser, ['st_diplo']);
  assert.equal(okRes.eligible, true);
  assert.equal(okRes.reasons.length, 0);

  assert.equal(
    matchesAutomaticStatusRule(statusReqCitizen, {
      eventType: 'document_issued',
      serviceId: 'svc_senado',
    }),
    true,
  );
  assert.equal(
    matchesAutomaticStatusRule(statusReqCitizen, {
      eventType: 'document_issued',
      serviceId: 'svc_otro',
    }),
    false,
  );
});

test('Auditoría de consistencia detecta expiraciones vencidas, espejos desincronizados, duplicados y fuga de tier ciudadano', () => {
  const stDiplo = makeStatus({
    statusId: 'st_diplo',
    name: 'Diplomático Titular',
    grantsInstitutionalSections: ['diplomatic'],
  });
  const stNoble = makeStatus({
    statusId: 'st_noble',
    code: 'NOBLEZA_TITULAR',
    name: 'Nobleza Titular',
    grantsInstitutionalSections: ['noble'],
    grantsMemberDocTiers: ['noble'],
  });

  // Usuario 1: asignación vencida + espejo en /users y /citizens desincronizado + tier 'citizen' residual sin ciudadanía
  const u1 = makeUser({
    uid: 'u1',
    username: 'u1_desync',
    isCitizen: false,
    citizenRecordId: 'c1',
    institutionalStatusId: 'st_diplo',
    institutionalStatusIds: ['st_diplo'],
    institutionalStatusLabel: 'Diplomático Titular',
    allowedDocTiers: ['citizen', 'diplomatic'],
  });
  const c1 = makeCitizen({
    citizenId: 'c1',
    uid: 'u1',
    institutionalStatusId: 'st_diplo',
    institutionalStatusLabel: 'Diplomático Titular',
  });
  const u1ExpiredAsg = makeAssignment({
    assignmentId: 'asg_exp',
    uid: 'u1',
    statusId: 'st_diplo',
    status: 'active',
    validUntilISO: '2026-01-15',
  });

  // Usuario 2: tiene asignación duplicada activa (requiere revisión manual, NO auto-reconciliable)
  const u2 = makeUser({
    uid: 'u2',
    username: 'u2_dup',
    isCitizen: true,
    accountCategory: 'approved_citizen',
    citizenRecordId: 'c2',
    institutionalStatusId: 'st_noble',
    institutionalStatusIds: ['st_noble'],
    institutionalStatusLabel: 'Nobleza Titular',
    allowedDocTiers: ['citizen', 'noble'],
  });
  const c2 = makeCitizen({
    citizenId: 'c2',
    uid: 'u2',
    institutionalStatusId: 'st_noble',
    institutionalStatusLabel: 'Nobleza Titular',
  });
  const u2Dup1 = makeAssignment({
    assignmentId: 'asg_dup_1',
    uid: 'u2',
    statusId: 'st_noble',
    statusNameSnapshot: 'Nobleza Titular',
    grantsSectionsSnapshot: ['noble'],
  });
  const u2Dup2 = makeAssignment({
    assignmentId: 'asg_dup_2',
    uid: 'u2',
    statusId: 'st_noble',
    statusNameSnapshot: 'Nobleza Titular',
    grantsSectionsSnapshot: ['noble'],
  });

  // Usuario 3: ciudadano válido con espejo en /citizens desactualizado tras vencimiento
  const u3 = makeUser({
    uid: 'u3',
    username: 'u3_cit_stale',
    isCitizen: true,
    accountCategory: 'approved_citizen',
    citizenRecordId: 'c3',
    institutionalStatusId: '',
    institutionalStatusIds: [],
    institutionalStatusLabel: 'Ciudadano Aprobado',
    allowedDocTiers: ['citizen'],
  });
  const c3 = makeCitizen({
    citizenId: 'c3',
    uid: 'u3',
    registryNumber: 'UNX-2026-0003',
    institutionalStatusId: 'st_diplo',
    institutionalStatusLabel: 'Diplomático Titular',
  });

  assert.equal(
    resolveAssignmentEffectiveLifecycle(u1ExpiredAsg, '2026-06-01'),
    'expired',
  );
  assert.deepEqual(
    resolveUserInstitutionalSections(u1, [stDiplo, stNoble], [u1ExpiredAsg], '2026-06-01'),
    [],
  );

  const report = buildStatusConsistencyReport({
    users: [u1, u2, u3],
    citizens: [c1, c2, c3],
    statuses: [stDiplo, stNoble],
    assignments: [u1ExpiredAsg, u2Dup1, u2Dup2],
    todayISO: '2026-06-01',
  });

  assert.equal(report.checkedUsers, 3);
  assert.equal(report.checkedCitizens, 3);
  assert.equal(report.checkedAssignments, 3);
  assert.equal(report.safeReconcilableUids.includes('u1'), true);
  assert.equal(report.safeReconcilableUids.includes('u2'), false);
  assert.equal(report.safeReconcilableUids.includes('u3'), true);
  assert.ok(report.anomalies.some((a) => a.kind === 'expired_marked_active' && a.uid === 'u1'));
  assert.ok(
    report.anomalies.some((a) => a.kind === 'citizen_tier_without_citizenship' && a.uid === 'u1'),
  );
  assert.ok(report.anomalies.some((a) => a.kind === 'stale_user_mirror' && a.uid === 'u1'));
  assert.ok(
    report.anomalies.some((a) => a.kind === 'citizenship_record_mismatch' && a.uid === 'u1'),
  );
  assert.ok(report.anomalies.some((a) => a.kind === 'stale_citizen_mirror' && a.uid === 'u3'));
  assert.ok(
    report.anomalies.some(
      (a) =>
        a.kind === 'duplicate_active_assignment' &&
        a.uid === 'u2' &&
        a.requiresManualReview === true,
    ),
  );
});
