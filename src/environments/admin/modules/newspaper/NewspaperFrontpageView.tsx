import { useMemo, useState } from 'react';
import { LayoutTemplate, Save } from 'lucide-react';
import { useFirebase } from '../../../../lib/firebase/FirebaseProvider';
import { saveNewspaperFrontpageConfig } from '../../../../lib/firebase/services/newspaperService';
import {
  assembleNewspaperFrontpage,
  isNewsArticlePubliclyVisible,
} from '../../../../lib/newspaperLogic';
import type {
  NewsArticleRecord,
  NewspaperFrontpageConfig,
  NewspaperSectionRecord,
} from '../../../../types/portal';

interface NewspaperFrontpageViewProps {
  config: NewspaperFrontpageConfig | null;
  articles: NewsArticleRecord[];
  sections: NewspaperSectionRecord[];
  onRefresh: () => Promise<void>;
}

export function NewspaperFrontpageView({
  config,
  articles,
  sections,
  onRefresh,
}: NewspaperFrontpageViewProps) {
  const { user, hasGranularPermission } = useFirebase();
  const canManage = hasGranularPermission('manageNewspaperFrontpage');

  const publishedPool = useMemo(
    () =>
      articles
        .filter((a) => isNewsArticlePubliclyVisible(a))
        .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || '')),
    [articles],
  );

  const [leadArticleId, setLeadArticleId] = useState(config?.leadArticleId || '');
  const [featuredArticleIds, setFeaturedArticleIds] = useState<string[]>(
    config?.featuredArticleIds || [],
  );
  const [recentOrder, setRecentOrder] = useState<'publishedAt_desc' | 'manual'>(
    config?.recentOrder || 'publishedAt_desc',
  );
  const [recentLimit, setRecentLimit] = useState<number>(config?.recentLimit || 9);
  const [visibleSectionIds, setVisibleSectionIds] = useState<string[]>(
    config?.visibleSectionIds || [],
  );
  const [selectedArticleIds, setSelectedArticleIds] = useState<string[]>(
    config?.selectedArticleIds || [],
  );
  const [showArchiveSection, setShowArchiveSection] = useState<boolean>(
    config?.showArchiveSection ?? true,
  );

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const toggleFeatured = (id: string) => {
    setFeaturedArticleIds((prev) =>
      prev.includes(id)
        ? prev.filter((item) => item !== id)
        : prev.length < 6
          ? [...prev, id]
          : prev,
    );
  };

  const toggleSelected = (id: string) => {
    setSelectedArticleIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const toggleSection = (secId: string) => {
    setVisibleSectionIds((prev) =>
      prev.includes(secId) ? prev.filter((item) => item !== secId) : [...prev, secId],
    );
  };

  const previewFrontpage = useMemo(
    () =>
      assembleNewspaperFrontpage({
        publishedArticles: publishedPool,
        config: {
          configId: 'frontpage',
          leadArticleId,
          featuredArticleIds,
          recentOrder,
          recentLimit,
          visibleSectionIds,
          selectedArticleIds,
          showArchiveSection,
          updatedByUid: '',
          updatedByName: '',
          updatedAt: null,
        },
      }),
    [
      publishedPool,
      leadArticleId,
      featuredArticleIds,
      recentOrder,
      recentLimit,
      visibleSectionIds,
      selectedArticleIds,
      showArchiveSection,
    ],
  );

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setSaving(true);
    setFeedback(null);
    try {
      await saveNewspaperFrontpageConfig({
        leadArticleId,
        featuredArticleIds,
        recentOrder,
        recentLimit,
        visibleSectionIds,
        selectedArticleIds,
        showArchiveSection,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      setFeedback({
        type: 'ok',
        text: 'Configuración de portada del Periódico Institucional guardada.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Error al guardar configuración de portada.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 min-w-0">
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

      <form onSubmit={handleSave} className="space-y-6">
        <div className="border border-hairline bg-surface p-4 sm:p-6 space-y-5">
          <div className="flex items-center gap-2 border-b border-hairline pb-3">
            <LayoutTemplate className="h-4 w-4 text-accent" aria-hidden="true" />
            <div>
              <h4 className="font-serif text-xl font-semibold text-ink">
                Composición de Portada del Periódico Institucional
              </h4>
              <p className="text-xs text-ink-muted">
                Solo las publicaciones en estado Publicada pueden fijarse en portada.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div>
              <label className="block text-xs text-ink-muted mb-1">
                Nota principal (Lead Story)
              </label>
              <select
                disabled={!canManage}
                value={leadArticleId}
                onChange={(e) => setLeadArticleId(e.target.value)}
                className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
              >
                <option value="">Automática (publicación más reciente)</option>
                {publishedPool.map((art) => (
                  <option key={art.articleId} value={art.articleId}>
                    [{art.publishedAt}] {art.headline}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Orden de notas recientes
                </label>
                <select
                  disabled={!canManage}
                  value={recentOrder}
                  onChange={(e) =>
                    setRecentOrder(e.target.value as 'publishedAt_desc' | 'manual')
                  }
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                >
                  <option value="publishedAt_desc">Cronológico (más recientes)</option>
                  <option value="manual">Selección manual prioritaria</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Límite en bloque reciente
                </label>
                <input
                  type="number"
                  min={1}
                  max={24}
                  disabled={!canManage}
                  value={recentLimit}
                  onChange={(e) => setRecentLimit(Number(e.target.value))}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm font-mono"
                />
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <label className="block text-xs text-ink-muted">
              Noticias destacadas secundarias (máx. 6; si no elige ninguna, se toman automáticamente las siguientes más recientes)
            </label>
            {publishedPool.length === 0 ? (
              <p className="text-xs text-ink-muted">
                No existen artículos publicados disponibles para destacar.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto border border-hairline bg-canvas p-3">
                {publishedPool.map((art) => {
                  const isLead = art.articleId === leadArticleId;
                  const checked = featuredArticleIds.includes(art.articleId);
                  return (
                    <label
                      key={art.articleId}
                      className={`flex items-start gap-2 text-xs p-2 border ${
                        checked
                          ? 'border-accent bg-accent-soft text-ink'
                          : 'border-hairline bg-surface'
                      } ${isLead ? 'opacity-50' : ''}`}
                    >
                      <input
                        type="checkbox"
                        disabled={!canManage || isLead}
                        checked={checked}
                        onChange={() => toggleFeatured(art.articleId)}
                        className="mt-0.5"
                      />
                      <span className="min-w-0">
                        <strong className="block truncate">{art.headline}</strong>
                        <span className="text-ink-muted font-mono">
                          {art.publishedAt} · {art.sectionName || art.category}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          {recentOrder === 'manual' && publishedPool.length > 0 && (
            <div className="space-y-2">
              <label className="block text-xs text-ink-muted">
                Notas seleccionadas manualmente para el bloque principal de recientes
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-44 overflow-y-auto border border-hairline bg-canvas p-3">
                {publishedPool.map((art) => {
                  const checked = selectedArticleIds.includes(art.articleId);
                  return (
                    <label
                      key={art.articleId}
                      className={`flex items-start gap-2 text-xs p-2 border ${
                        checked
                          ? 'border-accent bg-accent-soft text-ink'
                          : 'border-hairline bg-surface'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={checked}
                        onChange={() => toggleSelected(art.articleId)}
                        className="mt-0.5"
                      />
                      <span className="min-w-0 truncate">{art.headline}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2">
            <label className="block text-xs text-ink-muted">
              Secciones visibles en el bloque reciente (sin marcar ninguna = todas las activas)
            </label>
            <div className="flex flex-wrap gap-2">
              {sections
                .filter((s) => s.status === 'active')
                .map((sec) => {
                  const checked = visibleSectionIds.includes(sec.sectionId);
                  return (
                    <label
                      key={sec.sectionId}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs border cursor-pointer ${
                        checked
                          ? 'border-accent bg-accent-soft text-accent font-semibold'
                          : 'border-hairline bg-canvas text-ink'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={!canManage}
                        checked={checked}
                        onChange={() => toggleSection(sec.sectionId)}
                      />
                      <span>{sec.name}</span>
                    </label>
                  );
                })}
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              disabled={!canManage}
              checked={showArchiveSection}
              onChange={(e) => setShowArchiveSection(e.target.checked)}
            />
            <span>Habilitar consulta de Archivo Histórico en el Periódico Institucional público</span>
          </label>

          {canManage && (
            <div className="flex justify-end pt-3 border-t border-hairline">
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{saving ? 'Guardando...' : 'Guardar composición de portada'}</span>
              </button>
            </div>
          )}
        </div>
      </form>

      {/* Resumen en vivo de cómo quedará la portada */}
      <section className="border border-hairline bg-surface-muted p-4 sm:p-6 space-y-3">
        <h5 className="font-serif text-lg font-semibold text-ink">
          Estructura resultante en edición pública
        </h5>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="border border-hairline bg-surface p-3 space-y-1">
            <span className="uppercase tracking-wider text-gold font-semibold block">
              Nota principal
            </span>
            <p className="font-serif text-base font-semibold text-ink">
              {previewFrontpage.leadStory?.headline || 'Sin nota principal'}
            </p>
          </div>
          <div className="border border-hairline bg-surface p-3 space-y-1">
            <span className="uppercase tracking-wider text-gold font-semibold block">
              Destacadas ({previewFrontpage.featuredStories.length})
            </span>
            <ul className="space-y-1 text-ink">
              {previewFrontpage.featuredStories.length === 0 ? (
                <li className="text-ink-muted">Ninguna</li>
              ) : (
                previewFrontpage.featuredStories.map((f) => (
                  <li key={f.articleId} className="truncate">
                    · {f.headline}
                  </li>
                ))
              )}
            </ul>
          </div>
          <div className="border border-hairline bg-surface p-3 space-y-1">
            <span className="uppercase tracking-wider text-gold font-semibold block">
              Bloque reciente ({previewFrontpage.recentStories.length})
            </span>
            <ul className="space-y-1 text-ink">
              {previewFrontpage.recentStories.length === 0 ? (
                <li className="text-ink-muted">Ninguna adicional</li>
              ) : (
                previewFrontpage.recentStories.slice(0, 5).map((r) => (
                  <li key={r.articleId} className="truncate">
                    · {r.headline}
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
