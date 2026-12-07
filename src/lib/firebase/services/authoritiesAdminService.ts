import {
  collection,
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
import { isValidEntityId, sanitizeText } from '../../validation/schemas';
import {
  ADMIN_CATEGORY_METADATA,
  ADMIN_NATURE_LABELS,
  inferAdminAccountNature,
  isCategoryCompatibleWithNature,
  normalizeAdminCategoryValue,
  sanitizeGranularForCategory,
  sanitizeModulesForCategory,
} from '../../authoritiesDomain';
import { buildAuditEntryPayload, fetchAuditLogs } from './adminService';
import type {
  AdminAccountNature,
  AdminCategory,
  AdminGranularPermissions,
  AdminModuleKey,
  AdminRegistryRecord,
  AuditLogRecord,
  SystemAdminBootstrapRecord,
  UserAccountRecord,
} from '../../../types/portal';

async function getTokenOrThrow(): Promise<string> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Se requiere una sesión autenticada y verificada.');
  }
  return current.getIdToken();
}

export interface ServerAuthorityValidationResult {
  ok: boolean;
  sanitizedCategory: AdminCategory;
  sanitizedModules: Record<AdminModuleKey, boolean>;
  sanitizedGranularPermissions: AdminGranularPermissions;
  canDelete?: boolean;
  reasons?: string[];
}

export async function validateAuthorityActionOnServer(payload: {
  action: 'create' | 'update' | 'toggle_active' | 'revoke' | 'delete_institutional';
  targetUid: string;
  accountNature: AdminAccountNature;
  adminCategory: AdminCategory;
  isActive: boolean;
  modules?: Partial<Record<AdminModuleKey, boolean>>;
  granularPermissions?: Partial<AdminGranularPermissions>;
}): Promise<ServerAuthorityValidationResult> {
  const token = await getTokenOrThrow();
  const res = await fetch('/api/admin/authorities/validate-config', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });

  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    ok?: boolean;
    sanitizedCategory?: AdminCategory;
    sanitizedModules?: Record<AdminModuleKey, boolean>;
    sanitizedGranularPermissions?: AdminGranularPermissions;
    canDelete?: boolean;
    reasons?: string[];
  };

  if (!res.ok) {
    throw new Error(
      data.error || 'El servidor rechazó la configuración administrativa solicitada.',
    );
  }

  return {
    ok: Boolean(data.ok),
    sanitizedCategory: data.sanitizedCategory || payload.adminCategory,
    sanitizedModules:
      data.sanitizedModules ||
      sanitizeModulesForCategory(payload.adminCategory, payload.modules),
    sanitizedGranularPermissions:
      data.sanitizedGranularPermissions ||
      sanitizeGranularForCategory(
        payload.adminCategory,
        payload.granularPermissions,
        sanitizeModulesForCategory(payload.adminCategory, payload.modules),
      ),
    canDelete: data.canDelete,
    reasons: data.reasons,
  };
}

export interface CreateAuthorityAdminInput {
  accountNature: AdminAccountNature;
  adminCategory: AdminCategory;
  // Institucional (sin titular)
  institutionalUid?: string;
  institutionalEmail?: string;
  institutionalName?: string;
  institutionalIdentifier?: string;
  description?: string;
  administrativeRole?: string;
  associatedEntityName?: string;
  operatorName?: string;
  operatorEmail?: string;
  // Con titular (vinculada a /users)
  linkedUser?: UserAccountRecord | null;
  assignmentJustification?: string;
  // Estado y permisos
  isActive: boolean;
  modules: Partial<Record<AdminModuleKey, boolean>>;
  granularPermissions: Partial<AdminGranularPermissions>;
  actorUid: string;
  actorEmail: string;
}

