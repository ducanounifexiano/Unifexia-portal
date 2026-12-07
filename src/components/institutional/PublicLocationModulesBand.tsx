import { ArrowRight, FileText, Megaphone } from 'lucide-react';
import { matchesTargetLocation } from '../../lib/portalDestinations';
import type {
  DocumentServiceRecord,
  InstitutionalCallRecord,
} from '../../types/portal';

interface PublicLocationModulesBandProps {
  pageKey: string;
  subpageKey?: string;
  documentServices: DocumentServiceRecord[];
  calls: InstitutionalCallRecord[];
  onAccessProcedure?: (targetPath: string) => void;
  includeCategoryFallbacks?: boolean;
  isPreviewMode?: boolean;
}

export function getLocationMatchedServicesAndCalls(
  pageKey: string,
  subpageKey: string,
  documentServices: DocumentServiceRecord[],
  calls: InstitutionalCallRecord[],
  includeCategoryFallbacks = false,
): {
  matchedServices: DocumentServiceRecord[];
  matchedCalls: InstitutionalCallRecord[];
} {
  const matchedServices = documentServices.filter((svc) => {
    if (svc.status !== 'published') return false;
    if (svc.locations?.some((loc) => matchesTargetLocation(loc, pageKey, subpageKey))) {
      return true;
    }
    if (includeCategoryFallbacks && !subpageKey && pageKey === 'ciudadania') {
      return (
        svc.categories?.includes('civil') ||
        svc.category === 'civil' ||
        svc.category === 'citizen_credential' ||
        svc.category === 'certificate'
      );
    }
    return false;
  });

  const matchedCalls = calls.filter((call) => {
    if (call.status !== 'open' && call.status !== 'published') return false;
    if (call.locations?.some((loc) => matchesTargetLocation(loc, pageKey, subpageKey))) {
      return true;
    }
    if (includeCategoryFallbacks && !subpageKey) {
      if (pageKey === 'ciudadania' && call.category === 'citizenship') return true;
      if (pageKey === 'nobleza' && call.category === 'nobility') return true;
      if (pageKey === 'clero' && call.category === 'clergy') return true;
      if (pageKey === 'fuerzas-ducanes' && call.category === 'ducanes_forces') return true;
      if (pageKey === 'convocatorias-politicas' && call.category === 'government') return true;
    }
    return false;
  });

  return { matchedServices, matchedCalls };
}

/**
 * Banda prioritaria de Servicios Documentales y Convocatorias asignados desde sus
 * módulos de origen a la ubicación exacta (página o subpágina).
 * Regla institucional: si existen elementos asignados aquí, se presentan PRIMERO
 * antes del contenido informativo de la página.
 */
export function PublicLocationModulesBand({
  pageKey,
  subpageKey = '',
  documentServices,
  calls,
  onAccessProcedure,
  includeCategoryFallbacks = false,
  isPreviewMode = false,
}: PublicLocationModulesBandProps) {
  if (pageKey === 'verificar') {
    return null;
  }

  const { matchedServices, matchedCalls } = getLocationMatchedServicesAndCalls(
    pageKey,
    subpageKey,
    documentServices,
    calls,
    includeCategoryFallbacks,
  );

  if (matchedServices.length === 0 && matchedCalls.length === 0) {
    return null;
  }

  return (
    <section
      aria-label="Servicios y convocatorias asignadas a esta ubicación"
      className="space-y-6 min-w-0"
    >
      {matchedServices.length > 0 && (
        <div className="space-y-4">
          <div className="border-b border-hairline pb-3 flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs uppercase tracking-widest text-accent font-semibold">
                Servicios Documentales Oficiales
              </p>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-ink">
                Trámites y Solicitudes Documentales
              </h2>
            </div>
            {isPreviewMode && (
              <span className="text-[11px] font-mono text-ink-muted">
                Origen: módulo Oficina Documental (orden prioritario)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {matchedServices.map((svc) => (
              <article
                key={svc.serviceId}
                className="min-w-0 rounded-[4px] border border-hairline border-t-[3px] border-t-accent bg-surface p-4 sm:p-6 flex flex-col justify-between gap-4 shadow-[0_1px_3px_rgba(9,29,58,0.04)]"
              >
                <div className="space-y-2.5 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-2 font-semibold uppercase tracking-wider text-accent">
                      <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{svc.eyebrow || 'Documentación oficial'}</span>
                    </span>
                    <span className="font-medium text-green">Publicado</span>
                  </div>
                  <h3 className="font-serif text-2xl font-semibold text-ink break-words">
                    {svc.name}
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed break-words">
                    {svc.shortDescription}
                  </p>
                  {svc.generalRules && (
                    <p className="text-xs text-ink-muted border-t border-hairline pt-2.5 leading-relaxed break-words">
                      <strong className="text-ink">Reglas / Requisitos:</strong>{' '}
                      {svc.generalRules}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isPreviewMode}
                  onClick={() =>
                    onAccessProcedure?.(
                      `/mi-espacio/mis-solicitudes?tipo=documentation&docServiceId=${encodeURIComponent(svc.serviceId)}`,
                    )
                  }
                  className="rounded-[4px] self-start inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-80 transition-colors min-h-[42px]"
                >
                  <span>{svc.ctaLabel || 'Solicitar documento'}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </article>
            ))}
          </div>
        </div>
      )}

      {matchedCalls.length > 0 && (
        <div className="space-y-4">
          <div className="border-b border-hairline pb-3 flex flex-wrap items-end justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs uppercase tracking-widest text-green font-semibold">
                Convocatorias Vigentes
              </p>
              <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-ink">
                Convocatorias Oficiales Abiertas
              </h2>
            </div>
            {isPreviewMode && (
              <span className="text-[11px] font-mono text-ink-muted">
                Origen: módulo Convocatorias (orden prioritario)
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {matchedCalls.map((call) => (
              <article
                key={call.callId}
                className="min-w-0 rounded-[4px] border border-hairline border-t-[3px] border-t-green bg-surface p-4 sm:p-6 flex flex-col justify-between gap-4 shadow-[0_1px_3px_rgba(9,29,58,0.04)]"
              >
                <div className="space-y-2.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-green">
                      <Megaphone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Convocatoria abierta</span>
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Apertura: {call.openDate}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Cierre: {call.closeDate || 'Abierta'}
                    </span>
                  </div>
                  <h3 className="font-serif text-2xl font-semibold text-ink break-words">
                    {call.title}
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed break-words">
                    {call.description}
                  </p>
                  {call.requirements && (
                    <p className="text-xs text-ink-muted border-t border-hairline pt-2.5 leading-relaxed break-words">
                      <strong className="text-ink">Requisitos:</strong> {call.requirements}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={isPreviewMode}
                  onClick={() =>
                    onAccessProcedure?.(
                      `/mi-espacio/mis-solicitudes?tipo=call_submission&callId=${encodeURIComponent(call.callId)}`,
                    )
                  }
                  className="rounded-[4px] self-start inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-80 transition-colors min-h-[42px]"
                >
                  <span>{call.ctaLabel || 'Postular en convocatoria'}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </article>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
