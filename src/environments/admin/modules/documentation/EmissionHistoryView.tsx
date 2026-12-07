import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CopyPlus,
  ExternalLink,
  Eye,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { DocumentSnapshotRenderer } from '../../../../components/institutional/DocumentSnapshotRenderer';
import { QrVerificationPreview } from '../../../../components/ui/QrVerificationPreview';
import {
  DOCUMENT_STATUS_LABELS,
  formatDocumentCategoryLabel,
} from '../../../../lib/documentLabels';
import {
  allocateNextFolioFromServer,
  annulOrToggleIssuedDocumentStatus,
  issueDocumentFromService,
} from '../../../../lib/firebase/services/documentationService';
import type {
  DocumentRecord,
  DocumentServiceRecord,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
} from '../../../../types/portal';

interface EmissionHistoryViewProps {
  documents: DocumentRecord[];
  services: DocumentServiceRecord[];
  signatures: GraphicSignatureRecord[];
  seals: InstitutionalSealRecord[];
  actorUid: string;
  actorEmail: string;
  operatorName: string;
  canAnnul: boolean;
  canReissue: boolean;
  onRefresh: () => Promise<void>;
}

export function EmissionHistoryView({
  documents,
  services,
  signatures,
  seals,
  actorUid,
  actorEmail,
  operatorName,
  canAnnul,
  canReissue,
  onRefresh,
}: EmissionHistoryViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'revoked'>('all');
  const [viewingDoc, setViewingDoc] = useState<DocumentRecord | null>(null);
  const [annulTarget, setAnnulTarget] = useState<DocumentRecord | null>(null);
  const [annulReason, setAnnulReason] = useState('');
  const [reissueTarget, setReissueTarget] = useState<DocumentRecord | null>(null);
  const [reissueFolio, setReissueFolio] = useState('');
  const [reissueReason, setReissueReason] = useState('');
  const [annulOriginalOnReissue, setAnnulOriginalOnReissue] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  const serviceById = useMemo(
    () => new Map(services.map((s) => [s.serviceId, s])),
    [services],
  );

  const filteredDocs = useMemo(() => {
    const q = search.trim().toLowerCase();
    return documents.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (!q) return true;
      return `${d.folio} ${d.verificationCode} ${d.title} ${d.recipientFullName || ''} ${
        d.emitterEntityName || d.issuingAuthority
      } ${d.serviceName || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [documents, search, statusFilter]);

  const handleConfirmAnnul = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!annulTarget) return;
    setProcessing(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const nextStatus = annulTarget.status === 'revoked' ? 'active' : 'revoked';
      await annulOrToggleIssuedDocumentStatus({
        document: annulTarget,
        nextStatus,
        reason: annulReason,
        actorUid,
        actorEmail,
        operatorName,
      });
      setFeedbackMsg(
        `Folio ${annulTarget.folio} actualizado a ${
          nextStatus === 'revoked' ? 'ANULADO / REVOCADO' : 'VIGENTE'
        }.`,
      );
      setAnnulTarget(null);
      setAnnulReason('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No fue posible actualizar la vigencia.',
      );
    } finally {
      setProcessing(false);
    }
  };

  const handleConfirmReissue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reissueTarget) return;
    const svc = reissueTarget.serviceId
      ? serviceById.get(reissueTarget.serviceId)
      : undefined;
    if (!svc) {
      setErrorMsg(
        'Este documento legado no proviene de un servicio documental parametrizado. Configure o seleccione un servicio documental para emitir la reposición.',
      );
      return;
    }
    setProcessing(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      let nextFolio = reissueFolio.trim();
      let serverIssueDate = new Date().toISOString().slice(0, 10);
      const isCustomFolio = nextFolio.length > 0;
      if (!isCustomFolio) {
        const allocated = await allocateNextFolioFromServer(svc.serviceId, true);
        nextFolio = allocated.folio;
        serverIssueDate = allocated.serverIssueDate;
      }

      const safeTier =
        reissueTarget.accessTier === 'public'
          ? svc.emissionConfig.defaultAccessTier === 'public'
            ? 'private_owner'
            : svc.emissionConfig.defaultAccessTier
          : reissueTarget.accessTier;

      const issued = await issueDocumentFromService({
        service: svc,
        folio: nextFolio,
        recipientFullName: reissueTarget.recipientFullName || 'Titular del Documento',
        recipientUid: reissueTarget.ownerUid || undefined,
        recipientReference: reissueTarget.recipientReference,
        recipientContactEmail: reissueTarget.recipientContactEmail,
        issueDate: serverIssueDate,
        accessTierOverride: safeTier,
        folioOverridden: isCustomFolio,
        folioOverrideReason: isCustomFolio
          ? reissueReason || 'Folio especificado en reexpedición administrativa'
          : undefined,
        formValues: reissueTarget.formValues || {},
        signatures,
        seals,
        operation: 'reissue',
        linkedApplicationId: reissueTarget.linkedApplicationId,
        reissuedFromDocument: reissueTarget,
        annulOriginalOnReissue,
        reissueReason: reissueReason || 'Reexpedición oficial vinculada',
        actorUid,
        actorEmail,
        operatorName,
      });
      setFeedbackMsg(
        `Documento reexpedido correctamente con nuevo folio ${issued.folio} (vinculado a ${reissueTarget.folio}).`,
      );
      setReissueTarget(null);
      setReissueFolio('');
      setReissueReason('');
      await onRefresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo completar la reexpedición.',
      );
    } finally {
      setProcessing(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-surface border border-hairline rounded-sm p-4 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por folio, código de verificación, destinatario, autoridad o servicio..."
            className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-hairline rounded-sm bg-canvas"
          />
        </div>
        <div className="flex gap-1.5 shrink-0">
          {(
            [
              { key: 'all', label: `Todos (${documents.length})` },
              { key: 'active', label: 'Vigentes' },
              { key: 'revoked', label: 'Anulados' },
            ] as const
          ).map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setStatusFilter(f.key)}
              className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-sm cursor-pointer ${
                statusFilter === f.key
                  ? 'bg-sovereign-blue text-white'
                  : 'bg-canvas border border-hairline text-navy-deep'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-300 text-red-900 text-xs px-4 py-3 rounded-sm flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
      {feedbackMsg && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs px-4 py-3 rounded-sm">
          {feedbackMsg}
        </div>
      )}

      {filteredDocs.length === 0 ? (
        <div className="bg-surface border border-hairline rounded-sm p-8 text-center text-xs text-ink-muted">
          No hay documentos emitidos que coincidan con el filtro aplicado.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredDocs.map((d) => (
            <div
              key={d.documentId}
              className="bg-surface border border-hairline rounded-sm p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-ink-muted">
                  <span>{d.folio}</span>
                  <span>·</span>
                  <span>{d.verificationCode}</span>
                  <span>·</span>
                  <span
                    className={
                      d.status === 'active'
                        ? 'text-emerald-800 font-semibold'
                        : 'text-red-800 font-semibold'
                    }
                  >
                    {DOCUMENT_STATUS_LABELS[d.status] || d.status}
                  </span>
                  {d.templateVersionUsed && (
                    <span className="text-[11px] bg-canvas border border-hairline px-1.5 py-0.5 rounded-sm">
                      Plantilla v{d.templateVersionUsed}
                    </span>
                  )}
                  {d.folioOverridden && (
                    <span
                      title={d.folioOverrideReason || 'Folio o fecha sobrescrito manualmente'}
                      className="text-[11px] font-sans font-semibold bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.5 rounded-sm"
                    >
                      Sobrescritura manual
                    </span>
                  )}
                </div>
                <h4 className="font-serif text-lg text-navy-deep">{d.title}</h4>
                <div className="text-xs text-ink-muted">
                  {formatDocumentCategoryLabel(d.category)}
                  {d.serviceName ? ` · Servicio: ${d.serviceName}` : ''}
                  {` · Fecha: ${d.issueDate}`}
                </div>
                <div className="text-xs text-ink-secondary">
                  Emisor: {d.emitterAuthorityName || d.issuingAuthority}
                  {d.recipientFullName ? ` · Titular: ${d.recipientFullName}` : ''}
                  {d.issuedByOperatorName
                    ? ` · Emitido por: ${d.issuedByOperatorName}`
                    : ''}
                </div>
                {d.folioOverridden && d.folioOverrideReason && (
                  <div className="text-[11px] text-amber-900">
                    Motivo override: {d.folioOverrideReason}
                  </div>
                )}
                {d.reissuedFromDocumentId && (
                  <div className="text-[11px] text-sovereign-blue">
                    Reexpedido desde registro previo ({d.reissuedFromDocumentId})
                  </div>
                )}
                {d.reissuedToDocumentId && (
                  <div className="text-[11px] text-amber-800">
                    Sustituido / reexpedido al registro {d.reissuedToDocumentId}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {d.renderedSnapshot && (
                  <button
                    type="button"
                    onClick={() => setViewingDoc(d)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Ver / Descargar PDF
                  </button>
                )}
                {!d.renderedSnapshot && d.fileUrl && (
                  <a
                    href={d.fileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Archivo adjunto
                  </a>
                )}
                {canReissue && d.serviceId && serviceById.has(d.serviceId) && (
                  <button
                    type="button"
                    onClick={() => {
                      setReissueTarget(d);
                      setReissueFolio('');
                      setReissueReason('');
                    }}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
                  >
                    <CopyPlus className="w-3.5 h-3.5" />
                    Reexpedir
                  </button>
                )}
                {canAnnul && (
                  <button
                    type="button"
                    onClick={() => {
                      setAnnulTarget(d);
                      setAnnulReason('');
                    }}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-red-800 rounded-sm hover:bg-red-50 cursor-pointer"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    {d.status === 'revoked' ? 'Reactivar' : 'Anular'}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Modal: Ver Snapshot inmutable emitido */}
      {viewingDoc?.renderedSnapshot && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-surface border border-hairline rounded-sm w-full max-w-4xl p-5 sm:p-6 space-y-4 my-8">
            <div className="flex items-start justify-between gap-3 border-b border-hairline pb-3">
              <div>
                <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
                  Snapshot documental inmutable · Capturado{' '}
                  {viewingDoc.renderedSnapshot.capturedAtISO.slice(0, 10)}
                </div>
                <h3 className="font-serif text-xl text-navy-deep mt-0.5">
                  {viewingDoc.title} — Folio {viewingDoc.folio}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setViewingDoc(null)}
                className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center border border-hairline rounded-sm bg-canvas text-navy-deep cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <DocumentSnapshotRenderer
              snapshot={viewingDoc.renderedSnapshot}
              folio={viewingDoc.folio}
              verificationCode={viewingDoc.verificationCode}
              title={viewingDoc.title}
              showActionToolbar
            />

            <div className="border-t border-hairline pt-3">
              <QrVerificationPreview
                folio={viewingDoc.folio}
                verificationCode={viewingDoc.verificationCode}
              />
            </div>
          </div>
        </div>
      )}

      {/* Modal: Anular / Reactivar */}
      {annulTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmAnnul}
            className="bg-surface border border-hairline rounded-sm w-full max-w-lg p-6 space-y-4"
          >
            <h3 className="font-serif text-lg text-navy-deep">
              {annulTarget.status === 'revoked'
                ? `Reactivar vigencia del folio ${annulTarget.folio}`
                : `Anular documento folio ${annulTarget.folio}`}
            </h3>
            <p className="text-xs text-ink-muted">
              El registro y su snapshot histórico permanecen conservados sin alteración. El
              cambio se refleja inmediatamente en el índice público /verificar y en la
              bitácora de auditoría.
            </p>
            <label className="text-xs space-y-1 block">
              <span className="font-semibold text-navy-deep block">
                Motivo administrativo obligatorio *
              </span>
              <textarea
                required
                minLength={4}
                rows={3}
                value={annulReason}
                onChange={(e) => setAnnulReason(e.target.value)}
                className="w-full px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAnnulTarget(null)}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={processing}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-red-800 text-white rounded-sm cursor-pointer disabled:opacity-60"
              >
                {processing ? 'Aplicando...' : 'Confirmar cambio'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Reexpedir documento */}
      {reissueTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmReissue}
            className="bg-surface border border-hairline rounded-sm w-full max-w-lg p-6 space-y-4"
          >
            <h3 className="font-serif text-lg text-navy-deep">
              Reexpedir documento (origen {reissueTarget.folio})
            </h3>
            <p className="text-xs text-ink-muted">
              Generará un nuevo folio oficial consecutivo vinculado al expediente actual
              usando firmas y sellos vigentes en Centro de Firmas y Sellos.
            </p>
            <label className="text-xs space-y-1 block">
              <span className="font-semibold text-navy-deep block">
                Folio personalizado (opcional; si se omite asigna el siguiente consecutivo)
              </span>
              <input
                type="text"
                value={reissueFolio}
                onChange={(e) => setReissueFolio(e.target.value)}
                placeholder="Automático desde consecutivo del servicio"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm font-mono"
              />
            </label>
            <label className="text-xs space-y-1 block">
              <span className="font-semibold text-navy-deep block">
                Motivo de la reexpedición *
              </span>
              <input
                type="text"
                required
                value={reissueReason}
                onChange={(e) => setReissueReason(e.target.value)}
                placeholder="Ej. Actualización de firma / Reposición oficial"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
              />
            </label>
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={annulOriginalOnReissue}
                onChange={(e) => setAnnulOriginalOnReissue(e.target.checked)}
              />
              <span>Anular automáticamente el folio original ({reissueTarget.folio})</span>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReissueTarget(null)}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={processing}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
              >
                {processing ? 'Reexpidiendo...' : 'Confirmar reexpedición'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
