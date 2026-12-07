import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowLeft,
  Edit3,
  ExternalLink,
  Eye,
  FileCheck2,
  History,
  Layers,
  PenTool,
  RefreshCw,
  ShieldAlert,
  Stamp,
  Trash2,
} from 'lucide-react';
import { formatDocumentCategoryLabel } from '../../../../lib/documentLabels';
import {
  checkIssuingResourceDependencies,
  fetchGraphicResourceVersions,
  ISSUING_ACTOR_TYPE_LABELS,
  ISSUING_CENTER_OPERATION_LABELS,
  isIssuingResourceCurrentlyUsable,
  RESOURCE_STATUS_LABELS,
} from '../../../../lib/firebase/services/centroFirmasService';
import type { ActorFormStatus } from './ActorFormModal';
import type {
  GraphicResourceVersionEntry,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  IssuingActorRecord,
  IssuingCenterDependencyReport,
  IssuingCenterHistoryEntry,
  IssuingCenterResourceType,
} from '../../../../types/portal';

type ActorDetailTab = 'general' | 'signatures' | 'seals' | 'dependencies' | 'history';

interface ActorDetailPanelProps {
  actor: IssuingActorRecord | null;
  signatures: GraphicSignatureRecord[];
  seals: InstitutionalSealRecord[];
  historyEntries: IssuingCenterHistoryEntry[];
  permissions: {
    canEditActors: boolean;
    canRegisterSignatures: boolean;
    canEditSignatures: boolean;
    canRegisterSeals: boolean;
    canEditSeals: boolean;
    canSuspendReactivate: boolean;
    canDeleteResources: boolean;
    canViewHistory: boolean;
  };
  busyStateChange: boolean;
  onBackToCatalog: () => void;
  onEditActor: (actor: IssuingActorRecord) => void;
  onChangeActorStatus: (
    actor: IssuingActorRecord,
    nextStatus: ActorFormStatus,
    reason: string,
  ) => Promise<void>;
  onDeleteActorSafe: (actor: IssuingActorRecord, report: IssuingCenterDependencyReport) => void;
  onCreateSignature: (actorId: string) => void;
  onEditSignature: (sig: GraphicSignatureRecord) => void;
  onManageSignatureStatus: (sig: GraphicSignatureRecord) => void;
  onDeleteSignatureSafe: (
    sig: GraphicSignatureRecord,
    report: IssuingCenterDependencyReport,
  ) => void;
  onCreateSeal: (actorId: string) => void;
  onEditSeal: (seal: InstitutionalSealRecord) => void;
  onManageSealStatus: (seal: InstitutionalSealRecord) => void;
  onDeleteSealSafe: (
    seal: InstitutionalSealRecord,
    report: IssuingCenterDependencyReport,
  ) => void;
}

function formatIsoDisplay(iso?: string): string {
  if (!iso) return 'Sin fecha';
  return iso.slice(0, 19).replace('T', ' ');
}

