import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  FileUp,
  LayoutTemplate,
  Save,
  SearchCheck,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { DocumentSnapshotRenderer } from '../../../../components/institutional/DocumentSnapshotRenderer';
import { DocumentTemplateDesigner } from '../../../../components/institutional/DocumentTemplateDesigner';
import {
  buildImmutableRenderedSnapshot,
  buildResolvedVariableMap,
  assertDownloadableTemplateHasNoUserOrFormVariables,
} from '../../../../lib/documentUtils/documentRenderer';
import {
  INSTITUTIONAL_DOC_STATUS_LABELS,
  INSTITUTIONAL_DOC_VISIBILITY_LABELS,
  filterEligibleSealsForDoc,
  filterEligibleSignaturesForDoc,
  getAllowedAuthoritiesForEntity,
  getAllowedEntitiesForFicha,
} from '../../../../lib/institutionalDocsLogic';
import {
  PUBLIC_PORTAL_DESTINATIONS,
  getPortalDestinationByKey,
} from '../../../../lib/portalDestinations';
import {
  checkInstitutionalFolioAvailability,
  createDefaultInstitutionalDocTemplateConfig,
  incorporateInstitutionalDocument,
  previewNextFolioForType,
  validatePdfFileForUpload,
} from '../../../../lib/firebase/services/institutionalDocsService';
import type {
  DocumentTemplateConfig,
  GraphicSignatureRecord,
  InstitutionalDocCategoryRecord,
  InstitutionalDocTypeRecord,
  InstitutionalDocumentRecord,
  InstitutionalDocumentStatus,
  InstitutionalDocumentVisibility,
  InstitutionalSealRecord,
  IssuingActorRecord,
  RenderedDocumentSnapshot,
} from '../../../../types/portal';

interface CreateInstitutionalDocFlowProps {
  docType: InstitutionalDocTypeRecord;
  categories: InstitutionalDocCategoryRecord[];
  actors: IssuingActorRecord[];
  signatures: GraphicSignatureRecord[];
  seals: InstitutionalSealRecord[];
  actorUid: string;
  actorEmail: string;
  actorName: string;
  onCancel: () => void;
  onIncorporated: (created: InstitutionalDocumentRecord) => Promise<void>;
}

