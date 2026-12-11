import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../config';
import { handleFirestoreError, OperationType } from '../errorHandler';
import { generateSafeId, sanitizeText } from '../../validation/schemas';
import {
  buildStatusConsistencyReport,
  computeUserDerivedStatusSnapshot,
  normalizeStatusCode,
  type StatusConsistencyReport,
} from '../../statusRules';
import { buildAuditLogEntry } from './centroFirmasHelperBridge';
import { writeAuditLog } from './adminService';
import type {
  AccountCategory,
  CitizenRecord,
  InstitutionalMemberSectionKey,
  InstitutionalStatusAccessConditions,
  InstitutionalStatusAssignmentMode,
  InstitutionalStatusAutoEventType,
  InstitutionalStatusAutomaticRule,
  InstitutionalStatusModificationEntry,
  InstitutionalStatusRecord,
  InstitutionalStatusValidityMode,
  MemberDocTier,
  StatusAssignmentHistoryEntry,
  StatusAssignmentRecord,
  UserAccountRecord,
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

export async function fetchAllStatusAssignments(): Promise<StatusAssignmentRecord[]> {
  const path = 'institutionalStatusAssignments';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as StatusAssignmentRecord)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchStatusAssignmentsForUser(
  uid: string,
): Promise<StatusAssignmentRecord[]> {
  const path = 'institutionalStatusAssignments';
  try {
    const q = query(collection(db, path), where('uid', '==', uid));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as StatusAssignmentRecord)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveInstitutionalStatusDefinition(input: {
  existingStatus?: InstitutionalStatusRecord | null;
  code: string;
  name: string;
  category: InstitutionalStatusRecord['category'];
  description: string;
  isActive: boolean;
  validityMode: InstitutionalStatusValidityMode;
  defaultValidityDays: number;
  additionalConfig?: {
    displayPriority?: number;
    requiresPublicVerification?: boolean;
    technicalNotes?: string;
  };
  grantsInstitutionalSections: InstitutionalMemberSectionKey[];
  grantsCitizenTier: boolean;
  accessConditions: InstitutionalStatusAccessConditions;
  assignmentMode: InstitutionalStatusAssignmentMode;
  automaticRule: InstitutionalStatusAutomaticRule;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<InstitutionalStatusRecord> {
  const token = await getIdTokenOrThrow();
  const statusId = input.existingStatus?.statusId || generateSafeId('st');
  const validateRes = await fetch('/api/statuses/validate-definition', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      statusId: input.existingStatus ? statusId : '',
      code: input.code,
      name: input.name,
      category: input.category,
      validityMode: input.validityMode,
      defaultValidityDays: input.defaultValidityDays,
      grantsInstitutionalSections: input.grantsInstitutionalSections,
      accessConditions: input.accessConditions,
      assignmentMode: input.assignmentMode,
      automaticRule: input.automaticRule,
    }),
  });

  if (!validateRes.ok) {
    const err = (await validateRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      err.error || 'El servidor rechazó la validación de la condición institucional.',
    );
  }

  const validated = (await validateRes.json()) as {
    normalizedCode: string;
    sanitizedSections: InstitutionalMemberSectionKey[];
    allowedAccountCategories: AccountCategory[];
    requiredExistingStatusIds: string[];
    validatedServiceName: string;
    operatorName: string;
    validatedAtISO: string;
  };

  // La ciudadanía (nivel 'citizen') depende exclusivamente de isCitizen === true.
  // Los estados institucionales habilitan únicamente las secciones especializadas de Mi Espacio.
  const syncedTiers: MemberDocTier[] = Array.from(
    new Set<MemberDocTier>(validated.sanitizedSections),
  ).slice(0, 8);

  const nowISO = validated.validatedAtISO || new Date().toISOString();
  const actorLabel = sanitizeText(
    validated.operatorName || input.operatorName || input.actorEmail,
    120,
  );
  const prevHistory = Array.isArray(input.existingStatus?.modificationHistory)
    ? input.existingStatus!.modificationHistory
    : [];
  const nextModEntry: InstitutionalStatusModificationEntry = {
    changedAtISO: nowISO,
    changedByUid: input.actorUid,
    changedByName: actorLabel,
    summary: input.existingStatus
      ? `Actualización de definición (${validated.normalizedCode}: ${sanitizeText(input.name, 80)}).`
      : `Creación inicial en catálogo (${validated.normalizedCode}).`,
  };

  const autoEnabled =
    (input.assignmentMode === 'automatic' || input.assignmentMode === 'both') &&
    input.automaticRule.enabled;

  const payload = {
    statusId,
    code: validated.normalizedCode,
    name: sanitizeText(input.name, 120),
    category: input.category,
    grantsMemberDocTiers: syncedTiers,
    grantsInstitutionalSections: validated.sanitizedSections,
    description: sanitizeText(input.description, 800),
    isActive: input.isActive,
    validityMode: input.validityMode,
    defaultValidityDays:
      input.validityMode === 'fixed_term'
        ? Math.max(1, Math.min(36500, Math.floor(input.defaultValidityDays || 30)))
        : 0,
    additionalConfig: {
      displayPriority: Math.max(
        0,
        Math.min(999, Math.floor(input.additionalConfig?.displayPriority || 10)),
      ),
      requiresPublicVerification: Boolean(
        input.additionalConfig?.requiresPublicVerification,
      ),
      technicalNotes: sanitizeText(input.additionalConfig?.technicalNotes || '', 400),
    },
    accessConditions: {
      requireVerifiedAccount: input.accessConditions.requireVerifiedAccount !== false,
      requireApprovedCitizenship: Boolean(
        input.accessConditions.requireApprovedCitizenship,
      ),
      allowedAccountCategories: validated.allowedAccountCategories,
      requiredExistingStatusIds: validated.requiredExistingStatusIds,
      notes: sanitizeText(input.accessConditions.notes || '', 400),
    },
    assignmentMode: input.assignmentMode,
    automaticRule: {
      enabled: autoEnabled,
      eventType: input.automaticRule.eventType,
      serviceId:
        autoEnabled && input.automaticRule.eventType === 'document_issued'
          ? sanitizeText(input.automaticRule.serviceId, 128)
          : '',
      serviceName:
        autoEnabled && input.automaticRule.eventType === 'document_issued'
          ? sanitizeText(
              validated.validatedServiceName || input.automaticRule.serviceName,
              180,
            )
          : '',
      applicationType:
        autoEnabled && input.automaticRule.eventType === 'application_approved'
          ? input.automaticRule.applicationType
          : '',
      preventDuplicates: input.automaticRule.preventDuplicates !== false,
      onEventReversed:
        input.automaticRule.onEventReversed || 'keep_history_and_revoke',
    },
    modificationHistory: [...prevHistory.slice(-48), nextModEntry],
    createdByUid: input.existingStatus?.createdByUid || input.actorUid,
    createdByName: input.existingStatus?.createdByName || actorLabel,
    createdAtISO: input.existingStatus?.createdAtISO || nowISO,
    updatedAt: serverTimestamp(),
  };

  const batch = writeBatch(db);
  batch.set(doc(db, 'institutionalStatuses', statusId), payload);
  const logId = generateSafeId('log');
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditLogEntry({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      operatorName: actorLabel,
      action: input.existingStatus
        ? 'update_institutional_status'
        : 'create_institutional_status',
      module: 'statuses',
      targetCollection: 'institutionalStatuses',
      targetId: statusId,
      summary: `${input.existingStatus ? 'Actualización' : 'Creación'} de condición/estado "${payload.name}" (${payload.code}).`,
    }),
  );

  try {
    await batch.commit();
    return { ...payload, updatedAt: null } as InstitutionalStatusRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `institutionalStatuses/${statusId}`);
  }
}

