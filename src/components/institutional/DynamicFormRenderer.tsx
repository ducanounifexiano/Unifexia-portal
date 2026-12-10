import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eraser, PenTool, Upload } from 'lucide-react';
import {
  COUNTRY_CATALOG,
  NATIONALITY_CATALOG,
} from '../../lib/catalogs/countriesAndNationalities';
import {
  fetchAuthorizedMediaResponse,
  isPortalMediaUrl,
  resolvePortalMediaRequestUrl,
  uploadProtectedFile,
} from '../../lib/firebase/storage';
import type { DynamicFormField, DynamicFormSection } from '../../types/portal';

export function isDynamicFieldVisible(
  field: DynamicFormField,
  values: Record<string, string | boolean>,
): boolean {
  const cond = field.showIf;
  if (!cond || !cond.fieldKey) return true;
  const raw = values[cond.fieldKey];
  const strVal =
    typeof raw === 'boolean' ? (raw ? 'true' : '') : String(raw ?? '').trim();
  const target = (cond.value ?? '').trim();

  switch (cond.operator) {
    case 'equals':
      return strVal.toLowerCase() === target.toLowerCase();
    case 'not_equals':
      return strVal.toLowerCase() !== target.toLowerCase();
    case 'contains':
      return strVal.toLowerCase().includes(target.toLowerCase());
    case 'not_empty':
      return strVal.length > 0;
    default:
      return true;
  }
}

export function validateDynamicFormValues(
  fields: DynamicFormField[],
  values: Record<string, string | boolean>,
): string | null {
  for (const field of fields) {
    if (!isDynamicFieldVisible(field, values)) continue;
    const raw = values[field.variableKey];

    if (field.type === 'checkbox') {
      if (field.required && raw !== true) {
        return `Debe aceptar o marcar la casilla obligatoria "${field.label}".`;
      }
      continue;
    }

    const strVal = typeof raw === 'string' ? raw.trim() : String(raw ?? '').trim();
    if (field.required && !strVal) {
      return `El campo obligatorio "${field.label}" debe completarse.`;
    }
    if (!strVal) continue;

    if (field.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(strVal)) {
      return `El campo "${field.label}" debe contener un correo electrónico válido.`;
    }
    if (field.type === 'phone' && !/^[+0-9()\s-]{6,24}$/.test(strVal)) {
      return `El campo "${field.label}" debe contener un número telefónico válido.`;
    }
    if (field.type === 'number') {
      const num = Number(strVal);
      if (Number.isNaN(num)) {
        return `El campo "${field.label}" debe ser numérico.`;
      }
      if (typeof field.min === 'number' && num < field.min) {
        return `El valor de "${field.label}" no puede ser menor que ${field.min}.`;
      }
      if (typeof field.max === 'number' && num > field.max) {
        return `El valor de "${field.label}" no puede ser mayor que ${field.max}.`;
      }
    } else if (field.type !== 'handwritten_signature') {
      if (typeof field.minLength === 'number' && strVal.length < field.minLength) {
        return `"${field.label}" requiere al menos ${field.minLength} caracteres.`;
      }
      if (typeof field.maxLength === 'number' && strVal.length > field.maxLength) {
        return `"${field.label}" no puede exceder ${field.maxLength} caracteres.`;
      }
      if (field.pattern) {
        try {
          const rx = new RegExp(field.pattern);
          if (!rx.test(strVal)) {
            return `El formato ingresado en "${field.label}" no cumple el patrón esperado.`;
          }
        } catch {
          // Ignorar regex inválido heredado
        }
      }
    }
  }
  return null;
}

interface SignaturePadInputProps {
  value: string;
  onChange: (dataUrl: string) => void;
  disabled?: boolean;
}

