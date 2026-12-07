import { es } from '../i18n/es';
import type { PublicSectionId } from '../types/navigation';
import type { TargetLocationEntry } from '../types/portal';

export interface PortalSubpageDestination {
  subpageKey: string;
  label: string;
  path: string;
  description?: string;
}

export interface PortalPageDestination {
  pageKey: Exclude<PublicSectionId, 'verificar'>;
  label: string;
  path: string;
  subpages: PortalSubpageDestination[];
}

export interface PortalConfigurablePage {
  pageKey: PublicSectionId;
  order: string;
  label: string;
  path: string;
  summary: string;
  allowsServicesAndCalls: boolean;
  subpages: PortalSubpageDestination[];
}

const SUBPAGES_BY_SECTION: Partial<
  Record<PublicSectionId, PortalSubpageDestination[]>
> = {
  gobierno: [
    {
      subpageKey: 'estructura',
      label: 'Estructura de Gobierno',
      path: '/gobierno?vista=estructura',
      description: 'Órganos constitucionales y cuatro poderes del Estado.',
    },
    {
      subpageKey: 'directorio',
      label: 'Directorio Político',
      path: '/gobierno?vista=directorio',
      description: 'Autoridades y titulares políticos vigentes.',
    },
    {
      subpageKey: 'informacion',
      label: 'Información Política',
      path: '/gobierno?vista=informacion',
      description: 'Marco político, autonomía registral y vida pública.',
    },
  ],
};

/**
 * Catálogo completo de páginas y subpáginas públicas derivado dinámicamente
 * de la navegación real (`es.navigation.primaryLinks` y `es.publicPortal.sections`).
 */
export const PUBLIC_PORTAL_CONFIGURABLE_PAGES: PortalConfigurablePage[] =
  es.navigation.primaryLinks.map((link) => {
    const pageKey = link.id;
    const sectionMeta = es.publicPortal.sections[pageKey];
    return {
      pageKey,
      order: sectionMeta?.order || '00',
      label: link.label,
      path: link.path,
      summary: sectionMeta?.summary || '',
      allowsServicesAndCalls: pageKey !== 'verificar',
      subpages: SUBPAGES_BY_SECTION[pageKey] || [],
    };
  });

/**
 * Catálogo de destinos públicos para publicación de servicios, convocatorias y descargables
 * (excluye `verificar`, función permanente del Registro y Base de Datos).
 */
export const PUBLIC_PORTAL_DESTINATIONS: PortalPageDestination[] =
  PUBLIC_PORTAL_CONFIGURABLE_PAGES.filter((page) => page.pageKey !== 'verificar').map(
    (page) => ({
      pageKey: page.pageKey as Exclude<PublicSectionId, 'verificar'>,
      label: page.label,
      path: page.path,
      subpages: page.subpages,
    }),
  );

export function buildPageLocationKey(pageKey: string, subpageKey = ''): string {
  const cleanPage = pageKey.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  const cleanSub = subpageKey.trim().replace(/[^a-zA-Z0-9_-]/g, '-');
  return cleanSub ? `${cleanPage}__${cleanSub}` : cleanPage;
}

export function getPortalDestinationByKey(
  pageKey: string,
): PortalPageDestination | undefined {
  return PUBLIC_PORTAL_DESTINATIONS.find((p) => p.pageKey === pageKey);
}

export function getConfigurablePageByKey(
  pageKey: string,
): PortalConfigurablePage | undefined {
  return PUBLIC_PORTAL_CONFIGURABLE_PAGES.find((p) => p.pageKey === pageKey);
}

export function resolveDestinationLabels(
  pageKey: string,
  subpageKey: string,
): {
  pageLabel: string;
  subpageLabel: string;
  fullPath: string;
} {
  const page = getConfigurablePageByKey(pageKey);
  if (!page) {
    return {
      pageLabel: pageKey || 'Portal Público',
      subpageLabel: subpageKey || '',
      fullPath: '/',
    };
  }
  const sub = subpageKey
    ? page.subpages.find((s) => s.subpageKey === subpageKey)
    : undefined;
  return {
    pageLabel: page.label,
    subpageLabel: sub ? sub.label : '',
    fullPath: sub ? sub.path : page.path,
  };
}

/**
 * Verifica coincidencia exacta entre un TargetLocationEntry (usado por Documentación
 * y Convocatorias) y una página o subpágina pública, evitando mezclar subpáginas con
 * la página principal.
 */
export function matchesTargetLocation(
  entry: TargetLocationEntry,
  pageKey: string,
  subpageKey = '',
): boolean {
  if (entry.scope !== 'public_page' && entry.scope !== 'public_section') {
    return false;
  }
  const entryCompositeKey = buildPageLocationKey(
    entry.routeKey,
    entry.subpageKey || '',
  );
  const targetCompositeKey = buildPageLocationKey(pageKey, subpageKey);
  return entryCompositeKey === targetCompositeKey;
}
