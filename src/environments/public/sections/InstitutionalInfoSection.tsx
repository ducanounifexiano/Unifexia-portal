import { ArrowRight, BookOpen, ExternalLink, Landmark, Scale } from 'lucide-react';
import { PublicConfiguredSections } from '../../../components/institutional/PublicConfiguredSections';
import { PublicDownloadableDocsList } from '../../../components/institutional/PublicDownloadableDocsList';
import { PublicLocationModulesBand } from '../../../components/institutional/PublicLocationModulesBand';
import { CoatOfArmsSlot } from '../../../components/layout/CoatOfArmsSlot';
import { PublicPageHeader } from '../../../components/layout/PublicPageHeader';
import {
  normalizeInstitutionalBrandName,
  resolveEffectiveDesignSettings,
} from '../../../lib/portalTheme';
import type {
  DocumentServiceRecord,
  DownloadableDocumentRecord,
  InstitutionalCallRecord,
  PortalConfigRecord,
  PortalPageConfigRecord,
} from '../../../types/portal';

interface InstitutionalInfoSectionProps {
  portalConfig: PortalConfigRecord | null;
  pageConfig?: PortalPageConfigRecord | null;
  calls?: InstitutionalCallRecord[];
  documentServices?: DocumentServiceRecord[];
  downloadableDocs: DownloadableDocumentRecord[];
  onAccessProcedure?: (targetPath: string) => void;
  onNavigate: (path: string) => void;
}

function hasLegacyInstitutionalTerms(text?: string | null): boolean {
  if (!text) return false;
  const normalized = text.toLowerCase();
  return (
    normalized.includes('soberana orden') ||
    normalized.includes('orden ducanes') ||
    normalized.includes('heptaunvirato') ||
    normalized.includes('viducano') ||
    normalized.includes('ducanado soberano') ||
    normalized.includes('configuración y ajustes')
  );
}

