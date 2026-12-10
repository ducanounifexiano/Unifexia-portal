import { useState, type CSSProperties } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { CoatOfArmsSlot } from '../../../../components/layout/CoatOfArmsSlot';
import { ConfirmDialog } from '../../../../components/ui/ConfirmDialog';
import {
  computeThemeCssVariables,
  DEFAULT_PORTAL_DESIGN_SETTINGS,
  DEFAULT_PORTAL_THEME_COLORS,
  normalizeInstitutionalBrandName,
  resolveEffectiveDesignSettings,
} from '../../../../lib/portalTheme';
import { uploadProtectedFile } from '../../../../lib/firebase/storage';
import { saveInstitutionalDesignConfig } from '../../../../lib/firebase/services/settingsService';
import type {
  FourPowerSlot,
  PortalConfigRecord,
  PortalDesignSettings,
  PortalSharedAssetItem,
  PortalThemeColors,
} from '../../../../types/portal';

const DEFAULT_FOUR_POWERS: FourPowerSlot[] = [
  {
    id: 'power_1',
    officialName: 'Poder Ejecutivo',
    description:
      'Ejercido bajo la Rectoría Superior Ducanes; comprende al Ducano como Monarca y Jefe de Estado, al Vicepresidente como Jefe de Gobierno y coordinador de la acción ejecutiva de los Rectores, y diez Rectorías.',
  },
  {
    id: 'power_2',
    officialName: 'Poder Legislativo',
    description: 'Poder constitucional cuyo órgano superior es el Congreso Ducanes.',
  },
  {
    id: 'power_3',
    officialName: 'Poder Judicial',
    description:
      'Poder constitucional cuyo órgano superior es el Consejo Nacional Judicial.',
  },
  {
    id: 'power_4',
    officialName: 'Poder Samaritano',
    description:
      'Poder constitucional cuyo órgano superior es el Consejo Nacional Superior Samaritano.',
  },
];

const COLOR_FIELD_META: {
  key: keyof PortalThemeColors;
  label: string;
  description: string;
}[] = [
  { key: 'navyDeep', label: 'Azul profundo institucional', description: 'Cabecera superior y pie de página' },
  { key: 'royal', label: 'Azul real', description: 'Gradientes de portada soberana' },
  { key: 'accent', label: 'Azul de acción principal', description: 'Botones primarios y enlaces destacados' },
  { key: 'green', label: 'Verde institucional', description: 'Proyección ambiental y estados vigentes' },
  { key: 'gold', label: 'Oro tipográfico', description: 'Antetítulos y acentos de distinción' },
  { key: 'goldTrim', label: 'Oro filete / borde', description: 'Hilos dorados y marcos de símbolos' },
  { key: 'canvas', label: 'Fondo general (Canvas)', description: 'Superficie base del portal' },
  { key: 'surface', label: 'Fondo de tarjetas', description: 'Tarjetas y paneles principales' },
  { key: 'surfaceMuted', label: 'Superficie secundaria', description: 'Bloques auxiliares y cabeceras de tabla' },
  { key: 'border', label: 'Bordes sutiles', description: 'Líneas divisorias entre módulos' },
  { key: 'ink', label: 'Texto principal', description: 'Títulos y lectura primaria' },
  { key: 'inkMuted', label: 'Texto secundario', description: 'Subtítulos y descripciones' },
];

interface InstitutionalDesignPanelProps {
  publishedDesign: PortalConfigRecord | null;
  draftDesign: PortalConfigRecord | null;
  actorUid: string;
  actorEmail: string;
  onBack: () => void;
  onSaved: () => Promise<void>;
}

