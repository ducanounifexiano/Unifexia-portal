import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Eye,
  FileText,
  History,
  ImagePlus,
  Link2,
  Plus,
  Send,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { RichContentEditor } from '../../../../components/editorial/RichContentEditor';
import { RichContentRenderer } from '../../../../components/editorial/RichContentRenderer';
import { useFirebase } from '../../../../lib/firebase/FirebaseProvider';
import {
  saveNewspaperArticle,
  transitionNewspaperArticleStatus,
  uploadNewspaperAsset,
} from '../../../../lib/firebase/services/newspaperService';
import {
  NEWS_STATUS_LABELS,
  buildSafeVideoEmbedUrl,
  detectVideoEmbedType,
} from '../../../../lib/newspaperLogic';
import { createRichBlockId, plainTextToRichBlocks } from '../../../../lib/richContent';
import { generateSafeId, isSafeHttpUrl } from '../../../../lib/validation/schemas';
import type {
  EditorialAttachmentItem,
  EditorialExternalLinkItem,
  MediaGalleryItem,
  NewsArticleRecord,
  NewsArticleStatus,
  NewspaperCategoryRecord,
  NewspaperSectionRecord,
  RichContentBlock,
  VideoAttachmentItem,
} from '../../../../types/portal';

interface NewspaperEditorViewProps {
  article: NewsArticleRecord | null;
  sections: NewspaperSectionRecord[];
  categories: NewspaperCategoryRecord[];
  onSaved: (message: string) => Promise<void>;
  onCancel: () => void;
}

function isoToLocalDatetimeInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

