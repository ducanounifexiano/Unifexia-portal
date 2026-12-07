import { sanitizeText } from '../../validation/schemas';
import type {
  DocumentCategory,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  IssuingActorRecord,
} from '../../../types/portal';

const BRIDGE_STATUS_LABELS: Record<string, string> = {
  active: 'Activo',
  disabled: 'Deshabilitado',
  suspended: 'Suspendido',
  revoked: 'Revocado',
  expired: 'Vencido',
  archived: 'Archivado',
};

export function isIssuingResourceCurrentlyUsable(
  resource: Pick<
    GraphicSignatureRecord | InstitutionalSealRecord,
    'status' | 'validFrom' | 'validUntil' | 'allowedDocumentCategories'
  >,
  documentCategory?: DocumentCategory | DocumentCategory[],
  ownerActor?: Pick<IssuingActorRecord, 'status' | 'name'> | null,
): { usable: boolean; reason?: string } {
  if (ownerActor && ownerActor.status !== 'active') {
    return {
      usable: false,
      reason: `Emisor propietario (${ownerActor.name}) con estado: ${BRIDGE_STATUS_LABELS[ownerActor.status] || ownerActor.status}.`,
    };
  }
  if (resource.status !== 'active') {
    return {
      usable: false,
      reason: `Estado actual: ${BRIDGE_STATUS_LABELS[resource.status] || resource.status}.`,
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
  if (cats.includes('religious') && !cats.includes('clergy')) {
    cats.push('clergy');
  }
  if (cats.includes('clergy') && !cats.includes('religious')) {
    cats.push('religious');
  }
  if (
    cats.length > 0 &&
    Array.isArray(resource.allowedDocumentCategories) &&
    resource.allowedDocumentCategories.length > 0 &&
    !cats.some((c) => resource.allowedDocumentCategories.includes(c))
  ) {
    return {
      usable: false,
      reason: 'Restringido para esta categoría documental.',
    };
  }
  return { usable: true };
}

export function buildAuditLogEntry(input: {
  logId: string;
  actorUid: string;
  actorEmail: string;
  operatorName: string;
  action: string;
  module: string;
  targetCollection: string;
  targetId: string;
  summary: string;
}) {
  return {
    logId: input.logId,
    actorUid: input.actorUid,
    actorEmail: input.actorEmail.slice(0, 254),
    adminAccountLabel: 'Administración',
    operatorId: input.actorUid,
    operatorName: sanitizeText(input.operatorName || input.actorEmail, 120),
    operatorEmail: input.actorEmail.slice(0, 254),
    action: sanitizeText(input.action, 80),
    module: sanitizeText(input.module, 64),
    targetCollection: sanitizeText(input.targetCollection, 64),
    targetId: sanitizeText(input.targetId, 128),
    summary: sanitizeText(input.summary, 500),
  };
}