export function CreateInstitutionalDocFlow({
  docType,
  categories,
  actors,
  signatures,
  seals,
  actorUid,
  actorEmail,
  actorName,
  onCancel,
  onIncorporated,
}: CreateInstitutionalDocFlowProps) {
  const [step, setStep] = useState<'choose' | 'form' | 'preview'>('choose');
  const [creationMode, setCreationMode] = useState<'design' | 'upload'>('upload');

  // Metadatos comunes
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [complementaryInfo, setComplementaryInfo] = useState('');
  const [customFolio, setCustomFolio] = useState('');
  const [nextAutoFolioPreview, setNextAutoFolioPreview] = useState('...');
  const [folioCheck, setFolioCheck] = useState<{
    folio: string;
    available: boolean;
    message: string;
  } | null>(null);
  const [checkingFolio, setCheckingFolio] = useState(false);

  const availableCategories = useMemo(() => {
    const activeCats = categories.filter((c) => c.isActive);
    const allowedIds = docType.allowedCategoryIds || [];
    if (allowedIds.length === 0) return activeCats;
    const allowedSet = new Set(allowedIds);
    return activeCats.filter((c) => allowedSet.has(c.categoryId));
  }, [categories, docType.allowedCategoryIds]);

  const [selectedCategoryIds, setSelectedCategoryIds] = useState<string[]>(() =>
    availableCategories[0] ? [availableCategories[0].categoryId] : [],
  );

  const allowedEntities = useMemo(
    () => getAllowedEntitiesForFicha(actors, docType),
    [actors, docType],
  );
  const [issuerEntityId, setIssuerEntityId] = useState<string>(
    () => allowedEntities[0]?.actorId || '',
  );

  const allowedAuthorities = useMemo(
    () => getAllowedAuthoritiesForEntity(actors, issuerEntityId, docType),
    [actors, issuerEntityId, docType],
  );
  const [issuerAuthorityId, setIssuerAuthorityId] = useState<string>('');

  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [historicalDateNote, setHistoricalDateNote] = useState('');
  // Nunca publicar automáticamente: borrador por defecto
  const [status, setStatus] = useState<InstitutionalDocumentStatus>('draft');
  const [visibility, setVisibility] = useState<InstitutionalDocumentVisibility>(
    docType.otherParams?.defaultVisibility || 'public',
  );
  const [targetPageKey, setTargetPageKey] = useState(
    docType.otherParams?.defaultTargetPageKey || 'leyes',
  );
  const [targetSubpageKey, setTargetSubpageKey] = useState(
    docType.otherParams?.defaultTargetSubpageKey || '',
  );

  // Subida PDF
  const [rawPdfBytes, setRawPdfBytes] = useState<Uint8Array | null>(null);
  const [rawPdfFileName, setRawPdfFileName] = useState('');
  const [rawPdfSha256, setRawPdfSha256] = useState('');
  const [uploadBlobUrl, setUploadBlobUrl] = useState('');

  // Diseño PDF
  const [templateConfig, setTemplateConfig] = useState<DocumentTemplateConfig>(() =>
    createDefaultInstitutionalDocTemplateConfig(docType.name),
  );

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    void previewNextFolioForType(docType)
      .then(setNextAutoFolioPreview)
      .catch(() => setNextAutoFolioPreview('AUTOMÁTICO'));
  }, [docType]);

  // Sincronizar autoridad permitida cuando cambia la entidad seleccionada
  useEffect(() => {
    if (
      issuerAuthorityId &&
      !allowedAuthorities.some((a) => a.actorId === issuerAuthorityId)
    ) {
      setIssuerAuthorityId('');
    }
  }, [issuerEntityId, issuerAuthorityId, allowedAuthorities]);

  // URL local temporal de vista previa para PDF subido (sin consumir recursos de red)
  useEffect(() => {
    if (!rawPdfBytes) {
      setUploadBlobUrl('');
      return;
    }
    const ab = new ArrayBuffer(rawPdfBytes.byteLength);
    new Uint8Array(ab).set(rawPdfBytes);
    const url = URL.createObjectURL(new Blob([ab], { type: 'application/pdf' }));
    setUploadBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [rawPdfBytes]);

  const selectedEntity = useMemo(
    () => allowedEntities.find((e) => e.actorId === issuerEntityId) || null,
    [allowedEntities, issuerEntityId],
  );
  const selectedAuthority = useMemo(
    () => allowedAuthorities.find((a) => a.actorId === issuerAuthorityId) || null,
    [allowedAuthorities, issuerAuthorityId],
  );

  const eligibleSignatures = useMemo(
    () =>
      filterEligibleSignaturesForDoc(
        signatures,
        issuerEntityId,
        issuerAuthorityId,
        issueDate,
        actors,
      ),
    [signatures, issuerEntityId, issuerAuthorityId, issueDate, actors],
  );

  const eligibleSeals = useMemo(
    () =>
      filterEligibleSealsForDoc(
        seals,
        issuerEntityId,
        issuerAuthorityId,
        issueDate,
        actors,
      ),
    [seals, issuerEntityId, issuerAuthorityId, issueDate, actors],
  );

  const currentDest = useMemo(
    () => getPortalDestinationByKey(targetPageKey),
    [targetPageKey],
  );

  const todayISO = new Date().toISOString().slice(0, 10);
  const isHistoricalDate = Boolean(issueDate && issueDate.slice(0, 10) !== todayISO);

  const designPreviewSnapshot: RenderedDocumentSnapshot | null = useMemo(() => {
    if (creationMode !== 'design') return null;
    try {
      const resolvedVariables = buildResolvedVariableMap({
        issuerEntityName: selectedEntity?.name || 'Entidad Emisora',
        issuerAuthorityName:
          selectedAuthority?.holderName || selectedAuthority?.name || 'Autoridad Emisora',
        issuerAuthorityTitle: selectedAuthority?.officialTitle || 'Cargo Oficial',
        folio: customFolio.trim() || nextAutoFolioPreview,
        verificationCode: 'VISTA-PREVIA',
        issueDate,
        recipientFullName: undefined,
      });
      return buildImmutableRenderedSnapshot({
        templateConfig,
        resolvedVariables,
        signatures,
        seals,
        issuerEntityName: selectedEntity?.name || 'Entidad Emisora',
        issuerAuthorityName:
          selectedAuthority?.holderName || selectedAuthority?.name || 'Autoridad Emisora',
        issuerAuthorityTitle: selectedAuthority?.officialTitle || 'Cargo Oficial',
        isPreviewSample: false,
      });
    } catch {
      return null;
    }
  }, [
    creationMode,
    templateConfig,
    selectedEntity,
    selectedAuthority,
    customFolio,
    nextAutoFolioPreview,
    issueDate,
    signatures,
    seals,
  ]);

  const handleSelectPdfFile = async (file: File | null) => {
    setErrorMsg(null);
    if (!file) return;
    try {
      const parsed = await validatePdfFileForUpload(file);
      setRawPdfBytes(parsed.bytes);
      setRawPdfFileName(file.name);
      setRawPdfSha256(parsed.sha256Checksum);
      if (!title.trim()) {
        const cleanedTitle = file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ');
        setTitle(cleanedTitle);
      }
    } catch (err) {
      setRawPdfBytes(null);
      setRawPdfFileName('');
      setRawPdfSha256('');
      setErrorMsg(
        err instanceof Error ? err.message : 'El archivo PDF no es válido.',
      );
    }
  };

  const handleVerifyCustomFolio = async () => {
    const clean = customFolio.trim();
    if (!clean) return;
    setCheckingFolio(true);
    setFolioCheck(null);
    setErrorMsg(null);
    try {
      const res = await checkInstitutionalFolioAvailability(clean);
      setFolioCheck({
        folio: clean,
        available: res.available,
        message: res.available
          ? `Folio "${clean}" disponible en todo el registro.`
          : res.reason || `El folio "${clean}" ya se encuentra utilizado.`,
      });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No fue posible verificar el folio.',
      );
    } finally {
      setCheckingFolio(false);
    }
  };

  const handleGoToPreview = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!title.trim()) {
      setErrorMsg('El título del documento es obligatorio.');
      return;
    }
    if (creationMode === 'upload' && !rawPdfBytes) {
      setErrorMsg('Debe adjuntar un archivo PDF válido antes de pasar a la vista previa.');
      return;
    }
    if (creationMode === 'design') {
      try {
        assertDownloadableTemplateHasNoUserOrFormVariables(templateConfig);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Diseño documental inválido.');
        return;
      }
    }
    if (isHistoricalDate && docType.otherParams?.allowHistoricalDates === false) {
      setErrorMsg(
        'Esta ficha está configurada para no admitir fechas históricas anteriores a hoy.',
      );
      return;
    }

    if (customFolio.trim()) {
      setCheckingFolio(true);
      try {
        const res = await checkInstitutionalFolioAvailability(customFolio.trim());
        if (!res.available) {
          setErrorMsg(res.reason || 'El folio personalizado ya está en uso.');
          setCheckingFolio(false);
          return;
        }
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'No se pudo validar el folio ingresado.',
        );
        setCheckingFolio(false);
        return;
      } finally {
        setCheckingFolio(false);
      }
    }

    setStep('preview');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleConfirmSave = async () => {
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const created = await incorporateInstitutionalDocument({
        docType,
        creationMode,
        title: title.trim(),
        description,
        complementaryInfo,
        customFolio: customFolio.trim(),
        categoryIds: selectedCategoryIds,
        issuerEntityId,
        issuerAuthorityId,
        issueDate,
        historicalDateNote,
        status,
        visibility,
        targetPageKey,
        targetSubpageKey,
        rawPdfBytes,
        rawPdfFileName,
        rawPdfSha256,
        templateConfig: creationMode === 'design' ? templateConfig : null,
        actors,
        signatures,
        seals,
        actorUid,
        actorEmail,
        actorName,
      });
      await onIncorporated(created);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No fue posible incorporar el documento institucional.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  const toggleCategory = (catId: string) => {
    setSelectedCategoryIds((prev) =>
      prev.includes(catId) ? prev.filter((id) => id !== catId) : [...prev, catId],
    );
  };

  return (
    <div className="space-y-6 min-w-0">
      <div className="bg-surface border border-hairline rounded-sm p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sovereign-blue hover:text-navy-deep mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver a Documentos Institucionales
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-serif text-xl sm:text-2xl text-navy-deep">
              Incorporar documento — {docType.name}
            </h2>
            <span className="font-mono text-xs px-2 py-0.5 border border-hairline bg-canvas text-sovereign-blue rounded-sm">
              {docType.code}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-ink-muted mt-1">
            {step === 'choose'
              ? 'Seleccione la modalidad de incorporación para este documento institucional.'
              : step === 'form'
                ? 'Complete los datos institucionales y prepare el documento antes de previsualizar.'
                : 'Revise la vista previa integral antes de confirmar la incorporación definitiva.'}
          </p>
        </div>
      </div>

      {errorMsg && (
        <div className="border border-red-300 bg-red-50 text-red-900 px-4 py-3 rounded-sm text-xs">
          {errorMsg}
        </div>
      )}

      {/* Paso 1: Elegir estrictamente entre Diseñar documento o Subir documento */}
      {step === 'choose' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <button
            type="button"
            onClick={() => {
              setCreationMode('design');
              setErrorMsg(null);
              setStep('form');
            }}
            className="bg-surface border border-hairline hover:border-sovereign-blue rounded-sm p-6 sm:p-8 text-left space-y-3 transition-colors cursor-pointer group"
          >
            <div className="w-10 h-10 border border-hairline bg-canvas rounded-sm flex items-center justify-center text-sovereign-blue group-hover:bg-sovereign-blue group-hover:text-white transition-colors">
              <LayoutTemplate className="w-5 h-5" />
            </div>
            <h3 className="font-serif text-xl text-navy-deep">1. Diseñar documento</h3>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
              Redacte y diseñe el documento en el editor multipágina oficial, incorporando firmas gráficas, sellos de entidad o autoridad y código QR de verificación para generar un PDF definitivo.
            </p>
          </button>

          <button
            type="button"
            onClick={() => {
              setCreationMode('upload');
              setErrorMsg(null);
              setStep('form');
            }}
            className="bg-surface border border-hairline hover:border-sovereign-blue rounded-sm p-6 sm:p-8 text-left space-y-3 transition-colors cursor-pointer group"
          >
            <div className="w-10 h-10 border border-hairline bg-canvas rounded-sm flex items-center justify-center text-sovereign-blue group-hover:bg-sovereign-blue group-hover:text-white transition-colors">
              <FileUp className="w-5 h-5" />
            </div>
            <h3 className="font-serif text-xl text-navy-deep">2. Subir documento</h3>
            <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
              Incorpore un archivo PDF existente (.pdf) con validación de integridad, asignación automática o personalizada de folio, clasificación documental y vista previa previa al guardado.
            </p>
          </button>
        </div>
      )}

      {/* Paso 2: Formulario (Flujo A Subir PDF o Flujo B Diseñar PDF) */}
      {step === 'form' && (
        <form onSubmit={(e) => void handleGoToPreview(e)} className="space-y-6">
          <div className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
              <h3 className="font-serif text-lg text-navy-deep">
                {creationMode === 'upload'
                  ? 'Archivo PDF y datos institucionales'
                  : 'Datos institucionales del documento'}
              </h3>
              <button
                type="button"
                onClick={() => setStep('choose')}
                className="text-xs font-semibold text-sovereign-blue hover:underline cursor-pointer"
              >
                Cambiar modalidad
              </button>
            </div>

            {creationMode === 'upload' && (
              <div className="bg-canvas border border-dashed border-hairline rounded-sm p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs space-y-0.5 min-w-0">
                    <div className="font-semibold text-navy-deep">
                      Archivo PDF institucional * (máximo 15 MB)
                    </div>
                    <div className="text-ink-muted">
                      {rawPdfBytes ? (
                        <span className="text-emerald-800 font-medium">
                          Archivo cargado: {rawPdfFileName} (
                          {Math.max(1, Math.round(rawPdfBytes.byteLength / 1024))} KB)
                        </span>
                      ) : (
                        'Seleccione un documento PDF válido (%PDF-) desde su equipo.'
                      )}
                    </div>
                  </div>
                  <label className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>{rawPdfBytes ? 'Reemplazar PDF' : 'Seleccionar PDF'}</span>
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        e.currentTarget.value = '';
                        void handleSelectPdfFile(file);
                      }}
                    />
                  </label>
                </div>
                {rawPdfSha256 && (
                  <div className="text-[11px] font-mono text-ink-muted break-all">
                    SHA-256: {rawPdfSha256}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              <label className="text-xs space-y-1 sm:col-span-2">
                <span className="font-semibold text-navy-deep block">
                  Título oficial del documento *
                </span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ej. Decreto de Organización Administrativa"
                  className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                />
              </label>

              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Fecha de emisión *
                </span>
                <input
                  type="date"
                  required
                  value={issueDate}
                  onChange={(e) => setIssueDate(e.target.value)}
                  className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono rounded-sm"
                />
              </label>

              <div className="text-xs space-y-1 sm:col-span-2">
                <span className="font-semibold text-navy-deep block">
                  Folio personalizado (opcional — deje vacío para automático:{' '}
                  <span className="font-mono text-sovereign-blue">
                    {nextAutoFolioPreview}
                  </span>
                  )
                </span>
                <div className="flex flex-wrap gap-2">
                  <input
                    type="text"
                    value={customFolio}
                    onChange={(e) => {
                      setCustomFolio(e.target.value.toUpperCase());
                      setFolioCheck(null);
                    }}
                    placeholder={`Automático al guardar: ${nextAutoFolioPreview}`}
                    className="flex-1 min-w-[200px] min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono uppercase rounded-sm"
                  />
                  {customFolio.trim() && (
                    <button
                      type="button"
                      disabled={checkingFolio}
                      onClick={() => void handleVerifyCustomFolio()}
                      className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
                    >
                      <SearchCheck className="w-3.5 h-3.5" />
                      {checkingFolio ? 'Verificando...' : 'Verificar folio'}
                    </button>
                  )}
                </div>
                {folioCheck && (
                  <p
                    className={`text-[11px] font-medium ${
                      folioCheck.available ? 'text-emerald-800' : 'text-red-800'
                    }`}
                  >
                    {folioCheck.message}
                  </p>
                )}
              </div>

              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Estado inicial (sin publicación automática)
                </span>
                <select
                  value={status}
                  onChange={(e) =>
                    setStatus(e.target.value as InstitutionalDocumentStatus)
                  }
                  className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                >
                  <option value="draft">{INSTITUTIONAL_DOC_STATUS_LABELS.draft}</option>
                  <option value="pending_publication">
                    {INSTITUTIONAL_DOC_STATUS_LABELS.pending_publication}
                  </option>
                  <option value="published">
                    {INSTITUTIONAL_DOC_STATUS_LABELS.published}
                  </option>
                  <option value="archived">
                    {INSTITUTIONAL_DOC_STATUS_LABELS.archived}
                  </option>
                </select>
              </label>

              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Entidad emisora (Centro de Firmas y Sellos)
                </span>
                <select
                  value={issuerEntityId}
                  onChange={(e) => setIssuerEntityId(e.target.value)}
                  className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                >
                  <option value="">Sin entidad específica</option>
                  {allowedEntities.map((ent) => (
                    <option key={ent.actorId} value={ent.actorId}>
                      {ent.name} ({ent.code})
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Autoridad emisora vinculada
                </span>
                <select
                  value={issuerAuthorityId}
                  onChange={(e) => setIssuerAuthorityId(e.target.value)}
                  className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                >
                  <option value="">Sin autoridad individual específica</option>
                  {allowedAuthorities.map((auth) => (
                    <option key={auth.actorId} value={auth.actorId}>
                      {auth.holderName || auth.name}
                      {auth.officialTitle ? ` — ${auth.officialTitle}` : ''}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">Visibilidad</span>
                <select
                  value={visibility}
                  onChange={(e) =>
                    setVisibility(e.target.value as InstitutionalDocumentVisibility)
                  }
                  className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                >
                  {Object.entries(INSTITUTIONAL_DOC_VISIBILITY_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>

              {visibility === 'public' && (
                <>
                  <label className="text-xs space-y-1">
                    <span className="font-semibold text-navy-deep block">
                      Página pública de destino
                    </span>
                    <select
                      value={targetPageKey}
                      onChange={(e) => {
                        setTargetPageKey(e.target.value);
                        setTargetSubpageKey('');
                      }}
                      className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                    >
                      {PUBLIC_PORTAL_DESTINATIONS.map((dest) => (
                        <option key={dest.pageKey} value={dest.pageKey}>
                          {dest.label} ({dest.path})
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-xs space-y-1">
                    <span className="font-semibold text-navy-deep block">
                      Subpágina de destino (opcional)
                    </span>
                    <select
                      disabled={!currentDest || currentDest.subpages.length === 0}
                      value={targetSubpageKey}
                      onChange={(e) => setTargetSubpageKey(e.target.value)}
                      className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm disabled:opacity-50"
                    >
                      <option value="">Página principal</option>
                      {(currentDest?.subpages || []).map((sub) => (
                        <option key={sub.subpageKey} value={sub.subpageKey}>
                          {sub.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              )}

              {isHistoricalDate && (
                <label className="text-xs space-y-1 sm:col-span-2 lg:col-span-3">
                  <span className="font-semibold text-amber-900 block">
                    Nota de fecha histórica (fecha de emisión distinta de hoy)
                  </span>
                  <input
                    type="text"
                    value={historicalDateNote}
                    onChange={(e) => setHistoricalDateNote(e.target.value)}
                    placeholder="Ej. Incorporación histórica al archivo oficial."
                    className="w-full min-h-[40px] border border-amber-300 bg-amber-50 px-3 py-2 text-sm rounded-sm"
                  />
                </label>
              )}

              <div className="sm:col-span-2 lg:col-span-3 space-y-1.5">
                <span className="text-xs font-semibold text-navy-deep block">
                  Categorías documentales disponibles en esta ficha
                </span>
                {availableCategories.length === 0 ? (
                  <p className="text-xs text-ink-muted bg-canvas border border-hairline p-2.5 rounded-sm">
                    No hay categorías activas asignadas. El documento quedará clasificado bajo el tipo de ficha ({docType.name}).
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {availableCategories.map((cat) => {
                      const active = selectedCategoryIds.includes(cat.categoryId);
                      return (
                        <label
                          key={cat.categoryId}
                          className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs border rounded-sm cursor-pointer ${
                            active
                              ? 'border-sovereign-blue bg-sovereign-blue/10 text-navy-deep font-semibold'
                              : 'border-hairline bg-canvas text-ink-muted'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={active}
                            onChange={() => toggleCategory(cat.categoryId)}
                            className="h-3.5 w-3.5 accent-sovereign-blue"
                          />
                          {cat.name}
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>

              <label className="text-xs space-y-1 sm:col-span-2 lg:col-span-3">
                <span className="font-semibold text-navy-deep block">Descripción</span>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Resumen ejecutivo u objeto del documento..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                />
              </label>

              <label className="text-xs space-y-1 sm:col-span-2 lg:col-span-3">
                <span className="font-semibold text-navy-deep block">
                  Información complementaria
                </span>
                <textarea
                  rows={2}
                  value={complementaryInfo}
                  onChange={(e) => setComplementaryInfo(e.target.value)}
                  placeholder="Observaciones adicionales, referencias o alcance..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                />
              </label>
            </div>
          </div>

          {creationMode === 'design' && (
            <div className="space-y-3">
              <div className="bg-surface border border-hairline rounded-sm p-4 text-xs text-ink-muted">
                <strong className="text-navy-deep">Diseñador visual de documento:</strong>{' '}
                Utilice únicamente variables institucionales y firmas/sellos activos del Centro de Firmas y Sellos compatibles con la entidad y autoridad seleccionadas ({eligibleSignatures.length} firma(s) y {eligibleSeals.length} sello(s) elegibles).
              </div>
              <DocumentTemplateDesigner
                templateConfig={templateConfig}
                onChangeTemplateConfig={setTemplateConfig}
                documentTitle={title || docType.name}
                folioPreview={customFolio.trim() || nextAutoFolioPreview}
                issuerEntityName={selectedEntity?.name || 'Entidad Emisora'}
                issuerAuthorityName={
                  selectedAuthority?.holderName ||
                  selectedAuthority?.name ||
                  'Autoridad Emisora'
                }
                issuerAuthorityTitle={selectedAuthority?.officialTitle || 'Cargo Oficial'}
                allSignatures={signatures}
                allSeals={seals}
                eligibleSignatures={eligibleSignatures}
                eligibleSeals={eligibleSeals}
                actorUid={actorUid}
                includeFormVariables={false}
                showVersionHistoryControls={false}
                hideInternalPreviewToggle={false}
                onError={(msg) => setErrorMsg(msg)}
              />
            </div>
          )}

          <div className="bg-surface border border-hairline rounded-sm p-4 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
            >
              Cancelar (sin consumir folio)
            </button>
            <button
              type="submit"
              disabled={checkingFolio}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5" />
              Vista previa antes de guardar
            </button>
          </div>
        </form>
      )}

      {/* Paso 3: Vista previa antes de guardar */}
      {step === 'preview' && (
        <div className="space-y-6">
          <div className="bg-sky-50 border border-sky-300 text-sky-950 px-4 py-3 rounded-sm text-xs flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-sky-800" />
            <div>
              <strong>Vista previa previa a la confirmación:</strong> El folio consecutivo todavía no se ha reservado ni consumido. Verifique los metadatos, la visibilidad y el contenido antes de confirmar el guardado definitivo.
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-4 bg-surface border border-hairline rounded-sm p-5 space-y-3 text-xs">
              <h3 className="font-serif text-lg text-navy-deep border-b border-hairline pb-2">
                Resumen antes de guardar
              </h3>
              <div>
                <span className="font-semibold text-navy-deep">Ficha:</span>{' '}
                {docType.name} ({docType.code})
              </div>
              <div>
                <span className="font-semibold text-navy-deep">Modalidad:</span>{' '}
                {creationMode === 'design' ? 'Documento diseñado' : 'PDF subido'}
              </div>
              <div>
                <span className="font-semibold text-navy-deep">Título:</span> {title}
              </div>
              <div>
                <span className="font-semibold text-navy-deep">Folio a asignar:</span>{' '}
                <span className="font-mono text-sovereign-blue font-semibold">
                  {customFolio.trim() || `${nextAutoFolioPreview} (automático al confirmar)`}
                </span>
              </div>
              <div>
                <span className="font-semibold text-navy-deep">Estado elegido:</span>{' '}
                {INSTITUTIONAL_DOC_STATUS_LABELS[status]}
              </div>
              <div>
                <span className="font-semibold text-navy-deep">Visibilidad:</span>{' '}
                {INSTITUTIONAL_DOC_VISIBILITY_LABELS[visibility]}
              </div>
              <div>
                <span className="font-semibold text-navy-deep">¿Visible en portal público?:</span>{' '}
                {status === 'published' && visibility === 'public'
                  ? `Sí, tras confirmar (${targetPageKey})`
                  : 'No (resguardado como privado)'}
              </div>
              <div>
                <span className="font-semibold text-navy-deep">Entidad emisora:</span>{' '}
                {selectedEntity?.name || 'No especificada'}
              </div>
              <div>
                <span className="font-semibold text-navy-deep">Autoridad emisora:</span>{' '}
                {selectedAuthority
                  ? `${selectedAuthority.holderName || selectedAuthority.name}`
                  : 'No especificada'}
              </div>
              <div>
                <span className="font-semibold text-navy-deep">Fecha de emisión:</span>{' '}
                <span className="font-mono">{issueDate}</span>
              </div>
              {description && (
                <div className="pt-2 border-t border-hairline">
                  <span className="font-semibold text-navy-deep block">Descripción:</span>
                  <p className="text-ink-muted mt-0.5 break-words">{description}</p>
                </div>
              )}
            </div>

            <div className="lg:col-span-8 bg-surface border border-hairline rounded-sm p-5 space-y-4">
              <h3 className="font-serif text-lg text-navy-deep border-b border-hairline pb-2">
                Previsualización documental
              </h3>
              {creationMode === 'design' && designPreviewSnapshot ? (
                <DocumentSnapshotRenderer
                  snapshot={designPreviewSnapshot}
                  folio={customFolio.trim() || nextAutoFolioPreview}
                  verificationCode="VISTA-PREVIA"
                  title={title}
                  showActionToolbar={false}
                />
              ) : uploadBlobUrl ? (
                <div className="space-y-2">
                  <div className="text-xs text-ink-muted font-mono">
                    {rawPdfFileName} ·{' '}
                    {rawPdfBytes ? Math.max(1, Math.round(rawPdfBytes.byteLength / 1024)) : 0} KB
                  </div>
                  <iframe
                    src={uploadBlobUrl}
                    title={title}
                    className="w-full h-[560px] border border-hairline rounded-sm bg-canvas"
                  />
                </div>
              ) : null}
            </div>
          </div>

          <div className="bg-surface border border-hairline rounded-sm p-4 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => setStep('form')}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
            >
              Volver a editar
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleConfirmSave()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-sm hover:bg-emerald-900 cursor-pointer disabled:opacity-60"
            >
              {submitting ? (
                <span>Incorporando y validando en servidor...</span>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <Save className="w-3.5 h-3.5" />
                  <span>Confirmar y guardar documento</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
