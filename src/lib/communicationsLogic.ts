import type {
  AccountCategory,
  CommunicationAudienceType,
  CommunicationHistoryEntry,
  CommunicationPlacement,
  CommunicationStatus,
  OfficialCommunicationRecord,
  UserAccountRecord,
} from '../types/portal';

export const COMM_STATUS_LABELS: Record<CommunicationStatus, string> = {
  draft: 'Borrador',
  pending_review: 'Pendiente de revisión',
  approved: 'Aprobado',
  scheduled: 'Programado',
  published: 'Publicado',
  withdrawn: 'Retirado',
  archived: 'Archivado',
};

export const COMM_AUDIENCE_LABELS: Record<CommunicationAudienceType, string> = {
  public: 'Público general (Portal y/o Mi Espacio)',
  all_registered: 'Todos los usuarios registrados',
  approved_citizens: 'Solo ciudadanos aprobados',
  account_categories: 'Tipos de cuenta reales',
  institutional_statuses: 'Estados institucionales reales',
  specific_users: 'Destinatarios específicos (cuentas seleccionadas)',
};

export const COMM_PLACEMENT_LABELS: Record<CommunicationPlacement, string> = {
  portal_public: 'Portal público',
  mi_espacio: 'Mi Espacio',
  both: 'Portal público y Mi Espacio',
};

export const REAL_TARGET_ACCOUNT_CATEGORIES: {
  value: AccountCategory;
  label: string;
}[] = [
  { value: 'registered_user', label: 'Usuario registrado (no ciudadano)' },
  { value: 'citizenship_applicant', label: 'Solicitante de ciudadanía' },
  { value: 'approved_citizen', label: 'Ciudadano aprobado' },
  { value: 'institutional_member', label: 'Miembro con condición institucional' },
  { value: 'restricted', label: 'Cuenta con restricción administrativa' },
];

export function resolveCommunicationAudienceType(
  comm: Pick<OfficialCommunicationRecord, 'audience' | 'audienceType'>,
): CommunicationAudienceType {
  if (comm.audienceType) return comm.audienceType;
  if (comm.audience === 'citizens') return 'approved_citizens';
  if (comm.audience === 'all_registered') return 'all_registered';
  if (comm.audience === 'account_categories') return 'account_categories';
  if (comm.audience === 'institutional_statuses') return 'institutional_statuses';
  if (comm.audience === 'specific_users') return 'specific_users';
  return 'public';
}

export function resolveCommunicationPlacement(
  comm: Pick<OfficialCommunicationRecord, 'audience' | 'audienceType' | 'placement'>,
): CommunicationPlacement {
  const audienceType = resolveCommunicationAudienceType(comm);
  if (audienceType !== 'public') {
    return 'mi_espacio';
  }
  return comm.placement || 'portal_public';
}

export function parseCommTimestampMs(isoOrDate?: string): number {
  const raw = (isoOrDate || '').trim();
  if (!raw) return 0;
  const ms = Date.parse(raw);
  return Number.isFinite(ms) ? ms : 0;
}

export function isCommunicationExpired(
  comm: Pick<OfficialCommunicationRecord, 'validUntilISO' | 'validUntilMs'>,
  nowMs = Date.now(),
): boolean {
  const untilMs =
    typeof comm.validUntilMs === 'number' && comm.validUntilMs > 0
      ? comm.validUntilMs
      : parseCommTimestampMs(comm.validUntilISO);
  if (untilMs <= 0) return false;
  // Si solo tiene fecha YYYY-MM-DD, vence al finalizar ese día UTC
  if (comm.validUntilISO && /^\d{4}-\d{2}-\d{2}$/.test(comm.validUntilISO.trim())) {
    const endOfDayMs = Date.parse(`${comm.validUntilISO.trim()}T23:59:59.999Z`);
    return Number.isFinite(endOfDayMs) && nowMs > endOfDayMs;
  }
  return nowMs > untilMs;
}

export function isCommunicationWithinValidityWindow(
  comm: Pick<
    OfficialCommunicationRecord,
    'status' | 'scheduledAtISO' | 'scheduledAtMs' | 'validFromISO' | 'validUntilISO' | 'validUntilMs' | 'expiryBehavior'
  >,
  nowMs = Date.now(),
): { visible: boolean; isExpired: boolean } {
  if (comm.status !== 'published') {
    return { visible: false, isExpired: false };
  }
  const scheduledMs =
    typeof comm.scheduledAtMs === 'number' && comm.scheduledAtMs > 0
      ? comm.scheduledAtMs
      : parseCommTimestampMs(comm.scheduledAtISO);
  if (scheduledMs > nowMs && comm.status !== 'published') {
    return { visible: false, isExpired: false };
  }
  const validFromMs = parseCommTimestampMs(comm.validFromISO);
  if (validFromMs > 0 && nowMs < validFromMs) {
    return { visible: false, isExpired: false };
  }
  const expired = isCommunicationExpired(comm, nowMs);
  if (expired && (comm.expiryBehavior || 'hide') === 'hide') {
    return { visible: false, isExpired: true };
  }
  return { visible: true, isExpired: expired };
}

