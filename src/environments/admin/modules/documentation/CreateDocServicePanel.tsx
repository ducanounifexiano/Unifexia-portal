import React, { useState } from 'react';
import { FilePlus2, X } from 'lucide-react';
import { TargetLocationPicker } from '../../../../components/institutional/TargetLocationPicker';
import { OFFICIAL_DOCUMENT_CATEGORIES } from '../../../../lib/documentLabels';
import { createDocumentServiceShell } from '../../../../lib/firebase/services/documentationService';
import type {
  AccountCategory,
  DocumentServiceRecord,
  OfficialDocumentCategory,
  TargetLocationEntry,
} from '../../../../types/portal';

interface CreateDocServicePanelProps {
  actorUid: string;
  actorEmail: string;
  onCancel: () => void;
  onCreated: (created: DocumentServiceRecord) => void;
}

export function CreateDocServicePanel({
  actorUid,
  actorEmail,
  onCancel,
  onCreated,
}: CreateDocServicePanelProps) {
  const [name, setName] = useState('');
  const [code, setCode] = useState(`UNX-DOC-${new Date().getFullYear().toString().slice(-2)}`);
  const [folioPrefix, setFolioPrefix] = useState('UNX-DOC');
  const [categories, setCategories] = useState<OfficialDocumentCategory[]>(['civil']);
  const [shortDescription, setShortDescription] = useState('');
  const [eyebrow, setEyebrow] = useState('Servicio documental');
  const [ctaLabel, setCtaLabel] = useState('Solicitar documento');
  const [locations, setLocations] = useState<TargetLocationEntry[]>([
    {
      scope: 'public_section',
      routeKey: 'ciudadania',
      label: 'Portal Público — Ciudadanía y Documentación',
    },
  ]);
  const [allowedAccountCategories, setAllowedAccountCategories] = useState<
    AccountCategory[]
  >([]);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleCategory = (cat: OfficialDocumentCategory) => {
    setCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 3 || code.trim().length < 2) {
      setErrorMsg('Debe indicar código oficial y nombre del servicio documental.');
      return;
    }
    if (categories.length === 0) {
      setErrorMsg('Debe seleccionar al menos una de las 7 categorías documentales oficiales.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const created = await createDocumentServiceShell({
        name,
        code,
        category: categories[0],
        categories,
        folioPrefix: folioPrefix.trim() || code.trim(),
        shortDescription,
        eyebrow,
        ctaLabel,
        locations,
        allowedAccountCategories,
        actorUid,
        actorEmail,
      });
      onCreated(created);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No fue posible crear el servicio documental.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="bg-surface border border-hairline rounded-sm p-5 sm:p-6 space-y-5"
    >
      <div className="flex items-start justify-between gap-3 border-b border-hairline pb-4">
        <div>
          <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
            Alta controlada · Estado inicial «creado»
          </div>
          <h3 className="font-serif text-xl text-navy-deep mt-0.5 flex items-center gap-2">
            <FilePlus2 className="w-5 h-5 text-sovereign-blue" />
            <span>Crear nuevo servicio documental</span>
          </h3>
          <p className="text-xs text-ink-muted mt-1">
            Este asistente crea únicamente el servicio documental inicial sin publicarlo ni
            habilitarlo. Luego deberá configurar emisor, folios, plantilla y reglas en su
            mini-panel.
          </p>
        </div>
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center border border-hairline rounded-sm bg-canvas text-ink-muted hover:text-navy-deep cursor-pointer"
          aria-label="Cerrar"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-300 text-red-900 text-xs px-4 py-3 rounded-sm">
          {errorMsg}
        </div>
      )}

      <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-4">
        <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
          1. Identificación, folio base y clasificación oficial
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">Código oficial *</span>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Ej. UNX-DOC-05"
              className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm font-mono"
            />
          </label>
          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">Prefijo de folio</span>
            <input
              type="text"
              value={folioPrefix}
              onChange={(e) => setFolioPrefix(e.target.value.toUpperCase())}
              placeholder="Ej. UNX-CIV"
              className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm font-mono"
            />
          </label>
          <label className="text-xs space-y-1 sm:col-span-2">
            <span className="font-semibold text-navy-deep block">
              Nombre del servicio o documento *
            </span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Certificado de Honor Institucional"
              className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
            />
          </label>
        </div>

        <div className="space-y-2 pt-1">
          <div className="text-xs font-semibold text-navy-deep">
            Categorías documentales oficiales * (selección múltiple — 7 categorías oficiales)
          </div>
          <div className="flex flex-wrap gap-2">
            {OFFICIAL_DOCUMENT_CATEGORIES.map((cat) => {
              const checked = categories.includes(cat.value);
              return (
                <label
                  key={cat.value}
                  className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs border rounded-sm cursor-pointer transition-colors ${
                    checked
                      ? 'bg-sovereign-blue text-white border-sovereign-blue font-semibold'
                      : 'bg-surface border-hairline text-navy-deep hover:bg-white'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleCategory(cat.value)}
                    className="accent-white"
                  />
                  <span>{cat.label}</span>
                </label>
              );
            })}
          </div>
        </div>
      </div>

      <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-4">
        <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
          2. Presentación en el portal institucional
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">Etiqueta superior</span>
            <input
              type="text"
              value={eyebrow}
              onChange={(e) => setEyebrow(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
            />
          </label>
          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">Texto de botón / CTA</span>
            <input
              type="text"
              value={ctaLabel}
              onChange={(e) => setCtaLabel(e.target.value)}
              className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
            />
          </label>
        </div>

        <label className="text-xs space-y-1 block">
          <span className="font-semibold text-navy-deep block">Descripción breve</span>
          <textarea
            rows={3}
            value={shortDescription}
            onChange={(e) => setShortDescription(e.target.value)}
            placeholder="Explique la finalidad del documento y cuándo corresponde solicitarlo o emitirlo..."
            className="w-full px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
          />
        </label>
      </div>

      <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-3">
        <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
          3. Ubicación de destino y accesibilidad
        </div>
        <TargetLocationPicker
          locations={locations}
          allowedAccountCategories={allowedAccountCategories}
          onChangeLocations={setLocations}
          onChangeCategories={setAllowedAccountCategories}
        />
      </div>

      <div className="flex flex-wrap justify-end gap-3 pt-2 border-t border-hairline">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[40px] px-4 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-navy-deep cursor-pointer"
        >
          Cancelar
        </button>
        <button
          type="submit"
          disabled={saving}
          className="min-h-[40px] px-5 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
        >
          {saving ? 'Creando servicio...' : 'Crear servicio y pasar a configuración'}
        </button>
      </div>
    </form>
  );
}
