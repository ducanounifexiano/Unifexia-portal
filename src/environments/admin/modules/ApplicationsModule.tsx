import { useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { EmptyState } from '../../../components/ui/EmptyState';
import { LoadingState } from '../../../components/ui/LoadingState';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import {
  fetchAllApplications,
  fetchAllInstitutionalStatuses,
  transitionApplicationStatus,
} from '../../../lib/firebase/services/adminService';
import {
  fetchAllGraphicSignatures,
  fetchAllInstitutionalSeals,
} from '../../../lib/firebase/services/centroFirmasService';
import { isIssuingResourceCurrentlyUsable } from '../../../lib/firebase/services/centroFirmasHelperBridge';
import {
  allocateNextFolioFromServer,
  fetchAllDocumentServices,
  issueDocumentFromService,
} from '../../../lib/firebase/services/documentationService';
import {
  formatFolioFromConfig,
  normalizeTemplatePages,
} from '../../../lib/documentUtils/documentRenderer';
import {
  computeDocumentExpirationDate,
  formatDocumentNumberFromConfig,
  formatValiditySummary,
  getServerTodayIsoInTimezone,
  normalizeDateConfig,
  normalizeDocumentValidityConfig,
  normalizeIdentificationMode,
  serviceUsesDocumentNumber,
  serviceUsesFolio,
  validateDocumentNumberString,
} from '../../../lib/documentUtils/documentFormats';
import { normalizeServiceCategories } from '../../../lib/documentLabels';
import type {
  AffiliationCategory,
  ApplicationRecord,
  ApplicationStatus,
  DocumentServiceRecord,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  InstitutionalStatusRecord,
} from '../../../types/portal';

const STATUS_LABELS: Record<ApplicationStatus, string> = {
  draft: 'Borrador',
  submitted: 'Enviada',
  under_review: 'En revisión',
  info_requested: 'Información requerida',
  approved: 'Aprobada',
  rejected: 'Rechazada',
  cancelled: 'Cancelada',
};

const TYPE_LABELS: Record<ApplicationRecord['type'], string> = {
  citizenship: 'Ciudadanía',
  identity_correction: 'Corrección de identidad',
  documentation: 'Documentación',
  nobility: 'Nobleza',
  clergy: 'Clero',
  ducanes_forces: 'Fuerzas Ducanes',
  call_submission: 'Postulación a convocatoria',
  general: 'Solicitud general',
};

const AFFILIATION_LABELS: Record<AffiliationCategory, string> = {
  civil: 'Civil / Ciudadanía General',
  nobility: 'Nobleza',
  clergy: 'Clero',
  government: 'Gobierno y Política',
  ducanes_forces: 'Fuerzas Ducanes',
  anpesj: 'ANPESJ',
};

export function ApplicationsModule() {
  const { user, adminRecord, hasGranularPermission } = useFirebase();
  const [loading, setLoading] = useState(true);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [statuses, setStatuses] = useState<InstitutionalStatusRecord[]>([]);
  const [docServices, setDocServices] = useState<DocumentServiceRecord[]>([]);
  const [signatures, setSignatures] = useState<GraphicSignatureRecord[]>([]);
  const [seals, setSeals] = useState<InstitutionalSealRecord[]>([]);
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [selected, setSelected] = useState<ApplicationRecord | null>(null);

  const [nextStatus, setNextStatus] =
    useState<Exclude<ApplicationStatus, 'draft' | 'cancelled'>>('under_review');
  const [observations, setObservations] = useState('');
  const [registryNumber, setRegistryNumber] = useState('');
  const [verifiedFullName, setVerifiedFullName] = useState('');
  const [affiliationCategory, setAffiliationCategory] =
    useState<AffiliationCategory>('civil');
  const [institutionalStatusId, setInstitutionalStatusId] = useState('');
  const [institutionalStatusLabel, setInstitutionalStatusLabel] =
    useState('Ciudadano Aprobado');
  const [isPubliclyListed, setIsPubliclyListed] = useState(false);

  const [issueImmediately, setIssueImmediately] = useState(false);
  const [issueUseManualOverride, setIssueUseManualOverride] = useState(false);
  const [issueFolio, setIssueFolio] = useState('');
  const [issueUseManualDocNumber, setIssueUseManualDocNumber] = useState(false);
  const [issueDocumentNumber, setIssueDocumentNumber] = useState('');
  const [issueSpecificExpirationDate, setIssueSpecificExpirationDate] = useState('');
  const [issueDate, setIssueDate] = useState(() => getServerTodayIsoInTimezone());
  const [issueOverrideReason, setIssueOverrideReason] = useState('');

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const loadData = async () => {
    setLoading(true);
    try {
      const [apps, statusList, dSvcs, sigList, sealList] = await Promise.all([
        fetchAllApplications(),
        fetchAllInstitutionalStatuses().catch(() => [] as InstitutionalStatusRecord[]),
        fetchAllDocumentServices().catch(() => [] as DocumentServiceRecord[]),
        fetchAllGraphicSignatures().catch(() => [] as GraphicSignatureRecord[]),
        fetchAllInstitutionalSeals().catch(() => [] as InstitutionalSealRecord[]),
      ]);
      setApplications(apps);
      setStatuses(statusList);
      setDocServices(dSvcs);
      setSignatures(sigList);
      setSeals(sealList);
      if (selected) {
        const updated = apps.find((a) => a.applicationId === selected.applicationId);
        if (updated) setSelected(updated);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al cargar solicitudes.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = useMemo(() => {
    return applications.filter((app) => {
      if (filterStatus !== 'all' && app.status !== filterStatus) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        return (
          app.subject.toLowerCase().includes(q) ||
          app.applicantName.toLowerCase().includes(q) ||
          app.applicationId.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [applications, filterStatus, searchTerm]);

  const matchedDocService = useMemo(() => {
    if (!selected?.serviceId) return null;
    return docServices.find((s) => s.serviceId === selected.serviceId) ?? null;
  }, [selected, docServices]);

  const canApproveAndIssue = hasGranularPermission('approveDocuments');

  const handleSelectApplication = (app: ApplicationRecord) => {
    setSelected(app);
    setFeedback(null);
    setObservations(app.adminObservations || '');
    setVerifiedFullName(app.requestedLegalName || app.applicantName);
    setRegistryNumber(`UNX-${new Date().getFullYear()}-${app.applicationId.slice(-5).toUpperCase()}`);
    setAffiliationCategory('civil');
    setInstitutionalStatusId('');
    setInstitutionalStatusLabel('Ciudadano Aprobado');
    setIsPubliclyListed(false);
    setNextStatus(app.status === 'submitted' ? 'under_review' : 'approved');

    const svc = app.serviceId
      ? docServices.find((s) => s.serviceId === app.serviceId)
      : undefined;
    setIssueUseManualOverride(false);
    setIssueFolio('');
    setIssueUseManualDocNumber(false);
    setIssueDocumentNumber('');
    setIssueSpecificExpirationDate('');
    setIssueOverrideReason('');
    setIssueDate(getServerTodayIsoInTimezone(svc?.validityConfig?.timezone));
    setIssueImmediately(
      Boolean(
        svc &&
          !app.linkedDocumentId &&
          svc.emissionConfig?.allowedModes?.includes('immediate_after_approval'),
      ),
    );
  };

  const handleTransitionRequest = () => {
    if (!selected || !user) return;
    if (
      nextStatus === 'approved' &&
      selected.type === 'citizenship' &&
      (!registryNumber.trim() || !verifiedFullName.trim())
    ) {
      setFeedback({
        type: 'err',
        text: 'Para aprobar una solicitud de ciudadanía debe indicar número de registro y nombre legal verificado.',
      });
      return;
    }
    if (
      nextStatus === 'approved' &&
      issueImmediately &&
      matchedDocService &&
      !selected.linkedDocumentId
    ) {
      if (!canApproveAndIssue) {
        setFeedback({
          type: 'err',
          text: 'Su cuenta no cuenta con permiso granular para aprobar y emitir documentos.',
        });
        return;
      }
      const svcMode = normalizeIdentificationMode(matchedDocService.identificationMode);
      const svcUsesFolio = serviceUsesFolio(svcMode);
      const svcUsesDocNum = serviceUsesDocumentNumber(svcMode);
      const svcValidity = normalizeDocumentValidityConfig(matchedDocService.validityConfig);

      if (issueUseManualOverride) {
        if (!matchedDocService.folioConfig?.allowManualOverride) {
          setFeedback({
            type: 'err',
            text: 'Este servicio no autoriza la sobrescritura manual de folio o fecha.',
          });
          return;
        }
        if (svcUsesFolio && issueFolio.trim().length < 3) {
          setFeedback({
            type: 'err',
            text: 'Indique un folio manual válido (mínimo 3 caracteres).',
          });
          return;
        }
      }

      if (svcUsesDocNum && issueUseManualDocNumber) {
        if (!matchedDocService.documentNumberConfig?.allowManualOverride) {
          setFeedback({
            type: 'err',
            text: 'Este servicio no autoriza capturar manualmente el número de documento.',
          });
          return;
        }
        const docCheck = validateDocumentNumberString(issueDocumentNumber);
        if (!docCheck.valid) {
          setFeedback({
            type: 'err',
            text: docCheck.reason || 'El número de documento manual no es válido.',
          });
          return;
        }
      }

      if (
        (issueUseManualOverride || (svcUsesDocNum && issueUseManualDocNumber)) &&
        issueOverrideReason.trim().length < 4
      ) {
        setFeedback({
          type: 'err',
          text: 'Indique el motivo administrativo de la sobrescritura o captura manual.',
        });
        return;
      }

      if (svcValidity.mode === 'specific_date') {
        const refStartDate = issueUseManualOverride
          ? issueDate
          : getServerTodayIsoInTimezone(svcValidity.timezone);
        const expCheck = computeDocumentExpirationDate({
          startDateISO: refStartDate,
          config: svcValidity,
          specificExpirationDateISO: issueSpecificExpirationDate,
        });
        if (!expCheck.valid) {
          setFeedback({
            type: 'err',
            text:
              expCheck.reason ||
              'Indique una fecha determinada de vencimiento válida e igual o posterior a la fecha de emisión.',
          });
          return;
        }
      }

      const svcCategories = Array.from(
        new Set([matchedDocService.category, ...normalizeServiceCategories(matchedDocService)]),
      );
      const pages = normalizeTemplatePages(matchedDocService.templateConfig);
      for (const page of pages) {
        for (const el of page.elements) {
          if (el.kind === 'signature' && el.resourceId) {
            const sig = signatures.find((s) => s.signatureId === el.resourceId);
            const check = sig
              ? isIssuingResourceCurrentlyUsable(sig, svcCategories)
              : { usable: false, reason: 'Firma no encontrada.' };
            if (!check.usable) {
              setFeedback({
                type: 'err',
                text: `No puede emitir el documento: la firma vinculada en la plantilla está bloqueada (${check.reason}).`,
              });
              return;
            }
          }
          if (el.kind === 'seal' && el.resourceId) {
            const seal = seals.find((s) => s.sealId === el.resourceId);
            const check = seal
              ? isIssuingResourceCurrentlyUsable(seal, svcCategories)
              : { usable: false, reason: 'Sello no encontrado.' };
            if (!check.usable) {
              setFeedback({
                type: 'err',
                text: `No puede emitir el documento: el sello vinculado en la plantilla está bloqueado (${check.reason}).`,
              });
              return;
            }
          }
        }
      }
    }
    setConfirmOpen(true);
  };

  const executeTransition = async () => {
    if (!selected || !user || !user.email) return;
    setIsSubmitting(true);
    setFeedback(null);
    try {
      const appStatusExec = await transitionApplicationStatus({
        application: selected,
        nextStatus,
        observations,
        reviewerUid: user.uid,
        reviewerEmail: user.email,
        citizenshipApproval:
          nextStatus === 'approved' && selected.type === 'citizenship'
            ? {
                registryNumber: registryNumber.trim(),
                verifiedFullName: verifiedFullName.trim(),
                affiliationCategory,
                institutionalStatusId,
                institutionalStatusLabel,
                isPubliclyListed,
              }
            : undefined,
      });

      let issuedFolioMsg = '';
      let docStatusExec = null as Awaited<
        ReturnType<typeof issueDocumentFromService>
      >['statusExecution'] | null;
      if (
        nextStatus === 'approved' &&
        issueImmediately &&
        matchedDocService &&
        !selected.linkedDocumentId
      ) {
        const svcMode = normalizeIdentificationMode(matchedDocService.identificationMode);
        const svcUsesFolio = serviceUsesFolio(svcMode);
        const svcUsesDocNum = serviceUsesDocumentNumber(svcMode);
        const svcValidity = normalizeDocumentValidityConfig(matchedDocService.validityConfig);

        const manualDocCheck =
          svcUsesDocNum && issueUseManualDocNumber
            ? validateDocumentNumberString(issueDocumentNumber)
            : null;

        let finalFolio = svcUsesFolio && issueUseManualOverride ? issueFolio.trim() : '';
        let finalDocNum = manualDocCheck?.valid ? manualDocCheck.normalized : '';
        let finalDate = issueUseManualOverride
          ? issueDate
          : getServerTodayIsoInTimezone(svcValidity.timezone);

        const needsAutoFolio = svcUsesFolio && !issueUseManualOverride;
        const needsAutoDocNum = svcUsesDocNum && !issueUseManualDocNumber;
        if (needsAutoFolio || needsAutoDocNum) {
          const allocated = await allocateNextFolioFromServer(
            matchedDocService.serviceId,
            false,
            svcValidity.mode === 'specific_date' ? issueSpecificExpirationDate : undefined,
          );
          if (needsAutoFolio) finalFolio = allocated.folio;
          if (needsAutoDocNum) finalDocNum = allocated.documentNumber;
          if (!issueUseManualOverride && allocated.serverIssueDate) {
            finalDate = allocated.serverIssueDate;
          }
        }

        const issued = await issueDocumentFromService({
          service: matchedDocService,
          folio: svcUsesFolio ? finalFolio : '',
          documentNumber: svcUsesDocNum ? finalDocNum : '',
          recipientFullName: selected.beneficiaryFullName || selected.applicantName,
          recipientUid: selected.beneficiaryTargetUid || selected.applicantUid,
          recipientReference: selected.beneficiaryReference || '',
          issueDate: finalDate,
          specificExpirationDate:
            svcValidity.mode === 'specific_date' ? issueSpecificExpirationDate : undefined,
          folioOverridden: issueUseManualOverride,
          documentNumberOverridden: svcUsesDocNum && issueUseManualDocNumber,
          folioOverrideReason:
            issueUseManualOverride || (svcUsesDocNum && issueUseManualDocNumber)
              ? issueOverrideReason.trim()
              : '',
          formValues: selected.formResponses || {},
          signatures,
          seals,
          operation: 'approve_and_issue',
          linkedApplicationId: selected.applicationId,
          actorUid: user.uid,
          actorEmail: user.email,
          operatorName: adminRecord?.operatorName || adminRecord?.displayName || user.email,
        });
        docStatusExec = issued.statusExecution || null;
        const identParts = [
          issued.folio ? `folio ${issued.folio}` : '',
          issued.documentNumber ? `número ${issued.documentNumber}` : '',
        ]
          .filter(Boolean)
          .join(' y ');
        issuedFolioMsg = ` Documento emitido automáticamente con ${identParts || issued.documentId}.`;
      }

      const grantedAll = Array.from(
        new Set([
          ...(appStatusExec?.grantedNames || []),
          ...(docStatusExec?.grantedNames || []),
        ]),
      );
      const warningsAll = [appStatusExec?.warning, docStatusExec?.warning].filter(
        Boolean,
      );
      const skippedAll = [
        ...(appStatusExec?.skippedReasons || []),
        ...(docStatusExec?.skippedReasons || []),
      ];
      const statusSuffix = [
        grantedAll.length > 0
          ? ` Condiciones concedidas: ${grantedAll.join(', ')}.`
          : '',
        skippedAll.length > 0
          ? ` Condiciones omitidas: ${skippedAll.join(' | ')}.`
          : '',
        warningsAll.length > 0 ? ` Aviso: ${warningsAll.join(' ')}` : '',
      ]
        .filter(Boolean)
        .join('');

      setConfirmOpen(false);
      setFeedback({
        type: 'ok',
        text: `Solicitud ${selected.applicationId} actualizada a estado "${STATUS_LABELS[nextStatus]}".${issuedFolioMsg}${statusSuffix}`,
      });
      await loadData();
    } catch (err) {
      setConfirmOpen(false);
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo procesar la resolución.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (loading) {
    return <LoadingState message="Cargando expedientes de solicitudes..." />;
  }

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-4">
        <div>
          <h3 className="font-serif text-2xl font-semibold text-ink">
            Gestión de Solicitudes y Trámites
          </h3>
          <p className="mt-1 text-sm text-ink-muted">
            Revisión de expedientes, solicitud de información adicional, rechazo fundamentado y aprobación ciudadana atómica.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-surface-muted"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Recargar</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`border p-4 text-sm ${
            feedback.type === 'ok'
              ? 'border-accent/30 bg-surface-muted text-ink'
              : 'border-danger/40 bg-surface-muted text-danger'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Filtros */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <input
          type="search"
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Buscar por asunto, solicitante o ID..."
          className="sm:col-span-2 border border-hairline bg-surface px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:border-accent"
        />
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="border border-hairline bg-surface px-3.5 py-2.5 text-sm text-ink focus:outline-none focus:border-accent"
        >
          <option value="all">Todos los estados ({applications.length})</option>
          {(Object.keys(STATUS_LABELS) as ApplicationStatus[]).map((st) => (
            <option key={st} value={st}>
              {STATUS_LABELS[st]}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Listado */}
        <div className="min-w-0 xl:col-span-5 space-y-2">
          {filtered.length === 0 ? (
            <EmptyState
              title="Sin solicitudes coincidentes"
              description="No existen expedientes que coincidan con el filtro seleccionado."
            />
          ) : (
            <div className="border border-hairline bg-surface divide-y divide-hairline max-h-[640px] overflow-y-auto">
              {filtered.map((app) => {
                const isSelected = selected?.applicationId === app.applicationId;
                return (
                  <button
                    key={app.applicationId}
                    type="button"
                    onClick={() => handleSelectApplication(app)}
                    className={`w-full text-left p-4 transition-colors space-y-1.5 ${
                      isSelected ? 'bg-surface-muted' : 'hover:bg-surface-muted/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                      <span>{TYPE_LABELS[app.type]}</span>
                      <span className="font-mono">{STATUS_LABELS[app.status]}</span>
                    </div>
                    <p className="font-medium text-sm text-ink line-clamp-1">
                      {app.subject}
                    </p>
                    {app.isAssistedThirdParty && (
                      <p className="text-[11px] font-medium text-accent">
                        Trámite asistido administrativamente
                      </p>
                    )}
                    <p className="text-xs text-ink-muted">
                      {app.isAssistedThirdParty ? 'Beneficiario' : 'Solicitante'}:{' '}
                      {app.beneficiaryFullName || app.applicantName} ·{' '}
                      <span className="font-mono">{app.applicationId}</span>
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Inspector y dictamen */}
        <div className="min-w-0 xl:col-span-7 border border-hairline bg-surface p-4 sm:p-6 space-y-6">
          {!selected ? (
            <p className="text-sm text-ink-muted">
              Seleccione una solicitud del listado para revisar su contenido completo, adjuntos e historial de estados.
            </p>
          ) : (
            <>
              <div className="border-b border-hairline pb-4 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                  <span className="font-mono">{selected.applicationId}</span>
                  <span>·</span>
                  <span>{TYPE_LABELS[selected.type]}</span>
                  <span>·</span>
                  <span className="font-semibold text-ink">
                    Estado actual: {STATUS_LABELS[selected.status]}
                  </span>
                </div>
                <h4 className="font-serif text-xl sm:text-2xl font-semibold text-ink break-words">
                  {selected.subject}
                </h4>
                {selected.isAssistedThirdParty && (
                  <div className="border border-accent/30 bg-surface-muted p-3 text-xs text-ink space-y-1 min-w-0">
                    <p className="font-semibold text-accent uppercase tracking-wider">
                      Trámite asistido administrativamente (por tercero)
                    </p>
                    <p className="break-words">
                      Beneficiario: <strong>{selected.beneficiaryFullName || selected.applicantName}</strong>
                      {selected.beneficiaryReference ? ` · Ref: ${selected.beneficiaryReference}` : ''}
                    </p>
                    <p className="text-ink-muted break-words">
                      Registrado por operador: {selected.submittedByOperatorName || 'Administración'}{' '}
                      {selected.submittedByOperatorEmail ? (
                        <span className="break-all">({selected.submittedByOperatorEmail})</span>
                      ) : null}
                    </p>
                  </div>
                )}
                <p className="text-xs text-ink-muted break-words">
                  {selected.isAssistedThirdParty ? 'Beneficiario' : 'Solicitante'}:{' '}
                  {selected.beneficiaryFullName || selected.applicantName} (Ref UID:{' '}
                  <span className="font-mono break-all">{selected.applicantUid}</span>)
                </p>
              </div>

              <div className="space-y-3 text-sm">
                {selected.requestedLegalName && (
                  <div className="border border-hairline bg-surface-muted p-3">
                    <span className="text-xs uppercase tracking-wider text-ink-muted block">
                      Nombre legal solicitado / declarado
                    </span>
                    <span className="font-medium text-ink">
                      {selected.requestedLegalName}
                    </span>
                  </div>
                )}

                <div>
                  <p className="text-xs uppercase tracking-wider text-ink-muted mb-1">
                    Exposición de motivos
                  </p>
                  <p className="whitespace-pre-line text-ink leading-relaxed bg-surface-muted p-4 border border-hairline">
                    {selected.statement}
                  </p>
                </div>

                {selected.formResponses && Object.keys(selected.formResponses).length > 0 && (
                  <div className="border border-hairline bg-surface-muted p-4 space-y-2">
                    <p className="text-xs uppercase tracking-wider text-ink-muted font-medium">
                      Respuestas del formulario dinámico
                    </p>
                    <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      {Object.entries(selected.formResponses).map(([key, val]) => (
                        <div key={key} className="border border-hairline bg-surface p-2.5 min-w-0">
                          <dt className="font-mono text-[11px] text-ink-muted break-all">{key}</dt>
                          <dd className="mt-1 font-medium text-ink break-words">
                            {typeof val === 'boolean' ? (
                              val ? 'Sí' : 'No'
                            ) : typeof val === 'string' && val.startsWith('data:image/') ? (
                              <img
                                src={val}
                                alt={key}
                                className="max-h-20 border border-hairline bg-white p-1"
                              />
                            ) : (
                              val || '—'
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}

                {selected.linkedDocumentId && (
                  <div className="border border-accent/30 bg-surface-muted p-3 text-xs text-ink">
                    Documento oficial vinculado e emitido: <code className="font-mono font-semibold">{selected.linkedDocumentId}</code>
                  </div>
                )}

                {selected.attachmentUrls.length > 0 && (
                  <div>
                    <p className="text-xs uppercase tracking-wider text-ink-muted mb-1.5">
                      Documentos adjuntos
                    </p>
                    <ul className="space-y-1">
                      {selected.attachmentUrls.map((url, idx) => (
                        <li key={url}>
                          <a
                            href={url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs text-accent underline break-all"
                          >
                            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                            <span>Adjunto {idx + 1}: {url}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {/* Historial de estados */}
              <div className="space-y-2 border-t border-hairline pt-4">
                <p className="text-xs uppercase tracking-wider text-ink-muted">
                  Historial de trazabilidad
                </p>
                <div className="space-y-1.5 text-xs">
                  {selected.statusHistory.map((h, i) => (
                    <div
                      key={`${h.changedAtISO}-${i}`}
                      className="flex flex-wrap items-baseline justify-between gap-2 border-b border-hairline/60 pb-1.5"
                    >
                      <span className="text-ink">
                        <strong>{STATUS_LABELS[h.status]}</strong> — {h.note}
                      </span>
                      <span className="font-mono text-ink-muted">
                        {new Date(h.changedAtISO).toLocaleString('es-ES')}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Formulario de resolución */}
              {['approved', 'rejected', 'cancelled'].includes(selected.status) ? (
                <div className="border border-hairline bg-surface-muted p-4 text-xs text-ink-muted">
                  Este expediente se encuentra cerrado en estado{' '}
                  <strong>{STATUS_LABELS[selected.status]}</strong>. Observaciones finales:{' '}
                  {selected.adminObservations || 'Sin observaciones registradas.'}
                </div>
              ) : (
                <div className="border-t border-hairline pt-5 space-y-4">
                  <h5 className="font-serif text-lg font-semibold text-ink">
                    Emitir Dictamen o Cambio de Estado
                  </h5>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-ink-muted mb-1">
                        Nuevo estado del expediente
                      </label>
                      <select
                        value={nextStatus}
                        onChange={(e) =>
                          setNextStatus(
                            e.target.value as Exclude<
                              ApplicationStatus,
                              'draft' | 'cancelled'
                            >,
                          )
                        }
                        className="w-full border border-hairline bg-surface px-3 py-2 text-sm text-ink"
                      >
                        <option value="under_review">En revisión</option>
                        <option value="info_requested">Solicitar información adicional</option>
                        <option value="approved">Aprobar solicitud</option>
                        <option value="rejected">Rechazar solicitud</option>
                      </select>
                    </div>
                  </div>

                  {nextStatus === 'approved' && selected.type === 'citizenship' && (
                    <div className="border border-accent/30 bg-surface-muted p-4 space-y-3">
                      <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                        Datos de Alta en el Padrón Ciudadano
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs text-ink-muted mb-1">
                            Número de registro ciudadano *
                          </label>
                          <input
                            type="text"
                            value={registryNumber}
                            onChange={(e) => setRegistryNumber(e.target.value)}
                            className="w-full border border-hairline bg-surface px-3 py-2 text-sm font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-ink-muted mb-1">
                            Nombre legal verificado (inmutable para el usuario) *
                          </label>
                          <input
                            type="text"
                            value={verifiedFullName}
                            onChange={(e) => setVerifiedFullName(e.target.value)}
                            className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                          />
                        </div>
                        <div>
                          <label className="block text-xs text-ink-muted mb-1">
                            Adscripción institucional
                          </label>
                          <select
                            value={affiliationCategory}
                            onChange={(e) =>
                              setAffiliationCategory(e.target.value as AffiliationCategory)
                            }
                            className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                          >
                            {(Object.keys(AFFILIATION_LABELS) as AffiliationCategory[]).map(
                              (cat) => (
                                <option key={cat} value={cat}>
                                  {AFFILIATION_LABELS[cat]}
                                </option>
                              ),
                            )}
                          </select>
                        </div>
                        <div>
                          <label className="block text-xs text-ink-muted mb-1">
                            Estado institucional asignado
                          </label>
                          <select
                            value={institutionalStatusId}
                            onChange={(e) => {
                              const id = e.target.value;
                              setInstitutionalStatusId(id);
                              const found = statuses.find((s) => s.statusId === id);
                              setInstitutionalStatusLabel(
                                found ? found.name : 'Ciudadano Aprobado',
                              );
                            }}
                            className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                          >
                            <option value="">
                              Ciudadano Aprobado base (sin condición adicional en Mi Espacio)
                            </option>
                            {statuses
                              .filter((s) => s.isActive)
                              .map((st) => (
                                <option key={st.statusId} value={st.statusId}>
                                  {st.name} ({st.code})
                                </option>
                              ))}
                          </select>
                        </div>
                      </div>
                      <label className="inline-flex items-center gap-2 text-xs text-ink">
                        <input
                          type="checkbox"
                          checked={isPubliclyListed}
                          onChange={(e) => setIsPubliclyListed(e.target.checked)}
                        />
                        <span>Autorizar inclusión en listados públicos no sensibles</span>
                      </label>
                    </div>
                  )}

                  {nextStatus === 'approved' &&
                    matchedDocService &&
                    !selected.linkedDocumentId && (
                      <div className="border border-accent/30 bg-surface-muted p-4 space-y-3">
                        <label className="inline-flex items-center gap-2 text-xs font-semibold text-accent">
                          <input
                            type="checkbox"
                            checked={issueImmediately}
                            disabled={!canApproveAndIssue}
                            onChange={(e) => setIssueImmediately(e.target.checked)}
                          />
                          <span>
                            Aprobar solicitud y emitir documento oficial ahora ({matchedDocService.name})
                          </span>
                        </label>
                        {!canApproveAndIssue && (
                          <p className="text-xs text-danger">
                            Su cuenta requiere el permiso granular «Aprobar solicitudes y emitir documentos».
                          </p>
                        )}
                        {issueImmediately && canApproveAndIssue && (() => {
                          const svcMode = normalizeIdentificationMode(
                            matchedDocService.identificationMode,
                          );
                          const svcUsesFolio = serviceUsesFolio(svcMode);
                          const svcUsesDocNum = serviceUsesDocumentNumber(svcMode);
                          const svcValidity = normalizeDocumentValidityConfig(
                            matchedDocService.validityConfig,
                          );
                          const svcDateCfg = normalizeDateConfig(matchedDocService.dateConfig);
                          const predictedFolio = svcUsesFolio
                            ? formatFolioFromConfig(
                                matchedDocService.folioConfig || {
                                  prefix:
                                    matchedDocService.emissionConfig?.folioPrefix ||
                                    matchedDocService.code ||
                                    'UNX-DOC',
                                },
                              )
                            : '';
                          const predictedDocNum = svcUsesDocNum
                            ? formatDocumentNumberFromConfig(
                                matchedDocService.documentNumberConfig,
                              )
                            : '';

                          return (
                            <div className="space-y-3 pt-1">
                              <div className="border border-hairline bg-surface p-3 text-xs text-ink-muted space-y-1">
                                <div>
                                  Asignación automática al emitir:
                                  {svcUsesFolio && (
                                    <span className="ml-1.5 font-mono text-navy-deep font-semibold">
                                      Folio {predictedFolio}
                                    </span>
                                  )}
                                  {svcUsesDocNum && (
                                    <span className="ml-1.5 font-mono text-sovereign-blue font-semibold">
                                      N° {predictedDocNum}
                                    </span>
                                  )}
                                </div>
                                <div>
                                  Vigencia configurada:{' '}
                                  <strong className="text-navy-deep">
                                    {formatValiditySummary(
                                      svcValidity,
                                      issueSpecificExpirationDate,
                                      svcDateCfg,
                                    )}
                                  </strong>
                                </div>
                              </div>

                              {svcValidity.mode === 'specific_date' && (
                                <div>
                                  <label className="block text-xs font-semibold text-navy-deep mb-1">
                                    Fecha determinada de vencimiento del documento *
                                  </label>
                                  <input
                                    type="date"
                                    required
                                    min={
                                      issueUseManualOverride
                                        ? issueDate
                                        : getServerTodayIsoInTimezone(svcValidity.timezone)
                                    }
                                    value={issueSpecificExpirationDate}
                                    onChange={(e) =>
                                      setIssueSpecificExpirationDate(e.target.value)
                                    }
                                    className="w-full sm:w-64 border border-hairline bg-surface px-3 py-2 text-sm font-mono"
                                  />
                                </div>
                              )}

                              {(issueUseManualOverride || (svcUsesDocNum && issueUseManualDocNumber)) && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                  {issueUseManualOverride && svcUsesFolio && (
                                    <div>
                                      <label className="block text-xs text-ink-muted mb-1">
                                        Folio oficial manual *
                                      </label>
                                      <input
                                        type="text"
                                        value={issueFolio}
                                        onChange={(e) => setIssueFolio(e.target.value)}
                                        placeholder={predictedFolio}
                                        className="w-full border border-hairline bg-surface px-3 py-2 text-sm font-mono"
                                      />
                                    </div>
                                  )}
                                  {svcUsesDocNum && issueUseManualDocNumber && (
                                    <div>
                                      <label className="block text-xs text-ink-muted mb-1">
                                        Número de documento manual *
                                      </label>
                                      <input
                                        type="text"
                                        value={issueDocumentNumber}
                                        onChange={(e) =>
                                          setIssueDocumentNumber(e.target.value)
                                        }
                                        placeholder={predictedDocNum}
                                        className="w-full border border-hairline bg-surface px-3 py-2 text-sm font-mono"
                                      />
                                    </div>
                                  )}
                                  {issueUseManualOverride && (
                                    <div>
                                      <label className="block text-xs text-ink-muted mb-1">
                                        Fecha oficial manual *
                                      </label>
                                      <input
                                        type="date"
                                        value={issueDate}
                                        onChange={(e) => setIssueDate(e.target.value)}
                                        className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                                      />
                                    </div>
                                  )}
                                  <div className="sm:col-span-2">
                                    <label className="block text-xs text-ink-muted mb-1">
                                      Motivo de captura/sobrescritura manual (auditoría) *
                                    </label>
                                    <input
                                      type="text"
                                      value={issueOverrideReason}
                                      onChange={(e) => setIssueOverrideReason(e.target.value)}
                                      placeholder="Indique el motivo administrativo..."
                                      className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                                    />
                                  </div>
                                </div>
                              )}

                              <div className="flex flex-wrap gap-4">
                                {matchedDocService.folioConfig?.allowManualOverride && (
                                  <label className="inline-flex items-center gap-2 text-xs text-navy-deep">
                                    <input
                                      type="checkbox"
                                      checked={issueUseManualOverride}
                                      onChange={(e) =>
                                        setIssueUseManualOverride(e.target.checked)
                                      }
                                    />
                                    <span>
                                      {svcUsesFolio
                                        ? 'Sobrescribir manualmente folio / fecha (autorizado)'
                                        : 'Sobrescribir manualmente fecha oficial (autorizado)'}
                                    </span>
                                  </label>
                                )}

                                {svcUsesDocNum &&
                                  matchedDocService.documentNumberConfig
                                    ?.allowManualOverride && (
                                    <label className="inline-flex items-center gap-2 text-xs text-navy-deep">
                                      <input
                                        type="checkbox"
                                        checked={issueUseManualDocNumber}
                                        onChange={(e) =>
                                          setIssueUseManualDocNumber(e.target.checked)
                                        }
                                      />
                                      <span>
                                        Capturar número de documento manualmente (autorizado)
                                      </span>
                                    </label>
                                  )}
                              </div>

                              <p className="text-[11px] text-ink-muted">
                                Se generará una instantánea inmutable con la firma ({matchedDocService.issuerAuthorityName || 'según plantilla'}) y sello activos en este instante, vinculada al expediente y entregada al destinatario.
                              </p>
                            </div>
                          );
                        })()}
                      </div>
                    )}

                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">
                      Observaciones administrativas / fundamento del dictamen
                    </label>
                    <textarea
                      rows={3}
                      value={observations}
                      onChange={(e) => setObservations(e.target.value)}
                      placeholder="Indique los requerimientos adicionales o la motivación de la resolución..."
                      className="w-full border border-hairline bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
                    />
                  </div>

                  <button
                    type="button"
                    onClick={handleTransitionRequest}
                    className="px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors"
                  >
                    Aplicar cambio de estado
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        isOpen={confirmOpen}
        title="Confirmar resolución administrativa"
        description={
          selected
            ? `Se actualizará la solicitud "${selected.subject}" al estado "${STATUS_LABELS[nextStatus]}". ${
                nextStatus === 'approved' && selected.type === 'citizenship'
                  ? `Además se emitirá el registro ciudadano ${registryNumber} a nombre de ${verifiedFullName}.`
                  : ''
              }`
            : ''
        }
        isDanger={nextStatus === 'rejected'}
        isBusy={isSubmitting}
        onConfirm={() => void executeTransition()}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  );
}
