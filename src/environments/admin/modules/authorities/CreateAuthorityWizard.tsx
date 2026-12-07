import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  Lock,
  Search,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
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
  sanitizeGranularForCategory,
  sanitizeModulesForCategory,
} from '../../../../lib/authoritiesDomain';
import { createAuthorityAdminAccount } from '../../../../lib/firebase/services/authoritiesAdminService';
import type {
  AdminAccountNature,
  AdminCategory,
  AdminGranularPermissionKey,
  AdminGranularPermissions,
  AdminModuleKey,
  AdminRegistryRecord,
  UserAccountRecord,
} from '../../../../types/portal';

interface CreateAuthorityWizardProps {
  initialNature?: AdminAccountNature;
  allAdmins: AdminRegistryRecord[];
  allUsers: UserAccountRecord[];
  actorUid: string;
  actorEmail: string;
  onCancel: () => void;
  onCreated: (created: AdminRegistryRecord) => void;
  onOpenExistingAdmin: (admin: AdminRegistryRecord) => void;
}

type WizardStep = 1 | 2 | 3 | 4;

const STEP_LABELS: Record<WizardStep, string> = {
  1: '1. Clasificación',
  2: '2. Identificación',
  3: '3. Módulos y permisos',
  4: '4. Confirmación',
};

