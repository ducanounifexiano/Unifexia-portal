import { useEffect, useState, type CSSProperties } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  Copy,
  Edit3,
  Eye,
  EyeOff,
  Layers,
  Plus,
  RotateCcw,
  Save,
  ShieldAlert,
  Trash2,
  Upload,
} from 'lucide-react';
import { PublicConfiguredSections } from '../../../../components/institutional/PublicConfiguredSections';
import { PublicLocationModulesBand } from '../../../../components/institutional/PublicLocationModulesBand';
import { PublicPageHeader } from '../../../../components/layout/PublicPageHeader';
import { ConfirmDialog } from '../../../../components/ui/ConfirmDialog';
import {
  buildPageLocationKey,
  getConfigurablePageByKey,
} from '../../../../lib/portalDestinations';
import { buildDefaultPageConfig } from '../../../../lib/portalPageDefaults';
import {
  computeThemeCssVariables,
  resolveEffectiveDesignSettings,
} from '../../../../lib/portalTheme';
import {
  createItemId,
  createLinkId,
  createSectionFromPreset,
  createSectionId,
} from '../../../../lib/sectionLibrary';
import { uploadProtectedFile } from '../../../../lib/firebase/storage';
import {
  resetPublishedPageToDefault,
  savePageConfigDraftOrPublish,
  validateSectionDeletionOnServer,
} from '../../../../lib/firebase/services/settingsService';
import type {
  DocumentServiceRecord,
  InstitutionalCallRecord,
  PageSectionBlock,
  PageSectionPresetType,
  PortalConfigRecord,
  PortalPageConfigRecord,
  PortalPageHeaderConfig,
} from '../../../../types/portal';
import { SectionLibraryModal } from './SectionLibraryModal';

interface PageEditorMiniPanelProps {
  initialPageKey: string;
  initialSubpageKey?: string;
  publishedDesign: PortalConfigRecord | null;
  draftDesign: PortalConfigRecord | null;
  publishedPages: Record<string, PortalPageConfigRecord>;
  draftPages: Record<string, PortalPageConfigRecord>;
  documentServices: DocumentServiceRecord[];
  calls: InstitutionalCallRecord[];
  actorUid: string;
  actorEmail: string;
  onBack: () => void;
  onSaved: () => Promise<void>;
}