function HandwrittenSignaturePad({ value, onChange, disabled }: SignaturePadInputProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (!value) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    } else if (value.startsWith('data:image/')) {
      const img = new Image();
      img.onload = () => {
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      };
      img.src = value;
    }
  }, [value]);

  const getPt = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) * canvas.width) / Math.max(1, rect.width),
      y: ((e.clientY - rect.top) * canvas.height) / Math.max(1, rect.height),
    };
  };

  const handleDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPt(e);
    ctx.strokeStyle = '#0c2340';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
  };

  const handleMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || disabled) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getPt(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const handleUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    const canvas = canvasRef.current;
    if (!canvas) return;
    onChange(canvas.toDataURL('image/png'));
  };

  const handleClear = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    onChange('');
  };

  return (
    <div className="space-y-1.5">
      <div className="border border-hairline rounded-sm bg-white overflow-hidden">
        <canvas
          ref={canvasRef}
          width={420}
          height={130}
          onPointerDown={handleDown}
          onPointerMove={handleMove}
          onPointerUp={handleUp}
          onPointerCancel={handleUp}
          className="w-full h-[110px] touch-none cursor-crosshair block"
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
        <span className="inline-flex items-center gap-1">
          <PenTool className="w-3 h-3 text-sovereign-blue" />
          Firma gráfica manuscrita no criptográfica (trazo libre)
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={handleClear}
          className="inline-flex items-center gap-1 px-2 py-1 border border-hairline rounded-sm bg-surface hover:bg-canvas text-navy-deep cursor-pointer"
        >
          <Eraser className="w-3 h-3" />
          Limpiar trazo
        </button>
      </div>
    </div>
  );
}

interface DynamicFormRendererProps {
  fields: DynamicFormField[];
  sections?: DynamicFormSection[];
  values: Record<string, string | boolean>;
  onChange: (nextValues: Record<string, string | boolean>) => void;
  uploadFolder?: string;
  disabled?: boolean;
  compact?: boolean;
}

