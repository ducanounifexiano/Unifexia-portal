import React, { useEffect, useState } from 'react';
import { AlertTriangle, Archive, History, ShieldAlert, Trash2 } from 'lucide-react';
import {
  formatDocumentCategoryLabel,
  OFFICIAL_DOCUMENT_CATEGORIES,
} from '../../../../lib/documentLabels';
import {
  checkIssuingResourceDependencies,
  ISSUING_CENTER_OPERATION_LABELS,
  RESOURCE_STATUS_LABELS,
} from '../../../../lib/firebase/services/centroFirmasService';
import type {
  DocumentCategory,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  IssuingActorRecord,
  IssuingCenterDependencyReport,
  IssuingCenterHistoryEntry,
  IssuingResourceStatus,
} from '../../../../types/portal';

type EditingTarget =
  | { kind: 'signature'; record: GraphicSignatureRecord }
  | { kind: 'seal'; record: InstitutionalSealRecord };

interface ResourceStatusDrawerModalProps {
  target: EditingTarget | null;
  ownerActor?: IssuingActorRecord | null;
  historyEntries: IssuingCenterHistoryEntry[];
  canSuspendReactivate: boolean;
  canDeleteResources: boolean;
  canViewHistory: boolean;
  saving: boolean;
  onClose: () => void;
  onSaveStatus: (payload: {
    nextStatus: IssuingResourceStatus;
    validFrom: string;
    validUntil: string;
    usageConditions: string;
    allowedDocumentCategories: DocumentCategory[];
    note: string;
  }) => Promise<void>;
  onRequestSafeDelete: (target: EditingTarget, report: IssuingCenterDependencyReport) => void;
}

