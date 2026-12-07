import type {
  PortalConfigRecord,
  PortalDesignSettings,
  PortalPageConfigRecord,
  PortalThemeColors,
} from '../types/portal';

export const DEFAULT_PORTAL_THEME_COLORS: PortalThemeColors = {
  canvas: '#f4f7fb',
  surface: '#ffffff',
  surfaceMuted: '#edf2f8',
  border: '#d5dfec',
  ink: '#0b1c33',
  inkMuted: '#465870',
  navyDeep: '#091d3a',
  royal: '#0f3163',
  accent: '#133b74',
  green: '#165b3d',
  gold: '#8a6719',
  goldTrim: '#c6a24c',
};

export const DEFAULT_PORTAL_DESIGN_SETTINGS: PortalDesignSettings = {
  portalTitle: 'Portal Institucional Oficial de Unifexia',
  institutionalShortWordmark: 'Ducanado Republicano Samaritano Soberano de Unifexia',
  portalSubtitle: 'Ducanado Republicano Samaritano Soberano de Unifexia',
  logoUrl: '',
  flagUrl: '',
  footerNotice:
    'Sede digital oficial para trámites documentales, consultas normativas, transparencia institucional y servicios ciudadanos.',
  themeColors: { ...DEFAULT_PORTAL_THEME_COLORS },
  sharedAssets: [],
};

const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function normalizeHexColor(value: string | undefined, fallback: string): string {
  if (!value) return fallback;
  const trimmed = value.trim();
  return HEX_COLOR_PATTERN.test(trimmed) ? trimmed.toLowerCase() : fallback;
}

function mixHexColors(hexA: string, hexB: string, weightB: number): string {
  const cleanA = normalizeHexColor(hexA, '#133b74').slice(1);
  const cleanB = normalizeHexColor(hexB, '#ffffff').slice(1);
  const rA = parseInt(cleanA.slice(0, 2), 16);
  const gA = parseInt(cleanA.slice(2, 4), 16);
  const bA = parseInt(cleanA.slice(4, 6), 16);
  const rB = parseInt(cleanB.slice(0, 2), 16);
  const gB = parseInt(cleanB.slice(2, 4), 16);
  const bB = parseInt(cleanB.slice(4, 6), 16);

  const wA = 1 - weightB;
  const r = Math.round(rA * wA + rB * weightB)
    .toString(16)
    .padStart(2, '0');
  const g = Math.round(gA * wA + gB * weightB)
    .toString(16)
    .padStart(2, '0');
  const b = Math.round(bA * wA + bB * weightB)
    .toString(16)
    .padStart(2, '0');
  return `#${r}${g}${b}`;
}

export function normalizeInstitutionalBrandName(value?: string): string {
  const trimmed = value?.trim() || '';
  if (!trimmed) return '';
  return trimmed
    .replace(
      /de la\s+(?:Orden Ducanes Soberana|Soberana Orden Ducanes|Orden Soberana Ducanes)(?:\s*(?:de\s+)?Unifexia)?/gi,
      'del Ducanado Republicano Samaritano Soberano de Unifexia',
    )
    .replace(
      /la\s+(?:Orden Ducanes Soberana|Soberana Orden Ducanes|Orden Soberana Ducanes)(?:\s*(?:de\s+)?Unifexia)?/gi,
      'el Ducanado Republicano Samaritano Soberano de Unifexia',
    )
    .replace(
      /(?:Orden Ducanes Soberana|Soberana Orden Ducanes|Orden Soberana Ducanes|Ducanado Soberano|Ducanado Republicano Samaritano(?!\s+Soberano))(?:\s*(?:de\s+)?Unifexia)?/gi,
      'Ducanado Republicano Samaritano Soberano de Unifexia',
    );
}

export function normalizePortalConfigBrand(
  cfg: PortalConfigRecord | null,
): PortalConfigRecord | null {
  if (!cfg) return null;
  return {
    ...cfg,
    institutionalSummary: normalizeInstitutionalBrandName(cfg.institutionalSummary),
    constitutionTitle: normalizeInstitutionalBrandName(cfg.constitutionTitle),
    constitutionStatusNote: normalizeInstitutionalBrandName(cfg.constitutionStatusNote),
    anpesjSummary: normalizeInstitutionalBrandName(cfg.anpesjSummary),
    votingInfo: normalizeInstitutionalBrandName(cfg.votingInfo),
    designSettings: cfg.designSettings
      ? {
          ...cfg.designSettings,
          portalTitle: normalizeInstitutionalBrandName(cfg.designSettings.portalTitle),
          institutionalShortWordmark: normalizeInstitutionalBrandName(
            cfg.designSettings.institutionalShortWordmark,
          ),
          portalSubtitle: normalizeInstitutionalBrandName(cfg.designSettings.portalSubtitle),
          footerNotice: normalizeInstitutionalBrandName(cfg.designSettings.footerNotice),
        }
      : cfg.designSettings,
  };
}

