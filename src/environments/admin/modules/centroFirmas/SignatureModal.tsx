import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Crop,
  Eraser,
  Eye,
  PenTool,
  Redo2,
  RotateCcw,
  Upload,
} from 'lucide-react';
import {
  cleanUploadedGraphicToTransparentPng,
  DEFAULT_CLEAN_OPTIONS,
  DEFAULT_CROP_RECT,
  exportTrimmedCanvasPng,
  readFileAsDataUrl,
  type NormalizedCropRect,
} from '../../../../lib/documentUtils/signatureCanvas';
import {
  formatDocumentCategoryLabel,
  OFFICIAL_DOCUMENT_CATEGORIES,
} from '../../../../lib/documentLabels';
import { RESOURCE_STATUS_LABELS } from '../../../../lib/firebase/services/centroFirmasService';
import { GraphicEditorControls } from './GraphicEditorControls';
import type {
  DocumentCategory,
  GraphicSignatureRecord,
  IssuingActorRecord,
  IssuingResourceStatus,
} from '../../../../types/portal';

type CaptureMode = 'draw' | 'upload';

interface DrawnStroke {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>;
}

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

interface SignatureModalProps {
  isOpen: boolean;
  editingSignature?: GraphicSignatureRecord | null;
  preselectedActorId?: string;
  actors: IssuingActorRecord[];
  saving: boolean;
  onClose: () => void;
  onCreate: (payload: {
    ownerActor: IssuingActorRecord;
    label: string;
    description: string;
    captureMethod: 'drawn_canvas' | 'uploaded_cleaned';
    transparentPngBlob: Blob;
    imageDataUrl: string;
    originalFile: File | null;
    status: IssuingResourceStatus;
    validFrom: string;
    validUntil: string;
    usageConditions: string;
    allowedDocumentCategories: DocumentCategory[];
  }) => Promise<void>;
  onUpdate: (payload: {
    signature: GraphicSignatureRecord;
    ownerActor: IssuingActorRecord;
    label: string;
    description: string;
    status: IssuingResourceStatus;
    validFrom: string;
    validUntil: string;
    usageConditions: string;
    allowedDocumentCategories: DocumentCategory[];
    ownerTransferReason: string;
    reason: string;
    replacementGraphic: {
      captureMethod: 'drawn_canvas' | 'uploaded_cleaned';
      transparentPngBlob: Blob;
      imageDataUrl: string;
      originalFile: File | null;
    } | null;
  }) => Promise<void>;
}