export function isCommunicationDueForAutoPublish(
  comm: Pick<OfficialCommunicationRecord, 'status' | 'scheduledAtISO' | 'scheduledAtMs'>,
  nowMs = Date.now(),
): boolean {
  if (comm.status !== 'scheduled') return false;
  const ms =
    typeof comm.scheduledAtMs === 'number' && comm.scheduledAtMs > 0
      ? comm.scheduledAtMs
      : parseCommTimestampMs(comm.scheduledAtISO);
  return ms > 0 && nowMs >= ms;
}

export function isUserEligibleForCommunication(
  comm: OfficialCommunicationRecord,
  account: Pick<
    UserAccountRecord,
    'uid' | 'isCitizen' | 'accountCategory' | 'institutionalStatusId' | 'institutionalStatusIds'
  > | null,
  activeStatusIds: string[] = [],
  nowMs = Date.now(),
): boolean {
  const validity = isCommunicationWithinValidityWindow(comm, nowMs);
  if (!validity.visible) return false;

  const audienceType = resolveCommunicationAudienceType(comm);
  const placement = resolveCommunicationPlacement(comm);

  if (audienceType === 'public') {
    // Si está en portal público o ambos, visible al visitante y miembro si placement incluye mi_espacio o both
    return placement === 'both' || placement === 'mi_espacio' || placement === 'portal_public';
  }

  if (!account) return false;

  switch (audienceType) {
    case 'all_registered':
      return true;
    case 'approved_citizens':
      return Boolean(account.isCitizen);
    case 'account_categories': {
      const targets = comm.targetAccountCategories || [];
      return targets.includes(account.accountCategory);
    }
    case 'institutional_statuses': {
      const targetIds = new Set(comm.targetStatusIds || []);
      if (targetIds.size === 0) return false;
      const userStatusSet = new Set<string>([
        ...activeStatusIds,
        ...(account.institutionalStatusIds || []),
        ...(account.institutionalStatusId ? [account.institutionalStatusId] : []),
      ]);
      for (const sid of targetIds) {
        if (userStatusSet.has(sid)) return true;
      }
      return false;
    }
    case 'specific_users':
      return (comm.targetUids || []).includes(account.uid);
    default:
      return false;
  }
}

export function isCommunicationPublicPortalVisible(
  comm: OfficialCommunicationRecord,
  nowMs = Date.now(),
): boolean {
  const audienceType = resolveCommunicationAudienceType(comm);
  if (audienceType !== 'public') return false;
  const placement = resolveCommunicationPlacement(comm);
  if (placement !== 'portal_public' && placement !== 'both') return false;
  return isCommunicationWithinValidityWindow(comm, nowMs).visible;
}

export function buildCommunicationIndexedFlags(input: {
  status: CommunicationStatus;
  audienceType: CommunicationAudienceType;
  targetAccountCategories?: AccountCategory[];
  targetStatusIds?: string[];
  targetUids?: string[];
}): {
  audience: OfficialCommunicationRecord['audience'];
  publishedForPublic: boolean;
  publishedForAllRegistered: boolean;
  publishedForCitizens: boolean;
  publishedTargetCategories: AccountCategory[];
  publishedTargetStatuses: string[];
  publishedTargetUids: string[];
} {
  const isPublished = input.status === 'published';
  const legacyAudience: OfficialCommunicationRecord['audience'] =
    input.audienceType === 'approved_citizens'
      ? 'citizens'
      : input.audienceType;

  return {
    audience: legacyAudience,
    publishedForPublic: isPublished && input.audienceType === 'public',
    publishedForAllRegistered: isPublished && input.audienceType === 'all_registered',
    publishedForCitizens: isPublished && input.audienceType === 'approved_citizens',
    publishedTargetCategories:
      isPublished && input.audienceType === 'account_categories'
        ? (input.targetAccountCategories || []).slice(0, 12)
        : [],
    publishedTargetStatuses:
      isPublished && input.audienceType === 'institutional_statuses'
        ? (input.targetStatusIds || []).slice(0, 30)
        : [],
    publishedTargetUids:
      isPublished && input.audienceType === 'specific_users'
        ? (input.targetUids || []).slice(0, 100)
        : [],
  };
}

export function buildCommunicationHistoryEntry(input: {
  action: CommunicationHistoryEntry['action'];
  fromStatus: string;
  toStatus: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  note: string;
  atISO?: string;
}): CommunicationHistoryEntry {
  return {
    action: input.action,
    fromStatus: input.fromStatus,
    toStatus: input.toStatus,
    actorUid: input.actorUid,
    actorName: input.actorName || input.actorEmail,
    actorEmail: input.actorEmail,
    note: input.note,
    atISO: input.atISO || new Date().toISOString(),
  };
}
