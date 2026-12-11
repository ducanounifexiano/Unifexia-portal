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
import {
  FIELD_LIMITS,
  generateSafeId,
  isSafeHttpUrl,
  sanitizeText,
  stripUndefinedDeep,
} from '../../validation/schemas';
import {
  computeUserDerivedStatusSnapshot,
  computeValidUntilISO,
  normalizeStatusCode,
  resolveAssignmentEffectiveLifecycle,
} from '../../statusRules';
import type { AutomaticStatusExecutionResult } from './statusesService';
import type {
  AccountCategory,
  AdminCategory,
  AdminGranularPermissionKey,
  AdminGranularPermissions,
  AdminModuleKey,
  AdminRegistryRecord,
  AffiliationCategory,
  ApplicationHistoryEntry,
  ApplicationRecord,
  ApplicationStatus,
  ApplicationType,
  AuditLogRecord,
  AuthorityBodyType,
  AuthorityRecord,
  CallEvaluationCriterion,
  CallEvaluationCriterionScore,
  CallEvaluationDecision,
  CallPermissionsConfig,
  CitizenRecord,
  DirectorySection,
  DocumentaryOfficeRecord,
  DocumentAccessTier,
  DocumentCategory,
  DocumentRecord,
  DocumentStatusHistoryEntry,
  DynamicFormField,
  DynamicFormSection,
  FourPowerSlot,
  InstitutionalCallRecord,
  InstitutionalMemberSectionKey,
  InstitutionalServiceRecord,
  InstitutionalStatusRecord,
  LawOrDecreeRecord,
  MemberDocTier,
  NewsArticleRecord,
  OfficialCommunicationRecord,
  PublicDirectoryEntry,
  StatusAssignmentRecord,
  SystemAdminBootstrapRecord,
  TargetLocationEntry,
  UserAccountRecord,
} from '../../../types/portal';
import { isVerificationServiceRecord } from '../../institutionalServicesCatalog';
import { normalizeVerificationCodeId } from '../../documentLabels';

export interface ActiveAdminAuditContext {
  adminAccountLabel: string;
  adminCategory: AdminCategory | 'system';
  operatorId: string;
  operatorName: string;
  operatorEmail: string;
}

let activeAdminAuditContext: ActiveAdminAuditContext | null = null;

export function setActiveAdminAuditContext(ctx: ActiveAdminAuditContext): void {
  activeAdminAuditContext = { ...ctx };
}

export function clearActiveAdminAuditContext(): void {
  activeAdminAuditContext = null;
}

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

export function buildAuditEntryPayload(input: {
  logId: string;
  actorUid: string;
  actorEmail: string;
  action: string;
  module: AdminModuleKey | 'system';
  targetCollection: string;
  targetId: string;
  summary: string;
  overrideContext?: Partial<ActiveAdminAuditContext>;
}) {
  const ctx = activeAdminAuditContext;
  return {
    logId: input.logId,
    actorUid: input.actorUid,
    actorEmail: input.actorEmail.slice(0, 254),
    adminAccountLabel: sanitizeText(
      input.overrideContext?.adminAccountLabel || ctx?.adminAccountLabel || 'Administración',
      120,
    ),
    adminCategory:
      input.overrideContext?.adminCategory || ctx?.adminCategory || ('system' as const),
    operatorId: sanitizeText(
      input.overrideContext?.operatorId || ctx?.operatorId || input.actorUid,
      128,
    ),
    operatorName: sanitizeText(
      input.overrideContext?.operatorName || ctx?.operatorName || 'Operador Autorizado',
      120,
    ),
    operatorEmail: (
      input.overrideContext?.operatorEmail ||
      ctx?.operatorEmail ||
      input.actorEmail
    ).slice(0, 254),
    action: sanitizeText(input.action, 80),
    module: input.module,
    targetCollection: sanitizeText(input.targetCollection, 64),
    targetId: sanitizeText(input.targetId, 128),
    summary: sanitizeText(input.summary, 500),
    createdAt: serverTimestamp(),
  };
}

export async function writeAuditLog(input: {
  actorUid: string;
  actorEmail: string;
  action: string;
  module: AdminModuleKey | 'system';
  targetCollection: string;
  targetId: string;
  summary: string;
  overrideContext?: Partial<ActiveAdminAuditContext>;
}): Promise<void> {
  const logId = generateSafeId('log');
  const path = `auditLogs/${logId}`;
  try {
    await setDoc(
      doc(db, 'auditLogs', logId),
      buildAuditEntryPayload({ ...input, logId }),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchAuditLogs(): Promise<AuditLogRecord[]> {
  const path = 'auditLogs';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as AuditLogRecord)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt))
      .slice(0, 150);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export function normalizeAdminCategory(
  record?: Pick<AdminRegistryRecord, 'adminCategory' | 'roleLevel'> | null,
): AdminCategory {
  const raw = record?.adminCategory || record?.roleLevel;
  if (raw === 'master_admin' || raw === 'super_admin') return 'master_admin';
  if (raw === 'technical_admin') return 'technical_admin';
  if (raw === 'honorific_admin') return 'honorific_admin';
  return 'governmental_admin';
}

export const ADMIN_CATEGORY_LABELS: Record<AdminCategory, string> = {
  master_admin: 'Administrador maestro',
  technical_admin: 'Administrador técnico',
  governmental_admin: 'Administrador gubernamental',
  honorific_admin: 'Administrador honorífico',
};

function createFullModuleMap(value: boolean): Record<AdminModuleKey, boolean> {
  return {
    dashboard: value,
    applications: value,
    documents: value,
    laws: value,
    calls: value,
    newspaper: value,
    communications: value,
    documentary_office: value,
    authorities: value,
    registry: value,
    statuses: value,
    settings: value,
  };
}

export function createFullGranularPermissions(
  value: boolean,
): AdminGranularPermissions {
  return {
    manageIssuersAndSeals: value,
    createIssuingActors: value,
    editIssuingActors: value,
    registerGraphicSignatures: value,
    editGraphicSignatures: value,
    registerInstitutionalSeals: value,
    editInstitutionalSeals: value,
    suspendReactivateIssuingResources: value,
    deleteIssuingResources: value,
    viewIssuingHistory: value,
    manageDocumentServices: value,
    issueManualDocuments: value,
    approveDocuments: value,
    annulDocuments: value,
    reissueDocuments: value,
    manageCalls: value,
    evaluateCalls: value,
    publishCallResults: value,
    editNewspaperArticles: value,
    reviewApproveNewspaper: value,
    publishScheduleNewspaper: value,
    manageNewspaperCatalog: value,
    manageNewspaperFrontpage: value,
    editCommunications: value,
    reviewApproveCommunications: value,
    publishScheduleCommunications: value,
    manageCommunicationAudiences: value,
    manageCommunicationCatalog: value,
  };
}

/**
 * Establecimiento controlado del primer Administrador Maestro.
 */
export async function completeInitialMasterSetup(input: {
  operatorName: string;
  recoveryEmail: string;
  bootstrapSecret?: string;
}): Promise<{ recoveryKey: string; recoveryEmail: string }> {
  const token = await getIdTokenOrThrow();
  const initRes = await fetch('/api/admin/setup/initialize', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      operatorName: input.operatorName,
      recoveryEmail: input.recoveryEmail,
      bootstrapSecret: input.bootstrapSecret || '',
    }),
  });

  if (!initRes.ok) {
    const err = (await initRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      err.error || 'No fue posible iniciar la configuración del Administrador Maestro.',
    );
  }

  const initData = (await initRes.json()) as {
    recoveryKey: string;
    setupPayload: {
      masterAdminUid: string;
      masterAdminEmail: string;
      operatorName: string;
      operatorEmail: string;
      recoveryEmail: string;
      initializedAtISO: string;
    };
  };

  const { setupPayload, recoveryKey } = initData;
  const uid = setupPayload.masterAdminUid;
  const logId = generateSafeId('log');
  const batch = writeBatch(db);

  batch.set(doc(db, 'admins', uid), {
    uid,
    email: setupPayload.masterAdminEmail,
    displayName: 'Administración',
    accountType: 'administrative_institutional',
    accountNature: 'institutional',
    adminCategory: 'master_admin',
    roleLevel: 'master_admin',
    operatorName: sanitizeText(setupPayload.operatorName, 120),
    operatorEmail: setupPayload.operatorEmail,
    operatorRoleNote: 'Administrador maestro inicial del sistema',
    isActive: true,
    modules: createFullModuleMap(true),
    grantedByUid: uid,
    grantedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'systemSetup', 'adminBootstrap'), {
    setupId: 'adminBootstrap',
    setupLocked: true,
    masterAdminUid: uid,
    masterAdminEmail: setupPayload.masterAdminEmail,
    initializedByOperatorName: sanitizeText(setupPayload.operatorName, 120),
    initializedByOperatorEmail: setupPayload.operatorEmail,
    initializedAtISO: setupPayload.initializedAtISO,
    recoveryEnabled: true,
    recoveryEmail: setupPayload.recoveryEmail,
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'systemSetup', 'publicStatus'), {
    setupId: 'publicStatus',
    setupLocked: true,
    updatedAt: serverTimestamp(),
  });

  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: uid,
      actorEmail: setupPayload.masterAdminEmail,
      action: 'initialize_master_admin',
      module: 'system',
      targetCollection: 'systemSetup',
      targetId: 'adminBootstrap',
      summary: `Establecimiento inicial del Administrador Maestro y bloqueo permanente de configuración por ${setupPayload.operatorName}.`,
      overrideContext: {
        adminAccountLabel: 'Administración',
        adminCategory: 'master_admin',
        operatorId: uid,
        operatorName: setupPayload.operatorName,
        operatorEmail: setupPayload.operatorEmail,
      },
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'systemSetup/adminBootstrap');
  }

  const lockRes = await fetch('/api/admin/setup/confirm-lock', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });
  if (!lockRes.ok) {
    const err = (await lockRes.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      err.error || 'Se creó el registro pero no se pudo confirmar el bloqueo en servidor.',
    );
  }

  return {
    recoveryKey,
    recoveryEmail: setupPayload.recoveryEmail,
  };
}

/**
 * Recuperación controlada del Administrador Maestro mediante clave de recuperación.
 */