export function ActorDetailPanel({
  actor,
  signatures,
  seals,
  historyEntries,
  permissions,
  busyStateChange,
  onBackToCatalog,
  onEditActor,
  onChangeActorStatus,
  onDeleteActorSafe,
  onCreateSignature,
  onEditSignature,
  onManageSignatureStatus,
  onDeleteSignatureSafe,
  onCreateSeal,
  onEditSeal,
  onManageSealStatus,
  onDeleteSealSafe,
}: ActorDetailPanelProps) {
  const [activeTab, setActiveTab] = useState<ActorDetailTab>('general');
  const [showStateForm, setShowStateForm] = useState(false);
  const [targetStatus, setTargetStatus] = useState<ActorFormStatus>('disabled');
  const [stateReason, setStateReason] = useState('');
  const [checkingDep, setCheckingDep] = useState(false);
  const [actorDepReport, setActorDepReport] = useState<IssuingCenterDependencyReport | null>(null);
  const [focusedDepReport, setFocusedDepReport] = useState<{
    label: string;
    report: IssuingCenterDependencyReport;
  } | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [resourceDeleteError, setResourceDeleteError] = useState<string | null>(null);
  const [historyTypeFilter, setHistoryTypeFilter] = useState<
    'all' | IssuingCenterResourceType
  >('all');

  // Visor de detalle gráfico y versiones
  const [versionModalTarget, setVersionModalTarget] = useState<
    | { kind: 'signature'; record: GraphicSignatureRecord }
    | { kind: 'seal'; record: InstitutionalSealRecord }
    | null
  >(null);
  const [versionsList, setVersionsList] = useState<GraphicResourceVersionEntry[]>([]);
  const [loadingVersions, setLoadingVersions] = useState(false);

  const loadActorDependencies = useCallback(async (actorId: string) => {
    setCheckingDep(true);
    try {
      const report = await checkIssuingResourceDependencies('actor', actorId);
      setActorDepReport(report);
    } catch (err) {
      setLocalError(
        err instanceof Error
          ? err.message
          : 'No fue posible consultar dependencias del emisor.',
      );
    } finally {
      setCheckingDep(false);
    }
  }, []);

  useEffect(() => {
    setShowStateForm(false);
    setStateReason('');
    setActorDepReport(null);
    setFocusedDepReport(null);
    setLocalError(null);
    setResourceDeleteError(null);
    setVersionModalTarget(null);
    setVersionsList([]);
    setActiveTab('general');
    if (actor) {
      setTargetStatus(actor.status === 'active' ? 'disabled' : 'active');
      void loadActorDependencies(actor.actorId);
    }
  }, [actor?.actorId, loadActorDependencies]);

  const actorHistory = useMemo(() => {
    if (!actor) return [];
    return historyEntries.filter((h) => {
      const belongsToActor =
        h.resourceId === actor.actorId || h.ownerActorId === actor.actorId;
      if (!belongsToActor) return false;
      if (historyTypeFilter !== 'all' && h.resourceType !== historyTypeFilter) return false;
      return true;
    });
  }, [actor, historyEntries, historyTypeFilter]);

  const openVersionModal = async (
    target:
      | { kind: 'signature'; record: GraphicSignatureRecord }
      | { kind: 'seal'; record: InstitutionalSealRecord },
  ) => {
    setVersionModalTarget(target);
    setVersionsList([]);
    setLoadingVersions(true);
    const id =
      target.kind === 'signature' ? target.record.signatureId : target.record.sealId;
    try {
      const items = await fetchGraphicResourceVersions(id);
      setVersionsList(items);
    } catch {
      setVersionsList([]);
    } finally {
      setLoadingVersions(false);
    }
  };

  const inspectResourceDependencies = async (
    kind: 'signature' | 'seal',
    resourceId: string,
    label: string,
  ) => {
    setLocalError(null);
    setCheckingDep(true);
    try {
      const rep = await checkIssuingResourceDependencies(kind, resourceId);
      setFocusedDepReport({ label, report: rep });
      setActiveTab('dependencies');
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'Error al inspeccionar dependencias del recurso.',
      );
    } finally {
      setCheckingDep(false);
    }
  };

  const handleRequestResourceDelete = async (
    target:
      | { kind: 'signature'; record: GraphicSignatureRecord }
      | { kind: 'seal'; record: InstitutionalSealRecord },
  ) => {
    setResourceDeleteError(null);
    setCheckingDep(true);
    const resourceId =
      target.kind === 'signature' ? target.record.signatureId : target.record.sealId;
    try {
      const rep = await checkIssuingResourceDependencies(target.kind, resourceId);
      if (!rep.canDelete) {
        setResourceDeleteError(
          `No se puede eliminar "${target.record.label}": ${rep.reasons.join(' ')}`,
        );
        return;
      }
      if (target.kind === 'signature') {
        onDeleteSignatureSafe(target.record, rep);
      } else {
        onDeleteSealSafe(target.record, rep);
      }
    } catch (err) {
      setResourceDeleteError(
        err instanceof Error ? err.message : 'No fue posible validar la eliminación segura.',
      );
    } finally {
      setCheckingDep(false);
    }
  };

  if (!actor) {
    return (
      <div className="bg-surface border border-hairline rounded-sm p-8 text-center space-y-3">
        <p className="text-sm text-ink-muted">No se encontró el emisor seleccionado.</p>
        <button
          type="button"
          onClick={onBackToCatalog}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Volver al Catálogo de emisores
        </button>
      </div>
    );
  }

  const canAddResources = actor.status !== 'archived' && actor.status !== 'revoked';
  const usableSigsCount = signatures.filter(
    (s) => isIssuingResourceCurrentlyUsable(s, undefined, actor).usable,
  ).length;
  const usableSealsCount = seals.filter(
    (s) => isIssuingResourceCurrentlyUsable(s, undefined, actor).usable,
  ).length;

  const handleStateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (actor.status === 'revoked' && targetStatus === 'active') {
      setLocalError(
        'Este emisor fue revocado definitivamente y no puede reactivarse.',
      );
      return;
    }
    if (stateReason.trim().length < 3) {
      setLocalError('Indique el motivo administrativo del cambio (mínimo 3 caracteres).');
      return;
    }
    await onChangeActorStatus(actor, targetStatus, stateReason.trim());
    setShowStateForm(false);
    setStateReason('');
  };

  return (
    <div className="bg-surface border border-hairline rounded-sm p-5 sm:p-6 space-y-6 min-w-0">
      {/* Encabezado de configuración individual */}
      <div className="border-b border-hairline pb-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBackToCatalog}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver al Catálogo de emisores
          </button>

          <div className="flex flex-wrap gap-2">
            {permissions.canRegisterSignatures && canAddResources && (
              <button
                type="button"
                onClick={() => onCreateSignature(actor.actorId)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
              >
                <PenTool className="w-3.5 h-3.5" />
                Añadir firma
              </button>
            )}
            {permissions.canRegisterSeals && canAddResources && (
              <button
                type="button"
                onClick={() => onCreateSeal(actor.actorId)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-gold-trim bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
              >
                <Stamp className="w-3.5 h-3.5" />
                Añadir sello
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 space-y-1">
            <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
              Configuración individual del emisor ·{' '}
              {ISSUING_ACTOR_TYPE_LABELS[actor.actorType]} · {actor.code}
            </div>
            <h3 className="font-serif text-xl sm:text-2xl text-navy-deep">{actor.name}</h3>
            <div className="text-xs text-ink-muted font-mono">ID único: {actor.actorId}</div>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span
              className={`px-3 py-1 font-semibold border rounded-sm ${
                actor.status === 'active'
                  ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                  : actor.status === 'suspended' || actor.status === 'disabled'
                    ? 'bg-amber-50 border-amber-300 text-amber-900'
                    : 'bg-red-50 border-red-300 text-red-900'
              }`}
            >
              Estado: {RESOURCE_STATUS_LABELS[actor.status] || actor.status}
            </span>
            <span className="px-2.5 py-1 border border-hairline bg-canvas rounded-sm text-navy-deep">
              Firmas: {usableSigsCount}/{signatures.length} vigentes
            </span>
            <span className="px-2.5 py-1 border border-hairline bg-canvas rounded-sm text-navy-deep">
              Sellos: {usableSealsCount}/{seals.length} vigentes
            </span>
          </div>
        </div>
      </div>

      {/* 5 secciones estructuradas obligatorias */}
      <div className="flex flex-wrap gap-2 border-b border-hairline pb-3">
        {(
          [
            { key: 'general' as const, label: '1. Información general', icon: FileCheck2 },
            {
              key: 'signatures' as const,
              label: `2. Firmas asociadas (${signatures.length})`,
              icon: PenTool,
            },
            {
              key: 'seals' as const,
              label: `3. Sellos asociados (${seals.length})`,
              icon: Stamp,
            },
            {
              key: 'dependencies' as const,
              label: '4. Uso institucional y dependencias',
              icon: Layers,
            },
            {
              key: 'history' as const,
              label: `5. Historial del emisor (${actorHistory.length})`,
              icon: History,
            },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-sm transition-colors cursor-pointer ${
                active
                  ? 'bg-sovereign-blue text-white'
                  : 'bg-canvas border border-hairline text-navy-deep hover:bg-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {localError && (
        <div className="bg-red-50 border border-red-300 text-red-900 text-xs px-3.5 py-2.5 rounded-sm flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{localError}</span>
        </div>
      )}

      {/* SECCIÓN 1: INFORMACIÓN GENERAL */}
      {activeTab === 'general' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-canvas border border-hairline rounded-sm p-4 text-xs">
            <div>
              <div className="text-[11px] text-ink-muted">Identificador único inmutable</div>
              <div className="font-mono font-semibold text-navy-deep mt-0.5">{actor.actorId}</div>
            </div>
            <div>
              <div className="text-[11px] text-ink-muted">Fecha de registro</div>
              <div className="font-mono text-navy-deep mt-0.5">
                {formatIsoDisplay(actor.registeredAtISO || actor.modificationHistory?.[0]?.changedAtISO)}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-ink-muted">Tipo de emisor</div>
              <div className="font-semibold text-navy-deep mt-0.5">
                {ISSUING_ACTOR_TYPE_LABELS[actor.actorType]}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-ink-muted">Código institucional</div>
              <div className="font-mono font-semibold text-navy-deep mt-0.5">{actor.code}</div>
            </div>
            {actor.actorType === 'authority' && (
              <>
                <div>
                  <div className="text-[11px] text-ink-muted">Cargo / investidura oficial</div>
                  <div className="text-navy-deep mt-0.5">{actor.officialTitle || 'No especificado'}</div>
                </div>
                <div>
                  <div className="text-[11px] text-ink-muted">Titular visible</div>
                  <div className="text-navy-deep mt-0.5">{actor.holderName || 'No especificado'}</div>
                </div>
              </>
            )}
            <div>
              <div className="text-[11px] text-ink-muted">Entidad / institución matriz</div>
              <div className="text-navy-deep mt-0.5">
                {actor.parentEntityName
                  ? `${actor.parentEntityName} (${actor.parentEntityId})`
                  : 'Emisor autónomo (sin matriz)'}
              </div>
            </div>
            <div>
              <div className="text-[11px] text-ink-muted">Última actualización de estado</div>
              <div className="text-navy-deep mt-0.5">
                {RESOURCE_STATUS_LABELS[actor.status] || actor.status}
                {actor.statusChangedAtISO ? ` · ${formatIsoDisplay(actor.statusChangedAtISO)}` : ''}
                {actor.statusChangedByName ? ` (${actor.statusChangedByName})` : ''}
              </div>
            </div>
            {actor.description && (
              <div className="md:col-span-2">
                <div className="text-[11px] text-ink-muted">Descripción y competencia</div>
                <div className="text-ink-secondary mt-0.5 leading-relaxed">{actor.description}</div>
              </div>
            )}
            {actor.complementaryInfo && (
              <div className="md:col-span-2">
                <div className="text-[11px] text-ink-muted">Información complementaria</div>
                <div className="text-ink-secondary mt-0.5">{actor.complementaryInfo}</div>
              </div>
            )}
            {actor.statusReason && (
              <div className="md:col-span-2 border-t border-hairline pt-2">
                <div className="text-[11px] text-ink-muted">Último motivo registrado</div>
                <div className="text-ink-secondary mt-0.5">{actor.statusReason}</div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap gap-2.5">
            {permissions.canEditActors && (
              <button
                type="button"
                onClick={() => onEditActor(actor)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Editar datos del emisor
              </button>
            )}
            {permissions.canSuspendReactivate && (
              <button
                type="button"
                onClick={() => setShowStateForm((prev) => !prev)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                Cambiar estado (Activar / Deshabilitar / Suspender / Revocar)
              </button>
            )}
          </div>

          {showStateForm && permissions.canSuspendReactivate && (
            <form
              onSubmit={handleStateSubmit}
              className="bg-canvas border border-hairline rounded-sm p-4 space-y-3"
            >
              <div className="text-xs font-semibold text-navy-deep">
                Gestión formal de estado operativo del emisor
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={targetStatus}
                  onChange={(e) => setTargetStatus(e.target.value as ActorFormStatus)}
                  className="min-h-[38px] px-3 py-1.5 text-xs border border-hairline rounded-sm bg-white"
                >
                  <option value="active" disabled={actor.status === 'revoked'}>
                    Activar (habilitado para emitir)
                  </option>
                  <option value="disabled">Deshabilitar (no seleccionable)</option>
                  <option value="suspended">Suspender temporalmente</option>
                  <option value="revoked">Revocar definitivamente</option>
                  <option value="archived">Archivar institucionalmente</option>
                </select>
                <input
                  type="text"
                  required
                  value={stateReason}
                  onChange={(e) => setStateReason(e.target.value)}
                  placeholder="Motivo institucional (obligatorio)..."
                  className="sm:col-span-2 min-h-[38px] px-3 py-1.5 text-xs border border-hairline rounded-sm bg-white"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowStateForm(false)}
                  className="px-3 py-1.5 text-xs border border-hairline bg-white rounded-sm cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyStateChange}
                  className="px-4 py-1.5 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep disabled:opacity-60 cursor-pointer"
                >
                  {busyStateChange ? 'Aplicando...' : 'Confirmar cambio de estado'}
                </button>
              </div>
            </form>
          )}

          {permissions.canDeleteResources && (
            <div className="bg-red-50/50 border border-red-200 rounded-sm p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-950">
                  <ShieldAlert className="w-4 h-4 text-red-700" />
                  Eliminación definitiva segura (requiere 0 recursos y 0 dependencias)
                </div>
                <button
                  type="button"
                  disabled={checkingDep}
                  onClick={() => void loadActorDependencies(actor.actorId)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-red-300 bg-white text-red-900 rounded-sm hover:bg-red-50 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${checkingDep ? 'animate-spin' : ''}`} />
                  {checkingDep ? 'Verificando...' : 'Revalidar dependencias'}
                </button>
              </div>

              {actorDepReport && !actorDepReport.canDelete && (
                <div className="bg-white border border-amber-300 rounded-sm p-3 text-xs space-y-1.5">
                  <div className="font-semibold text-amber-950">
                    Eliminación bloqueada: este emisor conserva recursos o uso documental
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-ink-secondary">
                    {actorDepReport.reasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-ink-muted">
                    Si requiere retirarlo de futuras emisiones sin dañar registros previos, cambie
                    su estado a «Deshabilitado», «Suspendido» o «Archivado».
                  </p>
                </div>
              )}

              {actorDepReport && actorDepReport.canDelete && (
                <div className="bg-white border border-emerald-300 rounded-sm p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <span className="text-emerald-950">
                    Validación superada: sin firmas, sellos, servicios ni documentos asociados.
                    Su eliminación conservará el asiento histórico en bitácora.
                  </span>
                  <button
                    type="button"
                    onClick={() => onDeleteActorSafe(actor, actorDepReport)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-danger text-white rounded-sm hover:opacity-90 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Eliminar emisor definitivamente
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* SECCIÓN 2: FIRMAS ASOCIADAS */}
      {activeTab === 'signatures' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-serif text-base text-navy-deep">
                Firmas gráficas registradas para {actor.name}
              </h4>
              <p className="text-xs text-ink-muted">
                Recursos en PNG transparente (no criptográficos). Cada reemplazo gráfico conserva
                la versión anterior intacta.
              </p>
            </div>
            {permissions.canRegisterSignatures && canAddResources && (
              <button
                type="button"
                onClick={() => onCreateSignature(actor.actorId)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
              >
                <PenTool className="w-3.5 h-3.5" />
                Añadir firma
              </button>
            )}
          </div>

          {resourceDeleteError && (
            <div className="bg-amber-50 border border-amber-300 text-amber-950 text-xs px-3.5 py-2.5 rounded-sm">
              {resourceDeleteError}
            </div>
          )}

          {signatures.length === 0 ? (
            <div className="p-6 text-center text-xs text-ink-muted bg-canvas border border-dashed border-hairline rounded-sm">
              Este emisor aún no tiene firmas gráficas asociadas.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {signatures.map((sig) => {
                const usability = isIssuingResourceCurrentlyUsable(sig, undefined, actor);
                const docUsageCount =
                  actorDepReport?.resourceUsageCounts?.[sig.signatureId] ?? null;
                const versionCount = sig.graphicVersionsCount || sig.currentVersionNumber || 1;
                return (
                  <div
                    key={sig.signatureId}
                    className="border border-hairline rounded-sm p-4 bg-canvas space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-navy-deep">{sig.label}</div>
                        <div className="text-[11px] text-ink-muted">
                          Titular: {sig.ownerName}
                          {sig.ownerTitle ? ` · ${sig.ownerTitle}` : ''}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold border rounded-sm shrink-0 ${
                          usability.usable
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                            : 'bg-red-50 border-red-300 text-red-900'
                        }`}
                      >
                        {RESOURCE_STATUS_LABELS[sig.status] || sig.status}
                      </span>
                    </div>

                    <div className="h-24 bg-white bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%),linear-gradient(-45deg,#f1f5f9_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f1f5f9_75%),linear-gradient(-45deg,transparent_75%,#f1f5f9_75%)] bg-[length:14px_14px] bg-[position:0_0,0_7px,7px_-7px,-7px_0] border border-hairline rounded-sm flex items-center justify-center p-2">
                      <img
                        src={sig.imageDataUrl || sig.transparentPngUrl || sig.originalFileUrl}
                        alt={sig.label}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>

                    <div className="text-[11px] text-ink-muted space-y-0.5">
                      <div>
                        ID: <span className="font-mono">{sig.signatureId}</span> · v
                        {sig.currentVersionNumber || 1} ({versionCount} versión
                        {versionCount === 1 ? '' : 'es'})
                      </div>
                      <div>
                        Registro:{' '}
                        {formatIsoDisplay(
                          sig.registeredAtISO || sig.modificationHistory?.[0]?.changedAtISO,
                        )}
                      </div>
                      <div>
                        Vigencia: {sig.validFrom || 'Desde registro'} →{' '}
                        {sig.validUntil || 'Sin vencimiento'}
                      </div>
                      <div>
                        Uso en documentos:{' '}
                        <span className="font-semibold text-navy-deep">
                          {docUsageCount === null ? 'Consultando...' : `${docUsageCount} referencia(s)`}
                        </span>
                      </div>
                      {sig.allowedDocumentCategories?.length > 0 && (
                        <div>
                          Categorías:{' '}
                          {sig.allowedDocumentCategories
                            .map((c) => formatDocumentCategoryLabel(c))
                            .join(', ')}
                        </div>
                      )}
                      {!usability.usable && usability.reason && (
                        <div className="text-red-800 font-medium pt-0.5">
                          No utilizable en nuevas emisiones: {usability.reason}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => void openVersionModal({ kind: 'signature', record: sig })}
                        className="min-h-[34px] inline-flex items-center justify-center gap-1 text-[11px] font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white cursor-pointer px-2"
                      >
                        <Eye className="w-3 h-3" />
                        Consultar / Ver
                      </button>

                      {permissions.canEditSignatures && (
                        <button
                          type="button"
                          onClick={() => onEditSignature(sig)}
                          className="min-h-[34px] text-[11px] font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white cursor-pointer px-2"
                        >
                          Editar / Sustituir
                        </button>
                      )}

                      {(permissions.canSuspendReactivate || permissions.canViewHistory) && (
                        <button
                          type="button"
                          onClick={() => onManageSignatureStatus(sig)}
                          className="min-h-[34px] text-[11px] font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white cursor-pointer px-2"
                        >
                          Estado / Vigencia
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          void inspectResourceDependencies(
                            'signature',
                            sig.signatureId,
                            sig.label,
                          )
                        }
                        className="min-h-[34px] text-[11px] font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white cursor-pointer px-2"
                      >
                        Dependencias
                      </button>

                      {permissions.canDeleteResources && (
                        <button
                          type="button"
                          disabled={checkingDep}
                          onClick={() =>
                            void handleRequestResourceDelete({
                              kind: 'signature',
                              record: sig,
                            })
                          }
                          className="min-h-[34px] inline-flex items-center justify-center gap-1 text-[11px] font-semibold border border-red-200 bg-red-50 text-red-900 rounded-sm hover:bg-red-100 cursor-pointer px-2 disabled:opacity-60"
                        >
                          <Trash2 className="w-3 h-3" />
                          Eliminar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECCIÓN 3: SELLOS ASOCIADOS */}
      {activeTab === 'seals' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-serif text-base text-navy-deep">
                Sellos institucionales registrados para {actor.name}
              </h4>
              <p className="text-xs text-ink-muted">
                Un emisor puede custodiar múltiples sellos por propósito o vigencia sin límite de
                cantidad.
              </p>
            </div>
            {permissions.canRegisterSeals && canAddResources && (
              <button
                type="button"
                onClick={() => onCreateSeal(actor.actorId)}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
              >
                <Stamp className="w-3.5 h-3.5" />
                Añadir sello
              </button>
            )}
          </div>

          {resourceDeleteError && (
            <div className="bg-amber-50 border border-amber-300 text-amber-950 text-xs px-3.5 py-2.5 rounded-sm">
              {resourceDeleteError}
            </div>
          )}

          {seals.length === 0 ? (
            <div className="p-6 text-center text-xs text-ink-muted bg-canvas border border-dashed border-hairline rounded-sm">
              Este emisor aún no tiene sellos institucionales registrados.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {seals.map((seal) => {
                const usability = isIssuingResourceCurrentlyUsable(seal, undefined, actor);
                const docUsageCount =
                  actorDepReport?.resourceUsageCounts?.[seal.sealId] ?? null;
                const versionCount = seal.graphicVersionsCount || seal.currentVersionNumber || 1;
                return (
                  <div
                    key={seal.sealId}
                    className="border border-hairline rounded-sm p-4 bg-canvas space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-navy-deep">{seal.label}</div>
                        <div className="text-[11px] text-gold-dark font-medium">
                          Propósito: {seal.purpose}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold border rounded-sm shrink-0 ${
                          usability.usable
                            ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                            : 'bg-red-50 border-red-300 text-red-900'
                        }`}
                      >
                        {RESOURCE_STATUS_LABELS[seal.status] || seal.status}
                      </span>
                    </div>

                    <div className="h-24 bg-white bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%),linear-gradient(-45deg,#f1f5f9_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f1f5f9_75%),linear-gradient(-45deg,transparent_75%,#f1f5f9_75%)] bg-[length:14px_14px] bg-[position:0_0,0_7px,7px_-7px,-7px_0] border border-hairline rounded-sm flex items-center justify-center p-2">
                      <img
                        src={seal.imageDataUrl || seal.transparentPngUrl || seal.originalFileUrl}
                        alt={seal.label}
                        className="max-h-full max-w-full object-contain"
                      />
                    </div>

                    {seal.description && (
                      <p className="text-[11px] text-ink-secondary">{seal.description}</p>
                    )}

                    <div className="text-[11px] text-ink-muted space-y-0.5">
                      <div>
                        ID: <span className="font-mono">{seal.sealId}</span> · v
                        {seal.currentVersionNumber || 1} ({versionCount} versión
                        {versionCount === 1 ? '' : 'es'})
                      </div>
                      <div>
                        Registro:{' '}
                        {formatIsoDisplay(
                          seal.registeredAtISO || seal.modificationHistory?.[0]?.changedAtISO,
                        )}
                      </div>
                      <div>
                        Vigencia: {seal.validFrom || 'Desde registro'} →{' '}
                        {seal.validUntil || 'Sin vencimiento'}
                      </div>
                      <div>
                        Uso en documentos:{' '}
                        <span className="font-semibold text-navy-deep">
                          {docUsageCount === null ? 'Consultando...' : `${docUsageCount} referencia(s)`}
                        </span>
                      </div>
                      {seal.usageConditions && (
                        <div>Condiciones: {seal.usageConditions}</div>
                      )}
                      {seal.allowedDocumentCategories?.length > 0 && (
                        <div>
                          Categorías:{' '}
                          {seal.allowedDocumentCategories
                            .map((c) => formatDocumentCategoryLabel(c))
                            .join(', ')}
                        </div>
                      )}
                      {!usability.usable && usability.reason && (
                        <div className="text-red-800 font-medium pt-0.5">
                          No utilizable en nuevas emisiones: {usability.reason}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => void openVersionModal({ kind: 'seal', record: seal })}
                        className="min-h-[34px] inline-flex items-center justify-center gap-1 text-[11px] font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white cursor-pointer px-2"
                      >
                        <Eye className="w-3 h-3" />
                        Consultar / Ver
                      </button>

                      {permissions.canEditSeals && (
                        <button
                          type="button"
                          onClick={() => onEditSeal(seal)}
                          className="min-h-[34px] text-[11px] font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white cursor-pointer px-2"
                        >
                          Editar / Sustituir
                        </button>
                      )}

                      {(permissions.canSuspendReactivate || permissions.canViewHistory) && (
                        <button
                          type="button"
                          onClick={() => onManageSealStatus(seal)}
                          className="min-h-[34px] text-[11px] font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white cursor-pointer px-2"
                        >
                          Estado / Vigencia
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          void inspectResourceDependencies('seal', seal.sealId, seal.label)
                        }
                        className="min-h-[34px] text-[11px] font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white cursor-pointer px-2"
                      >
                        Dependencias
                      </button>

                      {permissions.canDeleteResources && (
                        <button
                          type="button"
                          disabled={checkingDep}
                          onClick={() =>
                            void handleRequestResourceDelete({ kind: 'seal', record: seal })
                          }
                          className="min-h-[34px] inline-flex items-center justify-center gap-1 text-[11px] font-semibold border border-red-200 bg-red-50 text-red-900 rounded-sm hover:bg-red-100 cursor-pointer px-2 disabled:opacity-60"
                        >
                          <Trash2 className="w-3 h-3" />
                          Eliminar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SECCIÓN 4: USO INSTITUCIONAL Y DEPENDENCIAS */}
      {activeTab === 'dependencies' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-serif text-base text-navy-deep">
                {focusedDepReport
                  ? `Dependencias específicas de "${focusedDepReport.label}"`
                  : 'Uso institucional y mapa de dependencias del emisor'}
              </h4>
              <p className="text-xs text-ink-muted">
                Desglose verificado en servicios documentales, documentos emitidos, documentos
                institucionales, descargables, comunicados, relaciones jerárquicas y trámites
                pendientes.
              </p>
            </div>
            <div className="flex gap-2">
              {focusedDepReport && (
                <button
                  type="button"
                  onClick={() => setFocusedDepReport(null)}
                  className="px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm cursor-pointer"
                >
                  Ver resumen del emisor
                </button>
              )}
              <button
                type="button"
                disabled={checkingDep}
                onClick={() => void loadActorDependencies(actor.actorId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingDep ? 'animate-spin' : ''}`} />
                Actualizar conteo
              </button>
            </div>
          </div>

          {(() => {
            const report = focusedDepReport?.report || actorDepReport;
            if (!report) {
              return (
                <div className="p-6 text-center text-xs text-ink-muted bg-canvas border border-hairline rounded-sm">
                  {checkingDep
                    ? 'Inspeccionando colecciones institucionales...'
                    : 'No se pudo cargar el reporte de dependencias.'}
                </div>
              );
            }
            const metricItems = [
              { label: 'Servicios documentales', value: report.activeServiceCount },
              {
                label: 'Documentos emitidos (total histórico)',
                value: report.historicalUsageCount,
              },
              {
                label: 'Documentos institucionales',
                value: report.institutionalDocCount || 0,
              },
              { label: 'Documentos descargables', value: report.downloadableDocCount || 0 },
              { label: 'Comunicados vinculados', value: report.communicationCount || 0 },
              { label: 'Tipos documentales', value: report.docTypeCount || 0 },
              { label: 'Emisores dependientes', value: report.childActorCount },
              {
                label: 'Trámites / borradores pendientes',
                value: report.pendingOperationCount || 0,
              },
            ];

            return (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {metricItems.map((m) => (
                    <div
                      key={m.label}
                      className="bg-canvas border border-hairline rounded-sm p-3"
                    >
                      <div className="text-[11px] text-ink-muted">{m.label}</div>
                      <div className="text-lg font-serif font-semibold text-navy-deep mt-0.5">
                        {m.value}
                      </div>
                    </div>
                  ))}
                </div>

                {report.reasons.length > 0 && (
                  <div className="bg-amber-50 border border-amber-300 rounded-sm p-3.5 text-xs space-y-1">
                    <div className="font-semibold text-amber-950">
                      Restricciones de protección activa detectadas
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 text-amber-900">
                      {report.reasons.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {report.details && report.details.length > 0 ? (
                  <div className="bg-canvas border border-hairline rounded-sm divide-y divide-hairline max-h-72 overflow-y-auto">
                    {report.details.map((item, idx) => {
                      const catLabels: Record<string, string> = {
                        service: 'Servicio documental',
                        document: 'Documento emitido',
                        institutional_doc: 'Documento institucional',
                        downloadable_doc: 'Documento descargable',
                        communication: 'Comunicado',
                        doc_type: 'Tipo documental',
                        child_actor: 'Emisor dependiente',
                        pending_operation: 'Trámite / borrador pendiente',
                      };
                      return (
                        <div
                          key={`${item.category}-${item.id}-${idx}`}
                          className="p-3 text-xs flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <span className="font-semibold text-navy-deep">{item.label}</span>
                            <span className="text-ink-muted font-mono ml-2 text-[11px]">
                              {item.id}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px]">
                            <span className="px-2 py-0.5 bg-surface border border-hairline rounded-sm text-ink-secondary">
                              {catLabels[item.category] || item.category}
                            </span>
                            {item.status && (
                              <span className="font-mono text-ink-muted">{item.status}</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="p-4 text-xs text-ink-muted bg-canvas border border-hairline rounded-sm">
                    No existen registros concretos vinculados a este elemento en las colecciones
                    auditadas.
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* SECCIÓN 5: HISTORIAL DEL EMISOR */}
      {activeTab === 'history' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-serif text-base text-navy-deep">
                Historial auditable de {actor.name}
              </h4>
              <p className="text-xs text-ink-muted">
                Registro cronológico inmutable de altas, ediciones, reemplazos gráficos,
                cambios de estado, reasignaciones e intentos o bajas de sus recursos.
              </p>
            </div>
            <select
              value={historyTypeFilter}
              onChange={(e) =>
                setHistoryTypeFilter(e.target.value as 'all' | IssuingCenterResourceType)
              }
              className="min-h-[36px] px-2.5 py-1.5 text-xs border border-hairline rounded-sm bg-canvas"
            >
              <option value="all">Todos los recursos del emisor</option>
              <option value="actor">Solo ficha del emisor</option>
              <option value="signature">Solo firmas asociadas</option>
              <option value="seal">Solo sellos asociados</option>
            </select>
          </div>

          {!permissions.canViewHistory ? (
            <div className="p-4 text-xs text-amber-950 bg-amber-50 border border-amber-300 rounded-sm">
              Tu cuenta administrativa no tiene asignado el permiso granular{' '}
              <code className="font-mono">viewIssuingHistory</code>.
            </div>
          ) : actorHistory.length === 0 ? (
            <div className="p-6 text-center text-xs text-ink-muted bg-canvas border border-hairline rounded-sm">
              No hay asientos registrados en la bitácora del Centro para este emisor.
            </div>
          ) : (
            <div className="max-h-[420px] overflow-y-auto bg-canvas border border-hairline rounded-sm divide-y divide-hairline">
              {actorHistory.map((entry) => (
                <div key={entry.entryId} className="p-3.5 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-navy-deep">
                      {ISSUING_CENTER_OPERATION_LABELS[entry.operation] || entry.operation} ·{' '}
                      {entry.resourceLabel}
                    </span>
                    <span className="text-[11px] text-ink-muted font-mono">
                      {formatIsoDisplay(entry.timestampISO)}
                    </span>
                  </div>
                  <div className="text-ink-secondary">{entry.reason}</div>
                  {entry.details && (
                    <div className="text-[11px] text-ink-muted">{entry.details}</div>
                  )}
                  <div className="flex flex-wrap gap-3 text-[11px] text-ink-muted pt-0.5">
                    <span>
                      Estado: <span className="font-mono">{entry.previousStatus}</span> →{' '}
                      <span className="font-mono font-semibold text-navy-deep">
                        {entry.newStatus}
                      </span>
                    </span>
                    <span>
                      Operador: {entry.operatorName || entry.operatorEmail} · Admin:{' '}
                      {entry.adminAccountLabel}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal interno: Consulta detallada y versiones gráficas preservadas */}
      {versionModalTarget && (
        <div className="fixed inset-0 z-50 bg-navy-deep/65 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-surface border border-hairline rounded-sm max-w-2xl w-full p-5 sm:p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-3">
              <div>
                <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
                  {versionModalTarget.kind === 'signature'
                    ? 'Detalle gráfico y archivo de versiones · Firma'
                    : 'Detalle gráfico y archivo de versiones · Sello'}
                </div>
                <h4 className="font-serif text-lg text-navy-deep">
                  {versionModalTarget.record.label}
                </h4>
                <div className="text-[11px] font-mono text-ink-muted">
                  ID:{' '}
                  {versionModalTarget.kind === 'signature'
                    ? versionModalTarget.record.signatureId
                    : versionModalTarget.record.sealId}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setVersionModalTarget(null)}
                className="text-xs font-semibold text-ink-muted hover:text-navy-deep px-2 py-1 cursor-pointer"
              >
                Cerrar
              </button>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold text-navy-deep">
                Imagen activa actual (PNG transparente)
              </div>
              <div className="h-36 bg-white bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%),linear-gradient(-45deg,#f1f5f9_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f1f5f9_75%),linear-gradient(-45deg,transparent_75%,#f1f5f9_75%)] bg-[length:16px_16px] bg-[position:0_0,0_8px,8px_-8px,-8px_0] border border-hairline rounded-sm flex items-center justify-center p-3">
                <img
                  src={
                    versionModalTarget.record.imageDataUrl ||
                    versionModalTarget.record.transparentPngUrl ||
                    versionModalTarget.record.originalFileUrl
                  }
                  alt={versionModalTarget.record.label}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              {versionModalTarget.record.originalFileUrl && (
                <a
                  href={versionModalTarget.record.originalFileUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-sovereign-blue hover:underline"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Abrir archivo original conservado en Storage
                </a>
              )}
            </div>

            <div className="space-y-2 pt-2 border-t border-hairline">
              <div className="text-xs font-semibold text-navy-deep">
                Historial de versiones gráficas preservadas
              </div>
              {loadingVersions ? (
                <div className="text-xs text-ink-muted py-4">
                  Cargando versiones conservadas...
                </div>
              ) : versionsList.length === 0 ? (
                <div className="text-xs text-ink-muted bg-canvas border border-hairline rounded-sm p-3">
                  Recurso en versión v{versionModalTarget.record.currentVersionNumber || 1}{' '}
                  (aún sin reemplazos gráficos posteriores o versión anterior anterior al archivado).
                </div>
              ) : (
                <div className="space-y-2.5 max-h-72 overflow-y-auto pr-1">
                  {versionsList.map((ver) => (
                    <div
                      key={ver.versionId}
                      className="bg-canvas border border-hairline rounded-sm p-3 flex flex-col sm:flex-row sm:items-center gap-3"
                    >
                      <div className="w-28 h-16 bg-white border border-hairline rounded-sm flex items-center justify-center p-1.5 shrink-0">
                        <img
                          src={ver.imageDataUrl || ver.transparentPngUrl || ver.originalFileUrl}
                          alt={`Versión ${ver.versionNumber}`}
                          className="max-h-full max-w-full object-contain"
                        />
                      </div>
                      <div className="text-xs space-y-0.5 min-w-0 flex-1">
                        <div className="font-semibold text-navy-deep">
                          Versión v{ver.versionNumber} ·{' '}
                          {ver.captureMethod === 'drawn_canvas'
                            ? 'Lienzo digital'
                            : 'Imagen procesada'}
                        </div>
                        <div className="text-ink-secondary">{ver.reason}</div>
                        <div className="text-[11px] text-ink-muted">
                          {ver.createdByName} · {formatIsoDisplay(ver.createdAtISO)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
