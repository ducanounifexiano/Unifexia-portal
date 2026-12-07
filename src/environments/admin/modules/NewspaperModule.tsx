import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  CalendarClock,
  CheckCircle2,
  FilePlus2,
  LayoutTemplate,
  Newspaper,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { EmptyState } from '../../../components/ui/EmptyState';
import { LoadingState } from '../../../components/ui/LoadingState';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import {
  deleteNewspaperArticle,
  fetchAllNewsArticles,
  fetchNewspaperCategories,
  fetchNewspaperFrontpageConfig,
  fetchNewspaperSections,
  promoteDueScheduledNewsArticles,
  transitionNewspaperArticleStatus,
} from '../../../lib/firebase/services/newspaperService';
import {
  NEWS_STATUS_LABELS,
  isNewsArticleDueForAutoPublish,
} from '../../../lib/newspaperLogic';
import type {
  NewsArticleRecord,
  NewsArticleStatus,
  NewspaperCategoryRecord,
  NewspaperFrontpageConfig,
  NewspaperSectionRecord,
} from '../../../types/portal';
import { NewspaperCatalogView } from './newspaper/NewspaperCatalogView';
import { NewspaperEditorView } from './newspaper/NewspaperEditorView';
import { NewspaperFrontpageView } from './newspaper/NewspaperFrontpageView';

type NewspaperTabKey =
  | 'create'
  | 'publications'
  | 'catalog'
  | 'frontpage'
  | 'drafts_review'
  | 'archive';

