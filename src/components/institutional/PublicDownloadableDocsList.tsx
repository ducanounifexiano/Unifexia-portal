import { useState } from 'react';
import {
  AlertCircle,
  Download,
  FileText,
  ShieldCheck,
} from 'lucide-react';
import { formatDocumentCategoryLabel } from '../../lib/documentLabels';
import { downloadIssuedDownloadablePdf } from '../../lib/firebase/services/downloadableDocsService';
import { downloadInstitutionalDocumentPdf } from '../../lib/firebase/services/institutionalDocsService';
import type {
  DownloadableDocumentRecord,
  InstitutionalDocumentRecord,
} from '../../types/portal';

export interface PublicDownloadableDisplayItem extends DownloadableDocumentRecord {
  _institutionalDoc?: InstitutionalDocumentRecord;
  _displayCategoryLabel?: string;
  _displayTypeLabel?: string;
}

interface PublicDownloadableDocsListProps {
  documents: PublicDownloadableDisplayItem[];
  pageKey: string;
  subpageKey?: string;
  heading?: string;
  subtitle?: string;
  onNavigate?: (path: string) => void;
}

export function PublicDownloadableDocsList({
  documents,
  pageKey,
  subpageKey = '',
  heading = 'Documentos Institucionales Descargables',
  subtitle = 'Archivos oficiales emitidos y verificables por folio publicados específicamente en esta sección.',
  onNavigate,
}: PublicDownloadableDocsListProps) {
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const matchingDocs = documents.filter(
    (docItem) =>
      docItem.status === 'active' &&
      docItem.isPublic === true &&
      docItem.targetPageKey === pageKey &&
      (docItem.targetSubpageKey || '') === (subpageKey || ''),
  );

  if (matchingDocs.length === 0) {
    return null;
  }

  const handleDownload = async (docItem: PublicDownloadableDisplayItem) => {
    setDownloadError(null);
    setDownloadingId(docItem.docId);
    try {
      if (docItem._institutionalDoc) {
        await downloadInstitutionalDocumentPdf(docItem._institutionalDoc);
      } else {
        await downloadIssuedDownloadablePdf(docItem);
      }
    } catch (err) {
      setDownloadError(
        err instanceof Error
          ? err.message
          : 'No fue posible descargar el documento oficial en este momento.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <section
      aria-label={heading}
      className="space-y-5 border-t border-hairline pt-10 min-w-0"
    >
      <div className="space-y-1.5 max-w-3xl">
        <p className="text-xs uppercase tracking-widest text-gold font-semibold">
          Publicación Documental Oficial
        </p>
        <h2 className="font-serif text-3xl font-semibold text-ink">
          {heading}
        </h2>
        <p className="text-sm text-ink-muted leading-relaxed">{subtitle}</p>
      </div>

      {downloadError && (
        <div
          role="alert"
          className="rounded-[4px] border border-danger/35 bg-red-50/70 p-3.5 flex items-start gap-2.5 text-xs sm:text-sm text-danger"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{downloadError}</span>
        </div>
      )}

      <div className="space-y-4">
        {matchingDocs.map((docItem) => {
          const isBusy = downloadingId === docItem.docId;
          const verifyHref = `/verificar?folio=${encodeURIComponent(
            docItem.folio,
          )}&codigo=${encodeURIComponent(docItem.verificationCode || '')}`;

          const categoryLabel =
            docItem._displayCategoryLabel ||
            formatDocumentCategoryLabel(docItem.category, docItem.categories);

          return (
            <article
              key={docItem.docId}
              className="min-w-0 rounded-[4px] border border-hairline border-t-[3px] border-t-accent bg-surface p-4 sm:p-6 space-y-4 shadow-[0_1px_3px_rgba(9,29,58,0.04)]"
            >
              <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
                <div className="space-y-2 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-accent uppercase tracking-wider">
                      <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {docItem._displayTypeLabel
                          ? `${docItem._displayTypeLabel} · ${categoryLabel}`
                          : categoryLabel}
                      </span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-semibold text-gold tabular-nums">
                      Folio {docItem.folio}
                    </span>
                    {docItem.issueDate && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          Emitido: {docItem.issueDate}
                        </span>
                      </>
                    )}
                  </div>

                  <h3 className="font-serif text-2xl font-semibold text-ink break-words">
                    {docItem.title}
                  </h3>

                  {docItem.description && (
                    <p className="text-sm text-ink-muted leading-relaxed whitespace-pre-line break-words">
                      {docItem.description}
                    </p>
                  )}

                  {docItem.publicNote && (
                    <p className="text-xs text-ink bg-canvas border border-hairline rounded-[3px] px-3 py-2 leading-relaxed break-words">
                      <strong>Nota informativa:</strong> {docItem.publicNote}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted pt-1">
                    {(docItem.issuerAuthorityName || docItem.issuerEntityName) && (
                      <span>
                        Autoridad / entidad emisora:{' '}
                        <strong className="text-ink">
                          {docItem.issuerAuthorityName || docItem.issuerEntityName}
                        </strong>
                        {docItem.issuerAuthorityName && docItem.issuerEntityName
                          ? ` (${docItem.issuerEntityName})`
                          : ''}
                      </span>
                    )}
                    {docItem.replacesFolio && (
                      <span className="font-mono text-ink-muted">
                        Sustituye a folio {docItem.replacesFolio}
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row md:flex-col items-stretch sm:items-center md:items-end gap-2.5 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleDownload(docItem)}
                    className="rounded-[4px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors min-h-[44px] whitespace-nowrap cursor-pointer"
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{isBusy ? 'Preparando PDF...' : 'Descargar PDF'}</span>
                  </button>

                  {docItem.verificationCode &&
                    (onNavigate ? (
                      <button
                        type="button"
                        onClick={() => onNavigate(verifyHref)}
                        className="rounded-[4px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-hairline bg-canvas text-ink hover:border-accent/50 hover:text-accent transition-colors min-h-[38px] whitespace-nowrap cursor-pointer"
                      >
                        <ShieldCheck
                          className="h-3.5 w-3.5 text-green shrink-0"
                          aria-hidden="true"
                        />
                        <span>Verificar folio</span>
                      </button>
                    ) : (
                      <a
                        href={verifyHref}
                        className="rounded-[4px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-hairline bg-canvas text-ink hover:border-accent/50 hover:text-accent transition-colors min-h-[38px] whitespace-nowrap"
                      >
                        <ShieldCheck
                          className="h-3.5 w-3.5 text-green shrink-0"
                          aria-hidden="true"
                        />
                        <span>Verificar folio</span>
                      </a>
                    ))}
                </div>
              </div>

              <p className="border-t border-hairline pt-2.5 text-[11px] text-ink-muted leading-relaxed">
                La publicación y verificabilidad de este documento acreditan la autenticidad oficial del archivo emitido y no implican por sí mismas aprobación normativa automática.
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}
