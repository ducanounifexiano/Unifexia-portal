import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Hash,
  History,
  Info,
  Save,
  Settings2,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { formatFolioFromConfig } from '../../../../lib/documentUtils/documentRenderer';
import {
  INSTITUTIONAL_DOC_TYPE_STATUS_LABELS,
  INSTITUTIONAL_DOC_VISIBILITY_LABELS,
  createDefaultInstitutionalDocFolioConfig,
} from '../../../../lib/institutionalDocsLogic';
import {
  PUBLIC_PORTAL_DESTINATIONS,
  getPortalDestinationByKey,
} from '../../../../lib/portalDestinations';
import { saveInstitutionalDocTypeConfig } from '../../../../lib/firebase/services/institutionalDocsService';
import type {
  InstitutionalDocCategoryRecord,
  InstitutionalDocFolioConfig,
  InstitutionalDocTypeOtherParams,
  InstitutionalDocTypeRecord,
  InstitutionalDocTypeStatus,
  InstitutionalDocumentVisibility,
  IssuingActorRecord,
} from '../../../../types/portal';

interface DocTypeConfigViewProps {
  docType: InstitutionalDocTypeRecord;
  categories: InstitutionalDocCategoryRecord[];
  actors: IssuingActorRecord[];
  actorUid: string;
  actorEmail: string;
  actorName: string;
  onBack: () => void;
  onSaved: (updated: InstitutionalDocTypeRecord) => Promise<void>;
}

