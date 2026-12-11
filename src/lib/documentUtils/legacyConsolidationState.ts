import type {
  DocumentServiceRecord,
  InstitutionalServiceRecord,
} from '../../types/portal';

export const LEGACY_CONSOLIDATION_DISMISS_ACTION =
  'dismiss_legacy_services_migration';
export const LEGACY_CONSOLIDATION_MIGRATE_ACTION = 'migrate_legacy_services';
export const LEGACY_CONSOLIDATION_DISMISS_TARGET_ID =
  'legacy_services_dismissal';
export const EMPTY_CATALOG_LEGACY_KEY = 'empty_catalog';

export interface ConsolidationAuditLogLike {
  action?: string;
  summary?: string;
  createdAt?: unknown;
}

function isLegacyDocumentaryService(svc: InstitutionalServiceRecord): boolean {
  return (
    svc.applicationType === 'documentation' ||
    svc.serviceId === 'svc_citizen_credential' ||
    svc.serviceId === 'svc_official_certificate'
  );
}

/**
 * Calcula las claves heredadas que aún aparecen pendientes de consolidar
 * en Oficina Documental (ya sea por servicio heredado ausente o catálogo vacío).
 */
export function computePendingLegacyServiceKeys(
  legacyList: InstitutionalServiceRecord[],
  currentDocServices: DocumentServiceRecord[],
): string[] {
  const migratedDocLegacy = new Set(
    currentDocServices
      .map((s) => s.migratedFromLegacyServiceId)
      .filter((x): x is string => Boolean(x)),
  );

  const pendingKeys = new Set<string>();
  for (const svc of legacyList) {
    if (isLegacyDocumentaryService(svc) && !migratedDocLegacy.has(svc.serviceId)) {
      pendingKeys.add(svc.serviceId);
    }
  }

  if (currentDocServices.length === 0) {
    pendingKeys.add(EMPTY_CATALOG_LEGACY_KEY);
  }

  return Array.from(pendingKeys).sort();
}

export function buildDismissalAuditSummary(dismissedKeys: string[]): string {
  const cleanKeys = Array.from(
    new Set(
      dismissedKeys
        .map((k) => k.replace(/[^a-zA-Z0-9_-]/g, '').trim())
        .filter(Boolean),
    ),
  ).sort();
  const prefix = 'Consolidación de servicios heredados omitida voluntariamente [ids:';
  const suffix = ']';
  const maxBodyLen = Math.max(0, 500 - prefix.length - suffix.length);
  const joined = cleanKeys.join(',').slice(0, maxBodyLen);
  return `${prefix}${joined}${suffix}`;
}

export function parseDismissalAuditSummary(summary?: string): string[] {
  if (!summary || typeof summary !== 'string') return [];
  const match = summary.match(/\[ids:([^\]]*)\]/);
  if (!match || !match[1]) return [];
  return match[1]
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function extractLogTimeMs(createdAt: unknown): number {
  if (!createdAt) return 0;
  if (typeof createdAt === 'number' && Number.isFinite(createdAt)) {
    return createdAt;
  }
  if (createdAt instanceof Date) {
    return createdAt.getTime();
  }
  if (typeof createdAt === 'string') {
    const parsed = Date.parse(createdAt);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof createdAt === 'object') {
    const maybeTs = createdAt as {
      toMillis?: () => number;
      seconds?: number;
      nanoseconds?: number;
    };
    if (typeof maybeTs.toMillis === 'function') {
      const ms = maybeTs.toMillis();
      return Number.isFinite(ms) ? ms : 0;
    }
    if (typeof maybeTs.seconds === 'number') {
      const ns = typeof maybeTs.nanoseconds === 'number' ? maybeTs.nanoseconds : 0;
      return maybeTs.seconds * 1000 + Math.floor(ns / 1e6);
    }
  }
  return 0;
}

/**
 * Reconstruye el conjunto vigente de claves descartadas voluntariamente
 * a partir de los asientos de auditoría cronológicos.
 * Si se ejecuta posteriormente una consolidación (`migrate_legacy_services`),
 * se limpia el historial de omisiones previo.
 */
export function resolveDismissedLegacyServiceKeys(
  logs: ConsolidationAuditLogLike[],
): Set<string> {
  const ordered = logs
    .map((entry, idx) => ({
      entry,
      idx,
      timeMs: extractLogTimeMs(entry.createdAt),
    }))
    .sort((a, b) => (a.timeMs !== b.timeMs ? a.timeMs - b.timeMs : a.idx - b.idx));

  const dismissed = new Set<string>();
  for (const { entry } of ordered) {
    if (entry.action === LEGACY_CONSOLIDATION_MIGRATE_ACTION) {
      dismissed.clear();
    } else if (entry.action === LEGACY_CONSOLIDATION_DISMISS_ACTION) {
      for (const key of parseDismissalAuditSummary(entry.summary)) {
        dismissed.add(key);
      }
    }
  }
  return dismissed;
}

export function filterUndismissedLegacyServiceKeys(
  pendingKeys: string[],
  dismissedKeys: Set<string>,
): string[] {
  return pendingKeys.filter((key) => !dismissedKeys.has(key));
}
