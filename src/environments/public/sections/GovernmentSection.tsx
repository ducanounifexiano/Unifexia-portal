import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Compass,
  Landmark,
  Scale,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { PublicConfiguredSections } from '../../../components/institutional/PublicConfiguredSections';
import { PublicDownloadableDocsList } from '../../../components/institutional/PublicDownloadableDocsList';
import { PublicLocationModulesBand } from '../../../components/institutional/PublicLocationModulesBand';
import { PublicPageHeader } from '../../../components/layout/PublicPageHeader';
import { EmptyState } from '../../../components/ui/EmptyState';
import { buildPageLocationKey } from '../../../lib/portalDestinations';
import type {
  AuthorityBodyType,
  AuthorityRecord,
  DocumentServiceRecord,
  DownloadableDocumentRecord,
  InstitutionalCallRecord,
  PortalConfigRecord,
  PortalPageConfigRecord,
  PublicDirectoryEntry,
} from '../../../types/portal';

type GovernmentTabId = 'estructura' | 'directorio' | 'informacion';

interface GovernmentSectionProps {
  portalConfig: PortalConfigRecord | null;
  pageConfigs?: Record<string, PortalPageConfigRecord>;
  authorities: AuthorityRecord[];
  governmentDirectory: PublicDirectoryEntry[];
  anpesjDirectory: PublicDirectoryEntry[];
  calls: InstitutionalCallRecord[];
  documentServices: DocumentServiceRecord[];
  downloadableDocs: DownloadableDocumentRecord[];
  initialTab?: GovernmentTabId;
  onAccessProcedure: (targetPath: string) => void;
  onNavigate: (path: string) => void;
}

const CONSTITUTIONAL_FOUR_POWERS = [
  {
    id: 'power_1',
    officialName: 'Poder Ejecutivo',
    highestOrgan: 'Rectoría Superior Ducanes',
    description:
      'Ejercido bajo la Rectoría Superior Ducanes; comprende al Ducano como Monarca y Jefe de Estado, al Vicepresidente como Jefe de Gobierno y coordinador de la acción ejecutiva de los Rectores, y diez Rectorías especializadas.',
  },
  {
    id: 'power_2',
    officialName: 'Poder Legislativo',
    highestOrgan: 'Congreso Ducanes',
    description: 'Poder constitucional cuyo órgano superior es el Congreso Ducanes.',
  },
  {
    id: 'power_3',
    officialName: 'Poder Judicial',
    highestOrgan: 'Consejo Nacional Judicial',
    description:
      'Poder constitucional cuyo órgano superior es el Consejo Nacional Judicial.',
  },
  {
    id: 'power_4',
    officialName: 'Poder Samaritano',
    highestOrgan: 'Consejo Nacional Superior Samaritano',
    description:
      'Poder constitucional cuyo órgano superior es el Consejo Nacional Superior Samaritano.',
  },
] as const;

const TEN_RECTORIAS = [
  {
    order: '01',
    name: 'Rectoría de Defensa y Seguridad',
    note: 'Ejerce la conducción civil bajo la cual se subordinan las Fuerzas Ducanes.',
    special: false,
  },
  {
    order: '02',
    name: 'Rectoría de Sanidad',
    note: null,
    special: false,
  },
  {
    order: '03',
    name: 'Rectoría de Cultura y Educación',
    note: null,
    special: false,
  },
  {
    order: '04',
    name: 'Rectoría de Economía',
    note: null,
    special: false,
  },
  {
    order: '05',
    name: 'Rectoría de Política, Registro y Democracia',
    note: 'Protección constitucional especial y autonomía funcional (Artículos 46–53).',
    special: true,
  },
  {
    order: '06',
    name: 'Rectoría de Samaritación',
    note: null,
    special: false,
  },
  {
    order: '07',
    name: 'Rectoría de Justicia y Derechos Humanos',
    note: null,
    special: false,
  },
  {
    order: '08',
    name: 'Rectoría de Protección Ambiental',
    note: null,
    special: false,
  },
  {
    order: '09',
    name: 'Rectoría de Soberanía, Diplomacia y Relaciones',
    note: null,
    special: false,
  },
  {
    order: '10',
    name: 'Rectoría de Filosofía, Ética y Religión',
    note: null,
    special: false,
  },
] as const;