export async function toggleInstitutionalStatusActive(input: {
  status: InstitutionalStatusRecord;
  nextActive: boolean;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  const nowISO = new Date().toISOString();
  const actorLabel = sanitizeText(input.operatorName || input.actorEmail, 120);
  const prevHistory = Array.isArray(input.status.modificationHistory)
    ? input.status.modificationHistory
    : [];
  const nextHistory: InstitutionalStatusModificationEntry[] = [
    ...prevHistory.slice(-48),
    {
      changedAtISO: nowISO,
      changedByUid: input.actorUid,
      changedByName: actorLabel,
      summary: input.nextActive
        ? 'Condición reactivada en catálogo.'
        : 'Condición inhabilitada en catálogo (historial y documentos preservados).',
    },
  ];

  const batch = writeBatch(db);
  batch.update(doc(db, 'institutionalStatuses', input.status.statusId), {
    isActive: input.nextActive,
    modificationHistory: nextHistory,
    updatedAt: serverTimestamp(),
  });
  const logId = generateSafeId('log');
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditLogEntry({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      operatorName: actorLabel,
      action: input.nextActive
        ? 'enable_institutional_status'
        : 'disable_institutional_status',
      module: 'statuses',
      targetCollection: 'institutionalStatuses',
      targetId: input.status.statusId,
      summary: `Condición "${input.status.name}" (${input.status.code}) ${
        input.nextActive ? 'reactivada' : 'inhabilitada'
      }.`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `institutionalStatuses/${input.status.statusId}`,
    );
  }
}

export async function deleteInstitutionalStatusSafely(input: {
  status: InstitutionalStatusRecord;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/statuses/validate-delete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ statusId: input.status.statusId }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      err.error || 'No fue posible verificar dependencias para eliminar.',
    );
  }
  const check = (await res.json()) as { canDelete: boolean; reasons: string[] };
  if (!check.canDelete) {
    throw new Error(
      `No es posible eliminar "${input.status.name}" porque ${check.reasons.join('; ')}. Utilice "Inhabilitar" para preservar trazabilidad.`,
    );
  }

  const path = `institutionalStatuses/${input.status.statusId}`;
  try {
    await deleteDoc(doc(db, 'institutionalStatuses', input.status.statusId));
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'delete_institutional_status',
      module: 'statuses',
      targetCollection: 'institutionalStatuses',
      targetId: input.status.statusId,
      summary: `Eliminación definitiva de condición sin dependencias "${input.status.name}" (${input.status.code}).`,
      overrideContext: {
        operatorName: sanitizeText(input.operatorName || input.actorEmail, 120),
      },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

async function resolveLinkedCitizenDocId(
  uid: string,
  citizenRecordId?: string,
): Promise<string | null> {
  const cleanId = (citizenRecordId || '').trim();
  if (cleanId) {
    const snap = await getDoc(doc(db, 'citizens', cleanId)).catch(() => null);
    if (snap?.exists()) {
      return snap.id;
    }
  }
  const qSnap = await getDocs(
    query(collection(db, 'citizens'), where('uid', '==', uid)),
  ).catch(() => null);
  if (qSnap && !qSnap.empty) {
    return qSnap.docs[0].id;
  }
  return null;
}

function appendUserCitizenAndExpiryToBatch(input: {
  batch: ReturnType<typeof writeBatch>;
  targetUser: UserAccountRecord;
  linkedCitizenId: string | null;
  allStatuses: InstitutionalStatusRecord[];
  assignmentsForUser: StatusAssignmentRecord[];
  todayISO?: string;
  nowISO?: string;
}) {
  const todayISO = input.todayISO || new Date().toISOString().slice(0, 10);
  const nowISO = input.nowISO || new Date().toISOString();
  const derived = computeUserDerivedStatusSnapshot(
    input.targetUser,
    input.allStatuses,
    input.assignmentsForUser,
    todayISO,
  );

  for (const expAsgId of derived.expiredAssignmentIds) {
    const existingAsg = input.assignmentsForUser.find(
      (a) => a.assignmentId === expAsgId,
    );
    if (!existingAsg) continue;
    const nextHistory: StatusAssignmentHistoryEntry[] = [
      ...(existingAsg.history || []).slice(-48),
      {
        action: 'expired',
        atISO: nowISO,
        byUid: 'system_auto',
        byName: 'Control de Vigencia',
        origin: 'automatic',
        note: `Vigencia vencida al concluir el plazo (${existingAsg.validUntilISO}).`,
      },
    ];
    input.batch.update(doc(db, 'institutionalStatusAssignments', expAsgId), {
      status: 'expired',
      history: nextHistory,
      updatedAt: serverTimestamp(),
    });
  }

  input.batch.update(doc(db, 'users', input.targetUser.uid), {
    institutionalStatusId: derived.institutionalStatusId,
    institutionalStatusIds: derived.institutionalStatusIds,
    institutionalStatusLabel: derived.institutionalStatusLabel,
    allowedDocTiers: derived.allowedDocTiers,
    updatedAt: serverTimestamp(),
  });

  if (input.linkedCitizenId) {
    input.batch.update(doc(db, 'citizens', input.linkedCitizenId), {
      institutionalStatusId: derived.institutionalStatusId,
      institutionalStatusLabel: derived.institutionalStatusLabel,
      updatedAt: serverTimestamp(),
    });
  }

  return derived;
}

export async function grantManualStatusAssignment(input: {
  targetUser: UserAccountRecord;
  status: InstitutionalStatusRecord;
  allStatuses: InstitutionalStatusRecord[];
  reason: string;
  validFromISO?: string;
  validUntilISO?: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<StatusAssignmentRecord> {
  const token = await getIdTokenOrThrow();
  const validateRes = await fetch('/api/statuses/validate-manual-assignment', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      targetUid: input.targetUser.uid,
      statusId: input.status.statusId,
      validFromISO: input.validFromISO || new Date().toISOString().slice(0, 10),
      validUntilISO: input.validUntilISO || '',
    }),
  });

  if (!validateRes.ok) {
    const err = (await validateRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      err.error || 'No se validó el otorgamiento manual de la condición.',
    );
  }

  const validated = (await validateRes.json()) as {
    validFromISO: string;
    validUntilISO: string;
    operatorName: string;
    validatedAtISO: string;
  };

  const [existingAssignments, linkedCitizenId] = await Promise.all([
    fetchStatusAssignmentsForUser(input.targetUser.uid),
    resolveLinkedCitizenDocId(
      input.targetUser.uid,
      input.targetUser.citizenRecordId,
    ),
  ]);
  const assignmentId = generateSafeId('st_asg');
  const actorLabel = sanitizeText(
    validated.operatorName || input.operatorName || input.actorEmail,
    120,
  );
  const cleanReason =
    sanitizeText(input.reason, 500) ||
    'Otorgamiento manual administrativo desde Estados Institucionales.';
  const nowISO = validated.validatedAtISO || new Date().toISOString();

  const sections = Array.isArray(input.status.grantsInstitutionalSections)
    ? input.status.grantsInstitutionalSections
    : [];

  const assignmentDoc: Omit<StatusAssignmentRecord, 'createdAt' | 'updatedAt'> & {
    createdAt: ReturnType<typeof serverTimestamp>;
    updatedAt: ReturnType<typeof serverTimestamp>;
  } = {
    assignmentId,
    uid: input.targetUser.uid,
    username: sanitizeText(input.targetUser.username, 40),
    accountDisplayName: sanitizeText(input.targetUser.displayName, 120),
    statusId: input.status.statusId,
    statusCode: normalizeStatusCode(input.status.code) || input.status.code,
    statusNameSnapshot: sanitizeText(input.status.name, 120),
    grantsSectionsSnapshot: sections,
    grantsCitizenTierSnapshot: false,
    origin: 'manual',
    status: 'active',
    grantedByUid: input.actorUid,
    grantedByName: actorLabel,
    reason: cleanReason,
    validFromISO: validated.validFromISO,
    validUntilISO: validated.validUntilISO,
    history: [
      {
        action: 'granted',
        atISO: nowISO,
        byUid: input.actorUid,
        byName: actorLabel,
        origin: 'manual',
        note: cleanReason,
      },
    ],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const nextAssignmentsForSync = [
    ...existingAssignments,
    { ...assignmentDoc, createdAt: null, updatedAt: null } as StatusAssignmentRecord,
  ];

  const batch = writeBatch(db);
  batch.set(doc(db, 'institutionalStatusAssignments', assignmentId), assignmentDoc);
  appendUserCitizenAndExpiryToBatch({
    batch,
    targetUser: input.targetUser,
    linkedCitizenId,
    allStatuses: input.allStatuses,
    assignmentsForUser: nextAssignmentsForSync,
    nowISO,
  });
  const logId = generateSafeId('log');
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditLogEntry({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      operatorName: actorLabel,
      action: 'grant_manual_status',
      module: 'statuses',
      targetCollection: 'institutionalStatusAssignments',
      targetId: assignmentId,
      summary: `Condición "${input.status.name}" otorgada manualmente a @${input.targetUser.username} (${cleanReason}).`,
    }),
  );

  try {
    await batch.commit();
    return { ...assignmentDoc, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.CREATE,
      `institutionalStatusAssignments/${assignmentId}`,
    );
  }
}