export function PageEditorMiniPanel({
  initialPageKey,
  initialSubpageKey = '',
  publishedDesign,
  draftDesign,
  publishedPages,
  draftPages,
  documentServices,
  calls,
  actorUid,
  actorEmail,
  onBack,
  onSaved,
}: PageEditorMiniPanelProps) {
  const pageMeta = getConfigurablePageByKey(initialPageKey);
  const [activeSubpageKey, setActiveSubpageKey] = useState(initialSubpageKey);
  const [activeTab, setActiveTab] = useState<'editor' | 'preview'>('editor');

  const locationKey = buildPageLocationKey(initialPageKey, activeSubpageKey);
  const currentDraft = draftPages[locationKey] || null;
  const currentPublished = publishedPages[locationKey] || null;

  const [headerConfig, setHeaderConfig] = useState<PortalPageHeaderConfig>(() => {
    const base =
      currentDraft ||
      currentPublished ||
      buildDefaultPageConfig(initialPageKey, activeSubpageKey, publishedDesign);
    return base.headerConfig;
  });

  const [sections, setSections] = useState<PageSectionBlock[]>(() => {
    const base =
      currentDraft ||
      currentPublished ||
      buildDefaultPageConfig(initialPageKey, activeSubpageKey, publishedDesign);
    return base.sections;
  });

  const [replaceDefaultContent, setReplaceDefaultContent] = useState<boolean>(() => {
    const base = currentDraft || currentPublished;
    return base ? base.replaceDefaultContent : false;
  });

  const [selectedSectionId, setSelectedSectionId] = useState<string | null>(null);
  const [libraryModalOpen, setLibraryModalOpen] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingSectionImg, setUploadingSectionImg] = useState(false);

  const [busyMode, setBusyMode] = useState<'draft' | 'publish' | 'reset' | null>(null);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  // Sincroniza estado independiente cada vez que cambia de subpágina o se recargan datos
  useEffect(() => {
    const key = buildPageLocationKey(initialPageKey, activeSubpageKey);
    const source =
      draftPages[key] ||
      publishedPages[key] ||
      buildDefaultPageConfig(initialPageKey, activeSubpageKey, publishedDesign);
    setHeaderConfig(source.headerConfig);
    setSections(source.sections);
    setReplaceDefaultContent(
      Boolean(draftPages[key]?.replaceDefaultContent ?? publishedPages[key]?.replaceDefaultContent),
    );
    setSelectedSectionId(source.sections[0]?.sectionId || null);
    setFeedback(null);
  }, [initialPageKey, activeSubpageKey, draftPages, publishedPages, publishedDesign]);

  const selectedSection =
    sections.find((s) => s.sectionId === selectedSectionId) || null;

  const updateSelectedSection = (updater: (prev: PageSectionBlock) => PageSectionBlock) => {
    if (!selectedSectionId) return;
    setSections((prev) =>
      prev.map((sec) => (sec.sectionId === selectedSectionId ? updater(sec) : sec)),
    );
  };

  const handleAddSection = (presetType: PageSectionPresetType) => {
    const next = createSectionFromPreset(presetType, sections.length);
    setSections((prev) => [...prev, next]);
    setSelectedSectionId(next.sectionId);
    setReplaceDefaultContent(true);
  };

  const handleMoveSection = (sectionId: string, direction: -1 | 1) => {
    setSections((prev) => {
      const idx = prev.findIndex((s) => s.sectionId === sectionId);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, moved);
      return copy.map((s, i) => ({ ...s, orderIndex: i }));
    });
  };

  const handleDuplicateSection = (sec: PageSectionBlock) => {
    const clone: PageSectionBlock = {
      ...JSON.parse(JSON.stringify(sec)),
      sectionId: createSectionId('sec'),
      isProtected: false,
      dependencyNote: '',
      title: sec.title ? `${sec.title} (Copia)` : 'Sección duplicada',
      orderIndex: sections.length,
    };
    setSections((prev) => [...prev, clone]);
    setSelectedSectionId(clone.sectionId);
  };

  const handleDeleteSection = async (sec: PageSectionBlock) => {
    setFeedback(null);
    try {
      await validateSectionDeletionOnServer({
        pageKey: initialPageKey,
        subpageKey: activeSubpageKey,
        section: sec,
      });
      setSections((prev) => {
        const filtered = prev
          .filter((s) => s.sectionId !== sec.sectionId)
          .map((s, idx) => ({ ...s, orderIndex: idx }));
        if (selectedSectionId === sec.sectionId) {
          setSelectedSectionId(filtered[0]?.sectionId || null);
        }
        return filtered;
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible eliminar la sección debido a una dependencia activa.',
      });
    }
  };

  const handleUploadCover = async (file: File | null) => {
    if (!file) return;
    setUploadingCover(true);
    setFeedback(null);
    try {
      const up = await uploadProtectedFile(`public/pages/${locationKey}`, file);
      setHeaderConfig((p) => ({ ...p, coverImageUrl: up.downloadUrl }));
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo cargar la portada.',
      });
    } finally {
      setUploadingCover(false);
    }
  };

  const handleUploadSectionImage = async (file: File | null) => {
    if (!file || !selectedSectionId) return;
    setUploadingSectionImg(true);
    setFeedback(null);
    try {
      const up = await uploadProtectedFile(`public/pages/${locationKey}`, file);
      updateSelectedSection((prev) => ({ ...prev, imageUrl: up.downloadUrl }));
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo cargar la imagen.',
      });
    } finally {
      setUploadingSectionImg(false);
    }
  };

  const handlePersist = async (mode: 'draft' | 'publish') => {
    setBusyMode(mode);
    setFeedback(null);
    try {
      const saved = await savePageConfigDraftOrPublish({
        mode,
        pageKey: initialPageKey,
        subpageKey: activeSubpageKey,
        headerConfig,
        sections,
        replaceDefaultContent,
        existingDraft: currentDraft,
        existingPublished: currentPublished,
        actorUid,
        actorEmail,
      });
      setConfirmPublishOpen(false);
      await onSaved();
      setFeedback({
        type: 'ok',
        text:
          mode === 'publish'
            ? `Cambios publicados en "${saved.subpageLabel || saved.pageLabel}" (v${saved.version}). Ya son visibles en el Portal Público.`
            : `Borrador guardado para "${saved.subpageLabel || saved.pageLabel}" (v${saved.version}) sin modificar la página pública vigente.`,
      });
    } catch (err) {
      setConfirmPublishOpen(false);
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible guardar la configuración de esta página.',
      });
    } finally {
      setBusyMode(null);
    }
  };

  const handleResetDefault = async () => {
    setBusyMode('reset');
    setFeedback(null);
    try {
      await resetPublishedPageToDefault({
        pageKey: initialPageKey,
        subpageKey: activeSubpageKey,
        actorUid,
        actorEmail,
      });
      setConfirmResetOpen(false);
      await onSaved();
      const fresh = buildDefaultPageConfig(initialPageKey, activeSubpageKey, publishedDesign);
      setHeaderConfig(fresh.headerConfig);
      setSections(fresh.sections);
      setReplaceDefaultContent(false);
      setFeedback({
        type: 'ok',
        text: 'Se restableció la vista institucional predeterminada para esta página/subpágina.',
      });
    } catch (err) {
      setConfirmResetOpen(false);
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo restablecer la página.',
      });
    } finally {
      setBusyMode(null);
    }
  };

  const activeDesign = resolveEffectiveDesignSettings(draftDesign || publishedDesign);
  const previewVars = computeThemeCssVariables(activeDesign) as CSSProperties;

  return (
    <div className="space-y-6 min-w-0">
      {/* Cabecera del Mini Panel */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-hairline pb-4">
        <div className="space-y-1 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Volver al catálogo de páginas</span>
          </button>
          <h3 className="font-serif text-3xl font-semibold text-ink break-words">
            {pageMeta?.label || initialPageKey}
            {activeSubpageKey && (
              <span className="text-accent">
                {' '}
                ·{' '}
                {pageMeta?.subpages.find((s) => s.subpageKey === activeSubpageKey)?.label ||
                  activeSubpageKey}
              </span>
            )}
          </h3>
          <p className="text-xs text-ink-muted">
            Ruta pública:{' '}
            <code className="font-mono text-ink">
              {activeSubpageKey
                ? `${pageMeta?.path || '/'}?vista=${activeSubpageKey}`
                : pageMeta?.path || '/'}
            </code>
            {currentPublished && ` · Publicado v${currentPublished.version}`}
            {currentDraft &&
              (!currentPublished || currentDraft.version > currentPublished.version) &&
              ` · Borrador v${currentDraft.version} sin publicar`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(currentDraft || currentPublished) && (
            <button
              type="button"
              disabled={busyMode !== null}
              onClick={() => setConfirmResetOpen(true)}
              className="rounded-[4px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-hairline bg-surface text-ink-muted hover:text-danger hover:border-danger/40"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Restablecer predeterminado</span>
            </button>
          )}
          <button
            type="button"
            disabled={busyMode !== null}
            onClick={() => void handlePersist('draft')}
            className="rounded-[4px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-hairline bg-surface-muted text-ink hover:bg-canvas disabled:opacity-60 min-h-[40px]"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busyMode === 'draft' ? 'Guardando...' : 'Guardar borrador'}</span>
          </button>
          <button
            type="button"
            disabled={busyMode !== null}
            onClick={() => setConfirmPublishOpen(true)}
            className="rounded-[4px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 min-h-[40px]"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Publicar</span>
          </button>
        </div>
      </div>

      {/* Selector independiente de Página Principal y Subpáginas */}
      {pageMeta && pageMeta.subpages.length > 0 && (
        <div className="rounded-[4px] border border-hairline bg-surface-muted p-3 space-y-2">
          <p className="text-[11px] uppercase tracking-wider font-semibold text-ink-muted flex items-center gap-1.5">
            <Layers className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>Ámbito de administración independiente (Página principal y subpáginas)</span>
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setActiveSubpageKey('')}
              className={`rounded-[3px] px-3.5 py-2 text-xs font-semibold border transition-colors ${
                activeSubpageKey === ''
                  ? 'bg-accent text-accent-ink border-accent'
                  : 'bg-surface text-ink border-hairline hover:border-accent/50'
              }`}
            >
              Página principal ({pageMeta.label})
            </button>
            {pageMeta.subpages.map((sub) => (
              <button
                key={sub.subpageKey}
                type="button"
                onClick={() => setActiveSubpageKey(sub.subpageKey)}
                className={`rounded-[3px] px-3.5 py-2 text-xs font-semibold border transition-colors ${
                  activeSubpageKey === sub.subpageKey
                    ? 'bg-accent text-accent-ink border-accent'
                    : 'bg-surface text-ink border-hairline hover:border-accent/50'
                }`}
              >
                {sub.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {feedback && (
        <div
          className={`rounded-[4px] border p-4 text-sm ${
            feedback.type === 'ok'
              ? 'border-green/40 bg-green-soft text-ink'
              : 'border-danger/40 bg-red-50/70 text-danger'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Estrictamente 2 apartados principales: A. Editor y B. Previsualizar */}
      <div className="flex border-b border-hairline gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('editor')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === 'editor'
              ? 'border-accent text-accent'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          <Edit3 className="h-4 w-4" aria-hidden="true" />
          <span>A. Editor</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('preview')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            activeTab === 'preview'
              ? 'border-accent text-accent'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          <Eye className="h-4 w-4" aria-hidden="true" />
          <span>B. Previsualizar</span>
        </button>
      </div>

      {activeTab === 'editor' ? (
        <div className="space-y-6">
          {/* Encabezado / Portada de la página y modo de activación */}
          <details className="rounded-[4px] border border-hairline bg-surface p-4 space-y-4">
            <summary className="cursor-pointer font-serif text-lg font-semibold text-ink flex flex-wrap items-center justify-between gap-2">
              <span>Encabezado, Portada y Publicación de Secciones</span>
              <span className="font-sans text-xs font-normal text-ink-muted">
                {replaceDefaultContent
                  ? 'Mostrando secciones personalizadas en lugar de textos fijos'
                  : 'Conserva bloques base + encabezado editable'}
              </span>
            </summary>

            <div className="pt-3 border-t border-hairline space-y-4">
              <label className="flex items-start gap-2.5 text-xs text-ink bg-canvas border border-hairline rounded-[4px] p-3">
                <input
                  type="checkbox"
                  checked={replaceDefaultContent}
                  onChange={(e) => setReplaceDefaultContent(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <strong>Aplicar las secciones configuradas abajo en el portal público</strong> (al desmarcarlo, se conserva el diseño informativo base y solo se actualiza el encabezado si está habilitado; los servicios, convocatorias, tablas de directorio, archivo normativo, periódico y verificación documental nunca se pierden).
                </span>
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Índice / Antetítulo</label>
                  <input
                    type="text"
                    value={headerConfig.sectionIndex}
                    onChange={(e) =>
                      setHeaderConfig((p) => ({ ...p, sectionIndex: e.target.value }))
                    }
                    className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Rótulo temático</label>
                  <input
                    type="text"
                    value={headerConfig.sectionLabel}
                    onChange={(e) =>
                      setHeaderConfig((p) => ({ ...p, sectionLabel: e.target.value }))
                    }
                    className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Título visible</label>
                  <input
                    type="text"
                    value={headerConfig.title}
                    onChange={(e) =>
                      setHeaderConfig((p) => ({ ...p, title: e.target.value }))
                    }
                    className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-ink-muted mb-1">Descripción introductoria</label>
                  <textarea
                    rows={2}
                    value={headerConfig.description}
                    onChange={(e) =>
                      setHeaderConfig((p) => ({ ...p, description: e.target.value }))
                    }
                    className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Imagen de portada opcional</label>
                  <div className="flex gap-1.5">
                    <input
                      type="url"
                      value={headerConfig.coverImageUrl}
                      onChange={(e) =>
                        setHeaderConfig((p) => ({ ...p, coverImageUrl: e.target.value }))
                      }
                      placeholder="https://..."
                      className="rounded-[4px] w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                    />
                    <label className="rounded-[4px] inline-flex items-center px-2.5 py-1.5 border border-hairline bg-surface-muted text-xs cursor-pointer shrink-0">
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <input
                        type="file"
                        accept="image/*"
                        className="sr-only"
                        disabled={uploadingCover}
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          e.currentTarget.value = '';
                          void handleUploadCover(file);
                        }}
                      />
                    </label>
                  </div>
                </div>
              </div>
            </div>
          </details>

          {/* Dos formas sincronizadas: 1) Edición visual directa en lienzo + 2) Panel lateral de configuración precisa */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            {/* LIENZO VISUAL INTERACTIVO */}
            <div className="xl:col-span-7 space-y-4 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="font-serif text-xl font-semibold text-ink">
                    Lienzo Visual de la Página
                  </h4>
                  <p className="text-xs text-ink-muted">
                    Pulse cualquier sección para editarla directamente o ajustar sus parámetros en el panel derecho.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setLibraryModalOpen(true)}
                  className="rounded-[4px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-accent text-accent-ink hover:bg-accent-hover"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Añadir sección</span>
                </button>
              </div>

              <div className="rounded-[4px] border border-hairline bg-canvas p-4 space-y-5">
                {headerConfig.showHeader && initialPageKey !== 'inicio' && (
                  <PublicPageHeader
                    sectionIndex={headerConfig.sectionIndex}
                    sectionLabel={headerConfig.sectionLabel}
                    title={headerConfig.title}
                    description={headerConfig.description}
                  />
                )}

                {/* Banda automática prioritaria de Servicios y Convocatorias desde origen */}
                {pageMeta?.allowsServicesAndCalls && (
                  <div className="rounded-[4px] border border-dashed border-accent/50 bg-surface p-3 space-y-3">
                    <p className="text-[11px] font-mono text-accent">
                      Orden prioritario automático: si existen servicios o convocatorias asignadas a esta ubicación desde Documentación o Convocatorias, aparecen primero aquí.
                    </p>
                    <PublicLocationModulesBand
                      pageKey={initialPageKey}
                      subpageKey={activeSubpageKey}
                      documentServices={documentServices}
                      calls={calls}
                      isPreviewMode
                    />
                  </div>
                )}

                {/* Bloques configurables con edición visual directa */}
                {sections.length === 0 ? (
                  <div className="rounded-[4px] border border-dashed border-hairline bg-surface p-8 text-center space-y-3">
                    <p className="text-sm text-ink-muted">
                      Esta página no tiene secciones personalizadas todavía.
                    </p>
                    <button
                      type="button"
                      onClick={() => setLibraryModalOpen(true)}
                      className="rounded-[4px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-accent text-accent-ink"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Añadir primera sección</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {sections.map((sec, idx) => {
                      const isSelected = sec.sectionId === selectedSectionId;
                      return (
                        <div
                          key={sec.sectionId}
                          className={`rounded-[4px] border bg-surface p-2 transition-all ${
                            isSelected ? 'border-accent shadow-sm' : 'border-hairline'
                          }`}
                        >
                          {/* Barra rápida de orden y acciones sobre la sección */}
                          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 mb-2 border-b border-hairline text-xs">
                            <button
                              type="button"
                              onClick={() => setSelectedSectionId(sec.sectionId)}
                              className="font-mono font-semibold text-ink hover:text-accent text-left truncate max-w-[260px]"
                            >
                              0{idx + 1} · {sec.title || 'Sección sin título'}
                            </button>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() => handleMoveSection(sec.sectionId, -1)}
                                title="Subir"
                                className="p-1.5 rounded-[3px] border border-hairline hover:bg-surface-muted disabled:opacity-40"
                              >
                                <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === sections.length - 1}
                                onClick={() => handleMoveSection(sec.sectionId, 1)}
                                title="Bajar"
                                className="p-1.5 rounded-[3px] border border-hairline hover:bg-surface-muted disabled:opacity-40"
                              >
                                <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setSections((prev) =>
                                    prev.map((s) =>
                                      s.sectionId === sec.sectionId
                                        ? { ...s, isVisible: !s.isVisible }
                                        : s,
                                    ),
                                  )
                                }
                                title={sec.isVisible ? 'Ocultar' : 'Mostrar'}
                                className="p-1.5 rounded-[3px] border border-hairline hover:bg-surface-muted"
                              >
                                {sec.isVisible ? (
                                  <Eye className="h-3.5 w-3.5 text-green" aria-hidden="true" />
                                ) : (
                                  <EyeOff className="h-3.5 w-3.5 text-ink-muted" aria-hidden="true" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDuplicateSection(sec)}
                                title="Duplicar"
                                className="p-1.5 rounded-[3px] border border-hairline hover:bg-surface-muted"
                              >
                                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteSection(sec)}
                                title="Eliminar"
                                className="p-1.5 rounded-[3px] border border-hairline hover:bg-red-50 text-danger"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            </div>
                          </div>

                          {/* Representación visual directa clicable */}
                          <PublicConfiguredSections
                            sections={[sec]}
                            isPreviewMode
                            selectedSectionId={selectedSectionId}
                            onSelectSection={(id) => setSelectedSectionId(id)}
                          />

                          {/* Edición rápida directa en lienzo para la sección seleccionada */}
                          {isSelected && (
                            <div className="mt-2 pt-2 border-t border-hairline grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <input
                                type="text"
                                aria-label="Título rápido en lienzo"
                                value={sec.title}
                                onChange={(e) =>
                                  updateSelectedSection((p) => ({
                                    ...p,
                                    title: e.target.value,
                                  }))
                                }
                                placeholder="Título directo de la sección"
                                className="rounded-[3px] border border-hairline bg-canvas px-2.5 py-1.5 text-xs font-medium"
                              />
                              <input
                                type="text"
                                aria-label="Subtítulo rápido en lienzo"
                                value={sec.subtitle}
                                onChange={(e) =>
                                  updateSelectedSection((p) => ({
                                    ...p,
                                    subtitle: e.target.value,
                                  }))
                                }
                                placeholder="Subtítulo opcional"
                                className="rounded-[3px] border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                              />
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {/* PANEL LATERAL DE CONFIGURACIÓN PRECISA */}
            <aside className="xl:col-span-5 rounded-[4px] border border-hairline bg-surface p-4 sm:p-5 space-y-5 min-w-0">
              <div className="border-b border-hairline pb-3">
                <h4 className="font-serif text-xl font-semibold text-ink">
                  Panel de Configuración Precisa
                </h4>
                <p className="text-xs text-ink-muted">
                  Ajuste fino de contenido, medios, diseño, alineación y proporciones.
                </p>
              </div>

              {!selectedSection ? (
                <p className="text-sm text-ink-muted py-6 text-center">
                  Seleccione una sección en el lienzo visual para editar sus propiedades.
                </p>
              ) : (
                <div className="space-y-5">
                  {selectedSection.isProtected && (
                    <div className="rounded-[4px] border border-gold-border bg-surface-muted p-3 flex items-start gap-2 text-xs text-ink">
                      <ShieldAlert className="h-4 w-4 text-gold shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        <strong>Sección protegida:</strong>{' '}
                        {selectedSection.dependencyNote ||
                          'Vinculada a dependencias del portal; puede ocultarla o editarla sin eliminarla.'}
                      </span>
                    </div>
                  )}

                  {/* Textos principales */}
                  <div className="space-y-3">
                    <div>
                      <label className="block text-[11px] text-ink-muted mb-1">Antetítulo</label>
                      <input
                        type="text"
                        value={selectedSection.eyebrow}
                        onChange={(e) =>
                          updateSelectedSection((p) => ({ ...p, eyebrow: e.target.value }))
                        }
                        className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-ink-muted mb-1">Título</label>
                      <input
                        type="text"
                        value={selectedSection.title}
                        onChange={(e) =>
                          updateSelectedSection((p) => ({ ...p, title: e.target.value }))
                        }
                        className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-1.5 text-sm font-medium"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-ink-muted mb-1">Subtítulo</label>
                      <input
                        type="text"
                        value={selectedSection.subtitle}
                        onChange={(e) =>
                          updateSelectedSection((p) => ({ ...p, subtitle: e.target.value }))
                        }
                        className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-ink-muted mb-1">Contenido / Texto</label>
                      <textarea
                        rows={4}
                        value={selectedSection.body}
                        onChange={(e) =>
                          updateSelectedSection((p) => ({ ...p, body: e.target.value }))
                        }
                        className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-1.5 text-xs leading-relaxed"
                      />
                    </div>
                  </div>

                  {/* Imagen / Recurso visual */}
                  <div className="border-t border-hairline pt-4 space-y-2.5">
                    <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Imagen / Medio de la sección
                    </p>
                    <div className="flex gap-2">
                      <input
                        type="url"
                        value={selectedSection.imageUrl}
                        onChange={(e) =>
                          updateSelectedSection((p) => ({ ...p, imageUrl: e.target.value }))
                        }
                        placeholder="https://..."
                        className="rounded-[4px] w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                      />
                      <label className="rounded-[4px] inline-flex items-center gap-1 px-2.5 py-1.5 border border-hairline bg-surface-muted text-xs cursor-pointer shrink-0">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{uploadingSectionImg ? '...' : 'Subir'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="sr-only"
                          disabled={uploadingSectionImg}
                          onChange={(e) => {
                            const file = e.target.files?.[0] ?? null;
                            e.currentTarget.value = '';
                            void handleUploadSectionImage(file);
                          }}
                        />
                      </label>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={selectedSection.imageAlt}
                        onChange={(e) =>
                          updateSelectedSection((p) => ({ ...p, imageAlt: e.target.value }))
                        }
                        placeholder="Texto alternativo"
                        className="rounded-[4px] border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                      />
                      <input
                        type="text"
                        value={selectedSection.imageCaption}
                        onChange={(e) =>
                          updateSelectedSection((p) => ({
                            ...p,
                            imageCaption: e.target.value,
                          }))
                        }
                        placeholder="Pie descriptivo"
                        className="rounded-[4px] border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                      />
                    </div>
                  </div>

                  {/* Diseño, alineación, tamaños y proporciones */}
                  <div className="border-t border-hairline pt-4 space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                      Diseño, Alineación, Tamaños y Proporciones
                    </p>
                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <label className="block text-[11px] text-ink-muted mb-1">Superficie</label>
                        <select
                          value={selectedSection.layout.surfaceTone}
                          onChange={(e) =>
                            updateSelectedSection((p) => ({
                              ...p,
                              layout: {
                                ...p.layout,
                                surfaceTone: e.target.value as PageSectionBlock['layout']['surfaceTone'],
                              },
                            }))
                          }
                          className="rounded-[4px] w-full border border-hairline bg-canvas px-2 py-1.5"
                        >
                          <option value="surface">Blanco / Superficie</option>
                          <option value="canvas">Fondo suave</option>
                          <option value="muted">Neutro destacado</option>
                          <option value="sovereign">Azul soberano</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-ink-muted mb-1">Columnas</label>
                        <select
                          value={selectedSection.layout.columns}
                          onChange={(e) =>
                            updateSelectedSection((p) => ({
                              ...p,
                              layout: {
                                ...p.layout,
                                columns: Number(e.target.value) as 1 | 2 | 3,
                              },
                            }))
                          }
                          className="rounded-[4px] w-full border border-hairline bg-canvas px-2 py-1.5"
                        >
                          <option value={1}>1 columna</option>
                          <option value={2}>2 columnas</option>
                          <option value={3}>3 columnas</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-ink-muted mb-1">Alineación</label>
                        <select
                          value={selectedSection.layout.alignment}
                          onChange={(e) =>
                            updateSelectedSection((p) => ({
                              ...p,
                              layout: {
                                ...p.layout,
                                alignment: e.target.value as PageSectionBlock['layout']['alignment'],
                              },
                            }))
                          }
                          className="rounded-[4px] w-full border border-hairline bg-canvas px-2 py-1.5"
                        >
                          <option value="left">Izquierda</option>
                          <option value="center">Centrado</option>
                          <option value="right">Derecha</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-ink-muted mb-1">Espaciado</label>
                        <select
                          value={selectedSection.layout.spacing}
                          onChange={(e) =>
                            updateSelectedSection((p) => ({
                              ...p,
                              layout: {
                                ...p.layout,
                                spacing: e.target.value as PageSectionBlock['layout']['spacing'],
                              },
                            }))
                          }
                          className="rounded-[4px] w-full border border-hairline bg-canvas px-2 py-1.5"
                        >
                          <option value="compact">Compacto</option>
                          <option value="normal">Normal</option>
                          <option value="spacious">Amplio</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-ink-muted mb-1">Posición imagen</label>
                        <select
                          value={selectedSection.layout.imagePosition}
                          onChange={(e) =>
                            updateSelectedSection((p) => ({
                              ...p,
                              layout: {
                                ...p.layout,
                                imagePosition: e.target.value as PageSectionBlock['layout']['imagePosition'],
                              },
                            }))
                          }
                          className="rounded-[4px] w-full border border-hairline bg-canvas px-2 py-1.5"
                        >
                          <option value="right">Derecha</option>
                          <option value="left">Izquierda</option>
                          <option value="top">Superior</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-ink-muted mb-1">Proporción texto / imagen</label>
                        <select
                          value={selectedSection.layout.proportion}
                          onChange={(e) =>
                            updateSelectedSection((p) => ({
                              ...p,
                              layout: {
                                ...p.layout,
                                proportion: e.target.value as PageSectionBlock['layout']['proportion'],
                              },
                            }))
                          }
                          className="rounded-[4px] w-full border border-hairline bg-canvas px-2 py-1.5"
                        >
                          <option value="auto">Automática</option>
                          <option value="50-50">50% / 50%</option>
                          <option value="60-40">60% / 40%</option>
                          <option value="70-30">70% / 30%</option>
                        </select>
                      </div>
                      <div className="col-span-2">
                        <label className="block text-[11px] text-ink-muted mb-1">Ancho del contenedor</label>
                        <select
                          value={selectedSection.layout.maxWidth}
                          onChange={(e) =>
                            updateSelectedSection((p) => ({
                              ...p,
                              layout: {
                                ...p.layout,
                                maxWidth: e.target.value as PageSectionBlock['layout']['maxWidth'],
                              },
                            }))
                          }
                          className="rounded-[4px] w-full border border-hairline bg-canvas px-2 py-1.5"
                        >
                          <option value="full">Ancho completo de sección</option>
                          <option value="wide">Ancho institucional amplio</option>
                          <option value="reading">Columna de lectura editorial</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Elementos / Tarjetas / Preguntas / Cronología */}
                  <div className="border-t border-hairline pt-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Elementos o tarjetas ({selectedSection.items.length})
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedSection((p) => ({
                            ...p,
                            items: [
                              ...p.items,
                              {
                                itemId: createItemId(),
                                title: 'Nuevo elemento',
                                subtitle: '',
                                badge: `0${p.items.length + 1}`,
                                description: '',
                                imageUrl: '',
                                linkLabel: '',
                                linkUrl: '',
                                meta: '',
                              },
                            ],
                          }))
                        }
                        className="text-xs font-semibold text-accent hover:underline"
                      >
                        + Añadir elemento
                      </button>
                    </div>
                    <div className="space-y-2.5">
                      {selectedSection.items.map((item, idx) => (
                        <div
                          key={item.itemId}
                          className="rounded-[4px] border border-hairline bg-canvas p-3 space-y-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] text-gold font-semibold">
                              Elemento {idx + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                updateSelectedSection((p) => ({
                                  ...p,
                                  items: p.items.filter((i) => i.itemId !== item.itemId),
                                }))
                              }
                              className="text-[11px] text-danger hover:underline"
                            >
                              Quitar
                            </button>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            <input
                              type="text"
                              value={item.badge}
                              onChange={(e) =>
                                updateSelectedSection((p) => ({
                                  ...p,
                                  items: p.items.map((it) =>
                                    it.itemId === item.itemId
                                      ? { ...it, badge: e.target.value }
                                      : it,
                                  ),
                                }))
                              }
                              placeholder="Etiqueta"
                              className="rounded-[3px] border border-hairline bg-surface px-2 py-1 text-xs"
                            />
                            <input
                              type="text"
                              value={item.title}
                              onChange={(e) =>
                                updateSelectedSection((p) => ({
                                  ...p,
                                  items: p.items.map((it) =>
                                    it.itemId === item.itemId
                                      ? { ...it, title: e.target.value }
                                      : it,
                                  ),
                                }))
                              }
                              placeholder="Título"
                              className="col-span-2 rounded-[3px] border border-hairline bg-surface px-2 py-1 text-xs font-medium"
                            />
                          </div>
                          <textarea
                            rows={2}
                            value={item.description}
                            onChange={(e) =>
                              updateSelectedSection((p) => ({
                                ...p,
                                items: p.items.map((it) =>
                                  it.itemId === item.itemId
                                    ? { ...it, description: e.target.value }
                                    : it,
                                ),
                              }))
                            }
                            placeholder="Descripción"
                            className="rounded-[3px] w-full border border-hairline bg-surface px-2 py-1 text-xs"
                          />
                          <div className="grid grid-cols-2 gap-1.5">
                            <input
                              type="text"
                              value={item.linkLabel}
                              onChange={(e) =>
                                updateSelectedSection((p) => ({
                                  ...p,
                                  items: p.items.map((it) =>
                                    it.itemId === item.itemId
                                      ? { ...it, linkLabel: e.target.value }
                                      : it,
                                  ),
                                }))
                              }
                              placeholder="Texto enlace (opcional)"
                              className="rounded-[3px] border border-hairline bg-surface px-2 py-1 text-xs"
                            />
                            <input
                              type="text"
                              value={item.linkUrl}
                              onChange={(e) =>
                                updateSelectedSection((p) => ({
                                  ...p,
                                  items: p.items.map((it) =>
                                    it.itemId === item.itemId
                                      ? { ...it, linkUrl: e.target.value }
                                      : it,
                                  ),
                                }))
                              }
                              placeholder="/ruta o https://..."
                              className="rounded-[3px] border border-hairline bg-surface px-2 py-1 text-xs"
                            />
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Botones y Enlaces */}
                  <div className="border-t border-hairline pt-4 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                        Botones / Enlaces ({selectedSection.links.length})
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          updateSelectedSection((p) => ({
                            ...p,
                            links: [
                              ...p.links,
                              {
                                linkId: createLinkId(),
                                label: 'Consultar sección',
                                url: '/informacion-institucional',
                                variant: 'secondary',
                                openInNewTab: false,
                              },
                            ],
                          }))
                        }
                        className="text-xs font-semibold text-accent hover:underline"
                      >
                        + Añadir enlace
                      </button>
                    </div>
                    {selectedSection.links.map((lnk) => (
                      <div
                        key={lnk.linkId}
                        className="rounded-[4px] border border-hairline bg-canvas p-2.5 space-y-1.5"
                      >
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={lnk.label}
                            onChange={(e) =>
                              updateSelectedSection((p) => ({
                                ...p,
                                links: p.links.map((l) =>
                                  l.linkId === lnk.linkId
                                    ? { ...l, label: e.target.value }
                                    : l,
                                ),
                              }))
                            }
                            placeholder="Texto del botón"
                            className="rounded-[3px] border border-hairline bg-surface px-2 py-1 text-xs"
                          />
                          <input
                            type="text"
                            value={lnk.url}
                            onChange={(e) =>
                              updateSelectedSection((p) => ({
                                ...p,
                                links: p.links.map((l) =>
                                  l.linkId === lnk.linkId
                                    ? { ...l, url: e.target.value }
                                    : l,
                                ),
                              }))
                            }
                            placeholder="/ruta o https://..."
                            className="rounded-[3px] border border-hairline bg-surface px-2 py-1 text-xs"
                          />
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <select
                            value={lnk.variant}
                            onChange={(e) =>
                              updateSelectedSection((p) => ({
                                ...p,
                                links: p.links.map((l) =>
                                  l.linkId === lnk.linkId
                                    ? {
                                        ...l,
                                        variant: e.target.value as 'primary' | 'secondary' | 'ghost',
                                      }
                                    : l,
                                ),
                              }))
                            }
                            className="rounded-[3px] border border-hairline bg-surface px-2 py-1"
                          >
                            <option value="primary">Botón principal</option>
                            <option value="secondary">Botón secundario</option>
                            <option value="ghost">Enlace simple</option>
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              updateSelectedSection((p) => ({
                                ...p,
                                links: p.links.filter((l) => l.linkId !== lnk.linkId),
                              }))
                            }
                            className="text-danger hover:underline"
                          >
                            Eliminar
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      ) : (
        /* B. PREVISUALIZAR */
        <div className="space-y-4">
          <div className="rounded-[4px] border border-hairline bg-surface-muted p-4 text-xs text-ink-muted flex flex-wrap items-center justify-between gap-2">
            <span>
              Vista previa exacta antes de publicar. Si esta página tiene servicios o convocatorias asignados desde sus módulos de origen, se muestran <strong>primero</strong> y después su contenido informativo.
            </span>
            <span className="font-mono text-ink">
              {replaceDefaultContent
                ? 'Modo: Secciones personalizadas activas'
                : 'Modo: Encabezado + contenido institucional base'}
            </span>
          </div>

          <div
            style={previewVars}
            className="rounded-[4px] border border-hairline bg-canvas text-ink p-4 sm:p-8 space-y-10 shadow-sm"
          >
            {headerConfig.showHeader && (
              <PublicPageHeader
                sectionIndex={headerConfig.sectionIndex}
                sectionLabel={headerConfig.sectionLabel}
                title={headerConfig.title}
                description={headerConfig.description}
              />
            )}

            {headerConfig.coverImageUrl && (
              <figure className="overflow-hidden rounded-[4px] border border-hairline bg-surface">
                <img
                  src={headerConfig.coverImageUrl}
                  alt={headerConfig.title}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[320px] object-cover"
                />
              </figure>
            )}

            {pageMeta?.allowsServicesAndCalls && (
              <PublicLocationModulesBand
                pageKey={initialPageKey}
                subpageKey={activeSubpageKey}
                documentServices={documentServices}
                calls={calls}
                includeCategoryFallbacks
                isPreviewMode
              />
            )}

            <PublicConfiguredSections sections={sections} isPreviewMode />
          </div>
        </div>
      )}

      <SectionLibraryModal
        isOpen={libraryModalOpen}
        onClose={() => setLibraryModalOpen(false)}
        onSelectPreset={handleAddSection}
      />

      <ConfirmDialog
        isOpen={confirmPublishOpen}
        title="Confirmar publicación en el Portal Público"
        description={`Se publicarán los cambios de "${pageMeta?.label || initialPageKey}${activeSubpageKey ? ` · ${activeSubpageKey}` : ''}" y pasarán a ser visibles para todos los visitantes del portal.`}
        isBusy={busyMode === 'publish'}
        onConfirm={() => void handlePersist('publish')}
        onCancel={() => setConfirmPublishOpen(false)}
      />

      <ConfirmDialog
        isOpen={confirmResetOpen}
        title="Restablecer contenido predeterminado"
        description="Se eliminará la personalización guardada únicamente para esta página o subpágina, restaurando su contenido institucional predeterminado."
        isBusy={busyMode === 'reset'}
        onConfirm={() => void handleResetDefault()}
        onCancel={() => setConfirmResetOpen(false)}
      />
    </div>
  );
}
