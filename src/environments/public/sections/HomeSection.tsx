import { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  ExternalLink,
  FileText,
  FolderCheck,
  Megaphone,
  Newspaper,
  ShieldCheck,
} from 'lucide-react';
import { RichContentRenderer } from '../../../components/editorial/RichContentRenderer';
import { PublicConfiguredSections } from '../../../components/institutional/PublicConfiguredSections';
import { PublicDownloadableDocsList } from '../../../components/institutional/PublicDownloadableDocsList';
import { PublicLocationModulesBand } from '../../../components/institutional/PublicLocationModulesBand';
import { CoatOfArmsSlot } from '../../../components/layout/CoatOfArmsSlot';
import { EmptyState } from '../../../components/ui/EmptyState';
import { useI18n } from '../../../i18n';
import { isCommunicationExpired } from '../../../lib/communicationsLogic';
import { assembleNewspaperFrontpage } from '../../../lib/newspaperLogic';
import { isSafeRichUrl } from '../../../lib/richContent';
import {
  normalizeInstitutionalBrandName,
  resolveEffectiveDesignSettings,
} from '../../../lib/portalTheme';
import type { PublicSectionId } from '../../../types/navigation';
import type {
  DocumentServiceRecord,
  DownloadableDocumentRecord,
  InstitutionalCallRecord,
  NewsArticleRecord,
  NewspaperFrontpageConfig,
  OfficialCommunicationRecord,
  PortalConfigRecord,
  PortalPageConfigRecord,
} from '../../../types/portal';

interface HomeSectionProps {
  portalConfig: PortalConfigRecord | null;
  pageConfig?: PortalPageConfigRecord | null;
  recentNews: NewsArticleRecord[];
  newspaperFrontpage?: NewspaperFrontpageConfig | null;
  recentCommunications: OfficialCommunicationRecord[];
  calls: InstitutionalCallRecord[];
  documentServices: DocumentServiceRecord[];
  downloadableDocs: DownloadableDocumentRecord[];
  onNavigate: (path: string) => void;
  onAccessProcedure: (targetPath: string) => void;
}

const PUBLIC_DIRECTORY_IDS: PublicSectionId[] = [
  'ciudadania',
  'nobleza',
  'clero',
  'gobierno',
  'convocatorias-politicas',
  'leyes',
  'fuerzas-ducanes',
  'periodico',
  'informacion-institucional',
];

const CALL_CATEGORY_LABELS: Record<InstitutionalCallRecord['category'], string> = {
  citizenship: 'Ciudadanía',
  nobility: 'Nobleza',
  clergy: 'Clero',
  government: 'Convocatorias Políticas',
  ducanes_forces: 'Fuerzas Ducanes',
  administrative: 'Institucional General',
};

function hasLegacyInstitutionalTerms(text?: string | null): boolean {
  if (!text) return false;
  const low = text.toLowerCase();
  return (
    low.includes('soberana orden') ||
    low.includes('orden ducanes') ||
    low.includes('heptaunvirato') ||
    low.includes('viducano') ||
    low.includes('ducanado soberano')
  );
}

