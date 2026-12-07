import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  FormInput,
  KeyRound,
  LayoutTemplate,
  Save,
  Settings2,
  Sliders,
} from 'lucide-react';
import { DocumentTemplateDesigner } from '../../../../components/institutional/DocumentTemplateDesigner';
import { DynamicFormBuilder } from '../../../../components/institutional/DynamicFormBuilder';
import { TargetLocationPicker } from '../../../../components/institutional/TargetLocationPicker';
import {
  OFFICIAL_DOCUMENT_CATEGORIES,
  normalizeServiceCategories,
} from '../../../../lib/documentLabels';
import {
  assertTemplateHasNoForbiddenVariables,
  createDefaultFolioConfig,
  formatFolioFromConfig,
  normalizeTemplatePages,
} from '../../../../lib/documentUtils/documentRenderer';
import { isIssuingResourceCurrentlyUsable } from '../../../../lib/firebase/services/centroFirmasHelperBridge';
import {
  DOC_EMISSION_MODE_LABELS,
  DOC_SERVICE_STATUS_LABELS,
  saveDocumentServiceConfig,
} from '../../../../lib/firebase/services/documentationService';
import { fetchAllInstitutionalStatuses } from '../../../../lib/firebase/services/adminService';
import type {
  AdminCategory,
  AdminRegistryRecord,
  DocEmissionMode,
  DocServiceStatus,
  DocumentAccessTier,
  DocumentCategory,
  DocumentFolioConfig,
  DocumentServiceRecord,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  InstitutionalStatusRecord,
  IssuingActorRecord,
  OfficialDocumentCategory,
} from '../../../../types/portal';

type ConfigTab = 'general' | 'forms' | 'designer' | 'permissions' | 'emission';

interface DocServiceConfigPanelProps {
  service: DocumentServiceRecord;
  actors: IssuingActorRecord[];
  signatures: GraphicSignatureRecord[];
  seals: InstitutionalSealRecord[];
  admins: AdminRegistryRecord[];
  actorUid: string;
  actorEmail: string;
  canManageService: boolean;
  onBack: () => void;
  onSaved: () => Promise<void>;
}

const ADMIN_CATEGORIES: { value: AdminCategory; label: string }[] = [
  { value: 'master_admin', label: 'Administrador maestro' },
  { value: 'governmental_admin', label: 'Administración gubernamental' },
  { value: 'honorific_admin', label: 'Administración honorífica' },
];

const PRIVATE_ACCESS_TIER_OPTIONS: { value: DocumentAccessTier; label: string }[] = [
  { value: 'private_owner', label: 'Personal del titular (Mis Documentos)' },
  { value: 'citizen', label: 'Ciudadanos aprobados (Mis Documentos)' },
  { value: 'political', label: 'Documentos políticos (Mi Espacio)' },
  { value: 'diplomatic', label: 'Documentos diplomáticos (Mi Espacio)' },
  { value: 'military', label: 'Documentos militares (Mi Espacio)' },
  { value: 'noble', label: 'Documentos nobiliarios (Mi Espacio)' },
  { value: 'religious', label: 'Documentos religiosos (Mi Espacio)' },
  { value: 'royal', label: 'Documentos reales (Mi Espacio)' },
];

function buildInitialDraft(service: DocumentServiceRecord): DocumentServiceRecord {
  const cloned = JSON.parse(JSON.stringify(service)) as DocumentServiceRecord;
  const pages = normalizeTemplatePages(cloned.templateConfig);
  const categories = normalizeServiceCategories(cloned);
  const folioCfg =
    cloned.folioConfig ||
    createDefaultFolioConfig(cloned.emissionConfig?.folioPrefix || cloned.code || 'UNX-DOC');

  return {
    ...cloned,
    categories,
    requiredStatusIds: Array.isArray(cloned.requiredStatusIds)
      ? cloned.requiredStatusIds
      : [],
    formSections: Array.isArray(cloned.formSections) ? cloned.formSections : [],
    folioConfig: folioCfg,
    templateConfig: {
      ...cloned.templateConfig,
      pages,
      elements: pages[0]?.elements || cloned.templateConfig.elements || [],
      templateVersion: cloned.templateConfig.templateVersion || 1,
      templateVersions: Array.isArray(cloned.templateConfig.templateVersions)
        ? cloned.templateConfig.templateVersions
        : [],
    },
  };
}