export async function transitionStatusAssignmentLifecycle(input: {
  assignment: StatusAssignmentRecord;
  targetUser: UserAccountRecord;
  allStatuses: InstitutionalStatusRecord[];
  action: 'suspend' | 'reactivate' | 'revoke';
  reason: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  const cleanReason = sanitizeText(input.reason, 500);
  if (cleanReason.length < 3) {
    throw new Error(
      'Especifique un motivo administrativo de al menos 3 caracteres para registrar en historial.',
    );
  }

  const nextState: StatusAssignmentRecord['status'] =
    input.action === 'suspend'
      ? 'suspended'
      : input.action === 'reactivate'
        ? 'active'
        : 'revoked';

  const historyAction: StatusAssignmentHistoryEntry['action'] =
    input.action === 'suspend'
      ? 'suspended'
      : input.action === 'reactivate'
        ? 'reactivated'
        : 'revoked';

  const nowISO = new Date().toISOString();
  const actorLabel = sanitizeText(input.operatorName || input.actorEmail, 120);
  const nextHistory: StatusAssignmentHistoryEntry[] = [
    ...(input.assignment.history || []).slice(-48),
    {
      action: historyAction,
      atISO: nowISO,
      byUid: input.actorUid,
      byName: actorLabel,
      origin: 'manual',
      note: cleanReason,
    },
  ];

  const [existingAssignments, linkedCitizenId] = await Promise.all([
    fetchStatusAssignmentsForUser(input.targetUser.uid),
    resolveLinkedCitizenDocId(
      input.targetUser.uid,
      input.targetUser.citizenRecordId,
    ),
  ]);
  const updatedList = existingAssignments.map((a) =>
    a.assignmentId === input.assignment.assignmentId
      ? {
          ...a,
          status: nextState,
          reviewFlagged: false,
          history: nextHistory,
        }
      : a,
  );

  const batch = writeBatch(db);
  batch.update(
    doc(db, 'institutionalStatusAssignments', input.assignment.assignmentId),
    {
      status: nextState,
      reviewFlagged: false,
      ...(nextState === 'revoked'
        ? {
            revokedAtISO: nowISO,
            revokedByUid: input.actorUid,
            revokedByName: actorLabel,
            revokeReason: cleanReason,
          }
        : {}),
      history: nextHistory,
      updatedAt: serverTimestamp(),
    },
  );
  appendUserCitizenAndExpiryToBatch({
    batch,
    targetUser: input.targetUser,
    linkedCitizenId,
    allStatuses: input.allStatuses,
    assignmentsForUser: updatedList,
    nowISO,
  });

  const logId = generateSafeId('log');
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditLogEntry({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      operatorName: actorLabel,
      action: `assignment_${input.action}`,
      module: 'statuses',
      targetCollection: 'institutionalStatusAssignments',
      targetId: input.assignment.assignmentId,
      summary: `Condición "${input.assignment.statusNameSnapshot}" de @${input.targetUser.username} pasó a ${nextState}: ${cleanReason}`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `institutionalStatusAssignments/${input.assignment.assignmentId}`,
    );
  }
}

export interface AutomaticStatusExecutionResult {
  grantedNames: string[];
  reversedNames: string[];
  flaggedNames: string[];
  keptActiveByOtherSourceNames: string[];
  skippedReasons: string[];
  warning?: string;
}

export async function triggerAutomaticStatusForEvent(input: {
  triggerEventType:
    | InstitutionalStatusAutoEventType
    | 'document_annulled';
  targetUid: string;
  documentId?: string;
  serviceId?: string;
  applicationId?: string;
  applicationType?: string;
  isReissue?: boolean;
  actorUid: string;
  actorEmail: string;
  operatorName?: string;
}): Promise<AutomaticStatusExecutionResult> {
  if (!input.targetUid) {
    return {
      grantedNames: [],
      reversedNames: [],
      flaggedNames: [],
      keptActiveByOtherSourceNames: [],
      skippedReasons: ['Sin cuenta destinataria asociada.'],
    };
  }

  const token = await getIdTokenOrThrow();
  const evalRes = await fetch('/api/statuses/evaluate-automatic-trigger', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      triggerEventType: input.triggerEventType,
      targetUid: input.targetUid,
      documentId: input.documentId || '',
      serviceId: input.serviceId || '',
      applicationId: input.applicationId || '',
      applicationType: input.applicationType || '',
      isReissue: input.isReissue === true,
    }),
  });

  if (!evalRes.ok) {
    const err = (await evalRes.json().catch(() => ({}))) as { error?: string };
    return {
      grantedNames: [],
      reversedNames: [],
      flaggedNames: [],
      keptActiveByOtherSourceNames: [],
      skippedReasons: [],
      warning:
        err.error ||
        'No fue posible evaluar los efectos automáticos de Estados Institucionales.',
    };
  }

  const evalData = (await evalRes.json()) as {
    toGrant: Array<{
      statusId: string;
      statusCode: string;
      statusName: string;
      grantsSections: InstitutionalMemberSectionKey[];
      grantsCitizenTier: boolean;
      validFromISO: string;
      validUntilISO: string;
      eventDedupeKey: string;
      triggerReferenceId: string;
      triggerDocumentFolio: string;
      triggerServiceId: string;
      triggerSource?: 'status_rule' | 'service_effect';
    }>;
    toReverse: Array<{
      assignmentId: string;
      statusId: string;
      statusName: string;
      behavior: 'keep_history_and_revoke' | 'flag_review' | 'keep_active';
      hasOtherActiveSource?: boolean;
    }>;
    skippedReasons?: string[];
  };

  const skippedReasons = Array.isArray(evalData.skippedReasons)
    ? evalData.skippedReasons
    : [];

  const [allStatusesSnap, userSnap, existingAsg] = await Promise.all([
    getDocs(collection(db, 'institutionalStatuses')),
    getDocs(query(collection(db, 'users'), where('uid', '==', input.targetUid))),
    fetchStatusAssignmentsForUser(input.targetUid),
  ]);

  if (userSnap.empty) {
    return {
      grantedNames: [],
      reversedNames: [],
      flaggedNames: [],
      keptActiveByOtherSourceNames: [],
      skippedReasons: [
        ...skippedReasons,
        'La cuenta destinataria no fue localizada en /users.',
      ],
    };
  }

  const targetUser = userSnap.docs[0].data() as UserAccountRecord;
  const allStatuses = allStatusesSnap.docs.map(
    (d) => d.data() as InstitutionalStatusRecord,
  );
  const linkedCitizenId = await resolveLinkedCitizenDocId(
    targetUser.uid,
    targetUser.citizenRecordId,
  );
  const todayISO = new Date().toISOString().slice(0, 10);
  const nowISO = new Date().toISOString();
  const batch = writeBatch(db);
  const grantedNames: string[] = [];
  const reversedNames: string[] = [];
  const flaggedNames: string[] = [];
  const keptActiveByOtherSourceNames: string[] = [];
  let updatedAssignments = [...existingAsg];

  for (const grant of evalData.toGrant || []) {
    const assignmentId = generateSafeId('st_auto');
    const sourcePrefix =
      grant.triggerSource === 'service_effect'
        ? 'Efecto institucional del servicio documental'
        : 'Automatización institucional';
    const eventNote =
      input.triggerEventType === 'document_issued'
        ? `${sourcePrefix} al emitirse el documento folio ${grant.triggerDocumentFolio || grant.triggerReferenceId}.`
        : input.triggerEventType === 'citizenship_approved'
          ? `${sourcePrefix} tras aprobación de ciudadanía (${grant.triggerReferenceId}).`
          : `${sourcePrefix} tras aprobación de trámite (${grant.triggerReferenceId}).`;

    const record = {
      assignmentId,
      uid: targetUser.uid,
      username: sanitizeText(targetUser.username, 40),
      accountDisplayName: sanitizeText(targetUser.displayName, 120),
      statusId: grant.statusId,
      statusCode: grant.statusCode,
      statusNameSnapshot: grant.statusName,
      grantsSectionsSnapshot: grant.grantsSections,
      grantsCitizenTierSnapshot: false,
      origin: 'automatic' as const,
      status: 'active' as const,
      grantedByUid: 'system_auto',
      grantedByName: sanitizeText(
        grant.triggerSource === 'service_effect'
          ? input.operatorName || 'Servicio Documental Autorizado'
          : 'Automatización institucional',
        120,
      ),
      triggerEventType:
        input.triggerEventType === 'document_annulled'
          ? 'document_issued'
          : input.triggerEventType,
      triggerReferenceId: grant.triggerReferenceId,
      triggerDocumentFolio: grant.triggerDocumentFolio,
      triggerServiceId: grant.triggerServiceId,
      eventDedupeKey: grant.eventDedupeKey,
      reason: eventNote,
      validFromISO: grant.validFromISO,
      validUntilISO: grant.validUntilISO,
      history: [
        {
          action: 'granted' as const,
          atISO: nowISO,
          byUid: input.actorUid,
          byName: sanitizeText(
            input.operatorName || 'Automatización institucional',
            120,
          ),
          origin: 'automatic' as const,
          note: eventNote,
        },
      ],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    batch.set(doc(db, 'institutionalStatusAssignments', assignmentId), record);
    updatedAssignments.push({
      ...record,
      createdAt: null,
      updatedAt: null,
    } as StatusAssignmentRecord);
    grantedNames.push(grant.statusName);

    const logId = generateSafeId('log');
    batch.set(
      doc(db, 'auditLogs', logId),
      buildAuditLogEntry({
        logId,
        actorUid: input.actorUid,
        actorEmail: input.actorEmail,
        operatorName: input.operatorName || 'Automatización institucional',
        action: 'grant_automatic_status',
        module: 'statuses',
        targetCollection: 'institutionalStatusAssignments',
        targetId: assignmentId,
        summary: `Asignación automática (${grant.triggerSource || 'status_rule'}) de "${grant.statusName}" a @${targetUser.username}: ${eventNote}`,
      }),
    );
  }

  for (const rev of evalData.toReverse || []) {
    if (rev.behavior === 'keep_active') continue;
    const existing = updatedAssignments.find(
      (a) => a.assignmentId === rev.assignmentId,
    );
    if (!existing) continue;

    const multiSourceSuffix = rev.hasOtherActiveSource
      ? ' La cuenta conserva esta condición vigente por otra asignación o respaldo activo.'
      : '';
    const note =
      rev.behavior === 'flag_review'
        ? `Documento origen anulado: condición marcada para revisión administrativa.${multiSourceSuffix}`
        : `Documento origen anulado: asignación retirada automáticamente conservando historial.${multiSourceSuffix}`;

    const nextHistory: StatusAssignmentHistoryEntry[] = [
      ...(existing.history || []).slice(-48),
      {
        action: rev.behavior === 'flag_review' ? 'review_flagged' : 'revoked',
        atISO: nowISO,
        byUid: input.actorUid,
        byName: sanitizeText(
          input.operatorName || 'Automatización institucional',
          120,
        ),
        origin: 'automatic',
        note,
      },
    ];

    if (rev.behavior === 'flag_review') {
      batch.update(doc(db, 'institutionalStatusAssignments', rev.assignmentId), {
        reviewFlagged: true,
        reviewFlagNote: note,
        history: nextHistory,
        updatedAt: serverTimestamp(),
      });
      flaggedNames.push(rev.statusName);
    } else {
      batch.update(doc(db, 'institutionalStatusAssignments', rev.assignmentId), {
        status: 'revoked',
        revokedAtISO: nowISO,
        revokedByUid: input.actorUid,
        revokedByName: sanitizeText(
          input.operatorName || 'Automatización institucional',
          120,
        ),
        revokeReason: note,
        history: nextHistory,
        updatedAt: serverTimestamp(),
      });
      updatedAssignments = updatedAssignments.map((a) =>
        a.assignmentId === rev.assignmentId ? { ...a, status: 'revoked' } : a,
      );
      if (rev.hasOtherActiveSource) {
        keptActiveByOtherSourceNames.push(rev.statusName);
      } else {
        reversedNames.push(rev.statusName);
      }
    }

    const logId = generateSafeId('log');
    batch.set(
      doc(db, 'auditLogs', logId),
      buildAuditLogEntry({
        logId,
        actorUid: input.actorUid,
        actorEmail: input.actorEmail,
        operatorName: input.operatorName || 'Automatización institucional',
        action:
          rev.behavior === 'flag_review'
            ? 'flag_automatic_status_review'
            : 'revoke_automatic_status',
        module: 'statuses',
        targetCollection: 'institutionalStatusAssignments',
        targetId: rev.assignmentId,
        summary: `${rev.statusName} (@${targetUser.username}): ${note}`,
      }),
    );
  }

  const preDerived = computeUserDerivedStatusSnapshot(
    targetUser,
    allStatuses,
    updatedAssignments,
    todayISO,
  );
  const needsSync =
    grantedNames.length > 0 ||
    reversedNames.length > 0 ||
    flaggedNames.length > 0 ||
    keptActiveByOtherSourceNames.length > 0 ||
    preDerived.expiredAssignmentIds.length > 0;

  if (needsSync) {
    appendUserCitizenAndExpiryToBatch({
      batch,
      targetUser,
      linkedCitizenId,
      allStatuses,
      assignmentsForUser: updatedAssignments,
      todayISO,
      nowISO,
    });
    await batch.commit();
  }

  return {
    grantedNames,
    reversedNames,
    flaggedNames,
    keptActiveByOtherSourceNames,
    skippedReasons,
  };
}

