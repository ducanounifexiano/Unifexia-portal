import {
  buildPageLocationKey,
  PUBLIC_PORTAL_DESTINATIONS,
} from '../../lib/portalDestinations';
import type { AccountCategory, TargetLocationEntry, TargetLocationScope } from '../../types/portal';

export interface AvailableLocationPreset {
  scope: TargetLocationScope;
  routeKey: string;
  subpageKey?: string;
  label: string;
  description: string;
}

const PUBLIC_DYNAMIC_PRESETS: AvailableLocationPreset[] = PUBLIC_PORTAL_DESTINATIONS.flatMap(
  (page) => {
    const scope: TargetLocationScope =
      page.pageKey === 'inicio' ? 'public_page' : 'public_section';
    const basePreset: AvailableLocationPreset = {
      scope,
      routeKey: page.pageKey,
      subpageKey: '',
      label: `Portal Público — ${page.label}`,
      description: `Visible dentro de ${page.path}`,
    };

    const subpagePresets: AvailableLocationPreset[] = page.subpages.map((sub) => ({
      scope: 'public_section',
      routeKey: page.pageKey,
      subpageKey: sub.subpageKey,
      label: `Portal Público — ${page.label} · ${sub.label}`,
      description: sub.description
        ? `${sub.description} (${sub.path})`
        : `Visible en subpágina ${sub.path}`,
    }));

    return [basePreset, ...subpagePresets];
  },
);

const MEMBER_AND_INTERNAL_PRESETS: AvailableLocationPreset[] = [
  {
    scope: 'member_space',
    routeKey: 'mis-solicitudes',
    label: 'Mi Espacio — Mis Solicitudes',
    description: 'Solo accesible para usuarios autenticados según categoría de cuenta.',
  },
  {
    scope: 'member_space',
    routeKey: 'inst_political',
    label: 'Mi Espacio — Documentos Políticos',
    description: 'Visible solo para cuentas cuyo estado institucional active la sección política.',
  },
  {
    scope: 'member_space',
    routeKey: 'inst_diplomatic',
    label: 'Mi Espacio — Documentos Diplomáticos',
    description: 'Visible solo para cuentas cuyo estado institucional active la sección diplomática.',
  },
  {
    scope: 'member_space',
    routeKey: 'inst_military',
    label: 'Mi Espacio — Documentos Militares',
    description: 'Visible solo para cuentas cuyo estado institucional active la sección militar.',
  },
  {
    scope: 'member_space',
    routeKey: 'inst_noble',
    label: 'Mi Espacio — Documentos Nobiliarios',
    description: 'Visible solo para cuentas cuyo estado institucional active la sección nobiliaria.',
  },
  {
    scope: 'member_space',
    routeKey: 'inst_religious',
    label: 'Mi Espacio — Documentos Religiosos',
    description: 'Visible solo para cuentas cuyo estado institucional active la sección religiosa.',
  },
  {
    scope: 'member_space',
    routeKey: 'inst_royal',
    label: 'Mi Espacio — Documentos Reales',
    description: 'Visible solo para cuentas cuyo estado institucional active la sección real.',
  },
  {
    scope: 'member_space',
    routeKey: 'documentos-reservados',
    label: 'Mi Espacio — Documentos Institucionales (general)',
    description: 'Accesible exclusivamente a cuentas con categoría habilitada.',
  },
  {
    scope: 'admin_private',
    routeKey: 'emision-interna',
    label: 'Uso interno / confidencial (solo administración)',
    description: 'No aparece en el portal público ni en Mi Espacio; uso reservado a operadores autorizados.',
  },
];

export const PORTAL_LOCATION_PRESETS: AvailableLocationPreset[] = [
  ...PUBLIC_DYNAMIC_PRESETS,
  ...MEMBER_AND_INTERNAL_PRESETS,
];

export const ACCOUNT_CATEGORY_OPTIONS: { value: AccountCategory; label: string }[] = [
  { value: 'registered_user', label: 'Usuario registrado' },
  { value: 'citizenship_applicant', label: 'Solicitante de ciudadanía' },
  { value: 'approved_citizen', label: 'Ciudadano aprobado' },
  { value: 'institutional_member', label: 'Miembro institucional' },
  { value: 'restricted', label: 'Cuenta restringida' },
];