export async function createAuthorityAdminAccount(
  input: CreateAuthorityAdminInput,
): Promise<AdminRegistryRecord> {
  if (!isCategoryCompatibleWithNature(input.accountNature, input.adminCategory)) {
    throw new Error(
      `Combinación incompatible: la categoría "${ADMIN_CATEGORY_METADATA[input.adminCategory].label}" no corresponde a "${ADMIN_NATURE_LABELS[input.accountNature]}".`,
    );
  }

  let targetUid = '';
  let targetEmail = '';
  let displayName = '';
  let institutionalIdentifier = '';
  let linkedUserUid = '';
  let linkedUsername = '';
  let operatorName = '';
  let operatorEmail = '';

  if (input.accountNature === 'institutional') {
    targetUid = (input.institutionalUid || '').trim();
    targetEmail = (input.institutionalEmail || '').trim().toLowerCase();
    displayName = sanitizeText(input.institutionalName || '', 120);
    institutionalIdentifier = sanitizeText(
      (input.institutionalIdentifier || '').toUpperCase().replace(/\s+/g, '-'),
      64,
    );
    operatorName = sanitizeText(
      input.operatorName?.trim() || displayName,
      120,
    );
    operatorEmail = (input.operatorEmail || targetEmail).trim().toLowerCase().slice(0, 254);

    if (!isValidEntityId(targetUid) || targetUid.length < 6) {
      throw new Error(
        'Indique un UID válido de Firebase Authentication para la cuenta institucional (letras, números, guion o guion bajo, mínimo 6 caracteres).',
      );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail)) {
      throw new Error('Indique un correo electrónico institucional válido.');
    }
    if (displayName.length < 2) {
      throw new Error('El nombre institucional de la cuenta es obligatorio.');
    }
    if (institutionalIdentifier.length < 2) {
      throw new Error('El identificador institucional único es obligatorio.');
    }

    // Proteger separación: una cuenta institucional sin titular no debe colisionar con una cuenta personal de /users
    const collidingUserSnap = await getDoc(doc(db, 'users', targetUid)).catch(() => null);
    if (collidingUserSnap && collidingUserSnap.exists()) {
      throw new Error(
        'El UID indicado ya corresponde a una cuenta personal registrada en /users. Para asignar privilegios a una persona existente utilice «Cuenta con titular», o use una credencial institucional separada.',
      );
    }
  } else {
    const linked = input.linkedUser;
    if (!linked || !isValidEntityId(linked.uid)) {
      throw new Error(
        'Debe seleccionar una cuenta personal existente desde el buscador de usuarios.',
      );
    }
    const freshUserSnap = await getDoc(doc(db, 'users', linked.uid));
    if (!freshUserSnap.exists()) {
      throw new Error('La cuenta personal seleccionada ya no existe en /users.');
    }
    const freshUser = freshUserSnap.data() as UserAccountRecord;
    targetUid = freshUser.uid;
    targetEmail = freshUser.email.trim().toLowerCase();
    displayName = sanitizeText(freshUser.displayName || freshUser.username, 120);
    linkedUserUid = freshUser.uid;
    linkedUsername = sanitizeText(freshUser.username || '', 40);
    operatorName = sanitizeText(freshUser.displayName || freshUser.username, 120);
    operatorEmail = targetEmail;
  }

  // Verificar que no exista ya en /admins y que el identificador institucional sea único
  const existingAdminsSnap = await getDocs(collection(db, 'admins'));
  const existingAdmins = existingAdminsSnap.docs.map(
    (d) => d.data() as AdminRegistryRecord,
  );
  if (existingAdmins.some((adm) => adm.uid === targetUid)) {
    throw new Error(
      `La cuenta con UID "${targetUid}" ya existe en el registro administrativo. Edítela desde el catálogo correspondiente.`,
    );
  }
  if (
    input.accountNature === 'institutional' &&
    existingAdmins.some(
      (adm) =>
        (adm.institutionalIdentifier || '').trim().toUpperCase() ===
        institutionalIdentifier.toUpperCase(),
    )
  ) {
    throw new Error(
      `El identificador institucional "${institutionalIdentifier}" ya está asignado a otra cuenta administrativa.`,
    );
  }

  const sanitizedModules = sanitizeModulesForCategory(
    input.adminCategory,
    input.modules,
  );
  const sanitizedGranular = sanitizeGranularForCategory(
    input.adminCategory,
    input.granularPermissions,
    sanitizedModules,
  );

  const serverCheck = await validateAuthorityActionOnServer({
    action: 'create',
    targetUid,
    accountNature: input.accountNature,
    adminCategory: input.adminCategory,
    isActive: input.isActive,
    modules: sanitizedModules,
    granularPermissions: sanitizedGranular,
  });

  const cleanDescription = sanitizeText(input.description || '', 500);
  const cleanRole = sanitizeText(input.administrativeRole || '', 160);
  const cleanEntity = sanitizeText(input.associatedEntityName || '', 160);
  const cleanJustification = sanitizeText(input.assignmentJustification || '', 500);
  const categoryLabel = ADMIN_CATEGORY_METADATA[serverCheck.sanitizedCategory].label;

  const docPayload = {
    uid: targetUid,
    email: targetEmail.slice(0, 254),
    displayName,
    accountType: 'administrative_institutional' as const,
    accountNature: input.accountNature,
    adminCategory: serverCheck.sanitizedCategory,
    roleLevel: serverCheck.sanitizedCategory,
    ...(input.accountNature === 'institutional'
      ? {
          institutionalIdentifier,
          associatedEntityName: cleanEntity,
        }
      : {
          linkedUserUid,
          linkedUsername,
          assignmentJustification: cleanJustification,
        }),
    description: cleanDescription,
    administrativeRole: cleanRole,
    operatorName,
    operatorEmail,
    operatorRoleNote: cleanRole || categoryLabel,
    isActive: input.isActive,
    modules: serverCheck.sanitizedModules,
    granularPermissions: serverCheck.sanitizedGranularPermissions,
    grantedByUid: input.actorUid,
    grantedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const batch = writeBatch(db);
  batch.set(doc(db, 'admins', targetUid), docPayload);
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'create_admin_authority',
      module: 'authorities',
      targetCollection: 'admins',
      targetId: targetUid,
      summary: `Creación de ${ADMIN_NATURE_LABELS[input.accountNature]} "${displayName}" (${categoryLabel}${
        institutionalIdentifier ? ` · ID ${institutionalIdentifier}` : ''
      }${linkedUsername ? ` · Titular @${linkedUsername}` : ''}). Estado inicial: ${
        input.isActive ? 'Activa' : 'Inactiva'
      }.`,
    }),
  );

  try {
    await batch.commit();
    return {
      ...docPayload,
      grantedAt: null,
      updatedAt: null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `admins/${targetUid}`);
  }
}

