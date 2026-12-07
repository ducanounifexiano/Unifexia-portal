import { useEffect } from 'react';
import { X } from 'lucide-react';
import { useI18n } from '../../i18n';
import { useFirebase } from '../../lib/firebase/FirebaseProvider';
import type { PortalRouteMatch, PublicSectionId } from '../../types/navigation';
import type { PortalDesignSettings } from '../../types/portal';
import { CoatOfArmsSlot } from './CoatOfArmsSlot';

interface MobileDrawerProps {
  isOpen: boolean;
  route: PortalRouteMatch;
  coatOfArmsUrl?: string;
  designSettings?: PortalDesignSettings;
  onClose: () => void;
  onNavigate: (path: string) => void;
}

const PUBLIC_SECTION_ORDER: PublicSectionId[] = [
  'inicio',
  'ciudadania',
  'nobleza',
  'clero',
  'gobierno',
  'convocatorias-politicas',
  'leyes',
  'fuerzas-ducanes',
  'periodico',
  'informacion-institucional',
  'verificar',
];

export function MobileDrawer({
  isOpen,
  route,
  coatOfArmsUrl,
  designSettings,
  onClose,
  onNavigate,
}: MobileDrawerProps) {
  const { t } = useI18n();
  const { hasEffectiveAdminAccess } = useFirebase();
  const canShowAdminEntry = hasEffectiveAdminAccess;
  const wordmark =
    designSettings?.institutionalShortWordmark || t.meta.shortWordmark;

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const handleLinkClick = (path: string) => {
    onNavigate(path);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 lg:hidden flex justify-end bg-navy-deep/45 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={t.navigation.publicSectionsHeading}
    >
      <div className="w-full max-w-sm bg-surface h-full border-l border-hairline flex flex-col overflow-y-auto">
        <div className="flex items-center justify-between px-4 sm:px-6 py-4 border-b border-hairline">
          <div className="flex items-center gap-3 min-w-0 pr-2">
            <CoatOfArmsSlot src={coatOfArmsUrl || undefined} variant="compact" />
            <span className="font-serif text-base font-semibold text-ink truncate">
              {wordmark}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.navigation.actions.closeMenu}
            className="rounded-[4px] inline-flex items-center justify-center h-11 w-11 border border-hairline text-ink hover:bg-surface-muted transition-colors shrink-0"
          >
            <X className="h-5 w-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-8">
          <div>
            <p className="text-xs uppercase tracking-widest text-gold font-semibold">
              {t.navigation.environments.public}
            </p>
            <nav className="mt-3 flex flex-col divide-y divide-hairline border-y border-hairline">
              {PUBLIC_SECTION_ORDER.map((id) => {
                const section = t.publicPortal.sections[id];
                const isActive = route.path === section.path;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleLinkClick(section.path)}
                    className={`flex items-center justify-between gap-2 py-3 px-2 text-left text-sm min-h-[44px] transition-colors ${
                      isActive
                        ? 'text-accent font-semibold bg-accent-soft/50'
                        : 'text-ink hover:text-accent'
                    }`}
                  >
                    <span className="min-w-0 break-words">{section.title}</span>
                    <span className="font-mono text-xs text-gold tabular-nums shrink-0 pl-2">
                      {section.order}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          <div>
            <p className="text-xs uppercase tracking-widest text-gold font-semibold">
              {t.footer.environmentLinksTitle}
            </p>
            <div className="mt-3 flex flex-col gap-3">
              <button
                type="button"
                onClick={() => handleLinkClick('/mi-espacio')}
                className="rounded-[4px] w-full py-3 px-4 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors text-left min-h-[44px]"
              >
                {t.navigation.environments.member}
              </button>
              {canShowAdminEntry && (
                <button
                  type="button"
                  onClick={() => handleLinkClick('/admin')}
                  className="rounded-[4px] w-full py-3 px-4 text-sm font-medium border border-hairline bg-surface-muted text-ink hover:bg-surface transition-colors text-left min-h-[44px]"
                >
                  {t.navigation.environments.admin}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
