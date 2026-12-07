import type {
  DocumentAccessTier,
  DocumentCategory,
  DocumentServiceRecord,
  InstitutionalMemberSectionKey,
  InstitutionalStatusRecord,
  MemberDocTier,
  OfficialDocumentCategory,
  StatusAssignmentRecord,
  UserAccountRecord,
} from '../types/portal';
import { resolveAssignmentEffectiveLifecycle } from './statusRules';

export const OFFICIAL_DOCUMENT_CATEGORIES: Array<{
  value: OfficialDocumentCategory;
  label: string;
}> = [
  { value: 'civil', label: 'Civil' },
  { value: 'political', label: 'Político' },
  { value: 'diplomatic', label: 'Diplomático' },
  { value: 'military', label: 'Militar' },
  { value: 'noble', label: 'Noble' },
  { value: 'religious', label: 'Religioso' },
  { value: 'royal', label: 'Real' },
];

export const OFFICIAL_CATEGORY_LABELS: Record<OfficialDocumentCategory, string> = {
  civil: 'Civil',
  political: 'Político',
  diplomatic: 'Diplomático',
  military: 'Militar',
  noble: 'Noble',
  religious: 'Religioso',
  royal: 'Real',
};

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  civil: 'Civil',
  political: 'Político',
  diplomatic: 'Diplomático',
  military: 'Militar',
  noble: 'Noble',
  religious: 'Religioso',
  royal: 'Real',
  // Compatibilidad histórica en registros pasados
  citizen_credential: 'Credencial Ciudadana (histórico)',
  certificate: 'Certificado Oficial (histórico)',
  resolution: 'Resolución (histórico)',
  clergy: 'Religioso / Clero (histórico)',
  institutional: 'Institucional (histórico)',
};

export const INSTITUTIONAL_MEMBER_SECTIONS: Array<{
  key: InstitutionalMemberSectionKey;
  tier: MemberDocTier;
  routeKey: string;
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    key: 'political',
    tier: 'political',
    routeKey: 'inst_political',
    label: 'Documentos políticos',
    shortLabel: 'Políticos',
    description: 'Credenciales, actas y documentos vinculados al ámbito político e institucional.',
  },
  {
    key: 'diplomatic',
    tier: 'diplomatic',
    routeKey: 'inst_diplomatic',
    label: 'Documentos diplomáticos',
    shortLabel: 'Diplomáticos',
    description: 'Cartas, acreditaciones y documentos de representación diplomática.',
  },
  {
    key: 'military',
    tier: 'military',
    routeKey: 'inst_military',
    label: 'Documentos militares',
    shortLabel: 'Militares',
    description: 'Despachos, hojas de servicio y documentos de las Fuerzas Ducanes.',
  },
  {
    key: 'noble',
    tier: 'noble',
    routeKey: 'inst_noble',
    label: 'Documentos nobiliarios',
    shortLabel: 'Nobiliarios',
    description: 'Cartas patentes, títulos y registros vinculados a la Nobleza del Ducanado.',
  },
  {
    key: 'religious',
    tier: 'religious',
    routeKey: 'inst_religious',
    label: 'Documentos religiosos',
    shortLabel: 'Religiosos',
    description: 'Nombramientos, actas y certificaciones del ámbito eclesiástico.',
  },
  {
    key: 'royal',
    tier: 'royal',
    routeKey: 'inst_royal',
    label: 'Documentos reales',
    shortLabel: 'Reales',
    description: 'Actos, cédulas y documentos reservados de la Casa Real y Jefatura de Estado.',
  },
];

export const INSTITUTIONAL_SECTION_TIER_MAP: Record<
  InstitutionalMemberSectionKey,
  MemberDocTier
> = {
  political: 'political',
  diplomatic: 'diplomatic',
  military: 'military',
  noble: 'noble',
  religious: 'religious',
  royal: 'royal',
};