export function HomeSection({
  portalConfig,
  pageConfig,
  recentNews,
  newspaperFrontpage = null,
  recentCommunications,
  calls,
  documentServices,
  downloadableDocs,
  onNavigate,
  onAccessProcedure,
}: HomeSectionProps) {
  const { t } = useI18n();
  const [expandedCommId, setExpandedCommId] = useState<string | null>(null);
  const design = resolveEffectiveDesignSettings(portalConfig);
  const frontpage = assembleNewspaperFrontpage({
    publishedArticles: recentNews,
    config: newspaperFrontpage,
  });
  const homeNewsItems = [
    ...(frontpage.leadStory ? [frontpage.leadStory] : []),
    ...frontpage.featuredStories,
    ...frontpage.recentStories,
  ].slice(0, 4);

  const openCalls = calls.filter(
    (c) => c.status === 'open' || c.status === 'published',
  );
  const heroSummary =
    normalizeInstitutionalBrandName(pageConfig?.headerConfig?.description) ||
    (portalConfig?.institutionalSummary?.trim() &&
    !hasLegacyInstitutionalTerms(portalConfig.institutionalSummary)
      ? normalizeInstitutionalBrandName(portalConfig.institutionalSummary)
      : t.publicPortal.heroDescription);

  const heroTitle =
    normalizeInstitutionalBrandName(pageConfig?.headerConfig?.title) ||
    design.portalTitle ||
    t.publicPortal.heroTitle;

  const heroEyebrow =
    normalizeInstitutionalBrandName(pageConfig?.headerConfig?.sectionLabel) ||
    design.institutionalShortWordmark ||
    t.publicPortal.heroEyebrow;

  const heroCoverUrl = pageConfig?.headerConfig?.coverImageUrl?.trim() || '';

  const homeDocService =
    documentServices.find((d) =>
      d.locations?.some((l) => l.routeKey === 'inicio'),
    ) || documentServices[0];

  const docTargetPath = homeDocService
    ? `/mi-espacio/mis-solicitudes?tipo=documentation&docServiceId=${encodeURIComponent(homeDocService.serviceId)}`
    : '/mi-espacio/mis-solicitudes?tipo=documentation';
  const citizenshipTargetPath = '/mi-espacio/mis-solicitudes?tipo=citizenship';

  const docSuspended = homeDocService?.status === 'disabled';
  const hasCustomSections = Boolean(
    pageConfig?.replaceDefaultContent &&
      pageConfig.sections.some((sec) => sec.isVisible),
  );

  return (
    <div className="space-y-14 sm:space-y-16">
      {/* Portada soberana azul predominante con blanco nítido y acentos oro/verde */}
      {pageConfig?.headerConfig?.showHeader !== false && (
        <section className="rounded-[4px] bg-sovereign-blue text-white border border-royal shadow-[0_12px_36px_rgba(9,29,58,0.16)] overflow-hidden relative">
          {heroCoverUrl && (
            <>
              <img
                src={heroCoverUrl}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                className="absolute inset-0 h-full w-full object-cover opacity-20 pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="absolute inset-0 bg-gradient-to-r from-navy-deep/90 via-navy-deep/80 to-royal/70 pointer-events-none"
              />
            </>
          )}
          <div className="relative z-10 px-4 py-7 sm:px-10 sm:py-12 lg:px-12 lg:py-14">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
              <div className="lg:col-span-8 min-w-0 space-y-5">
                <div className="flex items-center gap-3">
                  <span className="h-[2px] w-7 bg-gold-trim shrink-0" aria-hidden="true" />
                  <p className="text-xs uppercase tracking-[0.16em] sm:tracking-[0.18em] text-gold-trim font-semibold">
                    {heroEyebrow}
                  </p>
                </div>
                <h1 className="font-serif text-[2rem] sm:text-5xl lg:text-[3.45rem] font-semibold tracking-tight text-white leading-[1.08] break-words">
                  {heroTitle}
                </h1>
                <p className="text-[15px] sm:text-[17px] leading-relaxed text-slate-200 max-w-2xl">
                  {heroSummary}
                </p>

                <div className="pt-3 flex flex-wrap items-center gap-3 sm:gap-3.5">
                  {!docSuspended && (
                    <button
                      type="button"
                      onClick={() => onAccessProcedure(docTargetPath)}
                      className="rounded-[4px] inline-flex items-center justify-center gap-2 px-4 sm:px-6 py-3 text-sm font-semibold bg-white text-navy-deep hover:bg-accent-soft transition-colors whitespace-normal sm:whitespace-nowrap text-center max-w-full min-h-[44px]"
                    >
                      <span>Solicitar Documentación Oficial</span>
                      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onNavigate('/ciudadania')}
                    className="rounded-[4px] inline-flex items-center justify-center px-4 sm:px-6 py-3 text-sm font-medium border border-white/30 bg-white/10 text-white hover:bg-white/20 transition-colors whitespace-normal sm:whitespace-nowrap text-center max-w-full min-h-[44px]"
                  >
                    {t.publicPortal.heroPrimaryCta}
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/convocatorias-politicas')}
                    className="inline-flex items-center px-2 py-2.5 text-sm font-semibold text-gold-trim hover:text-white transition-colors whitespace-normal sm:whitespace-nowrap min-h-[44px]"
                  >
                    Convocatorias Políticas
                  </button>
                </div>

                {design.flagUrl && (
                  <div className="pt-2 flex items-center gap-3">
                    <img
                      src={design.flagUrl}
                      alt="Bandera Oficial de Unifexia"
                      referrerPolicy="no-referrer"
                      className="h-9 w-auto rounded-[2px] border border-white/25 object-contain bg-white/5"
                    />
                    <span className="text-xs text-slate-200">
                      Bandera Oficial del Ducanado Republicano Samaritano Soberano de Unifexia
                    </span>
                  </div>
                )}
              </div>

              <div className="lg:col-span-4 min-w-0">
                <CoatOfArmsSlot
                  src={portalConfig?.coatOfArmsUrl || undefined}
                  variant="showcase"
                />
              </div>
            </div>
          </div>
          <div className="relative z-10 h-1 flex">
            <div className="flex-1 bg-gold-trim/80" />
            <div className="w-28 bg-green" />
          </div>
        </section>
      )}

      {/* 1. PRIORIDAD AUTOMÁTICA: Servicios y Convocatorias asignadas directamente a Inicio */}
      <PublicLocationModulesBand
        pageKey="inicio"
        subpageKey=""
        documentServices={documentServices}
        calls={calls}
        includeCategoryFallbacks={false}
        onAccessProcedure={onAccessProcedure}
      />

      {/* 2. Contenido informativo configurado desde Ajustes o bloques institucionales base */}
      {hasCustomSections ? (
        <PublicConfiguredSections
          sections={pageConfig!.sections}
          onNavigate={onNavigate}
        />
      ) : (
        <>
          {/* Servicios Institucionales */}
          <section className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-hairline pb-4">
              <div className="space-y-1.5">
                <p className="text-xs uppercase tracking-widest text-gold font-semibold">
                  Atención y Trámites Oficiales
                </p>
                <h2 className="font-serif text-3xl font-semibold text-ink">
                  Servicios Institucionales
                </h2>
              </div>
              <p className="text-sm text-ink-muted max-w-md">
                Gestiones documentales, trámites ciudadanos y consulta normativa del Ducanado Republicano Samaritano Soberano de Unifexia.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
              <article className="min-w-0 rounded-[4px] border border-hairline border-t-[3px] border-t-accent bg-surface p-4 sm:p-7 flex flex-col justify-between gap-5 sm:gap-6 shadow-[0_1px_3px_rgba(9,29,58,0.05)] hover:border-accent/60 hover:shadow-[0_6px_18px_rgba(19,59,116,0.08)] transition-all">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-[4px] bg-accent-soft text-accent shrink-0">
                        <FileText className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="text-xs uppercase tracking-wider text-accent font-semibold">
                        Servicio documental principal
                      </span>
                    </div>
                    {docSuspended && (
                      <span className="text-[11px] font-semibold text-danger">
                        Suspendido temporalmente
                      </span>
                    )}
                  </div>
                  <h3 className="font-serif text-2xl font-semibold text-ink">
                    {homeDocService?.name || 'Solicitar Documentación Oficial'}
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    {homeDocService?.shortDescription ||
                      'Presentación directa de solicitudes de certificados, constancias y credenciales oficiales vinculadas a su expediente en Mi Espacio.'}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={docSuspended}
                  onClick={() => onAccessProcedure(docTargetPath)}
                  className="rounded-[4px] self-start inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-normal sm:whitespace-nowrap text-center max-w-full min-h-[44px] disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <span>
                    {docSuspended
                      ? 'Servicio suspendido temporalmente'
                      : homeDocService?.ctaLabel || 'Iniciar solicitud documental'}
                  </span>
                  {!docSuspended && <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />}
                </button>
              </article>

              <article className="min-w-0 rounded-[4px] border border-hairline border-t-[3px] border-t-green bg-surface p-4 sm:p-7 flex flex-col justify-between gap-5 sm:gap-6 shadow-[0_1px_3px_rgba(9,29,58,0.05)] hover:border-green/50 hover:shadow-[0_6px_18px_rgba(22,91,61,0.07)] transition-all">
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-[4px] bg-green-soft text-green shrink-0">
                        <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="text-xs uppercase tracking-wider text-green font-semibold">
                        Ciudadanía y trámites
                      </span>
                    </div>
                  </div>
                  <h3 className="font-serif text-2xl font-semibold text-ink">
                    Ciudadanía y Documentación
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    Consulte todos los servicios documentales, correcciones de nombre legal, descargas personales y el trámite formal de ciudadanía.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('/ciudadania')}
                    className="rounded-[4px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 text-sm font-medium border border-hairline bg-surface-muted text-ink hover:border-accent/50 hover:bg-surface transition-colors whitespace-normal sm:whitespace-nowrap text-center max-w-full min-h-[44px]"
                  >
                    <span>Ver servicios ciudadanos</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onAccessProcedure(citizenshipTargetPath)}
                    className="text-sm font-semibold text-accent hover:underline whitespace-normal sm:whitespace-nowrap px-1 py-2"
                  >
                    Solicitar ciudadanía
                  </button>
                </div>
              </article>

              <article className="min-w-0 rounded-[4px] border border-hairline bg-surface p-4 sm:p-7 flex flex-col justify-between gap-5 sm:gap-6 shadow-[0_1px_3px_rgba(11,25,44,0.04)] hover:border-accent/40 transition-all">
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-[4px] bg-accent-soft text-accent shrink-0">
                      <FolderCheck className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="text-xs uppercase tracking-wider text-gold font-semibold">
                      Expediente y descargas
                    </span>
                  </div>
                  <h3 className="font-serif text-2xl font-semibold text-ink">
                    Mis Documentos y Acceso Autorizado
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    Acceda a sus credenciales emitidas, documentos descargables y documentación reservada habilitada conforme a su nivel institucional.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onAccessProcedure('/mi-espacio/mis-documentos')}
                  className="rounded-[4px] self-start inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 text-sm font-medium border border-hairline bg-surface-muted text-ink hover:border-accent/50 hover:bg-surface transition-colors whitespace-normal sm:whitespace-nowrap text-center max-w-full min-h-[44px]"
                >
                  <span>Consultar Mis Documentos</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </article>

              <article className="min-w-0 rounded-[4px] border border-hairline bg-surface p-4 sm:p-7 flex flex-col justify-between gap-5 sm:gap-6 shadow-[0_1px_3px_rgba(11,25,44,0.04)] hover:border-gold-border transition-all">
                <div className="space-y-3">
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-[4px] bg-[#FAF5E8] text-gold shrink-0">
                      <BookOpen className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="text-xs uppercase tracking-wider text-gold font-semibold">
                      Normativa e instituciones
                    </span>
                  </div>
                  <h3 className="font-serif text-2xl font-semibold text-ink">
                    Leyes, Decretos y Gobierno
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    Archivo oficial de leyes y decretos promulgados, junto con la estructura constitucional, directorio político e información institucional.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={() => onNavigate('/leyes')}
                    className="rounded-[4px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 text-sm font-medium border border-hairline bg-surface-muted text-ink hover:border-accent/50 hover:bg-surface transition-colors whitespace-normal sm:whitespace-nowrap text-center max-w-full min-h-[44px]"
                  >
                    <span>Leyes y Decretos</span>
                    <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/gobierno')}
                    className="text-sm font-semibold text-accent hover:underline whitespace-normal sm:whitespace-nowrap px-1 py-2"
                  >
                    Gobierno y Política
                  </button>
                </div>
              </article>
            </div>
          </section>

          {/* Directorio de secciones del Portal Público */}
          <section className="border-t border-hairline pt-12 space-y-6">
            <div className="max-w-2xl">
              <h2 className="font-serif text-3xl font-semibold text-ink">
                {t.publicPortal.sectionsDirectoryHeading}
              </h2>
              <p className="mt-2 text-sm sm:text-base text-ink-muted">
                {t.publicPortal.sectionsDirectoryLead}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {PUBLIC_DIRECTORY_IDS.map((id) => {
                const section = t.publicPortal.sections[id];
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onNavigate(section.path)}
                    className="rounded-[4px] text-left border border-hairline bg-surface p-5 hover:border-accent/50 hover:bg-surface-muted/50 transition-colors flex items-start justify-between gap-4"
                  >
                    <div className="flex items-start gap-3.5 min-w-0">
                      <span className="font-mono text-xs font-semibold text-gold tabular-nums pt-1 shrink-0">
                        {section.order}
                      </span>
                      <div className="min-w-0">
                        <h3 className="font-serif text-xl font-semibold text-ink">
                          {section.title}
                        </h3>
                        <p className="text-sm text-ink-muted mt-1 leading-relaxed">
                          {section.summary}
                        </p>
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-accent shrink-0 mt-1" aria-hidden="true" />
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-ink-muted flex flex-wrap items-center gap-2 pt-2">
              <span>¿Necesita comprobar la validez de un folio emitido?</span>
              <button
                type="button"
                onClick={() => onNavigate('/verificar')}
                className="font-semibold text-accent hover:underline inline-flex items-center gap-1"
              >
                <span>Verificación Documental</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </button>
            </p>
          </section>
        </>
      )}

      {/* Convocatorias Oficiales Abiertas */}
      <section className="space-y-6 border-t border-hairline pt-12">
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-hairline pb-4">
          <div className="space-y-1.5">
            <p className="text-xs uppercase tracking-widest text-green font-semibold">
              Oportunidades Institucionales Vigentes
            </p>
            <h2 className="font-serif text-3xl font-semibold text-ink">
              Convocatorias Oficiales Abiertas
            </h2>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={() => onNavigate('/convocatorias-politicas')}
              className="text-xs font-semibold text-accent hover:underline whitespace-normal sm:whitespace-nowrap inline-flex items-center gap-1"
            >
              <span>Ver Convocatorias Políticas</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>
        </div>

        {openCalls.length === 0 ? (
          <EmptyState
            title="Sin convocatorias oficiales abiertas actualmente"
            description="Cuando se publiquen nuevas convocatorias de ciudadanía, políticas, nobleza, clero o Fuerzas Ducanes, aparecerán aquí."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
            {openCalls.slice(0, 4).map((call) => (
              <article
                key={call.callId}
                className="min-w-0 rounded-[4px] border border-hairline bg-surface p-4 sm:p-6 flex flex-col justify-between gap-5 shadow-[0_1px_3px_rgba(11,25,44,0.03)] hover:border-green/50 transition-colors"
              >
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                    <span className="font-semibold text-green">Convocatoria abierta</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-medium text-ink">
                      {CALL_CATEGORY_LABELS[call.category] || 'Institucional'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      Cierre: {call.closeDate || 'Vigente'}
                    </span>
                  </div>
                  <h3 className="font-serif text-2xl font-semibold text-ink">
                    {call.title}
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed line-clamp-3">
                    {call.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onAccessProcedure(
                      `/mi-espacio/mis-solicitudes?tipo=call_submission&callId=${encodeURIComponent(call.callId)}`,
                    )
                  }
                  className="rounded-[4px] self-start inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-normal sm:whitespace-nowrap text-center max-w-full min-h-[44px]"
                >
                  <span>Postular en convocatoria</span>
                  <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </button>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Comunicados Oficiales + Periódico Institucional (Módulos estrictamente independientes) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 border-t border-hairline pt-12">
        <div className="lg:col-span-5 min-w-0 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-ink flex items-center gap-2.5">
              <Megaphone className="h-5 w-5 text-gold shrink-0" aria-hidden="true" />
              <span>Comunicados Oficiales</span>
            </h2>
          </div>

          {recentCommunications.length === 0 ? (
            <EmptyState
              title="Sin comunicados públicos publicados"
              description="Los comunicados oficiales promulgados para consulta pública aparecerán automáticamente en este espacio."
            />
          ) : (
            <div className="rounded-[4px] border border-hairline bg-surface divide-y divide-hairline">
              {recentCommunications.slice(0, 5).map((comm) => {
                const isExpanded = expandedCommId === comm.commId;
                const expired = isCommunicationExpired(comm);
                return (
                  <article key={comm.commId} className="p-4 sm:p-6 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <span className="font-mono font-semibold text-gold tabular-nums">
                        {comm.referenceCode}
                      </span>
                      {comm.communicationTypeName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-ink">
                            {comm.communicationTypeName}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {comm.publishedAt || 'Fecha oficial'}
                      </span>
                      {expired && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-danger font-semibold">Vencido</span>
                        </>
                      )}
                    </div>
                    <p className="text-xs text-ink-muted">
                      Emite: <strong className="text-ink">{comm.issuingAuthority}</strong>
                    </p>
                    <h3 className="font-serif text-xl font-semibold text-ink">
                      {comm.title}
                    </h3>
                    {isExpanded ? (
                      <div className="space-y-4 pt-2">
                        {comm.letterheadImageUrl && isSafeRichUrl(comm.letterheadImageUrl) && (
                          <img
                            src={comm.letterheadImageUrl}
                            alt={`Membrete de ${comm.issuingAuthority}`}
                            referrerPolicy="no-referrer"
                            className="max-h-24 object-contain border border-hairline bg-canvas p-2"
                          />
                        )}
                        <RichContentRenderer
                          blocks={comm.contentBlocks}
                          fallbackText={comm.body}
                          variant="administrative"
                        />
                        {((comm.attachments && comm.attachments.length > 0) ||
                          (comm.externalLinks && comm.externalLinks.length > 0)) && (
                          <div className="border-t border-hairline pt-3 flex flex-wrap gap-3 text-xs">
                            {(comm.attachments || []).map(
                              (att) =>
                                isSafeRichUrl(att.url) && (
                                  <a
                                    key={att.id}
                                    href={att.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 text-accent font-semibold hover:underline"
                                  >
                                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>{att.title}</span>
                                  </a>
                                ),
                            )}
                            {(comm.externalLinks || []).map(
                              (lnk) =>
                                isSafeRichUrl(lnk.url) && (
                                  <a
                                    key={lnk.id}
                                    href={lnk.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1.5 text-accent font-semibold hover:underline"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>{lnk.label}</span>
                                  </a>
                                ),
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-sm text-ink-muted leading-relaxed line-clamp-3">
                        {comm.body}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCommId(isExpanded ? null : comm.commId)
                      }
                      className="text-xs font-semibold text-accent hover:underline"
                    >
                      {isExpanded ? 'Contraer comunicado' : 'Leer comunicado íntegro'}
                    </button>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 min-w-0 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-ink flex items-center gap-2.5">
              <Newspaper className="h-5 w-5 text-accent shrink-0" aria-hidden="true" />
              <span>Publicaciones Recientes</span>
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('/periodico')}
              className="text-xs font-semibold text-accent hover:underline whitespace-normal sm:whitespace-nowrap"
            >
              Periódico Institucional
            </button>
          </div>

          {homeNewsItems.length === 0 ? (
            <EmptyState
              title="Sin artículos publicados todavía"
              description="Las publicaciones aprobadas para el Periódico Institucional se mostrarán aquí para lectura pública sin necesidad de cuenta."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 sm:gap-6">
              {homeNewsItems.map((article) => (
                <article
                  key={article.articleId}
                  className="min-w-0 rounded-[4px] border border-hairline bg-surface flex flex-col justify-between p-4 sm:p-6 space-y-4 hover:border-accent/40 transition-colors"
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      <span className="font-semibold text-gold">
                        {article.sectionName || article.category}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {article.publishedAt || 'Edición vigente'}
                      </span>
                    </div>
                    <h3 className="font-serif text-xl font-semibold text-ink leading-snug">
                      {article.headline}
                    </h3>
                    {(article.leadSummary || article.subtitle) && (
                      <p className="text-sm text-ink-muted line-clamp-2 leading-relaxed">
                        {article.leadSummary || article.subtitle}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onNavigate(`/periodico?articulo=${encodeURIComponent(article.articleId)}`)
                    }
                    className="text-xs font-semibold text-accent inline-flex items-center gap-1.5 hover:underline self-start"
                  >
                    <span>Leer publicación</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </article>
              ))}
            </div>
          )}
        </div>
      </section>

      <PublicDownloadableDocsList
        documents={downloadableDocs}
        pageKey="inicio"
        subpageKey=""
        onNavigate={onNavigate}
      />
    </div>
  );
}
