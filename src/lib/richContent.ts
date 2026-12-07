import type { RichContentBlock, RichInlineRun } from '../types/portal';

const SAFE_HTTP_URL_RE = /^https?:\/\/[^\s<>"{}|\\^`[\]]+$/i;

export function isSafeRichUrl(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return false;
  return SAFE_HTTP_URL_RE.test(trimmed);
}

/**
 * Parsea formato inline seguro (**negrita**, _cursiva_, __subrayado__, [texto](https://url))
 * hacia nodos declarativos sin HTML crudo ni innerHTML.
 */
export function parseInlineRichText(raw: string): RichInlineRun[] {
  const input = String(raw || '');
  if (!input) return [];

  const runs: RichInlineRun[] = [];
  const tokenRegex =
    /(\*\*[^*\n]+\*\*|__[^_\n]+__|_[^_\n]+_|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      runs.push({ text: input.slice(lastIndex, match.index) });
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      runs.push({ text: token.slice(2, -2), bold: true });
    } else if (token.startsWith('__') && token.endsWith('__')) {
      runs.push({ text: token.slice(2, -2), underline: true });
    } else if (token.startsWith('_') && token.endsWith('_')) {
      runs.push({ text: token.slice(1, -1), italic: true });
    } else if (token.startsWith('[')) {
      const linkMatch = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(token);
      if (linkMatch && isSafeRichUrl(linkMatch[2])) {
        runs.push({ text: linkMatch[1], href: linkMatch[2] });
      } else {
        runs.push({ text: token });
      }
    } else {
      runs.push({ text: token });
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < input.length) {
    runs.push({ text: input.slice(lastIndex) });
  }

  return runs;
}

export function createRichBlockId(prefix = 'blk'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function plainTextToRichBlocks(text: string): RichContentBlock[] {
  const normalized = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) {
    return [
      {
        id: createRichBlockId(),
        type: 'paragraph',
        text: '',
      },
    ];
  }

  const chunks = normalized.split(/\n{2,}/);
  return chunks
    .map((chunk): RichContentBlock | null => {
      const trimmed = chunk.trim();
      if (!trimmed) return null;
      if (trimmed === '---') {
        return { id: createRichBlockId(), type: 'divider', text: '' };
      }
      if (trimmed.startsWith('## ')) {
        return {
          id: createRichBlockId(),
          type: 'heading',
          level: 2,
          text: trimmed.slice(3).trim(),
        };
      }
      if (trimmed.startsWith('### ')) {
        return {
          id: createRichBlockId(),
          type: 'heading',
          level: 3,
          text: trimmed.slice(4).trim(),
        };
      }
      if (trimmed.startsWith('> ')) {
        return {
          id: createRichBlockId(),
          type: 'quote',
          text: trimmed
            .split('\n')
            .map((line) => line.replace(/^>\s?/, ''))
            .join('\n')
            .trim(),
        };
      }
      const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
      if (lines.length > 0 && lines.every((l) => /^[-*]\s+/.test(l))) {
        return {
          id: createRichBlockId(),
          type: 'list',
          ordered: false,
          items: lines.map((l) => l.replace(/^[-*]\s+/, '').trim()),
          text: lines.map((l) => l.replace(/^[-*]\s+/, '').trim()).join('\n'),
        };
      }
      if (lines.length > 0 && lines.every((l) => /^\d+\.\s+/.test(l))) {
        return {
          id: createRichBlockId(),
          type: 'list',
          ordered: true,
          items: lines.map((l) => l.replace(/^\d+\.\s+/, '').trim()),
          text: lines.map((l) => l.replace(/^\d+\.\s+/, '').trim()).join('\n'),
        };
      }
      return {
        id: createRichBlockId(),
        type: 'paragraph',
        text: trimmed,
      };
    })
    .filter((b): b is RichContentBlock => b !== null);
}

export function richBlocksToPlainText(blocks: RichContentBlock[]): string {
  return blocks
    .map((blk) => {
      if (blk.type === 'divider') return '---';
      if (blk.type === 'image') {
        return blk.caption ? `[Imagen: ${blk.caption}]` : '[Imagen adjunta]';
      }
      if (blk.type === 'list') {
        const items = blk.items && blk.items.length > 0
          ? blk.items
          : (blk.text || '').split('\n').map((s) => s.trim()).filter(Boolean);
        return items
          .map((item, idx) => (blk.ordered ? `${idx + 1}. ${item}` : `- ${item}`))
          .join('\n');
      }
      const clean = (blk.text || '')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/__([^_]+)__/g, '$1')
        .replace(/_([^_]+)_/g, '$1')
        .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 ($2)');
      return clean.trim();
    })
    .filter(Boolean)
    .join('\n\n');
}

export function normalizeRichBlocksForStorage(
  blocks: RichContentBlock[] | undefined | null,
  fallbackText?: string,
): RichContentBlock[] {
  const source =
    Array.isArray(blocks) && blocks.length > 0
      ? blocks
      : plainTextToRichBlocks(fallbackText || '');

  return source
    .slice(0, 80)
    .map((blk): RichContentBlock => ({
      id: (blk.id || createRichBlockId()).slice(0, 64),
      type: blk.type,
      level: blk.type === 'heading' ? (blk.level === 3 ? 3 : 2) : undefined,
      ordered: blk.type === 'list' ? Boolean(blk.ordered) : undefined,
      text: String(blk.text || '').slice(0, 6000),
      items:
        blk.type === 'list'
          ? (blk.items && blk.items.length > 0
              ? blk.items
              : String(blk.text || '')
                  .split('\n')
                  .map((s) => s.trim())
                  .filter(Boolean)
            )
              .slice(0, 50)
              .map((s) => s.slice(0, 600))
          : undefined,
      caption: blk.caption ? String(blk.caption).slice(0, 300) : undefined,
      imageUrl:
        blk.type === 'image' && isSafeRichUrl(blk.imageUrl || '')
          ? String(blk.imageUrl || '').trim().slice(0, 2048)
          : undefined,
      imageAlt: blk.imageAlt ? String(blk.imageAlt).slice(0, 220) : undefined,
    }));
}
