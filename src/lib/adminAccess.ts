import type {
  AdminCategory,
  AdminGranularPermissionKey,
  AdminModuleKey,
  AdminRegistryRecord,
} from '../types/portal';

const DELEGATABLE_NON_MASTER_MODULES: readonly AdminModuleKey[] = [
  'dashboard',
  'applications',
  'documents',
  'laws',
  'calls',
  'newspaper',
  'communications',
  'documentary_office',
  'registry',
  'statuses',
];

export interface EffectiveAdminAccessInput {
  isAuthReady: boolean;
  isAdminCheckComplete: boolean;
  emailVerified: boolean;
  backendAdminVerified: boolean;
  adminCategory: AdminCategory | null;
  adminRecord: AdminRegistryRecord | null;
  backendAdminModules: Partial<Record<AdminModuleKey, boolean>> | null;
}

/**
 * Determina si la sesión actual posee autorización administrativa activa,
 * verificada en servidor y con al menos un permiso real efectivo para el panel.
 */
export function computeHasEffectiveAdminAccess(
  input: EffectiveAdminAccessInput,
): boolean {
  if (!input.isAuthReady || !input.isAdminCheckComplete) return false;
  if (!input.emailVerified || !input.backendAdminVerified) return false;
  if (!input.adminRecord || input.adminRecord.isActive !== true) return false;
  if (!input.adminCategory) return false;

  if (input.adminCategory === 'master_admin') {
    return true;
  }

  if (!input.backendAdminModules || !input.adminRecord.modules) {
    return false;
  }

  return DELEGATABLE_NON_MASTER_MODULES.some(
    (mod) =>
      Boolean(input.backendAdminModules?.[mod]) &&
      Boolean(input.adminRecord?.modules?.[mod]),
  );
}

export const CENTRO_FIRMAS_GRANULAR_KEYS: readonly AdminGranularPermissionKey[] = [
  'createIssuingActors',
  'editIssuingActors',
  'registerGraphicSignatures',
  'editGraphicSignatures',
  'registerInstitutionalSeals',
  'editInstitutionalSeals',
  'suspendReactivateIssuingResources',
  'deleteIssuingResources',
  'viewIssuingHistory',
];
