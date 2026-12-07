import { useState } from 'react';
import {
  ArrowRight,
  CheckCheck,
  CheckCircle2,
  ExternalLink,
  FileText,
  Landmark,
  ShieldAlert,
} from 'lucide-react';
import { RichContentRenderer } from '../../../components/editorial/RichContentRenderer';
import { AvatarCrest } from '../../../components/ui/AvatarCrest';
import { useI18n } from '../../../i18n';
import { isCommunicationExpired } from '../../../lib/communicationsLogic';
import { INSTITUTIONAL_MEMBER_SECTIONS } from '../../../lib/documentLabels';
import { isSafeRichUrl } from '../../../lib/richContent';
import {
  STATUS_LIFECYCLE_LABELS,
  resolveAssignmentEffectiveLifecycle,
} from '../../../lib/statusRules';
import type {
  ApplicationRecord,
  CitizenRecord,
  CommunicationReadAckRecord,
  DocumentRecord,
  InstitutionalMemberSectionKey,
  InstitutionalStatusRecord,
  OfficialCommunicationRecord,
  StatusAssignmentRecord,
  UserAccountRecord,
} from '../../../types/portal';

interface MemberDashboardSectionProps {
  accountRecord: UserAccountRecord;
  citizenRecord: CitizenRecord | null;
  applications: ApplicationRecord[];
  documents: DocumentRecord[];
  citizenCommunications: OfficialCommunicationRecord[];
  communicationAcks?: CommunicationReadAckRecord[];
  onAcknowledgeCommunication?: (commId: string) => Promise<void>;
  unlockedSections?: InstitutionalMemberSectionKey[];
  activeStatuses?: InstitutionalStatusRecord[];
  statusAssignments?: StatusAssignmentRecord[];
  isAnyAdmin: boolean;
  onNavigate: (path: string) => void;
}

