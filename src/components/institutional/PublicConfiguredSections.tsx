import { useState } from 'react';
import { ArrowRight, ChevronDown, ExternalLink } from 'lucide-react';
import { normalizeInstitutionalBrandName } from '../../lib/portalTheme';
import type { PageSectionBlock, PageSectionLink } from '../../types/portal';

interface PublicConfiguredSectionsProps {
  sections: PageSectionBlock[];
  onNavigate?: (path: string) => void;
  isPreviewMode?: boolean;
  selectedSectionId?: string | null;
  onSelectSection?: (sectionId: string) => void;
}

function getWidthClass(maxWidth: PageSectionBlock['layout']['maxWidth']): string {
  if (maxWidth === 'reading') return 'max-w-3xl';
  if (maxWidth === 'wide') return 'max-w-5xl';
  return 'w-full';
}

function getSpacingClass(spacing: PageSectionBlock['layout']['spacing']): string {
  if (spacing === 'compact') return 'p-4 sm:p-5';
  if (spacing === 'spacious') return 'p-6 sm:p-10';
  return 'p-4 sm:p-7';
}

function getSurfaceClass(
  tone: PageSectionBlock['layout']['surfaceTone'],
  variant: PageSectionBlock['layout']['variant'],
): string {
  if (tone === 'sovereign' || variant === 'sovereign') {
    return 'bg-sovereign-blue text-white border-royal';
  }
  if (tone === 'muted') {
    return 'bg-surface-muted text-ink border-hairline';
  }
  if (tone === 'canvas') {
    return 'bg-canvas text-ink border-hairline';
  }
  return variant === 'highlighted'
    ? 'bg-surface text-ink border-gold-border'
    : 'bg-surface text-ink border-hairline';
}

function getAlignClass(align: PageSectionBlock['layout']['alignment']): string {
  if (align === 'center') return 'text-center items-center';
  if (align === 'right') return 'text-right items-end';
  return 'text-left items-start';
}

function getColumnsClass(columns: 1 | 2 | 3): string {
  if (columns === 3) return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3';
  if (columns === 2) return 'grid-cols-1 md:grid-cols-2';
  return 'grid-cols-1';
}

function getSplitGridCols(proportion: PageSectionBlock['layout']['proportion']): {
  textCol: string;
  imgCol: string;
} {
  if (proportion === '70-30') return { textCol: 'lg:col-span-8', imgCol: 'lg:col-span-4' };
  if (proportion === '60-40') return { textCol: 'lg:col-span-7', imgCol: 'lg:col-span-5' };
  return { textCol: 'lg:col-span-6', imgCol: 'lg:col-span-6' };
}

function SectionLinksRow({
  links,
  isDark,
  align,
  onNavigate,
  isPreviewMode,
}: {
  links: PageSectionLink[];
  isDark: boolean;
  align: PageSectionBlock['layout']['alignment'];
  onNavigate?: (path: string) => void;
  isPreviewMode?: boolean;
}) {
  if (!links || links.length === 0) return null;
  const justifyClass =
    align === 'center' ? 'justify-center' : align === 'right' ? 'justify-end' : 'justify-start';

  return (
    <div className={`flex flex-wrap items-center gap-3 pt-2 ${justifyClass}`}>
      {links.map((lnk) => {
        if (!lnk.label.trim() || !lnk.url.trim()) return null;
        const isInternal = lnk.url.startsWith('/') && !lnk.url.startsWith('//');

        const className =
          lnk.variant === 'primary'
            ? isDark
              ? 'rounded-[4px] inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 text-sm font-semibold bg-white text-navy-deep hover:bg-accent-soft transition-colors min-h-[42px]'
              : 'rounded-[4px] inline-flex items-center gap-2 px-4 sm:px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors min-h-[42px]'
            : lnk.variant === 'ghost'
              ? `inline-flex items-center gap-1.5 px-2 py-2 text-sm font-semibold hover:underline ${isDark ? 'text-gold-trim' : 'text-accent'}`
              : isDark
                ? 'rounded-[4px] inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border border-white/30 bg-white/10 text-white hover:bg-white/20 transition-colors min-h-[42px]'
                : 'rounded-[4px] inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border border-hairline bg-surface-muted text-ink hover:border-accent/40 transition-colors min-h-[42px]';

        if (isInternal && !lnk.openInNewTab) {
          return (
            <button
              key={lnk.linkId}
              type="button"
              disabled={isPreviewMode}
              onClick={() => onNavigate?.(lnk.url)}
              className={className}
            >
              <span>{normalizeInstitutionalBrandName(lnk.label)}</span>
              <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
            </button>
          );
        }

        return (
          <a
            key={lnk.linkId}
            href={isPreviewMode ? undefined : lnk.url}
            target={lnk.openInNewTab ? '_blank' : undefined}
            rel={lnk.openInNewTab ? 'noopener noreferrer' : undefined}
            className={className}
          >
            <span>{normalizeInstitutionalBrandName(lnk.label)}</span>
            <ExternalLink className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>
        );
      })}
    </div>
  );
}

