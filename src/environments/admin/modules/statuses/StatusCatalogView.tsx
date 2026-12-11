import { useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Eye,
  Pencil,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../../../../components/ui/ConfirmDialog';
import { EmptyState } from '../../../../components/ui/EmptyState';
import {
  INSTITUTIONAL_MEMBER_SECTIONS,
  resolveUserInstitutionalSections,
} from '../../../../lib/documentLabels';
import {
  deleteInstitutionalStatusSafely,
  toggleInstitutionalStatusActive,
} from '../../../../lib/firebase/services/statusesService';
import {
  ACCOUNT_CATEGORY_LABELS_ES,
  STATUS_ASSIGNMENT_MODE_LABELS,
  STATUS_AUTO_EVENT_LABELS,
  STATUS_CATEGORY_LABELS,
  STATUS_REVERSAL_RULE_LABELS,
  resolveAssignmentEffectiveLifecycle,
} from '../../../../lib/statusRules';
import type {
  DocumentServiceRecord,
  InstitutionalStatusRecord,
  StatusAssignmentRecord,
} from '../../../../types/portal';

interface StatusCatalogViewProps {
  statuses: InstitutionalStatusRecord[];
  assignments: StatusAssignmentRecord[];
  docServices: DocumentServiceRecord[];
  actorUid: string;
  actorEmail: string;
  operatorName: string;
  onSelectEdit: (status: InstitutionalStatusRecord) => void;
  onRefresh: () => Promise<void>;
  onFeedback: (type: 'ok' | 'err', text: string) => void;
}

export function StatusCatalogView({
  statuses,
  assignments,
  docServices,
  actorUid,
  actorEmail,
  operatorName,
  onSelectEdit,
  onRefresh,
  onFeedback,
}: StatusCatalogViewProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | InstitutionalStatusRecord['category']>('all');
  const [consultStatus, setConsultStatus] = useState<InstitutionalStatusRecord | null>(
    null,
  );
  const [toggleTarget, setToggleTarget] = useState<InstitutionalStatusRecord | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<InstitutionalStatusRecord | null>(
    null,
  );
  const [busyAction, setBusyAction] = useState(false);

  const filteredStatuses = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return statuses.filter((st) => {
      if (categoryFilter !== 'all' && st.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        st.name.toLowerCase().includes(q) ||
        st.code.toLowerCase().includes(q) ||
        (st.description || '').toLowerCase().includes(q)
      );
    });
  }, [statuses, searchTerm, categoryFilter]);

  const assignmentStatsByStatus = useMemo(() => {
    const map = new Map<string, { active: number; total: number }>();
    const todayISO = new Date().toISOString().slice(0, 10);
    for (const asg of assignments) {
      const prev = map.get(asg.statusId) || { active: 0, total: 0 };
      prev.total += 1;
      if (resolveAssignmentEffectiveLifecycle(asg, todayISO) === 'active') {
        prev.active += 1;
      }
      map.set(asg.statusId, prev);
    }
    return map;
  }, [assignments]);

  const handleConfirmToggle = async () => {
    if (!toggleTarget) return;
    setBusyAction(true);
    try {
      const nextActive = !toggleTarget.isActive;
      await toggleInstitutionalStatusActive({
        status: toggleTarget,
        nextActive,
        actorUid,
        actorEmail,
        operatorName,
      });
      onFeedback(
        'ok',
        `La condición "${toggleTarget.name}" fue ${
          nextActive ? 'reactivada' : 'inhabilitada preservando su historial'
        }.`,
      );
      setToggleTarget(null);
      await onRefresh();
    } catch (err) {
      onFeedback(
        'err',
        err instanceof Error ? err.message : 'Error al cambiar estado en catálogo.',
      );
      setToggleTarget(null);
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusyAction(true);
    try {
      await deleteInstitutionalStatusSafely({
        status: deleteTarget,
        actorUid,
        actorEmail,
        operatorName,
      });
      onFeedback(
        'ok',
        `Condición "${deleteTarget.name}" (${deleteTarget.code}) eliminada definitivamente sin dependencias.`,
      );
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      onFeedback(
        'err',
        err instanceof Error
          ? err.message
          : 'No fue posible eliminar la condición seleccionada.',
      );
      setDeleteTarget(null);
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* Barra de búsqueda y filtro */}
      <div className="rounded-[4px] border border-hairline bg-surface-muted p-4 grid grid-cols-1 md:grid-cols-3 gap-3 min-w-0">
        <div className="md:col-span-2 min-w-0">
          <label
            htmlFor="catalog-search-input"
            className="block text-xs font-medium text-ink mb-1"
          >
            Buscar en catálogo por nombre o clave
          </label>
          <div className="relative">
            <Search
              className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="catalog-search-input"
              type="search"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Ej. DIPLOMATICO_TITULAR, Nobleza, Consular..."
              className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-surface pl-9 pr-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
            />
          </div>
        </div>

        <div className="min-w-0">
          <label
            htmlFor="catalog-category-filter"
            className="block text-xs font-medium text-ink mb-1"
          >
            Filtrar por categoría
          </label>
          <select
            id="catalog-category-filter"
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(
                e.target.value as 'all' | InstitutionalStatusRecord['category'],
              )
            }
            className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-surface px-3 py-2 text-sm text-ink"
          >
            <option value="all">Todas las categorías ({statuses.length})</option>
            {(
              Object.keys(STATUS_CATEGORY_LABELS) as Array<
                InstitutionalStatusRecord['category']
              >
            ).map((catKey) => (
              <option key={catKey} value={catKey}>
                {STATUS_CATEGORY_LABELS[catKey]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {filteredStatuses.length === 0 ? (
        <EmptyState
          title="Sin condiciones coincidentes en el catálogo"
          description="Ajuste los criterios de búsqueda o cree una nueva condición en el apartado Crear condición/estado."
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          {filteredStatuses.map((st) => {
            const effectiveSections = resolveUserInstitutionalSections(
              {
                institutionalStatusId: st.statusId,
                institutionalStatusIds: [st.statusId],
                allowedDocTiers: st.grantsMemberDocTiers,
              },
              [st],
            );
            const sectionNames = effectiveSections.map(
              (k) =>
                INSTITUTIONAL_MEMBER_SECTIONS.find((s) => s.key === k)?.shortLabel || k,
            );
            const stats = assignmentStatsByStatus.get(st.statusId) || {
              active: 0,
              total: 0,
            };
            const modeLabel =
              STATUS_ASSIGNMENT_MODE_LABELS[st.assignmentMode || 'manual'];

            return (
              <article
                key={st.statusId}
                className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-5 flex flex-col justify-between gap-4 min-w-0"
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
                    <span className="font-mono tabular-nums text-navy-deep font-semibold break-all">
                      {st.code}
                    </span>
                    <span
                      className={`font-medium ${
                        st.isActive ? 'text-green' : 'text-danger'
                      }`}
                    >
                      {st.isActive ? 'Activa' : 'Inhabilitada'}
                    </span>
                  </div>

                  <h4 className="font-serif text-lg font-semibold text-ink break-words leading-snug">
                    {st.name}
                  </h4>

                  <p className="text-xs text-ink-muted break-words">
                    {STATUS_CATEGORY_LABELS[st.category] || st.category} · Modo:{' '}
                    <strong className="font-medium text-ink">{modeLabel}</strong> · Vigencia:{' '}
                    <span className="font-mono tabular-nums">
                      {st.validityMode === 'fixed_term' && st.defaultValidityDays
                        ? `${st.defaultValidityDays} días`
                        : 'Indefinida'}
                    </span>
                  </p>

                  <p className="text-xs text-ink-muted break-words">
                    Mi Espacio:{' '}
                    <span className="text-ink font-medium">
                      {sectionNames.length > 0 ? sectionNames.join(' · ') : 'Sin espacios especializados'}
                    </span>
                  </p>

                  {st.automaticRule?.enabled && (
                    <p className="text-[11px] text-navy-deep break-words">
                      Regla automática:{' '}
                      {STATUS_AUTO_EVENT_LABELS[st.automaticRule.eventType]}
                      {st.automaticRule.serviceName
                        ? ` (${st.automaticRule.serviceName})`
                        : ''}
                    </p>
                  )}

                  <p className="text-[11px] font-mono tabular-nums text-ink-muted">
                    Asignaciones: {stats.active} vigentes · {stats.total} totales en expediente
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-hairline">
                  <button
                    type="button"
                    onClick={() => setConsultStatus(st)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] rounded-[4px] border border-hairline bg-canvas px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted"
                  >
                    <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Consultar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectEdit(st)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] rounded-[4px] border border-hairline bg-canvas px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted"
                  >
                    <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Editar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setToggleTarget(st)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] rounded-[4px] border border-hairline bg-canvas px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-muted"
                  >
                    {st.isActive ? (
                      <>
                        <Ban className="h-3.5 w-3.5 text-danger" aria-hidden="true" />
                        <span>Inhabilitar</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2
                          className="h-3.5 w-3.5 text-green"
                          aria-hidden="true"
                        />
                        <span>Reactivar</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(st)}
                    className="inline-flex items-center gap-1.5 min-h-[38px] rounded-[4px] border border-danger/30 bg-canvas px-3 py-1.5 text-xs font-medium text-danger hover:bg-surface-muted"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Eliminar</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal de consulta detallada */}
      {consultStatus && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="consult-status-title"
        >
          <div className="w-full max-w-2xl max-h-[88vh] overflow-y-auto rounded-[4px] border border-hairline bg-surface p-5 sm:p-7 space-y-5 min-w-0">
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-4">
              <div className="min-w-0">
                <p className="font-mono text-xs text-accent break-all">
                  {consultStatus.code} ·{' '}
                  {consultStatus.isActive ? 'Activa en catálogo' : 'Inhabilitada'}
                </p>
                <h3
                  id="consult-status-title"
                  className="font-serif text-2xl font-semibold text-ink mt-1 break-words"
                >
                  {consultStatus.name}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setConsultStatus(null)}
                aria-label="Cerrar consulta"
                className="p-2 rounded-[4px] border border-hairline bg-canvas hover:bg-surface-muted shrink-0"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 text-xs text-ink">
              <div>
                <p className="font-semibold text-navy-deep uppercase tracking-wider text-[11px]">
                  Descripción y parámetros generales
                </p>
                <p className="mt-1 text-sm text-ink leading-relaxed break-words">
                  {consultStatus.description || 'Sin descripción institucional.'}
                </p>
                <p className="mt-2 text-ink-muted">
                  Categoría:{' '}
                  <strong>{STATUS_CATEGORY_LABELS[consultStatus.category]}</strong> ·
                  Vigencia:{' '}
                  <strong>
                    {consultStatus.validityMode === 'fixed_term' &&
                    consultStatus.defaultValidityDays
                      ? `${consultStatus.defaultValidityDays} días`
                      : 'Indefinida'}
                  </strong>{' '}
                  · Prioridad: {consultStatus.additionalConfig?.displayPriority ?? 10}
                </p>
                {consultStatus.additionalConfig?.technicalNotes && (
                  <p className="mt-1 text-ink-muted break-words">
                    Notas técnicas: {consultStatus.additionalConfig.technicalNotes}
                  </p>
                )}
              </div>

              <div className="border-t border-hairline pt-3">
                <p className="font-semibold text-navy-deep uppercase tracking-wider text-[11px]">
                  Espacios habilitados en Mi Espacio
                </p>
                <p className="mt-1 text-ink">
                  {resolveUserInstitutionalSections(
                    {
                      institutionalStatusId: consultStatus.statusId,
                      institutionalStatusIds: [consultStatus.statusId],
                      allowedDocTiers: consultStatus.grantsMemberDocTiers,
                    },
                    [consultStatus],
                  )
                    .map(
                      (k) =>
                        INSTITUTIONAL_MEMBER_SECTIONS.find((s) => s.key === k)?.label ||
                        k,
                    )
                    .join(' · ') || 'Ningún espacio especializado'}
                </p>
              </div>

              <div className="border-t border-hairline pt-3 space-y-1">
                <p className="font-semibold text-navy-deep uppercase tracking-wider text-[11px]">
                  Condiciones de acceso y modo de asignación
                </p>
                <p>
                  Modo:{' '}
                  <strong>
                    {STATUS_ASSIGNMENT_MODE_LABELS[
                      consultStatus.assignmentMode || 'manual'
                    ]}
                  </strong>
                </p>
                <p className="text-ink-muted">
                  Requiere ciudadanía aprobada:{' '}
                  {consultStatus.accessConditions?.requireApprovedCitizenship
                    ? 'Sí'
                    : 'No'}{' '}
                  · Categorías permitidas:{' '}
                  {consultStatus.accessConditions?.allowedAccountCategories?.length
                    ? consultStatus.accessConditions.allowedAccountCategories
                        .map((c) => ACCOUNT_CATEGORY_LABELS_ES[c] || c)
                        .join(', ')
                    : 'Cualquiera'}
                </p>
                {consultStatus.accessConditions?.requiredExistingStatusIds?.length ? (
                  <p className="text-ink-muted">
                    Requiere condiciones previas:{' '}
                    {consultStatus.accessConditions.requiredExistingStatusIds
                      .map(
                        (id) =>
                          statuses.find((s) => s.statusId === id)?.name || id,
                      )
                      .join(', ')}
                  </p>
                ) : null}
              </div>

              {consultStatus.automaticRule?.enabled && (
                <div className="border-t border-hairline pt-3 space-y-1">
                  <p className="font-semibold text-navy-deep uppercase tracking-wider text-[11px]">
                    Regla automática configurada
                  </p>
                  <p>
                    Evento:{' '}
                    <strong>
                      {STATUS_AUTO_EVENT_LABELS[consultStatus.automaticRule.eventType]}
                    </strong>
                  </p>
                  {consultStatus.automaticRule.serviceId && (
                    <p className="text-ink-muted">
                      Servicio documental:{' '}
                      {docServices.find(
                        (d) => d.serviceId === consultStatus.automaticRule?.serviceId,
                      )?.name ||
                        consultStatus.automaticRule.serviceName ||
                        consultStatus.automaticRule.serviceId}
                    </p>
                  )}
                  <p className="text-ink-muted">
                    Al anular/revocar documento origen:{' '}
                    {
                      STATUS_REVERSAL_RULE_LABELS[
                        consultStatus.automaticRule.onEventReversed
                      ]
                    }
                  </p>
                </div>
              )}

              <div className="border-t border-hairline pt-3 space-y-1">
                <p className="font-semibold text-navy-deep uppercase tracking-wider text-[11px]">
                  Servicios que exigen esta condición para solicitarse
                </p>
                {(() => {
                  const requiring = docServices.filter((svc) =>
                    svc.requiredStatusIds?.includes(consultStatus.statusId),
                  );
                  if (requiring.length === 0) {
                    return (
                      <p className="text-ink-muted">
                        Ningún servicio documental exige actualmente esta condición como requisito.
                      </p>
                    );
                  }
                  return (
                    <ul className="space-y-1 text-ink">
                      {requiring.map((svc) => (
                        <li key={svc.serviceId}>
                          {svc.name} ({svc.code})
                        </li>
                      ))}
                    </ul>
                  );
                })()}
              </div>

              <div className="border-t border-hairline pt-3 space-y-1">
                <p className="font-semibold text-navy-deep uppercase tracking-wider text-[11px]">
                  Servicios documentales que conceden esta condición (Efectos institucionales)
                </p>
                {(() => {
                  const granting = docServices.filter(
                    (svc) =>
                      svc.institutionalEffects?.mode === 'grant_statuses' &&
                      svc.institutionalEffects.grantStatusIds.includes(
                        consultStatus.statusId,
                      ),
                  );
                  if (granting.length === 0) {
                    return (
                      <p className="text-ink-muted">
                        Ningún servicio documental concede esta condición desde su configuración institucional.
                      </p>
                    );
                  }
                  return (
                    <ul className="space-y-1 text-ink">
                      {granting.map((svc) => (
                        <li key={svc.serviceId}>
                          {svc.name} ({svc.code}) · Disparador:{' '}
                          {svc.institutionalEffects?.triggerEvent === 'application_approved'
                            ? 'Al aprobar solicitud'
                            : svc.institutionalEffects?.triggerEvent === 'either'
                              ? 'Aprobación o emisión'
                              : 'Al emitir documento'}
                        </li>
                      ))}
                    </ul>
                  );
                })()}
              </div>

              <div className="border-t border-hairline pt-3 space-y-2">
                <p className="font-semibold text-navy-deep uppercase tracking-wider text-[11px]">
                  Historial de modificaciones de la definición
                </p>
                {!consultStatus.modificationHistory?.length ? (
                  <p className="text-ink-muted">
                    Registro anterior a la trazabilidad detallada.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto border border-hairline bg-canvas p-3">
                    {consultStatus.modificationHistory
                      .slice()
                      .reverse()
                      .map((entry, idx) => (
                        <div key={`${entry.changedAtISO}-${idx}`} className="text-[11px]">
                          <span className="font-mono text-ink-muted">
                            {entry.changedAtISO.slice(0, 19).replace('T', ' ')}
                          </span>{' '}
                          · <strong>{entry.changedByName}</strong> — {entry.summary}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end pt-2 border-t border-hairline">
              <button
                type="button"
                onClick={() => setConsultStatus(null)}
                className="min-h-[40px] rounded-[4px] border border-hairline bg-canvas px-4 py-2 text-xs font-medium text-ink hover:bg-surface-muted"
              >
                Cerrar consulta
              </button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(toggleTarget)}
        title={
          toggleTarget?.isActive
            ? 'Inhabilitar condición en catálogo'
            : 'Reactivar condición en catálogo'
        }
        description={
          toggleTarget?.isActive
            ? `Al inhabilitar "${toggleTarget.name}", dejará de habilitar nuevos permisos o asignaciones automáticas, pero se conservarán íntegramente los expedientes históricos y documentos emitidos.`
            : `Al reactivar "${toggleTarget?.name}", volverá a estar operativa según su configuración vigente.`
        }
        confirmLabel={toggleTarget?.isActive ? 'Inhabilitar' : 'Reactivar'}
        isDanger={Boolean(toggleTarget?.isActive)}
        isBusy={busyAction}
        onConfirm={() => void handleConfirmToggle()}
        onCancel={() => setToggleTarget(null)}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Eliminar condición del catálogo"
        description={`Se verificará en el servidor que "${deleteTarget?.name}" esté inhabilitada y no posea asignaciones históricas ni vinculaciones activas con servicios documentales antes de su eliminación definitiva.`}
        confirmLabel="Verificar y eliminar"
        isDanger
        isBusy={busyAction}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
