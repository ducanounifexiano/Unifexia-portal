import { useMemo, useState } from 'react';
import { CheckCheck, ShieldCheck, Users } from 'lucide-react';
import { EmptyState } from '../../../../components/ui/EmptyState';
import {
  COMM_AUDIENCE_LABELS,
  COMM_PLACEMENT_LABELS,
  COMM_STATUS_LABELS,
  REAL_TARGET_ACCOUNT_CATEGORIES,
  resolveCommunicationAudienceType,
  resolveCommunicationPlacement,
} from '../../../../lib/communicationsLogic';
import type {
  CommunicationReadAckRecord,
  InstitutionalStatusRecord,
  OfficialCommunicationRecord,
  UserAccountRecord,
} from '../../../../types/portal';

interface CommunicationsAudienceViewProps {
  communications: OfficialCommunicationRecord[];
  institutionalStatuses: InstitutionalStatusRecord[];
  users: UserAccountRecord[];
  readAcks: CommunicationReadAckRecord[];
  onOpenCommunication: (comm: OfficialCommunicationRecord) => void;
}

export function CommunicationsAudienceView({
  communications,
  institutionalStatuses,
  users,
  readAcks,
  onOpenCommunication,
}: CommunicationsAudienceViewProps) {
  const [selectedCommId, setSelectedCommId] = useState<string>('');

  const registeredMemberUsers = users;

  const activeStatuses = useMemo(
    () => institutionalStatuses.filter((s) => s.isActive),
    [institutionalStatuses],
  );

  const audienceStats = useMemo(() => {
    const map = new Map<string, number>();
    communications.forEach((c) => {
      const a = resolveCommunicationAudienceType(c);
      map.set(a, (map.get(a) || 0) + 1);
    });
    return map;
  }, [communications]);

  const placementStats = useMemo(() => {
    const map = new Map<string, number>();
    communications.forEach((c) => {
      const p = resolveCommunicationPlacement(c);
      map.set(p, (map.get(p) || 0) + 1);
    });
    return map;
  }, [communications]);

  const ackTrackedComms = useMemo(
    () => communications.filter((c) => c.requireReadAck),
    [communications],
  );

  const selectedCommAcks = useMemo(() => {
    if (!selectedCommId) return [];
    return readAcks.filter((a) => a.commId === selectedCommId);
  }, [readAcks, selectedCommId]);

  return (
    <div className="space-y-6 min-w-0">
      {/* Separación conceptual explícita */}
      <div className="border border-hairline bg-surface-muted p-4 sm:p-5 space-y-2">
        <div className="flex items-center gap-2 text-ink">
          <ShieldCheck className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
          <h4 className="font-serif text-lg font-semibold">
            Política de Ubicación vs. Audiencia Real
          </h4>
        </div>
        <p className="text-xs text-ink-muted leading-relaxed">
          Solo los comunicados clasificados como <strong>Público general</strong> pueden publicarse en el Portal público. Cualquier comunicado dirigido a usuarios registrados, ciudadanos aprobados, tipos de cuenta, estados institucionales o destinatarios específicos queda restringido estrictamente a <strong>Mi Espacio</strong> y protegido por reglas de lectura en Firestore.
        </p>
      </div>

      {/* Conteo real de distribución y audiencias disponibles */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
        <section className="border border-hairline bg-surface p-4 space-y-3">
          <h5 className="text-xs uppercase tracking-wider text-ink-muted font-semibold border-b border-hairline pb-2">
            Distribución por ubicación
          </h5>
          <ul className="space-y-2 text-xs">
            {(['portal_public', 'mi_espacio', 'both'] as const).map((pl) => (
              <li key={pl} className="flex items-center justify-between">
                <span className="text-ink">{COMM_PLACEMENT_LABELS[pl]}</span>
                <strong className="font-mono tabular-nums text-ink">
                  {placementStats.get(pl) || 0}
                </strong>
              </li>
            ))}
          </ul>
        </section>

        <section className="border border-hairline bg-surface p-4 space-y-3">
          <h5 className="text-xs uppercase tracking-wider text-ink-muted font-semibold border-b border-hairline pb-2">
            Segmentación por audiencia
          </h5>
          <ul className="space-y-2 text-xs">
            {(Object.keys(COMM_AUDIENCE_LABELS) as (keyof typeof COMM_AUDIENCE_LABELS)[]).map(
              (aud) => (
                <li key={aud} className="flex items-center justify-between gap-2">
                  <span className="text-ink truncate">{COMM_AUDIENCE_LABELS[aud]}</span>
                  <strong className="font-mono tabular-nums text-ink shrink-0">
                    {audienceStats.get(aud) || 0}
                  </strong>
                </li>
              ),
            )}
          </ul>
        </section>

        <section className="border border-hairline bg-surface p-4 space-y-3">
          <h5 className="text-xs uppercase tracking-wider text-ink-muted font-semibold border-b border-hairline pb-2 flex items-center gap-1.5">
            <Users className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            <span>Universos reales disponibles</span>
          </h5>
          <ul className="space-y-2 text-xs">
            <li className="flex items-center justify-between">
              <span className="text-ink">Cuentas registradas (no admin)</span>
              <strong className="font-mono tabular-nums text-ink">
                {registeredMemberUsers.length}
              </strong>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-ink">Ciudadanos aprobados</span>
              <strong className="font-mono tabular-nums text-ink">
                {registeredMemberUsers.filter((u) => u.isCitizen).length}
              </strong>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-ink">Categorías de cuenta del sistema</span>
              <strong className="font-mono tabular-nums text-ink">
                {REAL_TARGET_ACCOUNT_CATEGORIES.length}
              </strong>
            </li>
            <li className="flex items-center justify-between">
              <span className="text-ink">Estados institucionales activos</span>
              <strong className="font-mono tabular-nums text-ink">
                {activeStatuses.length}
              </strong>
            </li>
          </ul>
        </section>
      </div>

      {/* Confirmaciones explícitas de lectura */}
      <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
          <div className="flex items-center gap-2">
            <CheckCheck className="h-4 w-4 text-accent" aria-hidden="true" />
            <div>
              <h5 className="font-serif text-xl font-semibold text-ink">
                Registro Real de Confirmaciones de Lectura
              </h5>
              <p className="text-xs text-ink-muted">
                Solo se registran confirmaciones cuando el comunicado habilita confirmación explícita y el destinatario pulsa confirmar lectura en Mi Espacio.
              </p>
            </div>
          </div>
        </div>

        {ackTrackedComms.length === 0 ? (
          <EmptyState
            title="Sin comunicados con confirmación de lectura habilitada"
            description="Puede activar la opción de confirmación explícita de lectura al redactar o editar un comunicado dirigido a usuarios en Mi Espacio."
          />
        ) : (
          <div className="space-y-4">
            <div className="max-w-lg">
              <label className="block text-xs text-ink-muted mb-1">
                Seleccionar comunicado con acuse de lectura
              </label>
              <select
                value={selectedCommId}
                onChange={(e) => setSelectedCommId(e.target.value)}
                className="w-full border border-hairline bg-canvas px-3 py-2 text-xs"
              >
                <option value="">— Seleccione un comunicado —</option>
                {ackTrackedComms.map((c) => {
                  const count = readAcks.filter((a) => a.commId === c.commId).length;
                  return (
                    <option key={c.commId} value={c.commId}>
                      [{c.referenceCode}] {c.title} ({COMM_STATUS_LABELS[c.status]} ·{' '}
                      {count} confirmaciones)
                    </option>
                  );
                })}
              </select>
            </div>

            {selectedCommId && (
              <div className="border border-hairline bg-canvas divide-y divide-hairline">
                {selectedCommAcks.length === 0 ? (
                  <p className="p-4 text-xs text-ink-muted">
                    Ningún destinatario ha registrado confirmación de lectura para este comunicado todavía.
                  </p>
                ) : (
                  selectedCommAcks.map((ack) => (
                    <div
                      key={ack.ackId}
                      className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div>
                        <strong className="text-ink">{ack.displayName}</strong>{' '}
                        <span className="font-mono text-ink-muted">@{ack.username}</span>
                      </div>
                      <span className="font-mono text-ink-muted tabular-nums">
                        Confirmado: {ack.acknowledgedAtISO.slice(0, 16).replace('T', ' ')} UTC
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Matriz resumida de comunicados y destinatarios */}
      <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-3">
        <h5 className="font-serif text-lg font-semibold text-ink border-b border-hairline pb-2">
          Detalle de Segmentación por Comunicado
        </h5>
        {communications.length === 0 ? (
          <p className="text-xs text-ink-muted">No hay comunicados registrados.</p>
        ) : (
          <div className="overflow-x-auto border border-hairline">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-hairline bg-surface-muted uppercase tracking-wider text-ink-muted">
                  <th className="py-2.5 px-3 font-medium">Referencia</th>
                  <th className="py-2.5 px-3 font-medium">Título</th>
                  <th className="py-2.5 px-3 font-medium">Ubicación</th>
                  <th className="py-2.5 px-3 font-medium">Audiencia</th>
                  <th className="py-2.5 px-3 font-medium">Estado</th>
                  <th className="py-2.5 px-3 font-medium">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {communications.map((c) => {
                  const aud = resolveCommunicationAudienceType(c);
                  const pl = resolveCommunicationPlacement(c);
                  return (
                    <tr key={c.commId} className="hover:bg-surface-muted/50">
                      <td className="py-2.5 px-3 font-mono text-gold whitespace-nowrap">
                        {c.referenceCode}
                      </td>
                      <td className="py-2.5 px-3 text-ink font-medium">{c.title}</td>
                      <td className="py-2.5 px-3 text-ink-muted whitespace-nowrap">
                        {COMM_PLACEMENT_LABELS[pl]}
                      </td>
                      <td className="py-2.5 px-3 text-ink-muted">
                        {COMM_AUDIENCE_LABELS[aud]}
                      </td>
                      <td className="py-2.5 px-3 text-ink whitespace-nowrap">
                        {COMM_STATUS_LABELS[c.status]}
                      </td>
                      <td className="py-2.5 px-3">
                        <button
                          type="button"
                          onClick={() => onOpenCommunication(c)}
                          className="text-accent font-semibold hover:underline"
                        >
                          Configurar
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
