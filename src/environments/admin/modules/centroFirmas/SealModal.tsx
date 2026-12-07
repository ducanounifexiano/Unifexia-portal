import React, { useEffect, useState } from 'react';
import { AlertTriangle, Crop } from 'lucide-react';
import {
  cleanUploadedGraphicToTransparentPng,
  DEFAULT_CLEAN_OPTIONS,
  DEFAULT_CROP_RECT,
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
  InstitutionalSealRecord,
  IssuingActorRecord,
  IssuingResourceStatus,
} from '../../../../types/portal';

const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;

interface SealModalProps {
  isOpen: boolean;
  editingSeal?: InstitutionalSealRecord | null;
  preselectedActorId?: string;
  actors: IssuingActorRecord[];
  saving: boolean;
  onClose: () => void;
  onCreate: (payload: {
    ownerActor: IssuingActorRecord;
    label: string;
    purpose: string;
    description: string;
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
    seal: InstitutionalSealRecord;
    ownerActor: IssuingActorRecord;
    label: string;
    purpose: string;
    description: string;
    status: IssuingResourceStatus;
    validFrom: string;
    validUntil: string;
    usageConditions: string;
    allowedDocumentCategories: DocumentCategory[];
    ownerTransferReason: string;
    reason: string;
    replacementGraphic: {
      transparentPngBlob: Blob;
      imageDataUrl: string;
      originalFile: File | null;
    } | null;
  }) => Promise<void>;
}