export const DOCUMENT_TIER_LABELS: Record<DocumentAccessTier, string> = {
  public: 'Público (legado histórico — deshabilitado para nuevas emisiones)',
  private_owner: 'Personal del titular (Mis Documentos)',
  citizen: 'Ciudadano aprobado (Mis Documentos)',
  political: 'Documentos políticos (Mi Espacio)',
  diplomatic: 'Documentos diplomáticos (Mi Espacio)',
  military: 'Documentos militares (Mi Espacio)',
  noble: 'Documentos nobiliarios (Mi Espacio)',
  religious: 'Documentos religiosos (Mi Espacio)',
  royal: 'Documentos reales (Mi Espacio)',
  clergy: 'Documentos religiosos / Clero (histórico)',
};

export function mapLegacyCategoryToOfficial(
  raw?: string | null,
): OfficialDocumentCategory | null {
  switch (raw) {
    case 'civil':
    case 'political':
    case 'diplomatic':
    case 'military':
    case 'noble':
    case 'religious':
    case 'royal':
      return raw;
    case 'clergy':
      return 'religious';
    default:
      // citizen_credential, certificate, resolution, institutional no se reasignan automáticamente sin revisión
      return null;
  }
}

export function normalizeServiceCategories(
  svc: Pick<DocumentServiceRecord, 'category' | 'categories'>,
): OfficialDocumentCategory[] {
  if (Array.isArray(svc.categories) && svc.categories.length > 0) {
    return Array.from(
      new Set(
        svc.categories
          .map((c) => mapLegacyCategoryToOfficial(c))
          .filter((c): c is OfficialDocumentCategory => c !== null),
      ),
    );
  }
  const mapped = mapLegacyCategoryToOfficial(svc.category);
  return mapped ? [mapped] : [];
}

export function formatDocumentCategoryLabel(
  rawCategory?: string | null,
  categories?: OfficialDocumentCategory[],
): string {
  if (Array.isArray(categories) && categories.length > 0) {
    return categories
      .map((c) => OFFICIAL_CATEGORY_LABELS[c] || c)
      .join(' · ');
  }
  if (!rawCategory) return 'Sin categoría';
  if (rawCategory in DOCUMENT_CATEGORY_LABELS) {
    return DOCUMENT_CATEGORY_LABELS[rawCategory as DocumentCategory];
  }
  return rawCategory;
}

/**
 * Resuelve dinámicamente por unión lógica (OR) qué secciones especializadas de Mi Espacio
 * tiene desbloqueadas una cuenta según todos sus estados institucionales vigentes
 * (priorizando los expedientes trazables en institutionalStatusAssignments cuando existen).
 */
export function resolveActiveStatusIdsForAccount(
  account: Pick<
    UserAccountRecord,
    'institutionalStatusId' | 'institutionalStatusIds'
  > | null | undefined,
  allStatuses: InstitutionalStatusRecord[],
  assignments?: StatusAssignmentRecord[],
  todayISO: string = new Date().toISOString().slice(0, 10),
): string[] {
  if (!account) return [];
  const activeIds = new Set<string>();
  const blockedIds = new Set<string>();

  if (Array.isArray(assignments) && assignments.length > 0) {
    for (const asg of assignments) {
      const effective = resolveAssignmentEffectiveLifecycle(asg, todayISO);
      const statusDef = allStatuses.find((s) => s.statusId === asg.statusId);
      if (effective === 'active' && (!statusDef || statusDef.isActive)) {
        activeIds.add(asg.statusId);
      } else {
        blockedIds.add(asg.statusId);
      }
    }
  }

  const accountIds = new Set<string>();
  if (account.institutionalStatusId) {
    accountIds.add(account.institutionalStatusId);
  }
  if (Array.isArray(account.institutionalStatusIds)) {
    for (const id of account.institutionalStatusIds) {
      if (id) accountIds.add(id);
    }
  }

  for (const statusId of accountIds) {
    if (blockedIds.has(statusId) && !activeIds.has(statusId)) {
      continue;
    }
    const matched = allStatuses.find((s) => s.statusId === statusId);
    if (matched && matched.isActive) {
      activeIds.add(statusId);
    }
  }

  return Array.from(activeIds);
}

