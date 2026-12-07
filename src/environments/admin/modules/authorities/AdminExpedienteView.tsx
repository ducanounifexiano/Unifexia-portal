import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  History,
  Lock,
  Power,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserMinus,
} from 'lucide-react';
import { ConfirmDialog } from '../../../../components/ui/ConfirmDialog';
import {
  ADMIN_CATEGORY_METADATA,
  ADMIN_NATURE_ALLOWED_CATEGORIES,
  ADMIN_NATURE_LABELS,
  DELEGATABLE_ADMIN_MODULES,
  countEnabledGranularPermissions,
  countEnabledModules,
  createEmptyAdminGranularPermissions,
  createFullAdminGranularPermissions,
  createFullAdminModulesMap,
  inferAdminAccountNature,
  normalizeAdminCategoryValue,
  sanitizeGranularForCategory,
  sanitizeModulesForCategory,
} from '../../../../lib/authoritiesDomain';
import {
  checkInstitutionalAccountDeletionSafety,
  deleteInstitutionalAdminAccount,
  fetchAdminAccountAuditLogs,
  revokeAdministrativeCondition,
  toggleAuthorityOperationalState,
  updateAuthorityExpediente,
  type InstitutionalDeletionSafetyCheck,
} from '../../../../lib/firebase/services/authoritiesAdminService';
import type {
  AdminCategory,
  AdminGranularPermissionKey,
  AdminGranularPermissions,
  AdminModuleKey,
  AdminRegistryRecord,
  AuditLogRecord,
  UserAccountRecord,
} from '../../../../types/portal';

interface AdminExpedienteViewProps {
  target: AdminRegistryRecord;
  allAdmins: AdminRegistryRecord[];
  allUsers: UserAccountRecord[];
  actorUid: string;
  actorEmail: string;
  onBack: () => void;
  onMutated: (message: string, deletedOrRevoked?: boolean) => Promise<void>;
}

