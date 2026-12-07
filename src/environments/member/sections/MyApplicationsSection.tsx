import { useEffect, useMemo, useState } from 'react';
import { Upload } from 'lucide-react';
import {
  DynamicFormRenderer,
  validateDynamicFormValues,
} from '../../../components/institutional/DynamicFormRenderer';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { EmptyState } from '../../../components/ui/EmptyState';
import { useI18n } from '../../../i18n';
import {
  formatDocumentCategoryLabel,
  normalizeServiceCategories,
} from '../../../lib/documentLabels';
import {
  cancelMyApplication,
  createApplication,
  resubmitOrUpdateApplication,
} from '../../../lib/firebase/services/memberService';
import { checkMemberServiceStatusEligibility } from '../../../lib/firebase/services/statusesService';
import { uploadProtectedFile } from '../../../lib/firebase/storage';
import type {
  ApplicationRecord,
  ApplicationType,
  CallEvaluationDecision,
  DocumentServiceRecord,
  DynamicFormField,
  InstitutionalCallRecord,
  InstitutionalStatusRecord,
  UserAccountRecord,
} from '../../../types/portal';

interface MyApplicationsSectionProps {
  accountRecord: UserAccountRecord;
  applications: ApplicationRecord[];
  openCalls: InstitutionalCallRecord[];
  allCalls?: InstitutionalCallRecord[];
  docServices?: DocumentServiceRecord[];
  activeStatusIds?: string[];
  activeStatuses?: InstitutionalStatusRecord[];
  initialType?: ApplicationType;
  initialCallId?: string;
  initialServiceId?: string;
  initialSubject?: string;
  onRefresh: () => Promise<void>;
}

const APPLICATION_TYPE_OPTIONS: ApplicationType[] = [
  'citizenship',
  'identity_correction',
  'documentation',
  'nobility',
  'clergy',
  'ducanes_forces',
  'call_submission',
  'general',
];

const DECISION_LABELS: Record<CallEvaluationDecision, string> = {
  pending: 'En deliberación',
  recommended: 'Recomendado',
  selected: 'Seleccionado / Admitido',
  not_selected: 'No seleccionado',
};

