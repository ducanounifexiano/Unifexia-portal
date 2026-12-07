import { ArrowRight, Award, FileText } from 'lucide-react';
import { PublicConfiguredSections } from '../../../components/institutional/PublicConfiguredSections';
import { PublicDownloadableDocsList } from '../../../components/institutional/PublicDownloadableDocsList';
import { PublicLocationModulesBand } from '../../../components/institutional/PublicLocationModulesBand';
import { PublicPageHeader } from '../../../components/layout/PublicPageHeader';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import type {
  DocumentServiceRecord,
  DownloadableDocumentRecord,
  InstitutionalCallRecord,
  PortalPageConfigRecord,
} from '../../../types/portal';

interface CitizenshipSectionProps {
  pageConfig?: PortalPageConfigRecord | null;
  calls: InstitutionalCallRecord[];
  documentServices: DocumentServiceRecord[];
  downloadableDocs: DownloadableDocumentRecord[];
  onAccessProcedure: (targetPath: string) => void;
  onNavigate: (path: string) => void;
}

const CITIZENSHIP_STEPS = [
  'Pulse el trámite o servicio documental que desea solicitar; si aún no ha iniciado sesión, el portal le llevará al acceso o creación de su Cuenta de Unifexia y le devolverá al formulario.',
  'Complete los datos requeridos para su solicitud de ciudadanía, credencial ciudadana, corrección registral o certificado oficial y adjunte respaldo si aplica.',
  'Siga el estado de revisión y eventuales requerimientos directamente desde su historial en Mi Espacio.',
  'Una vez aprobada la solicitud, la resolución y los documentos emitidos quedan registrados con folio verificable.',
] as const;

