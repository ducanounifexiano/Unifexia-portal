import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Eye, FileCheck2, X } from 'lucide-react';
import { DocumentSnapshotRenderer } from '../../../../components/institutional/DocumentSnapshotRenderer';
import {
  DynamicFormRenderer,
  validateDynamicFormValues,
} from '../../../../components/institutional/DynamicFormRenderer';
import {
  buildImmutableRenderedSnapshot,
  buildResolvedVariableMap,
  formatFolioFromConfig,
} from '../../../../lib/documentUtils/documentRenderer';
import {
  computeDocumentExpirationDate,
  formatDocumentNumberFromConfig,
  formatIsoDateWithConfig,
  formatValiditySummary,
  getServerTodayIsoInTimezone,
  normalizeDateConfig,
  normalizeDocumentValidityConfig,
  normalizeIdentificationMode,
  serviceUsesDocumentNumber,
  serviceUsesFolio,
  validateDocumentNumberString,
} from '../../../../lib/documentUtils/documentFormats';
import {
  allocateNextFolioFromServer,
  checkIdentifierAvailabilityFromServer,
  issueDocumentFromService,
} from '../../../../lib/firebase/services/documentationService';
import type { AutomaticStatusExecutionResult } from '../../../../lib/firebase/services/statusesService';
import type {
  AdminCategory,
  DocumentAccessTier,
  DocumentRecord,
  DocumentServiceRecord,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  UserAccountRecord,
} from '../../../../types/portal';

interface ManualIssuanceWorkbenchProps {
  services: DocumentServiceRecord[];
  signatures: GraphicSignatureRecord[];
  seals: InstitutionalSealRecord[];
  users: UserAccountRecord[];
  actorUid: string;
  actorEmail: string;
  operatorName: string;
  adminCategory: AdminCategory | null;
  hasManualPermission: boolean;
  onIssuedSuccess: (doc: DocumentRecord) => void;
}

const ISSUANCE_ACCESS_TIER_OPTIONS: { value: DocumentAccessTier; label: string }[] = [
  { value: 'private_owner', label: 'Personal del titular (Mis Documentos)' },
  { value: 'citizen', label: 'Ciudadano aprobado (Mis Documentos)' },
  { value: 'political', label: 'Documentos políticos (Mi Espacio)' },
  { value: 'diplomatic', label: 'Documentos diplomáticos (Mi Espacio)' },
  { value: 'military', label: 'Documentos militares (Mi Espacio)' },
  { value: 'noble', label: 'Documentos nobiliarios (Mi Espacio)' },
  { value: 'religious', label: 'Documentos religiosos (Mi Espacio)' },
  { value: 'royal', label: 'Documentos reales (Mi Espacio)' },
];

function sanitizeDefaultAccessTier(tier?: DocumentAccessTier): DocumentAccessTier {
  if (!tier || tier === 'public') return 'private_owner';
  if (tier === 'clergy') return 'religious';
  return tier;
}

