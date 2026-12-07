import { useMemo, useState } from 'react';
import { ArrowLeft, Plus, Search, Settings2 } from 'lucide-react';
import { EmptyState } from '../../../../components/ui/EmptyState';
import {
  ADMIN_CATEGORY_METADATA,
  ADMIN_NATURE_ALLOWED_CATEGORIES,
  countEnabledGranularPermissions,
  countEnabledModules,
  inferAdminAccountNature,
  normalizeAdminCategoryValue,
} from '../../../../lib/authoritiesDomain';
import type {
  AdminAccountNature,
  AdminCategory,
  AdminRegistryRecord,
} from '../../../../types/portal';

interface AdminCatalogViewProps {
  mode: AdminAccountNature;
  allAdmins: AdminRegistryRecord[];
  currentUserUid?: string;
  onBack: () => void;
  onCreateNew: (nature: AdminAccountNature) => void;
  onOpenExpediente: (record: AdminRegistryRecord) => void;
}

type SortKey = 'name' | 'category' | 'status' | 'identifier';

export function AdminCatalogView({
  mode,
  allAdmins,
  currentUserUid,
  onBack,
  onCreateNew,
  onOpenExpediente,
}: AdminCatalogViewProps) {
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AdminCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sortBy, setSortBy] = useState<SortKey>('name');

  const allowedCategories = ADMIN_NATURE_ALLOWED_CATEGORIES[mode];

  const scopedAdmins = useMemo(
    () => allAdmins.filter((adm) => inferAdminAccountNature(adm) === mode),
    [allAdmins, mode],
  );

  const filteredAdmins = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = scopedAdmins.filter((adm) => {
      const cat = normalizeAdminCategoryValue(adm.adminCategory, adm.roleLevel);
      if (categoryFilter !== 'all' && cat !== categoryFilter) {
        return false;
      }
      if (statusFilter === 'active' && !adm.isActive) return false;
      if (statusFilter === 'inactive' && adm.isActive) return false;
      if (!q) return true;
      return (
        adm.displayName.toLowerCase().includes(q) ||
        adm.email.toLowerCase().includes(q) ||
        adm.uid.toLowerCase().includes(q) ||
        (adm.institutionalIdentifier || '').toLowerCase().includes(q) ||
        (adm.linkedUsername || '').toLowerCase().includes(q) ||
        (adm.administrativeRole || '').toLowerCase().includes(q) ||
        (adm.associatedEntityName || '').toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'category') {
        const ca = normalizeAdminCategoryValue(a.adminCategory, a.roleLevel);
        const cb = normalizeAdminCategoryValue(b.adminCategory, b.roleLevel);
        return ca.localeCompare(cb) || a.displayName.localeCompare(b.displayName);
      }
      if (sortBy === 'status') {
        if (a.isActive !== b.isActive) return a.isActive ? -1 : 1;
        return a.displayName.localeCompare(b.displayName);
      }
      if (sortBy === 'identifier') {
        const ia = a.institutionalIdentifier || a.linkedUsername || a.uid;
        const ib = b.institutionalIdentifier || b.linkedUsername || b.uid;
        return ia.localeCompare(ib);
      }
      return a.displayName.localeCompare(b.displayName);
    });
  }, [scopedAdmins, search, categoryFilter, statusFilter, sortBy]);

  const title =
    mode === 'institutional'
      ? 'Catálogo de administración institucional'
      : 'Catálogo de administración con titular';
  const subtitle =
    mode === 'institutional'
      ? 'Cuentas institucionales sin titular personal (Administrador maestro y Administrador técnico).'
      : 'Cuentas administrativas vinculadas a personas existentes en /users (Administrador gubernamental y Administrador honorífico).';

  return (
    <div className="space-y-5 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.14em] text-ink-muted tabular-nums">
            Mostrando {filteredAdmins.length} de {scopedAdmins.length} cuentas
          </p>
          <h4 className="font-serif text-2xl font-semibold text-ink">{title}</h4>
          <p className="mt-1 text-sm text-ink-muted">{subtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted whitespace-nowrap"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Volver</span>
          </button>
          <button
            type="button"
            onClick={() => onCreateNew(mode)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Crear autoridad</span>
          </button>
        </div>
      </div>

      {/* Controles de filtrado y búsqueda */}
      <div className="border border-hairline bg-surface-muted p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="sm:col-span-2 lg:col-span-1">
          <label className="block text-xs text-ink-muted mb-1">Buscar en catálogo</label>
          <div className="relative">
            <Search
              className="h-3.5 w-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={
                mode === 'institutional'
                  ? 'Nombre, ID institucional, correo o UID...'
                  : 'Nombre, @usuario, cargo, correo o UID...'
              }
              className="w-full border border-hairline bg-surface pl-8 pr-3 py-2 text-xs"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs text-ink-muted mb-1">Categoría</label>
          <select
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(e.target.value as 'all' | AdminCategory)
            }
            className="w-full border border-hairline bg-surface px-3 py-2 text-xs"
          >
            <option value="all">Todas las categorías del catálogo</option>
            {allowedCategories.map((cat) => (
              <option key={cat} value={cat}>
                {ADMIN_CATEGORY_METADATA[cat].label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs text-ink-muted mb-1">Estado operativo</label>
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | 'active' | 'inactive')
            }
            className="w-full border border-hairline bg-surface px-3 py-2 text-xs"
          >
            <option value="all">Todas (activas e inactivas)</option>
            <option value="active">Solo activas</option>
            <option value="inactive">Solo inactivas</option>
          </select>
        </div>

        <div>
          <label className="block text-xs text-ink-muted mb-1">Ordenar por</label>
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as SortKey)}
            className="w-full border border-hairline bg-surface px-3 py-2 text-xs"
          >
            <option value="name">Nombre (A–Z)</option>
            <option value="category">Categoría administrativa</option>
            <option value="status">Estado operativo</option>
            <option value="identifier">
              {mode === 'institutional' ? 'Identificador institucional' : 'Usuario / UID'}
            </option>
          </select>
        </div>
      </div>

      {filteredAdmins.length === 0 ? (
        <EmptyState
          title="Sin cuentas en este catálogo"
          description={
            scopedAdmins.length === 0
              ? 'No hay cuentas registradas todavía bajo esta naturaleza administrativa.'
              : 'Ajuste los filtros de búsqueda, categoría o estado operativo.'
          }
          action={
            <button
              type="button"
              onClick={() => onCreateNew(mode)}
              className="px-4 py-2 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover"
            >
              Crear autoridad en este catálogo
            </button>
          }
        />
      ) : (
        <div className="border border-hairline bg-surface divide-y divide-hairline">
          {filteredAdmins.map((adm) => {
            const cat = normalizeAdminCategoryValue(adm.adminCategory, adm.roleLevel);
            const modCount = countEnabledModules(adm.modules, cat);
            const granularCount = countEnabledGranularPermissions(
              adm.granularPermissions,
              adm.modules,
              cat,
            );
            const isSelf = adm.uid === currentUserUid;

            return (
              <div
                key={adm.uid}
                className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                    <span className="font-semibold text-ink">
                      {ADMIN_CATEGORY_METADATA[cat].label}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                      <span
                        className={`inline-block h-2 w-2 ${
                          adm.isActive ? 'bg-green' : 'bg-danger'
                        }`}
                        aria-hidden="true"
                      />
                      {adm.isActive ? 'Activa' : 'Inactiva'}
                    </span>
                    {mode === 'institutional' && adm.institutionalIdentifier && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">{adm.institutionalIdentifier}</span>
                      </>
                    )}
                    {mode === 'personal_holder' && adm.linkedUsername && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">@{adm.linkedUsername}</span>
                      </>
                    )}
                    {isSelf && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-accent">Sesión actual</span>
                      </>
                    )}
                  </div>

                  <h5 className="font-serif text-lg font-semibold text-ink break-words">
                    {adm.displayName}
                  </h5>

                  <p className="text-xs text-ink-muted break-words">
                    {adm.email}
                    {adm.administrativeRole ? ` · Rol: ${adm.administrativeRole}` : ''}
                    {mode === 'institutional' && adm.associatedEntityName
                      ? ` · Órgano: ${adm.associatedEntityName}`
                      : ''}
                  </p>

                  <p className="text-xs text-ink-muted tabular-nums">
                    {modCount} módulos habilitados · {granularCount} permisos granulares ·{' '}
                    <span className="font-mono">UID {adm.uid}</span>
                  </p>
                </div>

                <div className="shrink-0">
                  <button
                    type="button"
                    onClick={() => onOpenExpediente(adm)}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted whitespace-nowrap"
                  >
                    <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Editar / Configurar</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