export async function runLiveStatusConsistencyAudit(): Promise<{
  report: StatusConsistencyReport;
  users: UserAccountRecord[];
  citizens: CitizenRecord[];
  statuses: InstitutionalStatusRecord[];
  assignments: StatusAssignmentRecord[];
}> {
  const [usersSnap, citizensSnap, statusesSnap, assignmentsSnap] = await Promise.all([
    getDocs(collection(db, 'users')),
    getDocs(collection(db, 'citizens')),
    getDocs(collection(db, 'institutionalStatuses')),
    getDocs(collection(db, 'institutionalStatusAssignments')),
  ]);

  const users = usersSnap.docs.map((d) => d.data() as UserAccountRecord);
  const citizens = citizensSnap.docs.map((d) => d.data() as CitizenRecord);
  const statuses = statusesSnap.docs.map((d) => d.data() as InstitutionalStatusRecord);
  const assignments = assignmentsSnap.docs.map(
    (d) => d.data() as StatusAssignmentRecord,
  );

  return {
    report: buildStatusConsistencyReport({ users, citizens, statuses, assignments }),
    users,
    citizens,
    statuses,
    assignments,
  };
}

export async function reconcileSafeUserStatusMirrors(input: {
  targetUids?: string[];
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<{
  updatedUsersCount: number;
  updatedCitizensCount: number;
  expiredAssignmentsCount: number;
  reportAfter: StatusConsistencyReport;
}> {
  const live = await runLiveStatusConsistencyAudit();
  const requestedSet =
    Array.isArray(input.targetUids) && input.targetUids.length > 0
      ? new Set(input.targetUids)
      : null;

  const targetSafeUids = live.report.safeReconcilableUids.filter(
    (uid) => !requestedSet || requestedSet.has(uid),
  );

  if (targetSafeUids.length === 0) {
    return {
      updatedUsersCount: 0,
      updatedCitizensCount: 0,
      expiredAssignmentsCount: 0,
      reportAfter: live.report,
    };
  }

  const citizenById = new Map(live.citizens.map((c) => [c.citizenId, c]));
  const citizenByUid = new Map(live.citizens.map((c) => [c.uid, c]));
  const actorLabel = sanitizeText(input.operatorName || input.actorEmail, 120);
  const todayISO = new Date().toISOString().slice(0, 10);
  const nowISO = new Date().toISOString();

  let updatedUsersCount = 0;
  let updatedCitizensCount = 0;
  let expiredAssignmentsCount = 0;

  const batch = writeBatch(db);
  for (const uid of targetSafeUids.slice(0, 80)) {
    const user = live.users.find((u) => u.uid === uid);
    if (!user) continue;
    const userAsgs = live.assignments.filter((a) => a.uid === uid);
    const linkedCitizen =
      (user.citizenRecordId ? citizenById.get(user.citizenRecordId) : undefined) ||
      citizenByUid.get(user.uid) ||
      null;

    const derived = appendUserCitizenAndExpiryToBatch({
      batch,
      targetUser: user,
      linkedCitizenId: linkedCitizen?.citizenId || null,
      allStatuses: live.statuses,
      assignmentsForUser: userAsgs,
      todayISO,
      nowISO,
    });
    updatedUsersCount += 1;
    if (linkedCitizen) updatedCitizensCount += 1;
    expiredAssignmentsCount += derived.expiredAssignmentIds.length;
  }

  const logId = generateSafeId('log');
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditLogEntry({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      operatorName: actorLabel,
      action: 'reconcile_status_mirrors',
      module: 'statuses',
      targetCollection: 'users',
      targetId: targetSafeUids[0] || 'bulk_sync',
      summary: `Reconciliación segura no destructiva: ${updatedUsersCount} cuenta(s), ${updatedCitizensCount} expediente(s) ciudadanos y ${expiredAssignmentsCount} asignación(es) vencida(s) sincronizadas.`,
    }),
  );

  await batch.commit();
  const after = await runLiveStatusConsistencyAudit();
  return {
    updatedUsersCount,
    updatedCitizensCount,
    expiredAssignmentsCount,
    reportAfter: after.report,
  };
}

export async function checkMemberServiceStatusEligibility(
  serviceId: string,
): Promise<{ eligible: boolean; error?: string }> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/statuses/check-service-eligibility', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ serviceId }),
  });
  if (res.ok) {
    return { eligible: true };
  }
  const err = (await res.json().catch(() => ({}))) as { error?: string };
  return {
    eligible: false,
    error:
      err.error ||
      'No cumple las condiciones institucionales requeridas para este servicio.',
  };
}