export function DocServiceConfigPanel({
  service,
  actors,
  signatures,
  seals,
  admins,
  actorUid,
  actorEmail,
  canManageService,
  onBack,
  onSaved,
}: DocServiceConfigPanelProps) {
  const [activeTab, setActiveTab] = useState<ConfigTab>('general');
  const [draft, setDraft] = useState<DocumentServiceRecord>(() => buildInitialDraft(service));

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [catalogStatuses, setCatalogStatuses] = useState<InstitutionalStatusRecord[]>([]);

  useEffect(() => {
    void fetchAllInstitutionalStatuses()
      .then((list) => setCatalogStatuses(list.filter((s) => s.isActive)))
      .catch(() => setCatalogStatuses([]));
  }, []);

  const selectedCategories: OfficialDocumentCategory[] = useMemo(
    () => normalizeServiceCategories(draft),
    [draft],
  );

  const categoriesForResourceCheck: DocumentCategory[] = useMemo(() => {
    const set = new Set<DocumentCategory>(selectedCategories);
    if (draft.category) set.add(draft.category);
    return Array.from(set);
  }, [selectedCategories, draft.category]);

  const entityActors = useMemo(
    () =>
      actors.filter(
        (a) =>
          (a.actorType === 'entity' || a.actorType === 'institution') &&
          a.status === 'active',
      ),
    [actors],
  );
  const authorityActors = useMemo(
    () =>
      actors.filter(
        (a) =>
          a.actorType === 'authority' &&
          a.status === 'active' &&
          (!draft.issuerEntityId || !a.parentEntityId || a.parentEntityId === draft.issuerEntityId),
      ),
    [actors, draft.issuerEntityId],
  );

  // Solo firmas y sellos ACTIVOS y VIGENTES de los emisores seleccionados, sin mezclar firmas personales de autoridades bajo entidades
  const eligibleSignatures = useMemo(() => {
    return signatures.filter((sig) => {
      if (!draft.issuerAuthorityId && !draft.issuerEntityId) return false;
      const matchesOwner =
        sig.ownerActorType === 'authority'
          ? Boolean(draft.issuerAuthorityId) && sig.ownerActorId === draft.issuerAuthorityId
          : (Boolean(draft.issuerAuthorityId) && sig.ownerActorId === draft.issuerAuthorityId) ||
            (Boolean(draft.issuerEntityId) && sig.ownerActorId === draft.issuerEntityId);
      if (!matchesOwner) return false;
      const ownerActor = actors.find((a) => a.actorId === sig.ownerActorId) || null;
      return isIssuingResourceCurrentlyUsable(sig, categoriesForResourceCheck, ownerActor).usable;
    });
  }, [
    signatures,
    actors,
    draft.issuerAuthorityId,
    draft.issuerEntityId,
    categoriesForResourceCheck,
  ]);

  const eligibleSeals = useMemo(() => {
    return seals.filter((seal) => {
      if (!draft.issuerEntityId && !draft.issuerAuthorityId) return false;
      const matchesOwner =
        (Boolean(draft.issuerEntityId) && seal.ownerActorId === draft.issuerEntityId) ||
        (Boolean(draft.issuerAuthorityId) && seal.ownerActorId === draft.issuerAuthorityId);
      if (!matchesOwner) return false;
      const ownerActor = actors.find((a) => a.actorId === seal.ownerActorId) || null;
      return isIssuingResourceCurrentlyUsable(seal, categoriesForResourceCheck, ownerActor).usable;
    });
  }, [
    seals,
    actors,
    draft.issuerEntityId,
    draft.issuerAuthorityId,
    categoriesForResourceCheck,
  ]);

  const updateFolioConfig = (patch: Partial<DocumentFolioConfig>) => {
    setDraft((prev) => {
      const current =
        prev.folioConfig ||
        createDefaultFolioConfig(
          prev.emissionConfig?.folioPrefix || prev.code || 'UNX-DOC',
        );
      const nextFolio: DocumentFolioConfig = { ...current, ...patch };
      return {
        ...prev,
        folioConfig: nextFolio,
        emissionConfig: {
          ...prev.emissionConfig,
          folioPrefix: nextFolio.prefix,
        },
      };
    });
  };

  const handleSave = async () => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    if (selectedCategories.length === 0) {
      setErrorMsg(
        'Debe asignar al menos una categoría documental oficial en la pestaña A. General.',
      );
      setActiveTab('general');
      return;
    }
    if (draft.emissionConfig.defaultAccessTier === 'public') {
      setErrorMsg(
        'Por privacidad institucional, el acceso predeterminado no puede ser "public". Seleccione un nivel privado o especializado en la pestaña E. Emisión.',
      );
      setActiveTab('emission');
      return;
    }
    try {
      assertTemplateHasNoForbiddenVariables(draft.templateConfig);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Plantilla inválida.');
      return;
    }

    setSaving(true);
    try {
      await saveDocumentServiceConfig(service, draft, actorUid, actorEmail);
      setFeedbackMsg(
        'Configuración del servicio documental guardada correctamente.',
      );
      await onSaved();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No fue posible guardar los cambios.',
      );
    } finally {
      setSaving(false);
    }
  };

  const toggleCategory = (cat: OfficialDocumentCategory) => {
    const next = selectedCategories.includes(cat)
      ? selectedCategories.filter((c) => c !== cat)
      : [...selectedCategories, cat];
    setDraft((prev) => ({
      ...prev,
      categories: next,
      category: next[0] || prev.category,
      needsCategoryReview: next.length === 0,
    }));
  };

  return (
    <div className="space-y-5">
      {/* Cabecera del mini-panel */}
      <div className="bg-surface border border-hairline rounded-sm p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sovereign-blue hover:text-navy-deep mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver al módulo Documentación
          </button>
          <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
            {draft.code} · {DOC_SERVICE_STATUS_LABELS[draft.status]} · Plantilla v
            {draft.templateConfig.templateVersion || 1}
          </div>
          <h3 className="font-serif text-xl text-navy-deep mt-0.5">{draft.name}</h3>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <select
            disabled={!canManageService}
            value={draft.status}
            onChange={(e) =>
              setDraft((prev) => ({
                ...prev,
                status: e.target.value as DocServiceStatus,
              }))
            }
            className="min-h-[40px] px-3 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-navy-deep"
          >
            <option value="created">Creado (sin configurar)</option>
            <option value="configured">Configurado (pendiente de habilitar)</option>
            <option value="enabled">Habilitado (emisión interna/manual)</option>
            <option value="published">Publicado en ubicación destino</option>
            <option value="disabled">Deshabilitado</option>
            <option value="archived">Archivado</option>
          </select>

          {canManageService && (
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Guardando...' : 'Guardar configuración'}
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-300 text-red-900 text-xs px-4 py-3 rounded-sm flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
      {feedbackMsg && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs px-4 py-3 rounded-sm flex items-start gap-2">
          <Check className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Estrictamente 5 pestañas oficiales */}
      <div className="flex flex-wrap gap-2 border-b border-hairline pb-3">
        {(
          [
            { key: 'general', label: 'A. General', icon: Settings2 },
            { key: 'forms', label: 'B. Formularios', icon: FormInput },
            { key: 'designer', label: 'C. Diseñador de documentos', icon: LayoutTemplate },
            { key: 'permissions', label: 'D. Permisos', icon: KeyRound },
            { key: 'emission', label: 'E. Emisión', icon: Sliders },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-sm cursor-pointer ${
                activeTab === tab.key
                  ? 'bg-sovereign-blue text-white'
                  : 'bg-surface border border-hairline text-navy-deep hover:bg-canvas'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* A. GENERAL */}
      {activeTab === 'general' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-5">
          {/* 1. Identificación y Categorías */}
          <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-4">
            <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
              1. Identificación y categorías documentales oficiales
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">Código oficial</span>
                <input
                  type="text"
                  value={draft.code}
                  onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm font-mono"
                />
              </label>
              <label className="text-xs space-y-1 sm:col-span-2">
                <span className="font-semibold text-navy-deep block">
                  Nombre oficial del servicio documental
                </span>
                <input
                  type="text"
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
                />
              </label>
            </div>

            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-navy-deep">
                  Categorías documentales oficiales * (7 categorías — selección múltiple)
                </span>
                {(draft.needsCategoryReview || selectedCategories.length === 0) && (
                  <span className="text-[11px] font-semibold text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-sm">
                    Requiere revisión manual de categoría
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {OFFICIAL_DOCUMENT_CATEGORIES.map((cat) => {
                  const checked = selectedCategories.includes(cat.value);
                  return (
                    <label
                      key={cat.value}
                      className={`inline-flex items-center gap-2 px-3 py-1.5 text-xs border rounded-sm cursor-pointer ${
                        checked
                          ? 'bg-sovereign-blue text-white border-sovereign-blue font-semibold'
                          : 'bg-surface border-hairline text-navy-deep hover:bg-white'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleCategory(cat.value)}
                      />
                      <span>{cat.label}</span>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2. Presentación y Reglas */}
          <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-4">
            <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
              2. Presentación en el portal y requisitos
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">Etiqueta superior</span>
                <input
                  type="text"
                  value={draft.eyebrow}
                  onChange={(e) => setDraft({ ...draft, eyebrow: e.target.value })}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">Texto de botón / CTA</span>
                <input
                  type="text"
                  value={draft.ctaLabel}
                  onChange={(e) => setDraft({ ...draft, ctaLabel: e.target.value })}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
                />
              </label>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <label className="text-xs space-y-1 block">
                <span className="font-semibold text-navy-deep block">Descripción breve</span>
                <textarea
                  rows={3}
                  value={draft.shortDescription}
                  onChange={(e) => setDraft({ ...draft, shortDescription: e.target.value })}
                  className="w-full px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
                />
              </label>
              <label className="text-xs space-y-1 block">
                <span className="font-semibold text-navy-deep block">
                  Reglas generales y requisitos documentales
                </span>
                <textarea
                  rows={3}
                  value={draft.generalRules}
                  onChange={(e) => setDraft({ ...draft, generalRules: e.target.value })}
                  className="w-full px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
                />
              </label>
            </div>
          </div>

          {/* 3. Selección desde Centro de Firmas y Sellos */}
          <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-3">
            <div className="border-b border-hairline pb-2">
              <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep">
                3. Entidad y autoridad emisora (Centro de Firmas y Sellos)
              </div>
              <p className="text-xs text-ink-muted mt-0.5">
                Solo pueden asignarse entidades y autoridades activas registradas en
                Centro de Firmas y Sellos.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Entidad / Institución emisora *
                </span>
                <select
                  value={draft.issuerEntityId}
                  onChange={(e) => {
                    const nextEntityId = e.target.value;
                    const matched = entityActors.find((a) => a.actorId === nextEntityId);
                    const curAuth = actors.find(
                      (a) => a.actorId === draft.issuerAuthorityId,
                    );
                    const keepAuth =
                      !nextEntityId ||
                      !curAuth?.parentEntityId ||
                      curAuth.parentEntityId === nextEntityId;
                    setDraft({
                      ...draft,
                      issuerEntityId: nextEntityId,
                      issuerEntityName: matched?.name || '',
                      ...(keepAuth
                        ? {}
                        : {
                            issuerAuthorityId: '',
                            issuerAuthorityName: '',
                            issuerAuthorityTitle: '',
                          }),
                    });
                  }}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
                >
                  <option value="">Seleccione entidad emisora activa...</option>
                  {entityActors.map((a) => (
                    <option key={a.actorId} value={a.actorId}>
                      {a.name} ({a.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Autoridad emisora titular *
                </span>
                <select
                  value={draft.issuerAuthorityId}
                  onChange={(e) => {
                    const matched = authorityActors.find(
                      (a) => a.actorId === e.target.value,
                    );
                    setDraft({
                      ...draft,
                      issuerAuthorityId: e.target.value,
                      issuerAuthorityName: matched?.holderName || matched?.name || '',
                      issuerAuthorityTitle: matched?.officialTitle || matched?.name || '',
                    });
                  }}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
                >
                  <option value="">Seleccione autoridad emisora activa...</option>
                  {authorityActors.map((a) => (
                    <option key={a.actorId} value={a.actorId}>
                      {a.name} — {a.holderName || a.officialTitle} ({a.code})
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          {/* 4. Configuración de Folios */}
          <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
              <div>
                <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep">
                  4. Foliado oficial automático (servidor)
                </div>
                <p className="text-xs text-ink-muted mt-0.5">
                  Tokens soportados:{' '}
                  <code className="font-mono">{'{PREFIX}'}</code>,{' '}
                  <code className="font-mono">{'{YYYY}'}</code>,{' '}
                  <code className="font-mono">{'{YY}'}</code>,{' '}
                  <code className="font-mono">{'{SEQ}'}</code>.
                </p>
              </div>
              <div className="bg-surface border border-hairline px-3 py-1.5 rounded-sm text-xs">
                <span className="text-ink-muted">Siguiente folio previsto: </span>
                <span className="font-mono font-semibold text-sovereign-blue">
                  {formatFolioFromConfig(draft.folioConfig)}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="font-semibold text-navy-deep block">Prefijo</span>
                <input
                  type="text"
                  value={draft.folioConfig?.prefix || ''}
                  onChange={(e) =>
                    updateFolioConfig({ prefix: e.target.value.toUpperCase() })
                  }
                  placeholder="UNX-DOC"
                  className="w-full min-h-[38px] px-2.5 py-1.5 border border-hairline rounded-sm bg-surface font-mono"
                />
              </label>
              <label className="space-y-1 sm:col-span-2">
                <span className="font-semibold text-navy-deep block">Patrón de folio</span>
                <input
                  type="text"
                  value={draft.folioConfig?.pattern || '{PREFIX}-{YYYY}-{SEQ}'}
                  onChange={(e) => updateFolioConfig({ pattern: e.target.value })}
                  placeholder="{PREFIX}-{YYYY}-{SEQ}"
                  className="w-full min-h-[38px] px-2.5 py-1.5 border border-hairline rounded-sm bg-surface font-mono"
                />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="font-semibold text-navy-deep block">Consecutivo</span>
                  <input
                    type="number"
                    min={1}
                    value={draft.folioConfig?.nextConsecutive ?? 1}
                    onChange={(e) =>
                      updateFolioConfig({
                        nextConsecutive: Math.max(1, Number(e.target.value) || 1),
                      })
                    }
                    className="w-full min-h-[38px] px-2 py-1.5 border border-hairline rounded-sm bg-surface font-mono"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-semibold text-navy-deep block">Dígitos</span>
                  <input
                    type="number"
                    min={2}
                    max={8}
                    value={draft.folioConfig?.padding ?? 4}
                    onChange={(e) =>
                      updateFolioConfig({
                        padding: Math.min(8, Math.max(2, Number(e.target.value) || 4)),
                      })
                    }
                    className="w-full min-h-[38px] px-2 py-1.5 border border-hairline rounded-sm bg-surface font-mono"
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-wrap gap-4 text-xs pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.folioConfig?.annualReset ?? true}
                  onChange={(e) =>
                    updateFolioConfig({ annualReset: e.target.checked })
                  }
                />
                <span>Reiniciar consecutivo anualmente al cambiar de año</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.folioConfig?.allowManualOverride ?? false}
                  onChange={(e) =>
                    updateFolioConfig({ allowManualOverride: e.target.checked })
                  }
                />
                <span>
                  Permitir sobrescritura manual de folio/fecha en casos excepcionales (con
                  justificación obligatoria)
                </span>
              </label>
            </div>
          </div>

          {/* 5. Ubicación de destino */}
          <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-3">
            <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
              5. Ubicaciones de destino y accesibilidad
            </div>
            <TargetLocationPicker
              locations={draft.locations}
              allowedAccountCategories={draft.allowedAccountCategories}
              onChangeLocations={(next) => setDraft({ ...draft, locations: next })}
              onChangeCategories={(next) =>
                setDraft({ ...draft, allowedAccountCategories: next })
              }
            />
          </div>
        </div>
      )}

      {/* B. FORMULARIOS */}
      {activeTab === 'forms' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
          <label className="flex items-center gap-2 text-xs font-semibold text-navy-deep bg-canvas border border-hairline p-3 rounded-sm">
            <input
              type="checkbox"
              checked={draft.requiresForm}
              onChange={(e) => setDraft({ ...draft, requiresForm: e.target.checked })}
            />
            <span>
              Requerir formulario de captura de datos (tanto en solicitudes de usuarios como
              en emisión manual administrativa)
            </span>
          </label>

          <DynamicFormBuilder
            fields={draft.formFields}
            sections={draft.formSections || []}
            onChange={(nextFields) => setDraft({ ...draft, formFields: nextFields })}
            onChangeSections={(nextSections) =>
              setDraft({ ...draft, formSections: nextSections })
            }
            title="Campos dinámicos y secciones del documento"
            helperText="Configure secciones, validaciones, condicionales y claves {{variable}} utilizables en el Diseñador de documentos."
            variableHintPrefix="campo_"
          />
        </div>
      )}

      {/* C. DISEÑADOR DE DOCUMENTOS */}
      {activeTab === 'designer' && (
        <DocumentTemplateDesigner
          templateConfig={draft.templateConfig}
          onChangeTemplateConfig={(nextTemplate) =>
            setDraft((prev) => ({ ...prev, templateConfig: nextTemplate }))
          }
          documentTitle={draft.name}
          folioPreview={formatFolioFromConfig(draft.folioConfig)}
          verificationCodePreview="UNX-MUESTRA-0000"
          issuerEntityName={draft.issuerEntityName}
          issuerAuthorityName={draft.issuerAuthorityName}
          issuerAuthorityTitle={draft.issuerAuthorityTitle}
          allSignatures={signatures}
          allSeals={seals}
          eligibleSignatures={eligibleSignatures}
          eligibleSeals={eligibleSeals}
          actorUid={actorUid}
          formFields={draft.formFields}
          formSections={draft.formSections || []}
          includeFormVariables
          showVersionHistoryControls
          onFeedback={(msg) => {
            setErrorMsg(null);
            setFeedbackMsg(msg);
          }}
          onError={(err) => {
            setFeedbackMsg(null);
            setErrorMsg(err);
          }}
        />
      )}

      {/* D. PERMISOS */}
      {activeTab === 'permissions' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-5 text-xs">
          <div className="bg-canvas border border-hairline p-3.5 rounded-sm text-ink-muted">
            <strong className="text-navy-deep">Seguridad de privilegios:</strong> Editar la
            configuración visual o técnica de un servicio nunca eleva los permisos del
            editor ni autoriza emitir sin tener la facultad administrativa en el servidor.
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="space-y-2 border border-hairline p-3.5 rounded-sm bg-canvas">
              <div className="font-semibold text-navy-deep">
                Categorías autorizadas para emitir manualmente
              </div>
              {ADMIN_CATEGORIES.map((cat) => {
                const checked = draft.emissionConfig.allowedEmitterCategories.includes(
                  cat.value,
                );
                return (
                  <label key={cat.value} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? draft.emissionConfig.allowedEmitterCategories.filter(
                              (c) => c !== cat.value,
                            )
                          : [...draft.emissionConfig.allowedEmitterCategories, cat.value];
                        setDraft({
                          ...draft,
                          emissionConfig: {
                            ...draft.emissionConfig,
                            allowedEmitterCategories: next,
                          },
                        });
                      }}
                    />
                    <span>{cat.label}</span>
                  </label>
                );
              })}
            </div>

            <div className="space-y-2 border border-hairline p-3.5 rounded-sm bg-canvas">
              <div className="font-semibold text-navy-deep">
                Categorías autorizadas para aprobar solicitudes
              </div>
              {ADMIN_CATEGORIES.map((cat) => {
                const checked = draft.emissionConfig.allowedApproverCategories.includes(
                  cat.value,
                );
                return (
                  <label key={cat.value} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? draft.emissionConfig.allowedApproverCategories.filter(
                              (c) => c !== cat.value,
                            )
                          : [...draft.emissionConfig.allowedApproverCategories, cat.value];
                        setDraft({
                          ...draft,
                          emissionConfig: {
                            ...draft.emissionConfig,
                            allowedApproverCategories: next,
                          },
                        });
                      }}
                    />
                    <span>{cat.label}</span>
                  </label>
                );
              })}
            </div>

            <div className="space-y-2 border border-hairline p-3.5 rounded-sm bg-canvas">
              <div className="font-semibold text-navy-deep">
                Categorías autorizadas para anular / revocar y reexpedir
              </div>
              {ADMIN_CATEGORIES.map((cat) => {
                const checked = draft.emissionConfig.allowedAnnullerCategories.includes(
                  cat.value,
                );
                return (
                  <label key={cat.value} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? draft.emissionConfig.allowedAnnullerCategories.filter(
                              (c) => c !== cat.value,
                            )
                          : [...draft.emissionConfig.allowedAnnullerCategories, cat.value];
                        setDraft({
                          ...draft,
                          emissionConfig: {
                            ...draft.emissionConfig,
                            allowedAnnullerCategories: next,
                            allowedReissuerCategories: next,
                          },
                        });
                      }}
                    />
                    <span>{cat.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {admins.length > 0 && (
            <div className="space-y-2 border border-hairline p-4 rounded-sm bg-canvas">
              <div className="font-semibold text-navy-deep">
                Operadores administrativos específicos autorizados para emitir manualmente este
                servicio (si no marca ninguno, rigen las categorías superiores)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {admins.map((adm) => {
                  const checked =
                    draft.servicePermissions.allowManualByAdminUids.includes(adm.uid);
                  return (
                    <label key={adm.uid} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const next = checked
                            ? draft.servicePermissions.allowManualByAdminUids.filter(
                                (u) => u !== adm.uid,
                              )
                            : [...draft.servicePermissions.allowManualByAdminUids, adm.uid];
                          setDraft({
                            ...draft,
                            servicePermissions: {
                              ...draft.servicePermissions,
                              allowManualByAdminUids: next,
                            },
                          });
                        }}
                      />
                      <span>
                        {adm.operatorName || adm.displayName} ({adm.email})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="space-y-2 border border-hairline p-4 rounded-sm bg-canvas">
            <div className="font-semibold text-navy-deep">
              Condiciones institucionales requeridas para solicitar (Estados Institucionales — opcional)
            </div>
            <p className="text-ink-muted">
              Si selecciona una o más condiciones, el usuario deberá contar con todas ellas vigentes en su cuenta para poder solicitar este servicio en Mi Espacio.
            </p>
            {catalogStatuses.length === 0 ? (
              <p className="text-ink-muted italic">
                No hay condiciones institucionales activas registradas en el módulo Estados Institucionales.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                {catalogStatuses.map((st) => {
                  const selectedReq = (draft.requiredStatusIds || []).includes(st.statusId);
                  return (
                    <label
                      key={st.statusId}
                      className={`flex items-start gap-2 p-2.5 border rounded-sm cursor-pointer ${
                        selectedReq
                          ? 'bg-surface border-sovereign-blue font-semibold text-navy-deep'
                          : 'bg-surface border-hairline text-ink'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={selectedReq}
                        onChange={() => {
                          const current = draft.requiredStatusIds || [];
                          const next = selectedReq
                            ? current.filter((id) => id !== st.statusId)
                            : [...current, st.statusId];
                          setDraft({ ...draft, requiredStatusIds: next });
                        }}
                        className="mt-0.5"
                      />
                      <span className="min-w-0">
                        <span className="block">{st.name}</span>
                        <span className="font-mono text-[11px] text-ink-muted block">
                          {st.code}
                        </span>
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* E. EMISIÓN */}
      {activeTab === 'emission' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-5">
          {draft.emissionConfig.defaultAccessTier === 'public' && (
            <div className="border border-amber-300 bg-amber-50 text-amber-950 p-3 rounded-sm text-xs">
              Este servicio heredó un nivel de acceso «Público» ya deshabilitado por
              política de privacidad. Seleccione un nivel privado o especializado abajo
              antes de guardar.
            </div>
          )}

          <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-3">
            <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
              1. Privacidad y destino en Mi Espacio
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Nivel de acceso predeterminado del documento emitido *
                </span>
                <select
                  value={
                    draft.emissionConfig.defaultAccessTier === 'public'
                      ? ''
                      : draft.emissionConfig.defaultAccessTier === 'clergy'
                        ? 'religious'
                        : draft.emissionConfig.defaultAccessTier
                  }
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      emissionConfig: {
                        ...draft.emissionConfig,
                        defaultAccessTier: e.target.value as DocumentAccessTier,
                      },
                    })
                  }
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
                >
                  {draft.emissionConfig.defaultAccessTier === 'public' && (
                    <option value="">-- Seleccione nivel permitido --</option>
                  )}
                  {PRIVATE_ACCESS_TIER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>

              <div className="text-xs bg-surface border border-hairline p-3 rounded-sm flex flex-col justify-center">
                <span className="text-ink-muted">Folio activo configurado en General:</span>
                <span className="font-mono font-semibold text-navy-deep mt-0.5">
                  {formatFolioFromConfig(draft.folioConfig)}
                </span>
              </div>
            </div>
          </div>

          <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-3 text-xs">
            <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
              2. Modos de emisión permitidos
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(Object.keys(DOC_EMISSION_MODE_LABELS) as DocEmissionMode[]).map((mode) => {
                const checked = draft.emissionConfig.allowedModes.includes(mode);
                return (
                  <label
                    key={mode}
                    className="flex items-start gap-2 border border-hairline bg-surface p-3 rounded-sm cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const next = checked
                          ? draft.emissionConfig.allowedModes.filter((m) => m !== mode)
                          : [...draft.emissionConfig.allowedModes, mode];
                        setDraft({
                          ...draft,
                          emissionConfig: {
                            ...draft.emissionConfig,
                            allowedModes: next,
                          },
                        });
                      }}
                      className="mt-0.5"
                    />
                    <span>{DOC_EMISSION_MODE_LABELS[mode]}</span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="border border-hairline bg-canvas p-4 rounded-sm space-y-3 text-xs">
            <div className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
              3. Controles de flujo administrativo
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex items-center gap-2 border border-hairline bg-surface p-3 rounded-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.emissionConfig.requiresPriorRequest}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      emissionConfig: {
                        ...draft.emissionConfig,
                        requiresPriorRequest: e.target.checked,
                      },
                    })
                  }
                />
                <span>Requiere solicitud previa</span>
              </label>
              <label className="flex items-center gap-2 border border-hairline bg-surface p-3 rounded-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.emissionConfig.requiresReview}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      emissionConfig: {
                        ...draft.emissionConfig,
                        requiresReview: e.target.checked,
                      },
                    })
                  }
                />
                <span>Requiere revisión administrativa</span>
              </label>
              <label className="flex items-center gap-2 border border-hairline bg-surface p-3 rounded-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={draft.emissionConfig.requiresApproval}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      emissionConfig: {
                        ...draft.emissionConfig,
                        requiresApproval: e.target.checked,
                      },
                    })
                  }
                />
                <span>Requiere aprobación expresa</span>
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