export async function completeMasterRecovery(input: {
  recoveryKey: string;
  operatorName: string;
}): Promise<{ newRecoveryKey: string; recoveryEmail: string }> {
  const current = auth.currentUser;
  if (!current || !current.email) {
    throw new Error('Se requiere una sesión autenticada y verificada.');
  }
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/admin/recover-access', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      recoveryKey: input.recoveryKey,
    }),
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'No fue posible validar la recuperación.');
  }

  const data = (await res.json()) as {
    newRecoveryKey: string;
    recoveryEmail: string;
    masterAdminUid: string;
    masterAdminEmail: string;
  };

  const uid = current.uid;
  const email = current.email.toLowerCase();
  const operatorName = sanitizeText(
    input.operatorName || current.displayName || 'Operador de Recuperación',
    120,
  );
  const existingAdminSnap = await getDoc(doc(db, 'admins', uid)).catch(() => null);
  const logId = generateSafeId('log');
  const batch = writeBatch(db);

  if (existingAdminSnap && existingAdminSnap.exists()) {
    batch.update(doc(db, 'admins', uid), {
      email,
      displayName: 'Administración',
      accountType: 'administrative_institutional',
      adminCategory: 'master_admin',
      roleLevel: 'master_admin',
      operatorName,
      operatorEmail: email,
      operatorRoleNote: 'Acceso restaurado mediante recuperación controlada',
      isActive: true,
      modules: createFullModuleMap(true),
      grantedByUid: uid,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(doc(db, 'admins', uid), {
      uid,
      email,
      displayName: 'Administración',
      accountType: 'administrative_institutional',
      adminCategory: 'master_admin',
      roleLevel: 'master_admin',
      operatorName,
      operatorEmail: email,
      operatorRoleNote: 'Acceso restaurado mediante recuperación controlada',
      isActive: true,
      modules: createFullModuleMap(true),
      grantedByUid: uid,
      grantedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  batch.update(doc(db, 'systemSetup', 'adminBootstrap'), {
    masterAdminUid: uid,
    masterAdminEmail: email,
    lastRecoveredAtISO: new Date().toISOString(),
    updatedAt: serverTimestamp(),
  });

  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: uid,
      actorEmail: email,
      action: 'recover_master_admin',
      module: 'system',
      targetCollection: 'admins',
      targetId: uid,
      summary: `Recuperación controlada de Administrador Maestro ejecutada por ${operatorName} (${email}).`,
      overrideContext: {
        adminAccountLabel: 'Administración',
        adminCategory: 'master_admin',
        operatorId: uid,
        operatorName,
        operatorEmail: email,
      },
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'systemSetup/adminBootstrap');
  }

  return {
    newRecoveryKey: data.newRecoveryKey,
    recoveryEmail: data.recoveryEmail,
  };
}

export async function fetchSystemAdminBootstrap(): Promise<SystemAdminBootstrapRecord | null> {
  const path = 'systemSetup/adminBootstrap';
  try {
    const snap = await getDoc(doc(db, 'systemSetup', 'adminBootstrap'));
    return snap.exists() ? (snap.data() as SystemAdminBootstrapRecord) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function rotateSystemRecoveryConfig(input: {
  recoveryEmail: string;
  actorUid: string;
  actorEmail: string;
}): Promise<{ recoveryKey: string; recoveryEmail: string }> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/admin/recovery/rotate-key', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      recoveryEmail: input.recoveryEmail.trim().toLowerCase(),
    }),
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(err.error || 'No se pudo rotar la clave de recuperación.');
  }

  const data = (await res.json()) as {
    recoveryKey: string;
    recoveryEmail: string;
  };

  try {
    await updateDoc(doc(db, 'systemSetup', 'adminBootstrap'), {
      recoveryEnabled: true,
      recoveryEmail: data.recoveryEmail,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'rotate_recovery_key',
      module: 'settings',
      targetCollection: 'systemSetup',
      targetId: 'adminBootstrap',
      summary: `Clave de recuperación rotada y correo designado actualizado a ${data.recoveryEmail}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'systemSetup/adminBootstrap');
  }

  return data;
}

export async function fetchAllApplications(): Promise<ApplicationRecord[]> {
  const path = 'applications';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as ApplicationRecord)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAdminAssistedApplications(
  adminUid: string,
): Promise<ApplicationRecord[]> {
  const path = 'applications';
  try {
    const q = query(
      collection(db, path),
      where('submittedByAdminUid', '==', adminUid),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ApplicationRecord)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createAssistedThirdPartyApplication(input: {
  adminUid: string;
  adminEmail: string;
  operatorName: string;
  operatorEmail: string;
  type: ApplicationType;
  subject: string;
  statement: string;
  beneficiaryFullName: string;
  beneficiaryReference: string;
  beneficiaryTargetUid?: string;
  requestedLegalName?: string;
}): Promise<ApplicationRecord> {
  const beneficiaryName = sanitizeText(input.beneficiaryFullName, 120);
  if (beneficiaryName.length < 2) {
    throw new Error('Indique el nombre del destinatario o beneficiario del trámite.');
  }
  const cleanTargetUid = sanitizeText(input.beneficiaryTargetUid || '', 128);
  if (cleanTargetUid && cleanTargetUid === input.adminUid) {
    throw new Error(
      'Una cuenta administrativa no puede figurar como titular ciudadano beneficiario de un trámite.',
    );
  }

  const applicationId = generateSafeId('app');
  const applicantUid = cleanTargetUid || `third_party_${applicationId}`;
  const nowISO = new Date().toISOString();
  const payload = {
    applicationId,
    applicantUid,
    applicantName: beneficiaryName,
    type: input.type,
    callId: '',
    subject: sanitizeText(input.subject, 180),
    statement: sanitizeText(input.statement, 4000),
    requestedLegalName: sanitizeText(
      input.requestedLegalName || beneficiaryName,
      120,
    ),
    attachmentUrls: [] as string[],
    status: 'submitted' as const,
    adminObservations: '',
    reviewerUid: '',
    statusHistory: [
      {
        status: 'submitted' as const,
        changedByUid: input.adminUid,
        note: `Trámite asistido administrativamente registrado en representación de ${beneficiaryName} por operador ${input.operatorName}.`,
        changedAtISO: nowISO,
      },
    ],
    isAssistedThirdParty: true,
    submittedByAdminUid: input.adminUid,
    submittedByOperatorName: sanitizeText(input.operatorName, 120),
    submittedByOperatorEmail: input.operatorEmail.slice(0, 254),
    beneficiaryFullName: beneficiaryName,
    beneficiaryReference: sanitizeText(input.beneficiaryReference, 240),
    beneficiaryTargetUid: cleanTargetUid,
    linkedDocumentId: '',
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const logId = generateSafeId('log');
  const batch = writeBatch(db);
  batch.set(doc(db, 'applications', applicationId), payload);
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.adminUid,
      actorEmail: input.adminEmail,
      action: 'create_assisted_application',
      module: 'applications',
      targetCollection: 'applications',
      targetId: applicationId,
      summary: `Trámite asistido administrativamente (${input.type}) iniciado para tercero: ${beneficiaryName}.`,
    }),
  );

  try {
    await batch.commit();
    return { ...payload, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `applications/${applicationId}`);
  }
}

export async function transitionApplicationStatus(input: {
  application: ApplicationRecord;
  nextStatus: Exclude<ApplicationStatus, 'draft' | 'cancelled'>;
  observations: string;
  reviewerUid: string;
  reviewerEmail: string;
  citizenshipApproval?: {
    registryNumber: string;
    verifiedFullName: string;
    affiliationCategory: AffiliationCategory;
    institutionalStatusId: string;
    institutionalStatusLabel: string;
    isPubliclyListed: boolean;
  };
}): Promise<AutomaticStatusExecutionResult | undefined> {
  const obs = sanitizeText(input.observations, 2000);
  const nextHistory: ApplicationHistoryEntry[] = [
    ...input.application.statusHistory.slice(-23),
    {
      status: input.nextStatus,
      changedByUid: input.reviewerUid,
      note: obs || `Estado actualizado a ${input.nextStatus}.`,
      changedAtISO: new Date().toISOString(),
    },
  ];

  const appPath = `applications/${input.application.applicationId}`;
  const isThirdParty = input.application.isAssistedThirdParty === true;
  const targetCitizenAccountUid = isThirdParty
    ? (input.application.beneficiaryTargetUid || '').trim()
    : input.application.applicantUid;

  if (
    isThirdParty &&
    targetCitizenAccountUid &&
    targetCitizenAccountUid === input.application.submittedByAdminUid
  ) {
    throw new Error(
      'Integridad de cuenta: una cuenta administrativa nunca puede recibir ciudadanía ni identidad personal.',
    );
  }

  const mergeExecResults = (
    results: Array<AutomaticStatusExecutionResult | undefined>,
  ): AutomaticStatusExecutionResult => {
    const merged: AutomaticStatusExecutionResult = {
      grantedNames: [],
      reversedNames: [],
      flaggedNames: [],
      keptActiveByOtherSourceNames: [],
      skippedReasons: [],
    };
    const warnings: string[] = [];
    for (const r of results) {
      if (!r) continue;
      merged.grantedNames.push(...r.grantedNames);
      merged.reversedNames.push(...r.reversedNames);
      merged.flaggedNames.push(...r.flaggedNames);
      merged.keptActiveByOtherSourceNames.push(...r.keptActiveByOtherSourceNames);
      merged.skippedReasons.push(...r.skippedReasons);
      if (r.warning) warnings.push(r.warning);
    }
    if (warnings.length > 0) {
      merged.warning = warnings.join(' ');
    }
    return merged;
  };

  if (input.nextStatus === 'approved' && input.application.type === 'citizenship') {
    const approval = input.citizenshipApproval;
    if (!approval || !approval.registryNumber.trim() || !approval.verifiedFullName.trim()) {
      throw new Error(
        'Para aprobar ciudadanía debe especificar el número de registro y el nombre legal verificado.',
      );
    }

    const citizenId = generateSafeId('cit');
    const logId = generateSafeId('log');
    const batch = writeBatch(db);
    const nowISO = new Date().toISOString();
    const todayISO = nowISO.slice(0, 10);
    const requestedStatusId =
      approval.institutionalStatusId &&
      approval.institutionalStatusId !== 'citizen_active'
        ? approval.institutionalStatusId.trim()
        : '';

    let syncedCitizenStatusId = '';
    let syncedCitizenStatusLabel = 'Ciudadano Aprobado';
    const preGrantedNames: string[] = [];

    if (targetCitizenAccountUid) {
      const userRef = doc(db, 'users', targetCitizenAccountUid);
      const [userSnap, allStatusesSnap, existingAsgSnap] = await Promise.all([
        getDoc(userRef),
        getDocs(collection(db, 'institutionalStatuses')),
        getDocs(
          query(
            collection(db, 'institutionalStatusAssignments'),
            where('uid', '==', targetCitizenAccountUid),
          ),
        ),
      ]);

      if (!userSnap.exists()) {
        if (!isThirdParty) {
          throw new Error('No se encontró la cuenta del solicitante en /users.');
        }
      } else {
        const targetUser = userSnap.data() as UserAccountRecord;
        const allStatuses = allStatusesSnap.docs.map(
          (d) => d.data() as InstitutionalStatusRecord,
        );
        const existingAssignments = existingAsgSnap.docs.map(
          (d) => d.data() as StatusAssignmentRecord,
        );
        const nextAssignments = [...existingAssignments];

        if (requestedStatusId) {
          const selectedStatus = allStatuses.find(
            (s) => s.statusId === requestedStatusId,
          );
          if (!selectedStatus) {
            throw new Error(
              'La condición institucional seleccionada para la ciudadanía no existe en el catálogo.',
            );
          }
          if (!selectedStatus.isActive) {
            throw new Error(
              `La condición "${selectedStatus.name}" se encuentra inhabilitada en Estados Institucionales.`,
            );
          }
          const alreadyActive = existingAssignments.some(
            (asg) =>
              asg.statusId === selectedStatus.statusId &&
              resolveAssignmentEffectiveLifecycle(asg, todayISO) === 'active',
          );
          if (!alreadyActive) {
            const assignmentId = generateSafeId('st_cit');
            const operatorLabel = sanitizeText(
              activeAdminAuditContext?.operatorName || input.reviewerEmail,
              120,
            );
            const reason = `Condición vinculada a la aprobación oficial de ciudadanía (${approval.registryNumber}).`;
            const asgPayload = {
              assignmentId,
              uid: targetCitizenAccountUid,
              username: sanitizeText(targetUser.username, 40),
              accountDisplayName: sanitizeText(approval.verifiedFullName, 120),
              statusId: selectedStatus.statusId,
              statusCode:
                normalizeStatusCode(selectedStatus.code) || selectedStatus.code,
              statusNameSnapshot: sanitizeText(selectedStatus.name, 120),
              grantsSectionsSnapshot: Array.isArray(
                selectedStatus.grantsInstitutionalSections,
              )
                ? selectedStatus.grantsInstitutionalSections
                : [],
              grantsCitizenTierSnapshot: false,
              origin: 'automatic' as const,
              status: 'active' as const,
              grantedByUid: input.reviewerUid,
              grantedByName: operatorLabel,
              triggerEventType: 'citizenship_approved' as const,
              triggerReferenceId: input.application.applicationId,
              eventDedupeKey: `${targetCitizenAccountUid}:${selectedStatus.statusId}:citizenship_approved:${input.application.applicationId}`,
              reason,
              validFromISO: todayISO,
              validUntilISO: computeValidUntilISO(
                todayISO,
                selectedStatus.validityMode,
                selectedStatus.defaultValidityDays,
              ),
              history: [
                {
                  action: 'granted' as const,
                  atISO: nowISO,
                  byUid: input.reviewerUid,
                  byName: operatorLabel,
                  origin: 'automatic' as const,
                  note: reason,
                },
              ],
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            batch.set(
              doc(db, 'institutionalStatusAssignments', assignmentId),
              asgPayload,
            );
            nextAssignments.push({
              ...asgPayload,
              createdAt: null,
              updatedAt: null,
            } as StatusAssignmentRecord);
            preGrantedNames.push(selectedStatus.name);
          }
        }

        const derived = computeUserDerivedStatusSnapshot(
          { isCitizen: true },
          allStatuses,
          nextAssignments,
          todayISO,
        );
        syncedCitizenStatusId = derived.institutionalStatusId;
        syncedCitizenStatusLabel = derived.institutionalStatusLabel;

        batch.update(userRef, {
          displayName: sanitizeText(approval.verifiedFullName, 120),
          legalNameVerified: true,
          accountCategory: 'approved_citizen',
          isCitizen: true,
          citizenRecordId: citizenId,
          institutionalStatusId: derived.institutionalStatusId,
          institutionalStatusIds: derived.institutionalStatusIds,
          institutionalStatusLabel: derived.institutionalStatusLabel,
          allowedDocTiers: derived.allowedDocTiers,
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.update(doc(db, 'applications', input.application.applicationId), {
      status: 'approved',
      adminObservations: obs,
      reviewerUid: input.reviewerUid,
      statusHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'citizens', citizenId), {
      citizenId,
      uid: input.application.applicantUid,
      registryNumber: sanitizeText(approval.registryNumber, 64),
      verifiedFullName: sanitizeText(approval.verifiedFullName, 120),
      institutionalStatusId: syncedCitizenStatusId,
      institutionalStatusLabel: syncedCitizenStatusLabel,
      affiliationCategory: approval.affiliationCategory,
      titlesOrRanks: [],
      isPubliclyListed: approval.isPubliclyListed,
      approvedByUid: input.reviewerUid,
      approvedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(
      doc(db, 'auditLogs', logId),
      buildAuditEntryPayload({
        logId,
        actorUid: input.reviewerUid,
        actorEmail: input.reviewerEmail,
        action: 'approve_citizenship',
        module: 'applications',
        targetCollection: 'citizens',
        targetId: citizenId,
        summary: `Aprobación ciudadana otorgada a ${approval.verifiedFullName} (${approval.registryNumber})${
          isThirdParty ? ' [Trámite asistido para tercero]' : ''
        }.`,
      }),
    );

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, appPath);
    }

    if (targetCitizenAccountUid) {
      const { triggerAutomaticStatusForEvent } = await import('./statusesService');
      let exec1: AutomaticStatusExecutionResult | undefined;
      let exec2: AutomaticStatusExecutionResult | undefined;
      try {
        exec1 = await triggerAutomaticStatusForEvent({
          triggerEventType: 'citizenship_approved',
          targetUid: targetCitizenAccountUid,
          applicationId: input.application.applicationId,
          applicationType: input.application.type,
          actorUid: input.reviewerUid,
          actorEmail: input.reviewerEmail,
          operatorName: activeAdminAuditContext?.operatorName,
        });
      } catch (err) {
        exec1 = {
          grantedNames: [],
          reversedNames: [],
          flaggedNames: [],
          keptActiveByOtherSourceNames: [],
          skippedReasons: [],
          warning:
            err instanceof Error
              ? `Ciudadanía aprobada, pero falló la automatización citizenship_approved: ${err.message}`
              : 'Ciudadanía aprobada, pero falló la automatización citizenship_approved.',
        };
      }
      try {
        exec2 = await triggerAutomaticStatusForEvent({
          triggerEventType: 'application_approved',
          targetUid: targetCitizenAccountUid,
          applicationId: input.application.applicationId,
          applicationType: input.application.type,
          serviceId: input.application.serviceId || '',
          actorUid: input.reviewerUid,
          actorEmail: input.reviewerEmail,
          operatorName: activeAdminAuditContext?.operatorName,
        });
      } catch (err) {
        exec2 = {
          grantedNames: [],
          reversedNames: [],
          flaggedNames: [],
          keptActiveByOtherSourceNames: [],
          skippedReasons: [],
          warning:
            err instanceof Error
              ? `Ciudadanía aprobada, pero falló la automatización application_approved: ${err.message}`
              : 'Ciudadanía aprobada, pero falló la automatización application_approved.',
        };
      }
      return mergeExecResults([
        preGrantedNames.length > 0
          ? {
              grantedNames: preGrantedNames,
              reversedNames: [],
              flaggedNames: [],
              keptActiveByOtherSourceNames: [],
              skippedReasons: [],
            }
          : undefined,
        exec1,
        exec2,
      ]);
    }
    return undefined;
  }

  if (
    input.nextStatus === 'approved' &&
    input.application.type === 'identity_correction' &&
    input.application.requestedLegalName.trim() &&
    targetCitizenAccountUid
  ) {
    const userRef = doc(db, 'users', targetCitizenAccountUid);
    const userSnap = await getDoc(userRef);
    const batch = writeBatch(db);
    const logId = generateSafeId('log');

    batch.update(doc(db, 'applications', input.application.applicationId), {
      status: 'approved',
      adminObservations: obs,
      reviewerUid: input.reviewerUid,
      statusHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });

    if (userSnap.exists()) {
      batch.update(userRef, {
        displayName: sanitizeText(input.application.requestedLegalName, 120),
        legalNameVerified: true,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(
      doc(db, 'auditLogs', logId),
      buildAuditEntryPayload({
        logId,
        actorUid: input.reviewerUid,
        actorEmail: input.reviewerEmail,
        action: 'approve_identity_correction',
        module: 'applications',
        targetCollection: 'users',
        targetId: targetCitizenAccountUid,
        summary: `Corrección de identidad aprobada para ${input.application.requestedLegalName}.`,
      }),
    );

    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, appPath);
    }

    if (targetCitizenAccountUid) {
      const { triggerAutomaticStatusForEvent } = await import('./statusesService');
      try {
        return await triggerAutomaticStatusForEvent({
          triggerEventType: 'application_approved',
          targetUid: targetCitizenAccountUid,
          applicationId: input.application.applicationId,
          applicationType: input.application.type,
          serviceId: input.application.serviceId || '',
          actorUid: input.reviewerUid,
          actorEmail: input.reviewerEmail,
          operatorName: activeAdminAuditContext?.operatorName,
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
              ? `Solicitud aprobada, pero falló la evaluación de estados institucionales: ${err.message}`
              : 'Solicitud aprobada, pero falló la evaluación de estados institucionales.',
        };
      }
    }
    return undefined;
  }

  try {
    await updateDoc(doc(db, 'applications', input.application.applicationId), {
      status: input.nextStatus,
      adminObservations: obs,
      reviewerUid: input.reviewerUid,
      statusHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: input.reviewerUid,
      actorEmail: input.reviewerEmail,
      action: `application_${input.nextStatus}`,
      module: 'applications',
      targetCollection: 'applications',
      targetId: input.application.applicationId,
      summary: `Solicitud ${input.application.applicationId} actualizada a estado ${input.nextStatus}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, appPath);
  }

  if (input.nextStatus === 'approved' && targetCitizenAccountUid) {
    const { triggerAutomaticStatusForEvent } = await import('./statusesService');
    try {
      return await triggerAutomaticStatusForEvent({
        triggerEventType: 'application_approved',
        targetUid: targetCitizenAccountUid,
        applicationId: input.application.applicationId,
        applicationType: input.application.type,
        serviceId: input.application.serviceId || '',
        actorUid: input.reviewerUid,
        actorEmail: input.reviewerEmail,
        operatorName: activeAdminAuditContext?.operatorName,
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
            ? `Solicitud aprobada, pero falló la evaluación de estados institucionales: ${err.message}`
            : 'Solicitud aprobada, pero falló la evaluación de estados institucionales.',
      };
    }
  }
  return undefined;
}

export async function fetchAllDocuments(): Promise<DocumentRecord[]> {
  const path = 'documents';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as DocumentRecord)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAdminCustodiedDocuments(
  adminUid: string,
): Promise<DocumentRecord[]> {
  const path = 'documents';
  try {
    const q = query(
      collection(db, path),
      where('managedByAdminUid', '==', adminUid),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as DocumentRecord)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function issueInstitutionalDocument(input: {
  folio: string;
  title: string;
  category: DocumentCategory;
  accessTier: DocumentAccessTier;
  ownerUid: string;
  issuingAuthority: string;
  issueDate: string;
  fileUrl: string;
  storagePath: string;
  actorUid: string;
  actorEmail: string;
}): Promise<DocumentRecord> {
  const cleanFolio = sanitizeText(input.folio, 64).replace(/[^a-zA-Z0-9_-]/g, '-');
  if (!cleanFolio || cleanFolio.length < 3) {
    throw new Error(
      'El folio debe tener al menos 3 caracteres válidos (letras, números o guiones).',
    );
  }
  if (!isSafeHttpUrl(input.fileUrl)) {
    throw new Error('La URL del archivo debe utilizar el protocolo HTTP o HTTPS.');
  }

  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/documents/generate-integrity', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      folio: cleanFolio,
      title: input.title,
      category: input.category,
      issuingAuthority: input.issuingAuthority,
      issueDate: input.issueDate,
    }),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      errBody.error || 'El servidor no pudo generar la huella de verificación.',
    );
  }

  const integrity = (await res.json()) as {
    sha256Checksum: string;
    verificationCode: string;
  };

  const documentId = generateSafeId('doc');
  const officeRecordId = generateSafeId('ofc');
  const logId = generateSafeId('log');
  const issuedAtISO = new Date().toISOString();
  const operatorName = sanitizeText(
    activeAdminAuditContext?.operatorName || input.actorEmail,
    120,
  );
  const normalizedCode = normalizeVerificationCodeId(integrity.verificationCode);
  const batch = writeBatch(db);

  const initialHistory: DocumentStatusHistoryEntry[] = [
    {
      status: 'active',
      reason: 'Emisión oficial inicial registrada en base de datos.',
      changedByUid: input.actorUid,
      changedByName: operatorName,
      changedAtISO: issuedAtISO,
    },
  ];

  const docPayload = {
    documentId,
    folio: cleanFolio,
    verificationCode: integrity.verificationCode,
    sha256Checksum: integrity.sha256Checksum,
    title: sanitizeText(input.title, 200),
    category: input.category,
    accessTier: input.accessTier,
    ownerUid: sanitizeText(input.ownerUid, 128),
    issuingAuthority: sanitizeText(input.issuingAuthority, 160),
    issuedByUid: input.actorUid,
    issueDate: sanitizeText(input.issueDate, 40),
    fileUrl: input.fileUrl.trim(),
    storagePath: sanitizeText(input.storagePath, 512),
    status: 'active' as const,
    officeRecordId,
    lastStatusReason: 'Emisión oficial inicial registrada en base de datos.',
    lastStatusChangedAtISO: issuedAtISO,
    lastStatusChangedByUid: input.actorUid,
    lastStatusChangedByName: operatorName,
    statusHistory: initialHistory,
    issuanceMode: 'standard' as const,
    deliveryStatus: 'not_applicable' as const,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const verificationPayload = {
    folio: cleanFolio,
    verificationCode: integrity.verificationCode,
    documentId,
    officeRecordId,
    title: docPayload.title,
    category: docPayload.category,
    issuingAuthority: docPayload.issuingAuthority,
    issueDate: docPayload.issueDate,
    sha256Checksum: integrity.sha256Checksum,
    status: 'active' as const,
    statusReason: '',
    statusChangedAtISO: issuedAtISO,
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, 'documents', documentId), docPayload);
  batch.set(doc(db, 'documentVerifications', cleanFolio), verificationPayload);
  batch.set(doc(db, 'documentVerificationCodes', normalizedCode), verificationPayload);

  batch.set(doc(db, 'documentaryOffice', officeRecordId), {
    recordId: officeRecordId,
    folio: cleanFolio,
    recordType: 'issuance',
    linkedDocumentId: documentId,
    subject: docPayload.title,
    issuingAuthority: docPayload.issuingAuthority,
    status: 'certified',
    notes: `Documento emitido y registrado con código ${integrity.verificationCode} en índice público de verificación.`,
    handledByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'issue_document',
      module: 'documents',
      targetCollection: 'documents',
      targetId: documentId,
      summary: `Emisión documental folio ${cleanFolio} (asiento ${officeRecordId}): ${docPayload.title}.`,
    }),
  );

  try {
    await batch.commit();
    return { ...docPayload, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `documents/${documentId}`);
  }
}