export interface UpdateAuthorityExpedienteInput {
  target: AdminRegistryRecord;
  nextCategory: AdminCategory;
  displayName?: string;
  institutionalIdentifier?: string;
  description: string;
  administrativeRole: string;
  associatedEntityName?: string;
  assignmentJustification?: string;
  operatorName?: string;
  operatorEmail?: string;
  isActive: boolean;
  modules: Partial<Record<AdminModuleKey, boolean>>;
  granularPermissions: Partial<AdminGranularPermissions>;
  actorUid: string;
  actorEmail: string;
}

export async function updateAuthorityExpediente(
  input: UpdateAuthorityExpedienteInput,
): Promise<void> {
  const nature = inferAdminAccountNature(input.target);
  const targetUid = input.target.uid;

  if (!isCategoryCompatibleWithNature(nature, input.nextCategory)) {
    throw new Error(
      `La categoría "${ADMIN_CATEGORY_METADATA[input.nextCategory].label}" no es compatible con "${ADMIN_NATURE_LABELS[nature]}".`,
    );
  }

  const prevCategory = normalizeAdminCategoryValue(
    input.target.adminCategory,
    input.target.roleLevel,
  );
  if (
    targetUid === input.actorUid &&
    (input.nextCategory !== 'master_admin' || !input.isActive)
  ) {
    throw new Error(
      'Por seguridad institucional no puede degradar ni inhabilitar su propia cuenta de Administrador maestro en sesión.',
    );
  }

  let nextDisplayName = input.target.displayName;
  let nextInstitutionalId = input.target.institutionalIdentifier || '';

  if (nature === 'institutional') {
    nextDisplayName = sanitizeText(input.displayName || input.target.displayName, 120);
    if (nextDisplayName.length < 2) {
      throw new Error('El nombre institucional debe tener al menos 2 caracteres.');
    }
    nextInstitutionalId = sanitizeText(
      (input.institutionalIdentifier || input.target.institutionalIdentifier || '')
        .toUpperCase()
        .replace(/\s+/g, '-'),
      64,
    );
    if (nextInstitutionalId.length < 2) {
      throw new Error('El identificador institucional único es obligatorio.');
    }

    const allAdminsSnap = await getDocs(collection(db, 'admins'));
    const dupId = allAdminsSnap.docs.some((d) => {
      const adm = d.data() as AdminRegistryRecord;
      return (
        adm.uid !== targetUid &&
        (adm.institutionalIdentifier || '').trim().toUpperCase() ===
          nextInstitutionalId.toUpperCase()
      );
    });
    if (dupId) {
      throw new Error(
        `El identificador institucional "${nextInstitutionalId}" ya pertenece a otra cuenta.`,
      );
    }
  }

  const sanitizedModules = sanitizeModulesForCategory(
    input.nextCategory,
    input.modules,
  );
  const sanitizedGranular = sanitizeGranularForCategory(
    input.nextCategory,
    input.granularPermissions,
    sanitizedModules,
  );

  const serverCheck = await validateAuthorityActionOnServer({
    action: 'update',
    targetUid,
    accountNature: nature,
    adminCategory: input.nextCategory,
    isActive: input.isActive,
    modules: sanitizedModules,
    granularPermissions: sanitizedGranular,
  });

  const cleanDescription = sanitizeText(input.description, 500);
  const cleanRole = sanitizeText(input.administrativeRole, 160);
  const cleanEntity = sanitizeText(input.associatedEntityName || '', 160);
  const cleanJustification = sanitizeText(input.assignmentJustification || '', 500);

  const updateFields: Record<string, unknown> = {
    accountType: 'administrative_institutional',
    accountNature: nature,
    adminCategory: serverCheck.sanitizedCategory,
    roleLevel: serverCheck.sanitizedCategory,
    description: cleanDescription,
    administrativeRole: cleanRole,
    operatorRoleNote:
      cleanRole || ADMIN_CATEGORY_METADATA[serverCheck.sanitizedCategory].label,
    isActive: input.isActive,
    modules: serverCheck.sanitizedModules,
    granularPermissions: serverCheck.sanitizedGranularPermissions,
    grantedByUid: input.actorUid,
    updatedAt: serverTimestamp(),
  };

  if (nature === 'institutional') {
    updateFields.displayName = nextDisplayName;
    updateFields.institutionalIdentifier = nextInstitutionalId;
    updateFields.associatedEntityName = cleanEntity;
    if (input.operatorName !== undefined) {
      updateFields.operatorName = sanitizeText(input.operatorName || nextDisplayName, 120);
    }
    if (input.operatorEmail !== undefined && input.operatorEmail.trim()) {
      updateFields.operatorEmail = input.operatorEmail.trim().toLowerCase().slice(0, 254);
    }
  } else {
    updateFields.linkedUserUid = input.target.linkedUserUid || input.target.uid;
    updateFields.linkedUsername = input.target.linkedUsername || '';
    updateFields.assignmentJustification = cleanJustification;
  }

  const enabledModNames = (Object.entries(serverCheck.sanitizedModules) as [AdminModuleKey, boolean][])
    .filter(([, allowed]) => allowed)
    .map(([k]) => k);

  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'admins', targetUid), updateFields);
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'update_admin_authority',
      module: 'authorities',
      targetCollection: 'admins',
      targetId: targetUid,
      summary: `Expediente actualizado para "${nextDisplayName}" (${
        prevCategory !== serverCheck.sanitizedCategory
          ? `categoría ${ADMIN_CATEGORY_METADATA[prevCategory].label} -> ${ADMIN_CATEGORY_METADATA[serverCheck.sanitizedCategory].label}`
          : ADMIN_CATEGORY_METADATA[serverCheck.sanitizedCategory].label
      }). Estado: ${input.isActive ? 'Activa' : 'Inactiva'}. Módulos (${enabledModNames.length}): ${
        enabledModNames.join(', ') || 'ninguno'
      }.`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `admins/${targetUid}`);
  }
}

