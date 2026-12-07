import type {
  GraphicSignatureRecord,
  InstitutionalDocFolioConfig,
  InstitutionalDocTypeRecord,
  InstitutionalDocTypeStatus,
  InstitutionalDocumentRecord,
  InstitutionalDocumentStatus,
  InstitutionalDocumentVisibility,
  InstitutionalSealRecord,
  IssuingActorRecord,
} from '../types/portal';

export const INSTITUTIONAL_DOC_STATUS_LABELS: Record<
  InstitutionalDocumentStatus,
  string
> = {
  draft: 'En preparación (borrador)',
  pending_publication: 'Pendiente de publicación',
  published: 'Publicado',
  archived: 'Archivado',
  revoked: 'Revocado / Sin vigencia',
};

export const INSTITUTIONAL_DOC_TYPE_STATUS_LABELS: Record<
  InstitutionalDocTypeStatus,
  string
> = {
  active: 'Activa',
  inactive: 'Inactiva',
  archived: 'Archivada',
};

export const INSTITUTIONAL_DOC_VISIBILITY_LABELS: Record<
  InstitutionalDocumentVisibility,
  string
> = {
  public: 'Público (visible en el portal)',
  restricted_auth: 'Restringido a cuentas autenticadas',
  admin_only: 'Uso interno administrativo',
};

export function createDefaultInstitutionalDocFolioConfig(
  prefix = 'UNX-INST',
): InstitutionalDocFolioConfig {
  return {
    prefix: (prefix || 'UNX-INST').trim().toUpperCase(),
    pattern: '{PREFIX}-{YYYY}-{SEQ}',
    nextConsecutive: 1,
    padding: 4,
    annualReset: true,
    year: new Date().getFullYear(),
    presentationNote: '',
  };
}

export function isDateRangeActive(
  validFrom?: string,
  validUntil?: string,
  referenceDateISO = new Date().toISOString().slice(0, 10),
): boolean {
  const from = (validFrom || '').trim().slice(0, 10);
  const until = (validUntil || '').trim().slice(0, 10);
  if (from && referenceDateISO < from) return false;
  if (until && referenceDateISO > until) return false;
  return true;
}

/**
 * Filtra entidades emisoras activas del Centro de Firmas y Sellos permitidas por la ficha.
 * Si la ficha no restringe entidades (lista vacía), ofrece todas las entidades/instituciones activas.
 */
export function getAllowedEntitiesForFicha(
  actors: IssuingActorRecord[],
  ficha?: Pick<InstitutionalDocTypeRecord, 'allowedEntityIds'> | null,
): IssuingActorRecord[] {
  const activeEntities = actors.filter(
    (a) =>
      a.status === 'active' &&
      (a.actorType === 'entity' || a.actorType === 'institution'),
  );
  const allowedIds = ficha?.allowedEntityIds || [];
  if (allowedIds.length === 0) {
    return activeEntities;
  }
  const allowedSet = new Set(allowedIds);
  return activeEntities.filter((e) => allowedSet.has(e.actorId));
}

/**
 * Filtra autoridades emisoras activas respetando estrictamente su pertenencia a la entidad elegida
 * (`parentEntityId === selectedEntityId`) y los límites definidos en la ficha.
 */
export function getAllowedAuthoritiesForEntity(
  actors: IssuingActorRecord[],
  selectedEntityId: string,
  ficha?: Pick<
    InstitutionalDocTypeRecord,
    'allowedEntityIds' | 'allowedAuthorityIds'
  > | null,
): IssuingActorRecord[] {
  const allowedAuthSet =
    ficha?.allowedAuthorityIds && ficha.allowedAuthorityIds.length > 0
      ? new Set(ficha.allowedAuthorityIds)
      : null;

  const allowedEntitySet =
    ficha?.allowedEntityIds && ficha.allowedEntityIds.length > 0
      ? new Set(ficha.allowedEntityIds)
      : null;

  return actors.filter((a) => {
    if (a.actorType !== 'authority' || a.status !== 'active') return false;
    if (allowedAuthSet && !allowedAuthSet.has(a.actorId)) return false;

    const parentId = (a.parentEntityId || '').trim();
    if (selectedEntityId) {
      return parentId === selectedEntityId;
    }
    if (allowedEntitySet && parentId) {
      return allowedEntitySet.has(parentId);
    }
    return true;
  });
}

export function filterEligibleSignaturesForDoc(
  signatures: GraphicSignatureRecord[],
  selectedEntityId: string,
  selectedAuthorityId: string,
  referenceDateISO = new Date().toISOString().slice(0, 10),
  actors?: IssuingActorRecord[],
): GraphicSignatureRecord[] {
  const actorMap = actors ? new Map(actors.map((a) => [a.actorId, a])) : null;
  return signatures.filter((sig) => {
    if (sig.status !== 'active') return false;
    if (actorMap) {
      const owner = actorMap.get(sig.ownerActorId);
      if (owner && owner.status !== 'active') return false;
    }
    if (!isDateRangeActive(sig.validFrom, sig.validUntil, referenceDateISO)) {
      return false;
    }
    if (sig.ownerActorType === 'authority') {
      if (selectedAuthorityId) return sig.ownerActorId === selectedAuthorityId;
      return !selectedEntityId;
    }
    if (selectedAuthorityId && sig.ownerActorId === selectedAuthorityId) {
      return true;
    }
    if (selectedEntityId && sig.ownerActorId === selectedEntityId) {
      return true;
    }
    return !selectedAuthorityId && !selectedEntityId;
  });
}

export function filterEligibleSealsForDoc(
  seals: InstitutionalSealRecord[],
  selectedEntityId: string,
  selectedAuthorityId: string,
  referenceDateISO = new Date().toISOString().slice(0, 10),
  actors?: IssuingActorRecord[],
): InstitutionalSealRecord[] {
  const actorMap = actors ? new Map(actors.map((a) => [a.actorId, a])) : null;
  return seals.filter((seal) => {
    if (seal.status !== 'active') return false;
    if (actorMap) {
      const owner = actorMap.get(seal.ownerActorId);
      if (owner && owner.status !== 'active') return false;
    }
    if (!isDateRangeActive(seal.validFrom, seal.validUntil, referenceDateISO)) {
      return false;
    }
    if (selectedAuthorityId && seal.ownerActorId === selectedAuthorityId) {
      return true;
    }
    if (selectedEntityId && seal.ownerActorId === selectedEntityId) {
      return true;
    }
    return !selectedAuthorityId && !selectedEntityId;
  });
}

export function computeDocumentIsPublic(
  status: InstitutionalDocumentStatus,
  visibility: InstitutionalDocumentVisibility,
): boolean {
  return status === 'published' && visibility === 'public';
}

export function isInstitutionalDocPubliclyVisible(
  docItem: Pick<InstitutionalDocumentRecord, 'status' | 'visibility' | 'isPublic'>,
): boolean {
  return (
    docItem.status === 'published' &&
    docItem.visibility === 'public' &&
    docItem.isPublic === true
  );
}

export function isValidInstitutionalStatusTransition(
  from: InstitutionalDocumentStatus,
  to: InstitutionalDocumentStatus,
): boolean {
  if (from === to) return true;
  if (from === 'revoked') {
    return to === 'archived';
  }
  return ['draft', 'pending_publication', 'published', 'archived', 'revoked'].includes(
    to,
  );
}
