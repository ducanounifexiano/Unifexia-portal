import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  FolderPlus,
  Monitor,
  Plus,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { generateSafeId } from '../../lib/validation/schemas';
import type {
  DynamicFormField,
  DynamicFormFieldCondition,
  DynamicFormFieldType,
  DynamicFormSection,
} from '../../types/portal';
import { DynamicFormRenderer } from './DynamicFormRenderer';

interface DynamicFormBuilderProps {
  fields: DynamicFormField[];
  onChange: (nextFields: DynamicFormField[]) => void;
  sections?: DynamicFormSection[];
  onChangeSections?: (nextSections: DynamicFormSection[]) => void;
  title?: string;
  helperText?: string;
  variableHintPrefix?: string;
}

const FIELD_TYPE_LABELS: Record<DynamicFormFieldType, string> = {
  short_text: 'Texto corto',
  text: 'Texto estándar',
  long_text: 'Párrafo / texto largo',
  number: 'Número',
  date: 'Fecha',
  email: 'Correo electrónico',
  phone: 'Teléfono',
  address: 'Dirección postal',
  select: 'Lista desplegable (Select)',
  multi_select: 'Selección múltiple',
  radio: 'Opción única (Radio)',
  checkbox: 'Casilla de verificación (Checkbox)',
  country_list: 'Lista oficial de países',
  nationality_list: 'Lista oficial de nacionalidades',
  file: 'Archivo / enlace de respaldo',
  photo: 'Fotografía / imagen',
  handwritten_signature: 'Firma gráfica manuscrita (no criptográfica)',
};

const FIELD_TYPE_ORDER: DynamicFormFieldType[] = [
  'short_text',
  'text',
  'long_text',
  'number',
  'date',
  'email',
  'phone',
  'address',
  'select',
  'multi_select',
  'radio',
  'checkbox',
  'country_list',
  'nationality_list',
  'file',
  'photo',
  'handwritten_signature',
];

function requiresOptionsList(type: DynamicFormFieldType): boolean {
  return type === 'select' || type === 'multi_select' || type === 'radio';
}

function normalizeVariableKey(raw: string): string {
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '');
  if (!cleaned || cleaned === 'firma_digital') {
    return cleaned === 'firma_digital' ? 'firma_grafica_solicitante' : 'campo_personalizado';
  }
  return cleaned;
}

