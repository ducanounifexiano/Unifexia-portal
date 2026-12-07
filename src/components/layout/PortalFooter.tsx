import { useI18n } from '../../i18n';
import { useFirebase } from '../../lib/firebase/FirebaseProvider';
import type { PortalDesignSettings } from '../../types/portal';
import { CoatOfArmsSlot } from './CoatOfArmsSlot';

interface PortalFooterProps {
  coatOfArmsUrl?: string;
  designSettings?: PortalDesignSettings;
  onNavigate: (path: string) => void;
}

export function PortalFooter({
  coatOfArmsUrl,
  designSettings,
  onNavigate,
}: PortalFooterProps) {
  const { t } = useI18n();
  const { hasEffectiveAdminAccess } = useFirebase();
  const portalTitle = designSettings?.portalTitle || t.meta.officialName;
  const portalSubtitle = designSettings?.portalSubtitle || t.meta.portalSubtitle;
  const footerNotice =
    designSettings?.footerNotice ||
    'Sede digital oficial para trámites documentales, consultas normativas, transparencia institucional y servicios ciudadanos.';

  return (
    <footer className="bg-navy-deep text-white border-t border-gold-trim/40 mt-auto">
      <div className="mx-auto max-w-7xl px-3.5 sm:px-6 lg:px-8 py-10 sm:py-14">
        <div className="grid grid-cols-1 gap-8 sm:gap-10 md:grid-cols-12">
          <div className="min-w-0 md:col-span-5 space-y-4">
            <div className="flex items-center gap-3.5">
              <div className="rounded-[4px] bg-white p-1 shrink-0">
                <CoatOfArmsSlot src={coatOfArmsUrl || undefined} variant="compact" />
              </div>
              <div className="min-w-0">
                <p className="font-serif text-xl font-semibold text-white leading-tight">
                  {portalTitle}
                </p>
                <p className="text-xs text-gold-trim font-medium mt-0.5 tracking-wide">
                  {portalSubtitle}
                </p>
              </div>
            </div>
            <p className="text-sm leading-relaxed text-slate-300 max-w-md">
              {footerNotice}
            </p>
            {designSettings?.flagUrl && (
              <div className="pt-1 flex items-center gap-2.5">
                <img
                  src={designSettings.flagUrl}
                  alt="Bandera oficial de Unifexia"
                  referrerPolicy="no-referrer"
                  className="h-7 w-auto rounded-[2px] border border-white/25 object-contain bg-white/5"
                />
                <span className="text-[11px] text-slate-300">
                  Bandera Oficial
                </span>
              </div>
            )}
          </div>

          <div className="min-w-0 md:col-span-3 space-y-3">
            <h2 className="text-xs uppercase tracking-widest text-gold-trim font-semibold">
              {t.footer.environmentLinksTitle}
            </h2>
            <ul className="space-y-2.5 text-sm">
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/')}
                  className="text-slate-200 hover:text-white transition-colors"
                >
                  {t.navigation.environments.public}
                </button>
              </li>
              <li>
                <button
                  type="button"
                  onClick={() => onNavigate('/mi-espacio')}
                  className="text-slate-200 hover:text-white transition-colors"
                >
                  {t.navigation.environments.member}
                </button>
              </li>
              {hasEffectiveAdminAccess && (
                <li>
                  <button
                    type="button"
                    onClick={() => onNavigate('/admin')}
                    className="text-slate-200 hover:text-white transition-colors"
                  >
                    Acceso Administrativo
                  </button>
                </li>
              )}
            </ul>
          </div>

          <div className="min-w-0 md:col-span-4 space-y-3">
            <h2 className="text-xs uppercase tracking-widest text-gold-trim font-semibold">
              {t.footer.architectureTitle}
            </h2>
            <ul className="space-y-2.5 text-sm">
              {t.footer.architectureLinks.map((link) => (
                <li key={link.path}>
                  <button
                    type="button"
                    onClick={() => onNavigate(link.path)}
                    className="text-slate-200 hover:text-white transition-colors text-left"
                  >
                    {link.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-10 pt-6 border-t border-white/15 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-300">
          <span className="font-medium text-white">{t.footer.copyright}</span>
          <span>{portalTitle}</span>
        </div>
      </div>
    </footer>
  );
}
