import type {
  AccountCategory,
  AdminCategory,
  CitizenRecord,
  DocumentServiceInstitutionalEffects,
  DocumentServiceRecord,
  InstitutionalMemberSectionKey,
  InstitutionalStatusAccessConditions,
  InstitutionalStatusAssignmentMode,
  InstitutionalStatusAutoEventType,
  InstitutionalStatusAutoReversalRule,
  InstitutionalStatusRecord,
  MemberDocTier,
  StatusAssignmentLifecycle,
  StatusAssignmentRecord,
  UserAccountRecord,
} from '../types/portal';

export const STATUS_CATEGORY_LABELS: Record<
  InstitutionalStatusRecord['category'],
  string
> = {
  citizenship: 'Ciudadanía',
  nobility: 'Nobleza',
  clergy: 'Clero y Religión',
  military: 'Fuerzas Ducanes / Militar',
  government: 'Gobierno y Política',
  sanction: 'Sanción / Restricción',
};

export const STATUS_ASSIGNMENT_MODE_LABELS: Record<
  InstitutionalStatusAssignmentMode,
  string
> = {
  manual: 'Manual',
  automatic: 'Automática',
  both: 'Manual y automática',
};

export const STATUS_LIFECYCLE_LABELS: Record<StatusAssignmentLifecycle, string> = {
  active: 'Vigente',
  suspended: 'Suspendido',
  expired: 'Vencido',
  revoked: 'Retirado',
};

export const STATUS_AUTO_EVENT_LABELS: Record<
  InstitutionalStatusAutoEventType,
  string
> = {
  document_issued: 'Emisión concluida de documento oficial',
  application_approved: 'Aprobación de solicitud / trámite',
  citizenship_approved: 'Aprobación oficial de ciudadanía',
};

export const STATUS_REVERSAL_RULE_LABELS: Record<
  InstitutionalStatusAutoReversalRule,
  string
> = {
  keep_history_and_revoke: 'Retirar condición automáticamente conservando historial',
  flag_review: 'Marcar para revisión administrativa sin retirar acceso de inmediato',
  keep_active: 'Conservar vigencia de la condición aunque se anule el evento origen',
};

export const ACCOUNT_CATEGORY_LABELS_ES: Record<AccountCategory, string> = {
  registered_user: 'Usuario registrado (sin ciudadanía)',
  citizenship_applicant: 'Solicitante de ciudadanía',
  approved_citizen: 'Ciudadano aprobado',
  institutional_member: 'Miembro institucional acreditado',
  restricted: 'Restringido',
  suspended: 'Suspendido',
};

export function normalizeStatusCode(raw: string): string {
  return (raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '_')
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 40);
}

export function isValidStatusCode(code: string): boolean {
  return /^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(code);
}

export function resolveAssignmentEffectiveLifecycle(
  assignment: Pick<StatusAssignmentRecord, 'status' | 'validUntilISO'>,
  todayISO: string = new Date().toISOString().slice(0, 10),
): StatusAssignmentLifecycle {
  if (
    assignment.status === 'active' &&
    assignment.validUntilISO &&
    assignment.validUntilISO.trim().length >= 10 &&
    todayISO > assignment.validUntilISO.trim().slice(0, 10)
  ) {
    return 'expired';
  }
  return assignment.status;
}