export function CitizenshipSection({
  pageConfig,
  calls,
  documentServices,
  downloadableDocs,
  onAccessProcedure,
  onNavigate,
}: CitizenshipSectionProps) {
  const { user, accountRecord } = useFirebase();
  const header = pageConfig?.headerConfig;
  const hasCustomSections = Boolean(
    pageConfig?.replaceDefaultContent && pageConfig.sections.some((s) => s.isVisible),
  );

  return (
    <div className="space-y-10 sm:space-y-12">
      {header?.showHeader !== false && (
        <PublicPageHeader
          sectionIndex={header?.sectionIndex || 'Sección 02'}
          sectionLabel={
            header?.sectionLabel || 'Trámites Ciudadanos y Documentación Oficial'
          }
          title={header?.title || 'Ciudadanía y Documentación'}
          description={
            header?.description ||
            'Solicite directamente su incorporación ciudadana, correcciones registrales o la emisión de documentos oficiales del Ducanado Republicano Samaritano Soberano de Unifexia. Cada trámite requiere una Cuenta de Unifexia; si aún no accede, el portal le redirigirá al ingreso o registro y le devolverá al procedimiento elegido.'
          }
          coverImageUrl={header?.coverImageUrl}
          action={
            user && accountRecord ? (
              <div className="rounded-[4px] border border-white/20 bg-white/10 px-4 py-3 text-xs text-slate-200">
                Sesión activa:{' '}
                <strong className="text-white">{accountRecord.displayName}</strong>
                <span aria-hidden="true"> · </span>
                <span className="text-gold-trim font-semibold">
                  {accountRecord.isCitizen ? 'Ciudadano aprobado' : 'Cuenta registrada'}
                </span>
              </div>
            ) : undefined
          }
        />
      )}

      {/* 1. Servicios y convocatorias asignadas desde Documentación / Convocatorias (siempre primero) */}
      <PublicLocationModulesBand
        pageKey="ciudadania"
        subpageKey=""
        documentServices={documentServices}
        calls={calls}
        includeCategoryFallbacks
        onAccessProcedure={onAccessProcedure}
      />

      {/* 2. Trámites registrales directos de Ciudadanía e Identidad */}
      <section className="space-y-5">
        <div className="space-y-1">
          <h2 className="font-serif text-3xl font-semibold text-ink">
            Trámites Registrales Ciudadanos
          </h2>
          <p className="text-sm text-ink-muted">
            Gestiones registrales permanentes ante el Padrón Oficial de Ciudadanos de Unifexia.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <article className="min-w-0 rounded-[4px] border border-hairline border-t-[3px] border-t-accent bg-surface p-4 sm:p-7 flex flex-col justify-between gap-5 sm:gap-6 shadow-[0_1px_3px_rgba(9,29,58,0.05)] hover:border-accent/60 transition-all">
            <div className="space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-[4px] bg-accent-soft text-accent shrink-0">
                    <Award className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-xs uppercase tracking-wider text-accent font-semibold">
                    Incorporación al padrón
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-green">Disponible</span>
              </div>
              <h3 className="font-serif text-2xl font-semibold text-ink">
                Ciudadanía de Unifexia
              </h3>
              <p className="text-sm text-ink-muted leading-relaxed">
                Solicitud formal para incorporarse al Padrón Oficial de Ciudadanos del Ducanado Republicano Samaritano Soberano de Unifexia mediante revisión administrativa.
              </p>
              <p className="text-xs text-ink-muted border-t border-hairline pt-2.5 leading-relaxed">
                <strong className="text-ink">Requisitos:</strong> Requiere Cuenta de Unifexia verificada, nombre legal completo solicitado y exposición fundamentada.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onAccessProcedure('/mi-espacio/mis-solicitudes?tipo=citizenship')
              }
              className="rounded-[4px] w-full inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-normal sm:whitespace-nowrap text-center min-h-[44px]"
            >
              <span>Solicitar ciudadanía</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          </article>

          <article className="min-w-0 rounded-[4px] border border-hairline bg-surface p-4 sm:p-7 flex flex-col justify-between gap-5 sm:gap-6 shadow-[0_1px_3px_rgba(9,29,58,0.05)] hover:border-accent/40 transition-all">
            <div className="space-y-3 min-w-0">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="inline-flex h-9 w-9 items-center justify-center rounded-[4px] bg-[#FAF5E8] text-gold shrink-0">
                    <FileText className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-xs uppercase tracking-wider text-accent font-semibold">
                    Rectificación registral
                  </span>
                </div>
                <span className="text-[11px] font-semibold text-green">Disponible</span>
              </div>
              <h3 className="font-serif text-2xl font-semibold text-ink">
                Corrección de Nombre Legal / Identidad
              </h3>
              <p className="text-sm text-ink-muted leading-relaxed">
                Solicitud administrativa controlada para rectificar un nombre legal verificado en su cuenta o en el Padrón Oficial de Ciudadanos.
              </p>
              <p className="text-xs text-ink-muted border-t border-hairline pt-2.5 leading-relaxed">
                <strong className="text-ink">Requisitos:</strong> Requiere Cuenta de Unifexia verificada, nombre legal corregido y documentación de respaldo si corresponde.
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                onAccessProcedure('/mi-espacio/mis-solicitudes?tipo=identity_correction')
              }
              className="rounded-[4px] w-full inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 text-sm font-medium border border-accent/40 bg-accent-soft/60 text-accent hover:bg-accent hover:text-accent-ink transition-colors whitespace-normal sm:whitespace-nowrap text-center min-h-[44px]"
            >
              <span>Solicitar corrección de identidad</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          </article>
        </div>
      </section>

      {/* 3. Contenido informativo configurado o guía predeterminada */}
      {hasCustomSections ? (
        <PublicConfiguredSections
          sections={pageConfig!.sections}
          onNavigate={onNavigate}
        />
      ) : (
        <section className="border-t border-hairline pt-8">
          <div className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-7 space-y-4">
            <h2 className="font-serif text-2xl font-semibold text-ink">
              Cómo funcionan las solicitudes
            </h2>
            <ol className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-ink-muted leading-relaxed">
              {CITIZENSHIP_STEPS.map((step, idx) => (
                <li key={step} className="flex items-start gap-3">
                  <span className="font-mono text-xs font-semibold text-gold tabular-nums pt-0.5 shrink-0">
                    0{idx + 1}.
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
          </div>
        </section>
      )}

      <PublicDownloadableDocsList
        documents={downloadableDocs}
        pageKey="ciudadania"
        subpageKey=""
        onNavigate={onNavigate}
      />
    </div>
  );
}