function localDatetimeInputToIso(localVal: string): string {
  if (!localVal.trim()) return '';
  const d = new Date(localVal);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

export function NewspaperEditorView({
  article,
  sections,
  categories,
  onSaved,
  onCancel,
}: NewspaperEditorViewProps) {
  const { user, hasGranularPermission } = useFirebase();

  const canEdit = hasGranularPermission('editNewspaperArticles');
  const canReview = hasGranularPermission('reviewApproveNewspaper');
  const canPublish = hasGranularPermission('publishScheduleNewspaper');

  const activeSections = useMemo(
    () => sections.filter((s) => s.status === 'active'),
    [sections],
  );
  const activeCategories = useMemo(
    () => categories.filter((c) => c.status === 'active'),
    [categories],
  );

  const [headline, setHeadline] = useState(article?.headline || '');
  const [subtitle, setSubtitle] = useState(article?.subtitle || '');
  const [leadSummary, setLeadSummary] = useState(article?.leadSummary || '');
  const [sectionId, setSectionId] = useState(article?.sectionId || '');
  const [categoryIds, setCategoryIds] = useState<string[]>(article?.categoryIds || []);
  const [legacyCategoryText, setLegacyCategoryText] = useState(
    article?.category || '',
  );
  const [authorOrDepartment, setAuthorOrDepartment] = useState(
    article?.authorOrDepartment || 'Redacción del Periódico Institucional',
  );
  const [publishedAt, setPublishedAt] = useState(
    article?.publishedAt || new Date().toISOString().slice(0, 10),
  );
  const [scheduledLocal, setScheduledLocal] = useState(
    isoToLocalDatetimeInput(article?.scheduledAtISO),
  );

  const [contentBlocks, setContentBlocks] = useState<RichContentBlock[]>(() => {
    if (article?.contentBlocks && article.contentBlocks.length > 0) {
      return article.contentBlocks;
    }
    if (article?.content) {
      return plainTextToRichBlocks(article.content);
    }
    return [{ id: createRichBlockId(), type: 'paragraph', text: '' }];
  });

  const [mainImageUrl, setMainImageUrl] = useState(article?.mainImageUrl || '');
  const [mainImageCaption, setMainImageCaption] = useState(
    article?.mainImageCaption || '',
  );
  const [gallery, setGallery] = useState<MediaGalleryItem[]>(article?.gallery || []);
  const [videos, setVideos] = useState<VideoAttachmentItem[]>(article?.videos || []);
  const [pdfAttachments, setPdfAttachments] = useState<EditorialAttachmentItem[]>(() => {
    if (article?.pdfAttachments && article.pdfAttachments.length > 0) {
      return article.pdfAttachments;
    }
    if (article?.pdfUrl) {
      return [
        {
          id: 'legacy_pdf',
          title: 'Documento PDF adjunto',
          url: article.pdfUrl,
          fileName: 'documento.pdf',
          storagePath: '',
          mimeType: 'application/pdf',
        },
      ];
    }
    return [];
  });
  const [externalLinks, setExternalLinks] = useState<EditorialExternalLinkItem[]>(() => {
    if (article?.externalLinks && article.externalLinks.length > 0) {
      return article.externalLinks;
    }
    if (article?.externalUrl) {
      return [
        {
          id: 'legacy_link',
          label: 'Enlace externo de referencia',
          url: article.externalUrl,
        },
      ];
    }
    return [];
  });

  const [reviewNotes, setReviewNotes] = useState(article?.reviewNotes || '');
  const [historyNote, setHistoryNote] = useState('');

  // Inputs auxiliares para adjuntos
  const [newGalleryUrl, setNewGalleryUrl] = useState('');
  const [newGalleryCaption, setNewGalleryCaption] = useState('');
  const [newVideoTitle, setNewVideoTitle] = useState('');
  const [newVideoUrl, setNewVideoUrl] = useState('');
  const [newPdfTitle, setNewPdfTitle] = useState('');
  const [newPdfUrl, setNewPdfUrl] = useState('');
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');

  const [showPreview, setShowPreview] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedSectionObj = useMemo(
    () => sections.find((s) => s.sectionId === sectionId) || null,
    [sections, sectionId],
  );

  const filteredCategoryOptions = useMemo(() => {
    if (!sectionId) return activeCategories;
    return activeCategories.filter(
      (c) => !c.sectionId || c.sectionId === sectionId || categoryIds.includes(c.categoryId),
    );
  }, [activeCategories, sectionId, categoryIds]);

  const toggleCategory = (catId: string) => {
    setCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId],
    );
  };

  const handleUploadCover = async (file: File | null) => {
    if (!file) return;
    setUploadingCover(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadNewspaperAsset(file);
      setMainImageUrl(uploaded.downloadUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al subir imagen de portada.');
    } finally {
      setUploadingCover(false);
    }
  };

  const handleUploadGalleryImage = async (file: File | null) => {
    if (!file) return;
    setUploadingGallery(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadNewspaperAsset(file);
      setGallery((prev) => [
        ...prev,
        {
          id: generateSafeId('gal'),
          url: uploaded.downloadUrl,
          caption: newGalleryCaption.trim(),
          alt: newGalleryCaption.trim() || file.name.replace(/\.[^.]+$/, ''),
        },
      ]);
      setNewGalleryCaption('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al subir imagen de galería.');
    } finally {
      setUploadingGallery(false);
    }
  };

  const handleUploadPdf = async (file: File | null) => {
    if (!file) return;
    setUploadingPdf(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadNewspaperAsset(file);
      setPdfAttachments((prev) => [
        ...prev,
        {
          id: generateSafeId('pdf'),
          title: newPdfTitle.trim() || uploaded.fileName,
          url: uploaded.downloadUrl,
          fileName: uploaded.fileName,
          storagePath: uploaded.storagePath,
          mimeType: uploaded.mimeType,
        },
      ]);
      setNewPdfTitle('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al subir archivo PDF.');
    } finally {
      setUploadingPdf(false);
    }
  };

  const handleSaveWithStatus = async (targetStatus: NewsArticleStatus) => {
    if (!user?.email) return;
    setErrorMsg(null);

    if (headline.trim().length < 3) {
      setErrorMsg('El titular de la publicación debe tener al menos 3 caracteres.');
      return;
    }
    if (authorOrDepartment.trim().length < 2) {
      setErrorMsg('Indique el autor o dependencia redactora.');
      return;
    }
    const scheduledISO =
      targetStatus === 'scheduled' ? localDatetimeInputToIso(scheduledLocal) : '';
    if (targetStatus === 'scheduled' && !scheduledISO) {
      setErrorMsg(
        'Debe seleccionar fecha y hora válidas en el campo de programación antes de programar.',
      );
      return;
    }

    const selectedCategoryNames = categoryIds
      .map((cid) => categories.find((c) => c.categoryId === cid)?.name || '')
      .filter(Boolean);

    const sectionName = selectedSectionObj?.name || article?.sectionName || '';
    const primaryCategory =
      selectedCategoryNames[0] ||
      legacyCategoryText.trim() ||
      sectionName ||
      'General';

    setSaving(true);
    try {
      await saveNewspaperArticle({
        articleId: article?.articleId,
        headline,
        subtitle,
        leadSummary,
        sectionId,
        sectionName,
        category: primaryCategory,
        categoryIds,
        categoryNames: selectedCategoryNames,
        contentBlocks,
        mainImageUrl,
        mainImageCaption,
        gallery,
        videos,
        externalLinks,
        pdfAttachments,
        authorOrDepartment,
        status: targetStatus,
        publishedAt,
        scheduledAtISO: scheduledISO,
        reviewNotes,
        historyNote,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      await onSaved(
        `Publicación "${headline.trim()}" guardada en estado "${NEWS_STATUS_LABELS[targetStatus]}".`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No fue posible guardar la publicación editorial.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleQuickTransition = async (nextStatus: NewsArticleStatus) => {
    if (!article || !user?.email) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await transitionNewspaperArticleStatus({
        article,
        nextStatus,
        reviewNotes,
        historyNote,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      await onSaved(
        `Publicación "${article.headline}" movida a "${NEWS_STATUS_LABELS[nextStatus]}".`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al cambiar el estado editorial.',
      );
    } finally {
      setSaving(false);
    }
  };

  const currentSectionDisplay =
    selectedSectionObj?.name || article?.sectionName || 'Sin sección asignada';
  const selectedCatNamesPreview = categoryIds
    .map((cid) => categories.find((c) => c.categoryId === cid)?.name)
    .filter(Boolean) as string[];

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Volver al listado editorial</span>
          </button>
          <h4 className="font-serif text-2xl font-semibold text-ink">
            {article ? 'Editar Publicación Editorial' : 'Crear Publicación del Periódico'}
          </h4>
          {article && (
            <p className="text-xs text-ink-muted">
              Estado actual:{' '}
              <strong className="text-ink">{NEWS_STATUS_LABELS[article.status]}</strong>
              {article.scheduledAtISO && article.status === 'scheduled' && (
                <span className="font-mono ml-2">
                  · Programada para {isoToLocalDatetimeInput(article.scheduledAtISO).replace('T', ' ')}
                </span>
              )}
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowPreview((p) => !p)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-surface-muted text-ink min-h-[40px]"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{showPreview ? 'Volver al editor' : 'Vista previa previa a publicación'}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="border border-danger/40 bg-surface-muted p-4 text-sm text-danger">
          {errorMsg}
        </div>
      )}

      {showPreview ? (
        <article className="border border-hairline bg-surface p-5 sm:p-10 space-y-6 max-w-4xl">
          <header className="space-y-3 border-b border-hairline pb-5">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="font-semibold uppercase tracking-wider text-gold">
                {currentSectionDisplay}
              </span>
              {selectedCatNamesPreview.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{selectedCatNamesPreview.join(' / ')}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{publishedAt}</span>
              <span aria-hidden="true">·</span>
              <span>{authorOrDepartment}</span>
            </div>
            <h1 className="font-serif text-3xl sm:text-5xl font-semibold text-ink leading-tight">
              {headline || 'Titular sin definir'}
            </h1>
            {subtitle && (
              <p className="text-lg text-ink-muted leading-relaxed">{subtitle}</p>
            )}
            {leadSummary && (
              <p className="text-base font-medium text-ink bg-surface-muted border-y border-hairline px-4 py-3 leading-relaxed">
                {leadSummary}
              </p>
            )}
          </header>

          {mainImageUrl && isSafeHttpUrl(mainImageUrl) && (
            <figure className="border border-hairline bg-surface-muted overflow-hidden">
              <img
                src={mainImageUrl}
                alt={headline || 'Imagen principal'}
                referrerPolicy="no-referrer"
                className="w-full max-h-[440px] object-cover"
              />
              {mainImageCaption && (
                <figcaption className="px-4 py-2 text-xs text-ink-muted border-t border-hairline bg-surface">
                  {mainImageCaption}
                </figcaption>
              )}
            </figure>
          )}

          <RichContentRenderer blocks={contentBlocks} variant="editorial" />

          {gallery.length > 0 && (
            <section className="pt-4 border-t border-hairline space-y-3">
              <h3 className="font-serif text-xl font-semibold text-ink">
                Galería fotográfica
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {gallery.map((item) => (
                  <figure key={item.id} className="border border-hairline bg-surface-muted">
                    <img
                      src={item.url}
                      alt={item.alt || item.caption}
                      referrerPolicy="no-referrer"
                      className="w-full h-48 object-cover"
                    />
                    {item.caption && (
                      <figcaption className="p-2.5 text-xs text-ink-muted border-t border-hairline bg-surface">
                        {item.caption}
                      </figcaption>
                    )}
                  </figure>
                ))}
              </div>
            </section>
          )}

          {videos.length > 0 && (
            <section className="pt-4 border-t border-hairline space-y-3">
              <h3 className="font-serif text-xl font-semibold text-ink">
                Material audiovisual
              </h3>
              <div className="space-y-4">
                {videos.map((v) => {
                  const embed = buildSafeVideoEmbedUrl(v.url);
                  return (
                    <div key={v.id} className="border border-hairline p-3 space-y-2 bg-canvas">
                      <p className="text-sm font-medium text-ink">{v.title}</p>
                      {embed ? (
                        <div className="aspect-video w-full border border-hairline bg-black">
                          <iframe
                            src={embed}
                            title={v.title}
                            className="w-full h-full"
                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                            allowFullScreen
                          />
                        </div>
                      ) : (
                        <a
                          href={v.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs font-semibold text-accent hover:underline"
                        >
                          Abrir enlace audiovisual: {v.url}
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {(pdfAttachments.length > 0 || externalLinks.length > 0) && (
            <aside className="border border-hairline bg-surface-muted p-4 space-y-3">
              <h3 className="font-serif text-lg font-semibold text-ink">
                Documentos y enlaces complementarios
              </h3>
              <ul className="space-y-2 text-sm">
                {pdfAttachments.map((p) => (
                  <li key={p.id}>
                    <a
                      href={p.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 text-accent font-medium hover:underline"
                    >
                      <FileText className="h-4 w-4" aria-hidden="true" />
                      <span>{p.title}</span>
                    </a>
                  </li>
                ))}
                {externalLinks.map((l) => (
                  <li key={l.id}>
                    <a
                      href={l.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-2 text-accent font-medium hover:underline"
                    >
                      <Link2 className="h-4 w-4" aria-hidden="true" />
                      <span>{l.label}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </aside>
          )}
        </article>
      ) : (
        <div className="space-y-6">
          {/* Datos editoriales básicos */}
          <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-4">
            <h5 className="font-serif text-lg font-semibold text-ink border-b border-hairline pb-2">
              1. Encabezado y Clasificación Editorial
            </h5>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              <div className="md:col-span-2 lg:col-span-3">
                <label className="block text-xs text-ink-muted mb-1">Titular *</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={headline}
                  onChange={(e) => setHeadline(e.target.value)}
                  placeholder="Titular principal de la publicación"
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>

              <div className="md:col-span-2 lg:col-span-3">
                <label className="block text-xs text-ink-muted mb-1">Subtítulo / Bajada</label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="Subtítulo breve debajo del titular"
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>

              <div className="md:col-span-2 lg:col-span-3">
                <label className="block text-xs text-ink-muted mb-1">
                  Entradilla / Resumen inicial (se muestra en tarjetas y cabecera)
                </label>
                <textarea
                  rows={2}
                  disabled={!canEdit}
                  value={leadSummary}
                  onChange={(e) => setLeadSummary(e.target.value)}
                  placeholder="Síntesis editorial de 1 a 3 líneas..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Sección del Periódico
                </label>
                <select
                  disabled={!canEdit}
                  value={sectionId}
                  onChange={(e) => setSectionId(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                >
                  <option value="">— Seleccionar sección —</option>
                  {activeSections.map((sec) => (
                    <option key={sec.sectionId} value={sec.sectionId}>
                      {sec.name} ({sec.code})
                    </option>
                  ))}
                  {sectionId &&
                    !activeSections.some((s) => s.sectionId === sectionId) &&
                    article?.sectionName && (
                      <option value={sectionId}>{article.sectionName} (actual)</option>
                    )}
                </select>
                {activeSections.length === 0 && (
                  <p className="mt-1 text-[11px] text-ink-muted">
                    Aún no hay secciones activas; créelas en la pestaña "Secciones y categorías".
                  </p>
                )}
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Autor o dependencia redactora *
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={authorOrDepartment}
                  onChange={(e) => setAuthorOrDepartment(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Fecha editorial de publicación
                </label>
                <input
                  type="date"
                  disabled={!canEdit}
                  value={publishedAt}
                  onChange={(e) => setPublishedAt(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm font-mono"
                />
              </div>

              <div className="md:col-span-2 lg:col-span-3 space-y-2">
                <label className="block text-xs text-ink-muted">
                  Categorías temáticas asociadas
                </label>
                {filteredCategoryOptions.length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {filteredCategoryOptions.map((cat) => {
                      const checked = categoryIds.includes(cat.categoryId);
                      return (
                        <label
                          key={cat.categoryId}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs border cursor-pointer ${
                            checked
                              ? 'border-accent bg-accent-soft text-accent font-semibold'
                              : 'border-hairline bg-canvas text-ink'
                          }`}
                        >
                          <input
                            type="checkbox"
                            disabled={!canEdit}
                            checked={checked}
                            onChange={() => toggleCategory(cat.categoryId)}
                          />
                          <span>{cat.name}</span>
                        </label>
                      );
                    })}
                  </div>
                ) : (
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={legacyCategoryText}
                    onChange={(e) => setLegacyCategoryText(e.target.value)}
                    placeholder="Etiqueta de categoría (o cree categorías en 'Secciones y categorías')"
                    className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                  />
                )}
              </div>
            </div>
          </section>

          {/* Imagen principal */}
          <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-4">
            <h5 className="font-serif text-lg font-semibold text-ink border-b border-hairline pb-2">
              2. Imagen Principal y Pie de Foto
            </h5>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  URL de imagen principal (HTTPS)
                </label>
                <input
                  type="url"
                  disabled={!canEdit}
                  value={mainImageUrl}
                  onChange={(e) => setMainImageUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 px-4 py-2 border border-hairline bg-surface-muted text-xs font-medium cursor-pointer hover:bg-canvas min-h-[38px]">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{uploadingCover ? 'Subiendo portada...' : 'Subir imagen de portada'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={!canEdit || uploadingCover}
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      e.currentTarget.value = '';
                      void handleUploadCover(file);
                    }}
                  />
                </label>
                {mainImageUrl && canEdit && (
                  <button
                    type="button"
                    onClick={() => {
                      setMainImageUrl('');
                      setMainImageCaption('');
                    }}
                    className="px-3 py-2 text-xs border border-danger/30 text-danger hover:bg-surface-muted"
                  >
                    Quitar portada
                  </button>
                )}
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs text-ink-muted mb-1">
                  Pie de foto / Crédito de la imagen principal
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={mainImageCaption}
                  onChange={(e) => setMainImageCaption(e.target.value)}
                  placeholder="Descripción o crédito institucional..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
            </div>
            {mainImageUrl && isSafeHttpUrl(mainImageUrl) && (
              <div className="border border-hairline bg-canvas p-2 max-w-md">
                <img
                  src={mainImageUrl}
                  alt={mainImageCaption || 'Portada'}
                  referrerPolicy="no-referrer"
                  className="max-h-48 object-cover w-full"
                />
              </div>
            )}
          </section>

          {/* Cuerpo editorial enriquecido */}
          <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-3">
            <h5 className="font-serif text-lg font-semibold text-ink border-b border-hairline pb-2">
              3. Cuerpo de la Publicación
            </h5>
            <RichContentEditor
              blocks={contentBlocks}
              onChange={setContentBlocks}
              disabled={!canEdit}
              onUploadInlineImage={async (file) => {
                const uploaded = await uploadNewspaperAsset(file);
                return uploaded.downloadUrl;
              }}
            />
          </section>

          {/* Galería, Videos, PDFs y Enlaces */}
          <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-6">
            <h5 className="font-serif text-lg font-semibold text-ink border-b border-hairline pb-2">
              4. Galería, Material Audiovisual, PDFs y Enlaces Externos
            </h5>

            {/* Galería */}
            <div className="space-y-3 border-b border-hairline pb-5">
              <h6 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-2">
                <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Galería complementaria ({gallery.length})</span>
              </h6>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                <input
                  type="url"
                  disabled={!canEdit}
                  value={newGalleryUrl}
                  onChange={(e) => setNewGalleryUrl(e.target.value)}
                  placeholder="URL imagen HTTPS..."
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <input
                  type="text"
                  disabled={!canEdit}
                  value={newGalleryCaption}
                  onChange={(e) => setNewGalleryCaption(e.target.value)}
                  placeholder="Pie de foto..."
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!canEdit || !isSafeHttpUrl(newGalleryUrl)}
                    onClick={() => {
                      setGallery((prev) => [
                        ...prev,
                        {
                          id: generateSafeId('gal'),
                          url: newGalleryUrl.trim(),
                          caption: newGalleryCaption.trim(),
                          alt: newGalleryCaption.trim() || 'Imagen de galería',
                        },
                      ]);
                      setNewGalleryUrl('');
                      setNewGalleryCaption('');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs border border-hairline bg-surface-muted hover:bg-canvas disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Agregar URL</span>
                  </button>
                  <label className="inline-flex items-center gap-1 px-3 py-2 text-xs border border-hairline bg-surface-muted hover:bg-canvas cursor-pointer">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{uploadingGallery ? 'Subiendo...' : 'Subir'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={!canEdit || uploadingGallery}
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        e.currentTarget.value = '';
                        void handleUploadGalleryImage(file);
                      }}
                    />
                  </label>
                </div>
              </div>
              {gallery.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {gallery.map((g) => (
                    <div key={g.id} className="border border-hairline bg-canvas p-2 space-y-2">
                      <img
                        src={g.url}
                        alt={g.alt || g.caption}
                        referrerPolicy="no-referrer"
                        className="w-full h-28 object-cover"
                      />
                      <p className="text-xs text-ink-muted truncate">
                        {g.caption || 'Sin pie de foto'}
                      </p>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            setGallery((prev) => prev.filter((item) => item.id !== g.id))
                          }
                          className="text-xs text-danger hover:underline inline-flex items-center gap-1"
                        >
                          <Trash2 className="h-3 w-3" aria-hidden="true" />
                          <span>Quitar</span>
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Videos */}
            <div className="space-y-3 border-b border-hairline pb-5">
              <h6 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-2">
                <Video className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Videos / Transmisiones oficiales ({videos.length})</span>
              </h6>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  disabled={!canEdit}
                  value={newVideoTitle}
                  onChange={(e) => setNewVideoTitle(e.target.value)}
                  placeholder="Título del material audiovisual..."
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <input
                  type="url"
                  disabled={!canEdit}
                  value={newVideoUrl}
                  onChange={(e) => setNewVideoUrl(e.target.value)}
                  placeholder="https://youtube.com/... o https://vimeo.com/..."
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={!canEdit || !isSafeHttpUrl(newVideoUrl)}
                  onClick={() => {
                    setVideos((prev) => [
                      ...prev,
                      {
                        id: generateSafeId('vid'),
                        title: newVideoTitle.trim() || 'Material audiovisual',
                        url: newVideoUrl.trim(),
                        embedType: detectVideoEmbedType(newVideoUrl),
                      },
                    ]);
                    setNewVideoTitle('');
                    setNewVideoUrl('');
                  }}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs border border-hairline bg-surface-muted hover:bg-canvas disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Añadir video</span>
                </button>
              </div>
              {videos.length > 0 && (
                <ul className="divide-y divide-hairline border border-hairline bg-canvas">
                  {videos.map((v) => (
                    <li
                      key={v.id}
                      className="p-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-ink block">{v.title}</span>
                        <span className="text-ink-muted break-all">{v.url}</span>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            setVideos((prev) => prev.filter((item) => item.id !== v.id))
                          }
                          className="text-danger hover:underline shrink-0"
                        >
                          Quitar
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* PDFs */}
            <div className="space-y-3 border-b border-hairline pb-5">
              <h6 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-2">
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Documentos PDF adjuntos ({pdfAttachments.length})</span>
              </h6>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                <input
                  type="text"
                  disabled={!canEdit}
                  value={newPdfTitle}
                  onChange={(e) => setNewPdfTitle(e.target.value)}
                  placeholder="Título descriptivo del PDF..."
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <input
                  type="url"
                  disabled={!canEdit}
                  value={newPdfUrl}
                  onChange={(e) => setNewPdfUrl(e.target.value)}
                  placeholder="URL HTTPS de PDF (opcional si sube archivo)"
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!canEdit || !isSafeHttpUrl(newPdfUrl)}
                    onClick={() => {
                      setPdfAttachments((prev) => [
                        ...prev,
                        {
                          id: generateSafeId('pdf'),
                          title: newPdfTitle.trim() || 'Documento PDF',
                          url: newPdfUrl.trim(),
                          fileName: 'documento.pdf',
                          storagePath: '',
                          mimeType: 'application/pdf',
                        },
                      ]);
                      setNewPdfTitle('');
                      setNewPdfUrl('');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs border border-hairline bg-surface-muted hover:bg-canvas disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Agregar URL</span>
                  </button>
                  <label className="inline-flex items-center gap-1 px-3 py-2 text-xs border border-hairline bg-surface-muted hover:bg-canvas cursor-pointer">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{uploadingPdf ? 'Subiendo...' : 'Subir PDF'}</span>
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      disabled={!canEdit || uploadingPdf}
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        e.currentTarget.value = '';
                        void handleUploadPdf(file);
                      }}
                    />
                  </label>
                </div>
              </div>
              {pdfAttachments.length > 0 && (
                <ul className="divide-y divide-hairline border border-hairline bg-canvas">
                  {pdfAttachments.map((p) => (
                    <li
                      key={p.id}
                      className="p-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-ink block">{p.title}</span>
                        <span className="text-ink-muted break-all">{p.fileName}</span>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            setPdfAttachments((prev) =>
                              prev.filter((item) => item.id !== p.id),
                            )
                          }
                          className="text-danger hover:underline shrink-0"
                        >
                          Quitar
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Enlaces externos */}
            <div className="space-y-3">
              <h6 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-2">
                <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Enlaces externos de referencia ({externalLinks.length})</span>
              </h6>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  disabled={!canEdit}
                  value={newLinkLabel}
                  onChange={(e) => setNewLinkLabel(e.target.value)}
                  placeholder="Etiqueta visible del enlace..."
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <input
                  type="url"
                  disabled={!canEdit}
                  value={newLinkUrl}
                  onChange={(e) => setNewLinkUrl(e.target.value)}
                  placeholder="https://..."
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={!canEdit || !isSafeHttpUrl(newLinkUrl)}
                  onClick={() => {
                    setExternalLinks((prev) => [
                      ...prev,
                      {
                        id: generateSafeId('lnk'),
                        label: newLinkLabel.trim() || newLinkUrl.trim(),
                        url: newLinkUrl.trim(),
                      },
                    ]);
                    setNewLinkLabel('');
                    setNewLinkUrl('');
                  }}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs border border-hairline bg-surface-muted hover:bg-canvas disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Añadir enlace</span>
                </button>
              </div>
              {externalLinks.length > 0 && (
                <ul className="divide-y divide-hairline border border-hairline bg-canvas">
                  {externalLinks.map((l) => (
                    <li
                      key={l.id}
                      className="p-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-semibold text-ink block">{l.label}</span>
                        <span className="text-ink-muted break-all">{l.url}</span>
                      </div>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            setExternalLinks((prev) =>
                              prev.filter((item) => item.id !== l.id),
                            )
                          }
                          className="text-danger hover:underline shrink-0"
                        >
                          Quitar
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* Programación, revisión y workflow */}
          <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-4">
            <h5 className="font-serif text-lg font-semibold text-ink border-b border-hairline pb-2">
              5. Revisión Editorial, Programación y Flujo de Publicación
            </h5>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Programar fecha y hora de publicación futura (requerido para Programar)
                </label>
                <input
                  type="datetime-local"
                  disabled={!canPublish && !canEdit}
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Nota breve del movimiento en historial editorial
                </label>
                <input
                  type="text"
                  value={historyNote}
                  onChange={(e) => setHistoryNote(e.target.value)}
                  placeholder="Motivo de edición, aprobación o cambio de estado..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs text-ink-muted mb-1">
                  Observaciones de revisión editorial (internas)
                </label>
                <textarea
                  rows={2}
                  disabled={!canReview && !canEdit}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder="Correcciones solicitadas u observaciones de mesa editorial..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 text-xs border border-hairline bg-surface hover:bg-surface-muted"
              >
                Cancelar
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {canEdit && (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveWithStatus('draft')}
                      className="px-4 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-canvas"
                    >
                      Guardar borrador
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveWithStatus('in_review')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-accent/40 bg-accent-soft text-accent hover:bg-accent/15"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Enviar a revisión</span>
                    </button>
                  </>
                )}

                {canReview && (
                  <>
                    {article && article.status === 'in_review' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleQuickTransition('draft')}
                        className="px-4 py-2 text-xs font-medium border border-bronze/50 text-ink bg-surface-muted hover:bg-canvas"
                      >
                        Devolver con observaciones
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveWithStatus('approved')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-green/40 bg-green-soft text-green hover:bg-green/15"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Aprobar publicación</span>
                    </button>
                  </>
                )}

                {canPublish && (
                  <>
                    <button
                      type="button"
                      disabled={saving || !scheduledLocal}
                      onClick={() => void handleSaveWithStatus('scheduled')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-hairline bg-surface-muted text-ink hover:bg-canvas disabled:opacity-50"
                    >
                      <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Programar</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSaveWithStatus('published')}
                      className="px-5 py-2 text-xs font-semibold bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                    >
                      {saving ? 'Procesando...' : 'Publicar ahora'}
                    </button>
                    {article && article.status === 'published' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleQuickTransition('withdrawn')}
                        className="px-3.5 py-2 text-xs border border-danger/40 text-danger hover:bg-surface-muted"
                      >
                        Retirar publicación
                      </button>
                    )}
                    {article && article.status !== 'archived' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleQuickTransition('archived')}
                        className="px-3.5 py-2 text-xs border border-hairline bg-surface-muted text-ink-muted hover:text-ink"
                      >
                        Archivar
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </section>

          {/* Historial cronológico real */}
          {article && (
            <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-3">
              <div className="flex items-center gap-2 border-b border-hairline pb-2">
                <History className="h-4 w-4 text-accent" aria-hidden="true" />
                <h5 className="font-serif text-lg font-semibold text-ink">
                  Trazabilidad Editorial e Historial Cronológico
                </h5>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="border border-hairline bg-canvas p-3">
                  <span className="text-ink-muted block">Creación</span>
                  <strong className="text-ink">{article.createdByName || 'Operador'}</strong>
                </div>
                <div className="border border-hairline bg-canvas p-3">
                  <span className="text-ink-muted block">Última edición</span>
                  <strong className="text-ink">
                    {article.lastEditedByName || '—'}
                  </strong>
                </div>
                <div className="border border-hairline bg-canvas p-3">
                  <span className="text-ink-muted block">Aprobación editorial</span>
                  <strong className="text-ink">
                    {article.approvedByName || 'Sin registro de aprobación'}
                  </strong>
                </div>
                <div className="border border-hairline bg-canvas p-3">
                  <span className="text-ink-muted block">Publicación</span>
                  <strong className="text-ink">
                    {article.publishedByName || 'Sin publicar'}
                  </strong>
                </div>
              </div>

              {article.history && article.history.length > 0 ? (
                <div className="border border-hairline bg-canvas divide-y divide-hairline max-h-64 overflow-y-auto">
                  {[...article.history].reverse().map((entry, idx) => (
                    <div
                      key={`${entry.atISO}_${idx}`}
                      className="p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <p className="text-ink font-medium">
                          {entry.action} ({entry.fromStatus} → {entry.toStatus})
                        </p>
                        <p className="text-ink-muted">{entry.note}</p>
                      </div>
                      <div className="text-ink-muted sm:text-right shrink-0">
                        <span className="block text-ink">{entry.actorName}</span>
                        <span className="font-mono tabular-nums">
                          {entry.atISO.slice(0, 16).replace('T', ' ')} UTC
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-ink-muted">
                  Sin movimientos posteriores registrados todavía.
                </p>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
