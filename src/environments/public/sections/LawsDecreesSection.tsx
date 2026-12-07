import { useMemo, useState } from 'react';
import { Download, ExternalLink, FileText, Search, ShieldCheck } from 'lucide-react';
import { PublicConfiguredSections } from '../../../components/institutional/PublicConfiguredSections';
import { PublicLocationModulesBand } from '../../../components/institutional/PublicLocationModulesBand';
import { PublicPageHeader } from '../../../components/layout/PublicPageHeader';
import { EmptyState } from '../../../components/ui/EmptyState';
import { downloadInstitutionalDocumentPdf } from '../../../lib/firebase/services/institutionalDocsService';
import { isInstitutionalDocPubliclyVisible } from '../../../lib/institutionalDocsLogic';
import type {
  DocumentServiceRecord,
  DownloadableDocumentRecord,
  InstitutionalCallRecord,
  InstitutionalDocumentRecord,
  LawOrDecreeRecord,
  PortalPageConfigRecord,
} from '../../../types/portal';

const ACT_TYPE_LABELS: Record<LawOrDecreeRecord['actType'], string> = {
  law: 'Ley',
  decree: 'Decreto',
  resolution: 'Resolución',
  official_act: 'Acto Oficial',
};

interface UnifiedPublicNormItem {
  id: string;
  kindLabel: string;
  filterKey: string;
  folioOrNumber: string;
  title: string;
  summary: string;
  complementaryInfo: string;
  authority: string;
  entity: string;
  issueDate: string;
  isRepealed: boolean;
  verificationCode: string;
  pdfUrl: string;
  institutionalDoc?: InstitutionalDocumentRecord;
}

