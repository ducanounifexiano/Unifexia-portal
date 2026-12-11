import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import { EmptyState } from '../../../../components/ui/EmptyState';
import {
  INSTITUTIONAL_MEMBER_SECTIONS,
  resolveActiveStatusIdsForAccount,
  resolveMemberTiersForAccount,
  resolveUserInstitutionalSections,
} from '../../../../lib/documentLabels';
import {
  grantManualStatusAssignment,
  reconcileSafeUserStatusMirrors,
  runLiveStatusConsistencyAudit,
  transitionStatusAssignmentLifecycle,
} from '../../../../lib/firebase/services/statusesService';
import {
  ACCOUNT_CATEGORY_LABELS_ES,
  STATUS_LIFECYCLE_LABELS,
  computeValidUntilISO,
  evaluateStatusAccessConditions,
  resolveAssignmentEffectiveLifecycle,
  type StatusConsistencyReport,
} from '../../../../lib/statusRules';
import type {
  InstitutionalStatusRecord,
  StatusAssignmentRecord,
  UserAccountRecord,
} from '../../../../types/portal';

interface AccountRegistryViewProps {
  users: UserAccountRecord[];
  statuses: InstitutionalStatusRecord[];
  assignments: StatusAssignmentRecord[];
  actorUid: string;
  actorEmail: string;
  operatorName: string;
  onRefresh: () => Promise<void>;
  onFeedback: (type: 'ok' | 'err', text: string) => void;
}

const HISTORY_ACTION_LABELS: Record<string, string> = {
  granted: 'Otorgada',
  suspended: 'Suspendida',
  reactivated: 'Reactivada',
  revoked: 'Retirada',
  expired: 'Vencida',
  review_flagged: 'Marcada para revisión',
};

