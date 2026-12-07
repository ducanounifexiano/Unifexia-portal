import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  FileUp,
  GitBranch,
  LayoutTemplate,
  Lock,
  Save,
  Send,
  Settings2,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { DocumentSnapshotRenderer } from '../../../../components/institutional/DocumentSnapshotRenderer';
import { DocumentTemplateDesigner } from '../../../../components/institutional/DocumentTemplateDesigner';
import { ConfirmDialog } from '../../../../components/ui/ConfirmDialog';
import {
  DOWNLOADABLE_DOC_STATUS_LABELS,
  OFFICIAL_DOCUMENT_CATEGORIES,
  formatDocumentCategoryLabel,
} from '../../../../lib/documentLabels';
import {
  assertDownloadableTemplateHasNoUserOrFormVariables,
  buildImmutableRenderedSnapshot,
  buildRealPdfBytes,
  buildResolvedVariableMap,
  triggerBlobDownload,
} from '../../../../lib/documentUtils/documentRenderer';
import { isIssuingResourceCurrentlyUsable } from '../../../../lib/firebase/services/centroFirmasHelperBridge';
import {
  checkManualFolioAvailability,
  createSubstitutionDraftFromActive,
  downloadIssuedDownloadablePdf,
  emitDownloadableDocument,
  fetchStoredPdfBytes,
  saveDownloadableDocumentDraft,
  validateAndUploadRawPdfForDownloadable,
} from '../../../../lib/firebase/services/downloadableDocsService';
import {
  PUBLIC_PORTAL_DESTINATIONS,
  getPortalDestinationByKey,
  resolveDestinationLabels,
} from '../../../../lib/portalDestinations';
import type {
  DocumentCategory,
  DownloadableDocumentRecord,
  DownloadableSourceMode,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  IssuingActorRecord,
  OfficialDocumentCategory,
} from '../../../../types/portal';

type DownloadablePanelTab = 'general' | 'designer' | 'preview';

interface DownloadableDocPanelProps {
  initialDocument: DownloadableDocumentRecord;
  actors: IssuingActorRecord[];
  signatures: GraphicSignatureRecord[];
  seals: InstitutionalSealRecord[];
  actorUid: string;
  actorEmail: string;
  actorName: string;
  canEditOrEmit: boolean;
  onBack: () => void;
  onChanged: (updatedDoc?: DownloadableDocumentRecord) => Promise<void>;
  onOpenSubstitutionDraft: (newDraft: DownloadableDocumentRecord) => void;
}