export async function toggleAuthorityOperationalState(input: {
  target: AdminRegistryRecord;
  nextIsActive: boolean;
  reason?: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const nature = inferAdminAccountNature(input.target);
  const category = normalizeAdminCategoryValue(
    input.target.adminCategory,
    input.target.roleLevel,
  );
  const targetUid = input.target.uid;

  if (!input.nextIsActive && targetUid === input.actorUid) {
    throw new Error('No puede inhabilitar su propia cuenta administrativa en sesión.');
  }

  const preservedModules = sanitizeModulesForCategory(category, input.target.modules);
  const preservedGranular = sanitizeGranularForCategory(
    category,
    input.target.granularPermissions,
    preservedModules,
  );

  await validateAuthorityActionOnServer({
    action: 'toggle_active',
    targetUid,
    accountNature: nature,
    adminCategory: category,
    isActive: input.nextIsActive,
    modules: preservedModules,
    granularPermissions: preservedGranular,
  });

  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const batch = writeBatch(db);
  batch.update(doc(db, 'admins', targetUid), {
    isActive: input.nextIsActive,
    accountNature: nature,
    adminCategory: category,
    roleLevel: category,
    modules: preservedModules,
    granularPermissions: preservedGranular,
    updatedAt: serverTimestamp(),
  });
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: input.nextIsActive ? 'enable_admin_authority' : 'disable_admin_authority',
      module: 'authorities',
      targetCollection: 'admins',
      targetId: targetUid,
      summary: `${
        input.nextIsActive ? 'Reactivación' : 'Inhabilitación'
      } operativa de la cuenta administrativa "${input.target.displayName}" (${ADMIN_CATEGORY_METADATA[category].label}) preservando configuración de permisos.${
        input.reason?.trim() ? ` Motivo: ${sanitizeText(input.reason, 180)}` : ''
      }`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `admins/${targetUid}`);
  }
}

