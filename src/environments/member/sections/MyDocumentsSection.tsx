import { useEffect, useState } from 'react';
import { ExternalLink, FileText, QrCode, ShieldCheck } from 'lucide-react';
import { DocumentSnapshotRenderer } from '../../../components/institutional/DocumentSnapshotRenderer';
import { EmptyState } from '../../../components/ui/EmptyState';
import { QrVerificationPreview } from '../../../components/ui/QrVerificationPreview';
import {
  INSTITUTIONAL_MEMBER_SECTIONS,
  formatDocumentCategoryLabel,
  matchesDocumentAccessTierToSection,
} from '../../../lib/documentLabels';
import {
  getServerTodayIsoInTimezone,
  isDocumentExpiredByDate,
} from '../../../lib/documentUtils/documentFormats';
import type {
  DocumentRecord,
  InstitutionalMemberSectionKey,
} from '../../../types/portal';

export function MyDocumentsSection({
  documents,
  mode,
  unlockedSections = [],
  onNavigate,
}: {
  documents: DocumentRecord[];
  mode: 'personal' | 'reserved';
  unlockedSections?: InstitutionalMemberSectionKey[];
  onNavigate: (path: string) => void;
}) {
  const [expandedQrId, setExpandedQrId] = useState<string | null>(null);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);

  const unlockedSectionMetas = INSTITUTIONAL_MEMBER_SECTIONS.filter((sec) =>
    unlockedSections.includes(sec.key),
  );
  const [selectedSectionKey, setSelectedSectionKey] = useState<InstitutionalMemberSectionKey | ''>(
    () => unlockedSectionMetas[0]?.key || '',
  );

  useEffect(() => {
    if (
      unlockedSectionMetas.length > 0 &&
      !unlockedSectionMetas.some((s) => s.key === selectedSectionKey)
    ) {
      setSelectedSectionKey(unlockedSectionMetas[0].key);
    }
  }, [unlockedSectionMetas, selectedSectionKey]);

  const activeSectionMeta =
    unlockedSectionMetas.find((s) => s.key === selectedSectionKey) ||
    unlockedSectionMetas[0] ||
    null;

  const filteredDocs =
    mode === 'personal'
      ? documents.filter(
          (d) => d.accessTier === 'private_owner' || d.accessTier === 'citizen',
        )
      : activeSectionMeta
        ? documents.filter((d) =>
            matchesDocumentAccessTierToSection(d.accessTier, activeSectionMeta.key),
          )
        : [];

  return (
    <div className="space-y-6 min-w-0">
      <div className="space-y-1">
        <h2 className="font-serif text-3xl font-semibold text-ink">
          {mode === 'personal'
            ? 'Mis Documentos'
            : 'Documentos Institucionales Autorizados'}
        </h2>
        <p className="text-sm text-ink-muted">
          {mode === 'personal'
            ? 'Documentos personales emitidos a su nombre y documentos de nivel ciudadano verificables.'
            : 'Secciones documentales especializadas habilitadas dinámicamente según sus estados institucionales activos asignados.'}
        </p>
      </div>

      {mode === 'reserved' && unlockedSectionMetas.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 border-b border-hairline pb-3">
            {unlockedSectionMetas.map((sec) => {
              const count = documents.filter((d) =>
                matchesDocumentAccessTierToSection(d.accessTier, sec.key),
              ).length;
              const isSelected = activeSectionMeta?.key === sec.key;
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => setSelectedSectionKey(sec.key)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium border rounded-[4px] transition-colors ${
                    isSelected
                      ? 'bg-accent text-accent-ink border-accent'
                      : 'bg-surface text-ink border-hairline hover:bg-surface-muted'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{sec.label}</span>
                  <span className="font-mono text-[11px] opacity-80">({count})</span>
                </button>
              );
            })}
          </div>
          {activeSectionMeta && (
            <p className="text-xs text-ink-muted">{activeSectionMeta.description}</p>
          )}
        </div>
      )}

      {mode === 'reserved' && unlockedSectionMetas.length === 0 ? (
        <EmptyState
          title="Sin secciones institucionales especializadas desbloqueadas"
          description="El acceso a documentos políticos, diplomáticos, militares, nobiliarios, religiosos o reales se habilita automáticamente cuando la autoridad administrativa le asigna un estado institucional autorizado."
        />
      ) : filteredDocs.length === 0 ? (
        <EmptyState
          title={
            mode === 'personal'
              ? 'No posee documentos personales emitidos todavía'
              : `Sin documentos emitidos en "${activeSectionMeta?.label || 'esta sección'}"`
          }
          description={
            mode === 'personal'
              ? 'Cuando una autoridad competente emita un certificado o credencial personal a su nombre, aparecerá en esta biblioteca.'
              : 'Tiene acceso habilitado a esta sección especializada, pero aún no existen documentos emitidos bajo este alcance.'
          }
        />
      ) : (
        <div className="border border-hairline bg-surface divide-y divide-hairline">
          {filteredDocs.map((docItem) => {
            const showQr = expandedQrId === docItem.documentId;
            const showRendered = expandedDocId === docItem.documentId;
            const todayIso = getServerTodayIsoInTimezone();
            const isExpired =
              docItem.status === 'active' &&
              isDocumentExpiredByDate(docItem.expiresAtISO, todayIso);
            const identParts = [
              docItem.folio ? `Folio ${docItem.folio}` : '',
              docItem.documentNumber ? `N° ${docItem.documentNumber}` : '',
            ].filter(Boolean);
            return (
              <article key={docItem.documentId} className="p-4 sm:p-6 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      {identParts.length > 0 && (
                        <>
                          <span className="font-mono text-ink break-all">
                            {identParts.join(' · ')}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span>{formatDocumentCategoryLabel(docItem.category)}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Emisión: {docItem.formattedIssueDate || docItem.issueDate}
                      </span>
                      {(docItem.expiresAtISO || docItem.validitySummary) && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>
                            {docItem.expiresAtISO
                              ? `Vence: ${docItem.formattedExpirationDate || docItem.expiresAtISO}`
                              : docItem.validitySummary}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          docItem.status === 'revoked'
                            ? 'text-danger font-medium'
                            : isExpired
                              ? 'text-amber-700 font-medium'
                              : 'text-accent font-medium'
                        }
                      >
                        {docItem.status === 'revoked'
                          ? 'Anulado / Revocado'
                          : isExpired
                            ? 'Vigencia expirada'
                            : 'Vigente / Verificable'}
                      </span>
                    </div>
                    <h3 className="font-serif text-2xl font-semibold text-ink">
                      {docItem.title}
                    </h3>
                    <p className="text-xs text-ink-muted">
                      Autoridad emisora: {docItem.issuingAuthority}
                    </p>
                    {docItem.status === 'revoked' && docItem.annulledReason && (
                      <p className="text-xs text-danger">
                        Motivo de anulación: {docItem.annulledReason}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {docItem.renderedSnapshot && (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedDocId(showRendered ? null : docItem.documentId)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{showRendered ? 'Ocultar documento' : 'Ver / Descargar documento'}</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedQrId(showQr ? null : docItem.documentId)
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-hairline bg-surface-muted text-ink hover:bg-surface transition-colors"
                    >
                      <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{showQr ? 'Ocultar QR' : 'Ver QR y Verificación'}</span>
                    </button>

                    {docItem.fileUrl && (
                      <a
                        href={docItem.fileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted transition-colors"
                      >
                        <span>Archivo externo</span>
                        <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </div>

                {showRendered && docItem.renderedSnapshot && (
                  <div className="border-t border-hairline pt-4">
                    <DocumentSnapshotRenderer
                      snapshot={docItem.renderedSnapshot}
                      folio={docItem.folio}
                      documentNumber={docItem.documentNumber}
                      verificationCode={docItem.verificationCode}
                      title={docItem.title}
                      expiresAtISO={docItem.expiresAtISO}
                      validitySummary={docItem.validitySummary}
                      formattedExpirationDate={docItem.formattedExpirationDate}
                      showActionToolbar
                    />
                  </div>
                )}

                {showQr && (
                  <div className="border-t border-hairline pt-4 flex flex-col sm:flex-row sm:items-center gap-5">
                    <QrVerificationPreview
                      folio={docItem.folio}
                      documentNumber={docItem.documentNumber}
                      verificationCode={docItem.verificationCode}
                    />
                    <div className="space-y-2 text-xs text-ink-muted">
                      {docItem.documentNumber && (
                        <p>
                          Número de documento:{' '}
                          <span className="font-mono text-ink">{docItem.documentNumber}</span>
                        </p>
                      )}
                      <p>
                        Código de verificación:{' '}
                        <span className="font-mono text-ink">{docItem.verificationCode}</span>
                      </p>
                      <p className="font-mono break-all">
                        SHA-256: {docItem.sha256Checksum}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          const params: string[] = [];
                          if (docItem.folio) {
                            params.push(`folio=${encodeURIComponent(docItem.folio)}`);
                          }
                          if (docItem.documentNumber) {
                            params.push(
                              `numero=${encodeURIComponent(docItem.documentNumber)}`,
                            );
                          }
                          if (docItem.verificationCode) {
                            params.push(
                              `codigo=${encodeURIComponent(docItem.verificationCode)}`,
                            );
                          }
                          onNavigate(
                            params.length > 0
                              ? `/verificar?${params.join('&')}`
                              : '/verificar',
                          );
                        }}
                        className="text-accent font-medium hover:underline"
                      >
                        Abrir página pública de verificación
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