export function LawsDecreesSection({
  pageConfig,
  laws,
  institutionalDocs = [],
  calls = [],
  documentServices = [],
  onAccessProcedure,
  onNavigate,
}: {
  pageConfig?: PortalPageConfigRecord | null;
  laws: LawOrDecreeRecord[];
  institutionalDocs?: InstitutionalDocumentRecord[];
  calls?: InstitutionalCallRecord[];
  documentServices?: DocumentServiceRecord[];
  downloadableDocs?: DownloadableDocumentRecord[];
  onAccessProcedure?: (targetPath: string) => void;
  onNavigate?: (path: string) => void;
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [typeFilter, setTypeFilter] = useState<string>('all');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const header = pageConfig?.headerConfig;
  const hasCustomSections = Boolean(
    pageConfig?.replaceDefaultContent && pageConfig.sections.some((s) => s.isVisible),
  );

  // Consolidar documentos institucionales públicos dirigidos a /leyes + leyes heredadas no migradas sin duplicados
  const unifiedItems = useMemo<UnifiedPublicNormItem[]>(() => {
    const migratedLegacyIds = new Set(
      institutionalDocs.map((d) => d.legacyOriginId).filter(Boolean),
    );

    const items: UnifiedPublicNormItem[] = [];

    for (const docItem of institutionalDocs) {
      if (!isInstitutionalDocPubliclyVisible(docItem)) continue;
      if (
        docItem.targetPageKey &&
        docItem.targetPageKey !== 'leyes' &&
        docItem.legacyOrigin !== 'lawsAndDecrees'
      ) {
        continue;
      }
      const cats = (docItem.categoryNamesSnapshot || []).join(' · ');
      items.push({
        id: docItem.docId,
        kindLabel: cats
          ? `${docItem.typeNameSnapshot || 'Documento Institucional'} · ${cats}`
          : docItem.typeNameSnapshot || 'Documento Institucional',
        filterKey: `type:${docItem.typeCodeSnapshot || docItem.typeId}`,
        folioOrNumber: docItem.folio,
        title: docItem.title,
        summary: docItem.description || '',
        complementaryInfo: docItem.complementaryInfo || '',
        authority: docItem.issuerAuthorityName || '',
        entity: docItem.issuerEntityName || '',
        issueDate: docItem.issueDate || '',
        isRepealed: false,
        verificationCode: docItem.verificationCode || '',
        pdfUrl: docItem.fileUrl || '',
        institutionalDoc: docItem,
      });
    }

    for (const act of laws) {
      if (migratedLegacyIds.has(act.actId)) continue;
      items.push({
        id: act.actId,
        kindLabel: ACT_TYPE_LABELS[act.actType],
        filterKey: `legacy:${act.actType}`,
        folioOrNumber: act.documentNumber,
        title: act.title,
        summary: act.summary || '',
        complementaryInfo: '',
        authority: act.issuingAuthority || '',
        entity: act.powerOrBody || '',
        issueDate: act.publicationDate || '',
        isRepealed: act.status === 'repealed',
        verificationCode: '',
        pdfUrl: act.pdfUrl || '',
      });
    }

    return items.sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
  }, [institutionalDocs, laws]);

  const filterChips = useMemo(() => {
    const seen = new Map<string, string>();
    for (const item of unifiedItems) {
      if (!seen.has(item.filterKey)) {
        const shortLabel = item.kindLabel.split(' · ')[0];
        seen.set(item.filterKey, shortLabel);
      }
    }
    return Array.from(seen.entries());
  }, [unifiedItems]);

  const filtered = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return unifiedItems.filter((item) => {
      if (typeFilter !== 'all' && item.filterKey !== typeFilter) return false;
      if (!q) return true;
      return `${item.title} ${item.folioOrNumber} ${item.authority} ${item.entity} ${item.summary} ${item.kindLabel}`
        .toLowerCase()
        .includes(q);
    });
  }, [unifiedItems, searchTerm, typeFilter]);

  const handleDownloadInstitutional = async (docItem: InstitutionalDocumentRecord) => {
    setDownloadError(null);
    setDownloadingId(docItem.docId);
    try {
      await downloadInstitutionalDocumentPdf(docItem);
    } catch (err) {
      setDownloadError(
        err instanceof Error
          ? err.message
          : 'No fue posible descargar el PDF oficial en este momento.',
      );
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-10">
      {header?.showHeader !== false && (
        <PublicPageHeader
          sectionIndex={header?.sectionIndex || 'Sección 07'}
          sectionLabel={header?.sectionLabel || 'Archivo Normativo Oficial'}
          title={header?.title || 'Leyes y Decretos'}
          description={
            header?.description ||
            'Archivo normativo oficial de leyes, decretos, resoluciones y documentos institucionales promulgados por las autoridades competentes del Ducanado Republicano Samaritano Soberano de Unifexia.'
          }
          coverImageUrl={header?.coverImageUrl}
        />
      )}

      {/* 1. Servicios y convocatorias asignadas primero */}
      <PublicLocationModulesBand
        pageKey="leyes"
        subpageKey=""
        documentServices={documentServices}
        calls={calls}
        includeCategoryFallbacks={false}
        onAccessProcedure={onAccessProcedure}
      />

      {/* 2. Contenido informativo configurable opcional */}
      {hasCustomSections && (
        <PublicConfiguredSections
          sections={pageConfig!.sections}
          onNavigate={onNavigate}
        />
      )}

      {downloadError && (
        <div
          role="alert"
          className="rounded-[4px] border border-danger/35 bg-red-50/70 p-3.5 text-xs sm:text-sm text-danger"
        >
          {downloadError}
        </div>
      )}

      {/* 3. Buscador y archivo normativo oficial */}
      <div className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-5 flex flex-col lg:flex-row gap-4 lg:items-center lg:justify-between">
        <div className="relative flex-1 min-w-0 max-w-md">
          <Search
            className="h-4 w-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por folio, número, título o autoridad..."
            aria-label="Buscar normativa"
            className="rounded-[4px] w-full pl-10 pr-3 py-2.5 text-sm border border-hairline bg-canvas text-ink placeholder:text-ink-muted min-h-[44px]"
          />
        </div>

        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filtrar por tipo"
        >
          <button
            type="button"
            onClick={() => setTypeFilter('all')}
            className={`rounded-[3px] px-3.5 py-2 text-xs font-medium border transition-colors whitespace-normal sm:whitespace-nowrap min-h-[40px] cursor-pointer ${
              typeFilter === 'all'
                ? 'bg-accent text-accent-ink border-accent'
                : 'bg-surface-muted text-ink-muted border-hairline hover:text-ink hover:border-accent/40'
            }`}
          >
            Todos
          </button>
          {filterChips.map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTypeFilter(key)}
              className={`rounded-[3px] px-3.5 py-2 text-xs font-medium border transition-colors whitespace-normal sm:whitespace-nowrap min-h-[40px] cursor-pointer ${
                typeFilter === key
                  ? 'bg-accent text-accent-ink border-accent'
                  : 'bg-surface-muted text-ink-muted border-hairline hover:text-ink hover:border-accent/40'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No hay publicaciones normativas registradas para este criterio"
          description="No se generan disposiciones ficticias. Los documentos oficiales aparecerán aquí cuando sean publicados explícitamente."
        />
      ) : (
        <div className="rounded-[4px] border border-hairline bg-surface divide-y divide-hairline">
          {filtered.map((item) => {
            const verifyHref = item.verificationCode
              ? `/verificar?folio=${encodeURIComponent(item.folioOrNumber)}&codigo=${encodeURIComponent(item.verificationCode)}`
              : '';

            return (
              <article key={item.id} className="p-4 sm:p-7 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-ink-muted">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-accent">{item.kindLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-medium text-gold tabular-nums">
                      {item.folioOrNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{item.issueDate}</span>
                    {item.isRepealed && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-danger font-medium">
                          Derogada / Sin vigencia
                        </span>
                      </>
                    )}
                  </div>
                  <span className="font-medium text-ink">
                    {item.authority || item.entity}
                  </span>
                </div>

                <h2 className="font-serif text-2xl font-semibold text-ink break-words">
                  {item.title}
                </h2>

                {item.summary && (
                  <p className="text-sm text-ink-muted leading-relaxed max-w-3xl break-words">
                    {item.summary}
                  </p>
                )}

                <div className="pt-2 flex flex-wrap items-center gap-4 text-xs">
                  {item.entity && (
                    <span className="text-ink-muted">Entidad / órgano: {item.entity}</span>
                  )}

                  {item.institutionalDoc ? (
                    <button
                      type="button"
                      disabled={downloadingId === item.id}
                      onClick={() =>
                        void handleDownloadInstitutional(item.institutionalDoc!)
                      }
                      className="inline-flex items-center gap-1.5 font-semibold text-accent hover:underline cursor-pointer disabled:opacity-50"
                    >
                      <Download className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {downloadingId === item.id
                          ? 'Preparando PDF...'
                          : 'Descargar PDF oficial'}
                      </span>
                    </button>
                  ) : (
                    item.pdfUrl && (
                      <a
                        href={item.pdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-semibold text-accent hover:underline"
                      >
                        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Abrir archivo PDF original</span>
                        <ExternalLink className="h-3 w-3" aria-hidden="true" />
                      </a>
                    )
                  )}

                  {verifyHref &&
                    (onNavigate ? (
                      <button
                        type="button"
                        onClick={() => onNavigate(verifyHref)}
                        className="inline-flex items-center gap-1 font-semibold text-green hover:underline cursor-pointer"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Verificar folio</span>
                      </button>
                    ) : (
                      <a
                        href={verifyHref}
                        className="inline-flex items-center gap-1 font-semibold text-green hover:underline"
                      >
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Verificar folio</span>
                      </a>
                    ))}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
