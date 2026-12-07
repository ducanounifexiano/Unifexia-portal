import { useMemo, useState } from 'react';
import { ArrowRight, Landmark, Megaphone } from 'lucide-react';
import { PublicConfiguredSections } from '../../../components/institutional/PublicConfiguredSections';
import { PublicDownloadableDocsList } from '../../../components/institutional/PublicDownloadableDocsList';
import { PublicLocationModulesBand } from '../../../components/institutional/PublicLocationModulesBand';
import { PublicPageHeader } from '../../../components/layout/PublicPageHeader';
import { EmptyState } from '../../../components/ui/EmptyState';
import { matchesTargetLocation } from '../../../lib/portalDestinations';
import type {
  DocumentServiceRecord,
  DownloadableDocumentRecord,
  InstitutionalCallRecord,
  PortalPageConfigRecord,
} from '../../../types/portal';

interface PoliticalCallsSectionProps {
  pageConfig?: PortalPageConfigRecord | null;
  calls: InstitutionalCallRecord[];
  documentServices: DocumentServiceRecord[];
  downloadableDocs: DownloadableDocumentRecord[];
  onAccessProcedure: (targetPath: string) => void;
  onNavigate: (path: string) => void;
}

export function PoliticalCallsSection({
  pageConfig,
  calls,
  documentServices,
  downloadableDocs,
  onAccessProcedure,
  onNavigate,
}: PoliticalCallsSectionProps) {
  const [statusFilter, setStatusFilter] = useState<'open' | 'closed'>('open');
  const header = pageConfig?.headerConfig;
  const hasCustomSections = Boolean(
    pageConfig?.replaceDefaultContent && pageConfig.sections.some((s) => s.isVisible),
  );

  const politicalCalls = useMemo(
    () =>
      calls.filter(
        (c) =>
          (c.category === 'government' ||
            c.locations?.some((l) =>
              matchesTargetLocation(l, 'convocatorias-politicas', ''),
            )) &&
          (c.status === 'published' || c.status === 'open' || c.status === 'closed'),
      ),
    [calls],
  );

  const openCalls = useMemo(
    () => politicalCalls.filter((c) => c.status === 'open' || c.status === 'published'),
    [politicalCalls],
  );
  const closedCalls = useMemo(
    () => politicalCalls.filter((c) => c.status === 'closed'),
    [politicalCalls],
  );

  const visibleCalls = statusFilter === 'open' ? openCalls : closedCalls;

  return (
    <div className="space-y-12">
      {header?.showHeader !== false && (
        <PublicPageHeader
          sectionIndex={header?.sectionIndex || 'Sección 06'}
          sectionLabel={header?.sectionLabel || 'Participación Pública e Institucional'}
          title={header?.title || 'Convocatorias Políticas'}
          description={
            header?.description ||
            'Espacio público dedicado exclusivamente a la difusión de convocatorias oficiales de participación política autorizadas en el Ducanado Republicano Samaritano Soberano de Unifexia. Para consultar la estructura orgánica del Estado o el directorio de titulares vigentes, visite Gobierno y Política.'
          }
          coverImageUrl={header?.coverImageUrl}
          action={
            <button
              type="button"
              onClick={() => onNavigate('/gobierno')}
              className="rounded-[4px] w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs sm:text-sm font-medium border border-hairline bg-surface-muted text-ink hover:border-accent/50 hover:bg-surface transition-colors whitespace-normal sm:whitespace-nowrap text-center min-h-[44px]"
            >
              <Landmark className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
              <span>Ver Gobierno y Política</span>
            </button>
          }
        />
      )}

      {/* 1a. Servicios documentales asignados a esta ubicación */}
      <PublicLocationModulesBand
        pageKey="convocatorias-politicas"
        subpageKey=""
        documentServices={documentServices}
        calls={[]}
        includeCategoryFallbacks={false}
        onAccessProcedure={onAccessProcedure}
      />

      {/* 1b. Convocatorias políticas vigentes y archivo de cerradas */}
      <section className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-hairline pb-4">
          <div className="space-y-1 min-w-0">
            <h2 className="font-serif text-3xl font-semibold text-ink">
              Anuncios y Convocatorias Oficiales
            </h2>
            <p className="text-sm text-ink-muted">
              Toda postulación se realiza mediante su Cuenta de Unifexia y queda sujeta a verificación institucional.
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Filtrar convocatorias políticas"
            className="inline-flex flex-wrap rounded-[4px] border border-hairline bg-surface p-1 gap-1 self-start sm:self-auto max-w-full"
          >
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'open'}
              onClick={() => setStatusFilter('open')}
              className={`rounded-[3px] px-3.5 sm:px-4 py-2 text-xs font-medium transition-colors whitespace-normal sm:whitespace-nowrap min-h-[38px] ${
                statusFilter === 'open'
                  ? 'bg-accent text-accent-ink'
                  : 'text-ink-muted hover:text-ink hover:bg-surface-muted'
              }`}
            >
              Vigentes ({openCalls.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={statusFilter === 'closed'}
              onClick={() => setStatusFilter('closed')}
              className={`rounded-[3px] px-3.5 sm:px-4 py-2 text-xs font-medium transition-colors whitespace-normal sm:whitespace-nowrap min-h-[38px] ${
                statusFilter === 'closed'
                  ? 'bg-accent text-accent-ink'
                  : 'text-ink-muted hover:text-ink hover:bg-surface-muted'
              }`}
            >
              Cerradas ({closedCalls.length})
            </button>
          </div>
        </div>

        {visibleCalls.length === 0 ? (
          <EmptyState
            title={
              statusFilter === 'open'
                ? 'No existen convocatorias políticas activas en este momento'
                : 'No hay convocatorias políticas cerradas registradas'
            }
            description={
              statusFilter === 'open'
                ? 'Este espacio muestra únicamente convocatorias políticas oficialmente promulgadas por las autoridades competentes. No se publican procesos ni fechas supuestas.'
                : 'Las convocatorias políticas cuyo plazo haya concluido aparecerán aquí únicamente como registro informativo oficial.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {visibleCalls.map((call) => {
              const isOpen = call.status === 'open' || call.status === 'published';
              return (
                <article
                  key={call.callId}
                  className="min-w-0 rounded-[4px] border border-hairline bg-surface p-4 sm:p-7 flex flex-col justify-between gap-5 sm:gap-6 shadow-[0_1px_3px_rgba(11,25,44,0.04)] hover:border-accent/40 transition-colors"
                >
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div
                        className={`inline-flex h-9 w-9 items-center justify-center rounded-[4px] shrink-0 ${
                          isOpen
                            ? 'bg-green-soft text-green'
                            : 'bg-surface-muted text-ink-muted'
                        }`}
                      >
                        <Megaphone className="h-4 w-4" aria-hidden="true" />
                      </div>
                      <p className="text-xs text-ink-muted flex flex-wrap items-center gap-x-1.5 gap-y-1">
                        <span
                          className={`font-semibold ${
                            isOpen ? 'text-green' : 'text-ink-muted'
                          }`}
                        >
                          {isOpen ? 'Convocatoria abierta' : 'Convocatoria cerrada'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Apertura: {call.openDate}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">
                          Cierre: {call.closeDate || 'Vigente'}
                        </span>
                      </p>
                    </div>

                    <h3 className="font-serif text-2xl font-semibold text-ink">
                      {call.title}
                    </h3>
                    <p className="text-sm text-ink-muted leading-relaxed">
                      {call.description}
                    </p>
                    {call.requirements && (
                      <p className="text-xs text-ink-muted border-t border-hairline pt-3">
                        <strong className="text-ink">Requisitos:</strong>{' '}
                        {call.requirements}
                      </p>
                    )}
                  </div>

                  {isOpen ? (
                    <button
                      type="button"
                      onClick={() =>
                        onAccessProcedure(
                          `/mi-espacio/mis-solicitudes?tipo=call_submission&callId=${encodeURIComponent(call.callId)}`,
                        )
                      }
                      className="rounded-[4px] self-start inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-normal sm:whitespace-nowrap text-center max-w-full min-h-[44px]"
                    >
                      <span>{call.ctaLabel || 'Postular en convocatoria'}</span>
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </button>
                  ) : (
                    <span className="text-xs font-medium text-ink-muted">
                      Plazo de postulación finalizado
                    </span>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* 2. Secciones informativas configurables (después de convocatorias/servicios) */}
      {hasCustomSections && (
        <PublicConfiguredSections
          sections={pageConfig!.sections}
          onNavigate={onNavigate}
        />
      )}

      <PublicDownloadableDocsList
        documents={downloadableDocs}
        pageKey="convocatorias-politicas"
        subpageKey=""
        onNavigate={onNavigate}
      />
    </div>
  );
}