export function NewspaperModule() {
  const { user, hasGranularPermission } = useFirebase();

  const canEdit = hasGranularPermission('editNewspaperArticles');
  const canReview = hasGranularPermission('reviewApproveNewspaper');
  const canPublish = hasGranularPermission('publishScheduleNewspaper');

  const [activeTab, setActiveTab] = useState<NewspaperTabKey>('publications');
  const [loading, setLoading] = useState(true);
  const [articles, setArticles] = useState<NewsArticleRecord[]>([]);
  const [sections, setSections] = useState<NewspaperSectionRecord[]>([]);
  const [categories, setCategories] = useState<NewspaperCategoryRecord[]>([]);
  const [frontpageConfig, setFrontpageConfig] =
    useState<NewspaperFrontpageConfig | null>(null);

  const [editingArticle, setEditingArticle] = useState<NewsArticleRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | NewsArticleStatus>('all');
  const [sectionFilter, setSectionFilter] = useState<string>('all');

  const [deleteTarget, setDeleteTarget] = useState<NewsArticleRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [promoting, setPromoting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [artsRes, secsRes, catsRes, cfgRes] = await Promise.all([
        fetchAllNewsArticles(),
        fetchNewspaperSections(false),
        fetchNewspaperCategories(false),
        fetchNewspaperFrontpageConfig(),
      ]);
      setArticles(artsRes);
      setSections(secsRes);
      setCategories(catsRes);
      setFrontpageConfig(cfgRes);

      if (canPublish && user?.uid && user?.email) {
        const dueCount = artsRes.filter((a) => isNewsArticleDueForAutoPublish(a)).length;
        if (dueCount > 0) {
          const promoted = await promoteDueScheduledNewsArticles(
            artsRes,
            user.uid,
            user.email,
          );
          if (promoted > 0) {
            setArticles(await fetchAllNewsArticles());
            setFeedback({
              type: 'ok',
              text: `${promoted} ${
                promoted === 1 ? 'publicación programada pasó' : 'publicaciones programadas pasaron'
              } automáticamente a estado Publicada al cumplirse su fecha y hora.`,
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
            : 'No fue posible cargar la redacción del Periódico Institucional.',
      });
    } finally {
      setLoading(false);
    }
  }, [canPublish, user?.uid, user?.email]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const counts = useMemo(() => {
    const published = articles.filter((a) => a.status === 'published').length;
    const draftsReview = articles.filter((a) =>
      ['draft', 'in_review', 'approved', 'scheduled'].includes(a.status),
    ).length;
    const archived = articles.filter(
      (a) => a.status === 'archived' || a.status === 'withdrawn',
    ).length;
    const dueScheduled = articles.filter((a) => isNewsArticleDueForAutoPublish(a)).length;
    return { published, draftsReview, archived, dueScheduled };
  }, [articles]);

  const filteredList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return articles.filter((art) => {
      if (activeTab === 'publications') {
        if (statusFilter !== 'all' && art.status !== statusFilter) return false;
      } else if (activeTab === 'drafts_review') {
        if (!['draft', 'in_review', 'approved', 'scheduled'].includes(art.status)) {
          return false;
        }
      } else if (activeTab === 'archive') {
        if (!['archived', 'withdrawn'].includes(art.status)) return false;
      }

      if (sectionFilter !== 'all' && art.sectionId !== sectionFilter) {
        return false;
      }

      if (!q) return true;
      return (
        art.headline.toLowerCase().includes(q) ||
        (art.subtitle || '').toLowerCase().includes(q) ||
        (art.sectionName || '').toLowerCase().includes(q) ||
        art.category.toLowerCase().includes(q) ||
        art.authorOrDepartment.toLowerCase().includes(q)
      );
    });
  }, [articles, activeTab, statusFilter, sectionFilter, searchQuery]);

  const handleManualPromote = async () => {
    if (!user?.uid || !user?.email) return;
    setPromoting(true);
    try {
      const promoted = await promoteDueScheduledNewsArticles(
        articles,
        user.uid,
        user.email,
      );
      setFeedback({
        type: 'ok',
        text:
          promoted > 0
            ? `Se publicaron ${promoted} ediciones programadas vencidas.`
            : 'No había publicaciones programadas vencidas pendientes.',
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

  const handleQuickArchiveOrWithdraw = async (
    art: NewsArticleRecord,
    nextStatus: NewsArticleStatus,
  ) => {
    if (!user?.email) return;
    try {
      await transitionNewspaperArticleStatus({
        article: art,
        nextStatus,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      setFeedback({
        type: 'ok',
        text: `"${art.headline}" pasó a estado ${NEWS_STATUS_LABELS[nextStatus]}.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible actualizar el estado.',
      });
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || !user?.email) return;
    setDeleting(true);
    try {
      await deleteNewspaperArticle(deleteTarget, user.uid, user.email);
      setDeleteTarget(null);
      setFeedback({
        type: 'ok',
        text: `Publicación "${deleteTarget.headline}" eliminada definitivamente.`,
      });
      await loadAll();
    } catch (err) {
      setDeleteTarget(null);
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible eliminar el artículo.',
      });
    } finally {
      setDeleting(false);
    }
  };

  if (loading) {
    return <LoadingState message="Cargando redacción del Periódico Institucional..." />;
  }

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-4">
        <div>
          <h3 className="font-serif text-2xl font-semibold text-ink">
            Periódico Institucional — Redacción Editorial
          </h3>
          <p className="mt-1 text-sm text-ink-muted">
            Módulo editorial independiente para creación, revisión, portada, programación y publicación abierta.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canEdit && (
            <button
              type="button"
              onClick={() => {
                setEditingArticle(null);
                setActiveTab('create');
              }}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-accent text-accent-ink hover:bg-accent-hover min-h-[38px]"
            >
              <FilePlus2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Crear publicación</span>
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

      {/* Subnavegación de 6 secciones obligatorias */}
      <nav
        aria-label="Secciones del Periódico Institucional"
        className="flex flex-wrap gap-2 border-b border-hairline pb-3"
      >
        {[
          {
            key: 'create' as const,
            label: editingArticle ? 'Editar publicación' : 'Crear publicación',
            show: canEdit || Boolean(editingArticle),
          },
          {
            key: 'publications' as const,
            label: `Publicaciones (${articles.length})`,
            show: true,
          },
          {
            key: 'catalog' as const,
            label: `Secciones y categorías (${sections.length + categories.length})`,
            show: true,
          },
          {
            key: 'frontpage' as const,
            label: 'Portada del periódico',
            show: true,
          },
          {
            key: 'drafts_review' as const,
            label: `Borradores y revisiones (${counts.draftsReview})`,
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
                    setEditingArticle(null);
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
              Hay <strong>{counts.dueScheduled}</strong> publicación(es) programada(s) cuya fecha y hora ya se cumplieron.
            </span>
          </div>
          <button
            type="button"
            disabled={promoting}
            onClick={() => void handleManualPromote()}
            className="px-3.5 py-1.5 font-semibold bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-50"
          >
            {promoting ? 'Publicando...' : 'Publicar programadas vencidas'}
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
        <NewspaperEditorView
          key={editingArticle?.articleId || 'new_article'}
          article={editingArticle}
          sections={sections}
          categories={categories}
          onSaved={async (msg) => {
            setFeedback({ type: 'ok', text: msg });
            setEditingArticle(null);
            setActiveTab('publications');
            await loadAll();
          }}
          onCancel={() => {
            setEditingArticle(null);
            setActiveTab('publications');
          }}
        />
      )}

      {activeTab === 'catalog' && (
        <NewspaperCatalogView
          sections={sections}
          categories={categories}
          articles={articles}
          onRefresh={loadAll}
          onOpenArticle={(art) => {
            setEditingArticle(art);
            setActiveTab('create');
          }}
        />
      )}

      {activeTab === 'frontpage' && (
        <NewspaperFrontpageView
          config={frontpageConfig}
          articles={articles}
          sections={sections}
          onRefresh={loadAll}
        />
      )}

      {(activeTab === 'publications' ||
        activeTab === 'drafts_review' ||
        activeTab === 'archive') && (
        <div className="space-y-4">
          {/* Resumen rápido + filtros */}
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
                placeholder="Buscar por titular, autor, sección o categoría..."
                className="w-full border border-hairline bg-surface pl-8 pr-3 py-2 text-xs"
              />
            </div>

            <div>
              <select
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
                className="w-full border border-hairline bg-surface px-3 py-2 text-xs"
              >
                <option value="all">Todas las secciones</option>
                {sections.map((s) => (
                  <option key={s.sectionId} value={s.sectionId}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>

            {activeTab === 'publications' ? (
              <div>
                <select
                  value={statusFilter}
                  onChange={(e) =>
                    setStatusFilter(e.target.value as 'all' | NewsArticleStatus)
                  }
                  className="w-full border border-hairline bg-surface px-3 py-2 text-xs"
                >
                  <option value="all">Todos los estados</option>
                  {(Object.keys(NEWS_STATUS_LABELS) as NewsArticleStatus[]).map((st) => (
                    <option key={st} value={st}>
                      {NEWS_STATUS_LABELS[st]}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div className="flex items-center text-xs text-ink-muted font-mono tabular-nums px-2">
                {filteredList.length} registros
              </div>
            )}
          </div>

          {filteredList.length === 0 ? (
            <EmptyState
              title={
                activeTab === 'drafts_review'
                  ? 'Sin borradores ni revisiones pendientes'
                  : activeTab === 'archive'
                    ? 'Archivo editorial vacío'
                    : 'No se encontraron publicaciones editoriales'
              }
              description="Cree una nueva publicación o ajuste los filtros de búsqueda para consultar registros."
            />
          ) : (
            <div className="border border-hairline bg-surface divide-y divide-hairline">
              {filteredList.map((art) => (
                <article
                  key={art.articleId}
                  className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 min-w-0"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <span className="font-semibold text-ink">
                        {NEWS_STATUS_LABELS[art.status]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="text-gold font-medium">
                        {art.sectionName || art.category}
                      </span>
                      {art.categoryNames && art.categoryNames.length > 0 && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{art.categoryNames.join(', ')}</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {art.publishedAt || 'Sin fecha'}
                      </span>
                      {art.status === 'scheduled' && art.scheduledAtISO && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono text-accent">
                            Programada: {art.scheduledAtISO.slice(0, 16).replace('T', ' ')} UTC
                          </span>
                        </>
                      )}
                    </div>
                    <h4 className="font-serif text-lg sm:text-xl font-semibold text-ink break-words">
                      {art.headline}
                    </h4>
                    <p className="text-xs text-ink-muted">
                      {art.authorOrDepartment}
                      {art.reviewNotes && (
                        <span className="ml-2 text-bronze">
                          · Obs: {art.reviewNotes.slice(0, 90)}
                        </span>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {(canEdit || canReview || canPublish) && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingArticle(art);
                          setActiveTab('create');
                        }}
                        className="px-3 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas text-ink"
                      >
                        Abrir / Editar
                      </button>
                    )}

                    {canReview && art.status === 'in_review' && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleQuickArchiveOrWithdraw(art, 'approved')
                        }
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs border border-green/40 text-green hover:bg-green-soft"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Aprobar</span>
                      </button>
                    )}

                    {canPublish && art.status === 'published' && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleQuickArchiveOrWithdraw(art, 'withdrawn')
                        }
                        className="px-3 py-1.5 text-xs border border-bronze/50 text-ink hover:bg-surface-muted"
                      >
                        Retirar
                      </button>
                    )}

                    {canPublish &&
                      (art.status === 'published' ||
                        art.status === 'withdrawn' ||
                        art.status === 'approved') && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleQuickArchiveOrWithdraw(art, 'archived')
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
                        onClick={() => setDeleteTarget(art)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs border border-danger/40 text-danger hover:bg-surface-muted"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Eliminar</span>
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Meta resumen discreto */}
      <div className="border-t border-hairline pt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <Newspaper className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
          <span>Publicadas: {counts.published} · En flujo: {counts.draftsReview} · Archivo/Retiradas: {counts.archived}</span>
        </span>
        {frontpageConfig?.updatedByName && (
          <span className="inline-flex items-center gap-1">
            <LayoutTemplate className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Portada curada por {frontpageConfig.updatedByName}</span>
          </span>
        )}
      </div>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Eliminar publicación del Periódico Institucional"
        description={
          deleteTarget
            ? `¿Confirma eliminar definitivamente "${deleteTarget.headline}"? Esta acción no puede deshacerse.`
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