/**
 * Emite un documento en modo manual/asistido para un tercero (custodiado en el Mi Espacio administrativo)
 * listo para descarga, impresión física o entrega posterior a su cuenta Unifexiana.
 */
export async function issueManualThirdPartyDocument(input: {
  folio: string;
  title: string;
  category: DocumentCategory;
  accessTier: DocumentAccessTier;
  issuingAuthority: string;
  issueDate: string;
  fileUrl: string;
  storagePath: string;
  recipientFullName: string;
  recipientReference: string;
  recipientContactEmail: string;
  linkedApplicationId?: string;
  documentContentSummary: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<DocumentRecord> {
  const cleanFolio = sanitizeText(input.folio, 64).replace(/[^a-zA-Z0-9_-]/g, '-');
  if (!cleanFolio || cleanFolio.length < 3) {
    throw new Error(
      'El folio debe tener al menos 3 caracteres válidos (letras, números o guiones).',
    );
  }
  if (!isSafeHttpUrl(input.fileUrl)) {
    throw new Error('La URL del archivo debe utilizar HTTP o HTTPS.');
  }
  const recipientName = sanitizeText(input.recipientFullName, 120);
  if (recipientName.length < 2) {
    throw new Error('Debe indicar el nombre completo del destinatario del documento.');
  }

  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/documents/generate-integrity', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      folio: cleanFolio,
      title: input.title,
      category: input.category,
      issuingAuthority: input.issuingAuthority,
      issueDate: input.issueDate,
    }),
  });

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(
      errBody.error || 'El servidor no pudo generar la huella de verificación documental.',
    );
  }

  const integrity = (await res.json()) as {
    sha256Checksum: string;
    verificationCode: string;
  };

  const documentId = generateSafeId('doc');
  const officeRecordId = generateSafeId('ofc');
  const logId = generateSafeId('log');
  const issuedAtISO = new Date().toISOString();
  const normalizedCode = normalizeVerificationCodeId(integrity.verificationCode);
  const batch = writeBatch(db);
  const cleanLinkedAppId = sanitizeText(input.linkedApplicationId || '', 128);
  const cleanOperatorName = sanitizeText(input.operatorName, 120);

  const initialHistory: DocumentStatusHistoryEntry[] = [
    {
      status: 'active',
      reason: 'Emisión oficial manual registrada en custodia administrativa.',
      changedByUid: input.actorUid,
      changedByName: cleanOperatorName,
      changedAtISO: issuedAtISO,
    },
  ];

  const docPayload = {
    documentId,
    folio: cleanFolio,
    verificationCode: integrity.verificationCode,
    sha256Checksum: integrity.sha256Checksum,
    title: sanitizeText(input.title, 200),
    category: input.category,
    accessTier: input.accessTier,
    ownerUid: '',
    issuingAuthority: sanitizeText(input.issuingAuthority, 160),
    issuedByUid: input.actorUid,
    issueDate: sanitizeText(input.issueDate, 40),
    fileUrl: input.fileUrl.trim(),
    storagePath: sanitizeText(input.storagePath, 512),
    status: 'active' as const,
    officeRecordId,
    lastStatusReason: 'Emisión oficial manual registrada en custodia administrativa.',
    lastStatusChangedAtISO: issuedAtISO,
    lastStatusChangedByUid: input.actorUid,
    lastStatusChangedByName: cleanOperatorName,
    statusHistory: initialHistory,
    issuanceMode: 'manual_third_party' as const,
    managedByAdminUid: input.actorUid,
    issuedByOperatorName: cleanOperatorName,
    issuedByOperatorEmail: input.actorEmail.slice(0, 254),
    recipientFullName: recipientName,
    recipientReference: sanitizeText(input.recipientReference, 240),
    recipientContactEmail: input.recipientContactEmail.trim().slice(0, 254),
    linkedApplicationId: cleanLinkedAppId,
    deliveryStatus: 'custodied_for_delivery' as const,
    deliveredToUid: '',
    deliveredToEmail: '',
    deliveredAtISO: '',
    deliveredByOperatorName: '',
    documentContentSummary: sanitizeText(input.documentContentSummary, 4000),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const verificationPayload = {
    folio: cleanFolio,
    verificationCode: integrity.verificationCode,
    documentId,
    officeRecordId,
    title: docPayload.title,
    category: docPayload.category,
    issuingAuthority: docPayload.issuingAuthority,
    issueDate: docPayload.issueDate,
    sha256Checksum: integrity.sha256Checksum,
    status: 'active' as const,
    statusReason: '',
    statusChangedAtISO: issuedAtISO,
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, 'documents', documentId), docPayload);
  batch.set(doc(db, 'documentVerifications', cleanFolio), verificationPayload);
  batch.set(doc(db, 'documentVerificationCodes', normalizedCode), verificationPayload);

  batch.set(doc(db, 'documentaryOffice', officeRecordId), {
    recordId: officeRecordId,
    folio: cleanFolio,
    recordType: 'issuance',
    linkedDocumentId: documentId,
    subject: `${docPayload.title} (Emisión manual para ${recipientName})`,
    issuingAuthority: docPayload.issuingAuthority,
    status: 'certified',
    notes: `Documento emitido manualmente en custodia administrativa para ${recipientName} por operador ${cleanOperatorName}.`,
    handledByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (cleanLinkedAppId) {
    batch.update(doc(db, 'applications', cleanLinkedAppId), {
      linkedDocumentId: documentId,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'issue_manual_third_party_document',
      module: 'documents',
      targetCollection: 'documents',
      targetId: documentId,
      summary: `Emisión manual para tercero (${recipientName}) folio ${cleanFolio}: ${docPayload.title}.`,
    }),
  );

  try {
    await batch.commit();
    return { ...docPayload, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `documents/${documentId}`);
  }
}

/**
 * Entrega o transfiere un documento custodiado en el Mi Espacio administrativo a la cuenta Unifexiana
 * del destinatario, preservando intactos el documento original, su folio y el registro de emisión.
 */
export async function deliverThirdPartyDocumentToAccount(input: {
  docRecord: DocumentRecord;
  targetUser: UserAccountRecord;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  if (input.targetUser.uid === input.actorUid) {
    throw new Error(
      'No puede entregar un documento de tercero a la propia cuenta administrativa.',
    );
  }
  const targetAdminSnap = await getDoc(doc(db, 'admins', input.targetUser.uid)).catch(
    () => null,
  );
  if (targetAdminSnap && targetAdminSnap.exists()) {
    throw new Error(
      'La cuenta destino pertenece al registro administrativo institucional, no a una cuenta personal destinataria.',
    );
  }

  const deliveredAtISO = new Date().toISOString();
  const officeRecordId = generateSafeId('ofc');
  const logId = generateSafeId('log');
  const batch = writeBatch(db);

  batch.update(doc(db, 'documents', input.docRecord.documentId), {
    ownerUid: input.targetUser.uid,
    deliveryStatus: 'delivered_to_account',
    deliveredToUid: input.targetUser.uid,
    deliveredToEmail: input.targetUser.email.slice(0, 254),
    deliveredAtISO,
    deliveredByOperatorName: sanitizeText(input.operatorName, 120),
    updatedAt: serverTimestamp(),
  });

  batch.set(doc(db, 'documentaryOffice', officeRecordId), {
    recordId: officeRecordId,
    folio: input.docRecord.folio,
    recordType: 'custody_transfer',
    linkedDocumentId: input.docRecord.documentId,
    subject: `Entrega a cuenta Unifexiana: ${input.docRecord.title}`,
    issuingAuthority: input.docRecord.issuingAuthority,
    status: 'certified',
    notes: `Documento entregado digitalmente a cuenta ${input.targetUser.email} (UID ${input.targetUser.uid}) preservando el registro original de emisión (${input.docRecord.folio}).`,
    handledByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'deliver_third_party_document',
      module: 'documentary_office',
      targetCollection: 'documents',
      targetId: input.docRecord.documentId,
      summary: `Entrega de documento folio ${input.docRecord.folio} a la cuenta ${input.targetUser.email} preservando custodia y registro original.`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `documents/${input.docRecord.documentId}`,
    );
  }

  if (input.docRecord.status === 'active') {
    const { triggerAutomaticStatusForEvent } = await import('./statusesService');
    await triggerAutomaticStatusForEvent({
      triggerEventType: 'document_issued',
      targetUid: input.targetUser.uid,
      documentId: input.docRecord.documentId,
      serviceId: input.docRecord.serviceId || '',
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      operatorName: input.operatorName,
    }).catch(() => undefined);
  }
}

export async function toggleDocumentRevocation(input: {
  docRecord: DocumentRecord;
  nextStatus: 'active' | 'revoked';
  reason: string;
  actorUid: string;
  actorEmail: string;
  operatorName?: string;
}): Promise<void> {
  const cleanReason = sanitizeText(input.reason, 400);
  if (cleanReason.length < 5) {
    throw new Error(
      'Debe indicar el motivo fundamentado del cambio de estado documental (mínimo 5 caracteres).',
    );
  }

  const changedAtISO = new Date().toISOString();
  const actorName = sanitizeText(
    input.operatorName || activeAdminAuditContext?.operatorName || input.actorEmail,
    120,
  );
  const officeRecordId = generateSafeId('ofc');
  const logId = generateSafeId('log');
  const normalizedCode = normalizeVerificationCodeId(input.docRecord.verificationCode);

  const priorHistory: DocumentStatusHistoryEntry[] = Array.isArray(
    input.docRecord.statusHistory,
  )
    ? input.docRecord.statusHistory
    : [
        {
          status: input.docRecord.status,
          reason: 'Estado previo registrado antes de trazabilidad extendida.',
          changedByUid: input.docRecord.issuedByUid,
          changedByName: input.docRecord.issuedByOperatorName || 'Autoridad emisora',
          changedAtISO: input.docRecord.issueDate,
        },
      ];

  const nextHistory: DocumentStatusHistoryEntry[] = [
    ...priorHistory,
    {
      status: input.nextStatus,
      reason: cleanReason,
      changedByUid: input.actorUid,
      changedByName: actorName,
      changedAtISO,
    },
  ].slice(-50);

  const batch = writeBatch(db);

  batch.update(doc(db, 'documents', input.docRecord.documentId), {
    status: input.nextStatus,
    lastStatusReason: cleanReason,
    lastStatusChangedAtISO: changedAtISO,
    lastStatusChangedByUid: input.actorUid,
    lastStatusChangedByName: actorName,
    statusHistory: nextHistory,
    updatedAt: serverTimestamp(),
  });

  const verificationPayload = {
    folio: input.docRecord.folio,
    verificationCode: input.docRecord.verificationCode,
    documentId: input.docRecord.documentId,
    officeRecordId: input.docRecord.officeRecordId || officeRecordId,
    title: input.docRecord.title,
    category: input.docRecord.category,
    issuingAuthority: input.docRecord.issuingAuthority,
    issueDate: input.docRecord.issueDate,
    sha256Checksum: input.docRecord.sha256Checksum,
    status: input.nextStatus,
    statusReason: cleanReason,
    statusChangedAtISO: changedAtISO,
    updatedAt: serverTimestamp(),
  };

  batch.set(doc(db, 'documentVerifications', input.docRecord.folio), verificationPayload, {
    merge: true,
  });
  batch.set(doc(db, 'documentVerificationCodes', normalizedCode), verificationPayload, {
    merge: true,
  });

  batch.set(doc(db, 'documentaryOffice', officeRecordId), {
    recordId: officeRecordId,
    folio: input.docRecord.folio,
    recordType: 'verification_audit',
    linkedDocumentId: input.docRecord.documentId,
    subject:
      input.nextStatus === 'revoked'
        ? `Anulación / revocación de folio ${input.docRecord.folio}`
        : `Reactivación de vigencia de folio ${input.docRecord.folio}`,
    issuingAuthority: input.docRecord.issuingAuthority,
    status: 'certified',
    notes: `Motivo: ${cleanReason} · Responsable autorizado: ${actorName} (${input.actorEmail}) · Fecha ISO: ${changedAtISO}`,
    handledByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `document_${input.nextStatus}`,
      module: 'documents',
      targetCollection: 'documents',
      targetId: input.docRecord.documentId,
      summary: `Folio ${input.docRecord.folio} cambiado a ${input.nextStatus} (${actorName}). Motivo: ${cleanReason}`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `documents/${input.docRecord.documentId}`,
    );
  }

  const targetUid = (
    input.docRecord.deliveredToUid ||
    input.docRecord.ownerUid ||
    ''
  ).trim();
  if (input.nextStatus === 'revoked' && targetUid) {
    const { triggerAutomaticStatusForEvent } = await import('./statusesService');
    await triggerAutomaticStatusForEvent({
      triggerEventType: 'document_annulled',
      targetUid,
      documentId: input.docRecord.documentId,
      serviceId: input.docRecord.serviceId || '',
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      operatorName: actorName,
    }).catch(() => undefined);
  }
}

export async function syncDocumentVerificationIndices(input: {
  docs: DocumentRecord[];
  actorUid: string;
  actorEmail: string;
}): Promise<number> {
  const indexable = input.docs.filter(
    (d): d is DocumentRecord & { status: 'active' | 'revoked' } =>
      d.status === 'active' || d.status === 'revoked',
  );
  if (indexable.length === 0) {
    return 0;
  }

  let synced = 0;
  const chunkSize = 100;
  for (let i = 0; i < indexable.length; i += chunkSize) {
    const chunk = indexable.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    for (const d of chunk) {
      const normalizedCode = normalizeVerificationCodeId(d.verificationCode);
      const verificationPayload = {
        folio: d.folio,
        verificationCode: d.verificationCode,
        documentId: d.documentId,
        officeRecordId: d.officeRecordId || '',
        title: d.title,
        category: d.category,
        issuingAuthority: d.issuingAuthority,
        issueDate: d.issueDate,
        sha256Checksum: d.sha256Checksum,
        status: d.status,
        statusReason: d.lastStatusReason || '',
        statusChangedAtISO: d.lastStatusChangedAtISO || '',
        updatedAt: serverTimestamp(),
      };
      batch.set(doc(db, 'documentVerifications', d.folio), verificationPayload, {
        merge: true,
      });
      batch.set(doc(db, 'documentVerificationCodes', normalizedCode), verificationPayload, {
        merge: true,
      });
      synced += 1;
    }
    if (i === 0) {
      const logId = generateSafeId('log');
      batch.set(
        doc(db, 'auditLogs', logId),
        buildAuditEntryPayload({
          logId,
          actorUid: input.actorUid,
          actorEmail: input.actorEmail,
          action: 'sync_verification_indices',
          module: 'documentary_office',
          targetCollection: 'documentVerificationCodes',
          targetId: 'batch_sync',
          summary: `Sincronización de ${indexable.length} registros documentales con índices públicos de folio y código.`,
        }),
      );
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'documentVerificationCodes');
    }
  }
  return synced;
}

export async function fetchDocumentaryOfficeRecords(): Promise<DocumentaryOfficeRecord[]> {
  const path = 'documentaryOffice';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as DocumentaryOfficeRecord)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveDocumentaryOfficeRecord(input: {
  recordId?: string;
  folio: string;
  recordType: DocumentaryOfficeRecord['recordType'];
  linkedDocumentId: string;
  subject: string;
  issuingAuthority: string;
  status: DocumentaryOfficeRecord['status'];
  notes: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const recordId = input.recordId || generateSafeId('ofc');
  const path = `documentaryOffice/${recordId}`;
  try {
    const ref = doc(db, 'documentaryOffice', recordId);
    const existing = await getDoc(ref);
    if (existing.exists()) {
      await updateDoc(ref, {
        folio: sanitizeText(input.folio, 64),
        recordType: input.recordType,
        linkedDocumentId: sanitizeText(input.linkedDocumentId, 128),
        subject: sanitizeText(input.subject, 220),
        issuingAuthority: sanitizeText(input.issuingAuthority, 160),
        status: input.status,
        notes: sanitizeText(input.notes, 2000),
        handledByUid: input.actorUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        recordId,
        folio: sanitizeText(input.folio, 64),
        recordType: input.recordType,
        linkedDocumentId: sanitizeText(input.linkedDocumentId, 128),
        subject: sanitizeText(input.subject, 220),
        issuingAuthority: sanitizeText(input.issuingAuthority, 160),
        status: input.status,
        notes: sanitizeText(input.notes, 2000),
        handledByUid: input.actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'save_documentary_office',
      module: 'documentary_office',
      targetCollection: 'documentaryOffice',
      targetId: recordId,
      summary: `Registro de Oficina Documental (${input.folio}): ${input.subject}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllCalls(): Promise<InstitutionalCallRecord[]> {
  const path = 'calls';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as InstitutionalCallRecord)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCallShell(input: {
  title: string;
  code?: string;
  category: InstitutionalCallRecord['category'];
  description: string;
  responsibleBody?: string;
  ctaLabel?: string;
  actorUid: string;
  actorEmail: string;
}): Promise<InstitutionalCallRecord> {
  const title = sanitizeText(input.title, 200);
  if (title.length < 3) {
    throw new Error('El título de la convocatoria debe tener al menos 3 caracteres.');
  }
  const callId = generateSafeId('call');
  const code = sanitizeText(
    input.code || `UNX-CONV-${callId.slice(-4).toUpperCase()}`,
    48,
  ).toUpperCase();
  const payload = {
    callId,
    code,
    title,
    category: input.category,
    description: sanitizeText(input.description, 4000),
    requirements: '',
    openDate: '',
    closeDate: '',
    evaluationDeadline: '',
    resultsPublishDate: '',
    status: 'created' as const,
    visibilityScope: 'public' as const,
    locations: [] as TargetLocationEntry[],
    allowedAccountCategories: [] as AccountCategory[],
    responsibleBody: sanitizeText(input.responsibleBody || 'Órgano Convocante', 160),
    ctaLabel: sanitizeText(input.ctaLabel || 'Postular a convocatoria', 100),
    requiresForm: true,
    formFields: [
      {
        fieldId: 'fld_call_motivo',
        label: 'Exposición de motivos y antecedentes',
        variableKey: 'exposicion_motivos',
        type: 'text' as const,
        required: true,
        placeholder: 'Describa su trayectoria y fundamentos para esta convocatoria',
      },
    ],
    evaluationCriteria: [
      {
        criterionId: 'crit_cumplimiento',
        name: 'Cumplimiento de requisitos',
        maxScore: 50,
        weight: 50,
        description: 'Verificación documental y de elegibilidad.',
      },
      {
        criterionId: 'crit_merito',
        name: 'Mérito e idoneidad institucional',
        maxScore: 50,
        weight: 50,
        description: 'Valoración del tribunal u órgano evaluador.',
      },
    ],
    resultsPublished: false,
    resultsSummary: '',
    permissions: {
      allowEvaluatorCategories: ['master_admin', 'governmental_admin', 'honorific_admin'] as AdminCategory[],
      allowResultPublisherCategories: ['master_admin', 'governmental_admin'] as AdminCategory[],
      allowEvaluatorAdminUids: [] as string[],
      allowPublisherAdminUids: [] as string[],
    },
    createdByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'calls', callId), payload);
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'create_call_shell',
      module: 'calls',
      targetCollection: 'calls',
      targetId: callId,
      summary: `Convocatoria creada en estado inicial (sin publicar): "${title}" (${code}).`,
    });
    return { ...payload, createdAt: null, updatedAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `calls/${callId}`);
  }
}

export async function saveCall(input: {
  callId?: string;
  code?: string;
  title: string;
  category: InstitutionalCallRecord['category'];
  description: string;
  requirements: string;
  openDate: string;
  closeDate: string;
  evaluationDeadline?: string;
  resultsPublishDate?: string;
  status: InstitutionalCallRecord['status'];
  visibilityScope?: InstitutionalCallRecord['visibilityScope'];
  locations?: TargetLocationEntry[];
  allowedAccountCategories?: AccountCategory[];
  responsibleBody?: string;
  ctaLabel?: string;
  requiresForm?: boolean;
  formFields?: DynamicFormField[];
  formSections?: DynamicFormSection[];
  evaluationCriteria?: CallEvaluationCriterion[];
  permissions?: CallPermissionsConfig;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const callId = input.callId || generateSafeId('call');
  const path = `calls/${callId}`;
  try {
    const ref = doc(db, 'calls', callId);
    const snap = await getDoc(ref);
    const baseFields = {
      ...(input.code !== undefined ? { code: sanitizeText(input.code, 48).toUpperCase() } : {}),
      title: sanitizeText(input.title, 200),
      category: input.category,
      description: sanitizeText(input.description, 4000),
      requirements: sanitizeText(input.requirements, 3000),
      openDate: sanitizeText(input.openDate, 40),
      closeDate: sanitizeText(input.closeDate, 40),
      ...(input.evaluationDeadline !== undefined
        ? { evaluationDeadline: sanitizeText(input.evaluationDeadline, 40) }
        : {}),
      ...(input.resultsPublishDate !== undefined
        ? { resultsPublishDate: sanitizeText(input.resultsPublishDate, 40) }
        : {}),
      status: input.status,
      ...(input.visibilityScope !== undefined
        ? { visibilityScope: input.visibilityScope }
        : {}),
      ...(input.locations !== undefined ? { locations: input.locations } : {}),
      ...(input.allowedAccountCategories !== undefined
        ? { allowedAccountCategories: input.allowedAccountCategories }
        : {}),
      ...(input.responsibleBody !== undefined
        ? { responsibleBody: sanitizeText(input.responsibleBody, 160) }
        : {}),
      ...(input.ctaLabel !== undefined
        ? { ctaLabel: sanitizeText(input.ctaLabel, 100) }
        : {}),
      ...(input.requiresForm !== undefined ? { requiresForm: input.requiresForm } : {}),
      ...(input.formFields !== undefined ? { formFields: input.formFields } : {}),
      ...(input.formSections !== undefined ? { formSections: input.formSections } : {}),
      ...(input.evaluationCriteria !== undefined
        ? { evaluationCriteria: input.evaluationCriteria }
        : {}),
      ...(input.permissions !== undefined ? { permissions: input.permissions } : {}),
      updatedAt: serverTimestamp(),
    };

    const sanitizedBase = stripUndefinedDeep(baseFields);
    if (snap.exists()) {
      await updateDoc(ref, sanitizedBase);
    } else {
      await setDoc(ref, {
        callId,
        ...sanitizedBase,
        resultsPublished: false,
        resultsSummary: '',
        createdByUid: input.actorUid,
        createdAt: serverTimestamp(),
      });
    }
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `call_${input.status}`,
      module: 'calls',
      targetCollection: 'calls',
      targetId: callId,
      summary: `Convocatoria "${input.title}" guardada (${input.status}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function evaluateCallApplication(input: {
  application: ApplicationRecord;
  scores: CallEvaluationCriterionScore[];
  notes: string;
  decision: CallEvaluationDecision;
  nextApplicationStatus?: ApplicationStatus;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
}): Promise<void> {
  const cleanNotes = sanitizeText(input.notes, 2000);
  const total = input.scores.reduce(
    (sum, s) => sum + (Number.isFinite(s.score) ? Math.max(0, Math.min(s.maxScore, s.score)) : 0),
    0,
  );
  const evaluatedAtISO = new Date().toISOString();
  const nextStatus: ApplicationStatus =
    input.nextApplicationStatus ||
    (input.decision === 'selected'
      ? 'approved'
      : input.decision === 'not_selected'
        ? 'rejected'
        : 'under_review');

  const nextHistory: ApplicationHistoryEntry[] = [
    ...(input.application.statusHistory || []).slice(-23),
    {
      status: nextStatus,
      changedByUid: input.actorUid,
      note: `Evaluación de convocatoria (${input.decision}, puntaje ${total}): ${cleanNotes || 'Evaluación registrada.'}`,
      changedAtISO: evaluatedAtISO,
    },
  ];

  const batch = writeBatch(db);
  batch.update(doc(db, 'applications', input.application.applicationId), {
    evaluationScores: input.scores,
    evaluationTotal: total,
    evaluationNotes: cleanNotes,
    evaluationDecision: input.decision,
    evaluatedByUid: input.actorUid,
    evaluatedByName: sanitizeText(input.operatorName || input.actorEmail, 120),
    evaluatedAtISO,
    status: nextStatus,
    adminObservations: cleanNotes || input.application.adminObservations,
    reviewerUid: input.actorUid,
    statusHistory: nextHistory,
    updatedAt: serverTimestamp(),
  });

  const logId = generateSafeId('log');
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'evaluate_call_application',
      module: 'calls',
      targetCollection: 'applications',
      targetId: input.application.applicationId,
      summary: `Postulación ${input.application.applicationId} evaluada (${input.decision}, total ${total}).`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `applications/${input.application.applicationId}`,
    );
  }
}

export async function publishCallResults(input: {
  call: InstitutionalCallRecord;
  resultsPublished: boolean;
  resultsSummary: string;
  visibleApplicationIds: string[];
  allCallApplicationIds: string[];
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const nowISO = new Date().toISOString();
  const visibleSet = new Set(input.visibleApplicationIds);
  const batch = writeBatch(db);

  batch.update(doc(db, 'calls', input.call.callId), {
    resultsPublished: input.resultsPublished,
    resultsSummary: sanitizeText(input.resultsSummary, 4000),
    resultsPublishedAtISO: input.resultsPublished ? nowISO : '',
    resultsPublishedByUid: input.resultsPublished ? input.actorUid : '',
    updatedAt: serverTimestamp(),
  });

  for (const appId of input.allCallApplicationIds) {
    batch.update(doc(db, 'applications', appId), {
      publishedResultVisible: input.resultsPublished && visibleSet.has(appId),
      updatedAt: serverTimestamp(),
    });
  }

  const logId = generateSafeId('log');
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: input.resultsPublished ? 'publish_call_results' : 'unpublish_call_results',
      module: 'calls',
      targetCollection: 'calls',
      targetId: input.call.callId,
      summary: `${input.resultsPublished ? 'Publicación' : 'Ocultamiento'} controlado de resultados en convocatoria "${input.call.title}" (${visibleSet.size} expedientes visibles).`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `calls/${input.call.callId}`);
  }
}

export async function fetchAllNews(): Promise<NewsArticleRecord[]> {
  const path = 'newsArticles';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as NewsArticleRecord)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveNewsArticle(input: {
  articleId?: string;
  headline: string;
  subtitle: string;
  category: string;
  content: string;
  mainImageUrl: string;
  videoUrl: string;
  externalUrl: string;
  pdfUrl: string;
  authorOrDepartment: string;
  status: NewsArticleRecord['status'];
  publishedAt: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  for (const url of [
    input.mainImageUrl,
    input.videoUrl,
    input.externalUrl,
    input.pdfUrl,
  ]) {
    if (!isSafeHttpUrl(url)) {
      throw new Error(
        'Los enlaces de imagen, video, URL externa o PDF deben usar HTTP/HTTPS.',
      );
    }
  }

  const articleId = input.articleId || generateSafeId('news');
  const path = `newsArticles/${articleId}`;
  try {
    const ref = doc(db, 'newsArticles', articleId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        headline: sanitizeText(input.headline, 220),
        subtitle: sanitizeText(input.subtitle, 320),
        category: sanitizeText(input.category, 80),
        content: sanitizeText(input.content, FIELD_LIMITS.articleContentMax),
        mainImageUrl: input.mainImageUrl.trim(),
        videoUrl: input.videoUrl.trim(),
        externalUrl: input.externalUrl.trim(),
        pdfUrl: input.pdfUrl.trim(),
        authorOrDepartment: sanitizeText(input.authorOrDepartment, 160),
        status: input.status,
        publishedAt: sanitizeText(input.publishedAt, 40),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        articleId,
        headline: sanitizeText(input.headline, 220),
        subtitle: sanitizeText(input.subtitle, 320),
        category: sanitizeText(input.category, 80),
        content: sanitizeText(input.content, FIELD_LIMITS.articleContentMax),
        mainImageUrl: input.mainImageUrl.trim(),
        videoUrl: input.videoUrl.trim(),
        externalUrl: input.externalUrl.trim(),
        pdfUrl: input.pdfUrl.trim(),
        authorOrDepartment: sanitizeText(input.authorOrDepartment, 160),
        status: input.status,
        publishedAt: sanitizeText(input.publishedAt, 40),
        createdByUid: input.actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `news_${input.status}`,
      module: 'newspaper',
      targetCollection: 'newsArticles',
      targetId: articleId,
      summary: `Artículo "${input.headline}" guardado en estado ${input.status}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteNewsArticle(
  articleId: string,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const path = `newsArticles/${articleId}`;
  try {
    await deleteDoc(doc(db, 'newsArticles', articleId));
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'news_delete',
      module: 'newspaper',
      targetCollection: 'newsArticles',
      targetId: articleId,
      summary: `Artículo ${articleId} eliminado del periódico.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAllCommunications(): Promise<OfficialCommunicationRecord[]> {
  const path = 'communications';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as OfficialCommunicationRecord)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCommunication(input: {
  commId?: string;
  referenceCode: string;
  title: string;
  body: string;
  issuingAuthority: string;
  audience: OfficialCommunicationRecord['audience'];
  status: OfficialCommunicationRecord['status'];
  publishedAt: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const commId = input.commId || generateSafeId('comm');
  const path = `communications/${commId}`;
  try {
    const ref = doc(db, 'communications', commId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        referenceCode: sanitizeText(input.referenceCode, 64),
        title: sanitizeText(input.title, 220),
        body: sanitizeText(input.body, 10000),
        issuingAuthority: sanitizeText(input.issuingAuthority, 160),
        audience: input.audience,
        status: input.status,
        publishedAt: sanitizeText(input.publishedAt, 40),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        commId,
        referenceCode: sanitizeText(input.referenceCode, 64),
        title: sanitizeText(input.title, 220),
        body: sanitizeText(input.body, 10000),
        issuingAuthority: sanitizeText(input.issuingAuthority, 160),
        audience: input.audience,
        status: input.status,
        publishedAt: sanitizeText(input.publishedAt, 40),
        createdByUid: input.actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `communication_${input.status}`,
      module: 'communications',
      targetCollection: 'communications',
      targetId: commId,
      summary: `Comunicado ${input.referenceCode}: "${input.title}" (${input.status}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllLaws(): Promise<LawOrDecreeRecord[]> {
  const path = 'lawsAndDecrees';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as LawOrDecreeRecord)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveLawOrDecree(input: {
  actId?: string;
  actType: LawOrDecreeRecord['actType'];
  documentNumber: string;
  title: string;
  summary: string;
  issuingAuthority: string;
  powerOrBody: string;
  publicationDate: string;
  pdfUrl: string;
  storagePath: string;
  status: LawOrDecreeRecord['status'];
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  if (!isSafeHttpUrl(input.pdfUrl)) {
    throw new Error('La URL del PDF oficial debe ser HTTP o HTTPS.');
  }
  const actId = input.actId || generateSafeId('law');
  const path = `lawsAndDecrees/${actId}`;
  try {
    const ref = doc(db, 'lawsAndDecrees', actId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        actType: input.actType,
        documentNumber: sanitizeText(input.documentNumber, 80),
        title: sanitizeText(input.title, 240),
        summary: sanitizeText(input.summary, 2500),
        issuingAuthority: sanitizeText(input.issuingAuthority, 160),
        powerOrBody: sanitizeText(input.powerOrBody, 120),
        publicationDate: sanitizeText(input.publicationDate, 40),
        pdfUrl: input.pdfUrl.trim(),
        storagePath: sanitizeText(input.storagePath, 512),
        status: input.status,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        actId,
        actType: input.actType,
        documentNumber: sanitizeText(input.documentNumber, 80),
        title: sanitizeText(input.title, 240),
        summary: sanitizeText(input.summary, 2500),
        issuingAuthority: sanitizeText(input.issuingAuthority, 160),
        powerOrBody: sanitizeText(input.powerOrBody, 120),
        publicationDate: sanitizeText(input.publicationDate, 40),
        pdfUrl: input.pdfUrl.trim(),
        storagePath: sanitizeText(input.storagePath, 512),
        status: input.status,
        createdByUid: input.actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `law_${input.status}`,
      module: 'laws',
      targetCollection: 'lawsAndDecrees',
      targetId: actId,
      summary: `Norma ${input.documentNumber}: ${input.title} (${input.status}).`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllAuthorities(): Promise<AuthorityRecord[]> {
  const path = 'authorities';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as AuthorityRecord)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAuthority(input: {
  authorityId?: string;
  name: string;
  bodyType: AuthorityBodyType;
  holderUid: string;
  holderDisplayName: string;
  description: string;
  isActive: boolean;
  isPublic: boolean;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const authorityId = input.authorityId || generateSafeId('auth');
  const path = `authorities/${authorityId}`;
  try {
    await setDoc(doc(db, 'authorities', authorityId), {
      authorityId,
      name: sanitizeText(input.name, 160),
      bodyType: input.bodyType,
      isAdministrativeDepartment: false,
      holderUid: sanitizeText(input.holderUid, 128),
      holderDisplayName: sanitizeText(input.holderDisplayName, 140),
      description: sanitizeText(input.description, 2000),
      isActive: input.isActive,
      isPublic: input.isPublic,
      updatedByUid: input.actorUid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'save_authority',
      module: 'authorities',
      targetCollection: 'authorities',
      targetId: authorityId,
      summary: `Autoridad institucional "${input.name}" actualizada.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllDirectoryEntries(): Promise<PublicDirectoryEntry[]> {
  const path = 'publicDirectory';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as PublicDirectoryEntry)
      .sort((a, b) => a.orderIndex - b.orderIndex);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveDirectoryEntry(input: {
  entryId?: string;
  section: DirectorySection;
  structureGroup: string;
  titleOrPosition: string;
  holderName: string;
  categoryOrRank: string;
  orderIndex: number;
  notes: string;
  isAuthorizedPublic: boolean;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const entryId = input.entryId || generateSafeId('dir');
  const path = `publicDirectory/${entryId}`;
  try {
    await setDoc(doc(db, 'publicDirectory', entryId), {
      entryId,
      section: input.section,
      structureGroup: sanitizeText(input.structureGroup, 64),
      titleOrPosition: sanitizeText(input.titleOrPosition, 160),
      holderName: sanitizeText(input.holderName, 140),
      categoryOrRank: sanitizeText(input.categoryOrRank, 120),
      orderIndex: Number.isFinite(input.orderIndex) ? input.orderIndex : 0,
      notes: sanitizeText(input.notes, 1500),
      isAuthorizedPublic: input.isAuthorizedPublic,
      updatedByUid: input.actorUid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'save_public_directory',
      module: 'authorities',
      targetCollection: 'publicDirectory',
      targetId: entryId,
      summary: `Registro de directorio (${input.section}): ${input.titleOrPosition}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteDirectoryEntry(
  entryId: string,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  const path = `publicDirectory/${entryId}`;
  try {
    await deleteDoc(doc(db, 'publicDirectory', entryId));
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'delete_public_directory',
      module: 'authorities',
      targetCollection: 'publicDirectory',
      targetId: entryId,
      summary: `Registro de directorio ${entryId} eliminado.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchAllCitizens(): Promise<CitizenRecord[]> {
  const path = 'citizens';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as CitizenRecord)
      .sort((a, b) => toMillis(b.approvedAt) - toMillis(a.approvedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllUsers(): Promise<UserAccountRecord[]> {
  const path = 'users';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as UserAccountRecord)
      .sort((a, b) => toMillis(b.createdAt) - toMillis(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function updateCitizenRegistryRecord(input: {
  citizen: CitizenRecord;
  verifiedFullName: string;
  affiliationCategory: AffiliationCategory;
  titlesOrRanks: string[];
  isPubliclyListed: boolean;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const batch = writeBatch(db);
  const logId = generateSafeId('log');
  const cleanName = sanitizeText(input.verifiedFullName, 120);

  batch.update(doc(db, 'citizens', input.citizen.citizenId), {
    verifiedFullName: cleanName,
    affiliationCategory: input.affiliationCategory,
    titlesOrRanks: input.titlesOrRanks.slice(0, 10),
    isPubliclyListed: input.isPubliclyListed,
    updatedAt: serverTimestamp(),
  });

  const userRef = doc(db, 'users', input.citizen.uid);
  const userSnap = await getDoc(userRef).catch(() => null);
  if (userSnap && userSnap.exists()) {
    batch.update(userRef, {
      displayName: cleanName,
      legalNameVerified: true,
      updatedAt: serverTimestamp(),
    });
  }

  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'update_citizen_registry',
      module: 'registry',
      targetCollection: 'citizens',
      targetId: input.citizen.citizenId,
      summary: `Actualización registral del ciudadano ${input.citizen.registryNumber}.`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `citizens/${input.citizen.citizenId}`,
    );
  }
}

export async function fetchAllInstitutionalStatuses(): Promise<
  InstitutionalStatusRecord[]
> {
  const path = 'institutionalStatuses';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as InstitutionalStatusRecord)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveInstitutionalStatus(input: {
  statusId?: string;
  code: string;
  name: string;
  category: InstitutionalStatusRecord['category'];
  grantsMemberDocTiers: MemberDocTier[];
  grantsInstitutionalSections?: InstitutionalMemberSectionKey[];
  description: string;
  isActive: boolean;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const statusId = input.statusId || generateSafeId('st');
  const path = `institutionalStatuses/${statusId}`;
  const cleanSections = Array.isArray(input.grantsInstitutionalSections)
    ? input.grantsInstitutionalSections.slice(0, 6)
    : [];
  const syncedTiers = Array.from(
    new Set<MemberDocTier>([
      ...input.grantsMemberDocTiers,
      ...cleanSections,
    ]),
  ).slice(0, 8);
  try {
    await setDoc(doc(db, 'institutionalStatuses', statusId), {
      statusId,
      code: sanitizeText(input.code, 40),
      name: sanitizeText(input.name, 120),
      category: input.category,
      grantsMemberDocTiers: syncedTiers,
      grantsInstitutionalSections: cleanSections,
      description: sanitizeText(input.description, 800),
      isActive: input.isActive,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'save_institutional_status',
      module: 'statuses',
      targetCollection: 'institutionalStatuses',
      targetId: statusId,
      summary: `Estado institucional "${input.name}" (${input.code}) guardado.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function assignUserInstitutionalStatus(input: {
  targetUser: UserAccountRecord;
  accountCategory: UserAccountRecord['accountCategory'];
  institutionalStatusId: string;
  institutionalStatusIds?: string[];
  institutionalStatusLabel: string;
  allowedDocTiers: MemberDocTier[];
  isCitizen: boolean;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const path = `users/${input.targetUser.uid}`;
  const cleanStatusIds = Array.from(
    new Set(
      [
        ...(Array.isArray(input.institutionalStatusIds) ? input.institutionalStatusIds : []),
        input.institutionalStatusId,
      ]
        .map((id) => sanitizeText(id, 128))
        .filter(Boolean),
    ),
  ).slice(0, 15);
  const primaryStatusId = sanitizeText(
    input.institutionalStatusId || cleanStatusIds[0] || '',
    128,
  );
  try {
    await updateDoc(doc(db, 'users', input.targetUser.uid), {
      accountCategory: input.accountCategory,
      institutionalStatusId: primaryStatusId,
      institutionalStatusIds: cleanStatusIds,
      institutionalStatusLabel: sanitizeText(input.institutionalStatusLabel, 120),
      allowedDocTiers: input.allowedDocTiers.slice(0, 8),
      isCitizen: input.isCitizen,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'assign_user_status',
      module: 'statuses',
      targetCollection: 'users',
      targetId: input.targetUser.uid,
      summary: `Estatus actualizado para ${input.targetUser.username}: ${
        input.institutionalStatusLabel || input.accountCategory
      }.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchAllAdmins(): Promise<AdminRegistryRecord[]> {
  const path = 'admins';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs.map((d) => d.data() as AdminRegistryRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveAdminRecord(input: {
  uid: string;
  email: string;
  displayName?: string;
  adminCategory: AdminCategory;
  operatorName: string;
  operatorEmail: string;
  operatorRoleNote?: string;
  isActive: boolean;
  modules: Record<AdminModuleKey, boolean>;
  granularPermissions?: Partial<Record<AdminGranularPermissionKey, boolean>>;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const targetUid = input.uid.trim();
  const path = `admins/${targetUid}`;
  const institutionalDisplayName = sanitizeText(
    input.displayName?.trim() || 'Administración',
    120,
  );
  const sanitizedModules: Record<AdminModuleKey, boolean> =
    input.adminCategory === 'master_admin'
      ? createFullModuleMap(true)
      : {
          ...input.modules,
          authorities: false,
          settings: false,
        };

  const sanitizedGranular: AdminGranularPermissions =
    input.adminCategory === 'master_admin'
      ? createFullGranularPermissions(true)
      : {
          manageIssuersAndSeals: Boolean(input.granularPermissions?.manageIssuersAndSeals ?? sanitizedModules.documentary_office),
          createIssuingActors: Boolean(input.granularPermissions?.createIssuingActors ?? sanitizedModules.documentary_office),
          editIssuingActors: Boolean(input.granularPermissions?.editIssuingActors ?? sanitizedModules.documentary_office),
          registerGraphicSignatures: Boolean(input.granularPermissions?.registerGraphicSignatures ?? sanitizedModules.documentary_office),
          editGraphicSignatures: Boolean(input.granularPermissions?.editGraphicSignatures ?? sanitizedModules.documentary_office),
          registerInstitutionalSeals: Boolean(input.granularPermissions?.registerInstitutionalSeals ?? sanitizedModules.documentary_office),
          editInstitutionalSeals: Boolean(input.granularPermissions?.editInstitutionalSeals ?? sanitizedModules.documentary_office),
          suspendReactivateIssuingResources: Boolean(input.granularPermissions?.suspendReactivateIssuingResources ?? sanitizedModules.documentary_office),
          deleteIssuingResources: Boolean(input.granularPermissions?.deleteIssuingResources ?? false),
          viewIssuingHistory: Boolean(input.granularPermissions?.viewIssuingHistory ?? sanitizedModules.documentary_office),
          manageDocumentServices: Boolean(input.granularPermissions?.manageDocumentServices ?? sanitizedModules.documents),
          issueManualDocuments: Boolean(input.granularPermissions?.issueManualDocuments ?? sanitizedModules.documents),
          approveDocuments: Boolean(input.granularPermissions?.approveDocuments ?? sanitizedModules.documents),
          annulDocuments: Boolean(input.granularPermissions?.annulDocuments ?? sanitizedModules.documents),
          reissueDocuments: Boolean(input.granularPermissions?.reissueDocuments ?? sanitizedModules.documents),
          manageCalls: Boolean(input.granularPermissions?.manageCalls ?? sanitizedModules.calls),
          evaluateCalls: Boolean(input.granularPermissions?.evaluateCalls ?? sanitizedModules.calls),
          publishCallResults: Boolean(input.granularPermissions?.publishCallResults ?? sanitizedModules.calls),
          editNewspaperArticles: Boolean(input.granularPermissions?.editNewspaperArticles ?? sanitizedModules.newspaper),
          reviewApproveNewspaper: Boolean(input.granularPermissions?.reviewApproveNewspaper ?? sanitizedModules.newspaper),
          publishScheduleNewspaper: Boolean(input.granularPermissions?.publishScheduleNewspaper ?? sanitizedModules.newspaper),
          manageNewspaperCatalog: Boolean(input.granularPermissions?.manageNewspaperCatalog ?? sanitizedModules.newspaper),
          manageNewspaperFrontpage: Boolean(input.granularPermissions?.manageNewspaperFrontpage ?? sanitizedModules.newspaper),
          editCommunications: Boolean(input.granularPermissions?.editCommunications ?? sanitizedModules.communications),
          reviewApproveCommunications: Boolean(input.granularPermissions?.reviewApproveCommunications ?? sanitizedModules.communications),
          publishScheduleCommunications: Boolean(input.granularPermissions?.publishScheduleCommunications ?? sanitizedModules.communications),
          manageCommunicationAudiences: Boolean(input.granularPermissions?.manageCommunicationAudiences ?? sanitizedModules.communications),
          manageCommunicationCatalog: Boolean(input.granularPermissions?.manageCommunicationCatalog ?? sanitizedModules.communications),
        };

  try {
    const ref = doc(db, 'admins', targetUid);
    const snap = await getDoc(ref);
    const sharedFields = {
      email: sanitizeText(input.email.toLowerCase(), 254),
      displayName: institutionalDisplayName,
      accountType: 'administrative_institutional' as const,
      adminCategory: input.adminCategory,
      roleLevel: input.adminCategory,
      operatorName: sanitizeText(input.operatorName, 120),
      operatorEmail: sanitizeText(input.operatorEmail.toLowerCase(), 254),
      operatorRoleNote: sanitizeText(input.operatorRoleNote || '', 200),
      isActive: input.isActive,
      modules: sanitizedModules,
      granularPermissions: sanitizedGranular,
      grantedByUid: input.actorUid,
      updatedAt: serverTimestamp(),
    };

    if (snap.exists()) {
      await updateDoc(ref, sharedFields);
    } else {
      await setDoc(ref, {
        uid: targetUid,
        ...sharedFields,
        grantedAt: serverTimestamp(),
      });
    }

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'save_admin_permissions',
      module: 'settings',
      targetCollection: 'admins',
      targetId: targetUid,
      summary: `Cuenta administrativa "${institutionalDisplayName}" (${ADMIN_CATEGORY_LABELS[input.adminCategory]}) asignada a operador ${input.operatorName} (${input.email}). Estado: ${input.isActive ? 'activo' : 'suspendido'}.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function savePublicPortalConfig(input: {
  institutionalSummary: string;
  constitutionUrl: string;
  constitutionTitle: string;
  constitutionStatusNote: string;
  fourPowers: FourPowerSlot[];
  anpesjSummary: string;
  votingInfo: string;
  coatOfArmsUrl: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  if (!isSafeHttpUrl(input.constitutionUrl) || !isSafeHttpUrl(input.coatOfArmsUrl)) {
    throw new Error('Las URLs institucionales deben ser enlaces HTTP/HTTPS válidos.');
  }

  const path = 'portalConfig/public';
  try {
    await setDoc(doc(db, 'portalConfig', 'public'), {
      configId: 'public',
      institutionalSummary: sanitizeText(input.institutionalSummary, 3000),
      constitutionUrl: input.constitutionUrl.trim(),
      constitutionTitle: sanitizeText(input.constitutionTitle, 200),
      constitutionStatusNote: sanitizeText(input.constitutionStatusNote, 500),
      fourPowers: input.fourPowers.slice(0, 4),
      anpesjSummary: sanitizeText(input.anpesjSummary, 2000),
      votingInfo: sanitizeText(input.votingInfo, 2000),
      coatOfArmsUrl: input.coatOfArmsUrl.trim(),
      updatedByUid: input.actorUid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'update_portal_config',
      module: 'settings',
      targetCollection: 'portalConfig',
      targetId: 'public',
      summary: 'Configuración institucional pública actualizada.',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchAllInstitutionalServices(): Promise<
  InstitutionalServiceRecord[]
> {
  const path = 'institutionalServices';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as InstitutionalServiceRecord)
      .filter((svc) => !isVerificationServiceRecord(svc))
      .sort((a, b) => a.orderIndex - b.orderIndex);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
