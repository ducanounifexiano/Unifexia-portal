import { Fragment } from 'react';
import { ExternalLink } from 'lucide-react';
import {
  isSafeRichUrl,
  parseInlineRichText,
  plainTextToRichBlocks,
} from '../../lib/richContent';
import type { RichContentBlock } from '../../types/portal';

interface RichContentRendererProps {
  blocks?: RichContentBlock[];
  fallbackText?: string;
  className?: string;
  variant?: 'editorial' | 'administrative';
}

function renderInlineRuns(raw: string) {
  const runs = parseInlineRichText(raw);
  return runs.map((run, idx) => {
    if (run.href && isSafeRichUrl(run.href)) {
      return (
        <a
          key={idx}
          href={run.href}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-baseline gap-1 text-accent underline decoration-accent/40 hover:decoration-accent font-medium"
        >
          <span>{run.text}</span>
          <ExternalLink className="h-3 w-3 inline shrink-0 self-center" aria-hidden="true" />
        </a>
      );
    }
    if (run.bold) {
      return (
        <strong key={idx} className="font-semibold text-ink">
          {run.text}
        </strong>
      );
    }
    if (run.italic) {
      return (
        <em key={idx} className="italic">
          {run.text}
        </em>
      );
    }
    if (run.underline) {
      return (
        <span key={idx} className="underline underline-offset-4">
          {run.text}
        </span>
      );
    }
    return <Fragment key={idx}>{run.text}</Fragment>;
  });
}

export function RichContentRenderer({
  blocks,
  fallbackText = '',
  className = '',
  variant = 'editorial',
}: RichContentRendererProps) {
  const resolvedBlocks =
    Array.isArray(blocks) && blocks.length > 0
      ? blocks
      : plainTextToRichBlocks(fallbackText);

  const bodySize = variant === 'editorial' ? 'text-base leading-[1.78]' : 'text-[15px] leading-[1.72]';

  return (
    <div className={`space-y-4 text-ink break-words ${className}`}>
      {resolvedBlocks.map((block) => {
        if (block.type === 'divider') {
          return <hr key={block.id} className="my-6 border-t border-hairline" />;
        }

        if (block.type === 'heading') {
          if (block.level === 3) {
            return (
              <h3
                key={block.id}
                className="font-serif text-xl sm:text-2xl font-semibold text-ink pt-2 leading-snug"
              >
                {renderInlineRuns(block.text)}
              </h3>
            );
          }
          return (
            <h2
              key={block.id}
              className="font-serif text-2xl sm:text-3xl font-semibold text-ink pt-3 pb-1 border-b border-hairline leading-snug"
            >
              {renderInlineRuns(block.text)}
            </h2>
          );
        }

        if (block.type === 'quote') {
          return (
            <blockquote
              key={block.id}
              className="my-4 border-y border-hairline bg-surface-muted/70 px-5 py-4 space-y-1.5"
            >
              <p className="font-serif text-lg italic text-ink leading-relaxed whitespace-pre-line">
                “{renderInlineRuns(block.text)}”
              </p>
              {block.caption && (
                <footer className="text-xs uppercase tracking-wider text-ink-muted">
                  — {block.caption}
                </footer>
              )}
            </blockquote>
          );
        }

        if (block.type === 'list') {
          const items =
            block.items && block.items.length > 0
              ? block.items
              : (block.text || '')
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean);
          const ListTag = block.ordered ? 'ol' : 'ul';
          return (
            <ListTag
              key={block.id}
              className={`pl-6 space-y-1.5 ${bodySize} ${
                block.ordered ? 'list-decimal' : 'list-disc'
              }`}
            >
              {items.map((item, idx) => (
                <li key={idx} className="leading-relaxed">
                  {renderInlineRuns(item)}
                </li>
              ))}
            </ListTag>
          );
        }

        if (block.type === 'image' && block.imageUrl && isSafeRichUrl(block.imageUrl)) {
          return (
            <figure
              key={block.id}
              className="my-5 rounded-[4px] border border-hairline bg-surface-muted overflow-hidden"
            >
              <img
                src={block.imageUrl}
                alt={block.imageAlt || block.caption || 'Imagen ilustrativa'}
                referrerPolicy="no-referrer"
                className="w-full max-h-[460px] object-cover"
              />
              {block.caption && (
                <figcaption className="px-4 py-2.5 text-xs text-ink-muted border-t border-hairline bg-surface">
                  {block.caption}
                </figcaption>
              )}
            </figure>
          );
        }

        if (!block.text?.trim()) return null;

        return (
          <p key={block.id} className={`${bodySize} whitespace-pre-line`}>
            {renderInlineRuns(block.text)}
          </p>
        );
      })}
    </div>
  );
}