export function DynamicFormBuilder({
  fields,
  onChange,
  sections = [],
  onChangeSections,
  title = 'Constructor de campos del formulario',
  helperText = 'Defina secciones, campos, validaciones, condicionales y claves {{variable}} utilizables en las plantillas.',
  variableHintPrefix = 'campo_',
}: DynamicFormBuilderProps) {
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<DynamicFormFieldType>('short_text');
  const [newRequired, setNewRequired] = useState(true);
  const [newPlaceholder, setNewPlaceholder] = useState('');
  const [newHelpText, setNewHelpText] = useState('');
  const [newOptionsText, setNewOptionsText] = useState('');
  const [newSectionId, setNewSectionId] = useState('');

  // Secciones
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newSectionDesc, setNewSectionDesc] = useState('');

  // Vista previa del formulario (Escritorio / Móvil)
  const [showPreview, setShowPreview] = useState(false);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [previewValues, setPreviewValues] = useState<Record<string, string | boolean>>({});

  const [expandedFieldId, setExpandedFieldId] = useState<string>('');
  const [keyGuardNotice, setKeyGuardNotice] = useState<string>('');

  const handleAddSection = () => {
    if (!onChangeSections || !newSectionTitle.trim()) return;
    const cleanDesc = newSectionDesc.trim();
    const nextSec: DynamicFormSection = {
      sectionId: generateSafeId('sec'),
      title: newSectionTitle.trim(),
      ...(cleanDesc ? { description: cleanDesc } : {}),
      orderIndex: sections.length,
    };
    onChangeSections([...sections, nextSec]);
    setNewSectionTitle('');
    setNewSectionDesc('');
  };

  const removeSection = (sectionId: string) => {
    if (!onChangeSections) return;
    onChangeSections(
      sections
        .filter((s) => s.sectionId !== sectionId)
        .map((s, idx) => ({ ...s, orderIndex: idx })),
    );
    onChange(
      fields.map((f) => {
        if (f.sectionId !== sectionId) return f;
        const copy = { ...f };
        delete copy.sectionId;
        return copy;
      }),
    );
  };

  const handleAddField = () => {
    const label = newLabel.trim();
    if (!label) return;
    setKeyGuardNotice('');
    let rawKey = normalizeVariableKey(label);
    if (rawKey === 'firma_digital') {
      rawKey = 'firma_grafica_solicitante';
    }
    const baseKey = rawKey.startsWith(variableHintPrefix)
      ? rawKey
      : `${variableHintPrefix}${rawKey}`;

    const existingKeys = new Set(fields.map((f) => f.variableKey));
    let variableKey = baseKey;
    let suffix = 2;
    while (existingKeys.has(variableKey)) {
      variableKey = `${baseKey}_${suffix++}`;
    }

    const options = requiresOptionsList(newType)
      ? newOptionsText
          .split(',')
          .map((o) => o.trim())
          .filter(Boolean)
      : undefined;

    const cleanPlaceholder = newPlaceholder.trim();
    const cleanHelpText = newHelpText.trim();
    const entry: DynamicFormField = {
      fieldId: generateSafeId('fld'),
      label,
      variableKey,
      type: newType,
      required: newRequired,
      ...(cleanPlaceholder ? { placeholder: cleanPlaceholder } : {}),
      ...(cleanHelpText ? { helpText: cleanHelpText } : {}),
      ...(newSectionId ? { sectionId: newSectionId } : {}),
      orderIndex: fields.length,
      ...(options && options.length > 0 ? { options } : {}),
    };

    onChange([...fields, entry]);
    setNewLabel('');
    setNewPlaceholder('');
    setNewHelpText('');
    setNewOptionsText('');
  };

  const moveField = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    const copy = [...fields];
    const [removed] = copy.splice(index, 1);
    copy.splice(target, 0, removed);
    onChange(copy.map((f, idx) => ({ ...f, orderIndex: idx })));
  };

  const updateField = (index: number, patch: Partial<DynamicFormField>) => {
    const copy = [...fields];
    const nextField: DynamicFormField = { ...copy[index] };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) {
        delete nextField[k as keyof DynamicFormField];
      } else {
        (nextField as unknown as Record<string, unknown>)[k] = v;
      }
    }
    copy[index] = nextField;
    onChange(copy);
  };

  const removeField = (index: number) => {
    onChange(
      fields
        .filter((_, i) => i !== index)
        .map((f, idx) => ({ ...f, orderIndex: idx })),
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h4 className="font-serif text-base font-semibold text-ink">{title}</h4>
          <p className="text-xs text-ink-muted mt-0.5">{helperText}</p>
        </div>
        <button
          type="button"
          onClick={() => setShowPreview((v) => !v)}
          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline rounded-[4px] bg-canvas text-navy-deep hover:bg-surface cursor-pointer"
        >
          <Eye className="w-3.5 h-3.5 text-sovereign-blue" />
          <span>{showPreview ? 'Ocultar vista previa' : 'Vista previa del formulario'}</span>
        </button>
      </div>

      {keyGuardNotice && (
        <div className="border border-amber-300 bg-amber-50 text-amber-950 px-3 py-2 text-xs rounded-[4px]">
          {keyGuardNotice}
        </div>
      )}

      {/* Vista previa interactiva (Escritorio / Móvil) */}
      {showPreview && (
        <div className="border border-sovereign-blue/30 bg-surface-muted p-4 rounded-[4px] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2.5">
            <div className="text-xs font-semibold text-navy-deep">
              Vista previa interactiva del formulario (prueba de flujo y condicionales)
            </div>
            <div className="inline-flex border border-hairline rounded-[4px] overflow-hidden bg-surface">
              <button
                type="button"
                onClick={() => setPreviewViewport('desktop')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs cursor-pointer ${
                  previewViewport === 'desktop'
                    ? 'bg-sovereign-blue text-white font-semibold'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                Escritorio
              </button>
              <button
                type="button"
                onClick={() => setPreviewViewport('mobile')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs cursor-pointer ${
                  previewViewport === 'mobile'
                    ? 'bg-sovereign-blue text-white font-semibold'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                Móvil (375px)
              </button>
            </div>
          </div>

          <div
            className={`mx-auto bg-surface border border-hairline rounded-[4px] p-4 shadow-sm transition-all ${
              previewViewport === 'mobile' ? 'max-w-[375px]' : 'w-full'
            }`}
          >
            <DynamicFormRenderer
              fields={fields}
              sections={sections}
              values={previewValues}
              onChange={setPreviewValues}
            />
          </div>
        </div>
      )}

      {/* Gestor de secciones del formulario (si el padre pasa onChangeSections) */}
      {onChangeSections && (
        <div className="border border-hairline bg-surface-muted p-3.5 rounded-[4px] space-y-2.5">
          <div className="text-xs font-semibold uppercase tracking-wider text-ink flex items-center gap-1.5">
            <FolderPlus className="w-3.5 h-3.5 text-sovereign-blue" />
            <span>Secciones del formulario ({sections.length})</span>
          </div>
          {sections.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {sections.map((sec, sIdx) => (
                <div
                  key={sec.sectionId}
                  className="inline-flex items-center gap-2 border border-hairline bg-surface px-2.5 py-1.5 rounded-[4px] text-xs"
                >
                  <span className="font-mono text-gold">S{sIdx + 1}</span>
                  <span className="font-medium text-ink">{sec.title}</span>
                  <button
                    type="button"
                    onClick={() => removeSection(sec.sectionId)}
                    className="text-red-700 hover:underline cursor-pointer"
                    title="Eliminar sección"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            <input
              type="text"
              value={newSectionTitle}
              onChange={(e) => setNewSectionTitle(e.target.value)}
              placeholder="Título de sección (ej. Datos del solicitante)"
              className="sm:col-span-2 border border-hairline bg-surface px-2.5 py-1.5 text-xs rounded-[4px]"
            />
            <input
              type="text"
              value={newSectionDesc}
              onChange={(e) => setNewSectionDesc(e.target.value)}
              placeholder="Descripción breve (opcional)"
              className="sm:col-span-2 border border-hairline bg-surface px-2.5 py-1.5 text-xs rounded-[4px]"
            />
            <button
              type="button"
              disabled={!newSectionTitle.trim()}
              onClick={handleAddSection}
              className="inline-flex items-center justify-center gap-1 border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-navy-deep hover:bg-canvas rounded-[4px] disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3 h-3" />
              Añadir sección
            </button>
          </div>
        </div>
      )}

      {/* Lista de campos configurados */}
      {fields.length === 0 ? (
        <div className="border border-dashed border-hairline bg-surface-muted p-4 text-xs text-ink-muted">
          Aún no hay campos personalizados configurados. Añada el primer campo debajo.
        </div>
      ) : (
        <div className="space-y-2.5">
          {fields.map((field, index) => {
            const isExpanded = expandedFieldId === field.fieldId;
            return (
              <div
                key={field.fieldId}
                className="border border-hairline bg-surface p-3.5 space-y-2.5 rounded-[4px]"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <span className="font-mono text-gold">#{index + 1}</span>
                      <span>·</span>
                      <span>{FIELD_TYPE_LABELS[field.type] || field.type}</span>
                      <span>·</span>
                      <span className="font-mono">{`{{${field.variableKey}}}`}</span>
                      <span>·</span>
                      <span>{field.required ? 'Obligatorio' : 'Opcional'}</span>
                      {field.showIf?.fieldKey && (
                        <>
                          <span>·</span>
                          <span className="text-sovereign-blue font-medium">
                            Condicional ({field.showIf.fieldKey})
                          </span>
                        </>
                      )}
                    </div>
                    <p className="text-sm font-semibold text-ink mt-0.5 break-words">
                      {field.label}
                    </p>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedFieldId(isExpanded ? '' : field.fieldId)
                      }
                      className="px-2.5 py-1.5 border border-hairline rounded-[4px] text-[11px] font-medium text-navy-deep hover:bg-canvas cursor-pointer"
                    >
                      {isExpanded ? 'Cerrar opciones' : 'Validaciones / Regla'}
                    </button>
                    <button
                      type="button"
                      onClick={() => moveField(index, -1)}
                      disabled={index === 0}
                      title="Subir"
                      className="p-2 border border-hairline rounded-[4px] text-ink-muted hover:text-ink disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveField(index, 1)}
                      disabled={index === fields.length - 1}
                      title="Bajar"
                      className="p-2 border border-hairline rounded-[4px] text-ink-muted hover:text-ink disabled:opacity-40 cursor-pointer"
                    >
                      <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeField(index)}
                      title="Eliminar campo"
                      className="p-2 border border-red-200 rounded-[4px] text-red-700 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                  <div>
                    <label className="block text-[11px] font-medium text-ink-muted mb-1">
                      Etiqueta
                    </label>
                    <input
                      type="text"
                      value={field.label}
                      onChange={(e) => updateField(index, { label: e.target.value })}
                      className="w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink rounded-[4px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-ink-muted mb-1">
                      Clave de variable
                    </label>
                    <input
                      type="text"
                      value={field.variableKey}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw.toLowerCase().includes('firma_digital')) {
                          setKeyGuardNotice(
                            'Clave bloqueada: "firma_digital" está prohibida porque las firmas capturadas aquí son gráficas y no criptográficas.',
                          );
                        }
                        updateField(index, {
                          variableKey: normalizeVariableKey(raw),
                        });
                      }}
                      className="w-full border border-hairline bg-canvas px-2.5 py-1.5 font-mono text-xs text-ink rounded-[4px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-ink-muted mb-1">
                      Tipo
                    </label>
                    <select
                      value={field.type}
                      onChange={(e) =>
                        updateField(index, {
                          type: e.target.value as DynamicFormFieldType,
                        })
                      }
                      className="w-full border border-hairline bg-canvas px-2 py-1.5 text-xs text-ink rounded-[4px]"
                    >
                      {FIELD_TYPE_ORDER.map((t) => (
                        <option key={t} value={t}>
                          {FIELD_TYPE_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <label className="inline-flex items-center gap-2 text-xs text-ink py-1.5">
                      <input
                        type="checkbox"
                        checked={field.required}
                        onChange={(e) =>
                          updateField(index, { required: e.target.checked })
                        }
                      />
                      <span>Obligatorio</span>
                    </label>
                  </div>
                </div>

                {requiresOptionsList(field.type) && (
                  <div>
                    <label className="block text-[11px] font-medium text-ink-muted mb-1">
                      Opciones (separadas por coma)
                    </label>
                    <input
                      type="text"
                      value={(field.options || []).join(', ')}
                      onChange={(e) =>
                        updateField(index, {
                          options: e.target.value
                            .split(',')
                            .map((s) => s.trim())
                            .filter(Boolean),
                        })
                      }
                      className="w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs text-ink rounded-[4px]"
                    />
                  </div>
                )}

                {isExpanded && (
                  <div className="border-t border-hairline pt-3 space-y-3 bg-surface-muted/60 p-3 rounded-[4px] text-xs">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {onChangeSections && sections.length > 0 && (
                        <div>
                          <label className="block text-[11px] text-ink-muted mb-1">
                            Sección asignada
                          </label>
                          <select
                            value={field.sectionId || ''}
                            onChange={(e) =>
                              updateField(index, { sectionId: e.target.value || undefined })
                            }
                            className="w-full border border-hairline bg-surface px-2 py-1.5 text-xs rounded-[4px]"
                          >
                            <option value="">Sin sección</option>
                            {sections.map((s) => (
                              <option key={s.sectionId} value={s.sectionId}>
                                {s.title}
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                      <div>
                        <label className="block text-[11px] text-ink-muted mb-1">
                          Placeholder
                        </label>
                        <input
                          type="text"
                          value={field.placeholder || ''}
                          onChange={(e) =>
                            updateField(index, { placeholder: e.target.value })
                          }
                          className="w-full border border-hairline bg-surface px-2 py-1.5 text-xs rounded-[4px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-ink-muted mb-1">
                          Texto de ayuda al usuario
                        </label>
                        <input
                          type="text"
                          value={field.helpText || ''}
                          onChange={(e) =>
                            updateField(index, { helpText: e.target.value })
                          }
                          className="w-full border border-hairline bg-surface px-2 py-1.5 text-xs rounded-[4px]"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                      {field.type === 'number' ? (
                        <>
                          <div>
                            <label className="block text-[11px] text-ink-muted mb-1">
                              Valor mínimo
                            </label>
                            <input
                              type="number"
                              value={field.min ?? ''}
                              onChange={(e) =>
                                updateField(index, {
                                  min:
                                    e.target.value === ''
                                      ? undefined
                                      : Number(e.target.value),
                                })
                              }
                              className="w-full border border-hairline bg-surface px-2 py-1.5 text-xs rounded-[4px]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-ink-muted mb-1">
                              Valor máximo
                            </label>
                            <input
                              type="number"
                              value={field.max ?? ''}
                              onChange={(e) =>
                                updateField(index, {
                                  max:
                                    e.target.value === ''
                                      ? undefined
                                      : Number(e.target.value),
                                })
                              }
                              className="w-full border border-hairline bg-surface px-2 py-1.5 text-xs rounded-[4px]"
                            />
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <label className="block text-[11px] text-ink-muted mb-1">
                              Longitud mín.
                            </label>
                            <input
                              type="number"
                              min={0}
                              value={field.minLength ?? ''}
                              onChange={(e) =>
                                updateField(index, {
                                  minLength:
                                    e.target.value === ''
                                      ? undefined
                                      : Number(e.target.value),
                                })
                              }
                              className="w-full border border-hairline bg-surface px-2 py-1.5 text-xs rounded-[4px]"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-ink-muted mb-1">
                              Longitud máx.
                            </label>
                            <input
                              type="number"
                              min={1}
                              value={field.maxLength ?? ''}
                              onChange={(e) =>
                                updateField(index, {
                                  maxLength:
                                    e.target.value === ''
                                      ? undefined
                                      : Number(e.target.value),
                                })
                              }
                              className="w-full border border-hairline bg-surface px-2 py-1.5 text-xs rounded-[4px]"
                            />
                          </div>
                        </>
                      )}

                      <div className="col-span-2 sm:col-span-3">
                        <label className="block text-[11px] text-ink-muted mb-1">
                          Expresión regular de validación (opcional)
                        </label>
                        <input
                          type="text"
                          value={field.pattern || ''}
                          onChange={(e) =>
                            updateField(index, { pattern: e.target.value || undefined })
                          }
                          placeholder="Ej. ^[A-Z0-9-]+$"
                          className="w-full border border-hairline bg-surface px-2 py-1.5 text-xs font-mono rounded-[4px]"
                        />
                      </div>
                    </div>

                    {/* Lógica condicional showIf */}
                    <div className="border-t border-hairline pt-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] text-ink-muted mb-1">
                          Mostrar solo si el campo...
                        </label>
                        <select
                          value={field.showIf?.fieldKey || ''}
                          onChange={(e) => {
                            const key = e.target.value;
                            if (!key) {
                              updateField(index, { showIf: undefined });
                            } else {
                              updateField(index, {
                                showIf: {
                                  fieldKey: key,
                                  operator: field.showIf?.operator || 'equals',
                                  value: field.showIf?.value || '',
                                },
                              });
                            }
                          }}
                          className="w-full border border-hairline bg-surface px-2 py-1.5 text-xs rounded-[4px]"
                        >
                          <option value="">Siempre visible (sin condición)</option>
                          {fields
                            .filter((other) => other.fieldId !== field.fieldId)
                            .map((other) => (
                              <option key={other.fieldId} value={other.variableKey}>
                                {other.label} ({other.variableKey})
                              </option>
                            ))}
                        </select>
                      </div>
                      {field.showIf?.fieldKey && (
                        <>
                          <div>
                            <label className="block text-[11px] text-ink-muted mb-1">
                              Operador
                            </label>
                            <select
                              value={field.showIf.operator}
                              onChange={(e) =>
                                updateField(index, {
                                  showIf: {
                                    ...field.showIf!,
                                    operator: e.target
                                      .value as DynamicFormFieldCondition['operator'],
                                  },
                                })
                              }
                              className="w-full border border-hairline bg-surface px-2 py-1.5 text-xs rounded-[4px]"
                            >
                              <option value="equals">Es igual a</option>
                              <option value="not_equals">Es distinto de</option>
                              <option value="contains">Contiene</option>
                              <option value="not_empty">No está vacío</option>
                            </select>
                          </div>
                          {field.showIf.operator !== 'not_empty' && (
                            <div>
                              <label className="block text-[11px] text-ink-muted mb-1">
                                Valor esperado
                              </label>
                              <input
                                type="text"
                                value={field.showIf.value || ''}
                                onChange={(e) =>
                                  updateField(index, {
                                    showIf: {
                                      ...field.showIf!,
                                      value: e.target.value,
                                    },
                                  })
                                }
                                className="w-full border border-hairline bg-surface px-2 py-1.5 text-xs rounded-[4px]"
                              />
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Alta de nuevo campo */}
      <div className="border border-hairline bg-surface-muted p-4 space-y-3 rounded-[4px]">
        <p className="text-xs font-semibold uppercase tracking-wider text-ink">
          Añadir nuevo campo
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-ink-muted mb-1">
              Nombre / etiqueta del campo
            </label>
            <input
              type="text"
              value={newLabel}
              onChange={(e) => setNewLabel(e.target.value)}
              placeholder="Ej. Nacionalidad o Motivo de la solicitud"
              className="w-full border border-hairline bg-surface px-3 py-2 text-xs text-ink rounded-[4px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">
              Tipo de campo
            </label>
            <select
              value={newType}
              onChange={(e) => setNewType(e.target.value as DynamicFormFieldType)}
              className="w-full border border-hairline bg-surface px-3 py-2 text-xs text-ink rounded-[4px]"
            >
              {FIELD_TYPE_ORDER.map((t) => (
                <option key={t} value={t}>
                  {FIELD_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end pb-1">
            <label className="inline-flex items-center gap-2 text-xs text-ink">
              <input
                type="checkbox"
                checked={newRequired}
                onChange={(e) => setNewRequired(e.target.checked)}
              />
              <span>Obligatorio</span>
            </label>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">
              Placeholder (opcional)
            </label>
            <input
              type="text"
              value={newPlaceholder}
              onChange={(e) => setNewPlaceholder(e.target.value)}
              placeholder="Texto orientativo..."
              className="w-full border border-hairline bg-surface px-3 py-2 text-xs text-ink rounded-[4px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">
              Nota de ayuda (opcional)
            </label>
            <input
              type="text"
              value={newHelpText}
              onChange={(e) => setNewHelpText(e.target.value)}
              placeholder="Instrucción breve debajo del campo"
              className="w-full border border-hairline bg-surface px-3 py-2 text-xs text-ink rounded-[4px]"
            />
          </div>
          {onChangeSections && sections.length > 0 && (
            <div>
              <label className="block text-[11px] font-medium text-ink-muted mb-1">
                Sección
              </label>
              <select
                value={newSectionId}
                onChange={(e) => setNewSectionId(e.target.value)}
                className="w-full border border-hairline bg-surface px-3 py-2 text-xs text-ink rounded-[4px]"
              >
                <option value="">General (sin sección)</option>
                {sections.map((s) => (
                  <option key={s.sectionId} value={s.sectionId}>
                    {s.title}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {requiresOptionsList(newType) && (
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">
              Opciones disponibles (separadas por coma)
            </label>
            <input
              type="text"
              value={newOptionsText}
              onChange={(e) => setNewOptionsText(e.target.value)}
              placeholder="Opción A, Opción B, Opción C"
              className="w-full border border-hairline bg-surface px-3 py-2 text-xs text-ink rounded-[4px]"
            />
          </div>
        )}

        <button
          type="button"
          onClick={handleAddField}
          disabled={!newLabel.trim()}
          className="inline-flex items-center gap-1.5 rounded-[4px] bg-sovereign-blue px-4 py-2 text-xs font-medium text-white hover:bg-navy-deep disabled:opacity-40 transition-colors cursor-pointer"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Agregar campo al formulario</span>
        </button>
      </div>
    </div>
  );
}