export function DownloadableDocPanel({
  initialDocument,
  actors,
  signatures,
  seals,
  actorUid,
  actorEmail,
  actorName,
  canEditOrEmit,
  onBack,
  onChanged,
  onOpenSubstitutionDraft,
}: DownloadableDocPanelProps) {
  const [draft, setDraft] = useState<DownloadableDocumentRecord>(() =>
    JSON.parse(JSON.stringify(initialDocument)) as DownloadableDocumentRecord,
  );
  const [activeTab, setActiveTab] = useState<DownloadablePanelTab>(() =>
    initialDocument.status === 'draft' ? 'general' : 'preview',
  );

  const isImmutable = draft.status !== 'draft';
  const isReadOnly = isImmutable || !canEditOrEmit;

  const [checkingFolio, setCheckingFolio] = useState(false);
  const [folioCheckResult, setFolioCheckResult] = useState<{
    folio: string;
    available: boolean;
    message: string;
  } | null>(null);

  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [downloadingSample, setDownloadingSample] = useState(false);
  const [emitting, setEmitting] = useState(false);
  const [confirmEmitOpen, setConfirmEmitOpen] = useState(false);
  const [substituting, setSubstituting] = useState(false);

  const [uploadedPreviewUrl, setUploadedPreviewUrl] = useState<string>('');
  const [loadingPdfPreview, setLoadingPdfPreview] = useState(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  useEffect(() => {
    setDraft(JSON.parse(JSON.stringify(initialDocument)) as DownloadableDocumentRecord);
    setActiveTab(initialDocument.status === 'draft' ? 'general' : 'preview');
    setFolioCheckResult(null);
    setErrorMsg(null);
    setFeedbackMsg(null);
  }, [initialDocument.docId, initialDocument.status]);

  // Preparar URL de previsualización limpia para PDF subido
  useEffect(() => {
    let active = true;
    let createdBlobUrl = '';

    async function resolveUploadPreview() {
      if (activeTab !== 'preview' || draft.sourceMode !== 'upload') {
        setUploadedPreviewUrl('');
        return;
      }
      if (draft.uploadedPdfMeta?.fileUrl || draft.fileUrl) {
        setUploadedPreviewUrl(draft.uploadedPdfMeta?.fileUrl || draft.fileUrl);
        return;
      }
      if (draft.uploadedPdfMeta?.inlineBlobDocId || draft.inlineBlobDocId) {
        setLoadingPdfPreview(true);
        try {
          const bytes = await fetchStoredPdfBytes(draft);
          if (!active) return;
          if (bytes) {
            const ab = new ArrayBuffer(bytes.byteLength);
            new Uint8Array(ab).set(bytes);
            const blob = new Blob([ab], { type: 'application/pdf' });
            createdBlobUrl = URL.createObjectURL(blob);
            setUploadedPreviewUrl(createdBlobUrl);
          }
        } catch {
          if (active) setUploadedPreviewUrl('');
        } finally {
          if (active) setLoadingPdfPreview(false);
        }
      } else {
        setUploadedPreviewUrl('');
      }
    }

    void resolveUploadPreview();
    return () => {
      active = false;
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl);
      }
    };
  }, [
    activeTab,
    draft.sourceMode,
    draft.fileUrl,
    draft.inlineBlobDocId,
    draft.uploadedPdfMeta,
  ]);

  const entityActors = useMemo(
    () =>
      actors.filter(
        (a) =>
          (a.actorType === 'entity' || a.actorType === 'institution') &&
          a.status === 'active',
      ),
    [actors],
  );
  const authorityActors = useMemo(
    () =>
      actors.filter(
        (a) =>
          a.actorType === 'authority' &&
          a.status === 'active' &&
          (!draft.issuerEntityId || !a.parentEntityId || a.parentEntityId === draft.issuerEntityId),
      ),
    [actors, draft.issuerEntityId],
  );

  const selectedCategories: OfficialDocumentCategory[] = useMemo(
    () =>
      Array.isArray(draft.categories) && draft.categories.length > 0
        ? draft.categories
        : draft.category
          ? [draft.category]
          : ['civil'],
    [draft.categories, draft.category],
  );

  const categoriesForResourceCheck: DocumentCategory[] = useMemo(
    () => Array.from(new Set<DocumentCategory>(selectedCategories)),
    [selectedCategories],
  );

  const eligibleSignatures = useMemo(
    () =>
      signatures.filter((sig) => {
        if (!draft.issuerAuthorityId && !draft.issuerEntityId) return false;
        const matchesOwner =
          sig.ownerActorType === 'authority'
            ? Boolean(draft.issuerAuthorityId) && sig.ownerActorId === draft.issuerAuthorityId
            : (Boolean(draft.issuerAuthorityId) && sig.ownerActorId === draft.issuerAuthorityId) ||
              (Boolean(draft.issuerEntityId) && sig.ownerActorId === draft.issuerEntityId);
        if (!matchesOwner) return false;
        const ownerActor = actors.find((a) => a.actorId === sig.ownerActorId) || null;
        return isIssuingResourceCurrentlyUsable(sig, categoriesForResourceCheck, ownerActor).usable;
      }),
    [signatures, actors, draft.issuerAuthorityId, draft.issuerEntityId, categoriesForResourceCheck],
  );

  const eligibleSeals = useMemo(
    () =>
      seals.filter((seal) => {
        if (!draft.issuerEntityId && !draft.issuerAuthorityId) return false;
        const matchesOwner =
          (Boolean(draft.issuerEntityId) && seal.ownerActorId === draft.issuerEntityId) ||
          (Boolean(draft.issuerAuthorityId) && seal.ownerActorId === draft.issuerAuthorityId);
        if (!matchesOwner) return false;
        const ownerActor = actors.find((a) => a.actorId === seal.ownerActorId) || null;
        return isIssuingResourceCurrentlyUsable(seal, categoriesForResourceCheck, ownerActor).usable;
      }),
    [seals, actors, draft.issuerEntityId, draft.issuerAuthorityId, categoriesForResourceCheck],
  );

  const currentPageDest = useMemo(
    () => getPortalDestinationByKey(draft.targetPageKey),
    [draft.targetPageKey],
  );

  const toggleCategory = (cat: OfficialDocumentCategory) => {
    if (isReadOnly) return;
    const next = selectedCategories.includes(cat)
      ? selectedCategories.filter((c) => c !== cat)
      : [...selectedCategories, cat];
    if (next.length === 0) return;
    setDraft((prev) => ({
      ...prev,
      categories: next,
      category: next[0],
    }));
  };

  const handleCheckFolio = async () => {
    const clean = draft.folio.trim();
    if (!clean) {
      setErrorMsg('Ingrese un folio antes de comprobar su disponibilidad.');
      return;
    }
    setCheckingFolio(true);
    setErrorMsg(null);
    try {
      const res = await checkManualFolioAvailability(clean, draft.docId);
      setFolioCheckResult({
        folio: clean,
        available: res.available,
        message: res.available
          ? `Folio "${clean}" disponible para emisión única.`
          : res.reason || 'El folio ya se encuentra en uso.',
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error comprobando disponibilidad del folio.',
      );
    } finally {
      setCheckingFolio(false);
    }
  };

  const handleUploadPdf = async (file: File | null) => {
    if (!file || isReadOnly) return;
    setUploadingPdf(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const meta = await validateAndUploadRawPdfForDownloadable({
        file,
        docId: draft.docId,
        actorUid,
      });
      setDraft((prev) => ({
        ...prev,
        sourceMode: 'upload',
        uploadedPdfMeta: meta,
        fileUrl: meta.fileUrl,
        storagePath: meta.storagePath,
        inlineBlobDocId: meta.inlineBlobDocId || '',
      }));
      setFeedbackMsg(
        `Archivo PDF "${meta.fileName}" cargado intacto (${Math.round(
          meta.fileSize / 1024,
        )} KB) sin conversión ni alteración.`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No fue posible adjuntar el archivo PDF.',
      );
    } finally {
      setUploadingPdf(false);
    }
  };

  // Previsualización limpia para modo Diseño (usa snapshot inmutable si ya está emitido)
  const previewSnapshot = useMemo(() => {
    if (draft.status !== 'draft' && draft.renderedSnapshot) {
      return draft.renderedSnapshot;
    }
    const previewFolio = draft.folio.trim()
      ? `${draft.folio.trim()}-PRUEBA`
      : 'UNX-PRUEBA-SIN-FOLIO';
    const vars = buildResolvedVariableMap({
      issuerEntityName: draft.issuerEntityName || 'Entidad Emisora',
      issuerAuthorityName: draft.issuerAuthorityName || 'Autoridad Emisora',
      issuerAuthorityTitle: draft.issuerAuthorityTitle || 'Cargo Oficial',
      folio: previewFolio,
      verificationCode: 'UNX-MUESTRA-0000',
      issueDate: new Date().toISOString().slice(0, 10),
    });
    return buildImmutableRenderedSnapshot({
      templateConfig: draft.templateConfig,
      resolvedVariables: vars,
      signatures,
      seals,
      issuerEntityName: draft.issuerEntityName,
      issuerAuthorityName: draft.issuerAuthorityName,
      issuerAuthorityTitle: draft.issuerAuthorityTitle,
      isPreviewSample: draft.status === 'draft',
    });
  }, [draft, signatures, seals]);

  const handleDownloadSamplePdf = async () => {
    setErrorMsg(null);
    setDownloadingSample(true);
    try {
      if (draft.sourceMode === 'upload') {
        await downloadIssuedDownloadablePdf(draft);
        return;
      }
      assertDownloadableTemplateHasNoUserOrFormVariables(draft.templateConfig);
      const previewFolio = draft.folio.trim()
        ? `${draft.folio.trim()}-MUESTRA`
        : 'UNX-DOC-MUESTRA';
      const pdfBytes = await buildRealPdfBytes({
        snapshot: previewSnapshot,
        folio: previewFolio,
        verificationCode: 'UNX-MUESTRA-0000',
        title: `${draft.title || 'Documento Institucional'} (Muestra)`,
        isSampleWatermark: true,
      });
      const slug = (draft.folio.trim() || draft.title || 'documento-prueba')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '-');
      triggerBlobDownload(pdfBytes, `${slug}-muestra.pdf`, 'application/pdf');
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No fue posible generar el PDF de prueba.',
      );
    } finally {
      setDownloadingSample(false);
    }
  };

  const handleSaveDraft = async () => {
    if (isReadOnly) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    setSavingDraft(true);
    try {
      const saved = await saveDownloadableDocumentDraft({
        draft,
        actorUid,
        actorEmail,
      });
      setDraft(saved);
      setFeedbackMsg(
        `Borrador "${saved.title}" guardado en el catálogo sin publicar ni emitir.`,
      );
      await onChanged(saved);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al guardar el borrador.',
      );
    } finally {
      setSavingDraft(false);
    }
  };

  const handleEmitDocument = async () => {
    if (isReadOnly) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    setConfirmEmitOpen(false);
    setEmitting(true);
    try {
      const emitted = await emitDownloadableDocument({
        draft,
        signatures,
        seals,
        actorUid,
        actorEmail,
        actorName,
      });
      setDraft(emitted);
      setFeedbackMsg(
        `Documento emitido con folio ${emitted.folio} y código ${emitted.verificationCode}. Publicado en ${emitted.targetPageLabel}${
          emitted.targetSubpageLabel ? ` → ${emitted.targetSubpageLabel}` : ''
        } e indexado en /verificar.`,
      );
      await onChanged(emitted);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No fue posible completar la emisión oficial.',
      );
    } finally {
      setEmitting(false);
    }
  };

  const handleStartSubstitution = async () => {
    if (draft.status !== 'active' || !canEditOrEmit) return;
    setSubstituting(true);
    setErrorMsg(null);
    try {
      const subDraft = await createSubstitutionDraftFromActive({
        activeDoc: draft,
        actorUid,
        actorEmail,
      });
      await onChanged();
      onOpenSubstitutionDraft(subDraft);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No fue posible iniciar el borrador de sustitución.',
      );
    } finally {
      setSubstituting(false);
    }
  };

  const destSummary = resolveDestinationLabels(
    draft.targetPageKey,
    draft.targetSubpageKey,
  );

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <div className="bg-surface border border-hairline rounded-sm p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sovereign-blue hover:text-navy-deep mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver al módulo Documentación
          </button>
          <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
            Documento Institucional Descargable · v{draft.versionNumber || 1} ·{' '}
            {DOWNLOADABLE_DOC_STATUS_LABELS[draft.status]}
            {draft.replacesFolio ? ` · Sustituye a ${draft.replacesFolio}` : ''}
          </div>
          <h3 className="font-serif text-xl text-navy-deep mt-0.5 truncate">
            {draft.title || 'Nuevo documento institucional descargable'}
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isImmutable && (
            <button
              type="button"
              onClick={() => void downloadIssuedDownloadablePdf(draft)}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Descargar PDF emitido
            </button>
          )}
          {draft.status === 'active' && canEditOrEmit && (
            <button
              type="button"
              disabled={substituting}
              onClick={handleStartSubstitution}
              className="min-h-[40px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
            >
              <GitBranch className="w-4 h-4" />
              {substituting ? 'Preparando v' + ((draft.versionNumber || 1) + 1) + '...' : 'Sustituir versión'}
            </button>
          )}
        </div>
      </div>

      {/* Aviso de inmutabilidad cuando ya fue emitido */}
      {isImmutable && (
        <div
          className={`border rounded-sm p-4 text-xs flex items-start gap-3 ${
            draft.status === 'active'
              ? 'bg-emerald-50/70 border-emerald-300 text-emerald-950'
              : 'bg-amber-50/80 border-amber-300 text-amber-950'
          }`}
        >
          <Lock className="w-4 h-4 shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0">
            <div className="font-semibold">
              {draft.status === 'active'
                ? 'Documento emitido vigente — Registro histórico cerrado e inmutable'
                : `Documento en estado «${DOWNLOADABLE_DOC_STATUS_LABELS[draft.status]}» — Archivo histórico cerrado`}
            </div>
            <p>
              Folio oficial:{' '}
              <span className="font-mono font-semibold">{draft.folio}</span> · Código de
              verificación:{' '}
              <span className="font-mono font-semibold">{draft.verificationCode}</span> ·
              Emitido el{' '}
              <span className="font-mono">{draft.issueDate || '—'}</span> por{' '}
              <strong>{draft.issuedByName || draft.issuedByEmail || 'Autoridad'}</strong>.
            </p>
            {draft.replacedByFolio && (
              <p className="font-semibold">
                Sustituido por versión posterior con folio:{' '}
                <span className="font-mono">{draft.replacedByFolio}</span>.
              </p>
            )}
          </div>
        </div>
      )}

      {draft.status === 'draft' && draft.replacesFolio && (
        <div className="bg-blue-50/70 border border-blue-200 text-navy-deep rounded-sm p-4 text-xs flex items-start gap-2.5">
          <GitBranch className="w-4 h-4 text-sovereign-blue shrink-0 mt-0.5" />
          <div>
            <strong>Borrador de sustitución (v{draft.versionNumber}):</strong> Al emitir
            este documento, el registro anterior con folio{' '}
            <span className="font-mono font-semibold">{draft.replacesFolio}</span>{' '}
            pasará automáticamente a estado <strong>Sustituido</strong> tanto en su
            historial como en <span className="font-mono">/verificar</span>. Debe asignar
            un folio manual nuevo y único.
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 border border-red-300 text-red-900 text-xs px-4 py-3 rounded-sm flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
      {feedbackMsg && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs px-4 py-3 rounded-sm flex items-start gap-2">
          <Check className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Estrictamente 3 secciones en el mini-panel */}
      <div className="flex flex-wrap gap-2 border-b border-hairline pb-3">
        {(
          [
            { key: 'general', label: 'A. Configuración general', icon: Settings2 },
            { key: 'designer', label: 'B. Diseñador', icon: LayoutTemplate },
            { key: 'preview', label: 'C. Previsualización', icon: Eye },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-sm cursor-pointer ${
                activeTab === tab.key
                  ? 'bg-sovereign-blue text-white'
                  : 'bg-surface border border-hairline text-navy-deep hover:bg-canvas'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* SECCIÓN 1: CONFIGURACIÓN GENERAL */}
      {activeTab === 'general' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-5">
          {/* Identificación y descripción */}
          <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-4">
            <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
              1. Identificación y categorías documentales oficiales
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <label className="text-xs space-y-1 block">
                <span className="font-semibold text-navy-deep block">
                  Nombre oficial del documento *
                </span>
                <input
                  type="text"
                  disabled={isReadOnly}
                  value={draft.title}
                  onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                  placeholder="Ej. Reglamento Orgánico de las Fuerzas Ducanes"
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm disabled:opacity-70"
                />
              </label>

              <label className="text-xs space-y-1 block">
                <span className="font-semibold text-navy-deep block">
                  Folio oficial manual * (único y permanente)
                </span>
                <div className="flex flex-wrap sm:flex-nowrap gap-2">
                  <input
                    type="text"
                    disabled={isReadOnly}
                    value={draft.folio}
                    onChange={(e) => {
                      setFolioCheckResult(null);
                      setDraft({
                        ...draft,
                        folio: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                      });
                    }}
                    placeholder="Ej. UNX-CONST-2026-01"
                    className="flex-1 min-w-[160px] min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm font-mono disabled:opacity-70"
                  />
                  {!isReadOnly && (
                    <button
                      type="button"
                      disabled={checkingFolio || !draft.folio.trim()}
                      onClick={() => void handleCheckFolio()}
                      className="min-h-[40px] px-3 py-2 text-xs font-semibold border border-hairline rounded-sm bg-surface text-navy-deep hover:bg-white cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {checkingFolio ? 'Validando...' : 'Validar folio'}
                    </button>
                  )}
                </div>
                {folioCheckResult && (
                  <div
                    className={`text-[11px] font-medium mt-1 ${
                      folioCheckResult.available ? 'text-emerald-800' : 'text-red-800'
                    }`}
                  >
                    {folioCheckResult.message}
                  </div>
                )}
              </label>
            </div>

            <label className="text-xs space-y-1 block">
              <span className="font-semibold text-navy-deep block">Descripción pública</span>
              <textarea
                rows={3}
                disabled={isReadOnly}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder="Resumen institucional del alcance, contenido y propósito del documento descargable..."
                className="w-full px-3 py-2 border border-hairline rounded-sm bg-surface text-sm disabled:opacity-70"
              />
            </label>

            <div className="space-y-2">
              <span className="text-xs font-semibold text-navy-deep block">
                Categoría(s) documentales oficiales *
              </span>
              <div className="flex flex-wrap gap-2">
                {OFFICIAL_DOCUMENT_CATEGORIES.map((cat) => {
                  const checked = selectedCategories.includes(cat.value);
                  return (
                    <label
                      key={cat.value}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs border rounded-sm ${
                        isReadOnly ? 'cursor-default opacity-80' : 'cursor-pointer'
                      } ${
                        checked
                          ? 'bg-sovereign-blue text-white border-sovereign-blue font-semibold'
                          : 'bg-surface border-hairline text-navy-deep hover:bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        disabled={isReadOnly}
                        checked={checked}
                        onChange={() => toggleCategory(cat.value)}
                      />
                      <span>{cat.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Ubicación pública en 2 niveles reales */}
          <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-3">
            <div className="border-b border-hairline pb-2">
              <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep">
                2. Destino público de publicación (estructura real del portal)
              </div>
              <p className="text-xs text-ink-muted mt-0.5">
                Si elige una subpágina específica, el documento aparecerá únicamente dentro
                de esa subpágina y no se duplicará en la página principal.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Página pública de destino *
                </span>
                <select
                  disabled={isReadOnly}
                  value={draft.targetPageKey}
                  onChange={(e) => {
                    const pageKey = e.target.value;
                    const labels = resolveDestinationLabels(pageKey, '');
                    setDraft({
                      ...draft,
                      targetPageKey: pageKey,
                      targetPageLabel: labels.pageLabel,
                      targetSubpageKey: '',
                      targetSubpageLabel: '',
                    });
                  }}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm disabled:opacity-70"
                >
                  {PUBLIC_PORTAL_DESTINATIONS.map((page) => (
                    <option key={page.pageKey} value={page.pageKey}>
                      {page.label} ({page.path})
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Subpágina de destino (cuando aplique)
                </span>
                <select
                  disabled={
                    isReadOnly ||
                    !currentPageDest ||
                    currentPageDest.subpages.length === 0
                  }
                  value={draft.targetSubpageKey || ''}
                  onChange={(e) => {
                    const subKey = e.target.value;
                    const labels = resolveDestinationLabels(draft.targetPageKey, subKey);
                    setDraft({
                      ...draft,
                      targetSubpageKey: subKey,
                      targetSubpageLabel: labels.subpageLabel,
                    });
                  }}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm disabled:opacity-60"
                >
                  <option value="">
                    {currentPageDest && currentPageDest.subpages.length > 0
                      ? 'Página principal directamente (sin subpágina)'
                      : 'Esta página no tiene subpáginas'}
                  </option>
                  {(currentPageDest?.subpages || []).map((sub) => (
                    <option key={sub.subpageKey} value={sub.subpageKey}>
                      {sub.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="text-[11px] text-ink-muted bg-surface border border-hairline px-3 py-2 rounded-sm">
              Ruta pública asignada al emitir:{' '}
              <span className="font-semibold text-navy-deep">
                {destSummary.pageLabel}
                {destSummary.subpageLabel ? ` → ${destSummary.subpageLabel}` : ''}
              </span>
            </div>
          </div>

          {/* Entidad y autoridad emisora desde Centro de Firmas y Sellos */}
          <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-3">
            <div className="border-b border-hairline pb-2">
              <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep">
                3. Entidad y autoridad emisora (Centro de Firmas y Sellos)
              </div>
              <p className="text-xs text-ink-muted mt-0.5">
                Los cambios posteriores en Centro de Firmas y Sellos nunca alterarán
                documentos ya emitidos ni sus instantáneas archivadas.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Entidad / Institución emisora *
                </span>
                <select
                  disabled={isReadOnly}
                  value={draft.issuerEntityId}
                  onChange={(e) => {
                    const nextEntityId = e.target.value;
                    const matched = entityActors.find((a) => a.actorId === nextEntityId);
                    const curAuth = actors.find(
                      (a) => a.actorId === draft.issuerAuthorityId,
                    );
                    const keepAuth =
                      !nextEntityId ||
                      !curAuth?.parentEntityId ||
                      curAuth.parentEntityId === nextEntityId;
                    setDraft({
                      ...draft,
                      issuerEntityId: nextEntityId,
                      issuerEntityName: matched?.name || '',
                      ...(keepAuth
                        ? {}
                        : {
                            issuerAuthorityId: '',
                            issuerAuthorityName: '',
                            issuerAuthorityTitle: '',
                          }),
                    });
                  }}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm disabled:opacity-70"
                >
                  <option value="">Seleccione entidad emisora activa...</option>
                  {entityActors.map((a) => (
                    <option key={a.actorId} value={a.actorId}>
                      {a.name} ({a.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Autoridad emisora titular *
                </span>
                <select
                  disabled={isReadOnly}
                  value={draft.issuerAuthorityId}
                  onChange={(e) => {
                    const matched = authorityActors.find(
                      (a) => a.actorId === e.target.value,
                    );
                    setDraft({
                      ...draft,
                      issuerAuthorityId: e.target.value,
                      issuerAuthorityName: matched?.holderName || matched?.name || '',
                      issuerAuthorityTitle: matched?.officialTitle || matched?.name || '',
                    });
                  }}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm disabled:opacity-70"
                >
                  <option value="">Seleccione autoridad emisora activa...</option>
                  {authorityActors.map((a) => (
                    <option key={a.actorId} value={a.actorId}>
                      {a.name} — {a.holderName || a.officialTitle} ({a.code})
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="text-xs space-y-1 block pt-1">
              <span className="font-semibold text-navy-deep block">
                Nota institucional pública (opcional)
              </span>
              <input
                type="text"
                disabled={isReadOnly}
                value={draft.publicNote || ''}
                onChange={(e) => setDraft({ ...draft, publicNote: e.target.value })}
                placeholder="Ej. Texto íntegro promulgado por acuerdo del órgano competente..."
                className="w-full min-h-[38px] px-3 py-1.5 border border-hairline rounded-sm bg-surface text-sm disabled:opacity-70"
              />
            </label>
            <p className="text-[11px] text-ink-muted">
              Aviso jurídico automático: La publicación y verificabilidad acreditan la
              autenticidad del archivo emitido y no implican por sí mismas aprobación
              normativa automática.
            </p>
          </div>
        </div>
      )}

      {/* SECCIÓN 2: DISEÑADOR */}
      {activeTab === 'designer' && (
        <div className="space-y-4">
          {/* Selector de origen: Diseñar vs Subir PDF */}
          <div className="bg-surface border border-hairline rounded-sm p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  {
                    mode: 'design',
                    label: 'Diseñar documento en editor visual',
                    icon: LayoutTemplate,
                  },
                  {
                    mode: 'upload',
                    label: 'Subir documento PDF existente',
                    icon: FileUp,
                  },
                ] as { mode: DownloadableSourceMode; label: string; icon: typeof FileUp }[]
              ).map((opt) => {
                const Icon = opt.icon;
                const active = draft.sourceMode === opt.mode;
                return (
                  <button
                    key={opt.mode}
                    type="button"
                    disabled={isReadOnly}
                    onClick={() =>
                      setDraft((prev) => ({ ...prev, sourceMode: opt.mode }))
                    }
                    className={`min-h-[38px] inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-sm cursor-pointer disabled:cursor-default ${
                      active
                        ? 'bg-sovereign-blue text-white'
                        : 'bg-canvas border border-hairline text-navy-deep hover:bg-white'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    {opt.label}
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] text-ink-muted">
              {draft.sourceMode === 'design'
                ? 'Modo diseño multipágina con variables institucionales y QR.'
                : 'El archivo PDF subido se conserva íntegro sin convertirlo a plantilla editable.'}
            </span>
          </div>

          {draft.sourceMode === 'design' ? (
            <DocumentTemplateDesigner
              templateConfig={draft.templateConfig}
              onChangeTemplateConfig={(nextTemplate) =>
                setDraft((prev) => ({ ...prev, templateConfig: nextTemplate }))
              }
              documentTitle={draft.title || 'Documento Institucional'}
              folioPreview={draft.folio.trim() || 'UNX-DOC-MANUAL'}
              verificationCodePreview={draft.verificationCode || 'UNX-MUESTRA-0000'}
              issuerEntityName={draft.issuerEntityName}
              issuerAuthorityName={draft.issuerAuthorityName}
              issuerAuthorityTitle={draft.issuerAuthorityTitle}
              allSignatures={signatures}
              allSeals={seals}
              eligibleSignatures={eligibleSignatures}
              eligibleSeals={eligibleSeals}
              actorUid={actorUid}
              includeFormVariables={false}
              showVersionHistoryControls={false}
              hideInternalPreviewToggle
              readOnly={isReadOnly}
              onFeedback={(msg) => {
                setErrorMsg(null);
                setFeedbackMsg(msg);
              }}
              onError={(err) => {
                setFeedbackMsg(null);
                setErrorMsg(err);
              }}
            />
          ) : (
            <div className="bg-surface border border-hairline rounded-sm p-6 space-y-5">
              <div className="border-b border-hairline pb-3">
                <h4 className="font-serif text-lg text-navy-deep flex items-center gap-2">
                  <FileText className="w-5 h-5 text-sovereign-blue" />
                  Carga directa de PDF oficial maquetado
                </h4>
                <p className="text-xs text-ink-muted mt-1">
                  El archivo PDF adjuntado se preserva sin modificar su maquetación original
                  y no se convierte en bloques editables. Máximo 15 MB, cabecera{' '}
                  <span className="font-mono">%PDF-</span> obligatoria.
                </p>
              </div>

              {!isReadOnly && (
                <div className="border border-dashed border-hairline bg-canvas rounded-sm p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1 text-xs">
                    <div className="font-semibold text-navy-deep">
                      {draft.uploadedPdfMeta
                        ? 'Reemplazar archivo PDF del borrador'
                        : 'Seleccionar documento PDF desde su equipo'}
                    </div>
                    <p className="text-ink-muted">
                      Únicamente archivos válidos con extensión <span className="font-mono">.pdf</span>{' '}
                      y tipo <span className="font-mono">application/pdf</span>.
                    </p>
                  </div>
                  <label className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer shrink-0">
                    <Upload className="w-4 h-4" />
                    <span>{uploadingPdf ? 'Validando y subiendo...' : 'Subir PDF (.pdf)'}</span>
                    <input
                      type="file"
                      accept="application/pdf,.pdf"
                      disabled={uploadingPdf}
                      className="sr-only"
                      onChange={(e) => {
                        void handleUploadPdf(e.target.files?.[0] ?? null);
                        e.target.value = '';
                      }}
                    />
                  </label>
                </div>
              )}

              {draft.uploadedPdfMeta ? (
                <div className="border border-hairline bg-canvas rounded-sm p-4 space-y-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-emerald-900">
                    <CheckCircle2 className="w-4 h-4 text-emerald-700" />
                    <span>PDF oficial adjunto íntegro</span>
                  </div>
                  <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                    <div>
                      <dt className="text-ink-muted">Nombre de archivo</dt>
                      <dd className="font-semibold text-navy-deep truncate">
                        {draft.uploadedPdfMeta.fileName}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Tamaño</dt>
                      <dd className="font-mono text-navy-deep tabular-nums">
                        {Math.max(1, Math.round(draft.uploadedPdfMeta.fileSize / 1024))} KB
                      </dd>
                    </div>
                    <div>
                      <dt className="text-ink-muted">Huella SHA-256 original</dt>
                      <dd className="font-mono text-[11px] text-navy-deep truncate">
                        {draft.uploadedPdfMeta.sha256Checksum || 'Calculada al emitir'}
                      </dd>
                    </div>
                  </dl>
                </div>
              ) : (
                <div className="border border-hairline bg-canvas rounded-sm p-4 text-xs text-ink-muted">
                  Aún no hay ningún archivo PDF adjunto en este documento.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SECCIÓN 3: PREVISUALIZACIÓN FINAL LIMPIA (SIN CONTROLES DE EDICIÓN, ESTRICTAMENTE 3 BOTONES PRINCIPALES) */}
      {activeTab === 'preview' && (
        <div className="space-y-5">
          {/* Resumen institucional limpio de verificación previa */}
          <div className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
            <div className="border-b border-hairline pb-3 flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
                  Revisión final previo a emisión y publicación
                </div>
                <h4 className="font-serif text-xl text-navy-deep mt-0.5">
                  {draft.title || 'Sin título asignado'}
                </h4>
              </div>
              <div className="text-xs font-mono bg-canvas border border-hairline px-3 py-1.5 rounded-sm text-navy-deep">
                Folio: {draft.folio.trim() || 'Pendiente de asignar'}
              </div>
            </div>

            <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="border border-hairline bg-canvas p-3 rounded-sm">
                <dt className="text-ink-muted">Categorías oficiales</dt>
                <dd className="font-semibold text-navy-deep mt-0.5">
                  {formatDocumentCategoryLabel(draft.category, selectedCategories)}
                </dd>
              </div>
              <div className="border border-hairline bg-canvas p-3 rounded-sm">
                <dt className="text-ink-muted">Destino público exacto</dt>
                <dd className="font-semibold text-navy-deep mt-0.5">
                  {destSummary.pageLabel}
                  {destSummary.subpageLabel ? ` → ${destSummary.subpageLabel}` : ''}
                </dd>
              </div>
              <div className="border border-hairline bg-canvas p-3 rounded-sm">
                <dt className="text-ink-muted">Entidad / Autoridad emisora</dt>
                <dd className="font-semibold text-navy-deep mt-0.5 truncate">
                  {draft.issuerEntityName || 'Sin entidad'} ·{' '}
                  {draft.issuerAuthorityName || 'Sin autoridad'}
                </dd>
              </div>
              <div className="border border-hairline bg-canvas p-3 rounded-sm">
                <dt className="text-ink-muted">Origen del archivo</dt>
                <dd className="font-semibold text-navy-deep mt-0.5">
                  {draft.sourceMode === 'upload'
                    ? `PDF subido (${draft.uploadedPdfMeta?.fileName || 'sin adjuntar'})`
                    : `Diseño institucional (${draft.templateConfig.pages?.length || 1} pág.)`}
                </dd>
              </div>
            </dl>

            {/* Barra de acciones: estrictamente 3 botones principales en borrador */}
            {draft.status === 'draft' && canEditOrEmit && (
              <div className="border-t border-hairline pt-4 flex flex-wrap items-center justify-end gap-3">
                <button
                  type="button"
                  disabled={downloadingSample}
                  onClick={() => void handleDownloadSamplePdf()}
                  className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer disabled:opacity-50"
                >
                  <Download className="w-4 h-4" />
                  {downloadingSample
                    ? 'Generando muestra...'
                    : 'Descargar PDF de prueba'}
                </button>

                <button
                  type="button"
                  disabled={savingDraft}
                  onClick={() => void handleSaveDraft()}
                  className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold border border-sovereign-blue bg-surface text-sovereign-blue rounded-sm hover:bg-canvas cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {savingDraft ? 'Guardando...' : 'Guardar borrador'}
                </button>

                <button
                  type="button"
                  disabled={emitting}
                  onClick={() => setConfirmEmitOpen(true)}
                  className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  {emitting ? 'Emitiendo documento...' : 'Emitir'}
                </button>
              </div>
            )}
          </div>

          {/* Vista limpia del contenido final */}
          <div className="bg-surface border border-hairline rounded-sm p-5">
            {draft.sourceMode === 'design' ? (
              <DocumentSnapshotRenderer
                snapshot={previewSnapshot}
                folio={
                  draft.status === 'draft'
                    ? draft.folio.trim()
                      ? `${draft.folio.trim()}-MUESTRA`
                      : 'UNX-PRUEBA'
                    : draft.folio
                }
                verificationCode={draft.verificationCode || 'UNX-MUESTRA-0000'}
                title={draft.title || 'Documento Institucional'}
                isSampleWatermark={draft.status === 'draft'}
                showActionToolbar={false}
                hideHtmlExport
              />
            ) : loadingPdfPreview ? (
              <div className="py-12 text-center text-xs text-ink-muted">
                Cargando vista previa del PDF oficial...
              </div>
            ) : uploadedPreviewUrl ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-ink-muted">
                  <span>
                    Archivo PDF íntegro: <strong className="text-navy-deep">{draft.uploadedPdfMeta?.fileName || 'Documento.pdf'}</strong>
                  </span>
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                </div>
                <iframe
                  title={draft.title || 'Vista previa PDF'}
                  src={uploadedPreviewUrl}
                  className="w-full h-[640px] border border-hairline rounded-sm bg-canvas"
                />
              </div>
            ) : (
              <div className="py-10 text-center text-xs text-ink-muted">
                Adjunte un archivo PDF válido en la sección <strong>B. Diseñador</strong>{' '}
                para visualizarlo aquí antes de emitir.
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmEmitOpen}
        title={
          draft.replacesFolio
            ? `Emitir versión v${draft.versionNumber} en sustitución de ${draft.replacesFolio}`
            : 'Confirmar emisión y publicación oficial'
        }
        description={
          draft.replacesFolio
            ? `El documento "${draft.title}" se emitirá de forma inmutable con el folio ${draft.folio} en ${destSummary.pageLabel}${
                destSummary.subpageLabel ? ` → ${destSummary.subpageLabel}` : ''
              }. La versión anterior (${draft.replacesFolio}) quedará marcada como Sustituido en /verificar.`
            : `El documento "${draft.title}" quedará emitido de forma cerrada e inmutable con folio ${draft.folio}, publicado en ${destSummary.pageLabel}${
                destSummary.subpageLabel ? ` → ${destSummary.subpageLabel}` : ''
              } y verificable en /verificar.`
        }
        confirmLabel="Emitir y publicar"
        isBusy={emitting}
        onCancel={() => setConfirmEmitOpen(false)}
        onConfirm={() => void handleEmitDocument()}
      />
    </div>
  );
}
