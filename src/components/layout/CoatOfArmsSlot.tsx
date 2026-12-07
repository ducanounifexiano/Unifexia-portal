import { Shield } from 'lucide-react';
import { useI18n } from '../../i18n';

interface CoatOfArmsSlotProps {
  src?: string;
  variant?: 'compact' | 'showcase';
}

/**
 * Contenedor oficial del Escudo de Armas de Unifexia.
 * Preserva íntegramente las proporciones y el diseño original del archivo oficial
 * suministrado sin redibujar, recortar ni alterar el emblema.
 */
export function CoatOfArmsSlot({ src, variant = 'showcase' }: CoatOfArmsSlotProps) {
  const { t } = useI18n();

  if (src) {
    if (variant === 'compact') {
      return (
        <img
          src={src}
          alt={t.coatOfArms.altText}
          referrerPolicy="no-referrer"
          className="h-9 w-9 object-contain shrink-0"
        />
      );
    }

    return (
      <figure className="rounded-[4px] border border-gold-border bg-surface p-6 sm:p-8 text-center shadow-[0_6px_24px_rgba(11,34,66,0.06)]">
        <div className="mx-auto flex items-center justify-center p-2">
          <img
            src={src}
            alt={t.coatOfArms.altText}
            referrerPolicy="no-referrer"
            className="max-h-52 w-auto object-contain"
          />
        </div>
        <figcaption className="mt-4 border-t border-hairline pt-4 space-y-1">
          <p className="font-serif text-lg font-semibold text-ink">
            {t.coatOfArms.reservedTitle}
          </p>
          <p className="text-xs font-medium text-gold">
            {t.meta.portalSubtitle}
          </p>
        </figcaption>
      </figure>
    );
  }

  if (variant === 'compact') {
    return (
      <div
        aria-label={t.coatOfArms.reservedTitle}
        title={t.coatOfArms.reservedCaption}
        className="h-9 w-9 rounded-[4px] border border-gold-border/80 bg-surface-muted flex items-center justify-center shrink-0 text-accent"
      >
        <Shield className="h-4 w-4 text-gold" strokeWidth={1.65} aria-hidden="true" />
      </div>
    );
  }

  return (
    <figure className="rounded-[4px] border border-gold-border/80 bg-surface p-7 sm:p-8 text-center shadow-[0_6px_24px_rgba(11,34,66,0.05)]">
      <div className="mx-auto flex h-32 w-28 items-center justify-center rounded-[4px] border border-gold-border/60 bg-surface-muted/70 text-accent">
        <Shield className="h-10 w-10 text-gold" strokeWidth={1.35} aria-hidden="true" />
      </div>
      <figcaption className="mt-5 border-t border-hairline pt-4">
        <p className="font-serif text-lg font-semibold text-ink">
          {t.coatOfArms.reservedTitle}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-ink-muted max-w-xs mx-auto">
          {t.coatOfArms.reservedCaption}
        </p>
      </figcaption>
    </figure>
  );
}
