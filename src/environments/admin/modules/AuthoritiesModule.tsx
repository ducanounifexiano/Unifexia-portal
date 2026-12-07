import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { LoadingState } from '../../../components/ui/LoadingState';
import {
  inferAdminAccountNature,
  normalizeAdminCategoryValue,
  type AuthoritiesSecondFactorExtension,
} from '../../../lib/authoritiesDomain';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import {
  fetchAllAdmins,
  fetchAllUsers,
} from '../../../lib/firebase/services/adminService';
import type {
  AdminAccountNature,
  AdminRegistryRecord,
  UserAccountRecord,
} from '../../../types/portal';
import { AdminCatalogView } from './authorities/AdminCatalogView';
import { AdminExpedienteView } from './authorities/AdminExpedienteView';
import { CreateAuthorityWizard } from './authorities/CreateAuthorityWizard';

type AuthoritiesSubview =
  | { view: 'overview' }
  | { view: 'create'; initialNature: AdminAccountNature }
  | { view: 'catalog'; mode: AdminAccountNature }
  | { view: 'expediente'; targetUid: string; returnMode: AdminAccountNature };

export function AuthoritiesModule() {
  const { user, isRootAdmin } = useFirebase();
  const [subview, setSubview] = useState<AuthoritiesSubview>({ view: 'overview' });
  const [loading, setLoading] = useState(true);
  const [admins, setAdmins] = useState<AdminRegistryRecord[]>([]);
  const [users, setUsers] = useState<UserAccountRecord[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  // Punto de extensión tipado para verificación de segundo factor en operaciones críticas de Autoridades.
  const secondFactorState: AuthoritiesSecondFactorExtension = {
    required: false,
    verified: true,
  };

  const loadData = useCallback(async () => {
    if (!isRootAdmin) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [adminsList, usersList] = await Promise.all([
        fetchAllAdmins(),
        fetchAllUsers(),
      ]);
      setAdmins(adminsList);
      setUsers(usersList);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible cargar las cuentas administrativas.',
      });
    } finally {
      setLoading(false);
    }
  }, [isRootAdmin]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const stats = useMemo(() => {
    let institutionalTotal = 0;
    let masterCount = 0;
    let technicalCount = 0;
    let holderTotal = 0;
    let governmentalCount = 0;
    let honorificCount = 0;
    let inactiveCount = 0;

    for (const adm of admins) {
      const nature = inferAdminAccountNature(adm);
      const cat = normalizeAdminCategoryValue(adm.adminCategory, adm.roleLevel);
      if (!adm.isActive) inactiveCount += 1;

      if (nature === 'institutional') {
        institutionalTotal += 1;
        if (cat === 'master_admin') masterCount += 1;
        if (cat === 'technical_admin') technicalCount += 1;
      } else {
        holderTotal += 1;
        if (cat === 'governmental_admin') governmentalCount += 1;
        if (cat === 'honorific_admin') honorificCount += 1;
      }
    }

    return {
      total: admins.length,
      institutionalTotal,
      masterCount,
      technicalCount,
      holderTotal,
      governmentalCount,
      honorificCount,
      inactiveCount,
    };
  }, [admins]);

  if (!isRootAdmin) {
    return (
      <div className="border border-danger/30 bg-surface p-6 sm:p-8 space-y-3">
        <div className="flex items-center gap-2 text-danger font-serif text-xl font-semibold">
          <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
          <h3>Acceso exclusivo de Administrador maestro</h3>
        </div>
        <p className="text-sm text-ink-muted leading-relaxed">
          El módulo Autoridades gobierna la creación, delegación y revocación de cuentas administrativas del sistema. Ninguna otra categoría administrativa puede acceder ni operar este módulo.
        </p>
      </div>
    );
  }

  if (secondFactorState.required && !secondFactorState.verified) {
    return (
      <div className="border border-hairline bg-surface p-6 sm:p-8 space-y-2">
        <h3 className="font-serif text-xl font-semibold text-ink">
          Verificación adicional requerida
        </h3>
        <p className="text-sm text-ink-muted">
          {secondFactorState.reason ||
            'Complete la verificación de segundo factor para administrar Autoridades.'}
        </p>
      </div>
    );
  }

  if (loading) {
    return <LoadingState message="Cargando registro administrativo de Autoridades..." />;
  }

  const activeTarget =
    subview.view === 'expediente'
      ? admins.find((a) => a.uid === subview.targetUid) || null
      : null;

  const handleOpenExpediente = (record: AdminRegistryRecord) => {
    setFeedback(null);
    const nature = inferAdminAccountNature(record);
    setSubview({
      view: 'expediente',
      targetUid: record.uid,
      returnMode: nature,
    });
  };

  const handleMutatedExpediente = async (
    message: string,
    deletedOrRevoked?: boolean,
  ) => {
    await loadData();
    setFeedback({ type: 'ok', text: message });
    if (deletedOrRevoked && subview.view === 'expediente') {
      setSubview({ view: 'catalog', mode: subview.returnMode });
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      {subview.view === 'overview' && (
        <>
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-4">
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-[0.14em] text-ink-muted inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
                <span>Gobierno administrativo exclusivo · Administrador maestro</span>
              </p>
              <h3 className="font-serif text-2xl font-semibold text-ink mt-1">
                Autoridades administrativas
              </h3>
              <p className="mt-1 text-sm text-ink-muted max-w-3xl leading-relaxed">
                Gobierno centralizado de cuentas administrativas institucionales y cuentas con titular vinculado, categorías oficiales, módulos habilitados, permisos granulares y trazabilidad.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadData()}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Actualizar registro</span>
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

          {/* Exactamente 3 accesos principales */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setSubview({ view: 'create', initialNature: 'institutional' });
              }}
              className="border border-accent bg-accent text-accent-ink p-5 sm:p-6 text-left hover:bg-accent-hover transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <span className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.14em] opacity-90">
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Alta controlada</span>
                </span>
                <h4 className="font-serif text-2xl font-semibold">
                  Crear autoridad
                </h4>
                <p className="text-xs opacity-90 leading-relaxed">
                  Asistente paso a paso para registrar una cuenta institucional o vincular una cuenta personal existente en /users bajo la matriz 2 × 2.
                </p>
              </div>
              <span className="text-xs font-medium underline underline-offset-4">
                Iniciar asistente →
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setSubview({ view: 'catalog', mode: 'institutional' });
              }}
              className="border border-hairline bg-surface p-5 sm:p-6 text-left hover:bg-surface-muted transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <span className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink-muted">
                  <Building2 className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span className="tabular-nums">{stats.institutionalTotal} cuentas</span>
                </span>
                <h4 className="font-serif text-2xl font-semibold text-ink">
                  Catálogo de administración institucional
                </h4>
                <p className="text-xs text-ink-muted leading-relaxed">
                  Cuentas orgánicas sin titular personal: Administrador maestro ({stats.masterCount}) y Administrador técnico ({stats.technicalCount}).
                </p>
              </div>
              <span className="text-xs font-medium text-accent underline underline-offset-4">
                Abrir catálogo institucional →
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFeedback(null);
                setSubview({ view: 'catalog', mode: 'personal_holder' });
              }}
              className="border border-hairline bg-surface p-5 sm:p-6 text-left hover:bg-surface-muted transition-colors flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <span className="inline-flex items-center gap-2 text-xs uppercase tracking-[0.14em] text-ink-muted">
                  <UserCheck className="h-4 w-4 text-accent" aria-hidden="true" />
                  <span className="tabular-nums">{stats.holderTotal} cuentas</span>
                </span>
                <h4 className="font-serif text-2xl font-semibold text-ink">
                  Catálogo de administración con titular
                </h4>
                <p className="text-xs text-ink-muted leading-relaxed">
                  Cuentas vinculadas a personas existentes en /users: Administrador gubernamental ({stats.governmentalCount}) y Administrador honorífico ({stats.honorificCount}).
                </p>
              </div>
              <span className="text-xs font-medium text-accent underline underline-offset-4">
                Abrir catálogo con titular →
              </span>
            </button>
          </div>

          {/* Resumen numérico institucional real */}
          <div className="border border-hairline bg-surface p-5 sm:p-6 space-y-3">
            <h4 className="font-serif text-lg font-semibold text-ink">
              Estado general del registro administrativo
            </h4>
            <dl className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 text-xs tabular-nums">
              <div className="border-t border-hairline pt-2.5">
                <dt className="text-ink-muted">Total registradas</dt>
                <dd className="font-serif text-2xl font-semibold text-ink mt-1">
                  {stats.total}
                </dd>
              </div>
              <div className="border-t border-hairline pt-2.5">
                <dt className="text-ink-muted">Maestros</dt>
                <dd className="font-serif text-2xl font-semibold text-ink mt-1">
                  {stats.masterCount}
                </dd>
              </div>
              <div className="border-t border-hairline pt-2.5">
                <dt className="text-ink-muted">Técnicos</dt>
                <dd className="font-serif text-2xl font-semibold text-ink mt-1">
                  {stats.technicalCount}
                </dd>
              </div>
              <div className="border-t border-hairline pt-2.5">
                <dt className="text-ink-muted">Gubernamentales</dt>
                <dd className="font-serif text-2xl font-semibold text-ink mt-1">
                  {stats.governmentalCount}
                </dd>
              </div>
              <div className="border-t border-hairline pt-2.5">
                <dt className="text-ink-muted">Honoríficos</dt>
                <dd className="font-serif text-2xl font-semibold text-ink mt-1">
                  {stats.honorificCount}
                </dd>
              </div>
              <div className="border-t border-hairline pt-2.5">
                <dt className="text-ink-muted">Inactivas</dt>
                <dd className="font-serif text-2xl font-semibold text-ink mt-1">
                  {stats.inactiveCount}
                </dd>
              </div>
            </dl>
          </div>
        </>
      )}

      {subview.view === 'create' && user?.email && (
        <CreateAuthorityWizard
          initialNature={subview.initialNature}
          allAdmins={admins}
          allUsers={users}
          actorUid={user.uid}
          actorEmail={user.email}
          onCancel={() => setSubview({ view: 'overview' })}
          onOpenExistingAdmin={handleOpenExpediente}
          onCreated={async (created) => {
            await loadData();
            const nature = inferAdminAccountNature(created);
            setFeedback({
              type: 'ok',
              text: `Autoridad "${created.displayName}" creada correctamente.`,
            });
            setSubview({
              view: 'expediente',
              targetUid: created.uid,
              returnMode: nature,
            });
          }}
        />
      )}

      {subview.view === 'catalog' && (
        <AdminCatalogView
          mode={subview.mode}
          allAdmins={admins}
          currentUserUid={user?.uid}
          onBack={() => setSubview({ view: 'overview' })}
          onCreateNew={(nature) =>
            setSubview({ view: 'create', initialNature: nature })
          }
          onOpenExpediente={handleOpenExpediente}
        />
      )}

      {subview.view === 'expediente' && activeTarget && user?.email && (
        <AdminExpedienteView
          target={activeTarget}
          allAdmins={admins}
          allUsers={users}
          actorUid={user.uid}
          actorEmail={user.email}
          onBack={() =>
            setSubview({ view: 'catalog', mode: subview.returnMode })
          }
          onMutated={handleMutatedExpediente}
        />
      )}

      {subview.view === 'expediente' && !activeTarget && (
        <div className="border border-hairline bg-surface p-6 space-y-3">
          <p className="text-sm text-ink-muted">
            La cuenta seleccionada ya no se encuentra en el registro administrativo.
          </p>
          <button
            type="button"
            onClick={() => setSubview({ view: 'overview' })}
            className="px-4 py-2 text-xs font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted"
          >
            Volver a Autoridades
          </button>
        </div>
      )}
    </div>
  );
}