export async function revokeAdministrativeCondition(input: {
  target: AdminRegistryRecord;
  reason?: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const nature = inferAdminAccountNature(input.target);
  const category = normalizeAdminCategoryValue(
    input.target.adminCategory,
    input.target.roleLevel,
  );
  const targetUid = input.target.uid;

  if (targetUid === input.actorUid) {
    throw new Error(
      'No puede retirar la condición administrativa de su propia cuenta en sesión.',
    );
  }

  await validateAuthorityActionOnServer({
    action: 'revoke',
    targetUid,
    accountNature: nature,
    adminCategory: category,
    isActive: input.target.isActive,
  });

  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'admins', targetUid));
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'revoke_admin_condition',
      module: 'authorities',
      targetCollection: 'admins',
      targetId: targetUid,
      summary: `Condición administrativa retirada para "${input.target.displayName}" (${ADMIN_CATEGORY_METADATA[category].label})${
        nature === 'personal_holder'
          ? ' conservando íntegra su cuenta personal en /users.'
          : '.'
      }${input.reason?.trim() ? ` Motivo: ${sanitizeText(input.reason, 180)}` : ''}`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${targetUid}`);
  }
}

export interface InstitutionalDeletionSafetyCheck {
  canDelete: boolean;
  reasons: string[];
  dependencyCounts: {
    documents: number;
    documentServices: number;
    calls: number;
    applications: number;
    laws: number;
    news: number;
    communications: number;
    auditLogs: number;
  };
}

export async function checkInstitutionalAccountDeletionSafety(
  target: AdminRegistryRecord,
  allAdmins: AdminRegistryRecord[],
  actorUid: string,
): Promise<InstitutionalDeletionSafetyCheck> {
  const nature = inferAdminAccountNature(target);
  const category = normalizeAdminCategoryValue(target.adminCategory, target.roleLevel);
  const reasons: string[] = [];

  if (nature !== 'institutional') {
    reasons.push(
      'Las cuentas con titular personal no se eliminan desde Autoridades; utilice «Retirar condición administrativa» para revocar permisos sin afectar la cuenta personal.',
    );
  }

  if (target.uid === actorUid) {
    reasons.push('No puede eliminar su propia cuenta administrativa en sesión.');
  }

  if (category === 'master_admin' && target.isActive) {
    const otherActiveMasters = allAdmins.filter(
      (a) =>
        a.uid !== target.uid &&
        a.isActive &&
        normalizeAdminCategoryValue(a.adminCategory, a.roleLevel) === 'master_admin',
    );
    if (otherActiveMasters.length === 0) {
      reasons.push(
        'Es el único Administrador maestro activo; el sistema exige al menos uno vigente.',
      );
    }
  }

  const bootstrapSnap = await getDoc(doc(db, 'systemSetup', 'adminBootstrap')).catch(
    () => null,
  );
  if (bootstrapSnap && bootstrapSnap.exists()) {
    const bootstrapData = bootstrapSnap.data() as SystemAdminBootstrapRecord;
    if (bootstrapData.masterAdminUid === target.uid) {
      reasons.push(
        'La cuenta figura como titular maestro vigente en systemSetup/adminBootstrap.',
      );
    }
  }

  const [
    docsIssuedSnap,
    docsManagedSnap,
    docServicesCreatedSnap,
    callsSnap,
    appsSubmittedSnap,
    appsReviewedSnap,
    lawsSnap,
    newsSnap,
    commsSnap,
    logsActorSnap,
    logsTargetSnap,
  ] = await Promise.all([
    getDocs(query(collection(db, 'documents'), where('issuedByUid', '==', target.uid))),
    getDocs(
      query(collection(db, 'documents'), where('managedByAdminUid', '==', target.uid)),
    ),
    getDocs(
      query(collection(db, 'documentServices'), where('createdByUid', '==', target.uid)),
    ),
    getDocs(query(collection(db, 'calls'), where('createdByUid', '==', target.uid))),
    getDocs(
      query(collection(db, 'applications'), where('submittedByAdminUid', '==', target.uid)),
    ),
    getDocs(query(collection(db, 'applications'), where('reviewerUid', '==', target.uid))),
    getDocs(query(collection(db, 'lawsAndDecrees'), where('createdByUid', '==', target.uid))),
    getDocs(query(collection(db, 'newsArticles'), where('createdByUid', '==', target.uid))),
    getDocs(
      query(collection(db, 'communications'), where('createdByUid', '==', target.uid)),
    ),
    getDocs(query(collection(db, 'auditLogs'), where('actorUid', '==', target.uid))),
    getDocs(query(collection(db, 'auditLogs'), where('targetId', '==', target.uid))),
  ]);

  const documentsCount = docsIssuedSnap.size + docsManagedSnap.size;
  const documentServicesCount = docServicesCreatedSnap.size;
  const callsCount = callsSnap.size;
  const applicationsCount = appsSubmittedSnap.size + appsReviewedSnap.size;
  const lawsCount = lawsSnap.size;
  const newsCount = newsSnap.size;
  const communicationsCount = commsSnap.size;
  const auditLogsCount = logsActorSnap.size + logsTargetSnap.size;

  if (documentsCount > 0) {
    reasons.push(`participó en ${documentsCount} documento(s) oficiales emitidos`);
  }
  if (documentServicesCount > 0) {
    reasons.push(`creó ${documentServicesCount} servicio(s) documentales`);
  }
  if (callsCount > 0) {
    reasons.push(`creó ${callsCount} convocatoria(s) institucionales`);
  }
  if (applicationsCount > 0) {
    reasons.push(`intervino en ${applicationsCount} solicitud(es) o trámite(s)`);
  }
  if (lawsCount > 0 || newsCount > 0 || communicationsCount > 0) {
    reasons.push(
      `registra autoría en publicaciones o normas (${lawsCount} leyes, ${newsCount} artículos, ${communicationsCount} comunicados)`,
    );
  }
  if (auditLogsCount > 0) {
    reasons.push(
      `posee ${auditLogsCount} asiento(s) en la bitácora inmutable de auditoría`,
    );
  }

  return {
    canDelete: reasons.length === 0,
    reasons,
    dependencyCounts: {
      documents: documentsCount,
      documentServices: documentServicesCount,
      calls: callsCount,
      applications: applicationsCount,
      laws: lawsCount,
      news: newsCount,
      communications: communicationsCount,
      auditLogs: auditLogsCount,
    },
  };
}

export async function deleteInstitutionalAdminAccount(input: {
  target: AdminRegistryRecord;
  allAdmins: AdminRegistryRecord[];
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const nature = inferAdminAccountNature(input.target);
  const category = normalizeAdminCategoryValue(
    input.target.adminCategory,
    input.target.roleLevel,
  );
  const safety = await checkInstitutionalAccountDeletionSafety(
    input.target,
    input.allAdmins,
    input.actorUid,
  );

  if (!safety.canDelete) {
    throw new Error(
      `No se puede eliminar físicamente esta cuenta porque ${safety.reasons.join('; ')}. Utilice «Inhabilitar» o «Retirar condición administrativa» para preservar la trazabilidad histórica.`,
    );
  }

  const serverCheck = await validateAuthorityActionOnServer({
    action: 'delete_institutional',
    targetUid: input.target.uid,
    accountNature: nature,
    adminCategory: category,
    isActive: input.target.isActive,
  });

  if (serverCheck.canDelete === false) {
    throw new Error(
      (serverCheck.reasons && serverCheck.reasons.join(' ')) ||
        'El servidor bloqueó la eliminación por dependencias históricas o protección de cuenta maestra.',
    );
  }

  const logId = `log_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const batch = writeBatch(db);
  batch.delete(doc(db, 'admins', input.target.uid));
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditEntryPayload({
      logId,
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'delete_institutional_admin',
      module: 'authorities',
      targetCollection: 'admins',
      targetId: input.target.uid,
      summary: `Eliminación institucional segura de la cuenta sin historial "${input.target.displayName}" (${
        input.target.institutionalIdentifier || input.target.uid
      }).`,
    }),
  );

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `admins/${input.target.uid}`);
  }
}

export async function fetchAdminAccountAuditLogs(
  targetUid: string,
): Promise<AuditLogRecord[]> {
  const logs = await fetchAuditLogs();
  return logs.filter(
    (log) =>
      log.targetId === targetUid ||
      log.actorUid === targetUid ||
      log.operatorId === targetUid,
  );
}