function FaqAccordionList({
  section,
  isDark,
}: {
  section: PageSectionBlock;
  isDark: boolean;
}) {
  const [openId, setOpenId] = useState<string | null>(
    section.items[0]?.itemId || null,
  );

  return (
    <div
      className={`divide-y rounded-[4px] border ${
        isDark ? 'divide-white/15 border-white/20 bg-white/5' : 'divide-hairline border-hairline bg-surface'
      }`}
    >
      {section.items.map((item) => {
        const isOpen = openId === item.itemId;
        return (
          <div key={item.itemId}>
            <button
              type="button"
              onClick={() => setOpenId(isOpen ? null : item.itemId)}
              aria-expanded={isOpen}
              className="w-full px-4 sm:px-5 py-3.5 text-left flex items-center justify-between gap-3 font-medium text-sm sm:text-base"
            >
              <span className="flex items-center gap-2.5 min-w-0">
                {item.badge && (
                  <span
                    className={`font-mono text-xs tabular-nums shrink-0 ${
                      isDark ? 'text-gold-trim' : 'text-gold'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
                <span className="break-words">{normalizeInstitutionalBrandName(item.title)}</span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            {isOpen && item.description && (
              <div
                className={`px-4 sm:px-5 pb-4 text-sm leading-relaxed whitespace-pre-line ${
                  isDark ? 'text-slate-200' : 'text-ink-muted'
                }`}
              >
                {normalizeInstitutionalBrandName(item.description)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function PublicConfiguredSections({
  sections,
  onNavigate,
  isPreviewMode = false,
  selectedSectionId,
  onSelectSection,
}: PublicConfiguredSectionsProps) {
  const visibleSections = sections
    .filter((s) => (onSelectSection ? true : s.isVisible))
    .sort((a, b) => a.orderIndex - b.orderIndex);

  if (visibleSections.length === 0) {
    return null;
  }

  return (
    <div className="space-y-8 min-w-0">
      {visibleSections.map((sec) => {
        const isDark =
          sec.layout.surfaceTone === 'sovereign' || sec.layout.variant === 'sovereign';
        const isSelected = selectedSectionId === sec.sectionId;
        const widthCls = getWidthClass(sec.layout.maxWidth);
        const spacingCls = getSpacingClass(sec.layout.spacing);
        const surfaceCls = getSurfaceClass(sec.layout.surfaceTone, sec.layout.variant);
        const alignCls = getAlignClass(sec.layout.alignment);
        const splitCols = getSplitGridCols(sec.layout.proportion);
        const hasImage = Boolean(sec.imageUrl?.trim());
        const showSideBySide =
          hasImage &&
          (sec.layout.imagePosition === 'left' || sec.layout.imagePosition === 'right');

        return (
          <section
            key={sec.sectionId}
            onClick={onSelectSection ? () => onSelectSection(sec.sectionId) : undefined}
            className={`min-w-0 rounded-[4px] border shadow-[0_1px_4px_rgba(9,29,58,0.04)] transition-all relative ${widthCls} ${spacingCls} ${surfaceCls} ${
              !sec.isVisible ? 'opacity-50 border-dashed' : ''
            } ${
              onSelectSection
                ? isSelected
                  ? 'ring-2 ring-accent ring-offset-2 cursor-pointer'
                  : 'hover:ring-1 hover:ring-accent/50 cursor-pointer'
                : ''
            }`}
          >
            {onSelectSection && !sec.isVisible && (
              <p className="mb-2 text-[11px] font-mono uppercase tracking-wider text-danger">
                Sección oculta al público
              </p>
            )}

            {hasImage && sec.layout.imagePosition === 'top' && (
              <figure className="mb-5 overflow-hidden rounded-[4px] border border-hairline/40">
                <img
                  src={sec.imageUrl}
                  alt={sec.imageAlt || sec.title}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[340px] object-cover"
                />
                {sec.imageCaption && (
                  <figcaption
                    className={`px-3 py-2 text-xs ${
                      isDark ? 'text-slate-200 bg-navy-deep/50' : 'text-ink-muted bg-canvas'
                    }`}
                  >
                    {sec.imageCaption}
                  </figcaption>
                )}
              </figure>
            )}

            <div
              className={
                showSideBySide
                  ? 'grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center'
                  : ''
              }
            >
              {showSideBySide && sec.layout.imagePosition === 'left' && (
                <figure className={`${splitCols.imgCol} min-w-0`}>
                  <img
                    src={sec.imageUrl}
                    alt={sec.imageAlt || sec.title}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-[320px] rounded-[4px] object-contain bg-surface/5 border border-hairline/30"
                  />
                  {sec.imageCaption && (
                    <figcaption
                      className={`mt-2 text-xs ${isDark ? 'text-slate-300' : 'text-ink-muted'}`}
                    >
                      {sec.imageCaption}
                    </figcaption>
                  )}
                </figure>
              )}

              <div
                className={`${showSideBySide ? splitCols.textCol : ''} min-w-0 flex flex-col gap-3 ${alignCls}`}
              >
                {sec.eyebrow && (
                  <p
                    className={`text-xs uppercase tracking-widest font-semibold ${
                      isDark ? 'text-gold-trim' : 'text-gold'
                    }`}
                  >
                    {normalizeInstitutionalBrandName(sec.eyebrow)}
                  </p>
                )}

                {sec.title && (
                  <h2
                    className={`font-serif text-2xl sm:text-3xl font-semibold leading-tight break-words ${
                      isDark ? 'text-white' : 'text-ink'
                    }`}
                  >
                    {normalizeInstitutionalBrandName(sec.title)}
                  </h2>
                )}

                {sec.subtitle && (
                  <p
                    className={`text-sm font-medium ${
                      isDark ? 'text-gold-trim' : 'text-accent'
                    }`}
                  >
                    {normalizeInstitutionalBrandName(sec.subtitle)}
                  </p>
                )}

                {sec.body && (
                  <p
                    className={`text-sm sm:text-base leading-relaxed whitespace-pre-line break-words max-w-3xl ${
                      isDark ? 'text-slate-200' : 'text-ink-muted'
                    }`}
                  >
                    {normalizeInstitutionalBrandName(sec.body)}
                  </p>
                )}

                <SectionLinksRow
                  links={sec.links}
                  isDark={isDark}
                  align={sec.layout.alignment}
                  onNavigate={onNavigate}
                  isPreviewMode={isPreviewMode}
                />
              </div>

              {showSideBySide && sec.layout.imagePosition === 'right' && (
                <figure className={`${splitCols.imgCol} min-w-0`}>
                  <img
                    src={sec.imageUrl}
                    alt={sec.imageAlt || sec.title}
                    referrerPolicy="no-referrer"
                    className="w-full max-h-[320px] rounded-[4px] object-contain bg-surface/5 border border-hairline/30"
                  />
                  {sec.imageCaption && (
                    <figcaption
                      className={`mt-2 text-xs ${isDark ? 'text-slate-300' : 'text-ink-muted'}`}
                    >
                      {sec.imageCaption}
                    </figcaption>
                  )}
                </figure>
              )}
            </div>

            {sec.items && sec.items.length > 0 && (
              <div className="mt-5">
                {sec.presetType === 'faq_accordion' ? (
                  <FaqAccordionList section={sec} isDark={isDark} />
                ) : (
                  <div className={`grid gap-4 ${getColumnsClass(sec.layout.columns)}`}>
                    {sec.items.map((item) => (
                      <article
                        key={item.itemId}
                        className={`min-w-0 rounded-[4px] border p-4 sm:p-5 space-y-2 ${
                          isDark
                            ? 'border-white/20 bg-white/10 text-white'
                            : 'border-hairline bg-canvas text-ink'
                        }`}
                      >
                        {item.imageUrl && (
                          <div className="overflow-hidden rounded-[3px] border border-hairline/40 mb-3 bg-surface">
                            <img
                              src={item.imageUrl}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="w-full h-40 object-cover"
                            />
                          </div>
                        )}
                        {(item.badge || item.meta) && (
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            {item.badge && (
                              <span
                                className={`font-mono font-semibold tabular-nums ${
                                  isDark ? 'text-gold-trim' : 'text-gold'
                                }`}
                              >
                                {item.badge}
                              </span>
                            )}
                            {item.badge && item.meta && (
                              <span aria-hidden="true">·</span>
                            )}
                            {item.meta && (
                              <span className={isDark ? 'text-slate-300' : 'text-ink-muted'}>
                                {item.meta}
                              </span>
                            )}
                          </div>
                        )}
                        {item.title && (
                          <h3 className="font-serif text-xl font-semibold break-words">
                            {normalizeInstitutionalBrandName(item.title)}
                          </h3>
                        )}
                        {item.subtitle && (
                          <p
                            className={`text-xs uppercase tracking-wider font-semibold ${
                              isDark ? 'text-gold-trim' : 'text-accent'
                            }`}
                          >
                            {normalizeInstitutionalBrandName(item.subtitle)}
                          </p>
                        )}
                        {item.description && (
                          <p
                            className={`text-sm leading-relaxed whitespace-pre-line break-words ${
                              isDark ? 'text-slate-200' : 'text-ink-muted'
                            }`}
                          >
                            {normalizeInstitutionalBrandName(item.description)}
                          </p>
                        )}
                        {item.linkLabel && item.linkUrl && (
                          <div className="pt-1">
                            {item.linkUrl.startsWith('/') && !item.linkUrl.startsWith('//') ? (
                              <button
                                type="button"
                                disabled={isPreviewMode}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onNavigate?.(item.linkUrl);
                                }}
                                className={`text-xs font-semibold inline-flex items-center gap-1 hover:underline ${
                                  isDark ? 'text-gold-trim' : 'text-accent'
                                }`}
                              >
                                <span>{item.linkLabel}</span>
                                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            ) : (
                              <a
                                href={isPreviewMode ? undefined : item.linkUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={(e) => e.stopPropagation()}
                                className={`text-xs font-semibold inline-flex items-center gap-1 hover:underline ${
                                  isDark ? 'text-gold-trim' : 'text-accent'
                                }`}
                              >
                                <span>{item.linkLabel}</span>
                                <ExternalLink className="h-3 w-3" aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
