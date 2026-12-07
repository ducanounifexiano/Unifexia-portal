import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  FileText,
  Newspaper,
  Video,
} from 'lucide-react';
import { RichContentRenderer } from '../../../components/editorial/RichContentRenderer';
import { PublicConfiguredSections } from '../../../components/institutional/PublicConfiguredSections';
import { PublicDownloadableDocsList } from '../../../components/institutional/PublicDownloadableDocsList';
import { PublicLocationModulesBand } from '../../../components/institutional/PublicLocationModulesBand';
import { PublicPageHeader } from '../../../components/layout/PublicPageHeader';
import { EmptyState } from '../../../components/ui/EmptyState';
import {
  assembleNewspaperFrontpage,
  buildSafeVideoEmbedUrl,
} from '../../../lib/newspaperLogic';
import { isSafeRichUrl } from '../../../lib/richContent';
import type {
  DocumentServiceRecord,
  DownloadableDocumentRecord,
  InstitutionalCallRecord,
  NewsArticleRecord,
  NewspaperCategoryRecord,
  NewspaperFrontpageConfig,
  NewspaperSectionRecord,
  PortalPageConfigRecord,
} from '../../../types/portal';

interface NewspaperSectionProps {
  pageConfig?: PortalPageConfigRecord | null;
  articles: NewsArticleRecord[];
  archivedArticles?: NewsArticleRecord[];
  sections?: NewspaperSectionRecord[];
  categories?: NewspaperCategoryRecord[];
  frontpageConfig?: NewspaperFrontpageConfig | null;
  initialArticleId?: string | null;
  calls?: InstitutionalCallRecord[];
  documentServices?: DocumentServiceRecord[];
  downloadableDocs: DownloadableDocumentRecord[];
  onAccessProcedure?: (targetPath: string) => void;
  onNavigate?: (path: string) => void;
}