export function ManualIssuanceWorkbench({
  services,
  signatures,
  seals,
  users,
  actorUid,
  actorEmail,
  operatorName,
  adminCategory,
  hasManualPermission,
  onIssuedSuccess,
}: ManualIssuanceWorkbenchProps) {
  const eligibleServices = useMemo(() => {
    return services.filter((svc) => {
      if (svc.status !== 'enabled' && svc.status !== 'published') return false;
      if (!svc.emissionConfig?.allowedModes?.includes('manual')) return false;
      if (adminCategory === 'master_admin') return true;
      if (!hasManualPermission) return false;
      const uidAllow = svc.servicePermissions?.allowManualByAdminUids || [];
      if (uidAllow.length > 0 && uidAllow.includes(actorUid)) return true;
      const catAllow = svc.emissionConfig?.allowedEmitterCategories || [];
      return adminCategory ? catAllow.includes(adminCategory) : false;
    });
  }, [services, adminCategory, hasManualPermission, actorUid]);

  const [selectedServiceId, setSelectedServiceId] = useState<string>(
    eligibleServices[0]?.serviceId || '',
  );
  const activeService = useMemo(
    () =>
      eligibleServices.find((s) => s.serviceId === selectedServiceId) ||
      eligibleServices[0] ||
      null,
    [eligibleServices, selectedServiceId],
  );

  const identificationMode = normalizeIdentificationMode(activeService?.identificationMode);
  const usesFolio = serviceUsesFolio(identificationMode);
  const usesDocNumber = serviceUsesDocumentNumber(identificationMode);
  const dateConfig = useMemo(
    () => normalizeDateConfig(activeService?.dateConfig),
    [activeService],
  );
  const validityConfig = useMemo(
    () => normalizeDocumentValidityConfig(activeService?.validityConfig),
    [activeService],
  );
  const todayIso = useMemo(
    () => getServerTodayIsoInTimezone(validityConfig.timezone),
    [validityConfig.timezone],
  );
  const allowManualOverride = Boolean(activeService?.folioConfig?.allowManualOverride);
  const allowDocNumManualOverride = Boolean(
    activeService?.documentNumberConfig?.allowManualOverride,
  );
  const [manualOverrideEnabled, setManualOverrideEnabled] = useState(false);
  const [manualFolio, setManualFolio] = useState('');
  const [manualIssueDate, setManualIssueDate] = useState(todayIso);
  const [manualDocNumberEnabled, setManualDocNumberEnabled] = useState(false);
  const [manualDocumentNumber, setManualDocumentNumber] = useState('');
  const [specificExpirationDate, setSpecificExpirationDate] = useState('');
  const [overrideReason, setOverrideReason] = useState('');

  const [recipientUid, setRecipientUid] = useState('');
  const [recipientFullName, setRecipientFullName] = useState('');
  const [recipientReference, setRecipientReference] = useState('');
  const [recipientContactEmail, setRecipientContactEmail] = useState('');
  const [accessTierOverride, setAccessTierOverride] = useState<DocumentAccessTier>(() =>
    sanitizeDefaultAccessTier(activeService?.emissionConfig?.defaultAccessTier),
  );
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({});
  const [reviewConfirmed, setReviewConfirmed] = useState(false);
  const [showLivePreview, setShowLivePreview] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastIssued, setLastIssued] = useState<DocumentRecord | null>(null);
  const [lastStatusExecution, setLastStatusExecution] =
    useState<AutomaticStatusExecutionResult | null>(null);
  const [viewingIssuedDoc, setViewingIssuedDoc] = useState<DocumentRecord | null>(null);

  useEffect(() => {
    if (!activeService) return;
    setAccessTierOverride(
      sanitizeDefaultAccessTier(activeService.emissionConfig?.defaultAccessTier),
    );
    setManualOverrideEnabled(false);
    setManualFolio('');
    setManualIssueDate(getServerTodayIsoInTimezone(activeService.validityConfig?.timezone));
    setManualDocNumberEnabled(false);
    setManualDocumentNumber('');
    setSpecificExpirationDate('');
    setOverrideReason('');
    setReviewConfirmed(false);
    setErrorMsg(null);
    setLastStatusExecution(null);
  }, [activeService?.serviceId]);

  const predictedAutomaticFolio = useMemo(() => {
    if (!activeService || !usesFolio) return '';
    return formatFolioFromConfig(
      activeService.folioConfig || {
        prefix: activeService.emissionConfig?.folioPrefix || activeService.code || 'UNX-DOC',
      },
    );
  }, [activeService, usesFolio]);

  const predictedAutomaticDocNumber = useMemo(() => {
    if (!activeService || !usesDocNumber) return '';
    return formatDocumentNumberFromConfig(activeService.documentNumberConfig);
  }, [activeService, usesDocNumber]);

  const previewFolio = usesFolio
    ? manualOverrideEnabled && allowManualOverride && manualFolio.trim()
      ? manualFolio.trim()
      : predictedAutomaticFolio
    : '';

  const previewDocumentNumber = usesDocNumber
    ? manualDocNumberEnabled && allowDocNumManualOverride && manualDocumentNumber.trim()
      ? manualDocumentNumber.trim()
      : predictedAutomaticDocNumber
    : '';

  const previewDate =
    manualOverrideEnabled && allowManualOverride ? manualIssueDate : todayIso;

  const previewExpirationEval = useMemo(
    () =>
      computeDocumentExpirationDate({
        startDateISO: previewDate,
        config: validityConfig,
        specificExpirationDateISO:
          validityConfig.mode === 'specific_date' ? specificExpirationDate : undefined,
      }),
    [previewDate, validityConfig, specificExpirationDate],
  );

  const previewExpiresAtISO = previewExpirationEval.valid
    ? previewExpirationEval.expiresAtISO
    : '';
  const previewValiditySummary = formatValiditySummary(
    validityConfig,
    previewExpiresAtISO,
    dateConfig,
  );

  const handleSelectRecipientAccount = (uid: string) => {
    setRecipientUid(uid);
    const matched = users.find((u) => u.uid === uid);
    if (matched) {
      setRecipientFullName(matched.displayName || matched.username);
      setRecipientContactEmail(matched.email);
      setRecipientReference(
        matched.citizenRecordId ? `Reg. ${matched.citizenRecordId}` : `@${matched.username}`,
      );
    }
  };

  const liveSnapshot = useMemo(() => {
    if (!activeService) return null;
    try {
      const vars = buildResolvedVariableMap({
        issuerEntityName: activeService.issuerEntityName,
        issuerAuthorityName: activeService.issuerAuthorityName,
        issuerAuthorityTitle: activeService.issuerAuthorityTitle,
        folio: previewFolio,
        documentNumber: previewDocumentNumber,
        verificationCode: 'VISTA-PREVIA',
        issueDate: previewDate,
        expiresAtISO: previewExpiresAtISO,
        validityConfig,
        dateConfig,
        recipientFullName: recipientFullName || 'Destinatario por definir',
        formValues,
        formFields: activeService.formFields || [],
      });
      return buildImmutableRenderedSnapshot({
        templateConfig: activeService.templateConfig,
        resolvedVariables: vars,
        signatures,
        seals,
        issuerEntityName: activeService.issuerEntityName,
        issuerAuthorityName: activeService.issuerAuthorityName,
        issuerAuthorityTitle: activeService.issuerAuthorityTitle,
        isPreviewSample: true,
      });
    } catch {
      return null;
    }
  }, [
    activeService,
    previewFolio,
    previewDocumentNumber,
    previewDate,
    previewExpiresAtISO,
    validityConfig,
    dateConfig,
    recipientFullName,
    formValues,
    signatures,
    seals,
  ]);

  const handleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeService) return;
    if (!recipientFullName.trim()) {
      setErrorMsg('Debe indicar el nombre completo del titular o destinatario.');
      return;
    }

    const formErr = validateDynamicFormValues(activeService.formFields || [], formValues);
    if (formErr) {
      setErrorMsg(formErr);
      return;
    }

    const isFolioOrDateOverride = manualOverrideEnabled && allowManualOverride;
    const isDocNumOverride =
      usesDocNumber && manualDocNumberEnabled && allowDocNumManualOverride;

    if (isFolioOrDateOverride) {
      if (usesFolio && (!manualFolio.trim() || manualFolio.trim().length < 3)) {
        setErrorMsg('Si activa sobrescritura manual debe indicar el folio personalizado.');
        return;
      }
      if (!manualIssueDate) {
        setErrorMsg('Debe indicar una fecha válida de emisión.');
        return;
      }
    }

    let validatedManualDocNum = '';
    if (isDocNumOverride) {
      const checkDoc = validateDocumentNumberString(manualDocumentNumber);
      if (!checkDoc.valid) {
        setErrorMsg(
          checkDoc.reason || 'El número de documento manual no tiene un formato válido.',
        );
        return;
      }
      validatedManualDocNum = checkDoc.normalized;
    }

    if ((isFolioOrDateOverride || isDocNumOverride) && overrideReason.trim().length < 5) {
      setErrorMsg(
        'La captura o sobrescritura manual exige una justificación de al menos 5 caracteres.',
      );
      return;
    }

    if (validityConfig.mode === 'specific_date') {
      const expCheck = computeDocumentExpirationDate({
        startDateISO: isFolioOrDateOverride ? manualIssueDate : todayIso,
        config: validityConfig,
        specificExpirationDateISO: specificExpirationDate,
      });
      if (!expCheck.valid) {
        setErrorMsg(
          expCheck.reason ||
            'Debe capturar una fecha determinada de vencimiento igual o posterior a la fecha de emisión.',
        );
        return;
      }
    }

    if (
      (activeService.emissionConfig.requiresReview ||
        activeService.emissionConfig.requiresApproval) &&
      !reviewConfirmed
    ) {
      setErrorMsg(
        'Este servicio exige confirmación de revisión/aprobación antes de emitir.',
      );
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    try {
      if ((usesFolio && isFolioOrDateOverride) || isDocNumOverride) {
        const avail = await checkIdentifierAvailabilityFromServer({
          folio: usesFolio && isFolioOrDateOverride ? manualFolio.trim() : undefined,
          documentNumber: isDocNumOverride ? validatedManualDocNum : undefined,
        });
        if (!avail.available) {
          throw new Error(
            avail.reason ||
              'El folio o número de documento capturado manualmente ya existe en el registro oficial.',
          );
        }
      }

      let finalFolio = usesFolio && isFolioOrDateOverride ? manualFolio.trim() : '';
      let finalDocumentNumber = isDocNumOverride ? validatedManualDocNum : '';
      let finalIssueDate = isFolioOrDateOverride ? manualIssueDate : todayIso;

      const needsAutoFolio = usesFolio && !isFolioOrDateOverride;
      const needsAutoDocNumber = usesDocNumber && !isDocNumOverride;
      if (needsAutoFolio || needsAutoDocNumber) {
        const allocated = await allocateNextFolioFromServer(
          activeService.serviceId,
          false,
          validityConfig.mode === 'specific_date' ? specificExpirationDate : undefined,
        );
        if (needsAutoFolio) finalFolio = allocated.folio;
        if (needsAutoDocNumber) finalDocumentNumber = allocated.documentNumber;
        if (!isFolioOrDateOverride && allocated.serverIssueDate) {
          finalIssueDate = allocated.serverIssueDate;
        }
      }

      const issued = await issueDocumentFromService({
        service: activeService,
        folio: usesFolio ? finalFolio : '',
        documentNumber: usesDocNumber ? finalDocumentNumber : '',
        recipientFullName,
        recipientUid: recipientUid || undefined,
        recipientReference,
        recipientContactEmail,
        issueDate: finalIssueDate,
        specificExpirationDate:
          validityConfig.mode === 'specific_date' ? specificExpirationDate : undefined,
        accessTierOverride,
        folioOverridden: isFolioOrDateOverride,
        documentNumberOverridden: isDocNumOverride,
        folioOverrideReason:
          isFolioOrDateOverride || isDocNumOverride ? overrideReason : undefined,
        formValues,
        signatures,
        seals,
        operation: 'manual_issue',
        actorUid,
        actorEmail,
        operatorName,
      });
      setLastIssued(issued);
      setLastStatusExecution(issued.statusExecution || null);
      setManualFolio('');
      setManualDocumentNumber('');
      setSpecificExpirationDate('');
      setOverrideReason('');
      setManualOverrideEnabled(false);
      setManualDocNumberEnabled(false);
      setReviewConfirmed(false);
      onIssuedSuccess(issued);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo completar la emisión manual.',
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (eligibleServices.length === 0) {
    return (
      <div className="bg-surface border border-hairline rounded-sm p-6 text-center space-y-2">
        <FileCheck2 className="w-7 h-7 text-sovereign-blue mx-auto" />
        <h3 className="font-serif text-lg text-navy-deep">
          No hay servicios documentales habilitados para su emisión manual
        </h3>
        <p className="text-xs text-ink-muted max-w-xl mx-auto">
          Solo aparecen aquí los servicios en estado «Habilitado» o «Publicado» que tengan
          activo el modo de emisión manual y autoricen su categoría o usuario operador.
        </p>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleIssue}
        className="xl:col-span-6 bg-surface border border-hairline rounded-sm p-5 space-y-4 min-w-0"
      >
        <div className="border-b border-hairline pb-3">
          <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
            Bandeja de emisión directa
          </div>
          <h3 className="font-serif text-xl text-navy-deep mt-0.5">
            Emisión manual de documento oficial
          </h3>
          <p className="text-xs text-ink-muted mt-1">
            Solo se listan servicios autorizados para su perfil y con emisores activos en
            Centro de Firmas y Sellos.
          </p>
        </div>

        {errorMsg && (
          <div className="bg-red-50 border border-red-300 text-red-900 text-xs px-3.5 py-2.5 rounded-sm flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {lastIssued && (
          <div className="bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs px-3.5 py-3 rounded-sm space-y-2">
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                Documento emitido:{' '}
                {[
                  lastIssued.folio ? `Folio ${lastIssued.folio}` : '',
                  lastIssued.documentNumber ? `N° ${lastIssued.documentNumber}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}{' '}
                · Código {lastIssued.verificationCode}
              </span>
            </div>
            <p>
              El snapshot visual multipágina con firma y sello quedó congelado
              inmutablemente en el historial e índice de verificación.
            </p>
            {lastStatusExecution &&
              (lastStatusExecution.grantedNames.length > 0 ||
                lastStatusExecution.skippedReasons.length > 0 ||
                lastStatusExecution.warning) && (
                <div className="border border-emerald-300 bg-white/80 p-2.5 rounded-sm space-y-1 text-[11px] text-navy-deep">
                  {lastStatusExecution.grantedNames.length > 0 && (
                    <p>
                      <strong>Estados institucionales concedidos:</strong>{' '}
                      {lastStatusExecution.grantedNames.join(', ')}
                    </p>
                  )}
                  {lastStatusExecution.skippedReasons.length > 0 && (
                    <p className="text-ink-muted">
                      <strong>Condiciones no otorgadas:</strong>{' '}
                      {lastStatusExecution.skippedReasons.join(' | ')}
                    </p>
                  )}
                  {lastStatusExecution.warning && (
                    <p className="text-amber-900">
                      <strong>Aviso de sincronización:</strong> {lastStatusExecution.warning}
                    </p>
                  )}
                </div>
              )}
            {lastIssued.renderedSnapshot && (
              <div>
                <button
                  type="button"
                  onClick={() => setViewingIssuedDoc(lastIssued)}
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-sm hover:bg-emerald-900 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  Ver o descargar PDF emitido
                </button>
              </div>
            )}
          </div>
        )}

        {/* 1. Servicio documental */}
        <div className="border border-hairline bg-canvas p-3.5 rounded-sm space-y-3">
          <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-1.5">
            1. Servicio documental autorizado
          </div>
          <label className="text-xs space-y-1 block">
            <span className="font-semibold text-navy-deep block">
              Seleccione el documento oficial a emitir *
            </span>
            <select
              value={activeService?.serviceId || ''}
              onChange={(e) => {
                setSelectedServiceId(e.target.value);
                setFormValues({});
              }}
              className="w-full min-h-[42px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
            >
              {eligibleServices.map((svc) => (
                <option key={svc.serviceId} value={svc.serviceId}>
                  {svc.name} ({svc.code})
                </option>
              ))}
            </select>
          </label>

          {activeService && (
            <div className="text-xs bg-surface border border-hairline p-2.5 rounded-sm text-ink-muted space-y-0.5">
              <div>
                <strong className="text-navy-deep">Entidad emisora:</strong>{' '}
                {activeService.issuerEntityName || 'Sin asignar'}
              </div>
              <div>
                <strong className="text-navy-deep">Autoridad emisora:</strong>{' '}
                {activeService.issuerAuthorityName || 'Sin asignar'}
                {activeService.issuerAuthorityTitle
                  ? ` (${activeService.issuerAuthorityTitle})`
                  : ''}
              </div>
            </div>
          )}
        </div>

        {/* 2. Identificadores, fecha oficial y vigencia */}
        <div className="border border-hairline bg-canvas p-3.5 rounded-sm space-y-3 text-xs">
          <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-1.5">
            2. Identificación documental, fecha oficial y vigencia
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {usesFolio && (
              <div>
                <span className="font-semibold text-navy-deep block mb-1">
                  Folio automático consecutivo
                </span>
                {manualOverrideEnabled && allowManualOverride ? (
                  <input
                    type="text"
                    required
                    value={manualFolio}
                    onChange={(e) => setManualFolio(e.target.value)}
                    placeholder={predictedAutomaticFolio}
                    className="w-full min-h-[38px] px-3 py-1.5 border border-amber-400 rounded-sm bg-surface text-sm font-mono"
                  />
                ) : (
                  <div className="w-full min-h-[38px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm font-mono text-sovereign-blue">
                    {predictedAutomaticFolio}{' '}
                    <span className="text-[10px] text-ink-muted">(asignación atómica)</span>
                  </div>
                )}
              </div>
            )}

            {usesDocNumber && (
              <div>
                <span className="font-semibold text-navy-deep block mb-1">
                  Número de documento alfanumérico
                </span>
                {manualDocNumberEnabled && allowDocNumManualOverride ? (
                  <input
                    type="text"
                    required
                    value={manualDocumentNumber}
                    onChange={(e) => setManualDocumentNumber(e.target.value)}
                    placeholder={predictedAutomaticDocNumber}
                    className="w-full min-h-[38px] px-3 py-1.5 border border-amber-400 rounded-sm bg-surface text-sm font-mono"
                  />
                ) : (
                  <div className="w-full min-h-[38px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm font-mono text-sovereign-blue">
                    {predictedAutomaticDocNumber}{' '}
                    <span className="text-[10px] text-ink-muted">(asignación atómica)</span>
                  </div>
                )}
              </div>
            )}

            <div>
              <span className="font-semibold text-navy-deep block mb-1">
                Fecha oficial de emisión ({validityConfig.timezone || 'America/Mexico_City'})
              </span>
              {manualOverrideEnabled && allowManualOverride ? (
                <input
                  type="date"
                  required
                  value={manualIssueDate}
                  onChange={(e) => setManualIssueDate(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 border border-amber-400 rounded-sm bg-surface text-sm font-mono"
                />
              ) : (
                <div className="w-full min-h-[38px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm text-navy-deep">
                  <span className="font-semibold">{formatIsoDateWithConfig(todayIso, dateConfig)}</span>{' '}
                  <span className="font-mono text-[10px] text-ink-muted">({todayIso} · servidor)</span>
                </div>
              )}
            </div>

            <div>
              <span className="font-semibold text-navy-deep block mb-1">
                {validityConfig.mode === 'specific_date'
                  ? 'Fecha determinada de vencimiento *'
                  : 'Vigencia configurada del documento'}
              </span>
              {validityConfig.mode === 'specific_date' ? (
                <input
                  type="date"
                  required
                  min={previewDate}
                  value={specificExpirationDate}
                  onChange={(e) => setSpecificExpirationDate(e.target.value)}
                  className="w-full min-h-[38px] px-3 py-1.5 border border-sovereign-blue/50 rounded-sm bg-surface text-sm font-mono"
                />
              ) : (
                <div className="w-full min-h-[38px] px-3 py-2 border border-hairline rounded-sm bg-surface text-navy-deep">
                  <span className="font-semibold">{previewValiditySummary}</span>
                  {previewExpiresAtISO && (
                    <span className="block text-[11px] text-ink-muted">
                      Vence: {formatIsoDateWithConfig(previewExpiresAtISO, dateConfig)} ({previewExpiresAtISO})
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

          {(allowManualOverride || (usesDocNumber && allowDocNumManualOverride)) && (
            <div className="space-y-2 border-t border-hairline pt-2.5">
              {allowManualOverride && (
                <label className="inline-flex items-center gap-2 font-semibold text-amber-900 cursor-pointer mr-4">
                  <input
                    type="checkbox"
                    checked={manualOverrideEnabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setManualOverrideEnabled(checked);
                      if (checked && usesFolio && !manualFolio) {
                        setManualFolio(predictedAutomaticFolio);
                      }
                    }}
                  />
                  <span>
                    {usesFolio
                      ? 'Sobrescribir folio o fecha manualmente (caso excepcional)'
                      : 'Sobrescribir fecha oficial manualmente (caso excepcional)'}
                  </span>
                </label>
              )}

              {usesDocNumber && allowDocNumManualOverride && (
                <label className="inline-flex items-center gap-2 font-semibold text-amber-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={manualDocNumberEnabled}
                    onChange={(e) => {
                      const checked = e.target.checked;
                      setManualDocNumberEnabled(checked);
                      if (checked && !manualDocumentNumber) {
                        setManualDocumentNumber(predictedAutomaticDocNumber);
                      }
                    }}
                  />
                  <span>Capturar o modificar número de documento manualmente</span>
                </label>
              )}

              {((manualOverrideEnabled && allowManualOverride) ||
                (usesDocNumber && manualDocNumberEnabled && allowDocNumManualOverride)) && (
                <label className="block space-y-1">
                  <span className="font-semibold text-navy-deep block">
                    Justificación obligatoria de captura/sobrescritura manual *
                  </span>
                  <input
                    type="text"
                    required
                    minLength={5}
                    value={overrideReason}
                    onChange={(e) => setOverrideReason(e.target.value)}
                    placeholder="Explique el motivo administrativo de la captura o fecha excepcional"
                    className="w-full min-h-[36px] px-3 py-1.5 border border-amber-300 rounded-sm bg-surface"
                  />
                </label>
              )}
            </div>
          )}
        </div>

        {/* 3. Titular / Destinatario */}
        <div className="border border-hairline bg-canvas p-3.5 rounded-sm space-y-3">
          <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-1.5">
            3. Titular del documento y destino
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs space-y-1 block">
              <span className="font-semibold text-navy-deep block">
                Vincular a cuenta Unifexiana (opcional)
              </span>
              <select
                value={recipientUid}
                onChange={(e) => handleSelectRecipientAccount(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
              >
                <option value="">Sin cuenta vinculada (tercero / descarga directa)</option>
                {users.map((u) => (
                  <option key={u.uid} value={u.uid}>
                    {u.displayName} (@{u.username})
                  </option>
                ))}
              </select>
            </label>

            <label className="text-xs space-y-1 block">
              <span className="font-semibold text-navy-deep block">
                Destino en Mi Espacio / Privacidad *
              </span>
              <select
                value={accessTierOverride}
                onChange={(e) =>
                  setAccessTierOverride(e.target.value as DocumentAccessTier)
                }
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
              >
                {ISSUANCE_ACCESS_TIER_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="text-xs space-y-1 block">
            <span className="font-semibold text-navy-deep block">
              Nombre completo del destinatario *
            </span>
            <input
              type="text"
              required
              value={recipientFullName}
              onChange={(e) => setRecipientFullName(e.target.value)}
              placeholder="Nombre completo oficial"
              className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">
                Referencia / Expediente (opcional)
              </span>
              <input
                type="text"
                value={recipientReference}
                onChange={(e) => setRecipientReference(e.target.value)}
                placeholder="Ej. EXP-2026-041"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">
                Correo de contacto (opcional)
              </span>
              <input
                type="email"
                value={recipientContactEmail}
                onChange={(e) => setRecipientContactEmail(e.target.value)}
                placeholder="correo@ejemplo.org"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-surface text-sm"
              />
            </label>
          </div>
          {!recipientUid && (
            <p className="text-[11px] text-ink-muted">
              Emisión para tercero sin cuenta registrada: el correo es opcional y podrá
              descargar el PDF emitido inmediatamente tras confirmar.
            </p>
          )}
        </div>

        {/* 4. Variables específicas del formulario del servicio */}
        {activeService?.formFields && activeService.formFields.length > 0 && (
          <div className="border border-hairline bg-canvas p-3.5 rounded-sm space-y-3">
            <div className="text-[11px] font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-1.5">
              4. Variables específicas del documento
            </div>
            <DynamicFormRenderer
              fields={activeService.formFields}
              sections={activeService.formSections || []}
              values={formValues}
              onChange={setFormValues}
              uploadFolder="protected/issuance-attachments"
            />
          </div>
        )}

        {(activeService?.emissionConfig.requiresReview ||
          activeService?.emissionConfig.requiresApproval) && (
          <label className="flex items-start gap-2 text-xs bg-amber-50 border border-amber-300 p-3 rounded-sm text-amber-950 cursor-pointer">
            <input
              type="checkbox"
              checked={reviewConfirmed}
              onChange={(e) => setReviewConfirmed(e.target.checked)}
              className="mt-0.5"
            />
            <span>
              Confirmo que los datos del destinatario y la autoridad emisora han sido
              verificados conforme a las reglas del servicio antes de emitir el folio
              oficial.
            </span>
          </label>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-hairline">
          <button
            type="button"
            onClick={() => setShowLivePreview((v) => !v)}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-navy-deep cursor-pointer"
          >
            <Eye className="w-3.5 h-3.5" />
            {showLivePreview ? 'Ocultar vista previa' : 'Ver vista previa'}
          </button>

          <button
            type="submit"
            disabled={submitting}
            className="min-h-[42px] px-5 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
          >
            {submitting ? 'Validando y emitiendo...' : 'Emitir documento oficial'}
          </button>
        </div>
      </form>

      {/* Panel derecho: Vista previa en tiempo real */}
      {showLivePreview && activeService && liveSnapshot && (
        <div className="xl:col-span-6 bg-surface border border-hairline rounded-sm p-5 space-y-3 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
            <div>
              <h4 className="font-serif text-base text-navy-deep">
                Vista previa previa a emisión
              </h4>
              <p className="text-[11px] text-ink-muted">
                Muestra en vivo con marca de agua; aún no consume identificadores ni emite PDF
                oficial.
              </p>
            </div>
            <span className="text-[11px] font-mono text-ink-muted">
              {[
                previewFolio ? `Folio: ${previewFolio}` : '',
                previewDocumentNumber ? `N°: ${previewDocumentNumber}` : '',
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <DocumentSnapshotRenderer
            snapshot={liveSnapshot}
            folio={previewFolio}
            documentNumber={previewDocumentNumber}
            verificationCode="VISTA-PREVIA"
            title={activeService.name}
            expiresAtISO={previewExpiresAtISO}
            validitySummary={previewValiditySummary}
            formattedExpirationDate={
              previewExpiresAtISO
                ? formatIsoDateWithConfig(previewExpiresAtISO, dateConfig)
                : ''
            }
            isSampleWatermark
          />
        </div>
      )}

      {viewingIssuedDoc?.renderedSnapshot && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-surface border border-hairline rounded-sm w-full max-w-4xl p-5 sm:p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-3">
              <div>
                <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
                  Documento oficial emitido
                </div>
                <h3 className="font-serif text-xl text-navy-deep mt-0.5">
                  {viewingIssuedDoc.title}
                  {viewingIssuedDoc.folio ? ` — Folio ${viewingIssuedDoc.folio}` : ''}
                  {viewingIssuedDoc.documentNumber
                    ? ` — N° ${viewingIssuedDoc.documentNumber}`
                    : ''}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingIssuedDoc(null)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center border border-hairline rounded-sm bg-canvas text-navy-deep cursor-pointer"
                aria-label="Cerrar"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <DocumentSnapshotRenderer
              snapshot={viewingIssuedDoc.renderedSnapshot}
              folio={viewingIssuedDoc.folio}
              documentNumber={viewingIssuedDoc.documentNumber}
              verificationCode={viewingIssuedDoc.verificationCode}
              title={viewingIssuedDoc.title}
              expiresAtISO={viewingIssuedDoc.expiresAtISO}
              validitySummary={viewingIssuedDoc.validitySummary}
              formattedExpirationDate={viewingIssuedDoc.formattedExpirationDate}
              showActionToolbar
            />
          </div>
        </div>
      )}
    </div>
  );
}