export function InstitutionalInfoSection({
  portalConfig,
  pageConfig,
  calls = [],
  documentServices = [],
  downloadableDocs,
  onAccessProcedure,
  onNavigate,
}: InstitutionalInfoSectionProps) {
  const header = pageConfig?.headerConfig;
  const design = resolveEffectiveDesignSettings(portalConfig);
  const hasConstitutionUrl = Boolean(portalConfig?.constitutionUrl?.trim());
  const customSummary =
    portalConfig?.institutionalSummary?.trim() &&
    !hasLegacyInstitutionalTerms(portalConfig.institutionalSummary)
      ? normalizeInstitutionalBrandName(portalConfig.institutionalSummary)
      : null;

  const hasCustomSections = Boolean(
    pageConfig?.replaceDefaultContent && pageConfig.sections.some((s) => s.isVisible),
  );

  return (
    <div className="space-y-12 sm:space-y-14">
      {header?.showHeader !== false && (
        <PublicPageHeader
          sectionIndex={header?.sectionIndex || 'Sección 10'}
          sectionLabel={header?.sectionLabel || 'Identidad y Marco Constitucional'}
          title={header?.title || 'Información Institucional'}
          description={
            header?.description ||
            'Identidad constitucional, ordenamiento vigente de 53 artículos expedido el 7 de noviembre de 2026 y acceso íntegro al texto constitucional del Ducanado Republicano Samaritano Soberano de Unifexia.'
          }
          coverImageUrl={header?.coverImageUrl}
        />
      )}

      {/* 1. Servicios y convocatorias asignadas primero */}
      <PublicLocationModulesBand
        pageKey="informacion-institucional"
        subpageKey=""
        documentServices={documentServices}
        calls={calls}
        includeCategoryFallbacks={false}
        onAccessProcedure={onAccessProcedure}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 min-w-0 space-y-6 sm:space-y-8">
          {hasCustomSections ? (
            <PublicConfiguredSections
              sections={pageConfig!.sections}
              onNavigate={onNavigate}
            />
          ) : (
            <>
              {/* Identidad oficial y diferencia con el portal */}
              <section className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-8 space-y-5 shadow-[0_1px_3px_rgba(11,25,44,0.03)]">
                <div className="flex items-start gap-3">
                  <Landmark className="h-5 w-5 text-accent shrink-0 mt-1" aria-hidden="true" />
                  <div className="space-y-1.5">
                    <h2 className="font-serif text-2xl font-semibold text-ink">
                      Identidad oficial y denominación constitucional
                    </h2>
                    <p className="text-sm text-ink-muted leading-relaxed">
                      La denominación constitucional exacta de la institución es{' '}
                      <strong className="text-ink">
                        {design.institutionalShortWordmark}
                      </strong>
                      . Este sitio digital recibe el nombre oficial de{' '}
                      <strong className="text-ink">{design.portalTitle}</strong> y constituye su sede oficial de consulta pública y gestión autorizada.
                    </p>
                  </div>
                </div>

                {customSummary && (
                  <p className="text-sm sm:text-base text-ink-muted leading-relaxed border-t border-hairline pt-4 whitespace-pre-line">
                    {customSummary}
                  </p>
                )}

                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-t border-hairline pt-4 text-sm">
                  <div className="rounded-[4px] border border-hairline bg-canvas p-4 space-y-1">
                    <dt className="text-xs uppercase tracking-wider text-gold font-semibold">
                      Nombre institucional oficial
                    </dt>
                    <dd className="font-serif text-lg font-semibold text-ink">
                      {design.institutionalShortWordmark}
                    </dd>
                  </div>
                  <div className="rounded-[4px] border border-hairline bg-canvas p-4 space-y-1">
                    <dt className="text-xs uppercase tracking-wider text-gold font-semibold">
                      Denominación del portal
                    </dt>
                    <dd className="font-serif text-lg font-semibold text-ink">
                      {design.portalTitle}
                    </dd>
                  </div>
                </dl>
              </section>

              {/* Simbología cromática nacional */}
              <section className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-8 space-y-4">
                <h2 className="font-serif text-2xl font-semibold text-ink">
                  Significado institucional de los colores nacionales
                </h2>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                  <div className="rounded-[4px] border border-hairline bg-canvas p-4 space-y-1">
                    <dt className="font-semibold text-accent">Azul</dt>
                    <dd className="text-ink-muted">Justicia, ayuda humanitaria y derechos.</dd>
                  </div>
                  <div className="rounded-[4px] border border-hairline bg-canvas p-4 space-y-1">
                    <dt className="font-semibold text-green">Verde</dt>
                    <dd className="text-ink-muted">Proyección y protección ambiental.</dd>
                  </div>
                  <div className="rounded-[4px] border border-hairline bg-canvas p-4 space-y-1">
                    <dt className="font-semibold text-ink">Blanco</dt>
                    <dd className="text-ink-muted">Paz.</dd>
                  </div>
                  <div className="rounded-[4px] border border-gold-border/80 bg-canvas p-4 space-y-1">
                    <dt className="font-semibold text-gold">Oro</dt>
                    <dd className="text-ink-muted">Monarquía y riqueza de corazón.</dd>
                  </div>
                </dl>
              </section>

              {/* Aspiración al reconocimiento internacional */}
              <section className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-8 space-y-3">
                <div className="flex items-start gap-3">
                  <Scale className="h-5 w-5 text-green shrink-0 mt-1" aria-hidden="true" />
                  <div className="space-y-2 min-w-0">
                    <h2 className="font-serif text-2xl font-semibold text-ink">
                      Estatus y aspiración al reconocimiento internacional
                    </h2>
                    <p className="text-sm text-ink-muted leading-relaxed">
                      El <strong className="text-ink">Ducanado Republicano Samaritano Soberano de Unifexia</strong> aspira al reconocimiento internacional y orienta sus relaciones exteriores bajo la Rectoría de Soberanía, Diplomacia y Relaciones. El presente portal hace constar expresamente dicha aspiración sin afirmar ni presentar el reconocimiento internacional como un estatus ya obtenido.
                    </p>
                  </div>
                </div>
              </section>
            </>
          )}

          {/* Constitución como archivo original descargable (permanente) */}
          <section className="rounded-[4px] border border-gold-border bg-surface p-4 sm:p-8 space-y-4">
            <div className="flex items-start gap-3">
              <BookOpen className="h-5 w-5 text-gold shrink-0 mt-1" aria-hidden="true" />
              <div className="space-y-2 min-w-0">
                <h2 className="font-serif text-2xl font-semibold text-ink">
                  {portalConfig?.constitutionTitle?.trim() &&
                  !hasLegacyInstitutionalTerms(portalConfig.constitutionTitle)
                    ? normalizeInstitutionalBrandName(portalConfig.constitutionTitle)
                    : 'Constitución del Ducanado Republicano Samaritano Soberano de Unifexia'}
                </h2>
                <p className="text-xs uppercase tracking-wider text-gold font-semibold">
                  Edición vigente de 53 artículos · Expedida el 7 de noviembre de 2026
                </p>
                <p className="text-sm text-ink-muted leading-relaxed">
                  {portalConfig?.constitutionStatusNote?.trim() &&
                  !hasLegacyInstitutionalTerms(portalConfig.constitutionStatusNote)
                    ? normalizeInstitutionalBrandName(portalConfig.constitutionStatusNote)
                    : 'El texto constitucional se difunde exclusivamente mediante su documento original íntegro. El portal no reescribe, resume ni altera disposición constitucional alguna.'}
                </p>
              </div>
            </div>

            <div className="pt-3 border-t border-hairline">
              {hasConstitutionUrl ? (
                <a
                  href={portalConfig!.constitutionUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-[4px] inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-normal text-center max-w-full min-h-[44px]"
                >
                  <span>Descargar documento constitucional original (PDF)</span>
                  <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
                </a>
              ) : (
                <p className="text-sm font-medium text-ink-muted">
                  Documento constitucional íntegro pendiente de enlace público oficial en esta sección.
                </p>
              )}
            </div>
          </section>
        </div>

        <div className="lg:col-span-4 min-w-0 space-y-6">
          <CoatOfArmsSlot
            src={portalConfig?.coatOfArmsUrl || undefined}
            variant="showcase"
          />

          {design.flagUrl && (
            <section className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-5 space-y-3">
              <p className="text-xs uppercase tracking-widest text-green font-semibold">
                Bandera Oficial
              </p>
              <div className="rounded-[4px] border border-hairline bg-canvas p-3 flex items-center justify-center">
                <img
                  src={design.flagUrl}
                  alt="Bandera Oficial de Unifexia"
                  referrerPolicy="no-referrer"
                  className="max-h-36 w-auto object-contain"
                />
              </div>
            </section>
          )}

          <section className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-6 space-y-4">
            <h3 className="font-serif text-xl font-semibold text-ink">
              Consultas relacionadas
            </h3>
            <div className="flex flex-col gap-3">
              <button
                type="button"
                onClick={() => onNavigate('/ciudadania')}
                className="rounded-[4px] w-full inline-flex items-center justify-between px-4 py-3 text-sm border border-hairline bg-canvas text-ink hover:border-accent/50 hover:bg-surface-muted transition-colors min-h-[44px]"
              >
                <span>Ciudadanía y Documentación</span>
                <ArrowRight className="h-4 w-4 text-accent" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/gobierno')}
                className="rounded-[4px] w-full inline-flex items-center justify-between px-4 py-3 text-sm border border-hairline bg-canvas text-ink hover:border-accent/50 hover:bg-surface-muted transition-colors min-h-[44px]"
              >
                <span>Gobierno y Política</span>
                <ArrowRight className="h-4 w-4 text-accent" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/convocatorias-politicas')}
                className="rounded-[4px] w-full inline-flex items-center justify-between px-4 py-3 text-sm border border-hairline bg-canvas text-ink hover:border-accent/50 hover:bg-surface-muted transition-colors min-h-[44px]"
              >
                <span>Convocatorias Políticas</span>
                <ArrowRight className="h-4 w-4 text-accent" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/leyes')}
                className="rounded-[4px] w-full inline-flex items-center justify-between px-4 py-3 text-sm border border-hairline bg-canvas text-ink hover:border-accent/50 hover:bg-surface-muted transition-colors min-h-[44px]"
              >
                <span>Leyes y Decretos</span>
                <ArrowRight className="h-4 w-4 text-accent" aria-hidden="true" />
              </button>
            </div>
          </section>
        </div>
      </div>

      <PublicDownloadableDocsList
        documents={downloadableDocs}
        pageKey="informacion-institucional"
        subpageKey=""
        onNavigate={onNavigate}
      />
    </div>
  );
}