export function SignatureModal({
  isOpen,
  editingSignature,
  preselectedActorId,
  actors,
  saving,
  onClose,
  onCreate,
  onUpdate,
}: SignatureModalProps) {
  const isEditing = Boolean(editingSignature);

  const [ownerActorId, setOwnerActorId] = useState('');
  const [ownerTransferReason, setOwnerTransferReason] = useState('');
  const [label, setLabel] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<IssuingResourceStatus>('active');
  const [validFrom, setValidFrom] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [conditions, setConditions] = useState('');
  const [allowedCategories, setAllowedCategories] = useState<DocumentCategory[]>([]);
  const [editReason, setEditReason] = useState('');

  const [replaceGraphic, setReplaceGraphic] = useState(false);
  const [mode, setMode] = useState<CaptureMode>('draw');
  const [inkColor, setInkColor] = useState<'#0f172a' | '#0c2340' | '#1e3a8a'>('#0c2340');
  const [strokeWidth, setStrokeWidth] = useState(3);
  const [autoTrimCanvas, setAutoTrimCanvas] = useState(true);
  const [showDrawPreview, setShowDrawPreview] = useState(true);
  const [undoCount, setUndoCount] = useState(0);
  const [redoCount, setRedoCount] = useState(0);

  const [origFile, setOrigFile] = useState<File | null>(null);
  const [origDataUrl, setOrigDataUrl] = useState('');
  const [removeBg, setRemoveBg] = useState(true);
  const [threshold, setThreshold] = useState(DEFAULT_CLEAN_OPTIONS.threshold);
  const [feather, setFeather] = useState(DEFAULT_CLEAN_OPTIONS.feather);
  const [contrast, setContrast] = useState(DEFAULT_CLEAN_OPTIONS.contrast);
  const [cropRect, setCropRect] = useState<NormalizedCropRect>({ ...DEFAULT_CROP_RECT });
  const [cleanedPreview, setCleanedPreview] = useState<{
    dataUrl: string;
    blob: Blob;
    hasContent: boolean;
  } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isDrawingRef = useRef(false);
  const strokesRef = useRef<DrawnStroke[]>([]);
  const redoStackRef = useRef<DrawnStroke[]>([]);
  const currentStrokeRef = useRef<DrawnStroke | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLocalError(null);
    setUndoCount(0);
    setRedoCount(0);
    setAutoTrimCanvas(true);
    setShowDrawPreview(true);
    if (editingSignature) {
      setOwnerActorId(editingSignature.ownerActorId);
      setOwnerTransferReason('');
      setLabel(editingSignature.label);
      setDescription(editingSignature.description || '');
      setStatus(editingSignature.status);
      setValidFrom(editingSignature.validFrom || '');
      setValidUntil(editingSignature.validUntil || '');
      setConditions(editingSignature.usageConditions || '');
      setAllowedCategories(editingSignature.allowedDocumentCategories || []);
      setEditReason('');
      setReplaceGraphic(false);
      setMode('upload');
      setOrigFile(null);
      setOrigDataUrl(
        editingSignature.imageDataUrl ||
          editingSignature.transparentPngUrl ||
          editingSignature.originalFileUrl ||
          '',
      );
      setRemoveBg(false);
      setThreshold(DEFAULT_CLEAN_OPTIONS.threshold);
      setFeather(DEFAULT_CLEAN_OPTIONS.feather);
      setContrast(1);
      setCropRect({ ...DEFAULT_CROP_RECT });
      setCleanedPreview(null);
      strokesRef.current = [];
      redoStackRef.current = [];
      currentStrokeRef.current = null;
    } else {
      const defaultActor =
        preselectedActorId ||
        actors.find((a) => a.status === 'active')?.actorId ||
        actors[0]?.actorId ||
        '';
      setOwnerActorId(defaultActor);
      setOwnerTransferReason('');
      setLabel('');
      setDescription('');
      setStatus('active');
      setValidFrom(new Date().toISOString().slice(0, 10));
      setValidUntil('');
      setConditions('');
      setAllowedCategories([]);
      setEditReason('');
      setReplaceGraphic(true);
      setMode('draw');
      setOrigFile(null);
      setOrigDataUrl('');
      setRemoveBg(true);
      setThreshold(DEFAULT_CLEAN_OPTIONS.threshold);
      setFeather(DEFAULT_CLEAN_OPTIONS.feather);
      setContrast(DEFAULT_CLEAN_OPTIONS.contrast);
      setCropRect({ ...DEFAULT_CROP_RECT });
      setCleanedPreview(null);
      strokesRef.current = [];
      redoStackRef.current = [];
      currentStrokeRef.current = null;
    }
  }, [isOpen, editingSignature, preselectedActorId, actors]);

  useEffect(() => {
    if (!isOpen || (!replaceGraphic && isEditing) || mode !== 'upload' || !origDataUrl) {
      return;
    }
    let active = true;
    cleanUploadedGraphicToTransparentPng(
      origDataUrl,
      {
        threshold,
        feather,
        contrast,
        cropRect,
      },
      removeBg,
    )
      .then((res) => {
        if (active) {
          setCleanedPreview({
            dataUrl: res.dataUrl,
            blob: res.blob,
            hasContent: res.hasContent,
          });
        }
      })
      .catch(() => {
        if (active) setCleanedPreview(null);
      });
    return () => {
      active = false;
    };
  }, [isOpen, isEditing, replaceGraphic, mode, origDataUrl, removeBg, threshold, feather, contrast, cropRect]);

  const redrawCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const drawList = [...strokesRef.current];
    if (currentStrokeRef.current) drawList.push(currentStrokeRef.current);

    for (const stroke of drawList) {
      if (stroke.points.length === 0) continue;
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
      if (stroke.points.length === 1) {
        ctx.lineTo(stroke.points[0].x + 0.1, stroke.points[0].y + 0.1);
      } else {
        for (let i = 1; i < stroke.points.length; i++) {
          ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
        }
      }
      ctx.stroke();
    }
  }, []);

  const refreshCanvasExport = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (strokesRef.current.length === 0) {
      setCleanedPreview(null);
      return;
    }
    if (autoTrimCanvas) {
      const res = await exportTrimmedCanvasPng(canvas);
      setCleanedPreview({
        dataUrl: res.dataUrl,
        blob: res.blob,
        hasContent: res.hasContent,
      });
    } else {
      const dataUrl = canvas.toDataURL('image/png');
      const blob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => {
          if (b) resolve(b);
          else reject(new Error('No se pudo exportar PNG transparente.'));
        }, 'image/png');
      });
      setCleanedPreview({
        dataUrl,
        blob,
        hasContent: strokesRef.current.length > 0,
      });
    }
  }, [autoTrimCanvas]);

  useEffect(() => {
    if (mode === 'draw' && strokesRef.current.length > 0) {
      void refreshCanvasExport();
    }
  }, [autoTrimCanvas, mode, refreshCanvasExport]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / Math.max(1, rect.width),
      y: ((e.clientY - rect.top) * canvas.height) / Math.max(1, rect.height),
    };
  };

  if (!isOpen) return null;

  const ownerChanged =
    isEditing && editingSignature && ownerActorId !== editingSignature.ownerActorId;
  const selectedOwner = actors.find((a) => a.actorId === ownerActorId);
  const todayISO = new Date().toISOString().slice(0, 10);

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_IMAGE_MIMES.has(file.type)) {
      setLocalError('Formato inválido. Use únicamente archivos PNG, JPG o WebP.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setLocalError('El archivo supera el límite de 8 MB.');
      return;
    }
    setOrigFile(file);
    setRemoveBg(true);
    setContrast(DEFAULT_CLEAN_OPTIONS.contrast);
    setCropRect({ ...DEFAULT_CROP_RECT });
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setOrigDataUrl(dataUrl);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'No se pudo leer la imagen.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!selectedOwner) {
      setLocalError('Seleccione la autoridad o entidad titular de la firma.');
      return;
    }
    if (label.trim().length < 2) {
      setLocalError('Asigne una etiqueta descriptiva de al menos 2 caracteres.');
      return;
    }
    if (validFrom && validUntil && validFrom > validUntil) {
      setLocalError('La fecha de término de vigencia no puede ser anterior al inicio.');
      return;
    }
    if (status === 'active') {
      if (editingSignature?.status === 'revoked') {
        setLocalError('Una firma revocada definitivamente no puede reactivarse.');
        return;
      }
      if (validUntil && validUntil < todayISO) {
        setLocalError(
          `No puede activar una firma con vigencia vencida (${validUntil}). Amplíe la fecha o conserve estado vencido.`,
        );
        return;
      }
      if (selectedOwner.status !== 'active') {
        setLocalError(
          `El emisor titular "${selectedOwner.name}" tiene estado "${RESOURCE_STATUS_LABELS[selectedOwner.status] || selectedOwner.status}". Active primero al emisor o registre la firma como deshabilitada.`,
        );
        return;
      }
    }

    if (!isEditing) {
      if (!cleanedPreview || !cleanedPreview.hasContent) {
        setLocalError('Dibuje o suba una firma gráfica válida antes de registrar.');
        return;
      }
      await onCreate({
        ownerActor: selectedOwner,
        label: label.trim(),
        description: description.trim(),
        captureMethod: mode === 'draw' ? 'drawn_canvas' : 'uploaded_cleaned',
        transparentPngBlob: cleanedPreview.blob,
        imageDataUrl: cleanedPreview.dataUrl,
        originalFile: mode === 'upload' ? origFile : null,
        status,
        validFrom,
        validUntil,
        usageConditions: conditions.trim(),
        allowedDocumentCategories: allowedCategories,
      });
      return;
    }

    if (ownerChanged && ownerTransferReason.trim().length < 5) {
      setLocalError(
        'La reasignación de titularidad requiere una justificación explícita de al menos 5 caracteres.',
      );
      return;
    }
    if (replaceGraphic && (!cleanedPreview || !cleanedPreview.hasContent)) {
      setLocalError('Complete el nuevo trazo o ajuste de imagen antes de guardar.');
      return;
    }

    await onUpdate({
      signature: editingSignature!,
      ownerActor: selectedOwner,
      label: label.trim(),
      description: description.trim(),
      status,
      validFrom,
      validUntil,
      usageConditions: conditions.trim(),
      allowedDocumentCategories: allowedCategories,
      ownerTransferReason: ownerTransferReason.trim(),
      reason: editReason.trim() || 'Actualización administrativa de firma gráfica.',
      replacementGraphic:
        replaceGraphic && cleanedPreview
          ? {
              captureMethod: mode === 'draw' ? 'drawn_canvas' : 'uploaded_cleaned',
              transparentPngBlob: cleanedPreview.blob,
              imageDataUrl: cleanedPreview.dataUrl,
              originalFile: mode === 'upload' ? origFile : null,
            }
          : null,
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-navy-deep/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-surface border border-hairline rounded-sm max-w-3xl w-full p-5 sm:p-6 space-y-5 my-8">
        <div className="flex items-start justify-between gap-4 border-b border-hairline pb-3">
          <div>
            <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
              {isEditing
                ? `Edición individual de firma · ${editingSignature?.signatureId}`
                : 'Firma manuscrita / gráfica digital (PNG transparente, no criptográfica)'}
            </div>
            <h3 className="font-serif text-lg text-navy-deep">
              {isEditing
                ? `Editar firma: ${editingSignature?.label}`
                : 'Registrar firma gráfica oficial'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-semibold text-ink-muted hover:text-navy-deep px-2 py-1 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        {localError && (
          <div className="bg-red-50 border border-red-300 text-red-900 text-xs px-3 py-2 rounded-sm flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{localError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-navy-deep block">
                Emisor titular *
              </span>
              <select
                required
                value={ownerActorId}
                onChange={(e) => setOwnerActorId(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              >
                <option value="">Seleccionar titular...</option>
                {actors
                  .filter((a) => a.status !== 'archived' || a.actorId === ownerActorId)
                  .map((a) => (
                    <option key={a.actorId} value={a.actorId}>
                      {a.name} ({a.code})
                    </option>
                  ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-navy-deep block">
                Nombre o etiqueta identificativa *
              </span>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Ej. Firma oficial de Cancillería 2026"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              />
            </label>
          </div>

          {ownerChanged && (
            <div className="bg-amber-50 border border-amber-300 rounded-sm p-3.5 space-y-2">
              <div className="text-xs font-semibold text-amber-950">
                Reasignación explícita de titularidad detectada
              </div>
              <p className="text-[11px] text-amber-900">
                Esta firma pertenece actualmente a «{editingSignature?.ownerName}». El sistema
                exige justificación documentada para transferir su titularidad y conservará el
                snapshot original en los documentos ya emitidos.
              </p>
              <input
                type="text"
                required
                value={ownerTransferReason}
                onChange={(e) => setOwnerTransferReason(e.target.value)}
                placeholder="Justificación administrativa del traspaso (mínimo 5 caracteres)..."
                className="w-full min-h-[38px] px-3 py-1.5 text-xs border border-amber-300 rounded-sm bg-white"
              />
            </div>
          )}

          <label className="space-y-1 text-xs block">
            <span className="font-semibold text-navy-deep block">
              Descripción o alcance opcional
            </span>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ej. Firma para actos solemnes, certificaciones y resoluciones"
              className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
            />
          </label>

          {isEditing && !replaceGraphic && (
            <div className="bg-canvas border border-hairline rounded-sm p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-navy-deep">
                  Imagen gráfica actual conservada (v{editingSignature?.currentVersionNumber || 1})
                </span>
                <button
                  type="button"
                  onClick={() => setReplaceGraphic(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white cursor-pointer"
                >
                  <Crop className="w-3.5 h-3.5" />
                  Sustituir, dibujar nueva o recortar imagen
                </button>
              </div>
              <div className="h-24 bg-white bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%),linear-gradient(-45deg,#f1f5f9_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f1f5f9_75%),linear-gradient(-45deg,transparent_75%,#f1f5f9_75%)] bg-[length:14px_14px] bg-[position:0_0,0_7px,7px_-7px,-7px_0] border border-hairline rounded-sm flex items-center justify-center p-2">
                <img
                  src={
                    editingSignature?.imageDataUrl ||
                    editingSignature?.transparentPngUrl ||
                    editingSignature?.originalFileUrl
                  }
                  alt={editingSignature?.label || 'Firma actual'}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            </div>
          )}

          {(!isEditing || replaceGraphic) && (
            <div className="space-y-3">
              {isEditing && (
                <div className="bg-sky-50 border border-sky-300 text-sky-950 text-[11px] px-3 py-2 rounded-sm">
                  Al guardar una nueva imagen gráfica, la versión anterior se conservará
                  íntegramente en el archivo histórico de versiones y en los documentos previos.
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setMode('draw')}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-sm cursor-pointer ${
                      mode === 'draw'
                        ? 'bg-sovereign-blue text-white'
                        : 'bg-canvas border border-hairline text-navy-deep'
                    }`}
                  >
                    <PenTool className="w-3.5 h-3.5" />
                    Dibujar firma
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('upload')}
                    className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-sm cursor-pointer ${
                      mode === 'upload'
                        ? 'bg-sovereign-blue text-white'
                        : 'bg-canvas border border-hairline text-navy-deep'
                    }`}
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Subir imagen, recortar y limpiar fondo
                  </button>
                </div>

                {isEditing && (
                  <button
                    type="button"
                    onClick={() => {
                      setReplaceGraphic(false);
                      setCleanedPreview(null);
                    }}
                    className="text-xs font-semibold text-ink-muted hover:text-navy-deep cursor-pointer"
                  >
                    Mantener imagen anterior
                  </button>
                )}
              </div>

              {mode === 'draw' ? (
                <div className="bg-canvas border border-hairline rounded-sm p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-navy-deep">Tinta:</span>
                      {(
                        [
                          { color: '#0c2340', label: 'Azul institucional' },
                          { color: '#0f172a', label: 'Negro archivo' },
                          { color: '#1e3a8a', label: 'Tinta cobalto' },
                        ] as const
                      ).map((c) => (
                        <button
                          key={c.color}
                          type="button"
                          onClick={() => setInkColor(c.color)}
                          className={`px-2.5 py-1 rounded-sm border text-[11px] cursor-pointer ${
                            inkColor === c.color
                              ? 'border-sovereign-blue bg-white font-semibold'
                              : 'border-hairline bg-surface'
                          }`}
                        >
                          {c.label}
                        </button>
                      ))}
                      <label className="inline-flex items-center gap-1.5 ml-2">
                        <span>Grosor:</span>
                        <input
                          type="range"
                          min={2}
                          max={6}
                          value={strokeWidth}
                          onChange={(e) => setStrokeWidth(Number(e.target.value))}
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        disabled={undoCount === 0}
                        onClick={() => {
                          const removed = strokesRef.current.pop();
                          if (removed) {
                            redoStackRef.current.push(removed);
                            setUndoCount(strokesRef.current.length);
                            setRedoCount(redoStackRef.current.length);
                            redrawCanvas();
                            void refreshCanvasExport();
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] border border-hairline bg-surface rounded-sm cursor-pointer disabled:opacity-45"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Deshacer
                      </button>
                      <button
                        type="button"
                        disabled={redoCount === 0}
                        onClick={() => {
                          const restored = redoStackRef.current.pop();
                          if (restored) {
                            strokesRef.current.push(restored);
                            setUndoCount(strokesRef.current.length);
                            setRedoCount(redoStackRef.current.length);
                            redrawCanvas();
                            void refreshCanvasExport();
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] border border-hairline bg-surface rounded-sm cursor-pointer disabled:opacity-45"
                      >
                        <Redo2 className="w-3 h-3" />
                        Repetir
                      </button>
                      <button
                        type="button"
                        onClick={() => setAutoTrimCanvas((prev) => !prev)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] border rounded-sm cursor-pointer ${
                          autoTrimCanvas
                            ? 'border-sovereign-blue bg-white font-semibold text-navy-deep'
                            : 'border-hairline bg-surface text-ink-muted'
                        }`}
                      >
                        <Crop className="w-3 h-3" />
                        {autoTrimCanvas ? 'Recortar: Activo' : 'Recortar: Desactivado'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDrawPreview((prev) => !prev)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] border rounded-sm cursor-pointer ${
                          showDrawPreview
                            ? 'border-sovereign-blue bg-white font-semibold text-navy-deep'
                            : 'border-hairline bg-surface text-ink-muted'
                        }`}
                      >
                        <Eye className="w-3 h-3" />
                        Vista previa
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          strokesRef.current = [];
                          redoStackRef.current = [];
                          currentStrokeRef.current = null;
                          setUndoCount(0);
                          setRedoCount(0);
                          redrawCanvas();
                          setCleanedPreview(null);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] border border-hairline bg-surface rounded-sm text-red-800 cursor-pointer"
                      >
                        <Eraser className="w-3 h-3" />
                        Limpiar
                      </button>
                    </div>
                  </div>

                  <canvas
                    ref={canvasRef}
                    width={640}
                    height={220}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      isDrawingRef.current = true;
                      currentStrokeRef.current = {
                        color: inkColor,
                        width: strokeWidth,
                        points: [getCanvasPoint(e)],
                      };
                      redrawCanvas();
                    }}
                    onPointerMove={(e) => {
                      if (!isDrawingRef.current || !currentStrokeRef.current) return;
                      currentStrokeRef.current.points.push(getCanvasPoint(e));
                      redrawCanvas();
                    }}
                    onPointerUp={() => {
                      if (!isDrawingRef.current) return;
                      isDrawingRef.current = false;
                      if (currentStrokeRef.current) {
                        strokesRef.current.push(currentStrokeRef.current);
                        redoStackRef.current = [];
                        currentStrokeRef.current = null;
                        setUndoCount(strokesRef.current.length);
                        setRedoCount(0);
                      }
                      redrawCanvas();
                      void refreshCanvasExport();
                    }}
                    onPointerCancel={() => {
                      isDrawingRef.current = false;
                    }}
                    className="w-full h-44 bg-white border border-hairline rounded-sm touch-none cursor-crosshair"
                  />

                  {showDrawPreview && cleanedPreview?.hasContent && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-navy-deep">
                        Vista previa en PNG transparente final (firma gráfica, no criptográfica):
                      </div>
                      <div className="h-20 bg-white bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%),linear-gradient(-45deg,#f1f5f9_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f1f5f9_75%),linear-gradient(-45deg,transparent_75%,#f1f5f9_75%)] bg-[length:14px_14px] bg-[position:0_0,0_7px,7px_-7px,-7px_0] border border-hairline rounded-sm flex items-center justify-center p-2">
                        <img
                          src={cleanedPreview.dataUrl}
                          alt="Vista previa PNG transparente"
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                    </div>
                  )}

                  <div className="text-[11px] text-ink-muted">
                    {cleanedPreview?.hasContent
                      ? 'Trazo listo para exportación en PNG transparente.'
                      : 'Dibuje su firma dentro del lienzo blanco superior.'}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="bg-canvas border border-hairline rounded-sm p-4 space-y-2 text-xs">
                    <label className="block">
                      <span className="font-semibold text-navy-deep block mb-1">
                        {isEditing
                          ? 'Subir archivo nuevo (o ajustar recorte sobre la imagen cargada)'
                          : 'Subir imagen de firma manuscrita (PNG / JPG / WebP, máx. 8 MB)'}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleUploadFile}
                        className="block w-full text-xs text-ink-muted"
                      />
                    </label>
                  </div>

                  <GraphicEditorControls
                    sourceDataUrl={origDataUrl}
                    previewDataUrl={cleanedPreview?.dataUrl || null}
                    removeBg={removeBg}
                    onRemoveBgChange={setRemoveBg}
                    threshold={threshold}
                    onThresholdChange={setThreshold}
                    feather={feather}
                    onFeatherChange={setFeather}
                    contrast={contrast}
                    onContrastChange={setContrast}
                    cropRect={cropRect}
                    onCropRectChange={setCropRect}
                    previewHeightClass="h-24"
                  />
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-navy-deep block">Estado</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as IssuingResourceStatus)}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              >
                <option value="active">Activa</option>
                <option value="disabled">Deshabilitada</option>
                <option value="suspended">Suspendida</option>
                <option value="revoked">Revocada</option>
                <option value="expired">Vencida</option>
                <option value="archived">Archivada</option>
              </select>
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-navy-deep block">Vigencia desde</span>
              <input
                type="date"
                value={validFrom}
                onChange={(e) => setValidFrom(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              />
            </label>
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-navy-deep block">
                Vigencia hasta (opcional)
              </span>
              <input
                type="date"
                value={validUntil}
                onChange={(e) => setValidUntil(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-navy-deep block">
              Categorías documentales permitidas (vacío = todas)
            </span>
            <div className="flex flex-wrap gap-1.5">
              {OFFICIAL_DOCUMENT_CATEGORIES.map((cat) => {
                const checked = allowedCategories.includes(cat.value);
                return (
                  <button
                    key={cat.value}
                    type="button"
                    onClick={() =>
                      setAllowedCategories((prev) =>
                        checked ? prev.filter((c) => c !== cat.value) : [...prev, cat.value],
                      )
                    }
                    className={`px-2.5 py-1 text-[11px] rounded-sm border cursor-pointer ${
                      checked
                        ? 'bg-sovereign-blue text-white border-sovereign-blue'
                        : 'bg-canvas border-hairline text-navy-deep'
                    }`}
                  >
                    {formatDocumentCategoryLabel(cat.value)}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="space-y-1 text-xs block">
            <span className="font-semibold text-navy-deep block">Condiciones de uso</span>
            <input
              type="text"
              value={conditions}
              onChange={(e) => setConditions(e.target.value)}
              placeholder="Ej. Uso exclusivo para decretos o actas de cancillería"
              className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
            />
          </label>

          {isEditing && (
            <label className="space-y-1 text-xs block">
              <span className="font-semibold text-navy-deep block">
                Nota de auditoría de cambios
              </span>
              <input
                type="text"
                value={editReason}
                onChange={(e) => setEditReason(e.target.value)}
                placeholder="Motivo breve de la modificación o sustitución gráfica"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              />
            </label>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-hairline">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-navy-deep cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] px-5 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep disabled:opacity-60 cursor-pointer"
            >
              {saving
                ? 'Validando y guardando...'
                : isEditing
                  ? 'Guardar cambios de firma'
                  : 'Guardar firma gráfica'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