export function computeValidUntilISO(
  validFromISO: string,
  validityMode?: 'indefinite' | 'fixed_term',
  defaultValidityDays?: number,
): string {
  if (validityMode !== 'fixed_term' || !defaultValidityDays || defaultValidityDays <= 0) {
    return '';
  }
  const base = new Date(`${validFromISO.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) {
    return '';
  }
  base.setUTCDate(base.getUTCDate() + Math.min(36500, Math.floor(defaultValidityDays)));
  return base.toISOString().slice(0, 10);
}

export function getDefaultAccessConditions(): InstitutionalStatusAccessConditions {
  return {
    requireVerifiedAccount: true,
    requireApprovedCitizenship: false,
    allowedAccountCategories: [],
    requiredExistingStatusIds: [],
    notes: '',
  };
}

export function evaluateStatusAccessConditions(
  status: Pick<InstitutionalStatusRecord, 'accessConditions' | 'name'>,
  account: Pick<UserAccountRecord, 'accountCategory' | 'isCitizen'>,
  activeStatusIdsForUser: string[],
): { eligible: boolean; reasons: string[] } {
  const cond = status.accessConditions;
  if (!cond) {
    return { eligible: true, reasons: [] };
  }

  const reasons: string[] = [];

  if (cond.requireApprovedCitizenship && !account.isCitizen) {
    reasons.push('La cuenta debe contar con ciudadanía aprobada.');
  }

  if (
    Array.isArray(cond.allowedAccountCategories) &&
    cond.allowedAccountCategories.length > 0 &&
    !cond.allowedAccountCategories.includes(account.accountCategory)
  ) {
    const allowedLabels = cond.allowedAccountCategories
      .map((c) => ACCOUNT_CATEGORY_LABELS_ES[c] || c)
      .join(', ');
    reasons.push(`Requiere una cuenta en categoría: ${allowedLabels}.`);
  }

  if (
    Array.isArray(cond.requiredExistingStatusIds) &&
    cond.requiredExistingStatusIds.length > 0
  ) {
    const missing = cond.requiredExistingStatusIds.filter(
      (reqId) => !activeStatusIdsForUser.includes(reqId),
    );
    if (missing.length > 0) {
      reasons.push(
        `Faltan condiciones institucionales previas vigentes (${missing.length}).`,
      );
    }
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}

export function matchesAutomaticStatusRule(
  status: InstitutionalStatusRecord,
  event: {
    eventType: InstitutionalStatusAutoEventType;
    serviceId?: string;
    applicationType?: string;
  },
): boolean {
  if (!status.isActive) return false;
  const mode = status.assignmentMode || 'manual';
  if (mode !== 'automatic' && mode !== 'both') return false;
  const rule = status.automaticRule;
  if (!rule || !rule.enabled) return false;
  if (rule.eventType !== event.eventType) return false;

  if (event.eventType === 'document_issued') {
    if (!rule.serviceId) return false;
    return rule.serviceId === (event.serviceId || '');
  }

  if (event.eventType === 'application_approved') {
    if (rule.applicationType && rule.applicationType !== (event.applicationType || '')) {
      return false;
    }
    if (rule.serviceId && rule.serviceId !== (event.serviceId || '')) {
      return false;
    }
    return true;
  }

  if (event.eventType === 'citizenship_approved') {
    return true;
  }

  return false;
}

const VALID_ADMIN_CATEGORIES_FOR_EFFECTS: ReadonlySet<AdminCategory> = new Set([
  'master_admin',
  'technical_admin',
  'governmental_admin',
  'honorific_admin',
]);

export function createDefaultServiceInstitutionalEffects(): DocumentServiceInstitutionalEffects {
  return {
    mode: 'none',
    grantStatusIds: [],
    triggerEvent: 'document_issued',
    requiresPriorApproval: false,
    reversalPolicy: 'status_default',
    allowOnReissue: true,
    allowedGrantApproverCategories: [],
    allowedGrantApproverAdminUids: [],
    notes: '',
  };
}

export function normalizeServiceInstitutionalEffects(
  raw?: Partial<DocumentServiceInstitutionalEffects> | null,
): DocumentServiceInstitutionalEffects {
  const defaults = createDefaultServiceInstitutionalEffects();
  if (!raw || typeof raw !== 'object') {
    return defaults;
  }

  const mode = raw.mode === 'grant_statuses' ? 'grant_statuses' : 'none';
  const grantStatusIds = Array.isArray(raw.grantStatusIds)
    ? Array.from(
        new Set(
          raw.grantStatusIds
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => x.trim()),
        ),
      ).slice(0, 10)
    : [];
  const triggerEvent =
    raw.triggerEvent === 'application_approved' || raw.triggerEvent === 'either'
      ? raw.triggerEvent
      : 'document_issued';
  const reversalPolicy =
    raw.reversalPolicy === 'keep_history_and_revoke' ||
    raw.reversalPolicy === 'flag_review' ||
    raw.reversalPolicy === 'keep_active'
      ? raw.reversalPolicy
      : 'status_default';
  const allowedGrantApproverCategories = Array.isArray(
    raw.allowedGrantApproverCategories,
  )
    ? Array.from(
        new Set(
          raw.allowedGrantApproverCategories.filter(
            (c): c is AdminCategory =>
              typeof c === 'string' &&
              VALID_ADMIN_CATEGORIES_FOR_EFFECTS.has(c as AdminCategory),
          ),
        ),
      ).slice(0, 5)
    : [];
  const allowedGrantApproverAdminUids = Array.isArray(raw.allowedGrantApproverAdminUids)
    ? Array.from(
        new Set(
          raw.allowedGrantApproverAdminUids
            .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
            .map((x) => x.trim()),
        ),
      ).slice(0, 30)
    : [];

  return {
    mode: grantStatusIds.length === 0 ? 'none' : mode,
    grantStatusIds: mode === 'none' ? [] : grantStatusIds,
    triggerEvent,
    requiresPriorApproval: Boolean(raw.requiresPriorApproval),
    reversalPolicy,
    allowOnReissue: raw.allowOnReissue !== false,
    allowedGrantApproverCategories,
    allowedGrantApproverAdminUids,
    notes: typeof raw.notes === 'string' ? raw.notes.trim().slice(0, 500) : '',
  };
}

export function serviceEffectMatchesTriggerEvent(
  service: Pick<DocumentServiceRecord, 'institutionalEffects'> | null | undefined,
  eventType: InstitutionalStatusAutoEventType,
): string[] {
  const cfg = service?.institutionalEffects;
  if (!cfg || cfg.mode !== 'grant_statuses') return [];
  if (!Array.isArray(cfg.grantStatusIds) || cfg.grantStatusIds.length === 0) return [];
  if (eventType === 'citizenship_approved') return [];
  if (cfg.triggerEvent === 'either') {
    return eventType === 'document_issued' || eventType === 'application_approved'
      ? cfg.grantStatusIds
      : [];
  }
  return cfg.triggerEvent === eventType ? cfg.grantStatusIds : [];
}

export function resolveEffectiveReversalPolicy(
  serviceEffects?: Pick<DocumentServiceInstitutionalEffects, 'reversalPolicy'> | null,
  statusDef?: Pick<InstitutionalStatusRecord, 'automaticRule'> | null,
): InstitutionalStatusAutoReversalRule {
  if (
    serviceEffects?.reversalPolicy &&
    serviceEffects.reversalPolicy !== 'status_default'
  ) {
    return serviceEffects.reversalPolicy;
  }
  return statusDef?.automaticRule?.onEventReversed || 'keep_history_and_revoke';
}

export interface DerivedUserStatusSnapshot {
  expiredAssignmentIds: string[];
  activeStatusIds: string[];
  activeLabels: string[];
  institutionalStatusId: string;
  institutionalStatusIds: string[];
  institutionalStatusLabel: string;
  allowedDocTiers: MemberDocTier[];
}

export function computeUserDerivedStatusSnapshot(
  targetUser: Pick<UserAccountRecord, 'isCitizen'>,
  allStatuses: InstitutionalStatusRecord[],
  assignmentsForUser: StatusAssignmentRecord[],
  todayISO: string = new Date().toISOString().slice(0, 10),
): DerivedUserStatusSnapshot {
  const statusMap = new Map(allStatuses.map((s) => [s.statusId, s]));
  const expiredAssignmentIds: string[] = [];
  const activeAssignments: StatusAssignmentRecord[] = [];

  for (const asg of assignmentsForUser) {
    const effective = resolveAssignmentEffectiveLifecycle(asg, todayISO);
    if (asg.status === 'active' && effective === 'expired') {
      expiredAssignmentIds.push(asg.assignmentId);
      continue;
    }
    const stDef = statusMap.get(asg.statusId);
    if (effective === 'active' && (!stDef || stDef.isActive)) {
      activeAssignments.push(asg);
    }
  }

  const activeStatusIds = Array.from(
    new Set(activeAssignments.map((a) => a.statusId)),
  ).slice(0, 15);

  const unlockedSections = new Set<InstitutionalMemberSectionKey>();
  for (const statusId of activeStatusIds) {
    const stDef = statusMap.get(statusId);
    if (stDef && stDef.isActive) {
      for (const sec of stDef.grantsInstitutionalSections || []) {
        unlockedSections.add(sec);
      }
      for (const tier of stDef.grantsMemberDocTiers || []) {
        if (tier === 'clergy') {
          unlockedSections.add('religious');
        } else if (tier !== 'citizen') {
          unlockedSections.add(tier as InstitutionalMemberSectionKey);
        }
      }
    } else {
      const fallbackAsg = activeAssignments.find((a) => a.statusId === statusId);
      for (const sec of fallbackAsg?.grantsSectionsSnapshot || []) {
        unlockedSections.add(sec);
      }
    }
  }

  const tiers = new Set<MemberDocTier>();
  if (targetUser.isCitizen === true) {
    tiers.add('citizen');
  }
  for (const sec of unlockedSections) {
    tiers.add(sec);
  }
  if (unlockedSections.has('religious')) {
    tiers.add('clergy');
  }

  const activeLabels = Array.from(
    new Set(
      activeStatusIds
        .map((id) => {
          const def = statusMap.get(id);
          if (def?.name) return def.name;
          return activeAssignments.find((a) => a.statusId === id)?.statusNameSnapshot || '';
        })
        .filter(Boolean),
    ),
  );

  const primaryStatusId = activeStatusIds[0] || '';
  const summaryLabel =
    activeLabels.length > 0
      ? activeLabels.join(' · ').slice(0, 120)
      : targetUser.isCitizen === true
        ? 'Ciudadano Aprobado'
        : 'Sin condición institucional activa';

  return {
    expiredAssignmentIds,
    activeStatusIds,
    activeLabels,
    institutionalStatusId: primaryStatusId,
    institutionalStatusIds: activeStatusIds,
    institutionalStatusLabel: summaryLabel,
    allowedDocTiers: Array.from(tiers).slice(0, 8),
  };
}

export type ConsistencyAnomalyKind =
  | 'missing_assignment_legacy_ref'
  | 'duplicate_active_assignment'
  | 'expired_marked_active'
  | 'stale_user_mirror'
  | 'stale_citizen_mirror'
  | 'citizen_tier_without_citizenship'
  | 'citizenship_record_mismatch';

export interface StatusConsistencyAnomaly {
  id: string;
  kind: ConsistencyAnomalyKind;
  uid: string;
  username: string;
  citizenId?: string;
  assignmentId?: string;
  statusId?: string;
  summary: string;
  safeAutoReconcilable: boolean;
  requiresManualReview: boolean;
}

export interface StatusConsistencyReport {
  checkedUsers: number;
  checkedCitizens: number;
  checkedAssignments: number;
  anomalies: StatusConsistencyAnomaly[];
  safeReconcilableUids: string[];
  manualReviewCount: number;
  generatedAtISO: string;
}

function normalizedSortedStringArray(arr?: string[] | null): string[] {
  return Array.from(new Set((arr || []).filter(Boolean))).sort();
}

export function buildStatusConsistencyReport(input: {
  users: UserAccountRecord[];
  citizens: CitizenRecord[];
  statuses: InstitutionalStatusRecord[];
  assignments: StatusAssignmentRecord[];
  todayISO?: string;
}): StatusConsistencyReport {
  const todayISO = input.todayISO || new Date().toISOString().slice(0, 10);
  const statusMap = new Map(input.statuses.map((s) => [s.statusId, s]));
  const citizenById = new Map(input.citizens.map((c) => [c.citizenId, c]));
  const citizenByUid = new Map(input.citizens.map((c) => [c.uid, c]));
  const assignmentsByUid = new Map<string, StatusAssignmentRecord[]>();
  for (const asg of input.assignments) {
    const list = assignmentsByUid.get(asg.uid) || [];
    list.push(asg);
    assignmentsByUid.set(asg.uid, list);
  }

  const anomalies: StatusConsistencyAnomaly[] = [];
  const safeUids = new Set<string>();

  for (const user of input.users) {
    const userAsgs = assignmentsByUid.get(user.uid) || [];
    const derived = computeUserDerivedStatusSnapshot(
      user,
      input.statuses,
      userAsgs,
      todayISO,
    );

    // 1. Asignaciones activas cuya fecha de vigencia ya venció
    for (const expId of derived.expiredAssignmentIds) {
      const asg = userAsgs.find((a) => a.assignmentId === expId);
      anomalies.push({
        id: `exp:${expId}`,
        kind: 'expired_marked_active',
        uid: user.uid,
        username: user.username,
        assignmentId: expId,
        statusId: asg?.statusId,
        summary: `@${user.username}: asignación "${asg?.statusNameSnapshot || expId}" venció el ${asg?.validUntilISO} pero sigue marcada como vigente.`,
        safeAutoReconcilable: true,
        requiresManualReview: false,
      });
      safeUids.add(user.uid);
    }

    // 2. Duplicados activos de la misma condición en una misma cuenta
    const activeCountByStatus = new Map<string, number>();
    for (const asg of userAsgs) {
      if (resolveAssignmentEffectiveLifecycle(asg, todayISO) === 'active') {
        activeCountByStatus.set(
          asg.statusId,
          (activeCountByStatus.get(asg.statusId) || 0) + 1,
        );
      }
    }
    for (const [stId, count] of activeCountByStatus.entries()) {
      if (count > 1) {
        const stName = statusMap.get(stId)?.name || stId;
        anomalies.push({
          id: `dup:${user.uid}:${stId}`,
          kind: 'duplicate_active_assignment',
          uid: user.uid,
          username: user.username,
          statusId: stId,
          summary: `@${user.username}: posee ${count} asignaciones activas simultáneas para "${stName}". Revisar manualmente cuál conservar.`,
          safeAutoReconcilable: false,
          requiresManualReview: true,
        });
      }
    }

    // 3. Tier 'citizen' presente en allowedDocTiers sin ciudadanía aprobada
    if (!user.isCitizen && (user.allowedDocTiers || []).includes('citizen')) {
      anomalies.push({
        id: `cit_tier:${user.uid}`,
        kind: 'citizen_tier_without_citizenship',
        uid: user.uid,
        username: user.username,
        summary: `@${user.username}: tiene "citizen" en allowedDocTiers sin tener ciudadanía aprobada (isCitizen=false).`,
        safeAutoReconcilable: true,
        requiresManualReview: false,
      });
      safeUids.add(user.uid);
    }

    // 4. Referencias en /users sin asignación trazable en /institutionalStatusAssignments
    const storedIds = Array.from(
      new Set([
        ...(user.institutionalStatusId ? [user.institutionalStatusId] : []),
        ...(Array.isArray(user.institutionalStatusIds)
          ? user.institutionalStatusIds.filter(Boolean)
          : []),
      ]),
    );
    const allUserAsgStatusIds = new Set(userAsgs.map((a) => a.statusId));
    for (const refId of storedIds) {
      if (!allUserAsgStatusIds.has(refId)) {
        const isPlaceholder = refId === 'citizen_active';
        const isKnownCatalog = statusMap.has(refId);
        anomalies.push({
          id: `missing_asg:${user.uid}:${refId}`,
          kind: 'missing_assignment_legacy_ref',
          uid: user.uid,
          username: user.username,
          statusId: refId,
          summary: isPlaceholder
            ? `@${user.username}: conserva marcador legado "citizen_active" sin asignación trazable.`
            : isKnownCatalog
              ? `@${user.username}: tiene "${statusMap.get(refId)?.name}" en /users sin expediente en /institutionalStatusAssignments (revisar manualmente).`
              : `@${user.username}: referencia huérfana "${refId}" inexistente en catálogo.`,
          safeAutoReconcilable: isPlaceholder,
          requiresManualReview: !isPlaceholder,
        });
        if (isPlaceholder) {
          safeUids.add(user.uid);
        }
      }
    }

    // 5. Desincronización de campos derivados en /users
    const storedId = user.institutionalStatusId || '';
    const storedIdsSorted = normalizedSortedStringArray(user.institutionalStatusIds);
    const derivedIdsSorted = normalizedSortedStringArray(derived.institutionalStatusIds);
    const storedTiersSorted = normalizedSortedStringArray(user.allowedDocTiers);
    const derivedTiersSorted = normalizedSortedStringArray(derived.allowedDocTiers);
    const userHasMissingNonPlaceholder = storedIds.some(
      (id) => id !== 'citizen_active' && !allUserAsgStatusIds.has(id),
    );

    if (
      !userHasMissingNonPlaceholder &&
      (storedId !== derived.institutionalStatusId ||
        storedIdsSorted.join(',') !== derivedIdsSorted.join(',') ||
        storedTiersSorted.join(',') !== derivedTiersSorted.join(',') ||
        (user.institutionalStatusLabel || '') !== derived.institutionalStatusLabel)
    ) {
      anomalies.push({
        id: `stale_user:${user.uid}`,
        kind: 'stale_user_mirror',
        uid: user.uid,
        username: user.username,
        summary: `@${user.username}: los campos espejo de /users no coinciden con sus asignaciones vigentes (${derived.institutionalStatusLabel}).`,
        safeAutoReconcilable: true,
        requiresManualReview: false,
      });
      safeUids.add(user.uid);
    }

    // 6. Consistencia con /citizens
    const linkedCitizen =
      (user.citizenRecordId ? citizenById.get(user.citizenRecordId) : undefined) ||
      citizenByUid.get(user.uid);
    if (user.isCitizen && !linkedCitizen) {
      anomalies.push({
        id: `cit_miss:${user.uid}`,
        kind: 'citizenship_record_mismatch',
        uid: user.uid,
        username: user.username,
        summary: `@${user.username}: figura como ciudadano en /users sin ficha correspondiente en /citizens.`,
        safeAutoReconcilable: false,
        requiresManualReview: true,
      });
    } else if (!user.isCitizen && linkedCitizen) {
      anomalies.push({
        id: `cit_miss_rev:${user.uid}`,
        kind: 'citizenship_record_mismatch',
        uid: user.uid,
        username: user.username,
        citizenId: linkedCitizen.citizenId,
        summary: `@${user.username}: existe ficha ciudadana (${linkedCitizen.citizenId}) pero isCitizen=false en /users.`,
        safeAutoReconcilable: false,
        requiresManualReview: true,
      });
    } else if (linkedCitizen && !userHasMissingNonPlaceholder) {
      const citStatusId = linkedCitizen.institutionalStatusId || '';
      const citStatusLabel = linkedCitizen.institutionalStatusLabel || '';
      if (
        citStatusId !== derived.institutionalStatusId ||
        citStatusLabel !== derived.institutionalStatusLabel
      ) {
        anomalies.push({
          id: `stale_cit:${linkedCitizen.citizenId}`,
          kind: 'stale_citizen_mirror',
          uid: user.uid,
          username: user.username,
          citizenId: linkedCitizen.citizenId,
          summary: `@${user.username} (${linkedCitizen.registryNumber}): /citizens muestra "${citStatusLabel || citStatusId || 'vacío'}" en lugar de "${derived.institutionalStatusLabel}".`,
          safeAutoReconcilable: true,
          requiresManualReview: false,
        });
        safeUids.add(user.uid);
      }
    }
  }

  return {
    checkedUsers: input.users.length,
    checkedCitizens: input.citizens.length,
    checkedAssignments: input.assignments.length,
    anomalies,
    safeReconcilableUids: Array.from(safeUids),
    manualReviewCount: anomalies.filter((a) => a.requiresManualReview).length,
    generatedAtISO: new Date().toISOString(),
  };
}