export function MyApplicationsSection({
  accountRecord,
  applications,
  openCalls,
  allCalls = [],
  docServices = [],
  activeStatusIds = [],
  activeStatuses = [],
  initialType,
  initialCallId,
  initialServiceId,
  initialSubject,
  onRefresh,
}: MyApplicationsSectionProps) {
  const { t } = useI18n();
  const validInitialType =
    initialType && APPLICATION_TYPE_OPTIONS.includes(initialType)
      ? initialType
      : initialCallId
        ? 'call_submission'
        : initialServiceId
          ? 'documentation'
          : 'citizenship';

  const [editingApp, setEditingApp] = useState<ApplicationRecord | null>(null);
  const [type, setType] = useState<ApplicationType>(validInitialType);
  const [callId, setCallId] = useState(initialCallId || '');
  const [serviceId, setServiceId] = useState(initialServiceId || '');
  const [subject, setSubject] = useState(initialSubject || '');
  const [statement, setStatement] = useState('');
  const [requestedLegalName, setRequestedLegalName] = useState('');
  const [formResponses, setFormResponses] = useState<Record<string, string | boolean>>({});
  const [attachmentUrlInput, setAttachmentUrlInput] = useState('');
  const [attachmentUrls, setAttachmentUrls] = useState<string[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [cancelTarget, setCancelTarget] = useState<ApplicationRecord | null>(null);
  const [cancelling, setCancelling] = useState(false);

  useEffect(() => {
    if (editingApp) return;
    if (initialType && APPLICATION_TYPE_OPTIONS.includes(initialType)) {
      setType(initialType);
    }
    if (initialCallId) {
      setCallId(initialCallId);
      if (!initialType) {
        setType('call_submission');
      }
    }
    if (initialSubject) {
      setSubject(initialSubject);
    }
    if (initialServiceId) {
      setServiceId(initialServiceId);
      if (!initialType) {
        setType('documentation');
      }
      const matched = docServices.find((d) => d.serviceId === initialServiceId);
      if (matched && !initialSubject) {
        setSubject(`Solicitud: ${matched.name}`);
      }
    }
  }, [initialType, initialCallId, initialServiceId, initialSubject, editingApp, docServices]);

  const activeDocService = useMemo(
    () =>
      type === 'documentation' && serviceId
        ? docServices.find((d) => d.serviceId === serviceId) ?? null
        : null,
    [type, serviceId, docServices],
  );

  const activeCall = useMemo(() => {
    if (type !== 'call_submission' || !callId) return null;
    return (
      openCalls.find((c) => c.callId === callId) ||
      allCalls.find((c) => c.callId === callId) ||
      null
    );
  }, [type, callId, openCalls, allCalls]);

  const activeDynamicFields: DynamicFormField[] = useMemo(() => {
    if (activeDocService?.requiresForm && activeDocService.formFields?.length) {
      return activeDocService.formFields;
    }
    if (activeCall?.requiresForm && activeCall.formFields?.length) {
      return activeCall.formFields;
    }
    return [];
  }, [activeDocService, activeCall]);

  const resetForm = () => {
    setEditingApp(null);
    setType('citizenship');
    setCallId('');
    setServiceId('');
    setSubject('');
    setStatement('');
    setRequestedLegalName('');
    setFormResponses({});
    setAttachmentUrlInput('');
    setAttachmentUrls([]);
  };

  const startEdit = (app: ApplicationRecord) => {
    setEditingApp(app);
    setType(app.type);
    setCallId(app.callId);
    setServiceId(app.serviceId || '');
    setSubject(app.subject);
    setStatement(app.statement);
    setRequestedLegalName(app.requestedLegalName);
    setFormResponses(app.formResponses || {});
    setAttachmentUrls(app.attachmentUrls || []);
    setFeedback(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleUploadAttachment = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingFile(true);
    setFeedback(null);
    try {
      const uploaded = await uploadProtectedFile(
        `private/users/${accountRecord.uid}/applications`,
        file,
      );
      setAttachmentUrls((prev) => [...prev, uploaded.downloadUrl].slice(0, 5));
      setFeedback({ type: 'ok', text: `Archivo "${uploaded.fileName}" adjuntado.` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al subir el archivo.',
      });
    } finally {
      setUploadingFile(false);
      e.target.value = '';
    }
  };

  const handleAddExternalAttachment = () => {
    const clean = attachmentUrlInput.trim();
    if (!clean) return;
    setAttachmentUrls((prev) => [...prev, clean].slice(0, 5));
    setAttachmentUrlInput('');
  };

  const handleSubmit = async (asDraft: boolean) => {
    setFeedback(null);

    if (!asDraft && activeDynamicFields.length > 0) {
      const formErr = validateDynamicFormValues(activeDynamicFields, formResponses);
      if (formErr) {
        setFeedback({
          type: 'err',
          text: formErr,
        });
        return;
      }
    }

    if (
      !asDraft &&
      type === 'documentation' &&
      activeDocService &&
      Array.isArray(activeDocService.requiredStatusIds) &&
      activeDocService.requiredStatusIds.length > 0
    ) {
      const missingClient = activeDocService.requiredStatusIds.filter(
        (id) => !activeStatusIds.includes(id),
      );
      if (missingClient.length > 0) {
        const missingLabels = missingClient.map(
          (id) => activeStatuses.find((s) => s.statusId === id)?.name || id,
        );
        setFeedback({
          type: 'err',
          text: `Requiere condición institucional vigente en su cuenta: ${missingLabels.join(', ')}.`,
        });
        return;
      }
      const serverEligibility = await checkMemberServiceStatusEligibility(
        activeDocService.serviceId,
      );
      if (!serverEligibility.eligible) {
        setFeedback({
          type: 'err',
          text:
            serverEligibility.error ||
            'No cumple las condiciones institucionales requeridas para solicitar este documento.',
        });
        return;
      }
    }

    setSubmitting(true);
    try {
      if (editingApp) {
        await resubmitOrUpdateApplication(editingApp, {
          subject,
          statement,
          requestedLegalName,
          attachmentUrls,
          formResponses: activeDynamicFields.length > 0 ? formResponses : undefined,
          submitNow: !asDraft,
        });
        setFeedback({
          type: 'ok',
          text: asDraft ? 'Borrador actualizado.' : 'Solicitud enviada para revisión.',
        });
      } else {
        await createApplication({
          applicantUid: accountRecord.uid,
          applicantName: accountRecord.displayName,
          type,
          callId,
          serviceId: serviceId || undefined,
          subject,
          statement,
          requestedLegalName,
          attachmentUrls,
          formResponses: activeDynamicFields.length > 0 ? formResponses : undefined,
          asDraft,
        });
        setFeedback({
          type: 'ok',
          text: asDraft
            ? 'Borrador guardado en su historial.'
            : 'Solicitud registrada y enviada a revisión administrativa.',
        });
      }
      resetForm();
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible registrar la solicitud.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    setCancelling(true);
    try {
      await cancelMyApplication(cancelTarget);
      setCancelTarget(null);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible cancelar la solicitud.',
      });
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-10 min-w-0">
      {/* Formulario de creación / reenvío */}
      <section className="border border-hairline bg-surface p-4 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-serif text-2xl font-semibold text-ink">
              {editingApp ? 'Actualizar o reenviar solicitud' : 'Nueva Solicitud o Trámite'}
            </h2>
            <p className="text-sm text-ink-muted mt-1">
              Toda solicitud queda registrada con trazabilidad de cambios de estado.
            </p>
          </div>
          {editingApp && (
            <button
              type="button"
              onClick={resetForm}
              className="text-xs underline text-ink-muted hover:text-ink"
            >
              Cancelar edición
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <label className="block space-y-1.5 text-sm">
            <span className="font-medium text-ink">Tipo de solicitud *</span>
            <select
              disabled={Boolean(editingApp)}
              value={type}
              onChange={(e) => {
                const nextType = e.target.value as ApplicationType;
                setType(nextType);
                if (nextType !== 'documentation') setServiceId('');
                if (nextType !== 'call_submission') setCallId('');
              }}
              className="w-full px-3 py-2.5 border border-hairline bg-canvas text-ink text-sm disabled:opacity-60"
            >
              {APPLICATION_TYPE_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {t.labels.applicationTypes[opt]}
                </option>
              ))}
            </select>
          </label>

          {type === 'documentation' && docServices.length > 0 && (
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-ink">Servicio documental</span>
              <select
                disabled={Boolean(editingApp)}
                value={serviceId}
                onChange={(e) => {
                  const sid = e.target.value;
                  setServiceId(sid);
                  const found = docServices.find((d) => d.serviceId === sid);
                  if (found && !subject.trim()) {
                    setSubject(`Solicitud: ${found.name}`);
                  }
                }}
                className="w-full px-3 py-2.5 border border-hairline bg-canvas text-ink text-sm disabled:opacity-60"
              >
                <option value="">Solicitud documental general...</option>
                {docServices.map((d) => (
                  <option key={d.serviceId} value={d.serviceId}>
                    {d.name} ({d.code})
                  </option>
                ))}
              </select>
            </label>
          )}

          {type === 'call_submission' && (
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-ink">Convocatoria abierta *</span>
              <select
                disabled={Boolean(editingApp)}
                value={callId}
                onChange={(e) => {
                  const cid = e.target.value;
                  setCallId(cid);
                  const found = openCalls.find((c) => c.callId === cid);
                  if (found && !subject.trim()) {
                    setSubject(`Postulación: ${found.title}`);
                  }
                }}
                className="w-full px-3 py-2.5 border border-hairline bg-canvas text-ink text-sm disabled:opacity-60"
              >
                <option value="">Seleccione una convocatoria...</option>
                {openCalls.map((c) => (
                  <option key={c.callId} value={c.callId}>
                    {c.title}
                  </option>
                ))}
              </select>
            </label>
          )}

          {(type === 'citizenship' || type === 'identity_correction') && (
            <label className="block space-y-1.5 text-sm">
              <span className="font-medium text-ink">
                {type === 'identity_correction'
                  ? 'Nombre legal corregido solicitado *'
                  : 'Nombre completo solicitado para el registro *'}
              </span>
              <input
                type="text"
                maxLength={120}
                value={requestedLegalName}
                onChange={(e) => setRequestedLegalName(e.target.value)}
                placeholder="Nombre y apellidos institucionales"
                className="w-full px-3 py-2.5 border border-hairline bg-canvas text-ink text-sm"
              />
            </label>
          )}
        </div>

        {(activeDocService || activeCall) && (
          <div className="border border-hairline bg-surface-muted p-4 text-xs text-ink-muted space-y-1">
            <p className="font-semibold text-ink">
              {activeDocService
                ? `${activeDocService.name} — ${activeDocService.issuerAuthorityName || activeDocService.issuerEntityName || 'Documentación'}`
                : `${activeCall?.title} — ${activeCall?.responsibleBody || 'Convocatoria Oficial'}`}
            </p>
            {activeDocService && (
              <p className="text-[11px] font-medium text-accent">
                Categoría:{' '}
                {formatDocumentCategoryLabel(
                  activeDocService.category,
                  normalizeServiceCategories(activeDocService),
                )}
              </p>
            )}
            <p>
              {activeDocService ? activeDocService.shortDescription : activeCall?.description}
            </p>
            {activeDocService?.generalRules && (
              <p className="pt-1">
                <strong className="text-ink">Reglas:</strong> {activeDocService.generalRules}
              </p>
            )}
            {activeDocService?.requiredStatusIds &&
              activeDocService.requiredStatusIds.length > 0 && (
                <p className="pt-1">
                  <strong className="text-ink">Condiciones institucionales requeridas:</strong>{' '}
                  {activeDocService.requiredStatusIds
                    .map((id) => {
                      const st = activeStatuses.find((s) => s.statusId === id);
                      const met = activeStatusIds.includes(id);
                      return `${st?.name || id} (${met ? 'cumplida' : 'faltante'})`;
                    })
                    .join(' · ')}
                </p>
              )}
            {activeCall?.requirements && (
              <p className="pt-1">
                <strong className="text-ink">Requisitos:</strong> {activeCall.requirements}
              </p>
            )}
          </div>
        )}

        <label className="block space-y-1.5 text-sm">
          <span className="font-medium text-ink">Asunto *</span>
          <input
            type="text"
            minLength={3}
            maxLength={180}
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Resumen breve del trámite o solicitud"
            className="w-full px-3 py-2.5 border border-hairline bg-canvas text-ink text-sm"
          />
        </label>

        {/* Campos dinámicos configurados en Documentación o Convocatorias */}
        {activeDynamicFields.length > 0 && (
          <div className="border border-accent/30 bg-surface-muted p-4 sm:p-5 space-y-4">
            <div className="space-y-0.5">
              <p className="text-xs uppercase tracking-wider font-semibold text-accent">
                Formulario específico del trámite
              </p>
              <p className="text-xs text-ink-muted">
                Complete los datos requeridos por el servicio o convocatoria seleccionada.
              </p>
            </div>
            <DynamicFormRenderer
              fields={activeDynamicFields}
              sections={activeDocService?.formSections || activeCall?.formSections || []}
              values={formResponses}
              onChange={setFormResponses}
              uploadFolder={`private/users/${accountRecord.uid}/applications`}
              disabled={submitting}
            />
          </div>
        )}

        <label className="block space-y-1.5 text-sm">
          <span className="font-medium text-ink">Exposición y fundamentación *</span>
          <textarea
            rows={5}
            minLength={10}
            maxLength={4000}
            value={statement}
            onChange={(e) => setStatement(e.target.value)}
            placeholder="Describa los motivos, antecedentes o información requerida..."
            className="w-full px-3 py-2.5 border border-hairline bg-canvas text-ink text-sm"
          />
        </label>

        {/* Adjuntos */}
        <div className="space-y-3 border-t border-hairline pt-4">
          <p className="text-sm font-medium text-ink">
            Documentos de respaldo (opcional, máx. 5)
          </p>
          <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3">
            <label className="inline-flex items-center justify-center sm:justify-start gap-2 px-4 py-2 text-xs font-medium border border-hairline bg-surface-muted text-ink hover:bg-surface cursor-pointer shrink-0">
              <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{uploadingFile ? 'Subiendo archivo...' : 'Subir PDF / Imagen'}</span>
              <input
                type="file"
                accept=".pdf,.png,.jpg,.jpeg,.webp"
                disabled={uploadingFile || attachmentUrls.length >= 5}
                onChange={(e) => void handleUploadAttachment(e)}
                className="sr-only"
              />
            </label>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 flex-1 min-w-0">
              <input
                type="url"
                value={attachmentUrlInput}
                onChange={(e) => setAttachmentUrlInput(e.target.value)}
                placeholder="O pegar enlace HTTPS de respaldo..."
                className="min-w-0 flex-1 px-3 py-2 text-xs border border-hairline bg-canvas text-ink"
              />
              <button
                type="button"
                onClick={handleAddExternalAttachment}
                className="px-3 py-2 text-xs font-medium border border-hairline bg-surface-muted text-ink hover:bg-surface shrink-0"
              >
                Adjuntar URL
              </button>
            </div>
          </div>

          {attachmentUrls.length > 0 && (
            <ul className="space-y-1.5 text-xs text-ink-muted">
              {attachmentUrls.map((url, idx) => (
                <li key={`${url}-${idx}`} className="flex items-center justify-between gap-2 min-w-0">
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-w-0 flex-1 truncate font-mono text-accent underline hover:text-accent-hover"
                  >
                    {`Documento de respaldo ${idx + 1}`}
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      setAttachmentUrls((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="text-danger underline shrink-0"
                  >
                    Quitar
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {feedback && (
          <p
            className={`text-sm ${
              feedback.type === 'ok' ? 'text-accent font-medium' : 'text-danger'
            }`}
          >
            {feedback.text}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit(false)}
            className="px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors"
          >
            {submitting ? 'Enviando...' : 'Enviar solicitud'}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit(true)}
            className="px-5 py-2.5 text-sm font-medium border border-hairline bg-surface-muted text-ink hover:bg-surface disabled:opacity-60 transition-colors"
          >
            Guardar como borrador
          </button>
        </div>
      </section>

      {/* Historial de solicitudes */}
      <section className="space-y-5">
        <h2 className="font-serif text-3xl font-semibold text-ink">
          Historial de Mis Solicitudes
        </h2>

        {applications.length === 0 ? (
          <EmptyState
            title="Aún no ha registrado solicitudes"
            description="Puede guardar un borrador o enviar su primera solicitud utilizando el formulario superior."
          />
        ) : (
          <div className="border border-hairline bg-surface divide-y divide-hairline">
            {applications.map((app) => {
              const canEdit =
                app.status === 'draft' || app.status === 'info_requested';
              const canCancel = ['draft', 'submitted', 'under_review', 'info_requested'].includes(
                app.status,
              );
              const matchedCall = app.callId
                ? allCalls.find((c) => c.callId === app.callId)
                : undefined;
              const showPublishedResult =
                Boolean(app.publishedResultVisible) &&
                Boolean(app.evaluationDecision);

              return (
                <article key={app.applicationId} className="p-4 sm:p-6 space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                        <span className="font-medium text-ink">
                          {t.labels.applicationTypes[app.type]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-bronze">
                          {t.labels.applicationStatuses[app.status]}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono break-all">{app.applicationId}</span>
                      </div>
                      <h3 className="font-serif text-2xl font-semibold text-ink break-words">
                        {app.subject}
                      </h3>
                    </div>

                    <div className="flex flex-wrap gap-2 shrink-0">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => startEdit(app)}
                          className="px-3 py-1.5 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover"
                        >
                          {app.status === 'info_requested'
                            ? 'Responder / Reenviar'
                            : 'Editar borrador'}
                        </button>
                      )}
                      {canCancel && (
                        <button
                          type="button"
                          onClick={() => setCancelTarget(app)}
                          className="px-3 py-1.5 text-xs font-medium border border-hairline bg-surface-muted text-danger hover:bg-surface"
                        >
                          Cancelar solicitud
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-sm text-ink-muted leading-relaxed whitespace-pre-line">
                    {app.statement}
                  </p>

                  {app.formResponses && Object.keys(app.formResponses).length > 0 && (
                    <div className="border border-hairline bg-surface-muted p-3.5 text-xs space-y-1.5">
                      <p className="uppercase tracking-wider text-ink-muted font-medium">
                        Datos declarados en formulario
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {Object.entries(app.formResponses).map(([k, v]) => (
                          <div key={k} className="bg-surface border border-hairline p-2 min-w-0">
                            <span className="font-mono text-[11px] text-ink-muted block break-all">
                              {k}
                            </span>
                            {typeof v === 'string' && v.startsWith('data:image/') ? (
                              <img
                                src={v}
                                alt={k}
                                className="mt-1 max-h-14 border border-hairline bg-white object-contain"
                              />
                            ) : (
                              <span className="font-medium text-ink break-words">
                                {typeof v === 'boolean' ? (v ? 'Sí' : 'No') : v || '—'}
                              </span>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {showPublishedResult && app.evaluationDecision && (
                    <div className="border border-accent/40 bg-surface-muted p-4 text-sm space-y-1.5">
                      <p className="text-xs uppercase tracking-wider text-accent font-semibold">
                        Resultado Oficial Publicado de la Convocatoria
                      </p>
                      <p className="font-semibold text-ink">
                        Dictamen: {DECISION_LABELS[app.evaluationDecision]}
                        {typeof app.evaluationTotal === 'number'
                          ? ` · Puntuación total: ${app.evaluationTotal}`
                          : ''}
                      </p>
                      {app.evaluationNotes && (
                        <p className="text-xs text-ink-muted">{app.evaluationNotes}</p>
                      )}
                      {matchedCall?.resultsSummary && (
                        <p className="text-xs text-ink-muted pt-1 border-t border-hairline">
                          {matchedCall.resultsSummary}
                        </p>
                      )}
                    </div>
                  )}

                  {app.adminObservations && (
                    <div className="border border-hairline bg-surface-muted p-4 text-sm space-y-1">
                      <p className="text-xs uppercase tracking-wider text-ink-muted font-medium">
                        Observación administrativa
                      </p>
                      <p className="text-ink">{app.adminObservations}</p>
                    </div>
                  )}

                  {/* Trazabilidad del historial de estados */}
                  {app.statusHistory && app.statusHistory.length > 0 && (
                    <div className="border-t border-hairline pt-4 space-y-2">
                      <p className="text-xs uppercase tracking-widest text-ink-muted font-medium">
                        Historial de cambios de estado
                      </p>
                      <ul className="space-y-1.5 text-xs text-ink-muted">
                        {app.statusHistory.map((h, i) => (
                          <li key={i} className="flex flex-wrap items-center gap-2">
                            <span className="font-mono tabular-nums">
                              {h.changedAtISO.slice(0, 16).replace('T', ' ')}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="font-medium text-ink">
                              {t.labels.applicationStatuses[h.status] || h.status}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{h.note}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <ConfirmDialog
        isOpen={Boolean(cancelTarget)}
        title="Confirmar cancelación de solicitud"
        description="¿Desea cancelar esta solicitud? Una vez cancelada no podrá reabrirse y quedará registrada en su historial."
        confirmLabel="Sí, cancelar solicitud"
        isDanger
        isBusy={cancelling}
        onConfirm={() => void confirmCancel()}
        onCancel={() => setCancelTarget(null)}
      />
    </div>
  );
}