export function SealModal({
  isOpen,
  editingSeal,
  preselectedActorId,
  actors,
  saving,
  onClose,
  onCreate,
  onUpdate,
}: SealModalProps) {
  const isEditing = Boolean(editingSeal);

  const [ownerActorId, setOwnerActorId] = useState('');
  const [ownerTransferReason, setOwnerTransferReason] = useState('');
  const [label, setLabel] = useState('');
  const [purpose, setPurpose] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<IssuingResourceStatus>('active');
  const [validFrom, setValidFrom] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [conditions, setConditions] = useState('');
  const [allowedCategories, setAllowedCategories] = useState<DocumentCategory[]>([]);
  const [editReason, setEditReason] = useState('');

  const [replaceGraphic, setReplaceGraphic] = useState(false);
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

  useEffect(() => {
    if (!isOpen) return;
    setLocalError(null);
    if (editingSeal) {
      setOwnerActorId(editingSeal.ownerActorId);
      setOwnerTransferReason('');
      setLabel(editingSeal.label);
      setPurpose(editingSeal.purpose);
      setDescription(editingSeal.description || '');
      setStatus(editingSeal.status);
      setValidFrom(editingSeal.validFrom || '');
      setValidUntil(editingSeal.validUntil || '');
      setConditions(editingSeal.usageConditions || '');
      setAllowedCategories(editingSeal.allowedDocumentCategories || []);
      setEditReason('');
      setReplaceGraphic(false);
      setOrigFile(null);
      setOrigDataUrl(
        editingSeal.imageDataUrl ||
          editingSeal.transparentPngUrl ||
          editingSeal.originalFileUrl ||
          '',
      );
      setRemoveBg(false);
      setThreshold(DEFAULT_CLEAN_OPTIONS.threshold);
      setFeather(DEFAULT_CLEAN_OPTIONS.feather);
      setContrast(1);
      setCropRect({ ...DEFAULT_CROP_RECT });
      setCleanedPreview(null);
    } else {
      const defaultActor =
        preselectedActorId ||
        actors.find((a) => a.status === 'active')?.actorId ||
        actors[0]?.actorId ||
        '';
      setOwnerActorId(defaultActor);
      setOwnerTransferReason('');
      setLabel('');
      setPurpose('');
      setDescription('');
      setStatus('active');
      setValidFrom(new Date().toISOString().slice(0, 10));
      setValidUntil('');
      setConditions('');
      setAllowedCategories([]);
      setEditReason('');
      setReplaceGraphic(true);
      setOrigFile(null);
      setOrigDataUrl('');
      setRemoveBg(true);
      setThreshold(DEFAULT_CLEAN_OPTIONS.threshold);
      setFeather(DEFAULT_CLEAN_OPTIONS.feather);
      setContrast(DEFAULT_CLEAN_OPTIONS.contrast);
      setCropRect({ ...DEFAULT_CROP_RECT });
      setCleanedPreview(null);
    }
  }, [isOpen, editingSeal, preselectedActorId, actors]);

  useEffect(() => {
    if (!isOpen || (!replaceGraphic && isEditing) || !origDataUrl) return;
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
  }, [isOpen, isEditing, replaceGraphic, origDataUrl, removeBg, threshold, feather, contrast, cropRect]);

  if (!isOpen) return null;

  const ownerChanged = isEditing && editingSeal && ownerActorId !== editingSeal.ownerActorId;
  const selectedOwner = actors.find((a) => a.actorId === ownerActorId);
  const todayISO = new Date().toISOString().slice(0, 10);

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setLocalError(null);
    const file = e.target.files?.[0];
    if (!file) return;
    if (!ALLOWED_IMAGE_MIMES.has(file.type)) {
      setLocalError('Formato inválido. Use únicamente imágenes PNG, JPG o WebP.');
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setLocalError('El archivo supera el tamaño máximo de 8 MB.');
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
      setLocalError('Seleccione la entidad o autoridad titular del sello.');
      return;
    }
    if (label.trim().length < 2 || purpose.trim().length < 2) {
      setLocalError('Indique nombre identificativo y propósito oficial (mínimo 2 caracteres).');
      return;
    }
    if (validFrom && validUntil && validFrom > validUntil) {
      setLocalError('La fecha de término de vigencia no puede ser anterior al inicio.');
      return;
    }
    if (status === 'active') {
      if (editingSeal?.status === 'revoked') {
        setLocalError('Un sello revocado definitivamente no puede reactivarse.');
        return;
      }
      if (validUntil && validUntil < todayISO) {
        setLocalError(
          `No puede activar un sello con vigencia vencida (${validUntil}). Amplíe la vigencia o conserve el estado vencido.`,
        );
        return;
      }
      if (selectedOwner.status !== 'active') {
        setLocalError(
          `El emisor titular "${selectedOwner.name}" tiene estado "${RESOURCE_STATUS_LABELS[selectedOwner.status] || selectedOwner.status}". Active primero al emisor o registre el sello como deshabilitado.`,
        );
        return;
      }
    }

    if (!isEditing) {
      if (!cleanedPreview || !cleanedPreview.hasContent) {
        setLocalError('Suba una imagen válida del sello institucional antes de registrar.');
        return;
      }
      await onCreate({
        ownerActor: selectedOwner,
        label: label.trim(),
        purpose: purpose.trim(),
        description: description.trim(),
        transparentPngBlob: cleanedPreview.blob,
        imageDataUrl: cleanedPreview.dataUrl,
        originalFile: origFile,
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
        'La reasignación de titularidad requiere una justificación explícita (mínimo 5 caracteres).',
      );
      return;
    }
    if (replaceGraphic && (!cleanedPreview || !cleanedPreview.hasContent)) {
      setLocalError('Complete el ajuste o reemplazo gráfico del sello antes de guardar.');
      return;
    }

    await onUpdate({
      seal: editingSeal!,
      ownerActor: selectedOwner,
      label: label.trim(),
      purpose: purpose.trim(),
      description: description.trim(),
      status,
      validFrom,
      validUntil,
      usageConditions: conditions.trim(),
      allowedDocumentCategories: allowedCategories,
      ownerTransferReason: ownerTransferReason.trim(),
      reason: editReason.trim() || 'Actualización administrativa del sello institucional.',
      replacementGraphic:
        replaceGraphic && cleanedPreview
          ? {
              transparentPngBlob: cleanedPreview.blob,
              imageDataUrl: cleanedPreview.dataUrl,
              originalFile: origFile,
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
                ? `Edición individual de sello · ${editingSeal?.sealId}`
                : 'Custodia visual de sellos institucionales (sin límite por emisor)'}
            </div>
            <h3 className="font-serif text-lg text-navy-deep">
              {isEditing
                ? `Editar sello: ${editingSeal?.label}`
                : 'Registrar sello institucional'}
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
              <span className="font-semibold text-navy-deep block">Emisor titular *</span>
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
                Nombre o denominación del sello *
              </span>
              <input
                type="text"
                required
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="Ej. Sello Mayor de Registro Civil"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              />
            </label>
          </div>

          {ownerChanged && (
            <div className="bg-amber-50 border border-amber-300 rounded-sm p-3.5 space-y-2">
              <div className="text-xs font-semibold text-amber-950">
                Reasignación explícita de titularidad del sello
              </div>
              <p className="text-[11px] text-amber-900">
                Este sello pertenece actualmente a «{editingSeal?.ownerName}». Indique la razón
                institucional para reasignarlo sin alterar documentos previamente emitidos.
              </p>
              <input
                type="text"
                required
                value={ownerTransferReason}
                onChange={(e) => setOwnerTransferReason(e.target.value)}
                placeholder="Justificación del cambio de titular (mínimo 5 caracteres)..."
                className="w-full min-h-[38px] px-3 py-1.5 text-xs border border-amber-300 rounded-sm bg-white"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-navy-deep block">
                Propósito o ámbito de uso *
              </span>
              <input
                type="text"
                required
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Ej. Apostilla diplomática / Uso general"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              />
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-navy-deep block">Descripción</span>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Detalle funcional o alcance institucional"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              />
            </label>
          </div>

          {isEditing && !replaceGraphic && (
            <div className="bg-canvas border border-hairline rounded-sm p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-navy-deep">
                  Imagen de sello actual conservada (v{editingSeal?.currentVersionNumber || 1})
                </span>
                <button
                  type="button"
                  onClick={() => setReplaceGraphic(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white cursor-pointer"
                >
                  <Crop className="w-3.5 h-3.5" />
                  Sustituir o recortar imagen del sello
                </button>
              </div>
              <div className="h-28 bg-white bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%),linear-gradient(-45deg,#f1f5f9_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f1f5f9_75%),linear-gradient(-45deg,transparent_75%,#f1f5f9_75%)] bg-[length:14px_14px] bg-[position:0_0,0_7px,7px_-7px,-7px_0] border border-hairline rounded-sm flex items-center justify-center p-2">
                <img
                  src={
                    editingSeal?.imageDataUrl ||
                    editingSeal?.transparentPngUrl ||
                    editingSeal?.originalFileUrl
                  }
                  alt={editingSeal?.label || 'Sello actual'}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
            </div>
          )}

          {(!isEditing || replaceGraphic) && (
            <div className="space-y-3">
              {isEditing && (
                <div className="bg-sky-50 border border-sky-300 text-sky-950 text-[11px] px-3 py-2 rounded-sm">
                  Al sustituir el gráfico, la versión anterior se conservará en el archivo de
                  versiones del sello y los documentos emitidos mantendrán su imagen congelada.
                </div>
              )}
              <div className="bg-canvas border border-hairline rounded-sm p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-navy-deep">
                    {isEditing
                      ? 'Subir archivo nuevo (PNG / JPG / WebP, máx. 8 MB)'
                      : 'Archivo del sello institucional (PNG / JPG / WebP, máx. 8 MB)'}
                  </span>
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
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={handleUploadFile}
                  className="block w-full text-xs text-ink-muted"
                />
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
                previewHeightClass="h-28"
              />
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
                <option value="active">Activo</option>
                <option value="disabled">Deshabilitado</option>
                <option value="suspended">Suspendido</option>
                <option value="revoked">Revocado</option>
                <option value="expired">Vencido</option>
                <option value="archived">Archivado</option>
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
              Categorías documentales habilitadas (vacío = todas)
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
              placeholder="Ej. Requiere doble validación en resoluciones externas"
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
                placeholder="Motivo breve de la actualización"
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
                  ? 'Guardar cambios de sello'
                  : 'Guardar sello institucional'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