export function deriveVisibilityScopeFromLocations(
  locations: TargetLocationEntry[],
): 'public' | 'member_only' | 'admin_only' {
  if (
    locations.some((loc) => loc.scope === 'public_page' || loc.scope === 'public_section')
  ) {
    return 'public';
  }
  if (locations.some((loc) => loc.scope === 'member_space')) {
    return 'member_only';
  }
  return 'admin_only';
}

function getLocationSelectionId(loc: {
  scope: TargetLocationScope;
  routeKey: string;
  subpageKey?: string;
}): string {
  return `${loc.scope}:${buildPageLocationKey(loc.routeKey, loc.subpageKey || '')}`;
}

interface TargetLocationPickerProps {
  locations: TargetLocationEntry[];
  allowedAccountCategories: AccountCategory[];
  onChangeLocations: (next: TargetLocationEntry[]) => void;
  onChangeCategories: (next: AccountCategory[]) => void;
}

export function TargetLocationPicker({
  locations,
  allowedAccountCategories,
  onChangeLocations,
  onChangeCategories,
}: TargetLocationPickerProps) {
  const selectedKeys = new Set(locations.map(getLocationSelectionId));

  const toggleLocation = (preset: AvailableLocationPreset) => {
    const key = getLocationSelectionId(preset);
    if (selectedKeys.has(key)) {
      onChangeLocations(locations.filter((l) => getLocationSelectionId(l) !== key));
    } else {
      onChangeLocations([
        ...locations,
        {
          scope: preset.scope,
          routeKey: preset.routeKey,
          ...(preset.subpageKey ? { subpageKey: preset.subpageKey } : {}),
          label: preset.label,
        },
      ]);
    }
  };

  const toggleCategory = (cat: AccountCategory) => {
    if (allowedAccountCategories.includes(cat)) {
      onChangeCategories(allowedAccountCategories.filter((c) => c !== cat));
    } else {
      onChangeCategories([...allowedAccountCategories, cat]);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-ink">
          Ubicaciones de destino y visibilidad controlada
        </p>
        <p className="text-xs text-ink-muted mt-0.5">
          Catálogo sincronizado con la navegación real del portal y sus subpáginas. La visibilidad nunca equivale a autorización automática: las categorías permitidas y reglas siguen validándose en cuenta y servidor.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {PORTAL_LOCATION_PRESETS.map((preset) => {
          const presetKey = getLocationSelectionId(preset);
          const checked = selectedKeys.has(presetKey);
          return (
            <label
              key={presetKey}
              className={`flex items-start gap-2.5 border p-3 rounded-[4px] cursor-pointer transition-colors ${
                checked
                  ? 'border-accent bg-accent-soft/45'
                  : 'border-hairline bg-surface hover:bg-surface-muted'
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggleLocation(preset)}
                className="mt-0.5 shrink-0"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-ink">{preset.label}</p>
                <p className="text-[11px] text-ink-muted mt-0.5 leading-snug">
                  {preset.description}
                </p>
              </div>
            </label>
          );
        })}
      </div>

      <div className="border border-hairline bg-surface-muted p-3.5 rounded-[4px] space-y-2">
        <p className="text-xs font-semibold text-ink">
          Categorías de cuenta habilitadas para acceder/solicitar
        </p>
        <p className="text-[11px] text-ink-muted">
          Si no marca ninguna categoría específica en elementos públicos, cualquier cuenta verificada podrá iniciar el trámite sujeto a revisión; si marca categorías concretas, se restringirá estrictamente a ellas.
        </p>
        <div className="flex flex-wrap gap-3 pt-1">
          {ACCOUNT_CATEGORY_OPTIONS.map((opt) => (
            <label key={opt.value} className="inline-flex items-center gap-2 text-xs text-ink">
              <input
                type="checkbox"
                checked={allowedAccountCategories.includes(opt.value)}
                onChange={() => toggleCategory(opt.value)}
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
