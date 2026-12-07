import { useMemo, useState } from 'react';
import { Layers, PlusCircle, Sparkles, X } from 'lucide-react';
import {
  SECTION_LIBRARY_PRESETS,
  type SectionLibraryPresetMeta,
} from '../../../../lib/sectionLibrary';
import type { PageSectionPresetType } from '../../../../types/portal';

interface SectionLibraryModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSelectPreset: (presetType: PageSectionPresetType) => void;
}

export function SectionLibraryModal({
  isOpen,
  onClose,
  onSelectPreset,
}: SectionLibraryModalProps) {
  const [tab, setTab] = useState<'library' | 'blank'>('library');
  const [selectedCategory, setSelectedCategory] = useState<string>('Todas');

  const categories = useMemo(() => {
    const cats = Array.from(new Set(SECTION_LIBRARY_PRESETS.map((p) => p.category)));
    return ['Todas', ...cats];
  }, []);

  const visiblePresets = useMemo(() => {
    if (selectedCategory === 'Todas') return SECTION_LIBRARY_PRESETS;
    return SECTION_LIBRARY_PRESETS.filter((p) => p.category === selectedCategory);
  }, [selectedCategory]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-navy-deep/55 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Añadir sección a la página"
    >
      <div className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-[4px] border border-hairline bg-surface shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between gap-4 border-b border-hairline px-5 py-4 bg-surface-muted">
          <div>
            <h3 className="font-serif text-2xl font-semibold text-ink">
              Añadir Sección a la Página
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Seleccione un diseño prediseñado editable o cree una sección libre desde cero.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar selector de secciones"
            className="rounded-[4px] h-9 w-9 inline-flex items-center justify-center border border-hairline bg-surface text-ink hover:bg-canvas"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex border-b border-hairline bg-canvas px-5 pt-3 gap-2">
          <button
            type="button"
            onClick={() => setTab('library')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'library'
                ? 'border-accent text-accent'
                : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Biblioteca de secciones prediseñadas</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('blank')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === 'blank'
                ? 'border-accent text-accent'
                : 'border-transparent text-ink-muted hover:text-ink'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Crear desde cero</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {tab === 'library' ? (
            <>
              <div className="flex flex-wrap gap-2">
                {categories.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setSelectedCategory(cat)}
                    className={`rounded-[3px] px-3 py-1.5 text-xs font-medium border transition-colors ${
                      selectedCategory === cat
                        ? 'bg-accent text-accent-ink border-accent'
                        : 'bg-surface-muted text-ink-muted border-hairline hover:text-ink'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {visiblePresets.map((preset: SectionLibraryPresetMeta) => (
                  <article
                    key={preset.presetType}
                    className="rounded-[4px] border border-hairline bg-surface p-4 flex flex-col justify-between gap-4 hover:border-accent/60 transition-colors"
                  >
                    <div className="space-y-1.5">
                      <p className="text-[11px] uppercase tracking-wider text-gold font-semibold">
                        {preset.category}
                      </p>
                      <h4 className="font-serif text-lg font-semibold text-ink">
                        {preset.label}
                      </h4>
                      <p className="text-xs text-ink-muted leading-relaxed">
                        {preset.description}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onSelectPreset(preset.presetType);
                        onClose();
                      }}
                      className="rounded-[4px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold bg-accent text-accent-ink hover:bg-accent-hover transition-colors"
                    >
                      <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Insertar sección</span>
                    </button>
                  </article>
                ))}
              </div>
            </>
          ) : (
            <div className="rounded-[4px] border border-hairline bg-surface-muted p-6 space-y-4 max-w-xl">
              <p className="text-xs uppercase tracking-wider text-gold font-semibold">
                Composición Libre
              </p>
              <h4 className="font-serif text-2xl font-semibold text-ink">
                Crear sección en blanco desde cero
              </h4>
              <p className="text-sm text-ink-muted leading-relaxed">
                Genera una sección vacía sin contenido precargado para construir libremente sus textos, elementos, imágenes, enlaces, disposición y proporciones directamente en el editor visual y el panel lateral.
              </p>
              <button
                type="button"
                onClick={() => {
                  onSelectPreset('custom_blank');
                  onClose();
                }}
                className="rounded-[4px] inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold bg-accent text-accent-ink hover:bg-accent-hover transition-colors"
              >
                <PlusCircle className="h-4 w-4" aria-hidden="true" />
                <span>Crear sección en blanco</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
