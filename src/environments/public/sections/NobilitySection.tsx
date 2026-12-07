import { ArrowRight } from 'lucide-react';
import { PublicConfiguredSections } from '../../../components/institutional/PublicConfiguredSections';
import { PublicDownloadableDocsList } from '../../../components/institutional/PublicDownloadableDocsList';
import {
  getLocationMatchedServicesAndCalls,
  PublicLocationModulesBand,
} from '../../../components/institutional/PublicLocationModulesBand';
import { PublicPageHeader } from '../../../components/layout/PublicPageHeader';
import type {
  DocumentServiceRecord,
  DownloadableDocumentRecord,
  InstitutionalCallRecord,
  PortalPageConfigRecord,
  PublicDirectoryEntry,
} from '../../../types/portal';

interface NobilitySectionProps {
  pageConfig?: PortalPageConfigRecord | null;
  entries: PublicDirectoryEntry[];
  calls: InstitutionalCallRecord[];
  documentServices: DocumentServiceRecord[];
  downloadableDocs: DownloadableDocumentRecord[];
  onAccessProcedure: (targetPath: string) => void;
  onNavigate: (path: string) => void;
}

export function NobilitySection({
  pageConfig,
  entries,
  calls,
  documentServices,
  downloadableDocs,
  onAccessProcedure,
  onNavigate,
}: NobilitySectionProps) {
  const header = pageConfig?.headerConfig;
  const { matchedServices, matchedCalls } = getLocationMatchedServicesAndCalls(
    'nobleza',
    '',
    documentServices,
    calls,
    true,
  );
  const hasCustomSections = Boolean(
    pageConfig?.replaceDefaultContent && pageConfig.sections.some((s) => s.isVisible),
  );

  return (
    <div className="space-y-10 sm:space-y-12">
      {header?.showHeader !== false && (
        <PublicPageHeader
          sectionIndex={header?.sectionIndex || 'Sección 03'}
          sectionLabel={header?.sectionLabel || 'Ámbito Nobiliario del Ducanado'}
          title={header?.title || 'Nobleza'}
          description={
            header?.description ||
            'Convocatorias, acreditaciones y servicios documentales formales vinculados a la Nobleza del Ducanado Republicano Samaritano Soberano de Unifexia. Ninguna condición nobiliaria se adquiere al registrarse; todo trámite requiere Cuenta de Unifexia y resolución de la autoridad competente.'
          }
          coverImageUrl={header?.coverImageUrl}
        />
      )}

      {/* 1. Servicios y convocatorias asignadas primero */}
      <PublicLocationModulesBand
        pageKey="nobleza"
        subpageKey=""
        documentServices={documentServices}
        calls={calls}
        includeCategoryFallbacks
        onAccessProcedure={onAccessProcedure}
      />

      {matchedCalls.length === 0 && matchedServices.length === 0 && (
        <div className="rounded-[4px] border border-hairline bg-surface p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="font-serif text-xl font-semibold text-ink">
              Solicitud ante el Ámbito de Nobleza
            </p>
            <p className="text-sm text-ink-muted">
              No existen convocatorias específicas publicadas en este instante; puede presentar igualmente una gestión o solicitud formal ante la autoridad competente desde Mi Espacio.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onAccessProcedure('/mi-espacio/mis-solicitudes?tipo=nobility')}
            className="rounded-[4px] shrink-0 inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors min-h-[44px]"
          >
            <span>Solicitar gestión ante la Nobleza</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 2. Contenido informativo configurado desde Configuración y Ajustes */}
      {hasCustomSections && (
        <PublicConfiguredSections
          sections={pageConfig!.sections}
          onNavigate={onNavigate}
        />
      )}

      {entries.length > 0 && (
        <section className="space-y-5 border-t border-hairline pt-10 min-w-0">
          <h2 className="font-serif text-2xl font-semibold text-ink">
            Representación Nobiliaria Publicada
          </h2>
          <div className="w-full max-w-full rounded-[4px] border border-hairline bg-surface overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-hairline bg-surface-muted text-xs uppercase tracking-wider text-ink-muted">
                  <th className="py-3.5 px-4 font-semibold">Título / Cargo</th>
                  <th className="py-3.5 px-4 font-semibold">Categoría</th>
                  <th className="py-3.5 px-4 font-semibold">Titular autorizado</th>
                  <th className="py-3.5 px-4 font-semibold">Observaciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {entries.map((entry) => (
                  <tr key={entry.entryId} className="hover:bg-surface-muted/50">
                    <td className="py-3.5 px-4 font-medium text-ink">
                      {entry.titleOrPosition}
                    </td>
                    <td className="py-3.5 px-4 text-ink-muted">
                      {entry.categoryOrRank || '—'}
                    </td>
                    <td className="py-3.5 px-4 text-ink">
                      {entry.holderName || 'Pendiente de designación'}
                    </td>
                    <td className="py-3.5 px-4 text-ink-muted">{entry.notes || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <PublicDownloadableDocsList
        documents={downloadableDocs}
        pageKey="nobleza"
        subpageKey=""
        onNavigate={onNavigate}
      />
    </div>
  );
}