const PROTECTED_RECTORIA_INSTITUTIONS = [
  'Secretaría de Registro y Documentación',
  'Consejo Nacional Electoral Ducanés',
  'Consejo del Interior',
  'Secretaría de Política',
] as const;

const BODY_TYPE_LABELS: Record<AuthorityBodyType, string> = {
  anpesj: 'ANPESJ',
  power_1: 'Poder Ejecutivo',
  power_2: 'Poder Legislativo',
  power_3: 'Poder Judicial',
  power_4: 'Poder Samaritano',
  ducano: 'Ducano · Jefatura del Estado',
  vicepresidente: 'Vicepresidente · Jefatura de Gobierno',
  congreso_ducanes: 'Congreso Ducanes · Poder Legislativo',
  consejo_judicial: 'Consejo Nacional Judicial · Poder Judicial',
  consejo_samaritano: 'Consejo Nacional Superior Samaritano · Poder Samaritano',
  rectoria: 'Rectoría del Poder Ejecutivo',
  rectoria_politica_registro_democracia:
    'Rectoría de Política, Registro y Democracia (Art. 46–53)',
  noble_house: 'Representación Nobiliaria',
  clergy_office: 'Representación Eclesiástica',
  military_command: 'Fuerzas Ducanes',
  other_authority: 'Autoridad Institucional',
};

function containsStaleGovTerms(text?: string | null): boolean {
  if (!text) return false;
  const low = text.toLowerCase();
  return (
    low.includes('heptaunvirato') ||
    low.includes('viducano') ||
    low.includes('pendiente de denominación') ||
    low.includes('7 rectores') ||
    low.includes('siete rectores') ||
    low.includes('panel administrativo')
  );
}

function SubpageCustomBanner({
  config,
}: {
  config?: PortalPageConfigRecord | null;
}) {
  if (!config || config.headerConfig.showHeader === false) return null;
  const { title, description, sectionLabel, coverImageUrl } = config.headerConfig;
  if (!title.trim() && !description.trim() && !coverImageUrl.trim()) return null;

  return (
    <div className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-6 space-y-3">
      {coverImageUrl && (
        <div className="overflow-hidden rounded-[3px] border border-hairline">
          <img
            src={coverImageUrl}
            alt={title || 'Portada de subpágina'}
            referrerPolicy="no-referrer"
            className="w-full max-h-56 object-cover"
          />
        </div>
      )}
      {sectionLabel && (
        <p className="text-xs uppercase tracking-widest text-gold font-semibold">
          {sectionLabel}
        </p>
      )}
      {title && (
        <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-ink">
          {title}
        </h2>
      )}
      {description && (
        <p className="text-sm text-ink-muted leading-relaxed max-w-3xl">
          {description}
        </p>
      )}
    </div>
  );
}

