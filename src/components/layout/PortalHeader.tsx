import { Menu, ShieldCheck } from 'lucide-react';
import { useI18n } from '../../i18n';
import type { PortalRouteMatch } from '../../types/navigation';
import type { PortalDesignSettings } from '../../types/portal';
import { CoatOfArmsSlot } from './CoatOfArmsSlot';

interface PortalHeaderProps {
  route: PortalRouteMatch;
  coatOfArmsUrl?: string;
  designSettings?: PortalDesignSettings;
  onNavigate: (path: string) => void;
  onOpenMobileMenu: () => void;
}

/**
 * Cabecera institucional del Portal Público y Mi Espacio:
 * - Franja superior en azul institucional profundo con hilo dorado.
 * - Superficie blanca luminosa con emblema oficial, denominación constitucional y acceso a Mi Espacio.
 * - Barra tipográfica en escritorio con las 11 secciones canónicas.
 */
export function PortalHeader({
  route,
  coatOfArmsUrl,
  designSettings,
  onNavigate,
  onOpenMobileMenu,
}: PortalHeaderProps) {
  const { t } = useI18n();
  const portalTitle = designSettings?.portalTitle || t.meta.officialName;
  const wordmark =
    designSettings?.institutionalShortWordmark || t.meta.shortWordmark;

  return (
    <header className="sticky top-0 z-30 w-full border-b border-hairline bg-surface/95 backdrop-blur-md shadow-[0_2px_12px_rgba(9,29,58,0.05)]">
      {/* Franja superior soberana en azul institucional */}
      <div className="bg-navy-deep text-slate-200 border-b border-gold-trim/35">
        <div className="mx-auto max-w-7xl px-3.5 sm:px-6 lg:px-8 h-8 flex items-center justify-between gap-2 sm:gap-4 text-[11px] tracking-wide">
          <span className="truncate font-medium min-w-0">
            {portalTitle} · {wordmark}
          </span>
          <button
            type="button"
            onClick={() => onNavigate('/verificar')}
            className="hidden sm:inline-flex items-center gap-1.5 text-gold-trim hover:text-white transition-colors whitespace-nowrap shrink-0 font-medium"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t.navigation.actions.verifyDocuments}</span>
          </button>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-3.5 sm:px-6 lg:px-8">
        <div className="flex h-16 items-center justify-between gap-2 sm:gap-4">
          <a
            href="/"
            onClick={(event) => {
              event.preventDefault();
              onNavigate('/');
            }}
            className="flex items-center gap-2 sm:gap-3 min-w-0 group"
          >
            <CoatOfArmsSlot src={coatOfArmsUrl || undefined} variant="compact" />
            <span className="font-serif text-[15px] sm:text-xl font-semibold tracking-tight text-ink truncate group-hover:text-accent transition-colors">
              {wordmark}
            </span>
          </a>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/mi-espacio')}
              className="rounded-[4px] px-3 sm:px-4 py-2 text-xs sm:text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0 min-h-[40px] shadow-[0_1px_3px_rgba(19,59,116,0.2)]"
            >
              {t.navigation.actions.enterMySpace}
            </button>

            <button
              type="button"
              onClick={onOpenMobileMenu}
              aria-label={t.navigation.actions.openMenu}
              className="lg:hidden rounded-[4px] inline-flex items-center justify-center h-10 w-10 sm:h-11 sm:w-11 border border-hairline bg-surface text-ink hover:bg-surface-muted transition-colors shrink-0"
            >
              <Menu className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
        </div>

        <nav
          aria-label={t.navigation.publicSectionsHeading}
          className="hidden lg:flex flex-wrap items-center gap-x-4 xl:gap-x-5 gap-y-1 border-t border-hairline/80 py-2.5 text-[13px] font-medium text-ink-muted"
        >
          {t.navigation.primaryLinks.map((item) => {
            const isActive = route.environment === 'public' && route.path === item.path;
            return (
              <a
                key={item.id}
                href={item.path}
                onClick={(event) => {
                  event.preventDefault();
                  onNavigate(item.path);
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`py-1 whitespace-nowrap shrink-0 transition-colors border-b-2 ${
                  isActive
                    ? 'border-accent text-accent font-semibold'
                    : 'border-transparent hover:border-gold-trim hover:text-ink'
                }`}
              >
                {item.label}
              </a>
            );
          })}
        </nav>
      </div>
    </header>
  );
}