function formatAuditDate(ts: AuditLogRecord['createdAt']): string {
  if (!ts || typeof ts.toDate !== 'function') return 'Reciente';
  return ts.toDate().toLocaleString('es-ES', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function AdminExpedienteView({
  target,
  allAdmins,
  allUsers,
  actorUid,
  actorEmail,
  onBack,
  onMutated,
}: AdminExpedienteViewProps) {
  const nature = inferAdminAccountNature(target);
  const initialCategory = normalizeAdminCategoryValue(
    target.adminCategory,
    target.roleLevel,
  );
  const isSelf = target.uid === actorUid;

  const [nextCategory, setNextCategory] = useState<AdminCategory>(initialCategory);
  const [displayName, setDisplayName] = useState(target.displayName || '');
  const [institutionalIdentifier, setInstitutionalIdentifier] = useState(
    target.institutionalIdentifier || '',
  );
  const [associatedEntityName, setAssociatedEntityName] = useState(
    target.associatedEntityName || '',
  );
  const [administrativeRole, setAdministrativeRole] = useState(
    target.administrativeRole || target.operatorRoleNote || '',
  );
  const [description, setDescription] = useState(target.description || '');
  const [assignmentJustification, setAssignmentJustification] = useState(
    target.assignmentJustification || '',
  );
  const [operatorName, setOperatorName] = useState(target.operatorName || '');
  const [operatorEmail, setOperatorEmail] = useState(target.operatorEmail || '');

  const [modules, setModules] = useState<Record<AdminModuleKey, boolean>>(() =>
    sanitizeModulesForCategory(initialCategory, target.modules),
  );
  const [granularPermissions, setGranularPermissions] = useState<AdminGranularPermissions>(
    () => {
      const cleanMods = sanitizeModulesForCategory(initialCategory, target.modules);
      const base = sanitizeGranularForCategory(
        initialCategory,
        target.granularPermissions,
        cleanMods,
      );
      const rawG = target.granularPermissions as Record<string, unknown> | undefined;
      if (initialCategory !== 'master_admin') {
        if (cleanMods.newspaper) {
          if (rawG?.editNewspaperArticles === undefined) base.editNewspaperArticles = true;
          if (rawG?.reviewApproveNewspaper === undefined) base.reviewApproveNewspaper = true;
          if (rawG?.publishScheduleNewspaper === undefined) base.publishScheduleNewspaper = true;
          if (rawG?.manageNewspaperCatalog === undefined) base.manageNewspaperCatalog = true;
          if (rawG?.manageNewspaperFrontpage === undefined) base.manageNewspaperFrontpage = true;
        }
        if (cleanMods.communications) {
          if (rawG?.editCommunications === undefined) base.editCommunications = true;
          if (rawG?.reviewApproveCommunications === undefined) base.reviewApproveCommunications = true;
          if (rawG?.publishScheduleCommunications === undefined) base.publishScheduleCommunications = true;
          if (rawG?.manageCommunicationAudiences === undefined) base.manageCommunicationAudiences = true;
          if (rawG?.manageCommunicationCatalog === undefined) base.manageCommunicationCatalog = true;
        }
      }
      return base;
    },
  );
  const [honorificExceptionalPerms, setHonorificExceptionalPerms] = useState<boolean>(
    () =>
      initialCategory === 'honorific_admin' &&
      (countEnabledModules(target.modules, initialCategory) > 0 ||
        countEnabledGranularPermissions(
          target.granularPermissions,
          target.modules,
          initialCategory,
        ) > 0),
  );

  const [stateReason, setStateReason] = useState('');
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [safetyCheck, setSafetyCheck] =
    useState<InstitutionalDeletionSafetyCheck | null>(null);
  const [checkingSafety, setCheckingSafety] = useState(false);

  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [confirmMode, setConfirmMode] = useState<
    null | 'toggle_active' | 'revoke' | 'delete_institutional'
  >(null);

  const allowedCategories = ADMIN_NATURE_ALLOWED_CATEGORIES[nature];
  const linkedPersonalUser = useMemo(() => {
    if (nature !== 'personal_holder') return null;
    const lookupUid = target.linkedUserUid || target.uid;
    return allUsers.find((u) => u.uid === lookupUid) || null;
  }, [allUsers, nature, target.linkedUserUid, target.uid]);

  const loadAuxData = useCallback(async () => {
    setLoadingLogs(true);
    try {
      const logs = await fetchAdminAccountAuditLogs(target.uid);
      setAuditLogs(logs);
    } catch {
      setAuditLogs([]);
    } finally {
      setLoadingLogs(false);
    }

    if (nature === 'institutional') {
      setCheckingSafety(true);
      try {
        const safety = await checkInstitutionalAccountDeletionSafety(
          target,
          allAdmins,
          actorUid,
        );
        setSafetyCheck(safety);
      } catch {
        setSafetyCheck(null);
      } finally {
        setCheckingSafety(false);
      }
    }
  }, [actorUid, allAdmins, nature, target]);

  useEffect(() => {
    void loadAuxData();
  }, [loadAuxData]);

  const effectiveModules = useMemo(() => {
    if (nextCategory === 'honorific_admin' && !honorificExceptionalPerms) {
      return createFullAdminModulesMap(false);
    }
    return sanitizeModulesForCategory(nextCategory, modules);
  }, [honorificExceptionalPerms, modules, nextCategory]);

  const effectiveGranular = useMemo(() => {
    if (nextCategory === 'honorific_admin' && !honorificExceptionalPerms) {
      return createEmptyAdminGranularPermissions();
    }
    return sanitizeGranularForCategory(nextCategory, granularPermissions, effectiveModules);
  }, [effectiveModules, granularPermissions, honorificExceptionalPerms, nextCategory]);

  const handleCategoryChange = (cat: AdminCategory) => {
    if (!allowedCategories.includes(cat)) return;
    if (isSelf && cat !== 'master_admin') return;
    setNextCategory(cat);
    if (cat === 'master_admin') {
      setModules(createFullAdminModulesMap(true));
      setGranularPermissions(createFullAdminGranularPermissions(true));
    } else if (cat === 'honorific_admin') {
      setHonorificExceptionalPerms(false);
      setModules(createFullAdminModulesMap(false));
      setGranularPermissions(createEmptyAdminGranularPermissions());
    } else {
      const nextMods = sanitizeModulesForCategory(cat, modules);
      setModules(nextMods);
      setGranularPermissions((prev) =>
        sanitizeGranularForCategory(cat, prev, nextMods),
      );
    }
  };

  const toggleModule = (modKey: AdminModuleKey) => {
    if (nextCategory === 'master_admin') return;
    setModules((prev) => {
      const nextMods = sanitizeModulesForCategory(nextCategory, {
        ...prev,
        [modKey]: !prev[modKey],
      });
      setGranularPermissions((gPrev) =>
        sanitizeGranularForCategory(nextCategory, gPrev, nextMods),
      );
      return nextMods;
    });
  };

  const toggleGranular = (gKey: AdminGranularPermissionKey) => {
    if (nextCategory === 'master_admin') return;
    setGranularPermissions((prev) =>
      sanitizeGranularForCategory(
        nextCategory,
        { ...prev, [gKey]: !prev[gKey] },
        effectiveModules,
      ),
    );
  };

  const handleSaveExpediente = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('save');
    setFeedback(null);
    try {
      await updateAuthorityExpediente({
        target,
        nextCategory,
        displayName: nature === 'institutional' ? displayName : undefined,
        institutionalIdentifier:
          nature === 'institutional' ? institutionalIdentifier : undefined,
        description,
        administrativeRole,
        associatedEntityName:
          nature === 'institutional' ? associatedEntityName : undefined,
        assignmentJustification:
          nature === 'personal_holder' ? assignmentJustification : undefined,
        operatorName: nature === 'institutional' ? operatorName : undefined,
        operatorEmail: nature === 'institutional' ? operatorEmail : undefined,
        isActive: target.isActive,
        modules: effectiveModules,
        granularPermissions: effectiveGranular,
        actorUid,
        actorEmail,
      });
      await onMutated(
        `Expediente administrativo de "${displayName || target.displayName}" actualizado correctamente.`,
        false,
      );
      setFeedback({
        type: 'ok',
        text: 'Expediente administrativo y permisos actualizados en Firestore.',
      });
      await loadAuxData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible actualizar el expediente.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmToggleState = async () => {
    setBusyAction('toggle');
    setFeedback(null);
    try {
      const nextIsActive = !target.isActive;
      await toggleAuthorityOperationalState({
        target,
        nextIsActive,
        reason: stateReason,
        actorUid,
        actorEmail,
      });
      setConfirmMode(null);
      setStateReason('');
      await onMutated(
        nextIsActive
          ? `Cuenta "${target.displayName}" reactivada conservando su configuración previa.`
          : `Cuenta "${target.displayName}" inhabilitada operativamente conservando su configuración previa.`,
        false,
      );
      setFeedback({
        type: 'ok',
        text: nextIsActive
          ? 'Cuenta reactivada.'
          : 'Cuenta inhabilitada (permisos y categoría preservados).',
      });
      await loadAuxData();
    } catch (err) {
      setConfirmMode(null);
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible cambiar el estado operativo.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmRevoke = async () => {
    setBusyAction('revoke');
    setFeedback(null);
    try {
      await revokeAdministrativeCondition({
        target,
        reason: stateReason,
        actorUid,
        actorEmail,
      });
      setConfirmMode(null);
      await onMutated(
        `Condición administrativa retirada para "${target.displayName}"${
          nature === 'personal_holder'
            ? '. Su cuenta personal en /users permanece intacta.'
            : '.'
        }`,
        true,
      );
    } catch (err) {
      setConfirmMode(null);
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible retirar la condición administrativa.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleConfirmDeleteInstitutional = async () => {
    setBusyAction('delete');
    setFeedback(null);
    try {
      await deleteInstitutionalAdminAccount({
        target,
        allAdmins,
        actorUid,
        actorEmail,
      });
      setConfirmMode(null);
      await onMutated(
        `Cuenta institucional "${target.displayName}" eliminada tras verificar ausencia de dependencias históricas.`,
        true,
      );
    } catch (err) {
      setConfirmMode(null);
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible eliminar la cuenta institucional.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const modCount = countEnabledModules(effectiveModules, nextCategory);
  const granularCount = countEnabledGranularPermissions(
    effectiveGranular,
    effectiveModules,
    nextCategory,
  );

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
            <span>{ADMIN_NATURE_LABELS[nature]}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-ink">
              {ADMIN_CATEGORY_METADATA[initialCategory].label}
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1.5 font-medium text-ink">
              <span
                className={`inline-block h-2 w-2 ${
                  target.isActive ? 'bg-green' : 'bg-danger'
                }`}
                aria-hidden="true"
              />
              {target.isActive ? 'Activa' : 'Inactiva'}
            </span>
          </div>
          <h4 className="font-serif text-2xl font-semibold text-ink mt-1 break-words">
            Expediente: {target.displayName}
          </h4>
          <p className="text-xs font-mono text-ink-muted break-all">
            UID {target.uid} · {target.email}
          </p>
        </div>

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted whitespace-nowrap"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Volver al catálogo</span>
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`border p-4 text-sm ${
            feedback.type === 'ok'
              ? 'border-accent/30 bg-surface-muted text-ink'
              : 'border-danger/40 bg-surface-muted text-danger'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <form onSubmit={handleSaveExpediente} className="space-y-6">
        {/* Sección 1 — Identificación */}
        <section className="border border-hairline bg-surface p-5 sm:p-6 space-y-4">
          <h5 className="font-serif text-xl font-semibold text-ink border-b border-hairline pb-2">
            1. Identificación administrativa
          </h5>

          {nature === 'institutional' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  Nombre institucional *
                </label>
                <input
                  type="text"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  Identificador institucional único *
                </label>
                <input
                  type="text"
                  required
                  value={institutionalIdentifier}
                  onChange={(e) => setInstitutionalIdentifier(e.target.value)}
                  className="w-full border border-hairline bg-surface px-3 py-2 text-sm font-mono uppercase"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  Entidad u órgano asociado
                </label>
                <input
                  type="text"
                  value={associatedEntityName}
                  onChange={(e) => setAssociatedEntityName(e.target.value)}
                  className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  Rol administrativo
                </label>
                <input
                  type="text"
                  value={administrativeRole}
                  onChange={(e) => setAdministrativeRole(e.target.value)}
                  className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  Referencia operativa (bitácora)
                </label>
                <input
                  type="text"
                  value={operatorName}
                  onChange={(e) => setOperatorName(e.target.value)}
                  className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  Correo de contacto institucional
                </label>
                <input
                  type="email"
                  value={operatorEmail}
                  onChange={(e) => setOperatorEmail(e.target.value)}
                  className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-ink mb-1">
                  Descripción / finalidad
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                />
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  Rol administrativo asignado
                </label>
                <input
                  type="text"
                  value={administrativeRole}
                  onChange={(e) => setAdministrativeRole(e.target.value)}
                  className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  Justificación u observación de asignación
                </label>
                <input
                  type="text"
                  value={assignmentJustification}
                  onChange={(e) => setAssignmentJustification(e.target.value)}
                  className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-ink mb-1">
                  Descripción de responsabilidad
                </label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                />
              </div>
            </div>
          )}
        </section>

        {/* Sección 2 — Titularidad */}
        <section className="border border-hairline bg-surface p-5 sm:p-6 space-y-3">
          <h5 className="font-serif text-xl font-semibold text-ink border-b border-hairline pb-2">
            2. Titularidad vinculada
          </h5>
          {nature === 'institutional' ? (
            <p className="text-sm text-ink-muted">
              Cuenta institucional sin titular personal. No está vinculada a ningún expediente personal de <span className="font-mono">/users</span>.
            </p>
          ) : linkedPersonalUser ? (
            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs bg-surface-muted border border-hairline p-4">
              <div>
                <dt className="text-ink-muted">Titular personal (solo lectura)</dt>
                <dd className="font-semibold text-ink mt-0.5">
                  {linkedPersonalUser.displayName} (@{linkedPersonalUser.username})
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Estado ciudadano / institucional</dt>
                <dd className="text-ink mt-0.5">
                  {linkedPersonalUser.institutionalStatusLabel ||
                    linkedPersonalUser.accountCategory}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Cuenta vinculada</dt>
                <dd className="font-mono text-ink mt-0.5 break-all">
                  {linkedPersonalUser.uid} · {linkedPersonalUser.email}
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-xs text-ink-muted">
              Titular vinculado: UID <span className="font-mono">{target.linkedUserUid || target.uid}</span>{' '}
              {target.linkedUsername ? `(@${target.linkedUsername})` : ''}. Los datos personales se gestionan únicamente desde el ámbito de usuarios y estados institucionales.
            </p>
          )}
        </section>

        {/* Sección 3 — Módulos y permisos */}
        <section className="border border-hairline bg-surface p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
            <h5 className="font-serif text-xl font-semibold text-ink">
              3. Categoría, módulos y permisos granulares
            </h5>
            <span className="text-xs text-ink-muted tabular-nums">
              {modCount} módulos · {granularCount} permisos granulares
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {allowedCategories.map((catKey) => {
              const meta = ADMIN_CATEGORY_METADATA[catKey];
              const selected = nextCategory === catKey;
              const disabled = isSelf && catKey !== 'master_admin';
              return (
                <button
                  key={catKey}
                  type="button"
                  disabled={disabled}
                  onClick={() => handleCategoryChange(catKey)}
                  className={`p-3.5 text-left border transition-colors ${
                    selected
                      ? 'border-accent bg-accent-soft'
                      : 'border-hairline bg-surface hover:bg-surface-muted'
                  } ${disabled ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-sm text-ink">{meta.label}</span>
                    {selected && (
                      <Check className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
                    )}
                  </div>
                  <p className="mt-1 text-xs text-ink-muted">{meta.permissionPolicySummary}</p>
                </button>
              );
            })}
          </div>

          {nextCategory === 'master_admin' && (
            <div className="border border-accent/40 bg-accent-soft p-4 text-xs text-ink flex items-start gap-2.5">
              <ShieldCheck className="h-4 w-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                El Administrador maestro dispone de los 12 módulos y todos los permisos granulares de forma permanente, siendo la única categoría con acceso a <strong>Autoridades</strong> y <strong>Configuración y Ajustes</strong>.
              </span>
            </div>
          )}

          {nextCategory === 'honorific_admin' && (
            <div className="border border-gold-border bg-surface-muted p-4 space-y-2">
              <p className="text-xs text-ink">
                La categoría honorífica no incluye privilegios operativos por defecto.
              </p>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={honorificExceptionalPerms}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setHonorificExceptionalPerms(checked);
                    if (!checked) {
                      setModules(createFullAdminModulesMap(false));
                      setGranularPermissions(createEmptyAdminGranularPermissions());
                    }
                  }}
                />
                <span>Asignar permisos excepcionales expresamente</span>
              </label>
            </div>
          )}

          {nextCategory !== 'master_admin' &&
            (nextCategory !== 'honorific_admin' || honorificExceptionalPerms) && (
              <div className="space-y-3">
                <div className="border border-hairline bg-surface-muted px-3.5 py-2 text-xs text-ink-muted inline-flex items-center gap-2 w-full">
                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Autoridades y Configuración y Ajustes permanecen bloqueados para esta categoría.
                  </span>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {DELEGATABLE_ADMIN_MODULES.map((mod) => {
                    const enabled = Boolean(effectiveModules[mod.key]);
                    return (
                      <div
                        key={mod.key}
                        className={`border p-3.5 space-y-2 ${
                          enabled
                            ? 'border-accent/50 bg-accent-soft/40'
                            : 'border-hairline bg-surface'
                        }`}
                      >
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={enabled}
                            onChange={() => toggleModule(mod.key)}
                            className="mt-0.5"
                          />
                          <div>
                            <p className="text-sm font-medium text-ink">
                              <span className="font-mono text-xs text-ink-muted mr-1.5 tabular-nums">
                                {mod.order}
                              </span>
                              {mod.label}
                            </p>
                            <p className="text-xs text-ink-muted mt-0.5">
                              {mod.description}
                            </p>
                          </div>
                        </label>

                        {mod.granularPermissions.length > 0 && (
                          <div className="pl-6 pt-2 border-t border-hairline space-y-1.5">
                            {mod.granularPermissions.map((gp) => {
                              const parentEnabled =
                                gp.key === 'approveDocuments'
                                  ? effectiveModules.documents || effectiveModules.applications
                                  : enabled;
                              return (
                                <label
                                  key={gp.key}
                                  className={`flex items-start gap-2 text-xs ${
                                    parentEnabled
                                      ? 'text-ink cursor-pointer'
                                      : 'text-ink-muted opacity-55 cursor-not-allowed'
                                  }`}
                                >
                                  <input
                                    type="checkbox"
                                    disabled={!parentEnabled}
                                    checked={Boolean(effectiveGranular[gp.key])}
                                    onChange={() => toggleGranular(gp.key)}
                                    className="mt-0.5"
                                  />
                                  <span>{gp.label}</span>
                                </label>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={busyAction !== null}
              className="px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
            >
              {busyAction === 'save'
                ? 'Guardando expediente...'
                : 'Guardar cambios del expediente'}
            </button>
          </div>
        </section>
      </form>

      {/* Sección 4 — Estado operativo */}
      <section className="border border-hairline bg-surface p-5 sm:p-6 space-y-4">
        <h5 className="font-serif text-xl font-semibold text-ink border-b border-hairline pb-2">
          4. Estado operativo
        </h5>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-medium text-ink">
              Estado actual:{' '}
              <span className={target.isActive ? 'text-green' : 'text-danger'}>
                {target.isActive ? 'Activa (con acceso)' : 'Inactiva (suspendida)'}
              </span>
            </p>
            <p className="text-xs text-ink-muted">
              Inhabilitar suspende el acceso administrativo conservando íntegros la categoría, los módulos y los permisos granulares configurados para una eventual reactivación.
            </p>
          </div>
          <button
            type="button"
            disabled={isSelf && target.isActive}
            onClick={() => setConfirmMode('toggle_active')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Power className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{target.isActive ? 'Inhabilitar cuenta' : 'Habilitar cuenta'}</span>
          </button>
        </div>

        <div>
          <label className="block text-xs text-ink-muted mb-1">
            Motivo operativo para bitácora (opcional)
          </label>
          <input
            type="text"
            value={stateReason}
            onChange={(e) => setStateReason(e.target.value)}
            placeholder="Ej. Cambio de gestión, suspensión temporal o revisión interna"
            className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
          />
        </div>
      </section>

      {/* Sección 5 — Administración de cuenta */}
      <section className="border border-hairline bg-surface p-5 sm:p-6 space-y-4">
        <h5 className="font-serif text-xl font-semibold text-ink border-b border-hairline pb-2">
          5. Administración de cuenta
        </h5>

        <div className="border border-hairline bg-surface-muted p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-ink">
              Retirar condición administrativa
            </p>
            <p className="text-xs text-ink-muted leading-relaxed">
              {nature === 'personal_holder'
                ? 'Revoca completamente los privilegios administrativos eliminando únicamente el registro administrativo. La cuenta personal en /users permanece intacta.'
                : 'Revoca la habilitación operativa de esta cuenta en el registro administrativo.'}
            </p>
          </div>
          <button
            type="button"
            disabled={isSelf}
            onClick={() => setConfirmMode('revoke')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-danger/40 bg-surface text-danger hover:bg-surface-muted disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retirar condición administrativa</span>
          </button>
        </div>

        {nature === 'institutional' && (
          <div className="border border-danger/30 bg-surface p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <p className="text-sm font-semibold text-ink">
                  Eliminar cuenta institucional (eliminación controlada)
                </p>
                <p className="text-xs text-ink-muted leading-relaxed">
                  Solo se permite cuando la cuenta no es el único Administrador maestro activo ni posee registros, documentos, convocatorias o asientos históricos vinculados.
                </p>
              </div>
              <button
                type="button"
                disabled={
                  isSelf || checkingSafety || !safetyCheck || !safetyCheck.canDelete
                }
                onClick={() => setConfirmMode('delete_institutional')}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-danger text-accent-ink hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Eliminar cuenta institucional</span>
              </button>
            </div>

            {checkingSafety && (
              <p className="text-xs text-ink-muted">
                Verificando dependencias históricas e historial de auditoría...
              </p>
            )}

            {safetyCheck && !safetyCheck.canDelete && (
              <div className="border border-hairline bg-surface-muted p-3 text-xs text-ink space-y-1.5">
                <p className="font-semibold inline-flex items-center gap-1.5 text-danger">
                  <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  Eliminación física bloqueada por integridad histórica:
                </p>
                <ul className="list-disc pl-5 space-y-0.5 text-ink-muted">
                  {safetyCheck.reasons.map((r, i) => (
                    <li key={i}>{r}</li>
                  ))}
                </ul>
                <p className="text-ink-muted pt-1">
                  Utilice «Inhabilitar cuenta» para conservar la trazabilidad institucional.
                </p>
              </div>
            )}

            {safetyCheck && safetyCheck.canDelete && (
              <div className="border border-hairline bg-green-soft p-3 text-xs text-green inline-flex items-center gap-2 w-full">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Verificación aprobada: sin dependencias operativas ni asientos históricos. Puede eliminarse de forma segura.
                </span>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Sección 6 — Bitácora de la cuenta */}
      <section className="border border-hairline bg-surface p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 border-b border-hairline pb-2">
          <History className="h-4 w-4 text-ink-muted" aria-hidden="true" />
          <h5 className="font-serif text-xl font-semibold text-ink">
            6. Trazabilidad en bitácora de auditoría
          </h5>
        </div>

        {loadingLogs ? (
          <p className="text-xs text-ink-muted">Cargando historial de auditoría...</p>
        ) : auditLogs.length === 0 ? (
          <p className="text-xs text-ink-muted">
            No existen eventos recientes en la bitácora relacionados con esta cuenta.
          </p>
        ) : (
          <div className="border border-hairline divide-y divide-hairline">
            {auditLogs.slice(0, 20).map((log) => (
              <div key={log.logId} className="p-3 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2 text-ink-muted tabular-nums">
                  <span className="font-mono font-medium text-ink">{log.action}</span>
                  <span>{formatAuditDate(log.createdAt)}</span>
                </div>
                <p className="text-ink break-words">{log.summary}</p>
                <p className="text-ink-muted">
                  Operador: {log.operatorName} ({log.operatorEmail || log.actorEmail})
                </p>
              </div>
            ))}
          </div>
        )}
      </section>

      <ConfirmDialog
        isOpen={confirmMode === 'toggle_active'}
        title={
          target.isActive
            ? 'Inhabilitar cuenta administrativa'
            : 'Reactivar cuenta administrativa'
        }
        description={
          target.isActive
            ? `¿Confirma inhabilitar a "${target.displayName}"? Se suspenderá su acceso al panel administrativo preservando su categoría, módulos y permisos granulares.`
            : `¿Confirma reactivar a "${target.displayName}" con su categoría y permisos configurados?`
        }
        confirmLabel={target.isActive ? 'Inhabilitar cuenta' : 'Reactivar cuenta'}
        isDanger={target.isActive}
        isBusy={busyAction === 'toggle'}
        onConfirm={() => void handleConfirmToggleState()}
        onCancel={() => setConfirmMode(null)}
      />

      <ConfirmDialog
        isOpen={confirmMode === 'revoke'}
        title="Retirar condición administrativa"
        description={
          nature === 'personal_holder'
            ? `¿Confirma retirar la condición administrativa de "${target.displayName}"? Su cuenta personal en /users permanecerá intacta.`
            : `¿Confirma retirar del registro administrativo la cuenta "${target.displayName}"?`
        }
        confirmLabel="Retirar condición"
        isDanger
        isBusy={busyAction === 'revoke'}
        onConfirm={() => void handleConfirmRevoke()}
        onCancel={() => setConfirmMode(null)}
      />

      <ConfirmDialog
        isOpen={confirmMode === 'delete_institutional'}
        title="Eliminar cuenta institucional"
        description={`¿Confirma eliminar definitivamente la cuenta institucional "${target.displayName}"? Esta acción solo se permite cuando no existen dependencias ni historial en bitácora.`}
        confirmLabel="Eliminar cuenta"
        isDanger
        isBusy={busyAction === 'delete'}
        onConfirm={() => void handleConfirmDeleteInstitutional()}
        onCancel={() => setConfirmMode(null)}
      />
    </div>
  );
}