export function MemberDashboardSection({
  accountRecord,
  citizenRecord,
  applications,
  documents,
  citizenCommunications,
  communicationAcks = [],
  onAcknowledgeCommunication,
  unlockedSections,
  activeStatuses = [],
  statusAssignments = [],
  isAnyAdmin,
  onNavigate,
}: MemberDashboardSectionProps) {
  const { t } = useI18n();
  const [expandedCommId, setExpandedCommId] = useState<string | null>(null);
  const [ackingId, setAckingId] = useState<string | null>(null);
  const resolvedSectionLabels = (unlockedSections || [])
    .map((key) => INSTITUTIONAL_MEMBER_SECTIONS.find((s) => s.key === key)?.label || key);
  const todayISO = new Date().toISOString().slice(0, 10);
  const effectiveActiveAssignments = statusAssignments.filter((asg) => {
    const def = activeStatuses.find((s) => s.statusId === asg.statusId);
    return (
      resolveAssignmentEffectiveLifecycle(asg, todayISO) === 'active' &&
      (!def || def.isActive)
    );
  });
  const pendingApps = applications.filter((a) =>
    ['draft', 'submitted', 'under_review', 'info_requested'].includes(a.status),
  );
  const infoRequestedApps = applications.filter((a) => a.status === 'info_requested');
  const activeDocs = documents.filter((d) => d.status === 'active');

  return (
    <div className="space-y-8">
      {/* Cabecera de identidad del miembro (sin mostrar el correo como identidad principal) */}
      <section className="border border-hairline bg-surface p-4 sm:p-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-5 sm:gap-6">
        <div className="flex items-center gap-4 min-w-0">
          <AvatarCrest preset={accountRecord.avatarPreset} size="md" />
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-widest text-bronze font-medium">
              {t.labels.accountCategories[accountRecord.accountCategory]}
            </p>
            <h2 className="mt-1 font-serif text-2xl sm:text-3xl font-semibold text-ink break-words">
              {accountRecord.displayName}
            </h2>
            <p className="text-xs text-ink-muted font-mono mt-0.5 break-all">
              @{accountRecord.username}
              {citizenRecord ? ` · Registro ${citizenRecord.registryNumber}` : ''}
            </p>
          </div>
        </div>

        <div className="text-sm sm:text-right space-y-1">
          <p className="text-xs uppercase tracking-widest text-ink-muted">
            Estado institucional
          </p>
          <p className="font-medium text-ink">
            {accountRecord.institutionalStatusLabel || 'Sin estatus ciudadano'}
          </p>
        </div>
      </section>

      {accountRecord.accountCategory === 'suspended' ||
      accountRecord.accountCategory === 'restricted' ? (
        <div className="border border-danger/40 bg-surface-muted p-5 flex items-start gap-3 text-sm">
          <ShieldAlert className="h-5 w-5 text-danger shrink-0 mt-0.5" aria-hidden="true" />
          <p className="text-ink">
            Su cuenta presenta una restricción o suspensión administrativa activa. Algunas gestiones pueden estar limitadas hasta resolución institucional.
          </p>
        </div>
      ) : null}

      {/* Métricas personales reales */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-5">
        <div className="border border-hairline bg-surface p-5 space-y-1">
          <p className="text-xs uppercase tracking-wider text-ink-muted">
            Solicitudes en curso
          </p>
          <p className="font-serif text-3xl font-semibold text-ink tabular-nums">
            {pendingApps.length}
          </p>
          <p className="text-xs text-ink-muted">
            {infoRequestedApps.length > 0
              ? `${infoRequestedApps.length} requiere información adicional`
              : 'Seguimiento en Mis Solicitudes'}
          </p>
        </div>

        <div className="border border-hairline bg-surface p-5 space-y-1">
          <p className="text-xs uppercase tracking-wider text-ink-muted">
            Documentos disponibles
          </p>
          <p className="font-serif text-3xl font-semibold text-ink tabular-nums">
            {activeDocs.length}
          </p>
          <p className="text-xs text-ink-muted">
            Emitidos según su titularidad y permisos
          </p>
        </div>

        <div className="border border-hairline bg-surface p-5 space-y-1">
          <p className="text-xs uppercase tracking-wider text-ink-muted">
            Nivel de ciudadanía
          </p>
          <p className="font-serif text-2xl font-semibold text-ink pt-1">
            {accountRecord.isCitizen ? 'Ciudadano aprobado' : 'No ciudadano'}
          </p>
          <p className="text-xs text-ink-muted">
            {accountRecord.isCitizen
              ? 'Acceso habilitado a servicios ciudadanos'
              : 'Puede presentar solicitud en Mis Solicitudes'}
          </p>
        </div>
      </section>

      {/* Servicios disponibles según permisos reales */}
      <section className="border border-hairline bg-surface p-4 sm:p-8 space-y-5">
        <h3 className="font-serif text-2xl font-semibold text-ink">
          Servicios y accesos disponibles
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => onNavigate('/mi-espacio/mis-solicitudes')}
            className="min-w-0 text-left border border-hairline bg-surface-muted p-4 hover:bg-canvas transition-colors flex items-center justify-between gap-4"
          >
            <div className="min-w-0">
              <p className="font-medium text-sm text-ink">
                {accountRecord.isCitizen ? 'Solicitudes y Trámites' : 'Solicitar Ciudadanía o Trámite'}
              </p>
              <p className="text-xs text-ink-muted mt-0.5">
                Gestionar borradores, envíos e historial de resoluciones.
              </p>
            </div>
            <ArrowRight className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/mi-espacio/mis-documentos')}
            className="min-w-0 text-left border border-hairline bg-surface-muted p-4 hover:bg-canvas transition-colors flex items-center justify-between gap-4"
          >
            <div className="min-w-0">
              <p className="font-medium text-sm text-ink">Biblioteca de Mis Documentos</p>
              <p className="text-xs text-ink-muted mt-0.5">
                Consultar folios, códigos QR y descargas autorizadas.
              </p>
            </div>
            <FileText className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/mi-espacio/documentos-reservados')}
            className="min-w-0 text-left border border-hairline bg-surface-muted p-4 hover:bg-canvas transition-colors flex items-center justify-between gap-4"
          >
            <div className="min-w-0">
              <p className="font-medium text-sm text-ink">Documentos Institucionales Autorizados</p>
              <p className="text-xs text-ink-muted mt-0.5 break-words">
                Secciones habilitadas:{' '}
                {resolvedSectionLabels.length > 0
                  ? resolvedSectionLabels.join(' · ')
                  : accountRecord.allowedDocTiers.length > 0
                    ? accountRecord.allowedDocTiers.join(', ')
                    : 'Ninguna sección especializada desbloqueada'}
              </p>
            </div>
            <CheckCircle2 className="h-4 w-4 text-bronze shrink-0" aria-hidden="true" />
          </button>

          {isAnyAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="min-w-0 text-left border border-accent/40 bg-accent/5 p-4 hover:bg-accent/10 transition-colors flex items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <p className="font-medium text-sm text-accent">Acceder al Panel Administrativo</p>
                <p className="text-xs text-ink-muted mt-0.5">
                  Su cuenta posee permisos administrativos autorizados.
                </p>
              </div>
              <Landmark className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {/* Condiciones y estados institucionales vigentes de la cuenta */}
      <section className="border border-hairline bg-surface p-4 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-serif text-2xl font-semibold text-ink">
            Condiciones Institucionales de la Cuenta
          </h3>
          <span className="text-xs font-mono tabular-nums text-ink-muted">
            {effectiveActiveAssignments.length} vigentes
          </span>
        </div>
        {effectiveActiveAssignments.length === 0 ? (
          <p className="text-sm text-ink-muted">
            Su cuenta no registra condiciones institucionales especiales vigentes en este momento.
          </p>
        ) : (
          <div className="border border-hairline bg-canvas divide-y divide-hairline">
            {effectiveActiveAssignments.map((asg) => {
              const lifecycle = resolveAssignmentEffectiveLifecycle(asg, todayISO);
              const def = activeStatuses.find((s) => s.statusId === asg.statusId);
              const secLabels = (def?.grantsInstitutionalSections || asg.grantsSectionsSnapshot || []).map(
                (k) => INSTITUTIONAL_MEMBER_SECTIONS.find((s) => s.key === k)?.label || k,
              );
              return (
                <div
                  key={asg.assignmentId}
                  className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 min-w-0"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="text-xs text-ink-muted flex flex-wrap items-center gap-2">
                      <span className="font-mono text-navy-deep font-semibold">
                        {asg.statusCode}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-semibold text-green">
                        {STATUS_LIFECYCLE_LABELS[lifecycle]}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Origen: {asg.origin === 'automatic' ? 'Automático' : 'Manual'}
                      </span>
                      {asg.validUntilISO && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">
                            Vigencia hasta {asg.validUntilISO}
                          </span>
                        </>
                      )}
                    </div>
                    <p className="font-serif text-lg font-semibold text-ink break-words">
                      {def?.name || asg.statusNameSnapshot}
                    </p>
                    <p className="text-xs text-ink-muted break-words">
                      Espacios habilitados:{' '}
                      {secLabels.length > 0 ? secLabels.join(' · ') : 'Condición general de cuenta'}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Comunicados Oficiales dirigidos a la cuenta en Mi Espacio */}
      <section className="border border-hairline bg-surface p-4 sm:p-8 space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="font-serif text-2xl font-semibold text-ink">
            Avisos y Comunicados Oficiales en Mi Espacio
          </h3>
          <span className="text-xs font-mono tabular-nums text-ink-muted">
            {citizenCommunications.length} vigentes
          </span>
        </div>
        {infoRequestedApps.length > 0 && (
          <div className="border border-bronze/40 bg-surface-muted p-4 text-sm text-ink">
            Tiene <strong>{infoRequestedApps.length}</strong> solicitud(es) con requerimiento de información adicional. Revise el detalle en Mis Solicitudes.
          </div>
        )}
        {citizenCommunications.length === 0 ? (
          <p className="text-sm text-ink-muted">
            No existen comunicados institucionales vigentes dirigidos a su cuenta o condición en este momento.
          </p>
        ) : (
          <div className="divide-y divide-hairline border-t border-hairline">
            {citizenCommunications.map((comm) => {
              const ackRecord = communicationAcks.find((a) => a.commId === comm.commId);
              const isExpanded = expandedCommId === comm.commId;
              const expired = isCommunicationExpired(comm);
              return (
                <article key={comm.commId} className="py-5 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    <span className="font-mono font-semibold text-gold tabular-nums">
                      {comm.referenceCode}
                    </span>
                    {comm.communicationTypeName && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-ink">
                          {comm.communicationTypeName}
                        </span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{comm.publishedAt}</span>
                    {expired && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-danger font-semibold">Vencido</span>
                      </>
                    )}
                  </div>
                  <p className="text-xs text-ink-muted">
                    Emisor oficial: <strong className="text-ink">{comm.issuingAuthority}</strong>
                  </p>
                  <h4 className="font-serif text-lg sm:text-xl font-semibold text-ink">
                    {comm.title}
                  </h4>

                  {isExpanded ? (
                    <div className="space-y-4 pt-2 border-t border-hairline/60">
                      {comm.letterheadImageUrl && isSafeRichUrl(comm.letterheadImageUrl) && (
                        <img
                          src={comm.letterheadImageUrl}
                          alt={`Membrete de ${comm.issuingAuthority}`}
                          referrerPolicy="no-referrer"
                          className="max-h-24 object-contain border border-hairline bg-canvas p-2"
                        />
                      )}
                      <RichContentRenderer
                        blocks={comm.contentBlocks}
                        fallbackText={comm.body}
                        variant="administrative"
                      />
                      {((comm.attachments && comm.attachments.length > 0) ||
                        (comm.externalLinks && comm.externalLinks.length > 0)) && (
                        <div className="border-t border-hairline pt-3 flex flex-wrap gap-3 text-xs">
                          {(comm.attachments || []).map(
                            (att) =>
                              isSafeRichUrl(att.url) && (
                                <a
                                  key={att.id}
                                  href={att.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 text-accent font-semibold hover:underline"
                                >
                                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{att.title}</span>
                                </a>
                              ),
                          )}
                          {(comm.externalLinks || []).map(
                            (lnk) =>
                              isSafeRichUrl(lnk.url) && (
                                <a
                                  key={lnk.id}
                                  href={lnk.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1.5 text-accent font-semibold hover:underline"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>{lnk.label}</span>
                                </a>
                              ),
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="text-sm text-ink-muted leading-relaxed line-clamp-3">
                      {comm.body}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCommId(isExpanded ? null : comm.commId)
                      }
                      className="text-xs font-semibold text-accent hover:underline"
                    >
                      {isExpanded ? 'Contraer comunicado' : 'Leer comunicado íntegro'}
                    </button>

                    {comm.requireReadAck && (
                      <div>
                        {ackRecord ? (
                          <span className="inline-flex items-center gap-1.5 text-xs text-green font-medium">
                            <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>
                              Lectura confirmada el{' '}
                              {ackRecord.acknowledgedAtISO.slice(0, 10)}
                            </span>
                          </span>
                        ) : (
                          onAcknowledgeCommunication && (
                            <button
                              type="button"
                              disabled={ackingId === comm.commId}
                              onClick={async () => {
                                setAckingId(comm.commId);
                                try {
                                  await onAcknowledgeCommunication(comm.commId);
                                } finally {
                                  setAckingId(null);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-accent bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                            >
                              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {ackingId === comm.commId
                                  ? 'Confirmando...'
                                  : 'Confirmar lectura'}
                              </span>
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