export function InstitutionalDesignPanel({
  publishedDesign,
  draftDesign,
  actorUid,
  actorEmail,
  onBack,
  onSaved,
}: InstitutionalDesignPanelProps) {
  const sourceCfg = draftDesign || publishedDesign;
  const [subtab, setSubtab] = useState<'config' | 'preview'>('config');

  const [designSettings, setDesignSettings] = useState<PortalDesignSettings>(() =>
    resolveEffectiveDesignSettings(sourceCfg),
  );
  const [coatOfArmsUrl, setCoatOfArmsUrl] = useState(sourceCfg?.coatOfArmsUrl || '');
  const [institutionalSummary, setInstitutionalSummary] = useState(
    normalizeInstitutionalBrandName(sourceCfg?.institutionalSummary) || '',
  );
  const [constitutionTitle, setConstitutionTitle] = useState(
    normalizeInstitutionalBrandName(sourceCfg?.constitutionTitle) ||
      'Constitución del Ducanado Republicano Samaritano Soberano de Unifexia',
  );
  const [constitutionUrl, setConstitutionUrl] = useState(sourceCfg?.constitutionUrl || '');
  const [constitutionStatusNote, setConstitutionStatusNote] = useState(
    normalizeInstitutionalBrandName(sourceCfg?.constitutionStatusNote) || '',
  );
  const [fourPowers, setFourPowers] = useState<FourPowerSlot[]>(
    sourceCfg?.fourPowers && sourceCfg.fourPowers.length > 0
      ? sourceCfg.fourPowers
      : DEFAULT_FOUR_POWERS,
  );
  const [anpesjSummary, setAnpesjSummary] = useState(
    normalizeInstitutionalBrandName(sourceCfg?.anpesjSummary) || '',
  );
  const [votingInfo, setVotingInfo] = useState(
    normalizeInstitutionalBrandName(sourceCfg?.votingInfo) || '',
  );

  const [newAssetLabel, setNewAssetLabel] = useState('');
  const [newAssetCategory, setNewAssetCategory] =
    useState<PortalSharedAssetItem['category']>('graphic');
  const [newAssetUrl, setNewAssetUrl] = useState('');

  const [uploadingTarget, setUploadingTarget] = useState<string | null>(null);
  const [busyMode, setBusyMode] = useState<'draft' | 'publish' | null>(null);
  const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const handleUploadImageOrPdf = async (
    file: File | null,
    target: 'crest' | 'logo' | 'flag' | 'constitution' | 'shared_asset',
  ) => {
    if (!file) return;
    setUploadingTarget(target);
    setFeedback(null);
    try {
      const uploaded = await uploadProtectedFile('public/institutional', file);
      if (target === 'crest') {
        setCoatOfArmsUrl(uploaded.downloadUrl);
      } else if (target === 'logo') {
        setDesignSettings((prev) => ({ ...prev, logoUrl: uploaded.downloadUrl }));
      } else if (target === 'flag') {
        setDesignSettings((prev) => ({ ...prev, flagUrl: uploaded.downloadUrl }));
      } else if (target === 'constitution') {
        setConstitutionUrl(uploaded.downloadUrl);
      } else if (target === 'shared_asset') {
        setNewAssetUrl(uploaded.downloadUrl);
        if (!newAssetLabel.trim()) {
          setNewAssetLabel(file.name.replace(/\.[^.]+$/, ''));
        }
      }
      setFeedback({
        type: 'ok',
        text: `Archivo "${uploaded.fileName}" cargado correctamente. Guarde borrador o publique para conservarlo.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al subir recurso.',
      });
    } finally {
      setUploadingTarget(null);
    }
  };

  const handleAddSharedAsset = () => {
    if (!newAssetLabel.trim() || !newAssetUrl.trim()) {
      setFeedback({
        type: 'err',
        text: 'Indique nombre y URL HTTPS (o cargue un archivo) para añadir el recurso compartido.',
      });
      return;
    }
    const item: PortalSharedAssetItem = {
      id: `asset_${Date.now().toString(36)}`,
      label: newAssetLabel.trim(),
      url: newAssetUrl.trim(),
      category: newAssetCategory,
    };
    setDesignSettings((prev) => ({
      ...prev,
      sharedAssets: [...prev.sharedAssets, item],
    }));
    setNewAssetLabel('');
    setNewAssetUrl('');
  };

  const handleResetOfficialPalette = () => {
    setDesignSettings((prev) => ({
      ...prev,
      themeColors: { ...DEFAULT_PORTAL_THEME_COLORS },
    }));
    setFeedback({
      type: 'ok',
      text: 'Paleta oficial de Unifexia restablecida en la vista de edición (aún no publicada).',
    });
  };

  const handlePersist = async (mode: 'draft' | 'publish') => {
    setBusyMode(mode);
    setFeedback(null);
    try {
      const prevVersion = Math.max(
        draftDesign?.version || 0,
        publishedDesign?.version || 0,
      );
      const res = await saveInstitutionalDesignConfig({
        mode,
        institutionalSummary,
        constitutionUrl,
        constitutionTitle,
        constitutionStatusNote,
        fourPowers,
        anpesjSummary,
        votingInfo,
        coatOfArmsUrl,
        designSettings,
        previousVersion: prevVersion,
        actorUid,
        actorEmail,
      });
      setConfirmPublishOpen(false);
      await onSaved();
      setFeedback({
        type: 'ok',
        text:
          mode === 'publish'
            ? `Diseño Institucional publicado en el Portal Público (v${res.version}).`
            : `Borrador de Diseño Institucional guardado (v${res.version}) sin alterar el portal público.`,
      });
    } catch (err) {
      setConfirmPublishOpen(false);
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible guardar el Diseño Institucional.',
      });
    } finally {
      setBusyMode(null);
    }
  };

  const previewCssVars = computeThemeCssVariables(designSettings) as CSSProperties;

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Volver al catálogo de Configuración y Ajustes</span>
          </button>
          <h3 className="font-serif text-3xl font-semibold text-ink">
            Diseño Institucional
          </h3>
          <p className="text-xs text-ink-muted">
            Administración centralizada de símbolos oficiales, paleta cromática y parámetros globales del Portal Institucional Oficial de Unifexia.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={busyMode !== null}
            onClick={() => void handlePersist('draft')}
            className="rounded-[4px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold border border-hairline bg-surface-muted text-ink hover:bg-canvas disabled:opacity-60 min-h-[40px]"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{busyMode === 'draft' ? 'Guardando...' : 'Guardar borrador'}</span>
          </button>
          <button
            type="button"
            disabled={busyMode !== null}
            onClick={() => setConfirmPublishOpen(true)}
            className="rounded-[4px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 min-h-[40px]"
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Publicar diseño</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`rounded-[4px] border p-4 text-sm ${
            feedback.type === 'ok'
              ? 'border-green/40 bg-green-soft text-ink'
              : 'border-danger/40 bg-red-50/70 text-danger'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Pestañas principales: Edición vs Previsualización */}
      <div className="flex border-b border-hairline gap-2">
        <button
          type="button"
          onClick={() => setSubtab('config')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            subtab === 'config'
              ? 'border-accent text-accent'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          <Palette className="h-4 w-4" aria-hidden="true" />
          <span>A. Identidad, Colores y Parámetros</span>
        </button>
        <button
          type="button"
          onClick={() => setSubtab('preview')}
          className={`inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold border-b-2 transition-colors ${
            subtab === 'preview'
              ? 'border-accent text-accent'
              : 'border-transparent text-ink-muted hover:text-ink'
          }`}
        >
          <Eye className="h-4 w-4" aria-hidden="true" />
          <span>B. Previsualización en Vivo</span>
        </button>
      </div>

      {subtab === 'config' ? (
        <div className="space-y-8">
          {/* 1. Identidad nominal */}
          <section className="rounded-[4px] border border-hairline bg-surface p-5 space-y-4">
            <h4 className="font-serif text-xl font-semibold text-ink">
              1. Denominación e Identidad del Portal
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Título oficial del portal
                </label>
                <input
                  type="text"
                  value={designSettings.portalTitle}
                  onChange={(e) =>
                    setDesignSettings((p) => ({ ...p, portalTitle: e.target.value }))
                  }
                  placeholder={DEFAULT_PORTAL_DESIGN_SETTINGS.portalTitle}
                  className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Denominación constitucional en cabecera
                </label>
                <input
                  type="text"
                  value={designSettings.institutionalShortWordmark}
                  onChange={(e) =>
                    setDesignSettings((p) => ({
                      ...p,
                      institutionalShortWordmark: e.target.value,
                    }))
                  }
                  className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Subtítulo institucional (pie y metadatos)
                </label>
                <input
                  type="text"
                  value={designSettings.portalSubtitle}
                  onChange={(e) =>
                    setDesignSettings((p) => ({ ...p, portalSubtitle: e.target.value }))
                  }
                  className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Nota institucional del pie de página
                </label>
                <input
                  type="text"
                  value={designSettings.footerNotice}
                  onChange={(e) =>
                    setDesignSettings((p) => ({ ...p, footerNotice: e.target.value }))
                  }
                  className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
            </div>
          </section>

          {/* 2. Símbolos oficiales (sin alteración) */}
          <section className="rounded-[4px] border border-hairline bg-surface p-5 space-y-5">
            <div>
              <h4 className="font-serif text-xl font-semibold text-ink">
                2. Símbolos Oficiales y Recursos Gráficos Institucionales
              </h4>
              <p className="text-xs text-ink-muted mt-0.5">
                Los archivos cargados conservan sus proporciones originales sin recortes ni alteración gráfica.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Escudo Oficial */}
              <div className="rounded-[4px] border border-hairline bg-canvas p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-gold">
                  Escudo Oficial de Unifexia
                </p>
                <div className="h-28 flex items-center justify-center bg-surface border border-hairline rounded-[4px] p-2">
                  {coatOfArmsUrl ? (
                    <img
                      src={coatOfArmsUrl}
                      alt="Escudo Oficial"
                      referrerPolicy="no-referrer"
                      className="max-h-24 w-auto object-contain"
                    />
                  ) : (
                    <span className="text-xs text-ink-muted">Sin archivo cargado</span>
                  )}
                </div>
                <input
                  type="url"
                  value={coatOfArmsUrl}
                  onChange={(e) => setCoatOfArmsUrl(e.target.value)}
                  placeholder="https://..."
                  className="rounded-[4px] w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                />
                <label className="rounded-[4px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-surface-muted cursor-pointer">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {uploadingTarget === 'crest' ? 'Subiendo...' : 'Subir Escudo (PNG/JPG/WEBP)'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    disabled={uploadingTarget !== null}
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      e.currentTarget.value = '';
                      void handleUploadImageOrPdf(file, 'crest');
                    }}
                  />
                </label>
              </div>

              {/* Logotipo */}
              <div className="rounded-[4px] border border-hairline bg-canvas p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                  Logotipo Institucional (Cabecera)
                </p>
                <div className="h-28 flex items-center justify-center bg-surface border border-hairline rounded-[4px] p-2">
                  {designSettings.logoUrl ? (
                    <img
                      src={designSettings.logoUrl}
                      alt="Logotipo institucional"
                      referrerPolicy="no-referrer"
                      className="max-h-24 w-auto object-contain"
                    />
                  ) : (
                    <span className="text-xs text-ink-muted">
                      Usa el Escudo Oficial si está vacío
                    </span>
                  )}
                </div>
                <input
                  type="url"
                  value={designSettings.logoUrl}
                  onChange={(e) =>
                    setDesignSettings((p) => ({ ...p, logoUrl: e.target.value }))
                  }
                  placeholder="https://..."
                  className="rounded-[4px] w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                />
                <label className="rounded-[4px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-surface-muted cursor-pointer">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {uploadingTarget === 'logo' ? 'Subiendo...' : 'Subir Logotipo'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    disabled={uploadingTarget !== null}
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      e.currentTarget.value = '';
                      void handleUploadImageOrPdf(file, 'logo');
                    }}
                  />
                </label>
              </div>

              {/* Bandera */}
              <div className="rounded-[4px] border border-hairline bg-canvas p-4 space-y-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-green">
                  Bandera Oficial de Unifexia
                </p>
                <div className="h-28 flex items-center justify-center bg-surface border border-hairline rounded-[4px] p-2">
                  {designSettings.flagUrl ? (
                    <img
                      src={designSettings.flagUrl}
                      alt="Bandera Oficial"
                      referrerPolicy="no-referrer"
                      className="max-h-24 w-auto object-contain"
                    />
                  ) : (
                    <span className="text-xs text-ink-muted">Sin bandera cargada</span>
                  )}
                </div>
                <input
                  type="url"
                  value={designSettings.flagUrl}
                  onChange={(e) =>
                    setDesignSettings((p) => ({ ...p, flagUrl: e.target.value }))
                  }
                  placeholder="https://..."
                  className="rounded-[4px] w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                />
                <label className="rounded-[4px] w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-surface-muted cursor-pointer">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {uploadingTarget === 'flag' ? 'Subiendo...' : 'Subir Bandera'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    disabled={uploadingTarget !== null}
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      e.currentTarget.value = '';
                      void handleUploadImageOrPdf(file, 'flag');
                    }}
                  />
                </label>
              </div>
            </div>

            {/* Recursos gráficos compartidos */}
            <div className="border-t border-hairline pt-4 space-y-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Repositorio de Recursos Gráficos Compartidos ({designSettings.sharedAssets.length})
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-3">
                  <label className="block text-[11px] text-ink-muted mb-1">Nombre</label>
                  <input
                    type="text"
                    value={newAssetLabel}
                    onChange={(e) => setNewAssetLabel(e.target.value)}
                    placeholder="Ej. Sello de portada"
                    className="rounded-[4px] w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-ink-muted mb-1">Tipo</label>
                  <select
                    value={newAssetCategory}
                    onChange={(e) =>
                      setNewAssetCategory(e.target.value as PortalSharedAssetItem['category'])
                    }
                    className="rounded-[4px] w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                  >
                    <option value="graphic">Gráfico</option>
                    <option value="banner">Portada</option>
                    <option value="emblem">Emblema</option>
                    <option value="flag">Bandera</option>
                  </select>
                </div>
                <div className="sm:col-span-4">
                  <label className="block text-[11px] text-ink-muted mb-1">URL HTTPS o archivo</label>
                  <input
                    type="url"
                    value={newAssetUrl}
                    onChange={(e) => setNewAssetUrl(e.target.value)}
                    placeholder="https://..."
                    className="rounded-[4px] w-full border border-hairline bg-canvas px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-3 flex gap-2">
                  <label className="rounded-[4px] inline-flex items-center justify-center gap-1 px-2.5 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas cursor-pointer">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Subir</span>
                    <input
                      type="file"
                      accept="image/*"
                      className="sr-only"
                      disabled={uploadingTarget !== null}
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        e.currentTarget.value = '';
                        void handleUploadImageOrPdf(file, 'shared_asset');
                      }}
                    />
                  </label>
                  <button
                    type="button"
                    onClick={handleAddSharedAsset}
                    className="rounded-[4px] flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 text-xs font-semibold bg-accent text-accent-ink hover:bg-accent-hover"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Añadir</span>
                  </button>
                </div>
              </div>

              {designSettings.sharedAssets.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
                  {designSettings.sharedAssets.map((asset) => (
                    <div
                      key={asset.id}
                      className="rounded-[4px] border border-hairline bg-canvas p-2.5 flex items-center justify-between gap-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <img
                          src={asset.url}
                          alt={asset.label}
                          referrerPolicy="no-referrer"
                          className="h-10 w-10 rounded-[3px] object-cover border border-hairline bg-surface shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-ink truncate">
                            {asset.label}
                          </p>
                          <p className="text-[11px] text-ink-muted">{asset.category}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setDesignSettings((p) => ({
                            ...p,
                            sharedAssets: p.sharedAssets.filter((a) => a.id !== asset.id),
                          }))
                        }
                        aria-label={`Quitar ${asset.label}`}
                        className="p-1.5 text-ink-muted hover:text-danger"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 3. Paleta cromática institucional */}
          <section className="rounded-[4px] border border-hairline bg-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h4 className="font-serif text-xl font-semibold text-ink">
                  3. Paleta Cromática General y Estilos Visuales
                </h4>
                <p className="text-xs text-ink-muted mt-0.5">
                  Personalice los colores globales del portal conservando un contraste legible y coherente.
                </p>
              </div>
              <button
                type="button"
                onClick={handleResetOfficialPalette}
                className="rounded-[4px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-hairline bg-surface-muted hover:bg-canvas"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Restablecer paleta oficial</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {COLOR_FIELD_META.map((field) => {
                const value = designSettings.themeColors[field.key];
                return (
                  <div
                    key={field.key}
                    className="rounded-[4px] border border-hairline bg-canvas p-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-ink">{field.label}</p>
                      <p className="text-[11px] text-ink-muted">{field.description}</p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <input
                        type="color"
                        aria-label={field.label}
                        value={value}
                        onChange={(e) =>
                          setDesignSettings((p) => ({
                            ...p,
                            themeColors: {
                              ...p.themeColors,
                              [field.key]: e.target.value,
                            },
                          }))
                        }
                        className="h-8 w-8 rounded-[3px] border border-hairline cursor-pointer bg-surface p-0.5"
                      />
                      <input
                        type="text"
                        value={value}
                        onChange={(e) =>
                          setDesignSettings((p) => ({
                            ...p,
                            themeColors: {
                              ...p.themeColors,
                              [field.key]: e.target.value,
                            },
                          }))
                        }
                        maxLength={7}
                        className="w-20 rounded-[3px] border border-hairline bg-surface px-2 py-1 font-mono text-xs"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 4. Parámetros institucionales preservados */}
          <section className="rounded-[4px] border border-hairline bg-surface p-5 space-y-5">
            <h4 className="font-serif text-xl font-semibold text-ink">
              4. Parámetros Constitucionales e Institucionales Globales
            </h4>

            <div>
              <label className="block text-xs text-ink-muted mb-1">
                Resumen institucional oficial (Inicio e Información Institucional)
              </label>
              <textarea
                rows={3}
                value={institutionalSummary}
                onChange={(e) => setInstitutionalSummary(e.target.value)}
                className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Título del documento constitucional
                </label>
                <input
                  type="text"
                  value={constitutionTitle}
                  onChange={(e) => setConstitutionTitle(e.target.value)}
                  className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  URL del PDF original de la Constitución (sin alterar)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={constitutionUrl}
                    onChange={(e) => setConstitutionUrl(e.target.value)}
                    placeholder="https://..."
                    className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                  />
                  <label className="rounded-[4px] inline-flex items-center gap-1 px-3 py-2 border border-hairline bg-surface-muted text-xs cursor-pointer shrink-0">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>PDF</span>
                    <input
                      type="file"
                      accept=".pdf,application/pdf"
                      className="sr-only"
                      disabled={uploadingTarget !== null}
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        e.currentTarget.value = '';
                        void handleUploadImageOrPdf(file, 'constitution');
                      }}
                    />
                  </label>
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs text-ink-muted mb-1">
                  Nota de vigencia de la Constitución
                </label>
                <input
                  type="text"
                  value={constitutionStatusNote}
                  onChange={(e) => setConstitutionStatusNote(e.target.value)}
                  className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="space-y-3 border-t border-hairline pt-4">
              <p className="text-xs uppercase tracking-wider text-ink-muted font-semibold">
                Cuatro Poderes Constitucionales (Gobierno y Política)
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {fourPowers.map((slot, idx) => (
                  <div
                    key={slot.id}
                    className="rounded-[4px] border border-hairline bg-canvas p-3.5 space-y-2"
                  >
                    <p className="font-mono text-xs text-gold font-semibold">
                      Poder 0{idx + 1}
                    </p>
                    <input
                      type="text"
                      value={slot.officialName}
                      onChange={(e) => {
                        const next = [...fourPowers];
                        next[idx] = { ...slot, officialName: e.target.value };
                        setFourPowers(next);
                      }}
                      className="rounded-[4px] w-full border border-hairline bg-surface px-3 py-1.5 text-sm font-medium"
                    />
                    <textarea
                      rows={2}
                      value={slot.description}
                      onChange={(e) => {
                        const next = [...fourPowers];
                        next[idx] = { ...slot, description: e.target.value };
                        setFourPowers(next);
                      }}
                      className="rounded-[4px] w-full border border-hairline bg-surface px-3 py-1.5 text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Resumen oficial de ANPESJ
                </label>
                <textarea
                  rows={3}
                  value={anpesjSummary}
                  onChange={(e) => setAnpesjSummary(e.target.value)}
                  className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Información política y participación pública
                </label>
                <textarea
                  rows={3}
                  value={votingInfo}
                  onChange={(e) => setVotingInfo(e.target.value)}
                  className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
            </div>
          </section>
        </div>
      ) : (
        /* B. PREVISUALIZACIÓN EN VIVO AISLADA CON CSS TOKENS */
        <div className="space-y-4">
          <div className="rounded-[4px] border border-hairline bg-surface-muted p-4 text-xs text-ink-muted flex flex-wrap items-center justify-between gap-2">
            <span>
              Previsualización visual previa a la publicación. El portal público no cambiará hasta pulsar <strong>Publicar diseño</strong>.
            </span>
          </div>

          <div
            style={previewCssVars}
            className="rounded-[4px] border border-hairline overflow-hidden shadow-md bg-canvas text-ink"
          >
            {/* Cabecera simulada */}
            <div
              className="px-5 py-2 flex items-center justify-between text-[11px] text-white"
              style={{
                backgroundColor: designSettings.themeColors.navyDeep,
                borderBottom: `1px solid ${designSettings.themeColors.goldTrim}`,
              }}
            >
              <span className="font-medium truncate">
                {designSettings.portalTitle} · {designSettings.institutionalShortWordmark}
              </span>
              <span style={{ color: designSettings.themeColors.goldTrim }}>
                Verificación Documental
              </span>
            </div>

            <div className="bg-surface border-b border-hairline px-5 py-3.5 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <CoatOfArmsSlot
                  src={designSettings.logoUrl || coatOfArmsUrl || undefined}
                  variant="compact"
                />
                <span className="font-serif text-lg font-semibold text-ink truncate">
                  {designSettings.institutionalShortWordmark}
                </span>
              </div>
              <span className="rounded-[4px] px-3.5 py-1.5 text-xs font-medium bg-accent text-accent-ink shrink-0">
                Mi Espacio
              </span>
            </div>

            {/* Portada simulada */}
            <div className="p-6 sm:p-8 space-y-6">
              <div
                className="rounded-[4px] p-6 text-white grid grid-cols-1 md:grid-cols-12 gap-6 items-center"
                style={{
                  background: `linear-gradient(135deg, ${designSettings.themeColors.navyDeep} 0%, ${designSettings.themeColors.royal} 58%, ${designSettings.themeColors.accent} 100%)`,
                }}
              >
                <div className="md:col-span-8 space-y-3">
                  <p
                    className="text-xs uppercase tracking-widest font-semibold"
                    style={{ color: designSettings.themeColors.goldTrim }}
                  >
                    {designSettings.institutionalShortWordmark}
                  </p>
                  <h4 className="font-serif text-3xl font-semibold">
                    {designSettings.portalTitle}
                  </h4>
                  <p className="text-sm text-slate-200 leading-relaxed">
                    {institutionalSummary ||
                      'Plataforma digital oficial de servicios ciudadanos, trámites documentales, normativa vigente y transparencia institucional.'}
                  </p>
                  {designSettings.flagUrl && (
                    <div className="pt-2 flex items-center gap-3">
                      <img
                        src={designSettings.flagUrl}
                        alt="Bandera oficial"
                        referrerPolicy="no-referrer"
                        className="h-10 w-auto rounded-[2px] border border-white/25 object-contain bg-white/10"
                      />
                      <span className="text-xs text-slate-200">Bandera Oficial</span>
                    </div>
                  )}
                </div>
                <div className="md:col-span-4">
                  <CoatOfArmsSlot src={coatOfArmsUrl || undefined} variant="showcase" />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="rounded-[4px] border border-hairline border-t-[3px] border-t-accent bg-surface p-5 space-y-2">
                  <p className="text-xs uppercase tracking-wider text-gold font-semibold">
                    Muestra de Tarjeta Primaria
                  </p>
                  <h5 className="font-serif text-xl font-semibold text-ink">
                    Servicios y Trámites Oficiales
                  </h5>
                  <p className="text-xs text-ink-muted">
                    Así lucirán las tarjetas informativas y botones de acción con su paleta seleccionada.
                  </p>
                  <span className="inline-block rounded-[4px] px-3 py-1.5 text-xs font-medium bg-accent text-accent-ink">
                    Acción principal
                  </span>
                </div>
                <div className="rounded-[4px] border border-hairline border-t-[3px] border-t-green bg-surface p-5 space-y-2">
                  <p className="text-xs uppercase tracking-wider text-green font-semibold">
                    Muestra Complementaria
                  </p>
                  <h5 className="font-serif text-xl font-semibold text-ink">
                    Convocatorias y Normativa
                  </h5>
                  <p className="text-xs text-ink-muted">
                    Balance cromático entre azul predominante, blanco, verde complementario y oro selectivo.
                  </p>
                </div>
              </div>
            </div>

            <div
              className="px-6 py-4 text-xs text-slate-200 flex flex-wrap items-center justify-between gap-2"
              style={{
                backgroundColor: designSettings.themeColors.navyDeep,
                borderTop: `1px solid ${designSettings.themeColors.goldTrim}`,
              }}
            >
              <span>{designSettings.footerNotice}</span>
              <span style={{ color: designSettings.themeColors.goldTrim }}>
                {designSettings.portalSubtitle}
              </span>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={confirmPublishOpen}
        title="Publicar Diseño Institucional"
        description="Se aplicarán la identidad visual, símbolos oficiales, paleta de colores y parámetros institucionales en todo el Portal Público."
        isBusy={busyMode === 'publish'}
        onConfirm={() => void handlePersist('publish')}
        onCancel={() => setConfirmPublishOpen(false)}
      />
    </div>
  );
}
