import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  FilePlus2,
  Megaphone,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { EmptyState } from '../../../components/ui/EmptyState';
import { LoadingState } from '../../../components/ui/LoadingState';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import {
  fetchAllInstitutionalStatuses,
  fetchAllUsers,
} from '../../../lib/firebase/services/adminService';
import { fetchAllIssuingActors } from '../../../lib/firebase/services/centroFirmasService';
import {
  deleteOfficialCommunication,
  fetchAllCommunicationAcks,
  fetchAllOfficialCommunications,
  fetchCommunicationCategories,
  fetchCommunicationTypes,
  promoteDueScheduledCommunications,
  transitionCommunicationStatus,
} from '../../../lib/firebase/services/communicationsService';
import {
  COMM_AUDIENCE_LABELS,
  COMM_PLACEMENT_LABELS,
  COMM_STATUS_LABELS,
  isCommunicationDueForAutoPublish,
  isCommunicationExpired,
  resolveCommunicationAudienceType,
  resolveCommunicationPlacement,
} from '../../../lib/communicationsLogic';
import type {
  CommunicationCategoryRecord,
  CommunicationReadAckRecord,
  CommunicationStatus,
  CommunicationTypeRecord,
  InstitutionalStatusRecord,
  IssuingActorRecord,
  OfficialCommunicationRecord,
  UserAccountRecord,
} from '../../../types/portal';
import { CommunicationsAudienceView } from './communications/CommunicationsAudienceView';
import { CommunicationsCatalogView } from './communications/CommunicationsCatalogView';
import { CommunicationsEditorView } from './communications/CommunicationsEditorView';

type CommTabKey =
  | 'create'
  | 'published'
  | 'drafts'
  | 'scheduled'
  | 'audiences'
  | 'catalog'
  | 'archive';

interface CommunicationsModuleProps {
  onNavigate?: (path: string) => void;
}