export function AccountRegistryView({
  users,
  statuses,
  assignments,
  actorUid,
  actorEmail,
  operatorName,
  onRefresh,
  onFeedback,
}: AccountRegistryViewProps) {
  const todayISO = new Date().toISOString().slice(0, 10);

  // Elemento 1: Otorgar condición/estado
  const [grantOpen, setGrantOpen] = useState(false);
  const [selectedUid, setSelectedUid] = useState('');
  const [selectedStatusId, setSelectedStatusId] = useState('');
  const [grantReason, setGrantReason] = useState('');
  const [validFromISO, setValidFromISO] = useState(todayISO);
  const [validUntilISO, setValidUntilISO] = useState('');
  const [grantSubmitting, setGrantSubmitting] = useState(false);

  // Elemento 2: Barra de búsqueda
  const [searchTerm, setSearchTerm] = useState('');

  // Control de historial y transición de ciclo de vida
  const [expandedUsers, setExpandedUsers] = useState<Record<string, boolean>>({});
  const [transitionModal, setTransitionModal] = useState<{
    assignment: StatusAssignmentRecord;
    targetUser: UserAccountRecord;
    action: 'suspend' | 'reactivate' | 'revoke';
  } | null>(null);
  const [transitionReason, setTransitionReason] = useState('');
  const [transitionBusy, setTransitionBusy] = useState(false);

  // Auditoría y reconciliación segura de consistencia
  const [auditOpen, setAuditOpen] = useState(false);
  const [auditBusy, setAuditBusy] = useState(false);
  const [reconcilingBusy, setReconcilingBusy] = useState(false);
  const [auditReport, setAuditReport] = useState<StatusConsistencyReport | null>(null);

  const assignmentsByUid = useMemo(() => {
    const map = new Map<string, StatusAssignmentRecord[]>();
    for (const asg of assignments) {
      const list = map.get(asg.uid) || [];
      list.push(asg);
      map.set(asg.uid, list);
    }
    return map;
  }, [assignments]);

  // Solo condiciones activas que permiten asignación manual
  const manuallyGrantableStatuses = useMemo(
    () =>
      statuses.filter((s) => {
        if (!s.isActive) return false;
        const mode = s.assignmentMode || 'manual';
        return mode === 'manual' || mode === 'both';
      }),
    [statuses],
  );

  const selectedGrantUser = useMemo(
    () => users.find((u) => u.uid === selectedUid) || null,
    [users, selectedUid],
  );
  const selectedGrantStatus = useMemo(
    () =>
      manuallyGrantableStatuses.find((s) => s.statusId === selectedStatusId) || null,
    [manuallyGrantableStatuses, selectedStatusId],
  );

  const grantEligibility = useMemo(() => {
    if (!selectedGrantUser || !selectedGrantStatus) {
      return { eligible: true, reasons: [] as string[] };
    }
    const userAssignments = assignmentsByUid.get(selectedGrantUser.uid) || [];
    const activeIds = resolveActiveStatusIdsForAccount(
      selectedGrantUser,
      statuses,
      userAssignments,
      todayISO,
    );
    const evalResult = evaluateStatusAccessConditions(
      selectedGrantStatus,
      selectedGrantUser,
      activeIds,
    );
    const reasons = [...evalResult.reasons];
    const alreadyActive = userAssignments.some(
      (a) =>
        a.statusId === selectedGrantStatus.statusId &&
        resolveAssignmentEffectiveLifecycle(a, todayISO) === 'active',
    );
    if (alreadyActive) {
      reasons.push('Esta cuenta ya posee esta condición vigente.');
    }
    return { eligible: reasons.length === 0, reasons };
  }, [
    selectedGrantUser,
    selectedGrantStatus,
    assignmentsByUid,
    statuses,
    todayISO,
  ]);

  const handleSelectGrantStatus = (nextStatusId: string) => {
    setSelectedStatusId(nextStatusId);
    const st = manuallyGrantableStatuses.find((s) => s.statusId === nextStatusId);
    if (st) {
      setValidUntilISO(
        computeValidUntilISO(validFromISO, st.validityMode, st.defaultValidityDays),
      );
    } else {
      setValidUntilISO('');
    }
  };

  const handleSubmitManualGrant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedGrantUser || !selectedGrantStatus) return;
    if (!grantEligibility.eligible) {
      onFeedback('err', grantEligibility.reasons.join(' '));
      return;
    }
    setGrantSubmitting(true);
    try {
      await grantManualStatusAssignment({
        targetUser: selectedGrantUser,
        status: selectedGrantStatus,
        allStatuses: statuses,
        reason: grantReason,
        validFromISO,
        validUntilISO,
        actorUid,
        actorEmail,
        operatorName,
      });
      onFeedback(
        'ok',
        `Condición "${selectedGrantStatus.name}" otorgada manualmente a @${selectedGrantUser.username}.`,
      );
      setGrantReason('');
      setSelectedStatusId('');
      setValidUntilISO('');
      setGrantOpen(false);
      await onRefresh();
    } catch (err) {
      onFeedback(
        'err',
        err instanceof Error ? err.message : 'Error al otorgar la condición.',
      );
    } finally {
      setGrantSubmitting(false);
    }
  };

  // Elemento 3: Catálogo de cuentas filtradas
  const filteredUsers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => {
      if (
        u.username.toLowerCase().includes(q) ||
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
      ) {
        return true;
      }
      const userAsg = assignmentsByUid.get(u.uid) || [];
      return userAsg.some(
        (a) =>
          a.statusNameSnapshot.toLowerCase().includes(q) ||
          a.statusCode.toLowerCase().includes(q),
      );
    });
  }, [users, searchTerm, assignmentsByUid]);

  const handleConfirmTransition = async () => {
    if (!transitionModal) return;
    if (transitionReason.trim().length < 3) {
      onFeedback(
        'err',
        'Indique un motivo administrativo de al menos 3 caracteres para registrar en historial.',
      );
      return;
    }
    setTransitionBusy(true);
    try {
      await transitionStatusAssignmentLifecycle({
        assignment: transitionModal.assignment,
        targetUser: transitionModal.targetUser,
        allStatuses: statuses,
        action: transitionModal.action,
        reason: transitionReason,
        actorUid,
        actorEmail,
        operatorName,
      });
      onFeedback(
        'ok',
        `Estado de "${transitionModal.assignment.statusNameSnapshot}" actualizado para @${transitionModal.targetUser.username}.`,
      );
      setTransitionModal(null);
      setTransitionReason('');
      await onRefresh();
    } catch (err) {
      onFeedback(
        'err',
        err instanceof Error
          ? err.message
          : 'No fue posible actualizar la condición asignada.',
      );
    } finally {
      setTransitionBusy(false);
    }
  };

  const handleRunConsistencyAudit = async () => {
    setAuditOpen(true);
    setAuditBusy(true);
    try {
      const res = await runLiveStatusConsistencyAudit();
      setAuditReport(res.report);
    } catch (err) {
      onFeedback(
        'err',
        err instanceof Error
          ? err.message
          : 'No fue posible ejecutar la auditoría de consistencia.',
      );
    } finally {
      setAuditBusy(false);
    }
  };

  const handleReconcileSafeMirrors = async () => {
    setReconcilingBusy(true);
    try {
      const res = await reconcileSafeUserStatusMirrors({
        actorUid,
        actorEmail,
        operatorName,
      });
      setAuditReport(res.reportAfter);
      onFeedback(
        'ok',
        `Reconciliación segura completada: ${res.updatedUsersCount} cuenta(s), ${res.updatedCitizensCount} expediente(s) ciudadanos y ${res.expiredAssignmentsCount} vencimiento(s) sincronizados sin eliminar registros.`,
      );
      await onRefresh();
    } catch (err) {
      onFeedback(
        'err',
        err instanceof Error
          ? err.message
          : 'No fue posible ejecutar la reconciliación segura de espejos.',
      );
    } finally {
      setReconcilingBusy(false);
    }
  };

  return (
    <div className="space-y-5 min-w-0">
      {/* ELEMENTO 1: Otorgar condición/estado + Auditoría de consistencia */}
      <div className="space-y-4 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setGrantOpen((prev) => !prev)}
            className="inline-flex items-center gap-2 min-h-[42px] rounded-[4px] bg-accent px-4 py-2 text-xs font-medium text-accent-ink hover:bg-accent-hover transition-colors"
          >
            {grantOpen ? (
              <>
                <X className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Cerrar formulario de otorgamiento</span>
              </>
            ) : (
              <>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Otorgar condición/estado</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={auditBusy}
            onClick={() => {
              if (auditOpen && auditReport) {
                setAuditOpen(false);
              } else {
                void handleRunConsistencyAudit();
              }
            }}
            className="inline-flex items-center gap-2 min-h-[42px] rounded-[4px] border border-hairline bg-surface px-4 py-2 text-xs font-medium text-navy-deep hover:bg-surface-muted transition-colors disabled:opacity-50"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {auditBusy
                ? 'Auditando consistencia...'
                : auditOpen
                  ? 'Ocultar auditoría de consistencia'
                  : 'Auditoría y reconciliación de consistencia'}
            </span>
          </button>
        </div>

        {auditOpen && (
          <div className="rounded-[4px] border border-hairline bg-surface-muted p-4 sm:p-5 space-y-4 min-w-0 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
              <div>
                <h4 className="font-serif text-lg font-semibold text-ink">
                  Auditoría de consistencia y espejos institucionales
                </h4>
                <p className="text-ink-muted mt-0.5">
                  Diagnóstico no destructivo de /users, /citizens e /institutionalStatusAssignments. No borra expedientes ni documentos.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={auditBusy}
                  onClick={() => void handleRunConsistencyAudit()}
                  className="inline-flex items-center gap-1.5 min-h-[36px] rounded-[4px] border border-hairline bg-surface px-3 py-1.5 font-medium text-ink hover:bg-canvas disabled:opacity-50"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${auditBusy ? 'animate-spin' : ''}`} />
                  <span>Reanalizar</span>
                </button>
                {auditReport && auditReport.safeReconcilableUids.length > 0 && (
                  <button
                    type="button"
                    disabled={reconcilingBusy}
                    onClick={() => void handleReconcileSafeMirrors()}
                    className="inline-flex items-center gap-1.5 min-h-[36px] rounded-[4px] bg-accent px-3 py-1.5 font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                  >
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>
                      {reconcilingBusy
                        ? 'Sincronizando...'
                        : `Reconciliar espejos seguros (${auditReport.safeReconcilableUids.length})`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {auditReport && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div className="rounded-[4px] border border-hairline bg-surface p-2.5">
                    <span className="text-ink-muted block text-[11px]">Cuentas evaluadas</span>
                    <strong className="font-mono text-sm text-ink">
                      {auditReport.checkedUsers}
                    </strong>
                  </div>
                  <div className="rounded-[4px] border border-hairline bg-surface p-2.5">
                    <span className="text-ink-muted block text-[11px]">Padrón ciudadano</span>
                    <strong className="font-mono text-sm text-ink">
                      {auditReport.checkedCitizens}
                    </strong>
                  </div>
                  <div className="rounded-[4px] border border-hairline bg-surface p-2.5">
                    <span className="text-ink-muted block text-[11px]">
                      Desincronías seguras
                    </span>
                    <strong className="font-mono text-sm text-navy-deep">
                      {auditReport.safeReconcilableUids.length} cuenta(s)
                    </strong>
                  </div>
                  <div className="rounded-[4px] border border-hairline bg-surface p-2.5">
                    <span className="text-ink-muted block text-[11px]">
                      Revisión manual requerida
                    </span>
                    <strong className="font-mono text-sm text-danger">
                      {auditReport.manualReviewCount} hallazgo(s)
                    </strong>
                  </div>
                </div>

                {auditReport.anomalies.length === 0 ? (
                  <p className="text-green font-medium">
                    Consistencia verificada: todos los espejos de usuarios, fichas ciudadanas y asignaciones vigentes coinciden sin anomalías.
                  </p>
                ) : (
                  <div className="space-y-1.5 max-h-60 overflow-y-auto border border-hairline bg-surface p-3 rounded-[4px]">
                    {auditReport.anomalies.slice(0, 30).map((item) => (
                      <div
                        key={item.id}
                        className="flex flex-wrap items-start justify-between gap-2 border-b border-hairline/60 last:border-b-0 pb-1.5 last:pb-0"
                      >
                        <span className="text-ink break-words flex-1 min-w-0">
                          <span className="font-mono text-[10px] uppercase mr-1.5 text-ink-muted">
                            [{item.kind}]
                          </span>
                          {item.summary}
                        </span>
                        <span
                          className={`font-mono text-[10px] shrink-0 ${
                            item.safeAutoReconcilable ? 'text-navy-deep' : 'text-danger'
                          }`}
                        >
                          {item.safeAutoReconcilable
                            ? 'Auto-reconciliable'
                            : 'Revisión manual'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {grantOpen && (
          <form
            onSubmit={(e) => void handleSubmitManualGrant(e)}
            className="rounded-[4px] border border-hairline bg-surface-muted p-4 sm:p-5 space-y-4 min-w-0"
          >
            <div className="border-b border-hairline pb-2.5">
              <h4 className="font-serif text-lg font-semibold text-ink">
                Otorgar condición/estado manualmente a una cuenta
              </h4>
              <p className="text-xs text-ink-muted mt-0.5">
                Solo se listan condiciones activas del catálogo cuyo modo de asignación habilita la vía manual y se validan en tiempo real sus requisitos de acceso.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="min-w-0">
                <label
                  htmlFor="grant-account-select"
                  className="block text-xs font-medium text-ink mb-1.5"
                >
                  Cuenta de usuario *
                </label>
                <select
                  id="grant-account-select"
                  required
                  value={selectedUid}
                  onChange={(e) => setSelectedUid(e.target.value)}
                  className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-surface px-3 py-2 text-sm text-ink"
                >
                  <option value="">-- Seleccione cuenta registrada --</option>
                  {users.map((u) => (
                    <option key={u.uid} value={u.uid}>
                      @{u.username} — {u.displayName} ({u.isCitizen ? 'Ciudadano' : 'No ciudadano'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="grant-status-select"
                  className="block text-xs font-medium text-ink mb-1.5"
                >
                  Condición institucional activa (manual) *
                </label>
                <select
                  id="grant-status-select"
                  required
                  value={selectedStatusId}
                  onChange={(e) => handleSelectGrantStatus(e.target.value)}
                  className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-surface px-3 py-2 text-sm text-ink"
                >
                  <option value="">-- Seleccione condición elegible --</option>
                  {manuallyGrantableStatuses.map((st) => (
                    <option key={st.statusId} value={st.statusId}>
                      {st.name} ({st.code})
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="grant-valid-from"
                  className="block text-xs font-medium text-ink mb-1.5"
                >
                  Fecha de inicio de vigencia
                </label>
                <input
                  id="grant-valid-from"
                  type="date"
                  value={validFromISO}
                  onChange={(e) => {
                    const nextFrom = e.target.value;
                    setValidFromISO(nextFrom);
                    if (selectedGrantStatus) {
                      setValidUntilISO(
                        computeValidUntilISO(
                          nextFrom,
                          selectedGrantStatus.validityMode,
                          selectedGrantStatus.defaultValidityDays,
                        ),
                      );
                    }
                  }}
                  className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-surface px-3 py-2 text-sm font-mono text-ink"
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="grant-valid-until"
                  className="block text-xs font-medium text-ink mb-1.5"
                >
                  Fecha de vencimiento (vacío = indefinida)
                </label>
                <input
                  id="grant-valid-until"
                  type="date"
                  value={validUntilISO}
                  onChange={(e) => setValidUntilISO(e.target.value)}
                  className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-surface px-3 py-2 text-sm font-mono text-ink"
                />
              </div>

              <div className="md:col-span-2 min-w-0">
                <label
                  htmlFor="grant-reason-input"
                  className="block text-xs font-medium text-ink mb-1.5"
                >
                  Motivo o fundamento administrativo *
                </label>
                <input
                  id="grant-reason-input"
                  type="text"
                  required
                  minLength={3}
                  value={grantReason}
                  onChange={(e) => setGrantReason(e.target.value)}
                  placeholder="Ej. Acreditación consular aprobada conforme a acta oficial #104"
                  className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-surface px-3 py-2 text-sm text-ink"
                />
              </div>
            </div>

            {selectedGrantUser && selectedGrantStatus && !grantEligibility.eligible && (
              <div
                role="alert"
                className="rounded-[4px] border border-danger/40 bg-surface p-3.5 text-xs text-danger flex items-start gap-2"
              >
                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="space-y-1 min-w-0">
                  <p className="font-semibold">
                    La cuenta seleccionada no cumple las condiciones de acceso:
                  </p>
                  <ul className="list-disc pl-4 space-y-0.5">
                    {grantEligibility.reasons.map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setGrantOpen(false)}
                className="min-h-[40px] rounded-[4px] border border-hairline bg-surface px-4 py-2 text-xs font-medium text-ink hover:bg-canvas"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={
                  grantSubmitting ||
                  !selectedGrantUser ||
                  !selectedGrantStatus ||
                  !grantEligibility.eligible
                }
                className="inline-flex items-center gap-1.5 min-h-[40px] rounded-[4px] bg-accent px-4 py-2 text-xs font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-50"
              >
                <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {grantSubmitting ? 'Otorgando...' : 'Confirmar otorgamiento'}
                </span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* ELEMENTO 2: Barra de búsqueda */}
      <div className="rounded-[4px] border border-hairline bg-surface-muted p-4 min-w-0">
        <label
          htmlFor="accounts-registry-search"
          className="block text-xs font-medium text-ink mb-1.5"
        >
          Barra de búsqueda
        </label>
        <div className="relative">
          <Search
            className="h-4 w-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            id="accounts-registry-search"
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar cuenta por usuario (@), nombre, correo o condición asignada..."
            className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-surface pl-9 pr-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      {/* ELEMENTO 3: Catálogo de cuentas filtradas */}
      {filteredUsers.length === 0 ? (
        <EmptyState
          title="No se encontraron cuentas para los criterios ingresados"
          description="Ajuste el texto de la barra de búsqueda."
        />
      ) : (
        <div className="space-y-4 min-w-0">
          {filteredUsers.map((account) => {
            const userAssignments = assignmentsByUid.get(account.uid) || [];
            const activeIds = resolveActiveStatusIdsForAccount(
              account,
              statuses,
              userAssignments,
              todayISO,
            );
            const unlockedSections = resolveUserInstitutionalSections(
              account,
              statuses,
              userAssignments,
              todayISO,
            );
            const resolvedTiers = resolveMemberTiersForAccount(
              account,
              statuses,
              userAssignments,
              todayISO,
            );

            const activeAssignments = userAssignments.filter((asg) => {
              const stDef = statuses.find((s) => s.statusId === asg.statusId);
              return (
                resolveAssignmentEffectiveLifecycle(asg, todayISO) === 'active' &&
                (!stDef || stDef.isActive)
              );
            });
            const historicalAssignments = userAssignments.filter(
              (asg) => !activeAssignments.some((a) => a.assignmentId === asg.assignmentId),
            );

            const legacyFallbackIds = Array.from(
              new Set([
                ...(Array.isArray(account.institutionalStatusIds)
                  ? account.institutionalStatusIds
                  : []),
                ...(account.institutionalStatusId ? [account.institutionalStatusId] : []),
              ]),
            ).filter(
              (id) =>
                Boolean(id) &&
                !userAssignments.some((asg) => asg.statusId === id),
            );

            const isHistoryOpen = Boolean(expandedUsers[account.uid]);

            return (
              <article
                key={account.uid}
                className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-5 space-y-4 min-w-0"
              >
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 border-b border-hairline pb-3 min-w-0">
                  <div className="min-w-0">
                    <h4 className="font-serif text-lg font-semibold text-ink break-words">
                      {account.displayName}{' '}
                      <span className="font-mono text-xs font-normal text-ink-muted">
                        @{account.username}
                      </span>
                    </h4>
                    <p className="text-xs text-ink-muted break-words mt-0.5">
                      {ACCOUNT_CATEGORY_LABELS_ES[account.accountCategory] ||
                        account.accountCategory}{' '}
                      ·{' '}
                      <strong className="font-medium text-ink">
                        {account.isCitizen ? 'Ciudadanía aprobada' : 'Sin ciudadanía'}
                      </strong>{' '}
                      · <span className="break-all">{account.email}</span>
                    </p>
                  </div>

                  <div className="text-xs sm:text-right shrink-0">
                    <p className="font-mono tabular-nums text-navy-deep font-semibold">
                      {activeAssignments.length} vigente(s) ·{' '}
                      {historicalAssignments.length} histórico(s)
                    </p>
                    <p className="text-[11px] text-ink-muted mt-0.5">
                      Espacios:{' '}
                      {unlockedSections.length > 0
                        ? unlockedSections
                            .map(
                              (k) =>
                                INSTITUTIONAL_MEMBER_SECTIONS.find((s) => s.key === k)
                                  ?.shortLabel || k,
                            )
                            .join(' · ')
                        : 'Solo Mis Documentos'}
                      {account.isCitizen ? ' (nivel ciudadano)' : ''}
                      {!account.isCitizen &&
                      (account.allowedDocTiers || []).includes('citizen') ? (
                        <span className="text-danger font-medium">
                          {' '}
                          · [Alerta: caché ciudadana residual]
                        </span>
                      ) : null}
                    </p>
                  </div>
                </div>

                {/* Condiciones vigentes */}
                <div className="space-y-2 min-w-0">
                  <p className="font-mono text-[11px] uppercase tracking-wider text-navy-deep">
                    Condiciones vigentes ({activeAssignments.length})
                  </p>
                  {activeAssignments.length === 0 && legacyFallbackIds.length === 0 ? (
                    <p className="text-xs text-ink-muted">
                      Esta cuenta no posee condiciones institucionales vigentes en Mi Espacio.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {activeAssignments.map((asg) => {
                        const stDef = statuses.find((s) => s.statusId === asg.statusId);
                        const secLabels = (asg.grantsSectionsSnapshot || []).map(
                          (k) =>
                            INSTITUTIONAL_MEMBER_SECTIONS.find((s) => s.key === k)
                              ?.shortLabel || k,
                        );
                        return (
                          <div
                            key={asg.assignmentId}
                            className="rounded-[4px] border border-hairline bg-surface-muted p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3 min-w-0"
                          >
                            <div className="space-y-1 min-w-0">
                              <p className="text-xs font-semibold text-ink break-words">
                                {stDef?.name || asg.statusNameSnapshot}{' '}
                                <span className="font-mono font-normal text-ink-muted">
                                  ({asg.statusCode})
                                </span>{' '}
                                · <span className="text-green">Vigente</span> · Origen:{' '}
                                {asg.origin === 'automatic' ? 'Automático' : 'Manual'}
                              </p>
                              <p className="text-[11px] text-ink-muted break-words">
                                Vigencia:{' '}
                                <span className="font-mono tabular-nums">
                                  {asg.validFromISO || '—'} →{' '}
                                  {asg.validUntilISO || 'Indefinida'}
                                </span>
                                {asg.triggerDocumentFolio
                                  ? ` · Folio origen: ${asg.triggerDocumentFolio}`
                                  : asg.triggerReferenceId
                                    ? ` · Ref.: ${asg.triggerReferenceId}`
                                    : ''}
                                {secLabels.length > 0
                                  ? ` · Mi Espacio: ${secLabels.join(', ')}`
                                  : ''}
                              </p>
                              <p className="text-[11px] text-ink-muted break-words">
                                Motivo: {asg.reason}
                              </p>
                              {asg.reviewFlagged && (
                                <p className="text-[11px] text-danger font-medium break-words">
                                  Revisión pendiente: {asg.reviewFlagNote}
                                </p>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => {
                                  setTransitionReason('');
                                  setTransitionModal({
                                    assignment: asg,
                                    targetUser: account,
                                    action: 'suspend',
                                  });
                                }}
                                className="min-h-[36px] rounded-[4px] border border-hairline bg-surface px-3 py-1 text-xs font-medium text-ink hover:bg-canvas"
                              >
                                Suspender
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setTransitionReason('');
                                  setTransitionModal({
                                    assignment: asg,
                                    targetUser: account,
                                    action: 'revoke',
                                  });
                                }}
                                className="min-h-[36px] rounded-[4px] border border-danger/30 bg-surface px-3 py-1 text-xs font-medium text-danger hover:bg-canvas"
                              >
                                Retirar
                              </button>
                            </div>
                          </div>
                        );
                      })}

                      {legacyFallbackIds.map((legacyId) => {
                        const stDef = statuses.find((s) => s.statusId === legacyId);
                        const isActiveInSync = activeIds.includes(legacyId);
                        const isCitizenMarker = legacyId === 'citizen_active';
                        return (
                          <div
                            key={`legacy-${account.uid}-${legacyId}`}
                            className="rounded-[4px] border border-hairline bg-canvas p-3 text-xs text-ink-muted"
                          >
                            <strong className="text-ink">
                              {isCitizenMarker
                                ? 'Ciudadano Aprobado (marcador heredado de ciudadanía)'
                                : stDef?.name || legacyId}
                            </strong>{' '}
                            ·{' '}
                            {isCitizenMarker
                              ? 'Referencia histórica de ciudadanía (no equivale a condición de catálogo)'
                              : isActiveInSync
                                ? 'Activa (referencia heredada sin asignación trazable)'
                                : 'Inactiva (referencia heredada sin asignación trazable)'}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Historial y otros estados */}
                {historicalAssignments.length > 0 && (
                  <div className="border-t border-hairline pt-3 space-y-2 min-w-0">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedUsers((prev) => ({
                          ...prev,
                          [account.uid]: !prev[account.uid],
                        }))
                      }
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-navy-deep hover:underline"
                    >
                      {isHistoryOpen ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>
                        Ver historial y condiciones no vigentes ({historicalAssignments.length})
                      </span>
                    </button>

                    {isHistoryOpen && (
                      <div className="space-y-2">
                        {historicalAssignments.map((asg) => {
                          const eff = resolveAssignmentEffectiveLifecycle(asg, todayISO);
                          const stDef = statuses.find((s) => s.statusId === asg.statusId);
                          const catalogDisabled = Boolean(stDef && !stDef.isActive);
                          return (
                            <div
                              key={asg.assignmentId}
                              className="rounded-[4px] border border-hairline bg-canvas p-3 space-y-2 min-w-0"
                            >
                              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 min-w-0">
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-ink break-words">
                                    {stDef?.name || asg.statusNameSnapshot}{' '}
                                    <span className="font-mono font-normal text-ink-muted">
                                      ({asg.statusCode})
                                    </span>{' '}
                                    ·{' '}
                                    <span className="text-danger">
                                      {catalogDisabled && eff === 'active'
                                        ? 'Catálogo inhabilitado'
                                        : STATUS_LIFECYCLE_LABELS[eff]}
                                    </span>{' '}
                                    · {asg.origin === 'automatic' ? 'Automático' : 'Manual'}
                                  </p>
                                  <p className="text-[11px] text-ink-muted font-mono tabular-nums">
                                    {asg.validFromISO || '—'} → {asg.validUntilISO || 'Indefinida'}
                                  </p>
                                  {asg.revokeReason && (
                                    <p className="text-[11px] text-ink-muted break-words mt-0.5">
                                      Cierre: {asg.revokeReason}
                                    </p>
                                  )}
                                </div>

                                <div className="flex flex-wrap gap-2 shrink-0">
                                  {eff === 'suspended' && !catalogDisabled && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTransitionReason('');
                                        setTransitionModal({
                                          assignment: asg,
                                          targetUser: account,
                                          action: 'reactivate',
                                        });
                                      }}
                                      className="min-h-[34px] rounded-[4px] border border-hairline bg-surface px-2.5 py-1 text-xs font-medium text-ink hover:bg-surface-muted"
                                    >
                                      Reactivar
                                    </button>
                                  )}
                                  {(eff === 'suspended' || eff === 'expired') && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setTransitionReason('');
                                        setTransitionModal({
                                          assignment: asg,
                                          targetUser: account,
                                          action: 'revoke',
                                        });
                                      }}
                                      className="min-h-[34px] rounded-[4px] border border-danger/30 bg-surface px-2.5 py-1 text-xs font-medium text-danger hover:bg-surface-muted"
                                    >
                                      Retirar definitivamente
                                    </button>
                                  )}
                                </div>
                              </div>

                              {asg.history?.length > 0 && (
                                <div className="border-t border-hairline pt-2 space-y-1">
                                  {asg.history.map((h, i) => (
                                    <p
                                      key={`${asg.assignmentId}-h-${i}`}
                                      className="text-[11px] text-ink-muted break-words"
                                    >
                                      <span className="font-mono">
                                        {h.atISO.slice(0, 19).replace('T', ' ')}
                                      </span>{' '}
                                      · <strong>{HISTORY_ACTION_LABELS[h.action] || h.action}</strong>{' '}
                                      por {h.byName} ({h.origin === 'automatic' ? 'Automático' : 'Manual'}):{' '}
                                      {h.note}
                                    </p>
                                  ))}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Diálogo para suspender / reactivar / retirar con motivo obligatorio */}
      {transitionModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="transition-dialog-title"
        >
          <div className="w-full max-w-md rounded-[4px] border border-hairline bg-surface p-5 sm:p-6 space-y-4">
            <h3
              id="transition-dialog-title"
              className="font-serif text-xl font-semibold text-ink"
            >
              {transitionModal.action === 'suspend'
                ? 'Suspender condición asignada'
                : transitionModal.action === 'reactivate'
                  ? 'Reactivar condición suspendida'
                  : 'Retirar condición institucional'}
            </h3>
            <p className="text-xs text-ink-muted leading-relaxed">
              Cuenta: <strong>@{transitionModal.targetUser.username}</strong> · Condición:{' '}
              <strong>{transitionModal.assignment.statusNameSnapshot}</strong>. Los registros históricos y documentos ya emitidos permanecerán intactos.
            </p>
            <div>
              <label
                htmlFor="transition-reason-input"
                className="block text-xs font-medium text-ink mb-1.5"
              >
                Motivo administrativo obligatorio *
              </label>
              <textarea
                id="transition-reason-input"
                rows={3}
                required
                value={transitionReason}
                onChange={(e) => setTransitionReason(e.target.value)}
                placeholder="Detalle el motivo que quedará asentado en el expediente del usuario y la bitácora..."
                className="w-full rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
              />
            </div>
            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={transitionBusy}
                onClick={() => setTransitionModal(null)}
                className="min-h-[40px] rounded-[4px] border border-hairline bg-canvas px-4 py-2 text-xs font-medium text-ink hover:bg-surface-muted"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={transitionBusy || transitionReason.trim().length < 3}
                onClick={() => void handleConfirmTransition()}
                className={`min-h-[40px] rounded-[4px] px-4 py-2 text-xs font-medium text-accent-ink disabled:opacity-50 ${
                  transitionModal.action === 'reactivate'
                    ? 'bg-accent hover:bg-accent-hover'
                    : 'bg-danger hover:opacity-90'
                }`}
              >
                {transitionBusy
                  ? 'Procesando...'
                  : transitionModal.action === 'suspend'
                    ? 'Confirmar suspensión'
                    : transitionModal.action === 'reactivate'
                      ? 'Confirmar reactivación'
                      : 'Confirmar retiro'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
