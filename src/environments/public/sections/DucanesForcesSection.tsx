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

interface DucanesForcesSectionProps {
  pageConfig?: PortalPageConfigRecord | null;
  entries: PublicDirectoryEntry[];
  calls: InstitutionalCallRecord[];
  documentServices: DocumentServiceRecord[];
  downloadableDocs: DownloadableDocumentRecord[];
  onAccessProcedure: (targetPath: string) => void;
  onNavigate: (path: string) => void;
}

export function DucanesForcesSection({
  pageConfig,
  entries,
  calls,
  documentServices,
  downloadableDocs,
  onAccessProcedure,
  onNavigate,
}: DucanesForcesSectionProps) {
  const header = pageConfig?.headerConfig;
  const { matchedServices, matchedCalls } = getLocationMatchedServicesAndCalls(
    'fuerzas-ducanes',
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
          sectionIndex={header?.sectionIndex || 'Sección 08'}
          sectionLabel={header?.sectionLabel || 'Defensa y Protección Civil'}
          title={header?.title || 'Fuerzas Ducanes'}
          description={
            header?.description ||
            'Fuerzas de socorro y protección del Ducanado Republicano Samaritano Soberano de Unifexia, subordinadas a la autoridad civil bajo la Rectoría de Defensa y Seguridad.'
          }
          coverImageUrl={header?.coverImageUrl}
        />
      )}

      {/* 1. Servicios y convocatorias asignadas primero */}
      <PublicLocationModulesBand
        pageKey="fuerzas-ducanes"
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
              Postulación a las Fuerzas Ducanes
            </p>
            <p className="text-sm text-ink-muted">
              No existen convocatorias específicas abiertas en este momento; puede registrar igualmente su postulación ante la Rectoría de Defensa y Seguridad desde Mi Espacio.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onAccessProcedure('/mi-espacio/mis-solicitudes?tipo=ducanes_forces')
            }
            className="rounded-[4px] shrink-0 inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors min-h-[44px]"
          >
            <span>Postular a Fuerzas Ducanes</span>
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
            Información orgánica autorizada
          </h2>
          <div className="w-full max-w-full rounded-[4px] border border-hairline bg-surface overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-hairline bg-surface-muted text-xs uppercase tracking-wider text-ink-muted">
                  <th className="py-3.5 px-4 font-semibold">Mando / Posición</th>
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
                      {entry.holderName || 'Vacante / Reservado'}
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
        pageKey="fuerzas-ducanes"
        subpageKey=""
        onNavigate={onNavigate}
      />
    </div>
  );
}
