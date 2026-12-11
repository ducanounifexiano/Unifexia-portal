import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignHorizontalJustifyCenter,
  AlignHorizontalJustifyEnd,
  AlignHorizontalJustifyStart,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CopyPlus,
  Eye,
  FileCode2,
  History,
  Layers,
  LayoutTemplate,
  Lock,
  Move,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Unlock,
  Upload,
} from 'lucide-react';
import { DocumentSnapshotRenderer } from './DocumentSnapshotRenderer';
import { DynamicFormRenderer } from './DynamicFormRenderer';
import {
  DOCUMENT_FONT_OPTIONS,
  DOCUMENT_PAGE_PRESETS,
  DOWNLOADABLE_TEMPLATE_VARIABLES,
  buildImmutableRenderedSnapshot,
  buildResolvedVariableMap,
  createDefaultPageFromPreset,
  getAvailableInstitutionalVariables,
  interpolateTemplateText,
  normalizeTemplatePages,
} from '../../lib/documentUtils/documentRenderer';
import {
  computeDocumentExpirationDate,
  getServerTodayIsoInTimezone,
  serviceUsesDocumentNumber,
  serviceUsesFolio,
} from '../../lib/documentUtils/documentFormats';
import {
  NUDGE_PRECISION_OPTIONS,
  alignElementHorizontally,
  alignElementVertically,
  detectActiveElementAlignments,
  getElementPositionBounds,
  nudgeElementPosition,
  resolveDesignerArrowNudgeDirection,
  setElementDimensionWithinPage,
  setManualElementCoordinate,
  type HorizontalElementAlignment,
  type NudgeDirection,
  type NudgePrecisionStep,
  type VerticalElementAlignment,
} from '../../lib/documentUtils/templatePositioning';
import { uploadProtectedFile } from '../../lib/firebase/storage';
import { generateSafeId } from '../../lib/validation/schemas';
import type {
  DocumentDateConfig,
  DocumentFontFamily,
  DocumentIdentificationMode,
  DocumentTemplateConfig,
  DocumentTemplateElement,
  DocumentTemplateElementKind,
  DocumentTemplatePage,
  DocumentTemplatePagePreset,
  DocumentTemplateVersionSnapshot,
  DocumentValidityConfig,
  DynamicFormField,
  DynamicFormSection,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
} from '../../types/portal';

interface DocumentTemplateDesignerProps {
  templateConfig: DocumentTemplateConfig;
  onChangeTemplateConfig: (next: DocumentTemplateConfig) => void;
  documentTitle: string;
  identificationMode?: DocumentIdentificationMode;
  folioPreview: string;
  documentNumberPreview?: string;
  dateConfig?: Partial<DocumentDateConfig>;
  validityConfig?: Partial<DocumentValidityConfig>;
  verificationCodePreview?: string;
  issuerEntityName: string;
  issuerAuthorityName: string;
  issuerAuthorityTitle: string;
  allSignatures: GraphicSignatureRecord[];
  allSeals: InstitutionalSealRecord[];
  eligibleSignatures: GraphicSignatureRecord[];
  eligibleSeals: InstitutionalSealRecord[];
  actorUid: string;
  formFields?: DynamicFormField[];
  formSections?: DynamicFormSection[];
  includeFormVariables?: boolean;
  showVersionHistoryControls?: boolean;
  hideInternalPreviewToggle?: boolean;
  readOnly?: boolean;
  onFeedback?: (msg: string) => void;
  onError?: (msg: string) => void;
}