export function ResourceStatusDrawerModal({
  target,
  ownerActor,
  historyEntries,
  canSuspendReactivate,
  canDeleteResources,
  canViewHistory,
  saving,
  onClose,
  onSaveStatus,
  onRequestSafeDelete,
}: ResourceStatusDrawerModalProps) {
  const [nextStatus, setNextStatus] = useState<IssuingResourceStatus>('active');
  const [validFrom, setValidFrom] = useState('');
  const [validUntil, setValidUntil] = useState('');
  const [usageConditions, setUsageConditions] = useState('');
  const [allowedCategories, setAllowedCategories] = useState<DocumentCategory[]>([]);
  const [note, setNote] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const [checkingDep, setCheckingDep] = useState(false);
  const [depReport, setDepReport] = useState<IssuingCenterDependencyReport | null>(null);

  useEffect(() => {
    if (!target) return;
    setNextStatus(target.record.status);
    setValidFrom(target.record.validFrom || '');
    setValidUntil(target.record.validUntil || '');
    setUsageConditions(target.record.usageConditions || '');
    setAllowedCategories(target.record.allowedDocumentCategories || []);
    setNote('');
    setLocalError(null);
    setDepReport(null);
  }, [target]);

  if (!target) return null;

  const resourceId =
    target.kind === 'signature' ? target.record.signatureId : target.record.sealId;
  const todayISO = new Date().toISOString().slice(0, 10);
  const isRevoked = target.record.status === 'revoked';

  const filteredCenterHistory = historyEntries.filter(
    (h) => h.resourceId === resourceId && h.resourceType === target.kind,
  );

  const handleCheckDependencies = async () => {
    setCheckingDep(true);
    setLocalError(null);
    try {
      const report = await checkIssuingResourceDependencies(target.kind, resourceId);
      setDepReport(report);
    } catch (err) {
      setLocalError(
        err instanceof Error ? err.message : 'No fue posible verificar dependencias.',
      );
    } finally {
      setCheckingDep(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    if (!note.trim() || note.trim().length < 3) {
      setLocalError('Debe indicar el motivo institucional del cambio (mínimo 3 caracteres).');
      return;
    }
    if (validFrom && validUntil && validFrom > validUntil) {
      setLocalError('La fecha de término no puede ser anterior al inicio de vigencia.');
      return;
    }
    if (nextStatus === 'active') {
      if (isRevoked) {
        setLocalError(
          'Un recurso revocado definitivamente no puede reactivarse. Registre un recurso nuevo si corresponde.',
        );
        return;
      }
      if (validUntil && validUntil < todayISO) {
        setLocalError(
          `No es posible reactivar con vigencia vencida (${validUntil}). Amplíe la fecha «Vigencia hasta» primero.`,
        );
        return;
      }
      if (ownerActor && ownerActor.status !== 'active') {
        setLocalError(
          `El emisor titular "${ownerActor.name}" está ${RESOURCE_STATUS_LABELS[ownerActor.status] || ownerActor.status}. Active primero al emisor.`,
        );
        return;
      }
    }
    await onSaveStatus({
      nextStatus,
      validFrom,
      validUntil,
      usageConditions: usageConditions.trim(),
      allowedDocumentCategories: allowedCategories,
      note: note.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-navy-deep/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-surface border border-hairline rounded-sm max-w-2xl w-full p-5 sm:p-6 space-y-5 my-8">
        <div className="flex items-start justify-between gap-4 border-b border-hairline pb-3">
          <div>
            <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
              {target.kind === 'signature'
                ? 'Control de estado y vigencia · Firma gráfica'
                : 'Control de estado y vigencia · Sello institucional'}
            </div>
            <h3 className="font-serif text-lg text-navy-deep">{target.record.label}</h3>
            <p className="text-xs text-ink-muted">
              Titular: {target.record.ownerName} · ID{' '}
              <span className="font-mono">{resourceId}</span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-semibold text-ink-muted hover:text-navy-deep px-2 py-1 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        {(target.record.statusReason ||
          target.record.suspendedAtISO ||
          target.record.revokedAtISO) && (
          <div className="bg-canvas border border-hairline rounded-sm p-3 text-[11px] space-y-1 text-ink-secondary">
            <div>
              Estado actual:{' '}
              <strong className="text-navy-deep">
                {RESOURCE_STATUS_LABELS[target.record.status] || target.record.status}
              </strong>
              {target.record.statusChangedAtISO
                ? ` · ${target.record.statusChangedAtISO.slice(0, 19).replace('T', ' ')}`
                : ''}
              {target.record.statusChangedByName ? ` (${target.record.statusChangedByName})` : ''}
            </div>
            {target.record.statusReason && (
              <div>Último motivo: {target.record.statusReason}</div>
            )}
            {target.record.suspendedAtISO && (
              <div>Fecha de suspensión/deshabilitación: {target.record.suspendedAtISO.slice(0, 19).replace('T', ' ')}</div>
            )}
            {target.record.revokedAtISO && (
              <div className="text-red-800 font-medium">
                Fecha de revocación definitiva: {target.record.revokedAtISO.slice(0, 19).replace('T', ' ')}
              </div>
            )}
          </div>
        )}

        {localError && (
          <div className="bg-red-50 border border-red-300 text-red-900 text-xs px-3 py-2 rounded-sm flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{localError}</span>
          </div>
        )}

        {canSuspendReactivate && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-navy-deep block">Estado operativo</span>
                <select
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as IssuingResourceStatus)}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
                >
                  <option value="active" disabled={isRevoked}>
                    Activo (vigente para emitir)
                  </option>
                  <option value="disabled">Deshabilitado</option>
                  <option value="suspended">Suspendido</option>
                  <option value="revoked">Revocado (definitivo)</option>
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
                <span className="font-semibold text-navy-deep block">Vigencia hasta</span>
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
                Categorías documentales permitidas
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
                value={usageConditions}
                onChange={(e) => setUsageConditions(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              />
            </label>

            <label className="space-y-1 text-xs block">
              <span className="font-semibold text-navy-deep block">
                Motivo del cambio / actualización (obligatorio) *
              </span>
              <input
                type="text"
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ej. Renovación de vigencia anual o suspensión preventiva"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              />
            </label>

            <div className="flex flex-wrap justify-between items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setNextStatus('archived');
                  if (!note.trim()) {
                    setNote('Archivo institucional de recurso sin afectar documentos históricos.');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
              >
                <Archive className="w-3.5 h-3.5" />
                Preparar archivo institucional
              </button>

              <button
                type="submit"
                disabled={saving}
                className="min-h-[40px] px-5 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep disabled:opacity-60 cursor-pointer"
              >
                {saving ? 'Guardando...' : 'Aplicar estado y vigencia'}
              </button>
            </div>
          </form>
        )}

        {/* Historial individual del recurso */}
        {canViewHistory && (
          <div className="space-y-2 pt-3 border-t border-hairline">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-deep">
              <History className="w-3.5 h-3.5 text-gold-dark" />
              Historial individual de cambios ({filteredCenterHistory.length || target.record.modificationHistory?.length || 0})
            </div>
            <div className="max-h-48 overflow-y-auto space-y-1.5 bg-canvas border border-hairline rounded-sm p-3 text-[11px]">
              {filteredCenterHistory.length > 0 ? (
                filteredCenterHistory.map((h) => (
                  <div key={h.entryId} className="border-b border-hairline/70 pb-1.5 last:border-b-0">
                    <div className="font-semibold text-navy-deep">
                      {ISSUING_CENTER_OPERATION_LABELS[h.operation] || h.operation} ·{' '}
                      {h.newStatus}
                    </div>
                    <div className="text-ink-secondary">{h.reason}</div>
                    {h.details && <div className="text-ink-muted">{h.details}</div>}
                    <div className="text-ink-muted">
                      {h.operatorName || h.operatorEmail} · {h.timestampISO.slice(0, 19).replace('T', ' ')}
                    </div>
                  </div>
                ))
              ) : (
                (target.record.modificationHistory || []).map((m, idx) => (
                  <div key={idx} className="border-b border-hairline/70 pb-1.5 last:border-b-0">
                    <div className="font-semibold text-navy-deep">
                      {m.status === 'updated'
                        ? 'Actualizado'
                        : RESOURCE_STATUS_LABELS[m.status] || m.status}{' '}
                      · {m.action}
                    </div>
                    <div className="text-ink-muted">{m.note}</div>
                    <div className="text-ink-muted">
                      {m.changedByName} · {m.changedAtISO.slice(0, 16).replace('T', ' ')}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Sección separada de eliminación segura */}
        {canDeleteResources && (
          <div className="pt-3 border-t border-hairline bg-red-50/50 border border-red-200 rounded-sm p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-950">
                <ShieldAlert className="w-4 h-4 text-red-700" />
                Zona de eliminación segura (sujeta a verificación de uso histórico)
              </div>
              <button
                type="button"
                disabled={checkingDep}
                onClick={() => void handleCheckDependencies()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-red-300 bg-white text-red-900 rounded-sm hover:bg-red-50 cursor-pointer disabled:opacity-60"
              >
                <Trash2 className="w-3.5 h-3.5" />
                {checkingDep ? 'Verificando dependencias...' : 'Verificar y evaluar eliminación'}
              </button>
            </div>

            {depReport && !depReport.canDelete && (
              <div className="bg-white border border-amber-300 rounded-sm p-3 text-xs space-y-1.5">
                <div className="font-semibold text-amber-950">
                  Eliminación física bloqueada para proteger la integridad documental
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-ink-secondary">
                  {depReport.reasons.map((r, idx) => (
                    <li key={idx}>{r}</li>
                  ))}
                </ul>
                <p className="text-[11px] text-ink-muted">
                  Recomendación institucional: utilice el cambio de estado a «Deshabilitado»,
                  «Suspendido», «Revocado» o «Archivado» arriba para impedir nuevas emisiones.
                </p>
              </div>
            )}

            {depReport && depReport.canDelete && (
              <div className="bg-white border border-emerald-300 rounded-sm p-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <span className="text-emerald-950">
                  Recurso libre de dependencias en documentos y servicios. Puede eliminarse de
                  forma individual sin afectar registros hermanos ni históricos.
                </span>
                <button
                  type="button"
                  onClick={() => onRequestSafeDelete(target, depReport)}
                  className="px-3.5 py-1.5 text-xs font-semibold bg-danger text-white rounded-sm hover:opacity-90 cursor-pointer"
                >
                  Proceder con eliminación definitiva
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