export function NewspaperSection({
  pageConfig,
  articles,
  archivedArticles = [],
  sections = [],
  categories = [],
  frontpageConfig = null,
  initialArticleId = null,
  calls = [],
  documentServices = [],
  downloadableDocs,
  onAccessProcedure,
  onNavigate,
}: NewspaperSectionProps) {
  const [selectedSectionId, setSelectedSectionId] = useState<string>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [editionMode, setEditionMode] = useState<'current' | 'archive'>('current');
  const [activeArticleId, setActiveArticleId] = useState<string | null>(
    initialArticleId || null,
  );
  const [lightboxImage, setLightboxImage] = useState<{
    url: string;
    caption: string;
  } | null>(null);

  useEffect(() => {
    setActiveArticleId(initialArticleId || null);
  }, [initialArticleId]);

  const header = pageConfig?.headerConfig;
  const hasCustomSections = Boolean(
    pageConfig?.replaceDefaultContent && pageConfig.sections.some((s) => s.isVisible),
  );

  const showArchive = frontpageConfig?.showArchiveSection !== false;

  const activePool = editionMode === 'archive' ? archivedArticles : articles;

  const allReadableArticles = useMemo(
    () => [...articles, ...archivedArticles],
    [articles, archivedArticles],
  );

  const openArticle = (articleId: string) => {
    setActiveArticleId(articleId);
    if (onNavigate) {
      onNavigate(`/periodico?articulo=${encodeURIComponent(articleId)}`);
    }
  };

  const closeArticle = () => {
    setActiveArticleId(null);
    if (onNavigate) {
      onNavigate('/periodico');
    }
  };

  const availableSections = useMemo(() => {
    if (sections.length > 0) return sections;
    const derived = new Map<string, string>();
    activePool.forEach((a) => {
      if (a.sectionId && a.sectionName) {
        derived.set(a.sectionId, a.sectionName);
      }
    });
    return Array.from(derived.entries()).map(([sectionId, name]) => ({
      sectionId,
      name,
    }));
  }, [sections, activePool]);

  const availableCategories = useMemo(() => {
    if (categories.length > 0) {
      return categories.map((c) => c.name);
    }
    const set = new Set<string>();
    activePool.forEach((a) => {
      if (a.categoryNames && a.categoryNames.length > 0) {
        a.categoryNames.forEach((cn) => set.add(cn));
      } else if (a.category) {
        set.add(a.category);
      }
    });
    return Array.from(set);
  }, [categories, activePool]);

  const filteredPool = useMemo(() => {
    return activePool.filter((a) => {
      if (selectedSectionId !== 'all' && a.sectionId !== selectedSectionId) {
        return false;
      }
      if (selectedCategory !== 'all') {
        const names =
          a.categoryNames && a.categoryNames.length > 0
            ? a.categoryNames
            : a.category
              ? [a.category]
              : [];
        if (!names.includes(selectedCategory)) return false;
      }
      return true;
    });
  }, [activePool, selectedSectionId, selectedCategory]);

  const isFiltered = selectedSectionId !== 'all' || selectedCategory !== 'all';

  const frontpage = useMemo(
    () =>
      assembleNewspaperFrontpage({
        publishedArticles: articles,
        config: frontpageConfig,
      }),
    [articles, frontpageConfig],
  );

  const activeArticle = useMemo(
    () => allReadableArticles.find((a) => a.articleId === activeArticleId) || null,
    [allReadableArticles, activeArticleId],
  );

  // Vista individual de lectura pública
  if (activeArticle) {
    const articlePdfs =
      activeArticle.pdfAttachments && activeArticle.pdfAttachments.length > 0
        ? activeArticle.pdfAttachments
        : activeArticle.pdfUrl
          ? [
              {
                id: 'legacy_pdf',
                title: 'Descargar documento PDF adjunto',
                url: activeArticle.pdfUrl,
                fileName: 'adjunto.pdf',
                storagePath: '',
                mimeType: 'application/pdf',
              },
            ]
          : [];
    const articleLinks =
      activeArticle.externalLinks && activeArticle.externalLinks.length > 0
        ? activeArticle.externalLinks
        : activeArticle.externalUrl
          ? [
              {
                id: 'legacy_link',
                label: 'Enlace externo de referencia',
                url: activeArticle.externalUrl,
              },
            ]
          : [];
    const articleVideos =
      activeArticle.videos && activeArticle.videos.length > 0
        ? activeArticle.videos
        : activeArticle.videoUrl
          ? [
              {
                id: 'legacy_vid',
                title: 'Material audiovisual oficial',
                url: activeArticle.videoUrl,
                embedType: 'external_link' as const,
              },
            ]
          : [];

    return (
      <article className="max-w-4xl w-full min-w-0 space-y-7">
        <button
          type="button"
          onClick={closeArticle}
          className="inline-flex items-center gap-2 text-xs uppercase tracking-widest text-accent font-semibold hover:underline min-h-[36px]"
        >
          <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Volver al Periódico Institucional</span>
        </button>

        <header className="space-y-4 border-b border-hairline pb-6">
          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
            <span className="font-semibold uppercase tracking-wider text-gold">
              {activeArticle.sectionName || activeArticle.category}
            </span>
            {activeArticle.categoryNames && activeArticle.categoryNames.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{activeArticle.categoryNames.join(' / ')}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">
              {activeArticle.publishedAt || 'Edición oficial'}
            </span>
            <span aria-hidden="true">·</span>
            <span>{activeArticle.authorOrDepartment}</span>
            {activeArticle.status === 'archived' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-semibold text-ink">Edición de Archivo</span>
              </>
            )}
          </div>

          <h1 className="font-serif text-3xl sm:text-5xl font-semibold text-ink leading-[1.12] break-words">
            {activeArticle.headline}
          </h1>

          {activeArticle.subtitle && (
            <p className="text-lg sm:text-xl text-ink-muted leading-relaxed">
              {activeArticle.subtitle}
            </p>
          )}

          {activeArticle.leadSummary &&
            activeArticle.leadSummary !== activeArticle.subtitle && (
              <p className="border-y border-hairline bg-surface-muted px-5 py-3.5 text-base font-medium text-ink leading-relaxed">
                {activeArticle.leadSummary}
              </p>
            )}
        </header>

        {activeArticle.mainImageUrl && isSafeRichUrl(activeArticle.mainImageUrl) && (
          <figure className="rounded-[4px] border border-hairline bg-surface-muted overflow-hidden">
            <img
              src={activeArticle.mainImageUrl}
              alt={activeArticle.mainImageCaption || activeArticle.headline}
              referrerPolicy="no-referrer"
              className="w-full max-h-[480px] object-cover"
            />
            {activeArticle.mainImageCaption && (
              <figcaption className="px-4 py-2.5 text-xs text-ink-muted border-t border-hairline bg-surface">
                {activeArticle.mainImageCaption}
              </figcaption>
            )}
          </figure>
        )}

        <div className="rounded-[4px] border border-hairline bg-surface p-5 sm:p-9">
          <RichContentRenderer
            blocks={activeArticle.contentBlocks}
            fallbackText={activeArticle.content}
            variant="editorial"
          />
        </div>

        {/* Galería fotográfica */}
        {activeArticle.gallery && activeArticle.gallery.length > 0 && (
          <section className="space-y-4 border-t border-hairline pt-6">
            <h2 className="font-serif text-2xl font-semibold text-ink">
              Galería fotográfica
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {activeArticle.gallery.map((item) => (
                <figure
                  key={item.id}
                  className="rounded-[4px] border border-hairline bg-surface overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxImage({
                        url: item.url,
                        caption: item.caption || activeArticle.headline,
                      })
                    }
                    className="block w-full text-left"
                  >
                    <img
                      src={item.url}
                      alt={item.alt || item.caption || activeArticle.headline}
                      referrerPolicy="no-referrer"
                      className="w-full h-56 object-cover hover:opacity-95 transition-opacity"
                    />
                  </button>
                  {item.caption && (
                    <figcaption className="p-3 text-xs text-ink-muted border-t border-hairline">
                      {item.caption}
                    </figcaption>
                  )}
                </figure>
              ))}
            </div>
          </section>
        )}

        {/* Material audiovisual */}
        {articleVideos.length > 0 && (
          <section className="space-y-4 border-t border-hairline pt-6">
            <h2 className="font-serif text-2xl font-semibold text-ink flex items-center gap-2">
              <Video className="h-5 w-5 text-accent" aria-hidden="true" />
              <span>Material audiovisual</span>
            </h2>
            <div className="space-y-4">
              {articleVideos.map((vid) => {
                const safeEmbed = buildSafeVideoEmbedUrl(vid.url);
                return (
                  <div
                    key={vid.id}
                    className="rounded-[4px] border border-hairline bg-surface p-4 space-y-3"
                  >
                    <h3 className="font-medium text-sm text-ink">{vid.title}</h3>
                    {safeEmbed ? (
                      <div className="aspect-video w-full border border-hairline bg-black overflow-hidden">
                        <iframe
                          src={safeEmbed}
                          title={vid.title}
                          className="w-full h-full"
                          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                          allowFullScreen
                        />
                      </div>
                    ) : isSafeRichUrl(vid.url) ? (
                      <a
                        href={vid.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 text-sm font-semibold text-accent hover:underline"
                      >
                        <ExternalLink className="h-4 w-4" aria-hidden="true" />
                        <span>Ver transmisión / video oficial</span>
                      </a>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* Anexos PDF y enlaces externos */}
        {(articlePdfs.length > 0 || articleLinks.length > 0) && (
          <aside className="rounded-[4px] border border-hairline bg-surface p-6 space-y-4">
            <h2 className="font-serif text-xl font-semibold text-ink">
              Documentos adjuntos y enlaces externos
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              {articlePdfs.map(
                (pdf) =>
                  isSafeRichUrl(pdf.url) && (
                    <a
                      key={pdf.id}
                      href={pdf.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 p-3 border border-hairline bg-surface-muted text-accent font-medium hover:border-accent/50 transition-colors"
                    >
                      <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{pdf.title}</span>
                    </a>
                  ),
              )}
              {articleLinks.map(
                (link) =>
                  isSafeRichUrl(link.url) && (
                    <a
                      key={link.id}
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-2.5 p-3 border border-hairline bg-surface-muted text-accent font-medium hover:border-accent/50 transition-colors"
                    >
                      <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{link.label}</span>
                    </a>
                  ),
              )}
            </div>
          </aside>
        )}

        {/* Lightbox simple de galería */}
        {lightboxImage && (
          <div
            role="dialog"
            aria-modal="true"
            className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4"
            onClick={() => setLightboxImage(null)}
          >
            <div
              className="max-w-3xl w-full bg-surface border border-hairline p-3 space-y-2"
              onClick={(e) => e.stopPropagation()}
            >
              <img
                src={lightboxImage.url}
                alt={lightboxImage.caption}
                referrerPolicy="no-referrer"
                className="w-full max-h-[75vh] object-contain bg-black"
              />
              <div className="flex items-center justify-between gap-3 px-2 py-1 text-xs">
                <span className="text-ink-muted">{lightboxImage.caption}</span>
                <button
                  type="button"
                  onClick={() => setLightboxImage(null)}
                  className="px-3 py-1 border border-hairline text-ink hover:bg-surface-muted"
                >
                  Cerrar
                </button>
              </div>
            </div>
          </div>
        )}
      </article>
    );
  }

  return (
    <div className="space-y-10">
      {header?.showHeader !== false && (
        <PublicPageHeader
          sectionIndex={header?.sectionIndex || 'Sección 09'}
          sectionLabel={header?.sectionLabel || 'Publicaciones Oficiales'}
          title={header?.title || 'Periódico Institucional'}
          description={
            header?.description ||
            'Edición pública de crónicas, reportajes y boletines institucionales del Ducanado Republicano Samaritano Soberano de Unifexia. Lectura abierta para todo el público sin necesidad de cuenta.'
          }
          coverImageUrl={header?.coverImageUrl}
        />
      )}

      {/* 1. Servicios y convocatorias asignadas primero */}
      <PublicLocationModulesBand
        pageKey="periodico"
        subpageKey=""
        documentServices={documentServices}
        calls={calls}
        includeCategoryFallbacks={false}
        onAccessProcedure={onAccessProcedure}
      />

      {/* 2. Contenido informativo configurado opcional */}
      {hasCustomSections && (
        <PublicConfiguredSections
          sections={pageConfig!.sections}
          onNavigate={onNavigate}
        />
      )}

      {/* Barra editorial: Edición vigente vs Archivo + filtros de sección/categoría */}
      <div className="border-y border-hairline py-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setEditionMode('current');
                setSelectedSectionId('all');
                setSelectedCategory('all');
              }}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border transition-colors min-h-[38px] ${
                editionMode === 'current'
                  ? 'bg-accent text-accent-ink border-accent'
                  : 'bg-surface text-ink border-hairline hover:bg-surface-muted'
              }`}
            >
              <Newspaper className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Edición Vigente ({articles.length})</span>
            </button>
            {showArchive && (
              <button
                type="button"
                onClick={() => {
                  setEditionMode('archive');
                  setSelectedSectionId('all');
                  setSelectedCategory('all');
                }}
                className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border transition-colors min-h-[38px] ${
                  editionMode === 'archive'
                    ? 'bg-accent text-accent-ink border-accent'
                    : 'bg-surface text-ink border-hairline hover:bg-surface-muted'
                }`}
              >
                <Archive className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Archivo Histórico ({archivedArticles.length})</span>
              </button>
            )}
          </div>

          {availableSections.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setSelectedSectionId('all')}
                className={`px-3 py-1.5 text-xs border transition-colors ${
                  selectedSectionId === 'all'
                    ? 'bg-sovereign-blue text-white border-royal'
                    : 'bg-surface text-ink-muted border-hairline hover:text-ink'
                }`}
              >
                Todas las secciones
              </button>
              {availableSections.map((sec) => (
                <button
                  key={sec.sectionId}
                  type="button"
                  onClick={() => setSelectedSectionId(sec.sectionId)}
                  className={`px-3 py-1.5 text-xs border transition-colors ${
                    selectedSectionId === sec.sectionId
                      ? 'bg-sovereign-blue text-white border-royal'
                      : 'bg-surface text-ink-muted border-hairline hover:text-ink'
                  }`}
                >
                  {sec.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {availableCategories.length > 0 && (
          <div
            className="flex flex-wrap items-center gap-2"
            role="group"
            aria-label="Filtrar categorías temáticas"
          >
            <span className="text-[11px] uppercase tracking-wider text-ink-muted mr-1">
              Categorías:
            </span>
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              className={`px-3 py-1 text-xs border transition-colors ${
                selectedCategory === 'all'
                  ? 'bg-accent text-accent-ink border-accent'
                  : 'bg-surface text-ink-muted border-hairline hover:text-ink'
              }`}
            >
              Todas
            </button>
            {availableCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3 py-1 text-xs border transition-colors ${
                  selectedCategory === cat
                    ? 'bg-accent text-accent-ink border-accent'
                    : 'bg-surface text-ink-muted border-hairline hover:text-ink'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Contenido de Portada Curada (Edición Vigente sin filtro activo) */}
      {editionMode === 'current' && !isFiltered ? (
        articles.length === 0 ? (
          <EmptyState
            title="No hay artículos publicados en este momento"
            description="Las publicaciones aprobadas y publicadas del Periódico Institucional estarán disponibles aquí para lectura pública sin necesidad de cuenta."
          />
        ) : (
          <div className="space-y-10">
            {/* Nivel 1 + 2: Nota Principal + Noticias Destacadas */}
            {(frontpage.leadStory || frontpage.featuredStories.length > 0) && (
              <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
                {frontpage.leadStory && (
                  <article className="lg:col-span-7 min-w-0 rounded-[4px] border border-hairline bg-surface flex flex-col justify-between overflow-hidden hover:border-accent/50 transition-colors">
                    <div>
                      {frontpage.leadStory.mainImageUrl && (
                        <div className="h-64 sm:h-80 bg-surface-muted border-b border-hairline overflow-hidden">
                          <img
                            src={frontpage.leadStory.mainImageUrl}
                            alt={frontpage.leadStory.headline}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        </div>
                      )}
                      <div className="p-5 sm:p-8 space-y-3">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                          <span className="font-semibold uppercase tracking-wider text-gold">
                            Nota Principal ·{' '}
                            {frontpage.leadStory.sectionName ||
                              frontpage.leadStory.category}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            {frontpage.leadStory.publishedAt || 'Edición oficial'}
                          </span>
                        </div>
                        <h2 className="font-serif text-3xl sm:text-4xl font-semibold text-ink leading-tight">
                          {frontpage.leadStory.headline}
                        </h2>
                        <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
                          {frontpage.leadStory.leadSummary ||
                            frontpage.leadStory.subtitle ||
                            frontpage.leadStory.content}
                        </p>
                      </div>
                    </div>
                    <div className="px-5 sm:px-8 pb-5 sm:pb-7 pt-3 border-t border-hairline flex items-center justify-between gap-3 text-xs">
                      <span className="text-ink-muted truncate">
                        {frontpage.leadStory.authorOrDepartment}
                      </span>
                      <button
                        type="button"
                        onClick={() => openArticle(frontpage.leadStory!.articleId)}
                        className="font-semibold text-accent hover:underline inline-flex items-center gap-1.5 shrink-0"
                      >
                        <span>Leer edición completa</span>
                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </article>
                )}

                {frontpage.featuredStories.length > 0 && (
                  <div className="lg:col-span-5 flex flex-col gap-4">
                    <h3 className="text-xs uppercase tracking-widest text-gold font-semibold border-b border-hairline pb-2">
                      Destacadas de la edición
                    </h3>
                    <div className="flex-1 divide-y divide-hairline border border-hairline bg-surface rounded-[4px]">
                      {frontpage.featuredStories.map((art) => (
                        <article
                          key={art.articleId}
                          className="p-4 sm:p-5 flex flex-col justify-between gap-2.5 hover:bg-surface-muted/50 transition-colors"
                        >
                          <div className="space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                              <span className="font-semibold text-gold">
                                {art.sectionName || art.category}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">
                                {art.publishedAt}
                              </span>
                            </div>
                            <h4 className="font-serif text-xl font-semibold text-ink leading-snug">
                              {art.headline}
                            </h4>
                            <p className="text-xs text-ink-muted line-clamp-2 leading-relaxed">
                              {art.leadSummary || art.subtitle || art.content}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openArticle(art.articleId)}
                            className="self-start text-xs font-semibold text-accent hover:underline inline-flex items-center gap-1"
                          >
                            <span>Leer nota</span>
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </article>
                      ))}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* Nivel 3: Publicaciones Recientes */}
            {frontpage.recentStories.length > 0 && (
              <section className="space-y-5 border-t border-hairline pt-8">
                <h3 className="font-serif text-2xl font-semibold text-ink">
                  Más publicaciones recientes
                </h3>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
                  {frontpage.recentStories.map((article) => (
                    <article
                      key={article.articleId}
                      className="min-w-0 rounded-[4px] border border-hairline bg-surface flex flex-col justify-between hover:border-accent/40 transition-colors"
                    >
                      <div>
                        {article.mainImageUrl && (
                          <div className="h-44 bg-surface-muted border-b border-hairline overflow-hidden rounded-t-[4px]">
                            <img
                              src={article.mainImageUrl}
                              alt={article.headline}
                              referrerPolicy="no-referrer"
                              className="w-full h-full object-cover"
                            />
                          </div>
                        )}
                        <div className="p-4 sm:p-6 space-y-2.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                            <span className="font-semibold text-gold">
                              {article.sectionName || article.category}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {article.publishedAt || 'Edición oficial'}
                            </span>
                          </div>
                          <h4 className="font-serif text-xl font-semibold text-ink leading-snug">
                            {article.headline}
                          </h4>
                          <p className="text-sm text-ink-muted line-clamp-3 leading-relaxed">
                            {article.leadSummary || article.subtitle || article.content}
                          </p>
                        </div>
                      </div>

                      <div className="px-4 sm:px-6 pb-4 sm:pb-5 pt-3 border-t border-hairline flex items-center justify-between gap-2 text-xs">
                        <span className="text-ink-muted truncate min-w-0">
                          {article.authorOrDepartment}
                        </span>
                        <button
                          type="button"
                          onClick={() => openArticle(article.articleId)}
                          className="font-semibold text-accent hover:underline whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                        >
                          <span>Leer artículo</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            )}
          </div>
        )
      ) : filteredPool.length === 0 ? (
        <EmptyState
          title={
            editionMode === 'archive'
              ? 'No hay publicaciones en el archivo histórico'
              : 'Sin publicaciones que coincidan con el filtro'
          }
          description="Ajuste la sección o categoría seleccionada para consultar otras ediciones del Periódico Institucional."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 sm:gap-6">
          {filteredPool.map((article) => (
            <article
              key={article.articleId}
              className="min-w-0 rounded-[4px] border border-hairline bg-surface flex flex-col justify-between hover:border-accent/40 transition-colors"
            >
              <div>
                {article.mainImageUrl && (
                  <div className="h-44 bg-surface-muted border-b border-hairline overflow-hidden rounded-t-[4px]">
                    <img
                      src={article.mainImageUrl}
                      alt={article.headline}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
                <div className="p-4 sm:p-6 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    <span className="font-semibold text-gold">
                      {article.sectionName || article.category}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {article.publishedAt || 'Edición oficial'}
                    </span>
                  </div>
                  <h2 className="font-serif text-2xl font-semibold text-ink leading-snug">
                    {article.headline}
                  </h2>
                  <p className="text-sm text-ink-muted line-clamp-3 leading-relaxed">
                    {article.leadSummary || article.subtitle || article.content}
                  </p>
                </div>
              </div>

              <div className="px-4 sm:px-6 pb-4 sm:pb-6 pt-3 border-t border-hairline flex items-center justify-between gap-2 text-xs">
                <span className="text-ink-muted truncate min-w-0">
                  {article.authorOrDepartment}
                </span>
                <button
                  type="button"
                  onClick={() => openArticle(article.articleId)}
                  className="font-semibold text-accent hover:underline whitespace-nowrap shrink-0 inline-flex items-center gap-1"
                >
                  <span>Leer artículo</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <PublicDownloadableDocsList
        documents={downloadableDocs}
        pageKey="periodico"
        subpageKey=""
        onNavigate={onNavigate}
      />
    </div>
  );
}
