import type {
  AccountCategory,
  InstitutionalStatusAccessConditions,
  InstitutionalStatusAssignmentMode,
  InstitutionalStatusAutoEventType,
  InstitutionalStatusAutoReversalRule,
  InstitutionalStatusRecord,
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
