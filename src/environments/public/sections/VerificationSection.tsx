import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  FileSearch,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { PublicConfiguredSections } from '../../../components/institutional/PublicConfiguredSections';
import { PublicPageHeader } from '../../../components/layout/PublicPageHeader';
import {
  formatDocumentCategoryLabel,
  VERIFICATION_STATUS_LABELS,
} from '../../../lib/documentLabels';
import {
  getServerTodayIsoInTimezone,
  isDocumentExpiredByDate,
} from '../../../lib/documentUtils/documentFormats';
import {
  verifyDocumentByIdentifier,
  type DocumentVerificationMatchResult,
} from '../../../lib/firebase/services/portalService';
import type { PortalPageConfigRecord } from '../../../types/portal';

interface VerificationSectionProps {
  pageConfig?: PortalPageConfigRecord | null;
  initialFolio?: string;
  initialDocumentNumber?: string;
  initialCode?: string;
  onNavigate?: (path: string) => void;
}

export function VerificationSection({
  pageConfig,
  initialFolio = '',
  initialDocumentNumber = '',
  initialCode = '',
  onNavigate,
}: VerificationSectionProps) {
  const [folioInput, setFolioInput] = useState(initialFolio);
  const [docNumberInput, setDocNumberInput] = useState(initialDocumentNumber);
  const [codeInput, setCodeInput] = useState(initialCode);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [matchResult, setMatchResult] =
    useState<DocumentVerificationMatchResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const header = pageConfig?.headerConfig;
  const hasCustomSections = Boolean(
    pageConfig?.replaceDefaultContent && pageConfig.sections.some((s) => s.isVisible),
  );

  const runLookup = async (
    folioToCheck: string,
    docNumberToCheck: string,
    codeToCheck: string,
  ) => {
    const cleanFolio = folioToCheck.trim();
    const cleanDocNumber = docNumberToCheck.trim();
    const cleanCode = codeToCheck.trim();

    if (!cleanFolio && !cleanDocNumber && !cleanCode) {
      setErrorMsg(
        'Ingrese el folio oficial, el número de documento o el código único de verificación (o cualquier combinación de ellos).',
      );
      setHasSearched(false);
      setMatchResult(null);
      return;
    }

    setIsSearching(true);
    setErrorMsg(null);
    try {
      const outcome = await verifyDocumentByIdentifier({
        folio: cleanFolio,
        documentNumber: cleanDocNumber,
        verificationCode: cleanCode,
      });
      setMatchResult(outcome);
      setHasSearched(true);
    } catch {
      setErrorMsg(
        'No fue posible consultar el registro documental oficial en la base de datos en este momento. Por integridad institucional, el sistema no valida ni descarta documentos sin confirmación efectiva.',
      );
      setMatchResult(null);
      setHasSearched(false);
    } finally {
      setIsSearching(false);
    }
  };

  useEffect(() => {
    setFolioInput(initialFolio);
    setDocNumberInput(initialDocumentNumber);
    setCodeInput(initialCode);
    if (initialFolio.trim() || initialDocumentNumber.trim() || initialCode.trim()) {
      void runLookup(initialFolio, initialDocumentNumber, initialCode);
    }
  }, [initialFolio, initialDocumentNumber, initialCode]);

  const matchedRecord =
    matchResult && matchResult.outcome === 'matched' ? matchResult.record : null;
  const todayIso = getServerTodayIsoInTimezone();
  const isMatchedExpiredByDate = Boolean(
    matchedRecord &&
      matchedRecord.status === 'active' &&
      isDocumentExpiredByDate(matchedRecord.expiresAtISO, todayIso),
  );

  const handleVerifyReplacement = (replacementFolio: string) => {
    setFolioInput(replacementFolio);
    setDocNumberInput('');
    setCodeInput('');
    if (onNavigate) {
      onNavigate(`/verificar?folio=${encodeURIComponent(replacementFolio)}`);
    } else {
      void runLookup(replacementFolio, '', '');
    }
  };

  return (
    <div className="space-y-10">
      {header?.showHeader !== false && (
        <PublicPageHeader
          sectionIndex={header?.sectionIndex || 'Registro Público'}
          sectionLabel={
            header?.sectionLabel ||
            'Función Institucional Permanente · Registro Documental y Base de Datos'
          }
          title={header?.title || 'Verificación Pública de Documentos'}
          description={
            header?.description ||
            'Consulte la autenticidad, vigencia y referencia registral de un documento oficial mediante su folio o su código único de verificación (o desde un código QR oficial), sin requerir Cuenta de Unifexia y sin exposición de datos personales.'
          }
          coverImageUrl={header?.coverImageUrl}
        />
      )}

      <div className="max-w-3xl w-full min-w-0 space-y-8">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void runLookup(folioInput, docNumberInput, codeInput);
          }}
          className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-8 space-y-5 shadow-[0_1px_3px_rgba(11,25,44,0.03)]"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="block space-y-1.5 text-sm min-w-0">
              <span className="font-medium text-ink">Folio oficial</span>
              <input
                type="text"
                value={folioInput}
                onChange={(e) => setFolioInput(e.target.value)}
                placeholder="Ej. UNX-DOC-2026-0001"
                className="rounded-[4px] w-full px-3.5 py-2.5 border border-hairline bg-canvas text-ink font-mono text-sm min-h-[44px]"
              />
            </label>

            <label className="block space-y-1.5 text-sm min-w-0">
              <span className="font-medium text-ink">Número de documento</span>
              <input
                type="text"
                value={docNumberInput}
                onChange={(e) => setDocNumberInput(e.target.value)}
                placeholder="Ej. U 3344478"
                className="rounded-[4px] w-full px-3.5 py-2.5 border border-hairline bg-canvas text-ink font-mono text-sm min-h-[44px]"
              />
            </label>

            <label className="block space-y-1.5 text-sm min-w-0">
              <span className="font-medium text-ink">Código único de verificación</span>
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value)}
                placeholder="Ej. UNF-A1B2C3D4E5F6"
                className="rounded-[4px] w-full px-3.5 py-2.5 border border-hairline bg-canvas text-ink font-mono text-sm min-h-[44px]"
              />
            </label>
          </div>

          <p className="text-xs text-ink-muted leading-relaxed">
            Puede realizar la búsqueda indicando únicamente el folio oficial, el número de documento alfanumérico, el código único de verificación, o combinar varios campos para validación cruzada.
          </p>

          {errorMsg && (
            <div
              role="alert"
              className="rounded-[4px] border border-danger/40 bg-red-50/70 p-4 flex items-start gap-3 text-sm text-danger"
            >
              <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1 min-w-0">
                <p className="font-semibold">Error de consulta al registro oficial</p>
                <p className="text-xs sm:text-sm leading-relaxed">{errorMsg}</p>
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={isSearching}
            className="rounded-[4px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors min-h-[44px] w-full sm:w-auto"
          >
            <FileSearch className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {isSearching ? 'Consultando base de datos oficial...' : 'Verificar documento'}
            </span>
          </button>
        </form>

        {hasSearched && !isSearching && !errorMsg && matchResult && (
          <section
            aria-live="polite"
            className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-8 space-y-5 shadow-[0_1px_3px_rgba(11,25,44,0.03)]"
          >
            {matchResult.outcome === 'not_found' && (
              <div className="flex items-start gap-3">
                <XCircle
                  className="h-5 w-5 text-danger shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-1.5 min-w-0">
                  <h2 className="font-serif text-xl font-semibold text-ink">
                    Documento no encontrado en el registro oficial
                  </h2>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    El folio, número de documento o código ingresado no corresponde a ningún documento oficial registrado en el Registro y Base de Datos del Ducanado Republicano Samaritano Soberano de Unifexia. Verifique que los caracteres sean exactos.
                  </p>
                </div>
              </div>
            )}

            {matchResult.outcome === 'code_mismatch' && (
              <div className="flex items-start gap-3">
                <XCircle
                  className="h-5 w-5 text-danger shrink-0 mt-0.5"
                  aria-hidden="true"
                />
                <div className="space-y-1.5 min-w-0">
                  <h2 className="font-serif text-xl font-semibold text-ink">
                    Inconsistencia entre los identificadores ingresados
                  </h2>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    El folio, número de documento y/o código único de verificación ingresados no corresponden al mismo registro oficial. El documento no puede validarse con datos discordantes.
                  </p>
                </div>
              </div>
            )}

            {matchedRecord && (
              <div className="space-y-5">
                <div className="flex items-start gap-3">
                  {matchedRecord.status === 'active' && !isMatchedExpiredByDate ? (
                    <CheckCircle2
                      className="h-6 w-6 text-green shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  ) : matchedRecord.status === 'superseded' || isMatchedExpiredByDate ? (
                    <AlertTriangle
                      className="h-6 w-6 text-amber-700 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  ) : (
                    <XCircle
                      className="h-6 w-6 text-danger shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                  )}
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-serif text-2xl font-semibold text-ink">
                        {matchedRecord.status === 'active'
                          ? isMatchedExpiredByDate
                            ? 'Documento auténtico — Vigencia expirada'
                            : 'Documento auténtico y vigente'
                          : matchedRecord.status === 'superseded'
                            ? 'Documento auténtico histórico — Sustituido por una versión posterior'
                            : 'Documento anulado / revocado (sin vigencia)'}
                      </h2>
                    </div>
                    <p className="text-sm text-ink-muted leading-relaxed">
                      {matchedRecord.status === 'active'
                        ? isMatchedExpiredByDate
                          ? `Documento confirmado en el Registro Oficial sin revocación administrativa, pero su plazo de vigencia concluyó el ${
                              matchedRecord.formattedExpirationDate ||
                              matchedRecord.expiresAtISO
                            }.`
                          : 'Confirmado directamente contra el Registro Documental Oficial del Ducanado Republicano Samaritano Soberano de Unifexia.'
                        : matchedRecord.status === 'superseded'
                          ? 'Este documento existió y fue emitido oficialmente, pero ha sido sustituido por una versión más reciente y ya no corresponde a la versión vigente.'
                          : 'Este documento figura en el archivo histórico del Registro Oficial, pero su vigencia fue formalmente anulada o revocada.'}
                    </p>
                  </div>
                </div>

                {matchedRecord.status === 'superseded' && (
                  <div className="rounded-[4px] border border-amber-300 bg-amber-50/75 p-4 text-xs sm:text-sm space-y-2">
                    <p className="font-semibold text-amber-900">
                      Documento sustituido en el registro histórico oficial
                    </p>
                    {matchedRecord.statusReason && (
                      <p className="text-ink break-words">
                        <strong>Detalle de sustitución:</strong> {matchedRecord.statusReason}
                      </p>
                    )}
                    {matchedRecord.replacedByFolio && (
                      <div className="flex flex-wrap items-center gap-3 pt-1">
                        <span className="text-ink">
                          <strong>Folio sustituto vigente:</strong>{' '}
                          <span className="font-mono font-semibold text-accent">
                            {matchedRecord.replacedByFolio}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleVerifyReplacement(matchedRecord.replacedByFolio!)
                          }
                          className="rounded-[4px] px-3 py-1.5 text-xs font-semibold bg-accent text-accent-ink hover:bg-accent-hover transition-colors"
                        >
                          Verificar versión sustituta
                        </button>
                      </div>
                    )}
                    {matchedRecord.statusChangedAtISO && (
                      <p className="text-ink-muted font-mono text-xs">
                        Fecha de sustitución registral:{' '}
                        {matchedRecord.statusChangedAtISO.slice(0, 10)}
                      </p>
                    )}
                  </div>
                )}

                {matchedRecord.status === 'revoked' && (
                  <div className="rounded-[4px] border border-danger/35 bg-red-50/70 p-4 text-xs sm:text-sm space-y-1">
                    <p className="font-semibold text-danger">
                      Estado de anulación / revocación confirmado
                    </p>
                    {matchedRecord.statusReason && (
                      <p className="text-ink break-words">
                        <strong>Motivo registrado:</strong> {matchedRecord.statusReason}
                      </p>
                    )}
                    {matchedRecord.statusChangedAtISO && (
                      <p className="text-ink-muted font-mono text-xs">
                        Fecha de actualización registral: {matchedRecord.statusChangedAtISO.slice(0, 10)}
                      </p>
                    )}
                  </div>
                )}

                <dl className="divide-y divide-hairline border-t border-hairline text-sm">
                  {matchedRecord.folio?.trim() && (
                    <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <dt className="text-ink-muted">Folio oficial</dt>
                      <dd className="sm:col-span-2 font-mono font-semibold text-ink tabular-nums break-all">
                        {matchedRecord.folio}
                      </dd>
                    </div>
                  )}
                  {matchedRecord.documentNumber?.trim() && (
                    <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <dt className="text-ink-muted">Número de documento</dt>
                      <dd className="sm:col-span-2 font-mono font-semibold text-ink tabular-nums break-all">
                        {matchedRecord.documentNumber}
                      </dd>
                    </div>
                  )}
                  <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <dt className="text-ink-muted">Código de verificación</dt>
                    <dd className="sm:col-span-2 font-mono font-semibold text-accent tabular-nums break-all">
                      {matchedRecord.verificationCode}
                    </dd>
                  </div>
                  <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <dt className="text-ink-muted">Tipo de documento</dt>
                    <dd className="sm:col-span-2 text-ink">
                      {formatDocumentCategoryLabel(matchedRecord.category)}
                      {matchedRecord.documentKind === 'downloadable'
                        ? ' · Documento institucional descargable'
                        : matchedRecord.documentKind === 'institutional'
                          ? ' · Documento institucional'
                          : ''}
                    </dd>
                  </div>
                  <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <dt className="text-ink-muted">Título del documento</dt>
                    <dd className="sm:col-span-2 font-medium text-ink break-words">
                      {matchedRecord.title}
                    </dd>
                  </div>
                  <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <dt className="text-ink-muted">Fecha de emisión</dt>
                    <dd className="sm:col-span-2 text-ink tabular-nums">
                      <span>{matchedRecord.formattedIssueDate || matchedRecord.issueDate}</span>
                      {matchedRecord.formattedIssueDate &&
                        matchedRecord.formattedIssueDate !== matchedRecord.issueDate && (
                          <span className="ml-2 font-mono text-xs text-ink-muted">
                            ({matchedRecord.issueDate})
                          </span>
                        )}
                    </dd>
                  </div>
                  {(matchedRecord.expiresAtISO ||
                    matchedRecord.validitySummary ||
                    matchedRecord.validityMode === 'indefinite') && (
                    <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <dt className="text-ink-muted">Vigencia y vencimiento</dt>
                      <dd className="sm:col-span-2 text-ink space-y-0.5">
                        {matchedRecord.expiresAtISO ? (
                          <div>
                            <span>
                              Vence el{' '}
                              <strong>
                                {matchedRecord.formattedExpirationDate ||
                                  matchedRecord.expiresAtISO}
                              </strong>
                            </span>
                            {matchedRecord.formattedExpirationDate &&
                              matchedRecord.formattedExpirationDate !==
                                matchedRecord.expiresAtISO && (
                                <span className="ml-2 font-mono text-xs text-ink-muted">
                                  ({matchedRecord.expiresAtISO})
                                </span>
                              )}
                            {matchedRecord.validitySummary && (
                              <span className="block text-xs text-ink-muted">
                                Régimen de vigencia: {matchedRecord.validitySummary}
                              </span>
                            )}
                          </div>
                        ) : (
                          <div>
                            {matchedRecord.validitySummary || 'Vigencia indefinida (sin fecha de expiración)'}
                          </div>
                        )}
                      </dd>
                    </div>
                  )}
                  <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <dt className="text-ink-muted">Entidad o autoridad emisora</dt>
                    <dd className="sm:col-span-2 text-ink break-words">
                      {matchedRecord.issuingAuthority}
                    </dd>
                  </div>
                  {matchedRecord.replacesFolio && (
                    <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <dt className="text-ink-muted">Sustituye a</dt>
                      <dd className="sm:col-span-2 font-mono text-xs text-ink break-all">
                        Folio anterior {matchedRecord.replacesFolio}
                      </dd>
                    </div>
                  )}
                  <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <dt className="text-ink-muted">Estado documental</dt>
                    <dd className="sm:col-span-2">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-[3px] border text-xs font-semibold ${
                          matchedRecord.status === 'active' && !isMatchedExpiredByDate
                            ? 'bg-green-soft text-green border-green/30'
                            : matchedRecord.status === 'superseded' || isMatchedExpiredByDate
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : 'bg-red-50 text-danger border-danger/30'
                        }`}
                      >
                        {matchedRecord.status === 'active' && isMatchedExpiredByDate
                          ? 'Vencido por fecha de expiración'
                          : VERIFICATION_STATUS_LABELS[matchedRecord.status] ||
                            matchedRecord.status}
                      </span>
                    </dd>
                  </div>
                  <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <dt className="text-ink-muted">Referencia al registro oficial</dt>
                    <dd className="sm:col-span-2 font-mono text-xs text-ink break-all">
                      {matchedRecord.officeRecordId
                        ? `Registro ${matchedRecord.documentId} · Asiento Oficina Documental ${matchedRecord.officeRecordId}`
                        : `Registro ${matchedRecord.documentId}`}
                    </dd>
                  </div>
                  <div className="py-3 grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <dt className="text-ink-muted">Huella SHA-256</dt>
                    <dd className="sm:col-span-2 font-mono text-xs text-ink-muted break-all">
                      {matchedRecord.sha256Checksum}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </section>
        )}

        <aside className="rounded-[4px] border border-hairline bg-surface-muted p-4 sm:p-5 flex items-start gap-3 text-xs text-ink-muted leading-relaxed">
          <Database className="h-4 w-4 text-accent shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1 min-w-0">
            <p className="font-semibold text-ink flex items-center gap-1.5">
              <ShieldCheck className="h-3.5 w-3.5 text-green shrink-0" aria-hidden="true" />
              <span>Integridad institucional y privacidad</span>
            </p>
            <p>
              La Verificación Pública de Documentos es un mecanismo permanente integrado con el Registro y Base de Datos del Ducanado Republicano Samaritano Soberano de Unifexia. No muestra datos personales de titulares, expedientes privados ni archivos confidenciales.
            </p>
          </div>
        </aside>
      </div>

      {hasCustomSections && (
        <PublicConfiguredSections
          sections={pageConfig!.sections}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}