export function normalizePortalPageConfigBrand(
  pageCfg: PortalPageConfigRecord,
): PortalPageConfigRecord {
  return {
    ...pageCfg,
    ...(pageCfg.headerConfig
      ? {
          headerConfig: {
            ...pageCfg.headerConfig,
            sectionLabel: normalizeInstitutionalBrandName(pageCfg.headerConfig.sectionLabel),
            title: normalizeInstitutionalBrandName(pageCfg.headerConfig.title),
            description: normalizeInstitutionalBrandName(pageCfg.headerConfig.description),
          },
        }
      : {}),
    ...(Array.isArray(pageCfg.sections)
      ? {
          sections: pageCfg.sections.map((sec) => ({
            ...sec,
            eyebrow: normalizeInstitutionalBrandName(sec.eyebrow),
            title: normalizeInstitutionalBrandName(sec.title),
            subtitle: normalizeInstitutionalBrandName(sec.subtitle),
            body: normalizeInstitutionalBrandName(sec.body),
            imageAlt: normalizeInstitutionalBrandName(sec.imageAlt),
            imageCaption: normalizeInstitutionalBrandName(sec.imageCaption),
            items: Array.isArray(sec.items)
              ? sec.items.map((it) => ({
                  ...it,
                  title: normalizeInstitutionalBrandName(it.title),
                  subtitle: normalizeInstitutionalBrandName(it.subtitle),
                  badge: normalizeInstitutionalBrandName(it.badge),
                  description: normalizeInstitutionalBrandName(it.description),
                  linkLabel: normalizeInstitutionalBrandName(it.linkLabel),
                  meta: normalizeInstitutionalBrandName(it.meta),
                }))
              : sec.items,
            links: Array.isArray(sec.links)
              ? sec.links.map((lnk) => ({
                  ...lnk,
                  label: normalizeInstitutionalBrandName(lnk.label),
                }))
              : sec.links,
          })),
        }
      : {}),
  };
}

export function resolveEffectiveDesignSettings(
  cfg?: PortalConfigRecord | null,
): PortalDesignSettings {
  const raw = cfg?.designSettings;
  const rawColors = raw?.themeColors;
  return {
    portalTitle:
      normalizeInstitutionalBrandName(raw?.portalTitle) ||
      DEFAULT_PORTAL_DESIGN_SETTINGS.portalTitle,
    institutionalShortWordmark:
      normalizeInstitutionalBrandName(raw?.institutionalShortWordmark) ||
      DEFAULT_PORTAL_DESIGN_SETTINGS.institutionalShortWordmark,
    portalSubtitle:
      normalizeInstitutionalBrandName(raw?.portalSubtitle) ||
      DEFAULT_PORTAL_DESIGN_SETTINGS.portalSubtitle,
    logoUrl: raw?.logoUrl?.trim() || '',
    flagUrl: raw?.flagUrl?.trim() || '',
    footerNotice:
      normalizeInstitutionalBrandName(raw?.footerNotice) ||
      DEFAULT_PORTAL_DESIGN_SETTINGS.footerNotice,
    themeColors: {
      canvas: normalizeHexColor(rawColors?.canvas, DEFAULT_PORTAL_THEME_COLORS.canvas),
      surface: normalizeHexColor(rawColors?.surface, DEFAULT_PORTAL_THEME_COLORS.surface),
      surfaceMuted: normalizeHexColor(
        rawColors?.surfaceMuted,
        DEFAULT_PORTAL_THEME_COLORS.surfaceMuted,
      ),
      border: normalizeHexColor(rawColors?.border, DEFAULT_PORTAL_THEME_COLORS.border),
      ink: normalizeHexColor(rawColors?.ink, DEFAULT_PORTAL_THEME_COLORS.ink),
      inkMuted: normalizeHexColor(rawColors?.inkMuted, DEFAULT_PORTAL_THEME_COLORS.inkMuted),
      navyDeep: normalizeHexColor(rawColors?.navyDeep, DEFAULT_PORTAL_THEME_COLORS.navyDeep),
      royal: normalizeHexColor(rawColors?.royal, DEFAULT_PORTAL_THEME_COLORS.royal),
      accent: normalizeHexColor(rawColors?.accent, DEFAULT_PORTAL_THEME_COLORS.accent),
      green: normalizeHexColor(rawColors?.green, DEFAULT_PORTAL_THEME_COLORS.green),
      gold: normalizeHexColor(rawColors?.gold, DEFAULT_PORTAL_THEME_COLORS.gold),
      goldTrim: normalizeHexColor(rawColors?.goldTrim, DEFAULT_PORTAL_THEME_COLORS.goldTrim),
    },
    sharedAssets: Array.isArray(raw?.sharedAssets) ? raw.sharedAssets : [],
  };
}

export function computeThemeCssVariables(
  design: PortalDesignSettings,
): Record<string, string> {
  const c = design.themeColors;
  const accentHover = mixHexColors(c.accent, '#000000', 0.28);
  const accentSoft = mixHexColors(c.accent, '#ffffff', 0.88);
  const greenHover = mixHexColors(c.green, '#000000', 0.25);
  const greenSoft = mixHexColors(c.green, '#ffffff', 0.9);
  const goldBorder = mixHexColors(c.goldTrim, '#ffffff', 0.55);

  return {
    '--unifexia-canvas': c.canvas,
    '--unifexia-surface': c.surface,
    '--unifexia-surface-muted': c.surfaceMuted,
    '--unifexia-border': c.border,
    '--unifexia-ink': c.ink,
    '--unifexia-ink-muted': c.inkMuted,
    '--unifexia-navy-deep': c.navyDeep,
    '--unifexia-royal': c.royal,
    '--unifexia-accent': c.accent,
    '--unifexia-accent-hover': accentHover,
    '--unifexia-accent-soft': accentSoft,
    '--unifexia-accent-ink': '#ffffff',
    '--unifexia-green': c.green,
    '--unifexia-green-hover': greenHover,
    '--unifexia-green-soft': greenSoft,
    '--unifexia-gold': c.gold,
    '--unifexia-gold-trim': c.goldTrim,
    '--unifexia-gold-border': goldBorder,
    '--unifexia-bronze': c.gold,
  };
}

export function applyPortalThemeToDocument(cfg?: PortalConfigRecord | null): void {
  if (typeof document === 'undefined') return;
  const design = resolveEffectiveDesignSettings(cfg);
  const vars = computeThemeCssVariables(design);
  const rootStyle = document.documentElement.style;
  for (const [prop, val] of Object.entries(vars)) {
    rootStyle.setProperty(prop, val);
  }
}