export function CommunicationsModule({ onNavigate }: CommunicationsModuleProps) {
  const { user, hasGranularPermission } = useFirebase();

  const canEdit = hasGranularPermission('editCommunications');
  const canReview = hasGranularPermission('reviewApproveCommunications');
  const canPublish = hasGranularPermission('publishScheduleCommunications');

  const [activeTab, setActiveTab] = useState<CommTabKey>('published');
  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState<OfficialCommunicationRecord[]>([]);
  const [categories, setCategories] = useState<CommunicationCategoryRecord[]>([]);
  const [types, setTypes] = useState<CommunicationTypeRecord[]>([]);
  const [actors, setActors] = useState<IssuingActorRecord[]>([]);
  const [statuses, setStatuses] = useState<InstitutionalStatusRecord[]>([]);
  const [users, setUsers] = useState<UserAccountRecord[]>([]);
  const [readAcks, setReadAcks] = useState<CommunicationReadAckRecord[]>([]);

  const [editingComm, setEditingComm] = useState<OfficialCommunicationRecord | null>(
    null,
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [audienceFilter, setAudienceFilter] = useState('all');

  const [deleteTarget, setDeleteTarget] =
    useState<OfficialCommunicationRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [
        commsRes,
        catsRes,
        typesRes,
        actorsRes,
        statusesRes,
        usersRes,
        acksRes,
      ] = await Promise.all([
        fetchAllOfficialCommunications(),
        fetchCommunicationCategories(),
        fetchCommunicationTypes(),
        fetchAllIssuingActors().catch(() => [] as IssuingActorRecord[]),
        fetchAllInstitutionalStatuses().catch(() => [] as InstitutionalStatusRecord[]),
        fetchAllUsers().catch(() => [] as UserAccountRecord[]),
        fetchAllCommunicationAcks().catch(() => [] as CommunicationReadAckRecord[]),
      ]);

      setItems(commsRes);
      setCategories(catsRes);
      setTypes(typesRes);
      setActors(actorsRes);
      setStatuses(statusesRes);
      setUsers(usersRes);
      setReadAcks(acksRes);

      if (canPublish && user?.uid && user?.email) {
        const dueCount = commsRes.filter((c) =>
          isCommunicationDueForAutoPublish(c),
        ).length;
        if (dueCount > 0) {
          const promoted = await promoteDueScheduledCommunications(
            commsRes,
            user.uid,
            user.email,
          );
          if (promoted > 0) {
            setItems(await fetchAllOfficialCommunications());
            setFeedback({
              type: 'ok',
              text: `${promoted} comunicado(s) programado(s) pasaron automáticamente a Publicado al cumplirse su fecha y hora.`,
            });
          }
        }
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible cargar Comunicados Oficiales.',
      });
    } finally {
      setLoading(false);
    }
  }, [canPublish, user?.uid, user?.email]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const counts = useMemo(() => {
    const published = items.filter((c) => c.status === 'published').length;
    const drafts = items.filter((c) =>
      ['draft', 'pending_review', 'approved'].includes(c.status),
    ).length;
    const scheduled = items.filter((c) => c.status === 'scheduled').length;
    const archived = items.filter((c) =>
      ['archived', 'withdrawn'].includes(c.status),
    ).length;
    const dueScheduled = items.filter((c) =>
      isCommunicationDueForAutoPublish(c),
    ).length;
    return { published, drafts, scheduled, archived, dueScheduled };
  }, [items]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return items.filter((comm) => {
      if (activeTab === 'published' && comm.status !== 'published') return false;
      if (
        activeTab === 'drafts' &&
        !['draft', 'pending_review', 'approved'].includes(comm.status)
      ) {
        return false;
      }
      if (activeTab === 'scheduled' && comm.status !== 'scheduled') return false;
      if (
        activeTab === 'archive' &&
        !['archived', 'withdrawn'].includes(comm.status)
      ) {
        return false;
      }

      if (typeFilter !== 'all' && comm.communicationTypeId !== typeFilter) {
        return false;
      }
      if (
        audienceFilter !== 'all' &&
        resolveCommunicationAudienceType(comm) !== audienceFilter
      ) {
        return false;
      }
      if (!q) return true;
      return (
        comm.referenceCode.toLowerCase().includes(q) ||
        comm.title.toLowerCase().includes(q) ||
        comm.issuingAuthority.toLowerCase().includes(q)
      );
    });
  }, [items, activeTab, typeFilter, audienceFilter, searchQuery]);

  const handleManualPromote = async () => {
    if (!user?.uid || !user?.email) return;
    setPromoting(true);
    try {
      const promoted = await promoteDueScheduledCommunications(
        items,
        user.uid,
        user.email,
      );
      setFeedback({
        type: 'ok',
        text:
          promoted > 0
            ? `Se publicaron ${promoted} comunicados programados vencidos.`
            : 'No había comunicados programados vencidos pendientes.',
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al ejecutar programación.',
      });
    } finally {
      setPromoting(false);
    }
  };

  const handleQuickTransition = async (
    comm: OfficialCommunicationRecord,
    nextStatus: CommunicationStatus,
  ) => {
    if (!user?.email) return;
    try {
      await transitionCommunicationStatus({
        communication: comm,
        nextStatus,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      setFeedback({
        type: 'ok',
        text: `Comunicado ${comm.referenceCode} movido a ${COMM_STATUS_LABELS[nextStatus]}.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible cambiar el estado.',
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !user?.email) return;
    setDeleting(true);
    try {
      await deleteOfficialCommunication(deleteTarget, user.uid, user.email);
      setDeleteTarget(null);
      setFeedback({
        type: 'ok',
        text: `Comunicado ${deleteTarget.referenceCode} eliminado definitivamente.`,
      });
      await loadAll();
    } catch (err) {
      setDeleteTarget(null);
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al eliminar el comunicado.',
      });
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return <LoadingState message="Cargando Comunicados Oficiales..." />;
  }

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-4">
        <div>
          <h3 className="font-serif text-2xl font-semibold text-ink">
            Comunicados Oficiales — Emisión y Distribución
          </h3>
          <p className="mt-1 text-sm text-ink-muted">
            Módulo administrativo independiente vinculado al Centro de Firmas y Sellos y segmentación oficial por audiencias reales.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setEditingComm(null);
                setActiveTab('create');
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-accent text-accent-ink hover:bg-accent-hover min-h-[38px]"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Crear comunicado</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadAll()}
            className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-surface-muted min-h-[38px]"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Actualizar</span>
          </button>
        </div>
      </div>

      {/* Subnavegación de 7 secciones obligatorias */}
      <nav
        aria-label="Secciones de Comunicados Oficiales"
        className="flex flex-wrap gap-2 border-b border-hairline pb-3"
      >
        {[
          {
            key: 'create' as const,
            label: editingComm ? 'Editar comunicado' : 'Crear comunicado',
            show: canEdit || Boolean(editingComm),
          },
          {
            key: 'published' as const,
            label: `Comunicados publicados (${counts.published})`,
            show: true,
          },
          {
            key: 'drafts' as const,
            label: `Borradores y revisión (${counts.drafts})`,
            show: true,
          },
          {
            key: 'scheduled' as const,
            label: `Programados (${counts.scheduled})`,
            show: true,
          },
          {
            key: 'audiences' as const,
            label: 'Destinatarios y distribución',
            show: true,
          },
          {
            key: 'catalog' as const,
            label: `Categorías y tipos (${categories.length + types.length})`,
            show: true,
          },
          {
            key: 'archive' as const,
            label: `Archivo (${counts.archived})`,
            show: true,
          },
        ]
          .filter((item) => item.show)
          .map((item) => {
            const isActive = activeTab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => {
                  if (item.key === 'create' && activeTab !== 'create') {
                    setEditingComm(null);
                  }
                  setActiveTab(item.key);
                }}
                className={`px-3.5 py-2 text-xs font-medium border transition-colors min-h-[38px] ${
                  isActive
                    ? 'bg-accent text-accent-ink border-accent'
                    : 'bg-surface text-ink border-hairline hover:bg-surface-muted'
                }`}
              >
                {item.label}
              </button>
            );
          })}
      </nav>

      {counts.dueScheduled > 0 && canPublish && (
        <div className="border border-gold/50 bg-surface-muted p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-ink">
            <CalendarClock className="h-4 w-4 text-gold shrink-0" aria-hidden="true" />
            <span>
              Existen <strong>{counts.dueScheduled}</strong> comunicado(s) programado(s) vencido(s) listos para emisión.
            </span>
          </div>
          <button
            type="button"
            disabled={promoting}
            onClick={() => void handleManualPromote()}
            className="px-3.5 py-1.5 font-semibold bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-50"
          >
            {promoting ? 'Emitiendo...' : 'Publicar programados vencidos'}
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`border p-4 text-sm ${
            feedback.type === 'ok'
              ? 'border-accent/30 bg-surface-muted text-ink'
              : 'border-danger/40 bg-surface-muted text-danger'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {activeTab === 'create' && (
        <CommunicationsEditorView
          key={editingComm?.commId || 'new_comm'}
          communication={editingComm}
          categories={categories}
          types={types}
          issuingActors={actors}
          institutionalStatuses={statuses}
          users={users}
          readAcks={readAcks}
          onNavigateToCentroFirmas={
            onNavigate ? () => onNavigate('/admin/centro-firmas-sellos') : undefined
          }
          onSaved={async (msg) => {
            setFeedback({ type: 'ok', text: msg });
            setEditingComm(null);
            setActiveTab('published');
            await loadAll();
          }}
          onCancel={() => {
            setEditingComm(null);
            setActiveTab('published');
          }}
        />
      )}

      {activeTab === 'audiences' && (
        <CommunicationsAudienceView
          communications={items}
          institutionalStatuses={statuses}
          users={users}
          readAcks={readAcks}
          onOpenCommunication={(comm) => {
            setEditingComm(comm);
            setActiveTab('create');
          }}
        />
      )}

      {activeTab === 'catalog' && (
        <CommunicationsCatalogView
          categories={categories}
          types={types}
          communications={items}
          onRefresh={loadAll}
        />
      )}

      {(activeTab === 'published' ||
        activeTab === 'drafts' ||
        activeTab === 'scheduled' ||
        activeTab === 'archive') && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-surface-muted border border-hairline p-4">
            <div className="md:col-span-2 relative">
              <Search
                className="h-3.5 w-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar por código, título o autoridad emisora..."
                className="w-full border border-hairline bg-surface pl-8 pr-3 py-2 text-xs"
              />
            </div>

            <div>
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="w-full border border-hairline bg-surface px-3 py-2 text-xs"
              >
                <option value="all">Todos los tipos</option>
                {types.map((t) => (
                  <option key={t.typeId} value={t.typeId}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <select
                value={audienceFilter}
                onChange={(e) => setAudienceFilter(e.target.value)}
                className="w-full border border-hairline bg-surface px-3 py-2 text-xs"
              >
                <option value="all">Todas las audiencias</option>
                {(
                  Object.keys(COMM_AUDIENCE_LABELS) as (keyof typeof COMM_AUDIENCE_LABELS)[]
                ).map((aud) => (
                  <option key={aud} value={aud}>
                    {COMM_AUDIENCE_LABELS[aud]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredList.length === 0 ? (
            <EmptyState
              title="Sin comunicados en esta vista"
              description="Los comunicados publicados para audiencia pública aparecen en el Portal; los dirigidos a cuentas específicas, estados institucionales o ciudadanos se muestran únicamente en Mi Espacio."
            />
          ) : (
            <div className="border border-hairline bg-surface divide-y divide-hairline">
              {filteredList.map((comm) => {
                const aud = resolveCommunicationAudienceType(comm);
                const pl = resolveCommunicationPlacement(comm);
                const expired = isCommunicationExpired(comm);
                const ackCount = readAcks.filter(
                  (a) => a.commId === comm.commId,
                ).length;
                return (
                  <article
                    key={comm.commId}
                    className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                        <span className="font-mono font-semibold text-gold">
                          {comm.referenceCode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <strong className="text-ink">
                          {COMM_STATUS_LABELS[comm.status]}
                        </strong>
                        <span aria-hidden="true">·</span>
                        <span>{COMM_PLACEMENT_LABELS[pl]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{COMM_AUDIENCE_LABELS[aud]}</span>
                        {comm.publishedAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {comm.publishedAt}
                            </span>
                          </>
                        )}
                        {expired && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-danger font-semibold">Vencido</span>
                          </>
                        )}
                        {comm.status === 'scheduled' && comm.scheduledAtISO && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono text-accent">
                              Programado: {comm.scheduledAtISO.slice(0, 16).replace('T', ' ')} UTC
                            </span>
                          </>
                        )}
                      </div>
                      <h4 className="font-serif text-lg sm:text-xl font-semibold text-ink break-words">
                        {comm.title}
                      </h4>
                      <p className="text-xs text-ink-muted">
                        Emisor: <span className="text-ink">{comm.issuingAuthority}</span>
                        {comm.requireReadAck && (
                          <span className="ml-2 font-mono">
                            · {ackCount} confirmaciones de lectura
                          </span>
                        )}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {(canEdit || canReview || canPublish) && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingComm(comm);
                            setActiveTab('create');
                          }}
                          className="px-3 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas text-ink"
                        >
                          Abrir / Editar
                        </button>
                      )}

                      {canReview && comm.status === 'pending_review' && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickTransition(comm, 'approved')
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs border border-green/40 text-green hover:bg-green-soft"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Aprobar</span>
                        </button>
                      )}

                      {canPublish && comm.status === 'published' && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickTransition(comm, 'withdrawn')
                          }
                          className="px-3 py-1.5 text-xs border border-bronze/50 text-ink hover:bg-surface-muted"
                        >
                          Retirar
                        </button>
                      )}

                      {canPublish &&
                        (comm.status === 'published' ||
                          comm.status === 'withdrawn' ||
                          comm.status === 'approved') && (
                          <button
                            type="button"
                            onClick={() =>
                              void handleQuickTransition(comm, 'archived')
                            }
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs border border-hairline text-ink-muted hover:text-ink hover:bg-surface-muted"
                          >
                            <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Archivar</span>
                          </button>
                        )}

                      {canPublish && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(comm)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs border border-danger/40 text-danger hover:bg-surface-muted"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Eliminar</span>
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div className="border-t border-hairline pt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <Megaphone className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          <span>
            Publicados: {counts.published} · Borradores/revisión: {counts.drafts} · Programados: {counts.scheduled} · Archivo/retirados: {counts.archived}
          </span>
        </span>
      </div>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Eliminar comunicado oficial"
        description={
          deleteTarget
            ? `¿Confirma eliminar definitivamente "${deleteTarget.title}" (${deleteTarget.referenceCode})? Esta acción no puede deshacerse.`
            : ''
        }
        isDanger
        isBusy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