export function GovernmentSection({
  portalConfig,
  pageConfigs = {},
  authorities,
  governmentDirectory,
  anpesjDirectory,
  calls,
  documentServices,
  downloadableDocs,
  initialTab = 'estructura',
  onAccessProcedure,
  onNavigate,
}: GovernmentSectionProps) {
  const [activeTab, setActiveTab] = useState<GovernmentTabId>(initialTab);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  const mainPageConfig = pageConfigs[buildPageLocationKey('gobierno', '')] || null;
  const estructuraConfig =
    pageConfigs[buildPageLocationKey('gobierno', 'estructura')] || null;
  const directorioConfig =
    pageConfigs[buildPageLocationKey('gobierno', 'directorio')] || null;
  const informacionConfig =
    pageConfigs[buildPageLocationKey('gobierno', 'informacion')] || null;

  const mainHeader = mainPageConfig?.headerConfig;
  const mainHasCustomSections = Boolean(
    mainPageConfig?.replaceDefaultContent &&
      mainPageConfig.sections.some((s) => s.isVisible),
  );

  const configuredPowersValid =
    portalConfig?.fourPowers &&
    portalConfig.fourPowers.length === 4 &&
    !portalConfig.fourPowers.some(
      (p) =>
        containsStaleGovTerms(p.officialName) || containsStaleGovTerms(p.description),
    );

  const powers = configuredPowersValid
    ? portalConfig!.fourPowers.map((p, idx) => ({
        id: p.id || CONSTITUTIONAL_FOUR_POWERS[idx].id,
        officialName: p.officialName,
        highestOrgan: CONSTITUTIONAL_FOUR_POWERS[idx]?.highestOrgan || '',
        description: p.description,
      }))
    : CONSTITUTIONAL_FOUR_POWERS.map((p) => ({ ...p }));

  const politicalAuthoritiesDirectory = authorities.filter(
    (a) =>
      a.isActive &&
      a.bodyType !== 'noble_house' &&
      a.bodyType !== 'clergy_office' &&
      a.bodyType !== 'military_command',
  );

  const ducanoAuthorities = politicalAuthoritiesDirectory.filter(
    (a) => a.bodyType === 'ducano',
  );
  const vicepresidenteAuthorities = politicalAuthoritiesDirectory.filter(
    (a) => a.bodyType === 'vicepresidente',
  );
  const anpesjAuthorities = politicalAuthoritiesDirectory.filter(
    (a) => a.bodyType === 'anpesj',
  );
  const rectoriaAuthorities = politicalAuthoritiesDirectory.filter(
    (a) =>
      a.bodyType === 'rectoria' ||
      a.bodyType === 'rectoria_politica_registro_democracia',
  );
  const otherPowerAuthorities = politicalAuthoritiesDirectory.filter(
    (a) =>
      a.bodyType === 'congreso_ducanes' ||
      a.bodyType === 'consejo_judicial' ||
      a.bodyType === 'consejo_samaritano' ||
      a.bodyType === 'power_2' ||
      a.bodyType === 'power_3' ||
      a.bodyType === 'power_4',
  );

  const hasDirectoryEntries =
    politicalAuthoritiesDirectory.length > 0 ||
    governmentDirectory.length > 0 ||
    anpesjDirectory.length > 0;

  const customAnpesjSummary =
    portalConfig?.anpesjSummary?.trim() &&
    !containsStaleGovTerms(portalConfig.anpesjSummary)
      ? portalConfig.anpesjSummary.trim()
      : null;

  const customVotingInfo =
    portalConfig?.votingInfo?.trim() && !containsStaleGovTerms(portalConfig.votingInfo)
      ? portalConfig.votingInfo.trim()
      : null;

  const tabs: {
    id: GovernmentTabId;
    label: string;
    subtitle: string;
    icon: typeof Landmark;
  }[] = [
    {
      id: 'estructura',
      label: 'Estructura de Gobierno',
      subtitle: 'Órganos y cuatro poderes',
      icon: Landmark,
    },
    {
      id: 'directorio',
      label: 'Directorio Político',
      subtitle: 'Autoridades y titulares vigentes',
      icon: Users,
    },
    {
      id: 'informacion',
      label: 'Información Política',
      subtitle: 'Organización y vida pública',
      icon: Compass,
    },
  ];

  const estructuraHasCustom = Boolean(
    estructuraConfig?.replaceDefaultContent &&
      estructuraConfig.sections.some((s) => s.isVisible),
  );
  const directorioHasCustom = Boolean(
    directorioConfig?.replaceDefaultContent &&
      directorioConfig.sections.some((s) => s.isVisible),
  );
  const informacionHasCustom = Boolean(
    informacionConfig?.replaceDefaultContent &&
      informacionConfig.sections.some((s) => s.isVisible),
  );

  return (
    <div className="space-y-10 sm:space-y-12">
      {mainHeader?.showHeader !== false && (
        <PublicPageHeader
          sectionIndex={mainHeader?.sectionIndex || 'Sección 05'}
          sectionLabel={
            mainHeader?.sectionLabel || 'Organización Constitucional y Transparencia'
          }
          title={mainHeader?.title || 'Gobierno y Política'}
          description={
            mainHeader?.description ||
            'Consulta estructurada del ordenamiento institucional del Ducanado Republicano Samaritano Soberano de Unifexia conforme a la Constitución vigente de 53 artículos (7 de noviembre de 2026). Seleccione una de las tres áreas para navegar sin sobrecargar la vista.'
          }
          coverImageUrl={mainHeader?.coverImageUrl}
        />
      )}

      {/* 1. Servicios y convocatorias asignadas directamente a la página principal Gobierno y Política */}
      <PublicLocationModulesBand
        pageKey="gobierno"
        subpageKey=""
        documentServices={documentServices}
        calls={calls}
        includeCategoryFallbacks={false}
        onAccessProcedure={onAccessProcedure}
      />

      {mainHasCustomSections && (
        <PublicConfiguredSections
          sections={mainPageConfig!.sections}
          onNavigate={onNavigate}
        />
      )}

      {/* Navegación interna de 3 subpáginas independientes */}
      <div
        role="tablist"
        aria-label="Áreas de Gobierno y Política"
        className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-[4px] border border-hairline bg-surface p-2 shadow-[0_1px_4px_rgba(11,34,66,0.04)]"
      >
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              id={`gov-tab-${tab.id}`}
              aria-selected={isActive}
              aria-controls={`gov-panel-${tab.id}`}
              onClick={() => {
                setActiveTab(tab.id);
                onNavigate(`/gobierno?vista=${tab.id}`);
              }}
              className={`rounded-[3px] px-4 py-3.5 text-left transition-colors flex items-start gap-3.5 min-h-[60px] ${
                isActive
                  ? 'bg-accent text-accent-ink'
                  : 'bg-canvas text-ink hover:bg-surface-muted border border-transparent hover:border-hairline'
              }`}
            >
              <span
                className={`mt-0.5 inline-flex h-8 w-8 items-center justify-center rounded-[3px] shrink-0 ${
                  isActive
                    ? 'bg-white/15 text-gold-trim'
                    : 'bg-accent-soft text-accent'
                }`}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <span className="block font-serif text-lg font-semibold leading-tight">
                  {tab.label}
                </span>
                <span
                  className={`block text-xs mt-0.5 ${
                    isActive ? 'text-slate-200' : 'text-ink-muted'
                  }`}
                >
                  {tab.subtitle}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* SUBPÁGINA 1: ESTRUCTURA DE GOBIERNO */}
      {activeTab === 'estructura' && (
        <div
          role="tabpanel"
          id="gov-panel-estructura"
          aria-labelledby="gov-tab-estructura"
          className="space-y-12 min-w-0"
        >
          {/* Servicios y convocatorias asignadas específicamente a Estructura de Gobierno (siempre primero) */}
          <PublicLocationModulesBand
            pageKey="gobierno"
            subpageKey="estructura"
            documentServices={documentServices}
            calls={calls}
            includeCategoryFallbacks={false}
            onAccessProcedure={onAccessProcedure}
          />

          <SubpageCustomBanner config={estructuraConfig} />

          {estructuraHasCustom ? (
            <PublicConfiguredSections
              sections={estructuraConfig!.sections}
              onNavigate={onNavigate}
            />
          ) : (
            <>
              {/* ANPESJ */}
              <section className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-8 space-y-4 shadow-[0_1px_4px_rgba(11,34,66,0.04)]">
                <div className="space-y-2">
                  <p className="text-xs uppercase tracking-widest text-gold font-semibold">
                    Órgano Superior Constitucional · Por encima y fuera de los cuatro poderes (No es un quinto poder)
                  </p>
                  <h2 className="font-serif text-3xl font-semibold text-ink">
                    ANPESJ — Asamblea Nacional de Política, Economía, Samaritación y Justicia
                  </h2>
                  <p className="text-sm sm:text-base leading-relaxed text-ink-muted max-w-3xl">
                    Órgano rector superior situado por encima y fuera de los cuatro poderes constitucionales, sin constituir un quinto poder. Cuenta con{' '}
                    <strong className="text-ink">9 votos totales</strong> y ejerce autoridad constitucional respecto a la{' '}
                    <strong className="text-ink">remoción de Rectores</strong>.
                  </p>
                  {customAnpesjSummary && (
                    <p className="text-sm leading-relaxed text-ink-muted max-w-3xl pt-1 border-t border-hairline">
                      {customAnpesjSummary}
                    </p>
                  )}
                </div>
              </section>

              {/* Cuatro Poderes Constitucionales */}
              <section className="space-y-6">
                <div className="max-w-3xl space-y-1.5">
                  <h2 className="font-serif text-3xl font-semibold text-ink">
                    Los Cuatro Poderes Constitucionales
                  </h2>
                  <p className="text-sm text-ink-muted">
                    División orgánica de los cuatro poderes constitucionales y sus órganos superiores bajo el marco de ANPESJ.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {powers.map((power, idx) => (
                    <article
                      key={power.id || idx}
                      className="rounded-[4px] border border-hairline bg-surface p-6 space-y-2.5 shadow-[0_1px_3px_rgba(11,25,44,0.03)]"
                    >
                      <p className="font-mono text-xs font-semibold text-gold tabular-nums">
                        Poder 0{idx + 1}
                      </p>
                      <h3 className="font-serif text-2xl font-semibold text-ink">
                        {power.officialName}
                      </h3>
                      {power.highestOrgan && (
                        <p className="text-xs uppercase tracking-wider text-accent font-semibold">
                          Órgano superior: {power.highestOrgan}
                        </p>
                      )}
                      <p className="text-sm text-ink-muted leading-relaxed">
                        {power.description}
                      </p>
                    </article>
                  ))}
                </div>
              </section>

              {/* Poder Ejecutivo: Ducano, Vicepresidente y Diez Rectorías */}
              <section className="space-y-8 border-t border-hairline pt-10">
                <div className="max-w-3xl space-y-1.5">
                  <p className="text-xs uppercase tracking-widest text-gold font-semibold">
                    Poder Ejecutivo · Rectoría Superior Ducanes
                  </p>
                  <h2 className="font-serif text-3xl font-semibold text-ink">
                    Jefatura del Estado, Jefatura de Gobierno y Diez Rectorías
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <article className="rounded-[4px] border border-gold-border/80 bg-surface p-6 space-y-2">
                    <p className="text-xs uppercase tracking-widest text-gold font-semibold">
                      Monarca y Jefe de Estado
                    </p>
                    <h3 className="font-serif text-2xl font-semibold text-ink">Ducano</h3>
                    <p className="text-sm text-ink-muted leading-relaxed">
                      Monarca y Jefe de Estado del Ducanado Republicano Samaritano Soberano de Unifexia.
                    </p>
                  </article>

                  <article className="rounded-[4px] border border-hairline bg-surface p-6 space-y-2">
                    <p className="text-xs uppercase tracking-widest text-accent font-semibold">
                      Jefe de Gobierno y Coordinador Ejecutivo
                    </p>
                    <h3 className="font-serif text-2xl font-semibold text-ink">
                      Vicepresidente
                    </h3>
                    <p className="text-sm text-ink-muted leading-relaxed">
                      Jefe de Gobierno y coordinador de la acción ejecutiva de los Rectores.
                    </p>
                  </article>
                </div>

                <div className="space-y-4">
                  <h3 className="font-serif text-2xl font-semibold text-ink">
                    Las Diez Rectorías del Poder Ejecutivo
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {TEN_RECTORIAS.map((rectoria) => (
                      <article
                        key={rectoria.order}
                        className={`rounded-[4px] border p-5 space-y-1.5 bg-surface ${
                          rectoria.special
                            ? 'border-gold-border bg-[#FFFDF8]'
                            : 'border-hairline'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-mono text-xs font-semibold text-gold tabular-nums">
                            Rectoría {rectoria.order}
                          </span>
                          {rectoria.special && (
                            <span className="text-xs font-semibold text-accent">
                              Artículos 46–53
                            </span>
                          )}
                        </div>
                        <h4 className="font-serif text-lg font-semibold text-ink">
                          {rectoria.name}
                        </h4>
                        {rectoria.note && (
                          <p className="text-xs text-ink-muted leading-relaxed">
                            {rectoria.note}
                          </p>
                        )}
                      </article>
                    ))}
                  </div>
                </div>

                <article className="rounded-[4px] border border-gold-border bg-surface p-4 sm:p-8 space-y-5">
                  <div className="flex items-start gap-3">
                    <ShieldCheck
                      className="h-5 w-5 text-accent shrink-0 mt-1"
                      aria-hidden="true"
                    />
                    <div className="space-y-1.5 min-w-0">
                      <p className="text-xs uppercase tracking-widest text-gold font-semibold">
                        Protección Constitucional Especial y Autonomía Funcional · Artículos 46–53
                      </p>
                      <h3 className="font-serif text-2xl font-semibold text-ink">
                        Rectoría de Política, Registro y Democracia
                      </h3>
                      <p className="text-sm text-ink-muted leading-relaxed max-w-3xl">
                        Goza de protección constitucional especial y autonomía funcional conforme a los Artículos 46 al 53 de la Constitución vigente, integrando cuatro instituciones específicas:
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    {PROTECTED_RECTORIA_INSTITUTIONS.map((inst, index) => (
                      <div
                        key={inst}
                        className="rounded-[4px] border border-hairline bg-canvas px-4 py-3 flex items-center gap-3 text-sm min-w-0"
                      >
                        <span className="font-mono text-xs font-semibold text-gold tabular-nums shrink-0">
                          0{index + 1}
                        </span>
                        <span className="font-medium text-ink break-words">{inst}</span>
                      </div>
                    ))}
                  </div>
                </article>
              </section>
            </>
          )}

          <PublicDownloadableDocsList
            documents={downloadableDocs}
            pageKey="gobierno"
            subpageKey="estructura"
            heading="Documentos Descargables · Estructura de Gobierno"
            onNavigate={onNavigate}
          />
        </div>
      )}

      {/* SUBPÁGINA 2: DIRECTORIO POLÍTICO */}
      {activeTab === 'directorio' && (
        <div
          role="tabpanel"
          id="gov-panel-directorio"
          aria-labelledby="gov-tab-directorio"
          className="space-y-8 min-w-0"
        >
          {/* Servicios y convocatorias asignadas específicamente a Directorio Político */}
          <PublicLocationModulesBand
            pageKey="gobierno"
            subpageKey="directorio"
            documentServices={documentServices}
            calls={calls}
            includeCategoryFallbacks={false}
            onAccessProcedure={onAccessProcedure}
          />

          <SubpageCustomBanner config={directorioConfig} />

          {directorioHasCustom && (
            <PublicConfiguredSections
              sections={directorioConfig!.sections}
              onNavigate={onNavigate}
            />
          )}

          <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 border-b border-hairline pb-4">
            <div className="space-y-1.5 max-w-2xl min-w-0">
              <h2 className="font-serif text-3xl font-semibold text-ink">
                Directorio Político Público
              </h2>
              <p className="text-sm text-ink-muted">
                Relación oficial de titulares, autoridades políticas y representantes institucionales habilitados para consulta ciudadana. Esta sección identifica cargos y titulares publicados; no contiene convocatorias ni postulaciones.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/convocatorias-politicas')}
              className="self-start sm:self-auto text-xs font-semibold text-accent hover:underline inline-flex items-center gap-1.5 whitespace-normal sm:whitespace-nowrap shrink-0"
            >
              <span>Ir a Convocatorias Políticas</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          </div>

          {(ducanoAuthorities.length > 0 ||
            vicepresidenteAuthorities.length > 0 ||
            anpesjAuthorities.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
              <article className="rounded-[4px] border border-gold-border/80 bg-surface p-5 space-y-2">
                <p className="text-xs uppercase tracking-wider text-gold font-semibold">
                  Jefatura del Estado
                </p>
                <h3 className="font-serif text-xl font-semibold text-ink">Ducano</h3>
                {ducanoAuthorities.length === 0 ? (
                  <p className="text-xs text-ink-muted">Sin publicación nominal actual.</p>
                ) : (
                  <ul className="space-y-1 text-sm text-ink">
                    {ducanoAuthorities.map((d) => (
                      <li key={d.authorityId}>
                        <span className="font-medium">
                          {d.holderDisplayName || 'Pendiente de designación'}
                        </span>
                        <span className="block text-xs text-ink-muted">{d.name}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>

              <article className="rounded-[4px] border border-hairline bg-surface p-5 space-y-2">
                <p className="text-xs uppercase tracking-wider text-accent font-semibold">
                  Jefatura de Gobierno
                </p>
                <h3 className="font-serif text-xl font-semibold text-ink">
                  Vicepresidente
                </h3>
                {vicepresidenteAuthorities.length === 0 ? (
                  <p className="text-xs text-ink-muted">Sin publicación nominal actual.</p>
                ) : (
                  <ul className="space-y-1 text-sm text-ink">
                    {vicepresidenteAuthorities.map((v) => (
                      <li key={v.authorityId}>
                        <span className="font-medium">
                          {v.holderDisplayName || 'Pendiente de designación'}
                        </span>
                        <span className="block text-xs text-ink-muted">{v.name}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>

              <article className="rounded-[4px] border border-hairline bg-surface p-5 space-y-2">
                <p className="text-xs uppercase tracking-wider text-gold font-semibold">
                  Órgano Rector Superior
                </p>
                <h3 className="font-serif text-xl font-semibold text-ink">ANPESJ</h3>
                {anpesjAuthorities.length === 0 ? (
                  <p className="text-xs text-ink-muted">Sin publicación nominal actual.</p>
                ) : (
                  <ul className="space-y-1 text-sm text-ink">
                    {anpesjAuthorities.map((a) => (
                      <li key={a.authorityId}>
                        <span className="font-medium">
                          {a.holderDisplayName || 'Pendiente de designación'}
                        </span>
                        <span className="block text-xs text-ink-muted">{a.name}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </div>
          )}

          {!hasDirectoryEntries ? (
            <EmptyState
              title="Sin autoridades o representantes políticos publicados en este momento"
              description="No se muestran titulares ni nombramientos supuestos. Cuando las autoridades competentes autoricen la publicación oficial de designaciones, figurarán en este directorio."
            />
          ) : (
            <div className="w-full max-w-full rounded-[4px] border border-hairline bg-surface overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-hairline bg-surface-muted text-xs uppercase tracking-wider text-ink-muted">
                    <th className="py-3.5 px-4 font-semibold">Cargo / Representación</th>
                    <th className="py-3.5 px-4 font-semibold">Órgano o Poder</th>
                    <th className="py-3.5 px-4 font-semibold">Titular Oficial</th>
                    <th className="py-3.5 px-4 font-semibold">Función / Detalle</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {politicalAuthoritiesDirectory.map((auth) => (
                    <tr key={auth.authorityId} className="hover:bg-surface-muted/50">
                      <td className="py-3.5 px-4 font-medium text-ink">{auth.name}</td>
                      <td className="py-3.5 px-4 text-ink-muted">
                        {BODY_TYPE_LABELS[auth.bodyType] || auth.bodyType}
                      </td>
                      <td className="py-3.5 px-4 text-ink">
                        {auth.holderDisplayName || 'Pendiente de designación'}
                      </td>
                      <td className="py-3.5 px-4 text-ink-muted">
                        {auth.description || '—'}
                      </td>
                    </tr>
                  ))}
                  {anpesjDirectory.map((entry) => (
                    <tr key={entry.entryId} className="hover:bg-surface-muted/50">
                      <td className="py-3.5 px-4 font-medium text-ink">
                        {entry.titleOrPosition}
                      </td>
                      <td className="py-3.5 px-4 text-ink-muted">
                        ANPESJ · {entry.categoryOrRank || entry.structureGroup}
                      </td>
                      <td className="py-3.5 px-4 text-ink">
                        {entry.holderName || 'Pendiente de designación'}
                      </td>
                      <td className="py-3.5 px-4 text-ink-muted">{entry.notes || '—'}</td>
                    </tr>
                  ))}
                  {governmentDirectory.map((entry) => (
                    <tr key={entry.entryId} className="hover:bg-surface-muted/50">
                      <td className="py-3.5 px-4 font-medium text-ink">
                        {entry.titleOrPosition}
                      </td>
                      <td className="py-3.5 px-4 text-ink-muted">
                        {entry.categoryOrRank || entry.structureGroup}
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
          )}

          {(rectoriaAuthorities.length > 0 || otherPowerAuthorities.length > 0) && (
            <p className="text-xs text-ink-muted">
              Total de autoridades políticas activas publicadas:{' '}
              <span className="font-mono font-semibold text-ink tabular-nums">
                {politicalAuthoritiesDirectory.length +
                  anpesjDirectory.length +
                  governmentDirectory.length}
              </span>
            </p>
          )}

          <PublicDownloadableDocsList
            documents={downloadableDocs}
            pageKey="gobierno"
            subpageKey="directorio"
            heading="Documentos Descargables · Directorio Político"
            onNavigate={onNavigate}
          />
        </div>
      )}

      {/* SUBPÁGINA 3: INFORMACIÓN POLÍTICA */}
      {activeTab === 'informacion' && (
        <div
          role="tabpanel"
          id="gov-panel-informacion"
          aria-labelledby="gov-tab-informacion"
          className="space-y-8 min-w-0"
        >
          {/* Servicios y convocatorias asignadas específicamente a Información Política */}
          <PublicLocationModulesBand
            pageKey="gobierno"
            subpageKey="informacion"
            documentServices={documentServices}
            calls={calls}
            includeCategoryFallbacks={false}
            onAccessProcedure={onAccessProcedure}
          />

          <SubpageCustomBanner config={informacionConfig} />

          {informacionHasCustom ? (
            <PublicConfiguredSections
              sections={informacionConfig!.sections}
              onNavigate={onNavigate}
            />
          ) : (
            <>
              <div className="space-y-1.5 max-w-3xl">
                <h2 className="font-serif text-3xl font-semibold text-ink">
                  Información Política y Vida Pública
                </h2>
                <p className="text-sm text-ink-muted">
                  Marco institucional y criterios públicos que rigen la organización política, la autonomía registral y electoral, y la participación ciudadana en Unifexia.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5 sm:gap-6">
                <article className="min-w-0 rounded-[4px] border border-hairline bg-surface p-4 sm:p-7 space-y-3">
                  <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-accent font-semibold">
                    <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Garantía Constitucional · Artículos 46–53</span>
                  </div>
                  <h3 className="font-serif text-2xl font-semibold text-ink">
                    Autonomía Electoral, Registral y Política
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    La Constitución protege de manera especial la autonomía funcional en materia de registro, procesos electorales y vida política institucional a través de los órganos bajo la Rectoría de Política, Registro y Democracia, evitando interferencias indebidas en los padrones y resoluciones públicas.
                  </p>
                </article>

                <article className="min-w-0 rounded-[4px] border border-hairline bg-surface p-4 sm:p-7 space-y-3">
                  <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-green font-semibold">
                    <Scale className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Equilibrio y Control Institucional</span>
                  </div>
                  <h3 className="font-serif text-2xl font-semibold text-ink">
                    Separación de Funciones y Supervisión Civil
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    La conducción política ejecutiva del Vicepresidente y las Rectorías actúa en separación orgánica respecto del Poder Legislativo, Judicial y Samaritano, bajo la supervisión constitucional superior de ANPESJ. Las Fuerzas Ducanes permanecen subordinadas en todo momento a la autoridad civil.
                  </p>
                </article>

                <article className="min-w-0 rounded-[4px] border border-hairline bg-surface p-4 sm:p-7 space-y-3">
                  <div className="flex items-center gap-2 text-xs uppercase tracking-wider text-gold font-semibold">
                    <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Proyección Internacional</span>
                  </div>
                  <h3 className="font-serif text-2xl font-semibold text-ink">
                    Soberanía y Aspiración al Reconocimiento
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    Las relaciones exteriores y diplomáticas se orientan mediante la Rectoría de Soberanía, Diplomacia y Relaciones. El Ducanado Republicano Samaritano Soberano de Unifexia aspira formalmente al reconocimiento internacional conforme al derecho y la práctica diplomática.
                  </p>
                </article>

                <article className="min-w-0 rounded-[4px] border border-hairline bg-surface p-4 sm:p-7 space-y-4">
                  <div className="space-y-2">
                    <p className="text-xs uppercase tracking-wider text-accent font-semibold">
                      Participación y Normativa Vigente
                    </p>
                    <h3 className="font-serif text-2xl font-semibold text-ink">
                      Procesos Públicos y Convocatorias
                    </h3>
                    <p className="text-sm text-ink-muted leading-relaxed">
                      {customVotingInfo ||
                        'Los procesos políticos, convocatorias de participación y disposiciones normativas se publican únicamente a través de las secciones oficiales del portal cuando son autorizados por los órganos competentes.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => onNavigate('/convocatorias-politicas')}
                      className="rounded-[4px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors min-h-[40px]"
                    >
                      <span>Ver Convocatorias Políticas</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/leyes')}
                      className="rounded-[4px] inline-flex items-center gap-2 px-4 py-2.5 text-xs font-medium border border-hairline bg-surface-muted text-ink hover:border-accent/50 hover:bg-surface transition-colors min-h-[40px]"
                    >
                      <span>Consultar Leyes y Decretos</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </article>
              </div>
            </>
          )}

          <PublicDownloadableDocsList
            documents={downloadableDocs}
            pageKey="gobierno"
            subpageKey="informacion"
            heading="Documentos Descargables · Información Política"
            onNavigate={onNavigate}
          />
        </div>
      )}

      <PublicDownloadableDocsList
        documents={downloadableDocs}
        pageKey="gobierno"
        subpageKey=""
        heading="Documentos Descargables · Gobierno y Política"
        onNavigate={onNavigate}
      />
    </div>
  );
}
