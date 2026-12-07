import type { ReactNode } from 'react';
import { normalizeInstitutionalBrandName } from '../../lib/portalTheme';

interface PublicPageHeaderProps {
  sectionIndex: string;
  sectionLabel: string;
  title: string;
  description: string;
  coverImageUrl?: string;
  action?: ReactNode;
}

/**
 * Encabezado arquitectónico en azul institucional predominante con acento dorado
 * para las secciones públicas del Portal Institucional Oficial de Unifexia.
 */
export function PublicPageHeader({
  sectionIndex,
  sectionLabel,
  title,
  description,
  coverImageUrl,
  action,
}: PublicPageHeaderProps) {
  const cleanCover = coverImageUrl?.trim() || '';
  const displaySectionLabel = normalizeInstitutionalBrandName(sectionLabel) || sectionLabel;
  const displayTitle = normalizeInstitutionalBrandName(title) || title;
  const displayDescription = normalizeInstitutionalBrandName(description) || description;

  return (
    <header className="rounded-[4px] bg-sovereign-blue text-white border border-navy-deep px-4 py-6 sm:px-9 sm:py-10 shadow-[0_10px_28px_rgba(9,29,58,0.12)] relative overflow-hidden">
      {cleanCover && (
        <>
          <img
            src={cleanCover}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover opacity-25 pointer-events-none"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-navy-deep/90 via-navy-deep/80 to-royal/70 pointer-events-none"
          />
        </>
      )}
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-[3px] bg-gradient-to-r from-gold-trim via-green to-accent-soft/40 z-10"
      />
      <div className="relative z-10 flex flex-col lg:flex-row lg:items-end lg:justify-between gap-5 sm:gap-6">
        <div className="max-w-3xl min-w-0 space-y-2.5 sm:space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold tracking-wider uppercase text-gold-trim">
            <span className="font-mono tabular-nums">{sectionIndex}</span>
            <span aria-hidden="true" className="text-white/30">
              ·
            </span>
            <span>{displaySectionLabel}</span>
          </div>

          <h1 className="font-serif text-[1.875rem] sm:text-5xl font-semibold tracking-tight text-white leading-[1.1] break-words">
            {displayTitle}
          </h1>

          <p className="text-[15px] sm:text-[17px] leading-relaxed text-slate-200 max-w-2xl">
            {displayDescription}
          </p>
        </div>

        {action && <div className="w-full sm:w-auto lg:shrink-0">{action}</div>}
      </div>
    </header>
  );
}