export function CreateAuthorityWizard({
  initialNature = 'institutional',
  allAdmins,
  allUsers,
  actorUid,
  actorEmail,
  onCancel,
  onCreated,
  onOpenExistingAdmin,
}: CreateAuthorityWizardProps) {
  const [step, setStep] = useState<WizardStep>(1);
  const [accountNature, setAccountNature] = useState<AdminAccountNature>(initialNature);
  const [adminCategory, setAdminCategory] = useState<AdminCategory>(
    ADMIN_NATURE_ALLOWED_CATEGORIES[initialNature][0],
  );

  // Paso 2 — Cuenta institucional (sin titular personal)
  const [institutionalName, setInstitutionalName] = useState('');
  const [institutionalIdentifier, setInstitutionalIdentifier] = useState('');
  const [institutionalUid, setInstitutionalUid] = useState('');
  const [institutionalEmail, setInstitutionalEmail] = useState('');
  const [associatedEntityName, setAssociatedEntityName] = useState('');
  const [administrativeRole, setAdministrativeRole] = useState('');
  const [description, setDescription] = useState('');

  // Paso 2 — Cuenta con titular (/users)
  const [userSearch, setUserSearch] = useState('');
  const [selectedUser, setSelectedUser] = useState<UserAccountRecord | null>(null);
  const [assignmentJustification, setAssignmentJustification] = useState('');

  // Paso 3 — Estado y permisos
  const [isActive, setIsActive] = useState(true);
  const [honorificExceptionalPerms, setHonorificExceptionalPerms] = useState(false);
  const [modules, setModules] = useState<Record<AdminModuleKey, boolean>>(
    createFullAdminModulesMap(false),
  );
  const [granularPermissions, setGranularPermissions] = useState<AdminGranularPermissions>(
    createEmptyAdminGranularPermissions(),
  );

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const adminByUid = useMemo(() => {
    const map = new Map<string, AdminRegistryRecord>();
    for (const adm of allAdmins) {
      map.set(adm.uid, adm);
    }
    return map;
  }, [allAdmins]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const list = q
      ? allUsers.filter(
          (u) =>
            u.displayName.toLowerCase().includes(q) ||
            u.username.toLowerCase().includes(q) ||
            u.email.toLowerCase().includes(q) ||
            u.uid.toLowerCase().includes(q),
        )
      : allUsers;
    return list.slice(0, 25);
  }, [allUsers, userSearch]);

  const allowedCategories = ADMIN_NATURE_ALLOWED_CATEGORIES[accountNature];

  const handleSelectNature = (nextNature: AdminAccountNature) => {
    setAccountNature(nextNature);
    const allowed = ADMIN_NATURE_ALLOWED_CATEGORIES[nextNature];
    const nextCat = allowed[0];
    setAdminCategory(nextCat);
    setErrorMsg(null);
    if (nextCat === 'master_admin') {
      setModules(createFullAdminModulesMap(true));
      setGranularPermissions(createFullAdminGranularPermissions(true));
    } else {
      setModules(createFullAdminModulesMap(false));
      setGranularPermissions(createEmptyAdminGranularPermissions());
      setHonorificExceptionalPerms(false);
    }
  };

  const handleSelectCategory = (nextCat: AdminCategory) => {
    if (!allowedCategories.includes(nextCat)) return;
    setAdminCategory(nextCat);
    setErrorMsg(null);
    if (nextCat === 'master_admin') {
      setModules(createFullAdminModulesMap(true));
      setGranularPermissions(createFullAdminGranularPermissions(true));
    } else {
      setModules((prev) => sanitizeModulesForCategory(nextCat, prev));
      setGranularPermissions((prev) =>
        sanitizeGranularForCategory(
          nextCat,
          prev,
          sanitizeModulesForCategory(nextCat, modules),
        ),
      );
      if (nextCat === 'honorific_admin') {
        setHonorificExceptionalPerms(false);
        setModules(createFullAdminModulesMap(false));
        setGranularPermissions(createEmptyAdminGranularPermissions());
      }
    }
  };

  const toggleModule = (modKey: AdminModuleKey) => {
    if (adminCategory === 'master_admin') return;
    setModules((prev) => {
      const next = sanitizeModulesForCategory(adminCategory, {
        ...prev,
        [modKey]: !prev[modKey],
      });
      setGranularPermissions((gPrev) =>
        sanitizeGranularForCategory(adminCategory, gPrev, next),
      );
      return next;
    });
  };

  const toggleGranular = (gKey: AdminGranularPermissionKey) => {
    if (adminCategory === 'master_admin') return;
    setGranularPermissions((prev) =>
      sanitizeGranularForCategory(
        adminCategory,
        { ...prev, [gKey]: !prev[gKey] },
        effectiveModules,
      ),
    );
  };

  const effectiveModules = useMemo(() => {
    if (adminCategory === 'honorific_admin' && !honorificExceptionalPerms) {
      return createFullAdminModulesMap(false);
    }
    return sanitizeModulesForCategory(adminCategory, modules);
  }, [adminCategory, honorificExceptionalPerms, modules]);

  const effectiveGranular = useMemo(() => {
    if (adminCategory === 'honorific_admin' && !honorificExceptionalPerms) {
      return createEmptyAdminGranularPermissions();
    }
    return sanitizeGranularForCategory(adminCategory, granularPermissions, effectiveModules);
  }, [adminCategory, honorificExceptionalPerms, granularPermissions, effectiveModules]);

  const validateStep = (targetStep: WizardStep): string | null => {
    if (targetStep === 2) {
      if (accountNature === 'institutional') {
        if (institutionalName.trim().length < 2) {
          return 'El nombre institucional de la cuenta es obligatorio (mínimo 2 caracteres).';
        }
        if (institutionalIdentifier.trim().length < 2) {
          return 'El identificador institucional único es obligatorio.';
        }
        if (!/^[a-zA-Z0-9_-]{6,128}$/.test(institutionalUid.trim())) {
          return 'Indique un UID de Firebase Authentication válido (6 a 128 caracteres alfanuméricos, guiones o guion bajo).';
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(institutionalEmail.trim())) {
          return 'Indique un correo electrónico institucional con formato válido.';
        }
      } else if (!selectedUser) {
        return 'Debe seleccionar una cuenta personal existente en /users para vincular la titularidad.';
      } else if (adminByUid.has(selectedUser.uid)) {
        return 'La cuenta personal seleccionada ya cuenta con un registro administrativo activo o inactivo.';
      }
    }
    return null;
  };

  const handleNext = () => {
    const err = validateStep(step);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setErrorMsg(null);
    setStep((prev) => (prev < 4 ? ((prev + 1) as WizardStep) : prev));
  };

  const handleSubmit = async () => {
    const err = validateStep(2);
    if (err) {
      setErrorMsg(err);
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      const created = await createAuthorityAdminAccount({
        accountNature,
        adminCategory,
        institutionalUid: institutionalUid.trim(),
        institutionalEmail: institutionalEmail.trim(),
        institutionalName: institutionalName.trim(),
        institutionalIdentifier: institutionalIdentifier.trim(),
        description: description.trim(),
        administrativeRole: administrativeRole.trim(),
        associatedEntityName: associatedEntityName.trim(),
        linkedUser: selectedUser,
        assignmentJustification: assignmentJustification.trim(),
        isActive,
        modules: effectiveModules,
        granularPermissions: effectiveGranular,
        actorUid,
        actorEmail,
      });
      onCreated(created);
    } catch (errCreate) {
      setErrorMsg(
        errCreate instanceof Error
          ? errCreate.message
          : 'No fue posible crear la cuenta administrativa.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const enabledModulesCount = countEnabledModules(effectiveModules, adminCategory);
  const enabledGranularCount = countEnabledGranularPermissions(
    effectiveGranular,
    effectiveModules,
    adminCategory,
  );

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
        <div>
          <p className="text-xs uppercase tracking-[0.14em] text-ink-muted">
            Asistente de alta administrativa
          </p>
          <h4 className="font-serif text-2xl font-semibold text-ink">
            Crear autoridad administrativa
          </h4>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted whitespace-nowrap"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Volver a Autoridades</span>
        </button>
      </div>

      {/* Stepper */}
      <nav aria-label="Pasos del asistente" className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {([1, 2, 3, 4] as WizardStep[]).map((s) => {
          const isCurrent = step === s;
          const isDone = step > s;
          return (
            <button
              key={s}
              type="button"
              disabled={s > step}
              onClick={() => {
                if (s < step) {
                  setErrorMsg(null);
                  setStep(s);
                }
              }}
              className={`px-3 py-2.5 text-left text-xs border transition-colors tabular-nums ${
                isCurrent
                  ? 'border-accent bg-accent text-accent-ink font-semibold'
                  : isDone
                    ? 'border-hairline bg-surface text-ink hover:bg-surface-muted'
                    : 'border-hairline bg-surface-muted text-ink-muted opacity-70 cursor-not-allowed'
              }`}
            >
              {STEP_LABELS[s]}
            </button>
          );
        })}
      </nav>

      {errorMsg && (
        <div
          role="alert"
          className="border border-danger/40 bg-surface-muted p-4 text-sm text-danger flex items-start gap-2.5"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="min-w-0 break-words">{errorMsg}</span>
        </div>
      )}

      {/* STEP 1 */}
      {step === 1 && (
        <div className="space-y-6 border border-hairline bg-surface p-5 sm:p-6">
          <div>
            <h5 className="font-serif text-xl font-semibold text-ink">
              Paso 1 · Clasificación administrativa (Matriz 2 × 2)
            </h5>
            <p className="mt-1 text-sm text-ink-muted">
              Seleccione primero la naturaleza de la cuenta y luego una categoría oficial compatible. El sistema impide asignaciones cruzadas.
            </p>
          </div>

          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
              Naturaleza de la cuenta administrativa
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {(
                [
                  {
                    key: 'institutional' as AdminAccountNature,
                    icon: Building2,
                    title: 'Cuenta institucional',
                    subtitle: 'Sin titular personal · Operación orgánica o técnica',
                    detail:
                      'Permite únicamente las categorías Administrador maestro o Administrador técnico. No contiene datos personales ni perfil ciudadano.',
                  },
                  {
                    key: 'personal_holder' as AdminAccountNature,
                    icon: UserCheck,
                    title: 'Cuenta con titular',
                    subtitle: 'Vinculada a una cuenta personal existente en /users',
                    detail:
                      'Permite únicamente las categorías Administrador gubernamental o Administrador honorífico. Se asocia sin duplicar datos personales.',
                  },
                ] as const
              ).map((item) => {
                const Icon = item.icon;
                const selected = accountNature === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectNature(item.key)}
                    className={`p-4 text-left border transition-colors ${
                      selected
                        ? 'border-accent bg-accent-soft'
                        : 'border-hairline bg-surface hover:bg-surface-muted'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 font-serif text-lg font-semibold text-ink">
                        <Icon className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
                        {item.title}
                      </span>
                      {selected && (
                        <Check className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
                      )}
                    </div>
                    <p className="mt-1 text-xs font-medium text-ink">{item.subtitle}</p>
                    <p className="mt-2 text-xs text-ink-muted leading-relaxed">{item.detail}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-hairline">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-muted">
              Categoría oficial compatible con «{ADMIN_NATURE_LABELS[accountNature]}»
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {allowedCategories.map((catKey) => {
                const meta = ADMIN_CATEGORY_METADATA[catKey];
                const selected = adminCategory === catKey;
                return (
                  <button
                    key={catKey}
                    type="button"
                    onClick={() => handleSelectCategory(catKey)}
                    className={`p-4 text-left border transition-colors ${
                      selected
                        ? 'border-accent bg-accent-soft'
                        : 'border-hairline bg-surface hover:bg-surface-muted'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-serif text-lg font-semibold text-ink">
                        {meta.label}
                      </span>
                      {selected && (
                        <Check className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
                      )}
                    </div>
                    <p className="mt-1.5 text-xs text-ink-muted leading-relaxed">
                      {meta.shortDescription}
                    </p>
                    <p className="mt-2 text-xs font-medium text-accent leading-relaxed">
                      {meta.permissionPolicySummary}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* STEP 2 */}
      {step === 2 && (
        <div className="space-y-5 border border-hairline bg-surface p-5 sm:p-6">
          <div className="border-b border-hairline pb-3">
            <p className="text-xs text-ink-muted">
              {ADMIN_NATURE_LABELS[accountNature]} · {ADMIN_CATEGORY_METADATA[adminCategory].label}
            </p>
            <h5 className="font-serif text-xl font-semibold text-ink mt-1">
              {accountNature === 'institutional'
                ? 'Paso 2 · Identificación institucional (sin titular personal)'
                : 'Paso 2 · Vinculación de titular desde cuentas existentes (/users)'}
            </h5>
          </div>

          {accountNature === 'institutional' ? (
            <div className="space-y-4">
              <div className="border border-hairline bg-surface-muted p-3.5 text-xs text-ink-muted leading-relaxed">
                Las cuentas institucionales no contienen datos personales (sin fecha de nacimiento, ciudadanía, fotografía ni historial personal). Deben corresponder a una credencial de Firebase Authentication independiente que no esté registrada en <span className="font-mono">/users</span>.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    Nombre institucional de la cuenta *
                  </label>
                  <input
                    type="text"
                    required
                    value={institutionalName}
                    onChange={(e) => setInstitutionalName(e.target.value)}
                    placeholder="Ej. Secretaría Técnica de Registro"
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
                    placeholder="Ej. INST-TEC-REG-01"
                    className="w-full border border-hairline bg-surface px-3 py-2 text-sm font-mono uppercase"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    UID de Firebase Authentication *
                  </label>
                  <input
                    type="text"
                    required
                    value={institutionalUid}
                    onChange={(e) => setInstitutionalUid(e.target.value)}
                    placeholder="UID de la credencial institucional"
                    className="w-full border border-hairline bg-surface px-3 py-2 text-sm font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    Correo institucional verificado *
                  </label>
                  <input
                    type="email"
                    required
                    value={institutionalEmail}
                    onChange={(e) => setInstitutionalEmail(e.target.value)}
                    placeholder="unidad@unifexia.org"
                    className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    Entidad u órgano asociado (opcional)
                  </label>
                  <input
                    type="text"
                    value={associatedEntityName}
                    onChange={(e) => setAssociatedEntityName(e.target.value)}
                    placeholder="Ej. Rectoría de Política, Registro y Democracia"
                    className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    Rol o función administrativa asignada
                  </label>
                  <input
                    type="text"
                    value={administrativeRole}
                    onChange={(e) => setAdministrativeRole(e.target.value)}
                    placeholder="Ej. Operación técnica documental"
                    className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-ink mb-1">
                    Descripción / finalidad operativa
                  </label>
                  <textarea
                    rows={2}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describa el propósito administrativo de esta cuenta institucional..."
                    className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="border border-hairline bg-surface-muted p-3.5 text-xs text-ink-muted leading-relaxed">
                Seleccione una cuenta personal existente en <span className="font-mono">/users</span>. Este asistente vincula el registro administrativo sin duplicar ni modificar los datos personales de la persona titular.
              </div>

              <div>
                <label className="block text-xs font-medium text-ink mb-1">
                  Buscar cuenta personal por nombre, @usuario, correo o UID
                </label>
                <div className="relative">
                  <Search
                    className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
                    aria-hidden="true"
                  />
                  <input
                    type="search"
                    value={userSearch}
                    onChange={(e) => setUserSearch(e.target.value)}
                    placeholder="Escriba nombre, usuario, correo o UID..."
                    className="w-full border border-hairline bg-surface pl-9 pr-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="border border-hairline divide-y divide-hairline max-h-64 overflow-y-auto">
                {filteredUsers.length === 0 ? (
                  <p className="p-4 text-xs text-ink-muted">
                    No se encontraron cuentas personales con ese criterio.
                  </p>
                ) : (
                  filteredUsers.map((u) => {
                    const existingAdmin = adminByUid.get(u.uid);
                    const isSelected = selectedUser?.uid === u.uid;
                    return (
                      <div
                        key={u.uid}
                        className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                          isSelected ? 'bg-accent-soft' : 'bg-surface'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-ink break-words">
                            {u.displayName}{' '}
                            <span className="text-xs font-mono text-ink-muted">
                              @{u.username}
                            </span>
                          </p>
                          <p className="text-xs text-ink-muted break-words">
                            {u.email} · {u.institutionalStatusLabel || u.accountCategory} ·{' '}
                            <span className="font-mono">{u.uid}</span>
                          </p>
                        </div>
                        <div className="shrink-0 flex items-center gap-2">
                          {existingAdmin ? (
                            <button
                              type="button"
                              onClick={() => onOpenExistingAdmin(existingAdmin)}
                              className="px-3 py-1.5 text-xs border border-hairline bg-surface-muted text-ink hover:bg-surface whitespace-nowrap"
                            >
                              Ya es admin · Abrir expediente
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedUser(u);
                                setErrorMsg(null);
                              }}
                              className={`px-3 py-1.5 text-xs border whitespace-nowrap ${
                                isSelected
                                  ? 'border-accent bg-accent text-accent-ink font-medium'
                                  : 'border-hairline bg-surface text-ink hover:bg-surface-muted'
                              }`}
                            >
                              {isSelected ? 'Titular seleccionado' : 'Seleccionar titular'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {selectedUser && (
                <div className="border border-accent/40 bg-accent-soft p-4 space-y-1 text-xs">
                  <p className="font-semibold text-ink">
                    Titular seleccionado: {selectedUser.displayName} (@{selectedUser.username})
                  </p>
                  <p className="text-ink-muted">
                    Correo: {selectedUser.email} · UID:{' '}
                    <span className="font-mono">{selectedUser.uid}</span>
                  </p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    Rol o cargo administrativo asignado
                  </label>
                  <input
                    type="text"
                    value={administrativeRole}
                    onChange={(e) => setAdministrativeRole(e.target.value)}
                    placeholder="Ej. Enlace de Rectoría / Miembro Honorífico"
                    className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink mb-1">
                    Observación o justificación de asignación (opcional)
                  </label>
                  <input
                    type="text"
                    value={assignmentJustification}
                    onChange={(e) => setAssignmentJustification(e.target.value)}
                    placeholder="Acuerdo, decreto o motivo institucional"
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
                    placeholder="Alcance operativo o representativo de esta cuenta..."
                    className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* STEP 3 */}
      {step === 3 && (
        <div className="space-y-5 border border-hairline bg-surface p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-4">
            <div>
              <p className="text-xs text-ink-muted">
                {ADMIN_CATEGORY_METADATA[adminCategory].label} ·{' '}
                <span className="tabular-nums">
                  {enabledModulesCount} módulos · {enabledGranularCount} permisos granulares
                </span>
              </p>
              <h5 className="font-serif text-xl font-semibold text-ink mt-1">
                Paso 3 · Módulos y permisos granulares
              </h5>
            </div>
            <label className="inline-flex items-center gap-2 border border-hairline bg-surface-muted px-3 py-2 text-xs font-medium text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              <span>Cuenta operativa activa al crear</span>
            </label>
          </div>

          {adminCategory === 'master_admin' && (
            <div className="border border-accent/40 bg-accent-soft p-4 space-y-2">
              <div className="flex items-center gap-2 text-sm font-semibold text-ink">
                <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
                <span>Acceso total institucional (Administrador maestro)</span>
              </div>
              <p className="text-xs text-ink-muted leading-relaxed">
                Esta categoría concede acceso automático a los 12 módulos del panel administrativo y a todos los permisos granulares, incluyendo la administración exclusiva de Autoridades y Configuración y Ajustes.
              </p>
            </div>
          )}

          {adminCategory === 'governmental_admin' && (
            <div className="border border-hairline bg-surface-muted p-4 text-xs text-ink leading-relaxed">
              <strong className="font-semibold">Regla institucional:</strong> El cargo político o gubernamental de la persona titular no otorga ningún privilegio automático. Solo podrá operar en los módulos y acciones que usted habilite expresamente a continuación. Los módulos <strong>Autoridades</strong> y <strong>Configuración y Ajustes</strong> permanecen bloqueados.
            </div>
          )}

          {adminCategory === 'technical_admin' && (
            <div className="border border-hairline bg-surface-muted p-4 text-xs text-ink leading-relaxed">
              <strong className="font-semibold">Regla técnica:</strong> Seleccione manualmente únicamente los módulos y permisos granulares que correspondan al alcance técnico de esta cuenta. Los módulos <strong>Autoridades</strong> y <strong>Configuración y Ajustes</strong> son exclusivos del Administrador maestro.
            </div>
          )}

          {adminCategory === 'honorific_admin' && (
            <div className="border border-gold-border bg-surface-muted p-4 space-y-3">
              <p className="text-xs text-ink leading-relaxed">
                <strong className="font-semibold">Administrador honorífico:</strong> Por definición institucional inicia con <strong>cero permisos técnicos u operativos</strong>.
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

          {adminCategory !== 'master_admin' &&
            (adminCategory !== 'honorific_admin' || honorificExceptionalPerms) && (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 border border-hairline bg-surface-muted px-3.5 py-2.5 text-xs text-ink-muted">
                  <span className="inline-flex items-center gap-2">
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    Autoridades y Configuración y Ajustes no son delegables a esta categoría.
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {DELEGATABLE_ADMIN_MODULES.map((mod) => {
                    const enabled = Boolean(effectiveModules[mod.key]);
                    return (
                      <div
                        key={mod.key}
                        className={`border p-3.5 space-y-2.5 ${
                          enabled
                            ? 'border-accent/50 bg-accent-soft/40'
                            : 'border-hairline bg-surface'
                        }`}
                      >
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            className="mt-0.5"
                            checked={enabled}
                            onChange={() => toggleModule(mod.key)}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-ink">
                              <span className="font-mono text-xs text-ink-muted mr-1.5 tabular-nums">
                                {mod.order}
                              </span>
                              {mod.label}
                            </p>
                            <p className="text-xs text-ink-muted mt-0.5 leading-relaxed">
                              {mod.description}
                            </p>
                          </div>
                        </label>

                        {mod.granularPermissions.length > 0 && (
                          <div className="pl-6 pt-2 border-t border-hairline space-y-1.5">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-ink-muted">
                              Permisos granulares
                            </p>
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
        </div>
      )}

      {/* STEP 4 */}
      {step === 4 && (
        <div className="space-y-5 border border-hairline bg-surface p-5 sm:p-6">
          <div className="border-b border-hairline pb-3">
            <h5 className="font-serif text-xl font-semibold text-ink">
              Paso 4 · Revisión y confirmación
            </h5>
            <p className="mt-1 text-sm text-ink-muted">
              Verifique la clasificación, la identificación y el alcance de permisos antes de registrar la cuenta administrativa.
            </p>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm border border-hairline bg-surface-muted p-4">
            <div>
              <dt className="text-xs text-ink-muted">Naturaleza de cuenta</dt>
              <dd className="font-medium text-ink mt-0.5">
                {ADMIN_NATURE_LABELS[accountNature]}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Categoría administrativa</dt>
              <dd className="font-medium text-ink mt-0.5">
                {ADMIN_CATEGORY_METADATA[adminCategory].label}
              </dd>
            </div>
            {accountNature === 'institutional' ? (
              <>
                <div>
                  <dt className="text-xs text-ink-muted">Nombre institucional</dt>
                  <dd className="font-medium text-ink mt-0.5">{institutionalName}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Identificador / UID</dt>
                  <dd className="font-mono text-xs text-ink mt-0.5 break-all">
                    {institutionalIdentifier.toUpperCase()} · {institutionalUid}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Correo institucional</dt>
                  <dd className="text-ink mt-0.5 break-all">{institutionalEmail}</dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Entidad asociada / Rol</dt>
                  <dd className="text-ink mt-0.5">
                    {associatedEntityName || 'Sin especificar'} ·{' '}
                    {administrativeRole || 'Sin rol'}
                  </dd>
                </div>
              </>
            ) : (
              <>
                <div>
                  <dt className="text-xs text-ink-muted">Titular personal vinculado</dt>
                  <dd className="font-medium text-ink mt-0.5">
                    {selectedUser?.displayName} (@{selectedUser?.username})
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">UID / Correo</dt>
                  <dd className="font-mono text-xs text-ink mt-0.5 break-all">
                    {selectedUser?.uid} · {selectedUser?.email}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Rol administrativo</dt>
                  <dd className="text-ink mt-0.5">
                    {administrativeRole || 'Sin rol especificado'}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs text-ink-muted">Justificación</dt>
                  <dd className="text-ink mt-0.5">
                    {assignmentJustification || 'Sin observaciones'}
                  </dd>
                </div>
              </>
            )}
            <div>
              <dt className="text-xs text-ink-muted">Estado operativo inicial</dt>
              <dd className="font-medium text-ink mt-0.5">
                {isActive ? 'Activa' : 'Inactiva (suspendida al crear)'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-muted">Alcance autorizado</dt>
              <dd className="font-medium text-ink mt-0.5 tabular-nums">
                {enabledModulesCount} módulos · {enabledGranularCount} permisos granulares
              </dd>
            </div>
          </dl>
        </div>
      )}

      {/* Footer navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-hairline">
        <button
          type="button"
          disabled={step === 1 || submitting}
          onClick={() => {
            setErrorMsg(null);
            setStep((prev) => (prev > 1 ? ((prev - 1) as WizardStep) : prev));
          }}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted disabled:opacity-50 whitespace-nowrap"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Paso anterior</span>
        </button>

        {step < 4 ? (
          <button
            type="button"
            onClick={handleNext}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover whitespace-nowrap"
          >
            <span>Continuar</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : (
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 whitespace-nowrap"
          >
            <Check className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? 'Registrando autoridad...' : 'Confirmar y crear autoridad'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
