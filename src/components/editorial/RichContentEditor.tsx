import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bold,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Quote,
  Trash2,
  Type,
  Underline,
  Upload,
} from 'lucide-react';
import { createRichBlockId, isSafeRichUrl } from '../../lib/richContent';
import type { RichContentBlock, RichContentBlockType } from '../../types/portal';

interface RichContentEditorProps {
  blocks: RichContentBlock[];
  onChange: (nextBlocks: RichContentBlock[]) => void;
  onUploadInlineImage?: (file: File) => Promise<string>;
  label?: string;
  helperText?: string;
  disabled?: boolean;
}

const BLOCK_TYPE_LABELS: Record<RichContentBlockType, string> = {
  paragraph: 'Párrafo',
  heading: 'Subtítulo',
  quote: 'Cita / Extracto',
  list: 'Lista',
  image: 'Imagen intercalada',
  divider: 'Separador',
};

export function RichContentEditor({
  blocks,
  onChange,
  onUploadInlineImage,
  label = 'Cuerpo editorial enriquecido',
  helperText = 'Utilice la barra de formato o agregue encabezados, listas, citas, enlaces, imágenes entre párrafos y separadores.',
  disabled = false,
}: RichContentEditorProps) {
  const [activeBlockId, setActiveBlockId] = useState<string>(blocks[0]?.id || '');
  const [uploadingBlockId, setUploadingBlockId] = useState<string | null>(null);
  const [linkModalBlockId, setLinkModalBlockId] = useState<string | null>(null);
  const [linkLabel, setLinkLabel] = useState('');
  const [linkHref, setLinkHref] = useState('https://');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const textareaRefs = useRef<Record<string, HTMLTextAreaElement | null>>({});

  const ensureBlocks =
    blocks.length > 0
      ? blocks
      : [{ id: createRichBlockId(), type: 'paragraph' as const, text: '' }];

  const updateBlock = (id: string, patch: Partial<RichContentBlock>) => {
    onChange(ensureBlocks.map((b) => (b.id === id ? { ...b, ...patch } : b)));
  };

  const addBlockAfter = (
    type: RichContentBlockType,
    options?: { level?: 2 | 3; ordered?: boolean },
  ) => {
    const newBlk: RichContentBlock = {
      id: createRichBlockId(),
      type,
      level: type === 'heading' ? options?.level || 2 : undefined,
      ordered: type === 'list' ? Boolean(options?.ordered) : undefined,
      text: '',
      items: type === 'list' ? [''] : undefined,
    };
    const idx = ensureBlocks.findIndex((b) => b.id === activeBlockId);
    const next = [...ensureBlocks];
    if (idx >= 0) {
      next.splice(idx + 1, 0, newBlk);
    } else {
      next.push(newBlk);
    }
    onChange(next);
    setActiveBlockId(newBlk.id);
  };

  const moveBlock = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= ensureBlocks.length) return;
    const next = [...ensureBlocks];
    const [item] = next.splice(index, 1);
    next.splice(target, 0, item);
    onChange(next);
  };

  const removeBlock = (id: string) => {
    if (ensureBlocks.length <= 1) {
      onChange([{ id: createRichBlockId(), type: 'paragraph', text: '' }]);
      return;
    }
    const next = ensureBlocks.filter((b) => b.id !== id);
    onChange(next);
    if (activeBlockId === id) {
      setActiveBlockId(next[0]?.id || '');
    }
  };

  const wrapSelection = (prefix: string, suffix: string, placeholder: string) => {
    const targetId = activeBlockId || ensureBlocks[0]?.id;
    const block = ensureBlocks.find((b) => b.id === targetId);
    if (!block || block.type === 'image' || block.type === 'divider') return;

    const el = textareaRefs.current[targetId];
    const value = block.text || '';
    if (!el) {
      updateBlock(targetId, { text: `${value}${value ? ' ' : ''}${prefix}${placeholder}${suffix}` });
      return;
    }

    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || placeholder;
    const nextValue = `${value.slice(0, start)}${prefix}${selected}${suffix}${value.slice(end)}`;
    updateBlock(targetId, {
      text: nextValue,
      ...(block.type === 'list'
        ? {
            items: nextValue
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean),
          }
        : {}),
    });
    setTimeout(() => {
      el.focus();
      const cursor = start + prefix.length + selected.length + suffix.length;
      el.setSelectionRange(cursor, cursor);
    }, 0);
  };

  const insertLinkIntoActiveBlock = () => {
    if (!linkModalBlockId || !isSafeRichUrl(linkHref)) return;
    const cleanLabel = linkLabel.trim() || linkHref.trim();
    const token = `[${cleanLabel}](${linkHref.trim()})`;
    const block = ensureBlocks.find((b) => b.id === linkModalBlockId);
    if (block) {
      const sep = block.text && !block.text.endsWith(' ') ? ' ' : '';
      const nextText = `${block.text || ''}${sep}${token}`;
      updateBlock(block.id, {
        text: nextText,
        ...(block.type === 'list'
          ? {
              items: nextText
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : {}),
      });
    }
    setLinkModalBlockId(null);
    setLinkLabel('');
    setLinkHref('https://');
  };

  const handleUploadImageForBlock = async (blockId: string, file: File | null) => {
    if (!file || !onUploadInlineImage) return;
    setUploadingBlockId(blockId);
    setUploadError(null);
    try {
      const url = await onUploadInlineImage(file);
      updateBlock(blockId, { imageUrl: url, imageAlt: file.name.replace(/\.[^.]+$/, '') });
    } catch (err) {
      setUploadError(
        err instanceof Error ? err.message : 'No fue posible subir la imagen intercalada.',
      );
    } finally {
      setUploadingBlockId(null);
    }
  };

  return (
    <div className="space-y-3 min-w-0">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
          {label}
        </label>
        <span className="text-[11px] text-ink-muted font-mono tabular-nums">
          {ensureBlocks.length} {ensureBlocks.length === 1 ? 'bloque' : 'bloques'}
        </span>
      </div>

      {/* Barra de formato y bloques */}
      <div className="border border-hairline bg-surface p-2.5 flex flex-wrap items-center gap-1.5">
        <div className="flex flex-wrap items-center gap-1 pr-2 border-r border-hairline">
          <button
            type="button"
            disabled={disabled}
            onClick={() => wrapSelection('**', '**', 'texto destacado')}
            title="Negrita"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface hover:bg-surface-muted text-ink"
          >
            <Bold className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Negrita</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => wrapSelection('_', '_', 'cursiva')}
            title="Cursiva"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface hover:bg-surface-muted text-ink"
          >
            <Italic className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cursiva</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => wrapSelection('__', '__', 'subrayado')}
            title="Subrayado"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface hover:bg-surface-muted text-ink"
          >
            <Underline className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Subrayado</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              const targetId = activeBlockId || ensureBlocks[0]?.id;
              setLinkModalBlockId(targetId || null);
            }}
            title="Insertar enlace HTTPS"
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface hover:bg-surface-muted text-ink"
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Enlace</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => addBlockAfter('paragraph')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas text-ink"
          >
            <Type className="h-3.5 w-3.5" aria-hidden="true" />
            <span>+ Párrafo</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => addBlockAfter('heading', { level: 2 })}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas text-ink"
          >
            <Heading2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>+ Encabezado H2</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => addBlockAfter('heading', { level: 3 })}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas text-ink"
          >
            <Heading3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>+ H3</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => addBlockAfter('list', { ordered: false })}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas text-ink"
          >
            <List className="h-3.5 w-3.5" aria-hidden="true" />
            <span>+ Lista</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => addBlockAfter('list', { ordered: true })}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas text-ink"
          >
            <ListOrdered className="h-3.5 w-3.5" aria-hidden="true" />
            <span>+ Numerada</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => addBlockAfter('quote')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas text-ink"
          >
            <Quote className="h-3.5 w-3.5" aria-hidden="true" />
            <span>+ Cita</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => addBlockAfter('image')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas text-ink"
          >
            <ImagePlus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>+ Imagen</span>
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => addBlockAfter('divider')}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas text-ink"
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
            <span>+ Separador</span>
          </button>
        </div>
      </div>

      {linkModalBlockId && (
        <div className="border border-accent/40 bg-surface p-3.5 flex flex-wrap items-end gap-3">
          <div className="flex-1 min-w-[160px]">
            <label className="block text-xs text-ink-muted mb-1">Texto del enlace</label>
            <input
              type="text"
              value={linkLabel}
              onChange={(e) => setLinkLabel(e.target.value)}
              placeholder="Documento oficial / Fuente"
              className="w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
            />
          </div>
          <div className="flex-1 min-w-[200px]">
            <label className="block text-xs text-ink-muted mb-1">URL (HTTP / HTTPS)</label>
            <input
              type="url"
              value={linkHref}
              onChange={(e) => setLinkHref(e.target.value)}
              placeholder="https://..."
              className="w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs font-mono"
            />
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!isSafeRichUrl(linkHref)}
              onClick={insertLinkIntoActiveBlock}
              className="px-3 py-1.5 text-xs font-medium bg-accent text-accent-ink disabled:opacity-50"
            >
              Insertar enlace
            </button>
            <button
              type="button"
              onClick={() => setLinkModalBlockId(null)}
              className="px-3 py-1.5 text-xs border border-hairline bg-surface"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {uploadError && (
        <div className="border border-danger/40 bg-surface-muted p-3 text-xs text-danger">
          {uploadError}
        </div>
      )}

      {/* Lista editable de bloques */}
      <div className="space-y-2.5">
        {ensureBlocks.map((block, idx) => {
          const isActive = block.id === activeBlockId;
          return (
            <div
              key={block.id}
              onFocus={() => setActiveBlockId(block.id)}
              onClick={() => setActiveBlockId(block.id)}
              className={`border bg-surface p-3 space-y-2 transition-colors ${
                isActive ? 'border-accent/60' : 'border-hairline'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-ink-muted">
                  <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                    #{idx + 1}
                  </span>
                  <span className="font-semibold text-ink">
                    {BLOCK_TYPE_LABELS[block.type]}
                    {block.type === 'heading' ? ` (H${block.level || 2})` : ''}
                    {block.type === 'list'
                      ? block.ordered
                        ? ' (Numerada)'
                        : ' (Viñetas)'
                      : ''}
                  </span>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={disabled || idx === 0}
                    onClick={() => moveBlock(idx, -1)}
                    title="Subir bloque"
                    className="p-1.5 border border-hairline bg-surface hover:bg-surface-muted disabled:opacity-40"
                  >
                    <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled || idx === ensureBlocks.length - 1}
                    onClick={() => moveBlock(idx, 1)}
                    title="Bajar bloque"
                    className="p-1.5 border border-hairline bg-surface hover:bg-surface-muted disabled:opacity-40"
                  >
                    <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => removeBlock(block.id)}
                    title="Eliminar bloque"
                    className="p-1.5 border border-danger/30 text-danger bg-surface hover:bg-surface-muted disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {block.type === 'divider' && (
                <div className="py-2">
                  <hr className="border-t border-hairline" />
                </div>
              )}

              {block.type === 'image' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="sm:col-span-2 flex flex-wrap items-end gap-2">
                    <div className="flex-1 min-w-[200px]">
                      <label className="block text-[11px] text-ink-muted mb-1">
                        URL de imagen (HTTPS)
                      </label>
                      <input
                        type="url"
                        disabled={disabled}
                        value={block.imageUrl || ''}
                        onChange={(e) => updateBlock(block.id, { imageUrl: e.target.value })}
                        placeholder="https://..."
                        className="w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    {onUploadInlineImage && (
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-hairline bg-surface-muted text-xs cursor-pointer hover:bg-canvas">
                        <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {uploadingBlockId === block.id ? 'Subiendo...' : 'Subir archivo'}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          disabled={disabled || uploadingBlockId === block.id}
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0] ?? null;
                            e.currentTarget.value = '';
                            void handleUploadImageForBlock(block.id, file);
                          }}
                        />
                      </label>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] text-ink-muted mb-1">
                      Pie de foto / Descripción
                    </label>
                    <input
                      type="text"
                      disabled={disabled}
                      value={block.caption || ''}
                      onChange={(e) => updateBlock(block.id, { caption: e.target.value })}
                      className="w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-ink-muted mb-1">
                      Texto alternativo (accesibilidad)
                    </label>
                    <input
                      type="text"
                      disabled={disabled}
                      value={block.imageAlt || ''}
                      onChange={(e) => updateBlock(block.id, { imageAlt: e.target.value })}
                      className="w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  {block.imageUrl && isSafeRichUrl(block.imageUrl) && (
                    <div className="sm:col-span-2 border border-hairline bg-canvas p-2">
                      <img
                        src={block.imageUrl}
                        alt={block.imageAlt || 'Vista previa'}
                        referrerPolicy="no-referrer"
                        className="max-h-44 object-contain"
                      />
                    </div>
                  )}
                </div>
              )}

              {(block.type === 'paragraph' ||
                block.type === 'heading' ||
                block.type === 'quote' ||
                block.type === 'list') && (
                <div className="space-y-2">
                  <textarea
                    ref={(el) => {
                      textareaRefs.current[block.id] = el;
                    }}
                    disabled={disabled}
                    rows={
                      block.type === 'heading'
                        ? 1
                        : block.type === 'list'
                          ? 4
                          : block.type === 'quote'
                            ? 2
                            : 4
                    }
                    value={block.text}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      updateBlock(block.id, {
                        text: nextVal,
                        ...(block.type === 'list'
                          ? {
                              items: nextVal
                                .split('\n')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            }
                          : {}),
                      });
                    }}
                    placeholder={
                      block.type === 'heading'
                        ? 'Escriba el subtítulo o apartado...'
                        : block.type === 'list'
                          ? 'Escriba un elemento por línea...'
                          : block.type === 'quote'
                            ? 'Escriba la cita o extracto destacado...'
                            : 'Redacte el párrafo completo...'
                    }
                    className={`w-full border border-hairline bg-canvas px-3 py-2 text-sm focus:border-accent focus:outline-none ${
                      block.type === 'heading' ? 'font-serif font-semibold text-base' : ''
                    }`}
                  />
                  {block.type === 'quote' && (
                    <input
                      type="text"
                      disabled={disabled}
                      value={block.caption || ''}
                      onChange={(e) => updateBlock(block.id, { caption: e.target.value })}
                      placeholder="Autor o fuente de la cita (opcional)"
                      className="w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                    />
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <p className="text-xs text-ink-muted">{helperText}</p>
    </div>
  );
}