export function DocTypeConfigView({
  docType,
  categories,
  actors,
  actorUid,
  actorEmail,
  actorName,
  onBack,
  onSaved,
}: DocTypeConfigViewProps) {
  const [name, setName] = useState(docType.name);
  const [code, setCode] = useState(docType.code);
  const [description, setDescription] = useState(docType.description || '');
  const [status, setStatus] = useState<InstitutionalDocTypeStatus>(docType.status);
  const [allowedCategoryIds, setAllowedCategoryIds] = useState<string[]>(
    docType.allowedCategoryIds || [],
  );
  const [complementaryInfo, setComplementaryInfo] = useState(
    docType.complementaryInfo || '',
  );

  const [folioConfig, setFolioConfig] = useState<InstitutionalDocFolioConfig>(() => ({
    ...createDefaultInstitutionalDocFolioConfig(docType.code),
    ...(docType.folioConfig || {}),
  }));

  const [allowedEntityIds, setAllowedEntityIds] = useState<string[]>(
    docType.allowedEntityIds || [],
  );
  const [allowedAuthorityIds, setAllowedAuthorityIds] = useState<string[]>(
    docType.allowedAuthorityIds || [],
  );

  const [otherParams, setOtherParams] = useState<InstitutionalDocTypeOtherParams>(() => ({
    defaultVisibility: docType.otherParams?.defaultVisibility || 'public',
    requireVerificationRecord: docType.otherParams?.requireVerificationRecord !== false,
    defaultTargetPageKey: docType.otherParams?.defaultTargetPageKey || 'leyes',
    defaultTargetSubpageKey: docType.otherParams?.defaultTargetSubpageKey || '',
    allowHistoricalDates: docType.otherParams?.allowHistoricalDates !== false,
    notes: docType.otherParams?.notes || '',
  }));

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );
  const [showHistory, setShowHistory] = useState(false);

  const allEntities = useMemo(
    () =>
      actors.filter(
        (a) =>
          a.status === 'active' &&
          (a.actorType === 'entity' || a.actorType === 'institution'),
      ),
    [actors],
  );

  const allAuthorities = useMemo(
    () => actors.filter((a) => a.status === 'active' && a.actorType === 'authority'),
    [actors],
  );

  const visibleAuthorities = useMemo(() => {
    if (allowedEntityIds.length === 0) return allAuthorities;
    const allowedSet = new Set(allowedEntityIds);
    return allAuthorities.filter(
      (auth) => !auth.parentEntityId || allowedSet.has(auth.parentEntityId),
    );
  }, [allAuthorities, allowedEntityIds]);

  const currentDest = useMemo(
    () => getPortalDestinationByKey(otherParams.defaultTargetPageKey),
    [otherParams.defaultTargetPageKey],
  );

  const liveFolioPreview = useMemo(
    () =>
      formatFolioFromConfig(
        folioConfig,
        folioConfig.nextConsecutive || 1,
        folioConfig.annualReset ? new Date().getFullYear() : folioConfig.year,
      ),
    [folioConfig],
  );

  const toggleCategory = (id: string) => {
    setAllowedCategoryIds((prev) =>
      prev.includes(id) ? prev.filter((c) => c !== id) : [...prev, id],
    );
  };

  const toggleEntity = (entityId: string) => {
    setAllowedEntityIds((prev) => {
      const next = prev.includes(entityId)
        ? prev.filter((id) => id !== entityId)
        : [...prev, entityId];

      // Si restringimos entidades, depuramos autoridades de entidades ya excluidas
      if (next.length > 0) {
        const nextEntitySet = new Set(next);
        setAllowedAuthorityIds((prevAuth) =>
          prevAuth.filter((authId) => {
            const authObj = allAuthorities.find((a) => a.actorId === authId);
            return !authObj?.parentEntityId || nextEntitySet.has(authObj.parentEntityId);
          }),
        );
      }
      return next;
    });
  };

  const toggleAuthority = (authorityId: string) => {
    setAllowedAuthorityIds((prev) =>
      prev.includes(authorityId)
        ? prev.filter((id) => id !== authorityId)
        : [...prev, authorityId],
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!name.trim() || !code.trim()) {
      setFeedback({
        type: 'err',
        text: 'El nombre y el identificador interno único de la ficha son obligatorios.',
      });
      return;
    }

    setSaving(true);
    try {
      const updated = await saveInstitutionalDocTypeConfig({
        existing: docType,
        code,
        name,
        description,
        status,
        allowedCategoryIds,
        complementaryInfo,
        folioConfig,
        allowedEntityIds,
        allowedAuthorityIds,
        otherParams,
        actorUid,
        actorEmail,
        actorName,
      });
      setFeedback({
        type: 'ok',
        text: 'Configuración de la ficha guardada correctamente.',
      });
      await onSaved(updated);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible guardar la configuración de la ficha.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 min-w-0">
      <div className="bg-surface border border-hairline rounded-sm p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sovereign-blue hover:text-navy-deep mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver a Documentos Institucionales
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-serif text-xl sm:text-2xl text-navy-deep">
              Configuración de ficha: {docType.name}
            </h2>
            <span className="font-mono text-xs px-2 py-0.5 border border-hairline bg-canvas text-sovereign-blue rounded-sm">
              {docType.code}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-ink-muted mt-1">
            Defina categorías disponibles, foliación automática, entidades y autoridades del Centro de Firmas y Sellos y parámetros operativos.
          </p>
        </div>

        <button
          type="submit"
          disabled={saving}
          className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
        >
          <Save className="w-3.5 h-3.5" />
          {saving ? 'Guardando...' : 'Guardar configuración'}
        </button>
      </div>

      {feedback && (
        <div
          className={`border px-4 py-3 rounded-sm text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* 1. Información general */}
      <section className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
        <div className="border-b border-hairline pb-2.5 flex items-center gap-2">
          <Info className="w-4 h-4 text-sovereign-blue" />
          <h3 className="font-serif text-lg text-navy-deep">1. Información general</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">Nombre de la ficha *</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
            />
          </label>

          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">
              Identificador interno único *
            </span>
            <input
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono uppercase rounded-sm"
            />
          </label>

          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">Estado de la ficha</span>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as InstitutionalDocTypeStatus)}
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
            >
              {Object.entries(INSTITUTIONAL_DOC_TYPE_STATUS_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs space-y-1 sm:col-span-3">
            <span className="font-semibold text-navy-deep block">Descripción</span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
            />
          </label>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-navy-deep">
            Categorías documentales disponibles para esta ficha
          </div>
          <p className="text-[11px] text-ink-muted">
            Si no marca ninguna categoría específica, se ofrecerán todas las categorías activas del catálogo al incorporar documentos.
          </p>
          {categories.length === 0 ? (
            <div className="border border-hairline bg-canvas p-3 text-xs text-ink-muted rounded-sm">
              No hay categorías documentales registradas todavía. Puede crearlas desde «Gestión de categorías y fichas».
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {categories.map((cat) => {
                const checked = allowedCategoryIds.includes(cat.categoryId);
                return (
                  <label
                    key={cat.categoryId}
                    className={`flex items-start gap-2.5 p-2.5 border rounded-sm text-xs cursor-pointer ${
                      checked
                        ? 'border-sovereign-blue bg-sovereign-blue/5'
                        : 'border-hairline bg-canvas'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleCategory(cat.categoryId)}
                      className="mt-0.5 h-4 w-4 accent-sovereign-blue"
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-navy-deep break-words">
                        {cat.name}
                      </div>
                      <div className="text-[11px] font-mono text-ink-muted">
                        {cat.code} · {cat.isActive ? 'Activa' : 'Inactiva'}
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <label className="text-xs space-y-1 block">
          <span className="font-semibold text-navy-deep block">
            Información complementaria de la ficha
          </span>
          <textarea
            rows={2}
            value={complementaryInfo}
            onChange={(e) => setComplementaryInfo(e.target.value)}
            placeholder="Lineamientos internos, alcance institucional o indicaciones para operadores..."
            className="w-full border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
          />
        </label>
      </section>

      {/* 2. Folio automático configurable */}
      <section className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
        <div className="border-b border-hairline pb-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Hash className="w-4 h-4 text-sovereign-blue" />
            <h3 className="font-serif text-lg text-navy-deep">
              2. Folio automático configurable
            </h3>
          </div>
          <div className="text-xs bg-canvas border border-hairline px-3 py-1 rounded-sm">
            Ejemplo próximo folio:{' '}
            <span className="font-mono font-semibold text-sovereign-blue">
              {liveFolioPreview}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">Prefijo *</span>
            <input
              type="text"
              value={folioConfig.prefix}
              onChange={(e) =>
                setFolioConfig((p) => ({
                  ...p,
                  prefix: e.target.value.toUpperCase(),
                }))
              }
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono uppercase rounded-sm"
            />
          </label>

          <label className="text-xs space-y-1 lg:col-span-2">
            <span className="font-semibold text-navy-deep block">Formato del folio *</span>
            <input
              type="text"
              value={folioConfig.pattern}
              onChange={(e) =>
                setFolioConfig((p) => ({ ...p, pattern: e.target.value }))
              }
              placeholder="{PREFIX}-{YYYY}-{SEQ}"
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono rounded-sm"
            />
          </label>

          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">Año base</span>
            <input
              type="number"
              min={2000}
              max={2200}
              value={folioConfig.year}
              onChange={(e) =>
                setFolioConfig((p) => ({
                  ...p,
                  year: Number(e.target.value) || new Date().getFullYear(),
                }))
              }
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono rounded-sm"
            />
          </label>

          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">
              Numeración consecutiva
            </span>
            <input
              type="number"
              min={1}
              value={folioConfig.nextConsecutive}
              onChange={(e) =>
                setFolioConfig((p) => ({
                  ...p,
                  nextConsecutive: Math.max(1, Number(e.target.value) || 1),
                }))
              }
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono rounded-sm"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">
              Dígitos del consecutivo (2 a 8)
            </span>
            <input
              type="number"
              min={2}
              max={8}
              value={folioConfig.padding}
              onChange={(e) =>
                setFolioConfig((p) => ({
                  ...p,
                  padding: Math.min(8, Math.max(2, Number(e.target.value) || 4)),
                }))
              }
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono rounded-sm"
            />
          </label>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-navy-deep pb-2 cursor-pointer">
            <input
              type="checkbox"
              checked={folioConfig.annualReset}
              onChange={(e) =>
                setFolioConfig((p) => ({ ...p, annualReset: e.target.checked }))
              }
              className="h-4 w-4 accent-sovereign-blue"
            />
            Reinicio anual automático al cambiar de año
          </label>

          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">
              Nota de foliación (opcional)
            </span>
            <input
              type="text"
              value={folioConfig.presentationNote || ''}
              onChange={(e) =>
                setFolioConfig((p) => ({ ...p, presentationNote: e.target.value }))
              }
              placeholder="Ej. Tokens: {PREFIX}, {YYYY}, {SEQ}"
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
            />
          </label>
        </div>
      </section>

      {/* 3. Entidades emisoras */}
      <section className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
        <div className="border-b border-hairline pb-2.5 flex items-center gap-2">
          <Building2 className="w-4 h-4 text-sovereign-blue" />
          <h3 className="font-serif text-lg text-navy-deep">
            3. Entidades emisoras (Centro de Firmas y Sellos)
          </h3>
        </div>
        <p className="text-xs text-ink-muted">
          Seleccione las entidades o instituciones habilitadas para emitir documentos bajo esta ficha. Si no selecciona ninguna, estarán disponibles todas las entidades activas del Centro de Firmas y Sellos.
        </p>

        {allEntities.length === 0 ? (
          <div className="border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 rounded-sm">
            No existen entidades o instituciones activas registradas en Centro de Firmas y Sellos.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {allEntities.map((ent) => {
              const checked = allowedEntityIds.includes(ent.actorId);
              return (
                <label
                  key={ent.actorId}
                  className={`flex items-start gap-2.5 p-3 border rounded-sm text-xs cursor-pointer ${
                    checked
                      ? 'border-sovereign-blue bg-sovereign-blue/5'
                      : 'border-hairline bg-canvas'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleEntity(ent.actorId)}
                    className="mt-0.5 h-4 w-4 accent-sovereign-blue"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-navy-deep break-words">
                      {ent.name}
                    </div>
                    <div className="text-[11px] font-mono text-ink-muted">
                      {ent.code} · {ent.actorType === 'institution' ? 'Institución' : 'Entidad'}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Autoridades emisoras */}
      <section className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
        <div className="border-b border-hairline pb-2.5 flex items-center gap-2">
          <UserCheck className="w-4 h-4 text-sovereign-blue" />
          <h3 className="font-serif text-lg text-navy-deep">
            4. Autoridades emisoras vinculadas (Centro de Firmas y Sellos)
          </h3>
        </div>
        <p className="text-xs text-ink-muted">
          Autoridades activas pertenecientes a las entidades seleccionadas. Al incorporar un documento, solo se mostrarán autoridades compatibles con la entidad emisora elegida.
        </p>

        {visibleAuthorities.length === 0 ? (
          <div className="border border-hairline bg-canvas p-3 text-xs text-ink-muted rounded-sm">
            No hay autoridades activas vinculadas a las entidades seleccionadas.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {visibleAuthorities.map((auth) => {
              const checked = allowedAuthorityIds.includes(auth.actorId);
              return (
                <label
                  key={auth.actorId}
                  className={`flex items-start gap-2.5 p-3 border rounded-sm text-xs cursor-pointer ${
                    checked
                      ? 'border-sovereign-blue bg-sovereign-blue/5'
                      : 'border-hairline bg-canvas'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleAuthority(auth.actorId)}
                    className="mt-0.5 h-4 w-4 accent-sovereign-blue"
                  />
                  <div className="min-w-0">
                    <div className="font-semibold text-navy-deep break-words">
                      {auth.holderName || auth.name}
                    </div>
                    <div className="text-[11px] text-ink-muted break-words">
                      {auth.officialTitle || auth.name}
                    </div>
                    <div className="text-[11px] font-mono text-sovereign-blue mt-0.5">
                      {auth.parentEntityName
                        ? `Entidad: ${auth.parentEntityName}`
                        : auth.code}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </section>

      {/* 5. Otros parámetros */}
      <section className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
        <div className="border-b border-hairline pb-2.5 flex items-center gap-2">
          <Settings2 className="w-4 h-4 text-sovereign-blue" />
          <h3 className="font-serif text-lg text-navy-deep">5. Otros parámetros</h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">
              Visibilidad predeterminada al crear documentos
            </span>
            <select
              value={otherParams.defaultVisibility}
              onChange={(e) =>
                setOtherParams((p) => ({
                  ...p,
                  defaultVisibility: e.target.value as InstitutionalDocumentVisibility,
                }))
              }
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
            >
              {Object.entries(INSTITUTIONAL_DOC_VISIBILITY_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">
              Página pública predeterminada (si es público)
            </span>
            <select
              value={otherParams.defaultTargetPageKey || 'leyes'}
              onChange={(e) =>
                setOtherParams((p) => ({
                  ...p,
                  defaultTargetPageKey: e.target.value,
                  defaultTargetSubpageKey: '',
                }))
              }
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
            >
              {PUBLIC_PORTAL_DESTINATIONS.map((dest) => (
                <option key={dest.pageKey} value={dest.pageKey}>
                  {dest.label} ({dest.path})
                </option>
              ))}
            </select>
          </label>

          <label className="text-xs space-y-1">
            <span className="font-semibold text-navy-deep block">
              Subpágina predeterminada (opcional)
            </span>
            <select
              disabled={!currentDest || currentDest.subpages.length === 0}
              value={otherParams.defaultTargetSubpageKey || ''}
              onChange={(e) =>
                setOtherParams((p) => ({
                  ...p,
                  defaultTargetSubpageKey: e.target.value,
                }))
              }
              className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm disabled:opacity-50"
            >
              <option value="">Página principal</option>
              {(currentDest?.subpages || []).map((sub) => (
                <option key={sub.subpageKey} value={sub.subpageKey}>
                  {sub.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="flex flex-wrap gap-6 pt-1">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-navy-deep cursor-pointer">
            <input
              type="checkbox"
              checked={otherParams.requireVerificationRecord}
              onChange={(e) =>
                setOtherParams((p) => ({
                  ...p,
                  requireVerificationRecord: e.target.checked,
                }))
              }
              className="h-4 w-4 accent-sovereign-blue"
            />
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
            Registrar automáticamente en Verificación Pública al publicar como público
          </label>

          <label className="inline-flex items-center gap-2 text-xs font-semibold text-navy-deep cursor-pointer">
            <input
              type="checkbox"
              checked={otherParams.allowHistoricalDates}
              onChange={(e) =>
                setOtherParams((p) => ({
                  ...p,
                  allowHistoricalDates: e.target.checked,
                }))
              }
              className="h-4 w-4 accent-sovereign-blue"
            />
            Permitir incorporación con fechas históricas anteriores
          </label>
        </div>

        <label className="text-xs space-y-1 block">
          <span className="font-semibold text-navy-deep block">Notas operativas</span>
          <textarea
            rows={2}
            value={otherParams.notes || ''}
            onChange={(e) =>
              setOtherParams((p) => ({ ...p, notes: e.target.value }))
            }
            placeholder="Observaciones adicionales sobre publicación, vigencia o revisión..."
            className="w-full border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
          />
        </label>
      </section>

      {/* Historial de modificaciones de la ficha */}
      <div className="bg-surface border border-hairline rounded-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowHistory((v) => !v)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sovereign-blue hover:text-navy-deep cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            {showHistory ? 'Ocultar' : 'Ver'} historial de modificaciones de la ficha (
            {docType.modificationHistory?.length || 0})
          </button>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
          >
            <Save className="w-3.5 h-3.5" />
            {saving ? 'Guardando...' : 'Guardar configuración'}
          </button>
        </div>

        {showHistory && (
          <div className="border-t border-hairline pt-3 space-y-2 text-xs">
            {(docType.modificationHistory || []).length === 0 ? (
              <p className="text-ink-muted">Sin modificaciones previas registradas.</p>
            ) : (
              [...(docType.modificationHistory || [])].reverse().map((h, idx) => (
                <div
                  key={`${h.atISO}-${idx}`}
                  className="flex flex-wrap items-center justify-between gap-2 bg-canvas border border-hairline px-3 py-2 rounded-sm"
                >
                  <div>
                    <span className="font-semibold text-navy-deep">{h.summary}</span>
                    <span className="text-ink-muted ml-2">por {h.actorName}</span>
                  </div>
                  <span className="font-mono text-[11px] text-ink-muted">
                    {h.atISO.slice(0, 19).replace('T', ' ')}
                  </span>
                </div>
              ))
            )}
          </div>
        )}
      </div>
    </form>
  );
}