export function resolveUserInstitutionalSections(
  account: Pick<
    UserAccountRecord,
    'institutionalStatusId' | 'institutionalStatusIds' | 'allowedDocTiers'
  > | null | undefined,
  allStatuses: InstitutionalStatusRecord[],
  assignments?: StatusAssignmentRecord[],
  todayISO: string = new Date().toISOString().slice(0, 10),
): InstitutionalMemberSectionKey[] {
  if (!account) return [];
  const unlocked = new Set<InstitutionalMemberSectionKey>();

  const activeIds = resolveActiveStatusIdsForAccount(
    account,
    allStatuses,
    assignments,
    todayISO,
  );

  for (const statusId of activeIds) {
    const matched = allStatuses.find((s) => s.statusId === statusId);
    if (!matched || !matched.isActive) continue;
    for (const sec of matched.grantsInstitutionalSections || []) {
      unlocked.add(sec);
    }
    for (const tier of matched.grantsMemberDocTiers || []) {
      if (tier === 'clergy') {
        unlocked.add('religious');
      } else if (tier !== 'citizen') {
        unlocked.add(tier as InstitutionalMemberSectionKey);
      }
    }
  }

  // Compatibilidad con cuentas antiguas sin expedientes ni catálogo asignado
  if (
    activeIds.length === 0 &&
    (!assignments || assignments.length === 0) &&
    !account.institutionalStatusId &&
    (!account.institutionalStatusIds || account.institutionalStatusIds.length === 0) &&
    Array.isArray(account.allowedDocTiers)
  ) {
    for (const tier of account.allowedDocTiers) {
      if (tier === 'clergy') {
        unlocked.add('religious');
      } else if (tier !== 'citizen') {
        unlocked.add(tier as InstitutionalMemberSectionKey);
      }
    }
  }

  const orderedKeys = INSTITUTIONAL_MEMBER_SECTIONS.map((s) => s.key);
  return orderedKeys.filter((k) => unlocked.has(k));
}

export function resolveMemberTiersForAccount(
  account: Pick<
    UserAccountRecord,
    'institutionalStatusId' | 'institutionalStatusIds' | 'allowedDocTiers'
  > | null | undefined,
  allStatuses: InstitutionalStatusRecord[],
  assignments?: StatusAssignmentRecord[],
  todayISO: string = new Date().toISOString().slice(0, 10),
): MemberDocTier[] {
  const sections = resolveUserInstitutionalSections(
    account,
    allStatuses,
    assignments,
    todayISO,
  );
  const tiers = new Set<MemberDocTier>(sections);
  const activeIds = resolveActiveStatusIdsForAccount(
    account,
    allStatuses,
    assignments,
    todayISO,
  );
  if (
    activeIds.some((id) => {
      const st = allStatuses.find((s) => s.statusId === id);
      return st?.isActive && st.grantsMemberDocTiers?.includes('citizen');
    })
  ) {
    tiers.add('citizen');
  }
  if (sections.includes('religious')) {
    tiers.add('clergy'); // compatibilidad lectura documentos históricos tier 'clergy'
  }
  return Array.from(tiers);
}

export function matchesDocumentAccessTierToSection(
  tier: DocumentAccessTier,
  sectionKey: InstitutionalMemberSectionKey,
): boolean {
  if (sectionKey === 'religious') {
    return tier === 'religious' || tier === 'clergy';
  }
  return tier === sectionKey;
}

export const DOCUMENT_STATUS_LABELS: Record<'active' | 'revoked' | 'draft', string> = {
  active: 'Vigente / Auténtico',
  revoked: 'Anulado / Revocado',
  draft: 'Borrador interno',
};

export const VERIFICATION_STATUS_LABELS: Record<
  'active' | 'revoked' | 'superseded',
  string
> = {
  active: 'Vigente / Auténtico',
  revoked: 'Anulado / Revocado',
  superseded: 'Sustituido por versión posterior',
};

export const DOWNLOADABLE_DOC_STATUS_LABELS: Record<
  'draft' | 'active' | 'superseded' | 'revoked',
  string
> = {
  draft: 'Borrador',
  active: 'Vigente / Emitido',
  superseded: 'Sustituido',
  revoked: 'Revocado',
};

export function normalizeVerificationCodeId(rawCode: string): string {
  return (rawCode || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '-')
    .slice(0, 80);
}