export function DynamicFormRenderer({
  fields,
  sections = [],
  values,
  onChange,
  uploadFolder,
  disabled = false,
  compact = false,
}: DynamicFormRendererProps) {
  const [uploadingKey, setUploadingKey] = useState<string>('');
  const [uploadError, setUploadError] = useState<string>('');

  const setFieldValue = (key: string, val: string | boolean) => {
    onChange({
      ...values,
      [key]: val,
    });
  };

  const handleFileUpload = async (
    field: DynamicFormField,
    file: File | null,
  ) => {
    if (!file || !uploadFolder) return;
    setUploadingKey(field.variableKey);
    setUploadError('');
    try {
      const res = await uploadProtectedFile(uploadFolder, file);
      setFieldValue(field.variableKey, res.downloadUrl);
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'No se pudo cargar el archivo adjunto.',
      );
    } finally {
      setUploadingKey('');
    }
  };

  const orderedSections = useMemo(
    () => [...sections].sort((a, b) => a.orderIndex - b.orderIndex),
    [sections],
  );

  const orderedFields = useMemo(
    () =>
      [...fields].sort(
        (a, b) => (a.orderIndex ?? 0) - (b.orderIndex ?? 0),
      ),
    [fields],
  );

  const groupedBlocks = useMemo(() => {
    if (orderedSections.length === 0) {
      return [{ section: null as DynamicFormSection | null, items: orderedFields }];
    }
    const sectionIds = new Set(orderedSections.map((s) => s.sectionId));
    const blocks = orderedSections.map((sec) => ({
      section: sec as DynamicFormSection | null,
      items: orderedFields.filter((f) => f.sectionId === sec.sectionId),
    }));
    const ungrouped = orderedFields.filter(
      (f) => !f.sectionId || !sectionIds.has(f.sectionId),
    );
    if (ungrouped.length > 0) {
      blocks.push({ section: null, items: ungrouped });
    }
    return blocks.filter((b) => b.items.length > 0);
  }, [orderedSections, orderedFields]);

  const renderFieldControl = (field: DynamicFormField) => {
    const val = values[field.variableKey];
    const strVal = typeof val === 'string' ? val : String(val ?? '');
    const controlHeight = compact ? 'min-h-[36px] text-xs' : 'min-h-[40px] text-sm';

    switch (field.type) {
      case 'checkbox':
        return (
          <label className="flex items-start gap-2.5 text-xs text-ink pt-1 cursor-pointer">
            <input
              type="checkbox"
              disabled={disabled}
              checked={Boolean(val)}
              onChange={(e) => setFieldValue(field.variableKey, e.target.checked)}
              className="mt-0.5"
            />
            <span>
              <span className="font-semibold text-navy-deep">
                {field.label} {field.required ? '*' : ''}
              </span>
              {field.helpText && (
                <span className="block text-[11px] text-ink-muted mt-0.5">
                  {field.helpText}
                </span>
              )}
            </span>
          </label>
        );

      case 'long_text':
        return (
          <textarea
            rows={compact ? 2 : 3}
            disabled={disabled}
            required={field.required}
            minLength={field.minLength}
            maxLength={field.maxLength}
            value={strVal}
            onChange={(e) => setFieldValue(field.variableKey, e.target.value)}
            placeholder={field.placeholder || ''}
            className="w-full px-3 py-2 border border-hairline rounded-sm bg-canvas text-xs sm:text-sm"
          />
        );

      case 'select':
        return (
          <select
            disabled={disabled}
            required={field.required}
            value={strVal}
            onChange={(e) => setFieldValue(field.variableKey, e.target.value)}
            className={`w-full px-3 py-2 border border-hairline rounded-sm bg-canvas ${controlHeight}`}
          >
            <option value="">Seleccione una opción...</option>
            {(field.options || []).map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        );

      case 'multi_select': {
        const selectedItems = strVal
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        return (
          <div className="border border-hairline rounded-sm bg-canvas p-2.5 space-y-1.5">
            {(field.options || []).length === 0 ? (
              <span className="text-[11px] text-ink-muted">
                Sin opciones configuradas.
              </span>
            ) : (
              (field.options || []).map((opt) => {
                const checked = selectedItems.includes(opt);
                return (
                  <label
                    key={opt}
                    className="flex items-center gap-2 text-xs text-ink cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      disabled={disabled}
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? selectedItems.filter((item) => item !== opt)
                          : [...selectedItems, opt];
                        setFieldValue(field.variableKey, next.join(', '));
                      }}
                    />
                    <span>{opt}</span>
                  </label>
                );
              })
            )}
          </div>
        );
      }

      case 'radio':
        return (
          <div className="space-y-1.5 pt-1">
            {(field.options || []).map((opt) => (
              <label
                key={opt}
                className="flex items-center gap-2 text-xs text-ink cursor-pointer"
              >
                <input
                  type="radio"
                  name={field.fieldId}
                  disabled={disabled}
                  checked={strVal === opt}
                  onChange={() => setFieldValue(field.variableKey, opt)}
                />
                <span>{opt}</span>
              </label>
            ))}
          </div>
        );

      case 'country_list':
        return (
          <select
            disabled={disabled}
            required={field.required}
            value={strVal}
            onChange={(e) => setFieldValue(field.variableKey, e.target.value)}
            className={`w-full px-3 py-2 border border-hairline rounded-sm bg-canvas ${controlHeight}`}
          >
            <option value="">Seleccione un país...</option>
            {COUNTRY_CATALOG.map((country) => (
              <option key={country.code} value={country.name}>
                {country.name}
              </option>
            ))}
          </select>
        );

      case 'nationality_list':
        return (
          <select
            disabled={disabled}
            required={field.required}
            value={strVal}
            onChange={(e) => setFieldValue(field.variableKey, e.target.value)}
            className={`w-full px-3 py-2 border border-hairline rounded-sm bg-canvas ${controlHeight}`}
          >
            <option value="">Seleccione una nacionalidad...</option>
            {NATIONALITY_CATALOG.map((nat) => (
              <option key={nat} value={nat}>
                {nat}
              </option>
            ))}
          </select>
        );

      case 'handwritten_signature':
        return (
          <HandwrittenSignaturePad
            value={strVal}
            disabled={disabled}
            onChange={(dataUrl) => setFieldValue(field.variableKey, dataUrl)}
          />
        );

      case 'file':
      case 'photo':
        return (
          <div className="space-y-2">
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                disabled={disabled}
                required={field.required}
                value={strVal}
                onChange={(e) => setFieldValue(field.variableKey, e.target.value)}
                placeholder={field.placeholder || 'Enlace HTTPS o adjunte archivo'}
                className={`flex-1 min-w-0 px-3 py-2 border border-hairline rounded-sm bg-canvas ${controlHeight}`}
              />
              {uploadFolder && (
                <label className="inline-flex items-center justify-center gap-1.5 px-3 py-2 border border-hairline rounded-sm bg-surface text-xs font-medium text-navy-deep hover:bg-canvas cursor-pointer shrink-0">
                  <Upload className="w-3.5 h-3.5" />
                  <span>
                    {uploadingKey === field.variableKey ? 'Subiendo...' : 'Subir'}
                  </span>
                  <input
                    type="file"
                    accept={field.type === 'photo' ? 'image/*' : '.pdf,image/*'}
                    disabled={disabled || uploadingKey === field.variableKey}
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      e.currentTarget.value = '';
                      void handleFileUpload(field, file);
                    }}
                  />
                </label>
              )}
            </div>
            {field.type === 'photo' && /^https?:\/\//i.test(strVal) && (
              <img
                src={resolvePortalMediaRequestUrl(strVal)}
                alt={field.label}
                onLoad={(e) => {
                  const src = e.currentTarget.src;
                  if (src.startsWith('blob:')) {
                    URL.revokeObjectURL(src);
                  }
                }}
                onError={(e) => {
                  const img = e.currentTarget;
                  if (img.dataset.retried === '1' || !isPortalMediaUrl(strVal)) return;
                  img.dataset.retried = '1';
                  void fetchAuthorizedMediaResponse(strVal)
                    .then((res) => (res.ok ? res.blob() : null))
                    .then((blob) => {
                      if (blob) {
                        img.src = URL.createObjectURL(blob);
                      }
                    })
                    .catch(() => {});
                }}
                className="h-16 w-16 object-cover border border-hairline rounded-sm"
              />
            )}
          </div>
        );

      case 'date':
      case 'number':
      case 'email':
      case 'phone':
        return (
          <input
            type={
              field.type === 'date'
                ? 'date'
                : field.type === 'number'
                  ? 'number'
                  : field.type === 'email'
                    ? 'email'
                    : 'tel'
            }
            disabled={disabled}
            required={field.required}
            min={field.type === 'number' ? field.min : undefined}
            max={field.type === 'number' ? field.max : undefined}
            value={strVal}
            onChange={(e) => setFieldValue(field.variableKey, e.target.value)}
            placeholder={field.placeholder || ''}
            className={`w-full px-3 py-2 border border-hairline rounded-sm bg-canvas ${controlHeight}`}
          />
        );

      default:
        return (
          <input
            type="text"
            disabled={disabled}
            required={field.required}
            minLength={field.minLength}
            maxLength={field.maxLength}
            pattern={field.pattern || undefined}
            value={strVal}
            onChange={(e) => setFieldValue(field.variableKey, e.target.value)}
            placeholder={field.placeholder || ''}
            className={`w-full px-3 py-2 border border-hairline rounded-sm bg-canvas ${controlHeight}`}
          />
        );
    }
  };

  if (orderedFields.length === 0) {
    return (
      <div className="border border-dashed border-hairline rounded-sm p-4 text-xs text-ink-muted">
        Este formulario no tiene campos adicionales configurados.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {uploadError && (
        <div className="border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900 rounded-sm">
          {uploadError}
        </div>
      )}

      {groupedBlocks.map((block, bIdx) => {
        const visibleItems = block.items.filter((f) =>
          isDynamicFieldVisible(f, values),
        );
        if (visibleItems.length === 0) return null;
        return (
          <div
            key={block.section?.sectionId || `ungrouped_${bIdx}`}
            className={
              block.section
                ? 'border border-hairline rounded-sm bg-surface p-4 space-y-3'
                : 'space-y-3'
            }
          >
            {block.section && (
              <div className="border-b border-hairline pb-2">
                <h5 className="font-serif text-sm font-semibold text-navy-deep">
                  {block.section.title}
                </h5>
                {block.section.description && (
                  <p className="text-[11px] text-ink-muted mt-0.5">
                    {block.section.description}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-3">
              {visibleItems.map((field) => (
                <div key={field.fieldId} className="space-y-1 text-xs">
                  {field.type !== 'checkbox' && (
                    <label className="font-semibold text-navy-deep block">
                      {field.label} {field.required ? '*' : ''}
                    </label>
                  )}
                  {renderFieldControl(field)}
                  {field.type !== 'checkbox' && field.helpText && (
                    <p className="text-[11px] text-ink-muted">{field.helpText}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