export function DocumentTemplateDesigner({
  templateConfig,
  onChangeTemplateConfig,
  documentTitle,
  identificationMode,
  folioPreview,
  documentNumberPreview = '',
  dateConfig,
  validityConfig,
  verificationCodePreview = 'UNX-MUESTRA-0000',
  issuerEntityName,
  issuerAuthorityName,
  issuerAuthorityTitle,
  allSignatures,
  allSeals,
  eligibleSignatures,
  eligibleSeals,
  actorUid,
  formFields = [],
  formSections = [],
  includeFormVariables = true,
  showVersionHistoryControls = true,
  hideInternalPreviewToggle = false,
  readOnly = false,
  onFeedback,
  onError,
}: DocumentTemplateDesignerProps) {
  const pages = useMemo(
    () => normalizeTemplatePages(templateConfig),
    [templateConfig],
  );
  const [activePageId, setActivePageId] = useState<string>(
    () => pages[0]?.pageId || 'pg_1',
  );
  const activePage = useMemo(
    () => pages.find((p) => p.pageId === activePageId) || pages[0],
    [pages, activePageId],
  );
  const [newPagePreset, setNewPagePreset] =
    useState<DocumentTemplatePagePreset>('A4');

  const [selectedElementId, setSelectedElementId] = useState<string>(
    () => pages[0]?.elements[0]?.elementId || '',
  );
  const [uploadingAsset, setUploadingAsset] = useState(false);

  const [designerViewMode, setDesignerViewMode] = useState<'editor' | 'preview'>(
    'editor',
  );
  const [sampleRecipient, setSampleRecipient] = useState('Ciudadano de Muestra');
  const [sampleFormValues, setSampleFormValues] = useState<
    Record<string, string | boolean>
  >({});

  const [versionNote, setVersionNote] = useState('');
  const [showVersionHistory, setShowVersionHistory] = useState(false);
  const [nudgeStep, setNudgeStep] = useState<NudgePrecisionStep>(0.5);
  const [showAdvancedPositioning, setShowAdvancedPositioning] = useState(false);
  const [focusedCoordField, setFocusedCoordField] = useState<
    'x' | 'y' | 'width' | 'height' | null
  >(null);
  const [coordDrafts, setCoordDrafts] = useState({
    x: '0',
    y: '0',
    width: '20',
    height: '10',
  });
  const [variableClickTarget, setVariableClickTarget] = useState<'insert_text' | 'new_block'>(
    'insert_text',
  );
  const contentTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  const selectedElement = useMemo(
    () =>
      activePage?.elements.find((el) => el.elementId === selectedElementId) ||
      null,
    [activePage, selectedElementId],
  );
  const isTextOrVariableSelected = Boolean(
    selectedElement && (selectedElement.kind === 'text' || selectedElement.kind === 'variable'),
  );
  const activeElementAlignments = useMemo(
    () =>
      selectedElement
        ? detectActiveElementAlignments(selectedElement)
        : { horizontal: null, vertical: null },
    [selectedElement],
  );
  const selectedElementBounds = useMemo(
    () =>
      selectedElement
        ? getElementPositionBounds(selectedElement.width, selectedElement.height)
        : { maxX: 100, maxY: 100 },
    [selectedElement],
  );

  useEffect(() => {
    if (!selectedElement) return;
    setCoordDrafts((prev) => ({
      x: focusedCoordField === 'x' ? prev.x : String(selectedElement.x ?? 0),
      y: focusedCoordField === 'y' ? prev.y : String(selectedElement.y ?? 0),
      width:
        focusedCoordField === 'width'
          ? prev.width
          : String(selectedElement.width ?? 20),
      height:
        focusedCoordField === 'height'
          ? prev.height
          : String(selectedElement.height ?? 10),
    }));
  }, [
    focusedCoordField,
    selectedElement?.elementId,
    selectedElement?.x,
    selectedElement?.y,
    selectedElement?.width,
    selectedElement?.height,
  ]);

  const usesFolio = !includeFormVariables || serviceUsesFolio(identificationMode);
  const usesDocumentNumber =
    includeFormVariables && serviceUsesDocumentNumber(identificationMode);

  const availableTextVariables = useMemo(
    () =>
      (includeFormVariables
        ? getAvailableInstitutionalVariables(identificationMode)
        : DOWNLOADABLE_TEMPLATE_VARIABLES
      ).filter((v) => v.kind === 'text'),
    [includeFormVariables, identificationMode],
  );

  const institutionalDocVariables = useMemo(
    () => availableTextVariables.filter((v) => v.token !== '{{destinatario}}'),
    [availableTextVariables],
  );
  const recipientContextVariable = useMemo(
    () =>
      includeFormVariables
        ? availableTextVariables.find((v) => v.token === '{{destinatario}}') || null
        : null,
    [includeFormVariables, availableTextVariables],
  );

  const syncPagesIntoConfig = (nextPages: DocumentTemplatePage[]) => {
    const first = nextPages[0];
    onChangeTemplateConfig({
      ...templateConfig,
      pages: nextPages,
      elements: first?.elements || [],
      pageSize: first?.preset || templateConfig.pageSize,
      pageOrientation: first?.pageOrientation || templateConfig.pageOrientation,
      widthMm: first?.widthMm || templateConfig.widthMm,
      heightMm: first?.heightMm || templateConfig.heightMm,
      marginMm: first?.marginMm ?? templateConfig.marginMm,
      backgroundColor: first?.backgroundColor || templateConfig.backgroundColor,
      backgroundUrl: first?.backgroundUrl ?? templateConfig.backgroundUrl,
      backgroundFit: first?.backgroundFit || templateConfig.backgroundFit,
    });
  };

  const updateActivePage = (patch: Partial<DocumentTemplatePage>) => {
    if (!activePage || readOnly) return;
    const nextPages = pages.map((p) =>
      p.pageId === activePage.pageId ? { ...p, ...patch } : p,
    );
    syncPagesIntoConfig(nextPages);
  };

  const handleAddPage = () => {
    if (readOnly) return;
    const newPage = createDefaultPageFromPreset(
      newPagePreset,
      `Página ${pages.length + 1}`,
      pages.length,
    );
    const nextPages = [...pages, newPage];
    syncPagesIntoConfig(nextPages);
    setActivePageId(newPage.pageId);
    setSelectedElementId('');
  };

  const handleDuplicateActivePage = () => {
    if (!activePage || readOnly) return;
    const clone: DocumentTemplatePage = {
      ...JSON.parse(JSON.stringify(activePage)),
      pageId: generateSafeId('pg'),
      label: `${activePage.label} (copia)`,
    };
    clone.elements = clone.elements.map((el) => ({
      ...el,
      elementId: generateSafeId('el'),
      pageId: clone.pageId,
    }));
    const nextPages = [...pages, clone];
    syncPagesIntoConfig(nextPages);
    setActivePageId(clone.pageId);
    setSelectedElementId('');
  };

  const handleRemoveActivePage = () => {
    if (!activePage || pages.length <= 1 || readOnly) return;
    const nextPages = pages.filter((p) => p.pageId !== activePage.pageId);
    syncPagesIntoConfig(nextPages);
    setActivePageId(nextPages[0]?.pageId || '');
    setSelectedElementId('');
  };

  const handleMoveActivePage = (delta: -1 | 1) => {
    if (!activePage || pages.length <= 1 || readOnly) return;
    const idx = pages.findIndex((p) => p.pageId === activePage.pageId);
    const targetIdx = idx + delta;
    if (idx < 0 || targetIdx < 0 || targetIdx >= pages.length) return;
    const nextPages = [...pages];
    const [moved] = nextPages.splice(idx, 1);
    nextPages.splice(targetIdx, 0, moved);
    syncPagesIntoConfig(nextPages);
  };

  const addTemplateElement = (
    kind: DocumentTemplateElementKind,
    token = '',
    label = '',
  ) => {
    if (!activePage || readOnly) return;
    if (token.includes('{{firma_digital}}')) {
      onError?.(
        'Variable prohibida: utilice {{firma_autoridad_emisora}} asociada a una firma gráfica.',
      );
      return;
    }
    if (!includeFormVariables && (token.includes('{{destinatario}}') || /\{\{campo_/.test(token))) {
      onError?.(
        'Los documentos descargables solo admiten variables institucionales de emisión y verificación.',
      );
      return;
    }
    const elementId = generateSafeId('el');
    const newEl: DocumentTemplateElement = {
      elementId,
      pageId: activePage.pageId,
      kind,
      label: label || `Elemento ${kind}`,
      content: token || (kind === 'text' ? 'Texto dinámico' : token),
      variableToken: token,
      resourceId: '',
      x: 14,
      y: 22,
      width: kind === 'qr' ? 14 : kind === 'seal' ? 18 : 38,
      height: kind === 'qr' ? 14 : kind === 'seal' ? 18 : 10,
      fontSize: 13,
      fontWeight: 'normal',
      fontStyle: 'normal',
      textDecoration: 'none',
      lineHeight: 1.35,
      zIndex: (activePage.elements.length || 0) + 2,
      fontFamily: 'serif',
      color: '#1a1816',
      align: 'left',
    };
    updateActivePage({
      elements: [...activePage.elements, newEl],
    });
    setSelectedElementId(elementId);
    if (kind === 'text' || kind === 'variable') {
      setVariableClickTarget('insert_text');
      setTimeout(() => {
        const ta = contentTextareaRef.current;
        if (ta) {
          ta.focus();
          const len = ta.value.length;
          ta.setSelectionRange(len, len);
        }
      }, 40);
    }
  };

  const updateTemplateElement = useCallback(
    (
      elementId: string,
      patch: Partial<DocumentTemplateElement>,
    ) => {
      if (!activePage || readOnly) return;
      const nextPages = pages.map((p) =>
        p.pageId === activePage.pageId
          ? {
              ...p,
              elements: p.elements.map((el) =>
                el.elementId === elementId ? { ...el, ...patch } : el,
              ),
            }
          : p,
      );
      const first = nextPages[0];
      onChangeTemplateConfig({
        ...templateConfig,
        pages: nextPages,
        elements: first?.elements || [],
        pageSize: first?.preset || templateConfig.pageSize,
        pageOrientation: first?.pageOrientation || templateConfig.pageOrientation,
        widthMm: first?.widthMm || templateConfig.widthMm,
        heightMm: first?.heightMm || templateConfig.heightMm,
        marginMm: first?.marginMm ?? templateConfig.marginMm,
        backgroundColor: first?.backgroundColor || templateConfig.backgroundColor,
        backgroundUrl: first?.backgroundUrl ?? templateConfig.backgroundUrl,
        backgroundFit: first?.backgroundFit || templateConfig.backgroundFit,
      });
    },
    [activePage, onChangeTemplateConfig, pages, readOnly, templateConfig],
  );

  const handleAlignSelectedHorizontally = useCallback(
    (alignment: HorizontalElementAlignment) => {
      if (!selectedElement || selectedElement.locked || readOnly) return;
      const coords = alignElementHorizontally(selectedElement, alignment);
      updateTemplateElement(selectedElement.elementId, coords);
    },
    [readOnly, selectedElement, updateTemplateElement],
  );

  const handleAlignSelectedVertically = useCallback(
    (alignment: VerticalElementAlignment) => {
      if (!selectedElement || selectedElement.locked || readOnly) return;
      const coords = alignElementVertically(selectedElement, alignment);
      updateTemplateElement(selectedElement.elementId, coords);
    },
    [readOnly, selectedElement, updateTemplateElement],
  );

  const handleNudgeSelectedElement = useCallback(
    (direction: NudgeDirection) => {
      if (!selectedElement || selectedElement.locked || readOnly) return;
      const coords = nudgeElementPosition(selectedElement, direction, nudgeStep);
      updateTemplateElement(selectedElement.elementId, coords);
    },
    [nudgeStep, readOnly, selectedElement, updateTemplateElement],
  );

  const keyboardNudgeRef = useRef<{
    enabled: boolean;
    onNudge: (direction: NudgeDirection) => void;
  }>({
    enabled: false,
    onNudge: () => undefined,
  });

  keyboardNudgeRef.current = {
    enabled: Boolean(
      !readOnly &&
        designerViewMode === 'editor' &&
        selectedElement &&
        !selectedElement.locked,
    ),
    onNudge: handleNudgeSelectedElement,
  };

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!keyboardNudgeRef.current.enabled) return;
      const direction = resolveDesignerArrowNudgeDirection({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        target: event.target as {
          tagName?: string;
          isContentEditable?: boolean;
          closest?: (selector: string) => unknown;
        } | null,
      });
      if (!direction) return;
      event.preventDefault();
      keyboardNudgeRef.current.onNudge(direction);
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const insertVariableIntoSelectedText = (token: string) => {
    if (!selectedElement || readOnly) return;
    if (selectedElement.kind !== 'text' && selectedElement.kind !== 'variable') return;
    if (token.includes('{{firma_digital}}')) {
      onError?.(
        'Variable prohibida: utilice {{firma_autoridad_emisora}} asociada a una firma gráfica.',
      );
      return;
    }
    if (!includeFormVariables && (token.includes('{{destinatario}}') || /\{\{campo_/.test(token))) {
      onError?.(
        'Los documentos descargables solo admiten variables institucionales de emisión y verificación.',
      );
      return;
    }

    const currentText = selectedElement.content || selectedElement.variableToken || '';
    const textarea = contentTextareaRef.current;
    let nextText = '';
    let nextCursor = currentText.length + token.length;

    if (textarea && document.activeElement === textarea) {
      const start = textarea.selectionStart ?? currentText.length;
      const end = textarea.selectionEnd ?? start;
      nextText = `${currentText.slice(0, start)}${token}${currentText.slice(end)}`;
      nextCursor = start + token.length;
    } else if (textarea && typeof textarea.selectionStart === 'number') {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd ?? start;
      // Si sigue el texto inicial por defecto sin editar y está al inicio, sustituye o agrega con espacio
      const isDefaultPlaceholderText =
        currentText === 'Texto dinámico' || currentText === 'Texto institucional';
      if (isDefaultPlaceholderText && start === 0 && end === 0) {
        nextText = `${currentText} ${token}`;
        nextCursor = nextText.length;
      } else {
        nextText = `${currentText.slice(0, start)}${token}${currentText.slice(end)}`;
        nextCursor = start + token.length;
      }
    } else {
      const needsSpace =
        currentText.length > 0 && !/[\s\n]$/.test(currentText);
      nextText = `${currentText}${needsSpace ? ' ' : ''}${token}`;
      nextCursor = nextText.length;
    }

    updateTemplateElement(selectedElement.elementId, {
      content: nextText,
    });

    setTimeout(() => {
      const ta = contentTextareaRef.current;
      if (ta) {
        ta.focus();
        const safePos = Math.min(nextCursor, ta.value.length);
        ta.setSelectionRange(safePos, safePos);
      }
    }, 20);
  };

  const handleVariableChipClick = (token: string, label: string) => {
    if (isTextOrVariableSelected && variableClickTarget === 'insert_text') {
      insertVariableIntoSelectedText(token);
      return;
    }
    addTemplateElement('variable', token, label);
  };

  const removeTemplateElement = (elementId: string) => {
    if (!activePage || readOnly) return;
    updateActivePage({
      elements: activePage.elements.filter((el) => el.elementId !== elementId),
    });
    setSelectedElementId('');
  };

  const handleShiftElementLayer = (elementId: string, delta: 1 | -1) => {
    if (!activePage || readOnly) return;
    const target = activePage.elements.find((el) => el.elementId === elementId);
    if (!target) return;
    const nextZ = Math.max(1, Math.min(40, (target.zIndex ?? 2) + delta));
    updateTemplateElement(elementId, { zIndex: nextZ });
  };

  const handleUploadTemplateImage = async (
    target: 'page_background' | 'element_image',
    file: File | null,
  ) => {
    if (!file || readOnly) return;
    setUploadingAsset(true);
    try {
      const uploaded = await uploadProtectedFile('public/document-templates', file);
      if (target === 'page_background') {
        updateActivePage({ backgroundUrl: uploaded.downloadUrl });
      } else if (selectedElement) {
        updateTemplateElement(selectedElement.elementId, {
          imageUrl: uploaded.downloadUrl,
        });
      }
      onFeedback?.('Recurso gráfico cargado correctamente en la plantilla.');
    } catch (err) {
      onError?.(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar la imagen. Puede ingresar una URL HTTPS verificada.',
      );
    } finally {
      setUploadingAsset(false);
    }
  };

  const handleSnapshotTemplateVersion = () => {
    if (readOnly) return;
    const currentVersion = templateConfig.templateVersion || 1;
    const snapshotEntry: DocumentTemplateVersionSnapshot = {
      version: currentVersion,
      savedAtISO: new Date().toISOString(),
      savedByUid: actorUid,
      note: versionNote.trim() || `Versión ${currentVersion} guardada en editor`,
      pages: JSON.parse(JSON.stringify(pages)) as DocumentTemplatePage[],
    };
    const prevList = Array.isArray(templateConfig.templateVersions)
      ? templateConfig.templateVersions
      : [];
    onChangeTemplateConfig({
      ...templateConfig,
      templateVersion: currentVersion + 1,
      templateVersions: [snapshotEntry, ...prevList].slice(0, 12),
    });
    setVersionNote('');
    onFeedback?.(
      `Instantánea v${currentVersion} guardada en el historial (versión activa actual: v${
        currentVersion + 1
      }). Recuerde pulsar "Guardar configuración" para persistir.`,
    );
  };

  const handleRestoreTemplateVersion = (entry: DocumentTemplateVersionSnapshot) => {
    if (readOnly) return;
    const restoredPages = JSON.parse(
      JSON.stringify(entry.pages),
    ) as DocumentTemplatePage[];
    syncPagesIntoConfig(restoredPages);
    setActivePageId(restoredPages[0]?.pageId || '');
    setSelectedElementId('');
    onFeedback?.(
      `Diseño restaurado desde la versión v${entry.version}. Pulse "Guardar configuración" para confirmar.`,
    );
  };

  const designerPreviewSnapshot = useMemo(() => {
    const isPreview = !hideInternalPreviewToggle && designerViewMode === 'preview';
    const previewFolio = usesFolio
      ? folioPreview
        ? isPreview
          ? `${folioPreview}-MUESTRA`
          : folioPreview
        : ''
      : '';
    const previewDocNumber = usesDocumentNumber
      ? documentNumberPreview
        ? isPreview
          ? `${documentNumberPreview}-M`
          : documentNumberPreview
        : ''
      : '';
    const previewIssueDate = getServerTodayIsoInTimezone(validityConfig?.timezone);
    const fallbackSpecificExp = `${Number(previewIssueDate.slice(0, 4)) + 1}${previewIssueDate.slice(4)}`;
    const previewExpEval = computeDocumentExpirationDate({
      startDateISO: previewIssueDate,
      config: validityConfig,
      specificExpirationDateISO:
        validityConfig?.mode === 'specific_date' ? fallbackSpecificExp : undefined,
    });
    const sampleVars = buildResolvedVariableMap({
      issuerEntityName: issuerEntityName || 'Entidad Emisora',
      issuerAuthorityName: issuerAuthorityName || 'Autoridad Emisora',
      issuerAuthorityTitle: issuerAuthorityTitle || 'Cargo Oficial',
      folio: previewFolio,
      documentNumber: previewDocNumber,
      verificationCode: verificationCodePreview,
      issueDate: previewIssueDate,
      expiresAtISO: previewExpEval.valid ? previewExpEval.expiresAtISO : '',
      validityConfig,
      dateConfig,
      recipientFullName: includeFormVariables ? sampleRecipient : undefined,
      formValues: includeFormVariables ? sampleFormValues : undefined,
      formFields: includeFormVariables ? formFields : undefined,
    });
    return buildImmutableRenderedSnapshot({
      templateConfig,
      resolvedVariables: sampleVars,
      signatures: allSignatures,
      seals: allSeals,
      issuerEntityName,
      issuerAuthorityName,
      issuerAuthorityTitle,
      isPreviewSample: isPreview,
    });
  }, [
    templateConfig,
    allSignatures,
    allSeals,
    issuerEntityName,
    issuerAuthorityName,
    issuerAuthorityTitle,
    usesFolio,
    usesDocumentNumber,
    folioPreview,
    documentNumberPreview,
    dateConfig,
    validityConfig,
    verificationCodePreview,
    includeFormVariables,
    sampleRecipient,
    sampleFormValues,
    formFields,
    designerViewMode,
    hideInternalPreviewToggle,
  ]);

  if (!activePage) {
    return null;
  }

  return (
    <div className="space-y-4">
      {(!hideInternalPreviewToggle || showVersionHistoryControls) && (
        <div className="bg-surface border border-hairline rounded-sm p-4 flex flex-wrap items-center justify-between gap-3">
          {!hideInternalPreviewToggle ? (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setDesignerViewMode('editor')}
                className={`min-h-[38px] inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-sm cursor-pointer ${
                  designerViewMode === 'editor'
                    ? 'bg-sovereign-blue text-white'
                    : 'bg-canvas border border-hairline text-navy-deep hover:bg-white'
                }`}
              >
                <LayoutTemplate className="w-3.5 h-3.5" />
                Diseñador de plantilla
              </button>
              <button
                type="button"
                onClick={() => setDesignerViewMode('preview')}
                className={`min-h-[38px] inline-flex items-center gap-2 px-4 py-1.5 text-xs font-semibold rounded-sm cursor-pointer ${
                  designerViewMode === 'preview'
                    ? 'bg-sovereign-blue text-white'
                    : 'bg-canvas border border-hairline text-navy-deep hover:bg-white'
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Vista previa de plantilla
              </button>
            </div>
          ) : (
            <div className="text-xs font-semibold text-navy-deep">
              Editor visual multipágina de documento oficial
            </div>
          )}

          {showVersionHistoryControls &&
            (hideInternalPreviewToggle || designerViewMode === 'editor') && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-navy-deep">
                  Plantilla v{templateConfig.templateVersion || 1}
                </span>
                <input
                  type="text"
                  value={versionNote}
                  onChange={(e) => setVersionNote(e.target.value)}
                  placeholder="Nota de versión (opcional)"
                  disabled={readOnly}
                  className="min-h-[34px] px-2.5 py-1 border border-hairline rounded-sm bg-canvas w-44"
                />
                <button
                  type="button"
                  disabled={readOnly}
                  onClick={handleSnapshotTemplateVersion}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 border border-hairline rounded-sm bg-canvas font-semibold text-navy-deep hover:bg-white cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" /> Guardar versión
                </button>
                <button
                  type="button"
                  onClick={() => setShowVersionHistory((v) => !v)}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 border border-hairline rounded-sm bg-canvas text-ink-muted hover:text-navy-deep cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" /> Historial (
                  {templateConfig.templateVersions?.length || 0})
                </button>
              </div>
            )}
        </div>
      )}

      {showVersionHistoryControls &&
        designerViewMode === 'editor' &&
        showVersionHistory && (
          <div className="bg-surface border border-hairline rounded-sm p-4 space-y-2 text-xs">
            <div className="font-semibold text-navy-deep">
              Versiones guardadas de la plantilla
            </div>
            {(templateConfig.templateVersions || []).length === 0 ? (
              <p className="text-ink-muted">
                No hay instantáneas guardadas todavía. Pulse «Guardar versión» para crear
                un punto de restauración.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {(templateConfig.templateVersions || []).map((v) => (
                  <div
                    key={`${v.version}-${v.savedAtISO}`}
                    className="border border-hairline bg-canvas p-2.5 rounded-sm flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-navy-deep">
                        v{v.version} · {v.pages.length} pág.
                      </div>
                      <div className="text-[11px] text-ink-muted truncate">
                        {v.note || v.savedAtISO.slice(0, 16)}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={readOnly}
                      onClick={() => handleRestoreTemplateVersion(v)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-hairline rounded-sm bg-surface hover:bg-white cursor-pointer shrink-0 disabled:opacity-50"
                    >
                      <RotateCcw className="w-3 h-3" /> Restaurar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

      {!hideInternalPreviewToggle && designerViewMode === 'preview' ? (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
          <div className="border-b border-hairline pb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-serif text-lg text-navy-deep">
                Vista previa de plantilla (sin validez oficial)
              </h4>
              <p className="text-xs text-ink-muted mt-0.5">
                Comprueba el resultado final multipágina con marca de agua de muestra y
                descarga un PDF de prueba sin consumir folios ni escribir en el registro.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            {includeFormVariables && (
              <div className="xl:col-span-4 bg-canvas border border-hairline rounded-sm p-4 space-y-3 text-xs">
                <div className="font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
                  Datos auxiliares de prueba
                </div>
                <p className="text-[11px] text-ink-muted">
                  Solo se utilizan para rellenar variables en esta previsualización y en el
                  PDF de prueba.
                </p>
                <label className="block space-y-1">
                  <span className="font-semibold text-navy-deep block">
                    Destinatario de prueba
                  </span>
                  <input
                    type="text"
                    value={sampleRecipient}
                    onChange={(e) => setSampleRecipient(e.target.value)}
                    className="w-full min-h-[38px] px-3 py-1.5 border border-hairline rounded-sm bg-surface"
                  />
                </label>
                {formFields.length > 0 && (
                  <DynamicFormRenderer
                    fields={formFields}
                    sections={formSections}
                    values={sampleFormValues}
                    onChange={setSampleFormValues}
                    compact
                  />
                )}
              </div>
            )}

            <div className={includeFormVariables ? 'xl:col-span-8 min-w-0' : 'xl:col-span-12 min-w-0'}>
              <DocumentSnapshotRenderer
                snapshot={designerPreviewSnapshot}
                folio={usesFolio ? (folioPreview ? `${folioPreview}-MUESTRA` : '') : ''}
                documentNumber={
                  usesDocumentNumber
                    ? documentNumberPreview
                      ? `${documentNumberPreview}-M`
                      : ''
                    : ''
                }
                verificationCode={verificationCodePreview}
                title={`${documentTitle} (Muestra)`}
                isSampleWatermark
                showActionToolbar
                hideHtmlExport
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-surface border border-hairline rounded-sm p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-muted mr-1">
                Páginas ({pages.length}):
              </span>
              {pages.map((p, idx) => (
                <button
                  key={p.pageId}
                  type="button"
                  onClick={() => {
                    setActivePageId(p.pageId);
                    setSelectedElementId('');
                  }}
                  className={`min-h-[34px] px-3 py-1 text-xs font-semibold rounded-sm border cursor-pointer ${
                    p.pageId === activePage.pageId
                      ? 'bg-sovereign-blue text-white border-sovereign-blue'
                      : 'bg-canvas border-hairline text-navy-deep hover:bg-white'
                  }`}
                >
                  {idx + 1}. {p.label} ({p.widthMm}×{p.heightMm}mm)
                </button>
              ))}
            </div>

            {!readOnly && (
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={pages.findIndex((p) => p.pageId === activePage.pageId) <= 0}
                  onClick={() => handleMoveActivePage(-1)}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold border border-hairline rounded-sm bg-canvas hover:bg-white disabled:opacity-40 cursor-pointer"
                  title="Mover página activa hacia atrás"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={
                    pages.findIndex((p) => p.pageId === activePage.pageId) >=
                    pages.length - 1
                  }
                  onClick={() => handleMoveActivePage(1)}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold border border-hairline rounded-sm bg-canvas hover:bg-white disabled:opacity-40 cursor-pointer"
                  title="Mover página activa hacia adelante"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>

                <select
                  value={newPagePreset}
                  onChange={(e) =>
                    setNewPagePreset(e.target.value as DocumentTemplatePagePreset)
                  }
                  className="min-h-[34px] px-2 py-1 text-xs border border-hairline rounded-sm bg-canvas"
                  aria-label="Formato para nueva página"
                >
                  {DOCUMENT_PAGE_PRESETS.map((pm) => (
                    <option key={pm.preset} value={pm.preset}>
                      {pm.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleAddPage}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-hairline rounded-sm bg-canvas hover:bg-white cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Añadir
                </button>
                <button
                  type="button"
                  onClick={handleDuplicateActivePage}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-hairline rounded-sm bg-canvas hover:bg-white cursor-pointer"
                  title="Duplicar página activa"
                >
                  <CopyPlus className="w-3.5 h-3.5" /> Duplicar
                </button>
                <button
                  type="button"
                  disabled={pages.length <= 1}
                  onClick={handleRemoveActivePage}
                  className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-red-800 hover:bg-red-50 disabled:opacity-40 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Eliminar
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
            <div className="xl:col-span-7 bg-surface border border-hairline rounded-sm p-4 space-y-3 min-w-0">
              <div className="space-y-3 border-b border-hairline pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-bold uppercase tracking-[0.08em] text-navy-deep">
                    Página activa: «{activePage.label}»
                  </span>
                  <span className="text-[11px] text-ink-muted">
                    Los cambios de tamaño y membrete aplican solo a esta página.
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
                  <label className="space-y-1 col-span-2 sm:col-span-2 lg:col-span-2">
                    <span className="font-semibold text-navy-deep block">
                      Nombre de página
                    </span>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={activePage.label}
                      onChange={(e) => updateActivePage({ label: e.target.value })}
                      className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-navy-deep block">Formato</span>
                    <select
                      disabled={readOnly}
                      value={activePage.preset}
                      onChange={(e) => {
                        const preset = e.target.value as DocumentTemplatePagePreset;
                        const meta = DOCUMENT_PAGE_PRESETS.find(
                          (m) => m.preset === preset,
                        );
                        if (meta && preset !== 'custom') {
                          updateActivePage({
                            preset,
                            pageOrientation: meta.defaultOrientation,
                            widthMm: meta.widthMm,
                            heightMm: meta.heightMm,
                          });
                        } else {
                          updateActivePage({ preset });
                        }
                      }}
                      className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas"
                    >
                      {DOCUMENT_PAGE_PRESETS.map((pm) => (
                        <option key={pm.preset} value={pm.preset}>
                          {pm.preset}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-navy-deep block">
                      Orientación
                    </span>
                    <select
                      disabled={readOnly}
                      value={activePage.pageOrientation}
                      onChange={(e) => {
                        const nextOrient = e.target.value as 'portrait' | 'landscape';
                        let w = activePage.widthMm;
                        let h = activePage.heightMm;
                        if (
                          (nextOrient === 'landscape' && w < h) ||
                          (nextOrient === 'portrait' && w > h)
                        ) {
                          [w, h] = [h, w];
                        }
                        updateActivePage({
                          pageOrientation: nextOrient,
                          widthMm: w,
                          heightMm: h,
                        });
                      }}
                      className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas"
                    >
                      <option value="portrait">Vertical</option>
                      <option value="landscape">Horizontal</option>
                    </select>
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-navy-deep block">Ancho mm</span>
                    <input
                      type="number"
                      disabled={readOnly}
                      min={30}
                      max={600}
                      step={0.5}
                      value={activePage.widthMm}
                      onChange={(e) =>
                        updateActivePage({
                          preset: 'custom',
                          widthMm: Math.max(30, Number(e.target.value) || 210),
                        })
                      }
                      className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas font-mono"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-semibold text-navy-deep block">Alto mm</span>
                    <input
                      type="number"
                      disabled={readOnly}
                      min={30}
                      max={600}
                      step={0.5}
                      value={activePage.heightMm}
                      onChange={(e) =>
                        updateActivePage({
                          preset: 'custom',
                          heightMm: Math.max(30, Number(e.target.value) || 297),
                        })
                      }
                      className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas font-mono"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <label className="flex items-center gap-1.5">
                    <span className="font-semibold text-navy-deep">Margen (mm):</span>
                    <input
                      type="number"
                      disabled={readOnly}
                      min={0}
                      max={50}
                      value={activePage.marginMm}
                      onChange={(e) =>
                        updateActivePage({ marginMm: Number(e.target.value) || 0 })
                      }
                      className="w-16 min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas font-mono"
                    />
                  </label>
                  <input
                    type="url"
                    disabled={readOnly}
                    value={activePage.backgroundUrl || ''}
                    onChange={(e) =>
                      updateActivePage({ backgroundUrl: e.target.value })
                    }
                    placeholder="URL HTTPS de membrete o imagen de fondo (opcional)"
                    className="flex-1 min-w-[180px] min-h-[34px] px-2.5 py-1 border border-hairline rounded-sm bg-canvas"
                  />
                  <select
                    disabled={readOnly}
                    value={activePage.backgroundFit || 'cover'}
                    onChange={(e) =>
                      updateActivePage({
                        backgroundFit: e.target.value as
                          | 'cover'
                          | 'contain'
                          | 'fill',
                      })
                    }
                    className="min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas"
                    aria-label="Ajuste del membrete o fondo"
                  >
                    <option value="cover">Cubrir (cover)</option>
                    <option value="contain">Contener (contain)</option>
                    <option value="fill">Estirar (fill)</option>
                  </select>
                  {!readOnly && (
                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] border border-hairline rounded-sm bg-canvas text-navy-deep font-semibold hover:bg-white cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingAsset ? 'Subiendo...' : 'Subir fondo'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={uploadingAsset}
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0] ?? null;
                          e.currentTarget.value = '';
                          void handleUploadTemplateImage('page_background', file);
                        }}
                      />
                    </label>
                  )}
                  {!readOnly && activePage.backgroundUrl && (
                    <button
                      type="button"
                      onClick={() => updateActivePage({ backgroundUrl: '' })}
                      className="min-h-[34px] px-2.5 py-1 border border-hairline rounded-sm bg-canvas text-red-800 hover:bg-red-50 cursor-pointer"
                    >
                      Quitar fondo
                    </button>
                  )}
                </div>
              </div>

              <p className="text-[11px] text-ink-muted">
                Seleccione un elemento en el lienzo o en la lista de capas. Arrastre
                para posicionarlo o utilice el tirador inferior derecho azul para
                redimensionarlo.
              </p>

              <DocumentSnapshotRenderer
                snapshot={designerPreviewSnapshot}
                folio={usesFolio ? folioPreview : ''}
                documentNumber={usesDocumentNumber ? documentNumberPreview : ''}
                verificationCode={verificationCodePreview}
                title={documentTitle}
                interactive={!readOnly}
                activePageId={activePage.pageId}
                onChangeActivePage={(id) => {
                  setActivePageId(id);
                  setSelectedElementId('');
                }}
                selectedElementId={selectedElementId}
                onSelectElement={setSelectedElementId}
                onMoveElement={
                  readOnly ? undefined : (elId, x, y) => updateTemplateElement(elId, { x, y })
                }
                onResizeElement={
                  readOnly
                    ? undefined
                    : (elId, width, height) =>
                        updateTemplateElement(elId, { width, height })
                }
              />
            </div>

            {!readOnly && (
              <div className="xl:col-span-5 space-y-4 min-w-0">
                <div className="bg-surface border border-hairline rounded-sm p-4 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep flex items-center gap-1.5 border-b border-hairline pb-2">
                    <FileCode2 className="w-4 h-4 text-sovereign-blue" />
                    <span>1. Elementos y variables dinámicas</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => addTemplateElement('text', '', 'Texto dinámico')}
                      className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-sovereign-blue/40 rounded-sm bg-canvas text-navy-deep hover:bg-white cursor-pointer"
                      title="Añade un bloque de texto que permite combinar redacción libre y {{variables}} dinámicas"
                    >
                      <Plus className="w-3 h-3" /> Texto dinámico
                    </button>
                    <button
                      type="button"
                      onClick={() => addTemplateElement('image', '', 'Imagen / Escudo')}
                      className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-hairline rounded-sm bg-canvas hover:bg-white cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Imagen
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addTemplateElement(
                          'signature',
                          '{{firma_autoridad_emisora}}',
                          'Firma gráfica de autoridad',
                        )
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-hairline rounded-sm bg-canvas hover:bg-white cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Firma gráfica
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addTemplateElement(
                          'seal',
                          '{{sello_entidad_emisora}}',
                          'Sello institucional',
                        )
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-hairline rounded-sm bg-canvas hover:bg-white cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> Sello
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addTemplateElement(
                          'qr',
                          '{{qr_verificacion}}',
                          'QR de verificación',
                        )
                      }
                      className="min-h-[34px] inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-hairline rounded-sm bg-canvas hover:bg-white cursor-pointer"
                    >
                      <Plus className="w-3 h-3" /> QR
                    </button>
                  </div>

                  <div className="space-y-2 border-t border-hairline pt-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-ink-muted">
                        {includeFormVariables
                          ? 'Variables institucionales y de formulario:'
                          : 'Variables institucionales permitidas:'}
                      </span>
                      {isTextOrVariableSelected && (
                        <div className="inline-flex border border-hairline rounded-sm overflow-hidden text-[10px]">
                          <button
                            type="button"
                            onClick={() => setVariableClickTarget('insert_text')}
                            className={`px-2 py-1 font-semibold cursor-pointer ${
                              variableClickTarget === 'insert_text'
                                ? 'bg-sovereign-blue text-white'
                                : 'bg-canvas text-ink-muted hover:text-navy-deep'
                            }`}
                          >
                            Insertar en texto
                          </button>
                          <button
                            type="button"
                            onClick={() => setVariableClickTarget('new_block')}
                            className={`px-2 py-1 font-semibold border-l border-hairline cursor-pointer ${
                              variableClickTarget === 'new_block'
                                ? 'bg-sovereign-blue text-white'
                                : 'bg-canvas text-ink-muted hover:text-navy-deep'
                            }`}
                          >
                            Bloque suelto
                          </button>
                        </div>
                      )}
                    </div>
                    <p className="text-[10px] text-ink-muted">
                      {isTextOrVariableSelected && variableClickTarget === 'insert_text'
                        ? `Haga clic en cualquier variable para insertarla dentro de «${selectedElement?.label}» en la posición del cursor.`
                        : 'Haga clic en una variable para añadirla como bloque independiente (o seleccione un bloque de texto para insertarla dentro).'}
                    </p>
                    <div className="space-y-2.5 max-h-48 overflow-y-auto pr-0.5">
                      <div>
                        <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-ink-muted mb-1">
                          Variables institucionales del documento
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {institutionalDocVariables.map((v) => (
                            <button
                              key={v.token}
                              type="button"
                              onClick={() => handleVariableChipClick(v.token, v.label)}
                              className="px-2 py-1 text-[11px] font-mono border border-hairline rounded-sm bg-canvas text-sovereign-blue hover:bg-white cursor-pointer"
                              title={v.description}
                            >
                              {v.token}
                            </button>
                          ))}
                        </div>
                      </div>

                      {recipientContextVariable && (
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-navy-deep mb-1">
                            Destinatario / titular (contexto de emisión o solicitud, independiente del formulario)
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleVariableChipClick(
                                  recipientContextVariable.token,
                                  recipientContextVariable.label,
                                )
                              }
                              className="px-2 py-1 text-[11px] font-mono border border-sovereign-blue/50 rounded-sm bg-canvas text-navy-deep font-semibold hover:bg-white cursor-pointer"
                              title={recipientContextVariable.description}
                            >
                              {recipientContextVariable.token}
                            </button>
                          </div>
                        </div>
                      )}

                      {includeFormVariables && formFields.length > 0 && (
                        <div>
                          <div className="text-[10px] font-bold uppercase tracking-[0.06em] text-gold-dark mb-1">
                            Campos del formulario del servicio
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {formFields.map((f) => (
                              <button
                                key={f.fieldId}
                                type="button"
                                onClick={() =>
                                  handleVariableChipClick(`{{${f.variableKey}}}`, f.label)
                                }
                                className="px-2 py-1 text-[11px] font-mono border border-gold-trim rounded-sm bg-canvas text-gold-dark hover:bg-white cursor-pointer"
                                title={`Campo de formulario: ${f.label}`}
                              >
                                {`{{${f.variableKey}}}`}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <div className="bg-surface border border-hairline rounded-sm p-4 space-y-3 text-xs">
                  <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
                    2. Propiedades del elemento seleccionado
                  </div>

                  {!selectedElement ? (
                    <div className="text-xs text-ink-muted py-4 text-center">
                      Seleccione un elemento en el lienzo o en «Capas», o pulse «+ Texto
                      dinámico» arriba para redactar texto con variables.
                    </div>
                  ) : (
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between gap-2 bg-canvas border border-hairline px-3 py-2 rounded-sm">
                        <span className="font-semibold text-navy-deep truncate">
                          {selectedElement.label}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              updateTemplateElement(selectedElement.elementId, {
                                locked: !selectedElement.locked,
                              })
                            }
                            className="min-h-[30px] inline-flex items-center gap-1 px-2 py-1 border border-hairline rounded-sm bg-surface cursor-pointer"
                            title={
                              selectedElement.locked
                                ? 'Desbloquear posición'
                                : 'Bloquear posición'
                            }
                          >
                            {selectedElement.locked ? (
                              <Lock className="w-3 h-3 text-amber-700" />
                            ) : (
                              <Unlock className="w-3 h-3 text-ink-muted" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              removeTemplateElement(selectedElement.elementId)
                            }
                            className="min-h-[30px] inline-flex items-center gap-1 px-2.5 py-1 text-red-800 border border-hairline rounded-sm bg-surface hover:bg-red-50 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" /> Quitar
                          </button>
                        </div>
                      </div>

                      <label className="block space-y-1">
                        <span className="font-semibold text-navy-deep block">
                          Nombre del bloque
                        </span>
                        <input
                          type="text"
                          value={selectedElement.label}
                          onChange={(e) =>
                            updateTemplateElement(selectedElement.elementId, {
                              label: e.target.value,
                            })
                          }
                          className="w-full min-h-[34px] px-2.5 py-1 border border-hairline rounded-sm bg-canvas"
                        />
                      </label>

                      {(selectedElement.kind === 'text' ||
                        selectedElement.kind === 'variable') && (
                        <div className="space-y-3 border-t border-hairline pt-3">
                          <div className="font-semibold text-navy-deep">
                            Texto dinámico y tipografía
                          </div>

                          <div className="space-y-2 bg-canvas border border-hairline p-2.5 rounded-sm">
                            <div className="text-[11px] font-semibold text-navy-deep">
                              Insertar variable dentro del texto (en el cursor):
                            </div>
                            <div className="space-y-2 max-h-36 overflow-y-auto pr-0.5">
                              <div>
                                <div className="text-[9px] font-bold uppercase tracking-[0.06em] text-ink-muted mb-1">
                                  Institucionales
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  {institutionalDocVariables.map((v) => (
                                    <button
                                      key={`inline-${v.token}`}
                                      type="button"
                                      onClick={() => insertVariableIntoSelectedText(v.token)}
                                      className="px-1.5 py-0.5 text-[10px] font-mono border border-hairline rounded-sm bg-surface text-sovereign-blue hover:bg-white cursor-pointer"
                                      title={`${v.label}: ${v.description}`}
                                    >
                                      + {v.token}
                                    </button>
                                  ))}
                                </div>
                              </div>

                              {recipientContextVariable && (
                                <div>
                                  <div className="text-[9px] font-bold uppercase tracking-[0.06em] text-navy-deep mb-1">
                                    Destinatario (general del titular)
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        insertVariableIntoSelectedText(recipientContextVariable.token)
                                      }
                                      className="px-1.5 py-0.5 text-[10px] font-mono border border-sovereign-blue/50 rounded-sm bg-surface text-navy-deep font-semibold hover:bg-white cursor-pointer"
                                      title={`${recipientContextVariable.label}: ${recipientContextVariable.description}`}
                                    >
                                      + {recipientContextVariable.token}
                                    </button>
                                  </div>
                                </div>
                              )}

                              {includeFormVariables && formFields.length > 0 && (
                                <div>
                                  <div className="text-[9px] font-bold uppercase tracking-[0.06em] text-gold-dark mb-1">
                                    Formulario
                                  </div>
                                  <div className="flex flex-wrap gap-1">
                                    {formFields.map((f) => (
                                      <button
                                        key={`inline-${f.fieldId}`}
                                        type="button"
                                        onClick={() =>
                                          insertVariableIntoSelectedText(`{{${f.variableKey}}}`)
                                        }
                                        className="px-1.5 py-0.5 text-[10px] font-mono border border-gold-trim rounded-sm bg-surface text-gold-dark hover:bg-white cursor-pointer"
                                        title={`Insertar campo: ${f.label}`}
                                      >
                                        + {`{{${f.variableKey}}}`}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          </div>

                          <label className="block space-y-1">
                            <span className="text-ink-muted block">
                              Contenido (acepta texto libre y variables {'{{...}}'} mezcladas)
                            </span>
                            <textarea
                              ref={contentTextareaRef}
                              rows={4}
                              value={selectedElement.content}
                              onChange={(e) =>
                                updateTemplateElement(selectedElement.elementId, {
                                  content: e.target.value,
                                })
                              }
                              placeholder="Ejemplo: Se certifica que {{destinatario}} queda registrado bajo folio {{folio}}..."
                              className="w-full px-2.5 py-1.5 border border-hairline rounded-sm bg-canvas font-sans"
                            />
                          </label>

                          {/\{\{[^}]+\}\}/.test(
                            selectedElement.content || selectedElement.variableToken || '',
                          ) && (
                            <div className="bg-canvas border border-hairline px-2.5 py-2 rounded-sm space-y-0.5">
                              <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                                Vista previa interpolada
                              </div>
                              <div className="text-[11px] text-navy-deep whitespace-pre-line break-words">
                                {interpolateTemplateText(
                                  selectedElement.content ||
                                    selectedElement.variableToken ||
                                    '',
                                  designerPreviewSnapshot.resolvedVariables,
                                )}
                              </div>
                            </div>
                          )}

                          <div className="grid grid-cols-2 gap-2">
                            <label className="space-y-1">
                              <span>Tipografía (10 fuentes)</span>
                              <select
                                value={selectedElement.fontFamily || 'serif'}
                                onChange={(e) =>
                                  updateTemplateElement(selectedElement.elementId, {
                                    fontFamily: e.target.value as DocumentFontFamily,
                                  })
                                }
                                className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas"
                              >
                                {DOCUMENT_FONT_OPTIONS.map((f) => (
                                  <option key={f.id} value={f.id}>
                                    {f.label}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="space-y-1">
                              <span>Peso</span>
                              <select
                                value={selectedElement.fontWeight || 'normal'}
                                onChange={(e) =>
                                  updateTemplateElement(selectedElement.elementId, {
                                    fontWeight: e.target.value as
                                      | 'normal'
                                      | 'semibold'
                                      | 'bold',
                                  })
                                }
                                className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas"
                              >
                                <option value="normal">Normal</option>
                                <option value="semibold">Seminegrita</option>
                                <option value="bold">Negrita</option>
                              </select>
                            </label>
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <label className="space-y-1">
                              <span>Tamaño (px)</span>
                              <input
                                type="number"
                                min={6}
                                max={64}
                                value={selectedElement.fontSize || 13}
                                onChange={(e) =>
                                  updateTemplateElement(selectedElement.elementId, {
                                    fontSize: Number(e.target.value),
                                  })
                                }
                                className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas"
                              />
                            </label>
                            <label className="space-y-1">
                              <span>Interlineado</span>
                              <input
                                type="number"
                                step={0.05}
                                min={0.9}
                                max={3}
                                value={selectedElement.lineHeight || 1.35}
                                onChange={(e) =>
                                  updateTemplateElement(selectedElement.elementId, {
                                    lineHeight: Number(e.target.value),
                                  })
                                }
                                className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas"
                              />
                            </label>
                            <label
                              className="space-y-1"
                              title="Organiza el texto dentro de la caja del elemento; no mueve la posición del bloque en la página"
                            >
                              <span>Alineación del texto</span>
                              <select
                                value={selectedElement.align || 'left'}
                                onChange={(e) =>
                                  updateTemplateElement(selectedElement.elementId, {
                                    align: e.target.value as
                                      | 'left'
                                      | 'center'
                                      | 'right',
                                  })
                                }
                                className="w-full min-h-[34px] px-1.5 py-1 border border-hairline rounded-sm bg-canvas"
                              >
                                <option value="left">Izquierda</option>
                                <option value="center">Centro</option>
                                <option value="right">Derecha</option>
                              </select>
                            </label>
                            <label className="space-y-1">
                              <span>Color texto</span>
                              <input
                                type="color"
                                value={selectedElement.color || '#1a1816'}
                                onChange={(e) =>
                                  updateTemplateElement(selectedElement.elementId, {
                                    color: e.target.value,
                                  })
                                }
                                className="w-full h-[34px] border border-hairline rounded-sm bg-canvas"
                              />
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={selectedElement.fontStyle === 'italic'}
                                onChange={(e) =>
                                  updateTemplateElement(selectedElement.elementId, {
                                    fontStyle: e.target.checked ? 'italic' : 'normal',
                                  })
                                }
                              />
                              <span className="italic">Cursiva</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={selectedElement.textDecoration === 'underline'}
                                onChange={(e) =>
                                  updateTemplateElement(selectedElement.elementId, {
                                    textDecoration: e.target.checked
                                      ? 'underline'
                                      : 'none',
                                  })
                                }
                              />
                              <span className="underline">Subrayado</span>
                            </label>
                            <label className="inline-flex items-center gap-1.5">
                              <span>Espaciado (px):</span>
                              <input
                                type="number"
                                step={0.2}
                                min={-2}
                                max={12}
                                value={selectedElement.letterSpacing ?? 0}
                                onChange={(e) =>
                                  updateTemplateElement(selectedElement.elementId, {
                                    letterSpacing: Number(e.target.value) || 0,
                                  })
                                }
                                className="w-16 min-h-[28px] px-1.5 border border-hairline rounded-sm bg-canvas font-mono"
                              />
                            </label>
                          </div>
                        </div>
                      )}

                      {selectedElement.kind === 'image' && (
                        <div className="space-y-2 border-t border-hairline pt-3">
                          <div className="font-semibold text-navy-deep">
                            Imagen / Escudo
                          </div>
                          <label className="block space-y-1">
                            <span className="text-ink-muted block">
                              URL de imagen (HTTPS)
                            </span>
                            <input
                              type="url"
                              value={selectedElement.imageUrl || ''}
                              onChange={(e) =>
                                updateTemplateElement(selectedElement.elementId, {
                                  imageUrl: e.target.value,
                                })
                              }
                              className="w-full min-h-[34px] px-2.5 py-1 border border-hairline rounded-sm bg-canvas"
                            />
                          </label>
                          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-hairline rounded-sm bg-canvas text-navy-deep font-semibold hover:bg-white cursor-pointer">
                            <Upload className="w-3.5 h-3.5" />
                            <span>Subir imagen</span>
                            <input
                              type="file"
                              accept="image/*"
                              disabled={uploadingAsset}
                              className="sr-only"
                              onChange={(e) => {
                                const file = e.target.files?.[0] ?? null;
                                e.currentTarget.value = '';
                                void handleUploadTemplateImage('element_image', file);
                              }}
                            />
                          </label>
                        </div>
                      )}

                      {selectedElement.kind === 'signature' && (() => {
                        const selectedSig =
                          eligibleSignatures.find(
                            (s) => s.signatureId === selectedElement.resourceId,
                          ) ||
                          allSignatures.find(
                            (s) => s.signatureId === selectedElement.resourceId,
                          ) ||
                          null;
                        const isSigEligible = Boolean(
                          selectedSig &&
                            eligibleSignatures.some(
                              (s) => s.signatureId === selectedSig.signatureId,
                            ),
                        );

                        return (
                          <div className="space-y-2 border-t border-hairline pt-3">
                            <label className="block space-y-1">
                              <span className="font-semibold text-navy-deep block">
                                Firma gráfica de Centro de Firmas y Sellos (no criptográfica)
                              </span>
                              <select
                                value={selectedElement.resourceId || ''}
                                onChange={(e) =>
                                  updateTemplateElement(selectedElement.elementId, {
                                    resourceId: e.target.value,
                                    variableToken: '{{firma_autoridad_emisora}}',
                                  })
                                }
                                className="w-full min-h-[36px] px-2.5 py-1 border border-hairline rounded-sm bg-canvas"
                              >
                                <option value="">Seleccione firma gráfica activa...</option>
                                {eligibleSignatures.map((sig) => (
                                  <option key={sig.signatureId} value={sig.signatureId}>
                                    {sig.label} — {sig.ownerName} ({sig.validFrom || 'Actual'} →{' '}
                                    {sig.validUntil || 'Vigente'})
                                  </option>
                                ))}
                              </select>
                            </label>
                            {eligibleSignatures.length === 0 && (
                              <p className="text-[11px] text-amber-800">
                                No hay firmas activas y vigentes para la autoridad/emisor y
                                categorías seleccionadas.
                              </p>
                            )}
                            {selectedSig && (
                              <div
                                className={`p-2.5 rounded-sm border text-[11px] space-y-0.5 ${
                                  isSigEligible
                                    ? 'bg-canvas border-hairline text-ink-secondary'
                                    : 'bg-red-50 border-red-300 text-red-900'
                                }`}
                              >
                                <div className="font-semibold text-navy-deep">
                                  {selectedSig.label} · Titular: {selectedSig.ownerName}
                                </div>
                                <div>
                                  Estado: <span className="font-mono">{selectedSig.status}</span> ·
                                  Vigencia: {selectedSig.validFrom || 'Desde registro'} →{' '}
                                  {selectedSig.validUntil || 'Sin vencimiento'}
                                </div>
                                {selectedSig.usageConditions && (
                                  <div>Condiciones: {selectedSig.usageConditions}</div>
                                )}
                                {!isSigEligible && (
                                  <div className="font-semibold">
                                    Esta firma no está habilitada actualmente para la autoridad o
                                    vigencia configurada; reasígnala antes de emitir.
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {selectedElement.kind === 'seal' && (() => {
                        const sealToken =
                          selectedElement.variableToken || '{{sello_entidad_emisora}}';
                        const isAuthorityScope = sealToken === '{{sello_autoridad_emisora}}';
                        const scopedSeals = eligibleSeals.filter((s) =>
                          isAuthorityScope
                            ? s.ownerActorType === 'authority'
                            : s.ownerActorType === 'entity' || s.ownerActorType === 'institution',
                        );
                        const selectedSeal =
                          eligibleSeals.find((s) => s.sealId === selectedElement.resourceId) ||
                          allSeals.find((s) => s.sealId === selectedElement.resourceId) ||
                          null;
                        const isSealCompatible = Boolean(
                          selectedSeal &&
                            scopedSeals.some((s) => s.sealId === selectedSeal.sealId),
                        );

                        return (
                          <div className="space-y-2 border-t border-hairline pt-3">
                            <div className="font-semibold text-navy-deep">
                              Sello oficial de Centro de Firmas y Sellos
                            </div>
                            <label className="block space-y-1">
                              <span className="text-ink-muted block">
                                Ámbito de variable del sello
                              </span>
                              <select
                                value={sealToken}
                                onChange={(e) => {
                                  const nextToken = e.target.value;
                                  const nextAuthScope =
                                    nextToken === '{{sello_autoridad_emisora}}';
                                  const currentValidForNext =
                                    selectedSeal &&
                                    (nextAuthScope
                                      ? selectedSeal.ownerActorType === 'authority'
                                      : selectedSeal.ownerActorType === 'entity' ||
                                        selectedSeal.ownerActorType === 'institution');
                                  updateTemplateElement(selectedElement.elementId, {
                                    variableToken: nextToken,
                                    resourceId: currentValidForNext
                                      ? selectedElement.resourceId
                                      : '',
                                  });
                                }}
                                className="w-full min-h-[34px] px-2.5 py-1 border border-hairline rounded-sm bg-canvas"
                              >
                                <option value="{{sello_entidad_emisora}}">
                                  {'{{sello_entidad_emisora}}'} (Sello de entidad / institución)
                                </option>
                                <option value="{{sello_autoridad_emisora}}">
                                  {'{{sello_autoridad_emisora}}'} (Sello de autoridad)
                                </option>
                              </select>
                            </label>
                            <label className="block space-y-1">
                              <span className="text-ink-muted block">
                                Sello específico por nombre, titular y propósito ({scopedSeals.length}{' '}
                                disponible{scopedSeals.length === 1 ? '' : 's'})
                              </span>
                              <select
                                value={selectedElement.resourceId || ''}
                                onChange={(e) =>
                                  updateTemplateElement(selectedElement.elementId, {
                                    resourceId: e.target.value,
                                  })
                                }
                                className="w-full min-h-[36px] px-2.5 py-1 border border-hairline rounded-sm bg-canvas"
                              >
                                <option value="">Seleccione explícitamente un sello...</option>
                                {scopedSeals.map((seal) => (
                                  <option key={seal.sealId} value={seal.sealId}>
                                    {seal.label} — {seal.ownerName} — {seal.purpose} (
                                    {seal.validFrom || 'Actual'} → {seal.validUntil || 'Vigente'})
                                  </option>
                                ))}
                              </select>
                            </label>
                            {scopedSeals.length === 0 && (
                              <p className="text-[11px] text-amber-800">
                                {isAuthorityScope
                                  ? 'La autoridad emisora seleccionada no tiene sellos activos propios; cambia a {{sello_entidad_emisora}} o registra un sello para la autoridad.'
                                  : 'La entidad/institución emisora seleccionada no tiene sellos activos disponibles para estas categorías.'}
                              </p>
                            )}
                            {selectedSeal && (
                              <div
                                className={`p-2.5 rounded-sm border text-[11px] space-y-0.5 ${
                                  isSealCompatible
                                    ? 'bg-canvas border-hairline text-ink-secondary'
                                    : 'bg-red-50 border-red-300 text-red-900'
                                }`}
                              >
                                <div className="font-semibold text-navy-deep">
                                  {selectedSeal.label} · Propósito: {selectedSeal.purpose}
                                </div>
                                <div>Titular: {selectedSeal.ownerName}</div>
                                <div>
                                  Estado: <span className="font-mono">{selectedSeal.status}</span> ·
                                  Vigencia: {selectedSeal.validFrom || 'Desde registro'} →{' '}
                                  {selectedSeal.validUntil || 'Sin vencimiento'}
                                </div>
                                {selectedSeal.usageConditions && (
                                  <div>Condiciones: {selectedSeal.usageConditions}</div>
                                )}
                                {!isSealCompatible && (
                                  <div className="font-semibold">
                                    El sello elegido no corresponde al ámbito o titularidad vigente;
                                    selecciona un sello válido antes de emitir.
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      <div className="space-y-3 border-t border-hairline pt-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="font-semibold text-navy-deep">
                            Posición del elemento en la página
                          </div>
                          {selectedElement.locked ? (
                            <span className="text-[11px] font-semibold text-amber-800">
                              Posición bloqueada
                            </span>
                          ) : (
                            (activeElementAlignments.horizontal ||
                              activeElementAlignments.vertical) && (
                              <span className="text-[11px] font-medium text-sovereign-blue">
                                {[
                                  activeElementAlignments.horizontal === 'left'
                                    ? 'Izquierda'
                                    : activeElementAlignments.horizontal === 'center'
                                      ? 'Centro H'
                                      : activeElementAlignments.horizontal === 'right'
                                        ? 'Derecha'
                                        : '',
                                  activeElementAlignments.vertical === 'top'
                                    ? 'Arriba'
                                    : activeElementAlignments.vertical === 'middle'
                                      ? 'Centro V'
                                      : activeElementAlignments.vertical === 'bottom'
                                        ? 'Abajo'
                                        : '',
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
                              </span>
                            )
                          )}
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-[11px] font-semibold text-ink-muted block">
                            Alineación horizontal
                          </span>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                {
                                  value: 'left',
                                  label: 'Izquierda',
                                  Icon: AlignHorizontalJustifyStart,
                                },
                                {
                                  value: 'center',
                                  label: 'Centro',
                                  Icon: AlignHorizontalJustifyCenter,
                                },
                                {
                                  value: 'right',
                                  label: 'Derecha',
                                  Icon: AlignHorizontalJustifyEnd,
                                },
                              ] as const
                            ).map(({ value, label, Icon }) => {
                              const isActive =
                                activeElementAlignments.horizontal === value;
                              return (
                                <button
                                  key={value}
                                  type="button"
                                  disabled={Boolean(selectedElement.locked)}
                                  aria-pressed={isActive}
                                  onClick={() => handleAlignSelectedHorizontally(value)}
                                  className={`min-h-[34px] inline-flex items-center justify-center gap-1.5 px-2 py-1.5 border rounded-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                    isActive
                                      ? 'bg-sovereign-blue border-sovereign-blue text-white'
                                      : 'bg-canvas border-hairline text-navy-deep hover:bg-white'
                                  }`}
                                >
                                  <Icon className="w-3.5 h-3.5 shrink-0" />
                                  <span>{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-[11px] font-semibold text-ink-muted block">
                            Alineación vertical
                          </span>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(
                              [
                                {
                                  value: 'top',
                                  label: 'Arriba',
                                  Icon: AlignVerticalJustifyStart,
                                },
                                {
                                  value: 'middle',
                                  label: 'Centro',
                                  Icon: AlignVerticalJustifyCenter,
                                },
                                {
                                  value: 'bottom',
                                  label: 'Abajo',
                                  Icon: AlignVerticalJustifyEnd,
                                },
                              ] as const
                            ).map(({ value, label, Icon }) => {
                              const isActive =
                                activeElementAlignments.vertical === value;
                              return (
                                <button
                                  key={value}
                                  type="button"
                                  disabled={Boolean(selectedElement.locked)}
                                  aria-pressed={isActive}
                                  onClick={() => handleAlignSelectedVertically(value)}
                                  className={`min-h-[34px] inline-flex items-center justify-center gap-1.5 px-2 py-1.5 border rounded-sm font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                                    isActive
                                      ? 'bg-sovereign-blue border-sovereign-blue text-white'
                                      : 'bg-canvas border-hairline text-navy-deep hover:bg-white'
                                  }`}
                                >
                                  <Icon className="w-3.5 h-3.5 shrink-0" />
                                  <span>{label}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-2 bg-canvas border border-hairline rounded-sm p-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-navy-deep">
                              Desplazamiento fino
                            </span>
                            <div
                              className="inline-flex border border-hairline rounded-sm overflow-hidden bg-surface"
                              role="group"
                              aria-label="Precisión de desplazamiento"
                            >
                              {NUDGE_PRECISION_OPTIONS.map((stepOption, idx) => (
                                <button
                                  key={stepOption}
                                  type="button"
                                  aria-pressed={nudgeStep === stepOption}
                                  onClick={() => setNudgeStep(stepOption)}
                                  className={`px-2 py-1 text-[11px] font-mono font-semibold cursor-pointer ${
                                    idx > 0 ? 'border-l border-hairline' : ''
                                  } ${
                                    nudgeStep === stepOption
                                      ? 'bg-sovereign-blue text-white'
                                      : 'text-ink-muted hover:text-navy-deep'
                                  }`}
                                >
                                  {stepOption}%
                                </button>
                              ))}
                            </div>
                          </div>

                          <div className="grid grid-cols-4 gap-1.5">
                            {(
                              [
                                {
                                  dir: 'left',
                                  label: 'Izquierda',
                                  Icon: ArrowLeft,
                                },
                                {
                                  dir: 'up',
                                  label: 'Arriba',
                                  Icon: ArrowUp,
                                },
                                {
                                  dir: 'down',
                                  label: 'Abajo',
                                  Icon: ArrowDown,
                                },
                                {
                                  dir: 'right',
                                  label: 'Derecha',
                                  Icon: ArrowRight,
                                },
                              ] as const
                            ).map(({ dir, label, Icon }) => (
                              <button
                                key={dir}
                                type="button"
                                disabled={Boolean(selectedElement.locked)}
                                onClick={() => handleNudgeSelectedElement(dir)}
                                title={`Mover ${label.toLowerCase()} (${nudgeStep}%)`}
                                aria-label={`Mover ${label.toLowerCase()} ${nudgeStep}%`}
                                className="min-h-[34px] inline-flex items-center justify-center gap-1 px-2 py-1 border border-hairline rounded-sm bg-surface text-navy-deep font-semibold hover:bg-white cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                              >
                                <Icon className="w-3.5 h-3.5 shrink-0" />
                                <span className="sr-only sm:not-sr-only">{label}</span>
                              </button>
                            ))}
                          </div>

                          <p className="text-[10px] text-ink-muted">
                            {selectedElement.locked
                              ? 'Desbloquee el elemento para moverlo o alinearlo.'
                              : 'También puede usar las flechas del teclado con el elemento seleccionado.'}
                          </p>
                        </div>

                        <div className="border border-hairline rounded-sm bg-canvas">
                          <button
                            type="button"
                            aria-expanded={showAdvancedPositioning}
                            onClick={() =>
                              setShowAdvancedPositioning((prev) => !prev)
                            }
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-navy-deep hover:bg-white cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <Move className="w-3.5 h-3.5 text-sovereign-blue shrink-0" />
                              <span>Posicionamiento avanzado</span>
                            </span>
                            <span className="inline-flex items-center gap-2 text-[10px] font-mono text-ink-muted">
                              <span>
                                X {selectedElement.x}% · Y {selectedElement.y}% ·{' '}
                                {selectedElement.width}×{selectedElement.height}%
                              </span>
                              {showAdvancedPositioning ? (
                                <ChevronUp className="w-3.5 h-3.5 text-navy-deep" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5 text-navy-deep" />
                              )}
                            </span>
                          </button>

                          {showAdvancedPositioning && (
                            <div className="border-t border-hairline p-3 bg-surface space-y-2.5">
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                                <label className="space-y-1">
                                  <span className="text-[11px] font-medium text-ink-muted block">
                                    Posición X (%)
                                  </span>
                                  <input
                                    type="number"
                                    step={nudgeStep}
                                    min={0}
                                    max={selectedElementBounds.maxX}
                                    disabled={Boolean(selectedElement.locked)}
                                    value={
                                      focusedCoordField === 'x'
                                        ? coordDrafts.x
                                        : (selectedElement.x ?? 0)
                                    }
                                    onFocus={() => {
                                      setFocusedCoordField('x');
                                      setCoordDrafts((prev) => ({
                                        ...prev,
                                        x: String(selectedElement.x ?? 0),
                                      }));
                                    }}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      setCoordDrafts((prev) => ({ ...prev, x: raw }));
                                      if (raw.trim() === '' || raw.endsWith('.')) return;
                                      const parsed = Number(raw);
                                      if (!Number.isFinite(parsed)) return;
                                      updateTemplateElement(
                                        selectedElement.elementId,
                                        setManualElementCoordinate(
                                          selectedElement,
                                          'x',
                                          parsed,
                                        ),
                                      );
                                    }}
                                    onBlur={() => {
                                      setFocusedCoordField(null);
                                      const parsed = Number(coordDrafts.x);
                                      const finalCoords = setManualElementCoordinate(
                                        selectedElement,
                                        'x',
                                        Number.isFinite(parsed)
                                          ? parsed
                                          : (selectedElement.x ?? 0),
                                      );
                                      updateTemplateElement(
                                        selectedElement.elementId,
                                        finalCoords,
                                      );
                                      setCoordDrafts((prev) => ({
                                        ...prev,
                                        x: String(finalCoords.x),
                                      }));
                                    }}
                                    className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas font-mono disabled:opacity-50"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="text-[11px] font-medium text-ink-muted block">
                                    Posición Y (%)
                                  </span>
                                  <input
                                    type="number"
                                    step={nudgeStep}
                                    min={0}
                                    max={selectedElementBounds.maxY}
                                    disabled={Boolean(selectedElement.locked)}
                                    value={
                                      focusedCoordField === 'y'
                                        ? coordDrafts.y
                                        : (selectedElement.y ?? 0)
                                    }
                                    onFocus={() => {
                                      setFocusedCoordField('y');
                                      setCoordDrafts((prev) => ({
                                        ...prev,
                                        y: String(selectedElement.y ?? 0),
                                      }));
                                    }}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      setCoordDrafts((prev) => ({ ...prev, y: raw }));
                                      if (raw.trim() === '' || raw.endsWith('.')) return;
                                      const parsed = Number(raw);
                                      if (!Number.isFinite(parsed)) return;
                                      updateTemplateElement(
                                        selectedElement.elementId,
                                        setManualElementCoordinate(
                                          selectedElement,
                                          'y',
                                          parsed,
                                        ),
                                      );
                                    }}
                                    onBlur={() => {
                                      setFocusedCoordField(null);
                                      const parsed = Number(coordDrafts.y);
                                      const finalCoords = setManualElementCoordinate(
                                        selectedElement,
                                        'y',
                                        Number.isFinite(parsed)
                                          ? parsed
                                          : (selectedElement.y ?? 0),
                                      );
                                      updateTemplateElement(
                                        selectedElement.elementId,
                                        finalCoords,
                                      );
                                      setCoordDrafts((prev) => ({
                                        ...prev,
                                        y: String(finalCoords.y),
                                      }));
                                    }}
                                    className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas font-mono disabled:opacity-50"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="text-[11px] font-medium text-ink-muted block">
                                    Ancho (%)
                                  </span>
                                  <input
                                    type="number"
                                    step={0.5}
                                    min={4}
                                    max={100}
                                    disabled={Boolean(selectedElement.locked)}
                                    value={
                                      focusedCoordField === 'width'
                                        ? coordDrafts.width
                                        : (selectedElement.width ?? 20)
                                    }
                                    onFocus={() => {
                                      setFocusedCoordField('width');
                                      setCoordDrafts((prev) => ({
                                        ...prev,
                                        width: String(selectedElement.width ?? 20),
                                      }));
                                    }}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      setCoordDrafts((prev) => ({ ...prev, width: raw }));
                                      if (raw.trim() === '' || raw.endsWith('.')) return;
                                      const parsed = Number(raw);
                                      if (!Number.isFinite(parsed) || parsed < 4) return;
                                      updateTemplateElement(
                                        selectedElement.elementId,
                                        setElementDimensionWithinPage(
                                          selectedElement,
                                          'width',
                                          parsed,
                                        ),
                                      );
                                    }}
                                    onBlur={() => {
                                      setFocusedCoordField(null);
                                      const parsed = Number(coordDrafts.width);
                                      const finalPatch = setElementDimensionWithinPage(
                                        selectedElement,
                                        'width',
                                        Number.isFinite(parsed)
                                          ? parsed
                                          : selectedElement.width,
                                      );
                                      updateTemplateElement(
                                        selectedElement.elementId,
                                        finalPatch,
                                      );
                                      setCoordDrafts((prev) => ({
                                        ...prev,
                                        width: String(finalPatch.width),
                                      }));
                                    }}
                                    className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas font-mono disabled:opacity-50"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="text-[11px] font-medium text-ink-muted block">
                                    Alto (%)
                                  </span>
                                  <input
                                    type="number"
                                    step={0.5}
                                    min={3}
                                    max={100}
                                    disabled={Boolean(selectedElement.locked)}
                                    value={
                                      focusedCoordField === 'height'
                                        ? coordDrafts.height
                                        : (selectedElement.height ?? 10)
                                    }
                                    onFocus={() => {
                                      setFocusedCoordField('height');
                                      setCoordDrafts((prev) => ({
                                        ...prev,
                                        height: String(selectedElement.height ?? 10),
                                      }));
                                    }}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      setCoordDrafts((prev) => ({ ...prev, height: raw }));
                                      if (raw.trim() === '' || raw.endsWith('.')) return;
                                      const parsed = Number(raw);
                                      if (!Number.isFinite(parsed) || parsed < 3) return;
                                      updateTemplateElement(
                                        selectedElement.elementId,
                                        setElementDimensionWithinPage(
                                          selectedElement,
                                          'height',
                                          parsed,
                                        ),
                                      );
                                    }}
                                    onBlur={() => {
                                      setFocusedCoordField(null);
                                      const parsed = Number(coordDrafts.height);
                                      const finalPatch = setElementDimensionWithinPage(
                                        selectedElement,
                                        'height',
                                        Number.isFinite(parsed)
                                          ? parsed
                                          : selectedElement.height,
                                      );
                                      updateTemplateElement(
                                        selectedElement.elementId,
                                        finalPatch,
                                      );
                                      setCoordDrafts((prev) => ({
                                        ...prev,
                                        height: String(finalPatch.height),
                                      }));
                                    }}
                                    className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas font-mono disabled:opacity-50"
                                  />
                                </label>
                                <label className="space-y-1">
                                  <span className="text-[11px] font-medium text-ink-muted block">
                                    Capa Z
                                  </span>
                                  <input
                                    type="number"
                                    step={1}
                                    min={1}
                                    max={40}
                                    value={selectedElement.zIndex ?? 2}
                                    onChange={(e) =>
                                      updateTemplateElement(selectedElement.elementId, {
                                        zIndex: Math.max(
                                          1,
                                          Math.min(40, Number(e.target.value) || 1),
                                        ),
                                      })
                                    }
                                    className="w-full min-h-[34px] px-2 py-1 border border-hairline rounded-sm bg-canvas font-mono"
                                  />
                                </label>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <div className="bg-surface border border-hairline rounded-sm p-4 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep flex items-center justify-between border-b border-hairline pb-2">
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="w-4 h-4 text-sovereign-blue" />
                      3. Capas de «{activePage.label}»
                    </span>
                    <span className="text-[11px] font-normal text-ink-muted">
                      {activePage.elements.length} elemento(s)
                    </span>
                  </div>

                  {activePage.elements.length === 0 ? (
                    <p className="text-xs text-ink-muted py-2">
                      Esta página no contiene elementos aún. Agregue un bloque arriba.
                    </p>
                  ) : (
                    <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                      {[...activePage.elements]
                        .sort((a, b) => (b.zIndex ?? 1) - (a.zIndex ?? 1))
                        .map((el) => {
                          const active = el.elementId === selectedElementId;
                          return (
                            <div
                              key={el.elementId}
                              className={`flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-sm border text-xs ${
                                active
                                  ? 'bg-sovereign-blue/10 border-sovereign-blue text-navy-deep'
                                  : 'bg-canvas border-hairline text-navy-deep'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => setSelectedElementId(el.elementId)}
                                className="flex-1 min-w-0 text-left truncate cursor-pointer"
                              >
                                <span className="font-mono text-[10px] text-ink-muted mr-1.5">
                                  Z{el.zIndex ?? 2}
                                </span>
                                <span className="font-semibold">{el.label}</span>
                              </button>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => handleShiftElementLayer(el.elementId, 1)}
                                  className="p-1 border border-hairline rounded-sm bg-surface hover:bg-white cursor-pointer"
                                  title="Subir capa"
                                >
                                  <ArrowUp className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleShiftElementLayer(el.elementId, -1)
                                  }
                                  className="p-1 border border-hairline rounded-sm bg-surface hover:bg-white cursor-pointer"
                                  title="Bajar capa"
                                >
                                  <ArrowDown className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateTemplateElement(el.elementId, {
                                      locked: !el.locked,
                                    })
                                  }
                                  className="p-1 border border-hairline rounded-sm bg-surface hover:bg-white cursor-pointer"
                                  title={el.locked ? 'Desbloquear' : 'Bloquear'}
                                >
                                  {el.locked ? (
                                    <Lock className="w-3 h-3 text-amber-700" />
                                  ) : (
                                    <Unlock className="w-3 h-3 text-ink-muted" />
                                  )}
                                </button>
                              </div>
                            </div>
                          );
                        })}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
