import type {
  NewsArticleHistoryEntry,
  NewsArticleRecord,
  NewsArticleStatus,
  NewspaperFrontpageConfig,
  VideoAttachmentItem,
} from '../types/portal';

export const NEWS_STATUS_LABELS: Record<NewsArticleStatus, string> = {
  draft: 'Borrador',
  in_review: 'En revisión',
  approved: 'Aprobada',
  scheduled: 'Programada',
  published: 'Publicada',
  withdrawn: 'Retirada',
  archived: 'Archivada',
};

export const NEWS_STATUS_DESCRIPTIONS: Record<NewsArticleStatus, string> = {
  draft: 'En redacción interna, no visible en el portal público.',
  in_review: 'Enviada a revisión editorial; pendiente de dictamen u observaciones.',
  approved: 'Aprobada por editor autorizado; lista para publicación o programación.',
  scheduled: 'Programada para publicación automática en la fecha y hora indicadas.',
  published: 'Publicada y visible en el Periódico Institucional público.',
  withdrawn: 'Retirada de circulación pública; conservada únicamente en gestión interna.',
  archived: 'Archivada como edición histórica.',
};

export function parseNewsTimestampMs(isoOrDate?: string): number {
  const raw = (isoOrDate || '').trim();
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function isNewsArticleDueForAutoPublish(
  article: Pick<NewsArticleRecord, 'status' | 'scheduledAtISO' | 'scheduledAtMs'>,
  nowMs = Date.now(),
): boolean {
  if (article.status !== 'scheduled') return false;
  const ms =
    typeof article.scheduledAtMs === 'number' && article.scheduledAtMs > 0
      ? article.scheduledAtMs
      : parseNewsTimestampMs(article.scheduledAtISO);
  return ms > 0 && nowMs >= ms;
}

export function isNewsArticlePubliclyVisible(
  article: NewsArticleRecord,
  nowMs = Date.now(),
): boolean {
  if (article.status !== 'published') {
    return false;
  }
  const scheduledMs =
    typeof article.scheduledAtMs === 'number' && article.scheduledAtMs > 0
      ? article.scheduledAtMs
      : parseNewsTimestampMs(article.scheduledAtISO);
  if (scheduledMs > nowMs && !article.publishedAtISO) {
    return false;
  }
  return true;
}

export function normalizeLegacyNewsArticle(raw: NewsArticleRecord): NewsArticleRecord {
  const categoryNames =
    Array.isArray(raw.categoryNames) && raw.categoryNames.length > 0
      ? raw.categoryNames
      : raw.category
        ? [raw.category]
        : [];
  const videos: VideoAttachmentItem[] =
    Array.isArray(raw.videos) && raw.videos.length > 0
      ? raw.videos
      : raw.videoUrl
        ? [
            {
              id: 'legacy_video',
              title: 'Material audiovisual',
              url: raw.videoUrl,
              embedType: detectVideoEmbedType(raw.videoUrl),
            },
          ]
        : [];

  return {
    ...raw,
    leadSummary: raw.leadSummary ?? raw.subtitle ?? '',
    categoryNames,
    videos,
  };
}

export function detectVideoEmbedType(
  url: string,
): VideoAttachmentItem['embedType'] {
  const lower = (url || '').trim().toLowerCase();
  if (lower.includes('youtube.com/') || lower.includes('youtu.be/')) {
    return 'youtube';
  }
  if (lower.includes('vimeo.com/')) {
    return 'vimeo';
  }
  if (/\.(mp4|webm|ogg)(\?|$)/.test(lower)) {
    return 'direct_video';
  }
  return 'external_link';
}

export function buildSafeVideoEmbedUrl(url: string): string | null {
  const trimmed = (url || '').trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host.includes('youtube.com') || host.includes('youtube-nocookie.com')) {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{6,20}$/.test(v)) {
        return `https://www.youtube-nocookie.com/embed/${v}`;
      }
      const embedMatch = /^\/embed\/([a-zA-Z0-9_-]{6,20})/.exec(parsed.pathname);
      if (embedMatch) {
        return `https://www.youtube-nocookie.com/embed/${embedMatch[1]}`;
      }
    }
    if (host === 'youtu.be') {
      const id = parsed.pathname.replace(/^\//, '').split('/')[0];
      if (id && /^[a-zA-Z0-9_-]{6,20}$/.test(id)) {
        return `https://www.youtube-nocookie.com/embed/${id}`;
      }
    }
    if (host.includes('vimeo.com')) {
      const idMatch = /\/(\d{5,15})/.exec(parsed.pathname);
      if (idMatch) {
        return `https://player.vimeo.com/video/${idMatch[1]}`;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function assembleNewspaperFrontpage(input: {
  publishedArticles: NewsArticleRecord[];
  config?: NewspaperFrontpageConfig | null;
  nowMs?: number;
}): {
  leadStory: NewsArticleRecord | null;
  featuredStories: NewsArticleRecord[];
  recentStories: NewsArticleRecord[];
} {
  const nowMs = input.nowMs ?? Date.now();
  const eligible = input.publishedArticles
    .filter((a) => isNewsArticlePubliclyVisible(a, nowMs))
    .sort((a, b) => {
      const dateDiff = (b.publishedAt || '').localeCompare(a.publishedAt || '');
      if (dateDiff !== 0) return dateDiff;
      return (b.publishedAtISO || '').localeCompare(a.publishedAtISO || '');
    });

  if (eligible.length === 0) {
    return { leadStory: null, featuredStories: [], recentStories: [] };
  }

  const byId = new Map(eligible.map((a) => [a.articleId, a]));
  const cfg = input.config;

  // Respetar selección configurada si existe y sigue publicada
  let leadStory: NewsArticleRecord | null = null;
  if (cfg?.leadArticleId && byId.has(cfg.leadArticleId)) {
    leadStory = byId.get(cfg.leadArticleId)!;
  } else {
    leadStory = eligible[0];
  }

  const featuredStories: NewsArticleRecord[] = [];
  const usedIds = new Set<string>(leadStory ? [leadStory.articleId] : []);

  if (cfg?.featuredArticleIds && cfg.featuredArticleIds.length > 0) {
    for (const fid of cfg.featuredArticleIds) {
      if (!usedIds.has(fid) && byId.has(fid)) {
        featuredStories.push(byId.get(fid)!);
        usedIds.add(fid);
      }
    }
  } else {
    for (const art of eligible) {
      if (!usedIds.has(art.articleId) && featuredStories.length < 3) {
        featuredStories.push(art);
        usedIds.add(art.articleId);
      }
    }
  }

  const recentLimit =
    cfg && cfg.recentLimit > 0 ? Math.min(24, cfg.recentLimit) : 9;

  let recentPool: NewsArticleRecord[] = [];
  if (
    cfg?.recentOrder === 'manual' &&
    cfg.selectedArticleIds &&
    cfg.selectedArticleIds.length > 0
  ) {
    for (const sid of cfg.selectedArticleIds) {
      if (!usedIds.has(sid) && byId.has(sid)) {
        recentPool.push(byId.get(sid)!);
        usedIds.add(sid);
      }
    }
    for (const art of eligible) {
      if (!usedIds.has(art.articleId)) {
        recentPool.push(art);
        usedIds.add(art.articleId);
      }
    }
  } else {
    recentPool = eligible.filter((a) => !usedIds.has(a.articleId));
  }

  if (cfg?.visibleSectionIds && cfg.visibleSectionIds.length > 0) {
    const allowedSections = new Set(cfg.visibleSectionIds);
    recentPool = recentPool.filter(
      (a) => !a.sectionId || allowedSections.has(a.sectionId),
    );
  }

  return {
    leadStory,
    featuredStories,
    recentStories: recentPool.slice(0, recentLimit),
  };
}

export function getAllowedNextNewsTransitions(
  currentStatus: NewsArticleStatus,
): NewsArticleStatus[] {
  switch (currentStatus) {
    case 'draft':
      return ['in_review', 'approved', 'scheduled', 'published', 'archived'];
    case 'in_review':
      return ['draft', 'approved', 'scheduled', 'published', 'archived'];
    case 'approved':
      return ['draft', 'in_review', 'scheduled', 'published', 'archived'];
    case 'scheduled':
      return ['draft', 'approved', 'published', 'withdrawn', 'archived'];
    case 'published':
      return ['withdrawn', 'archived', 'draft'];
    case 'withdrawn':
      return ['draft', 'approved', 'published', 'archived'];
    case 'archived':
      return ['draft', 'published'];
    default:
      return ['draft'];
  }
}

export function buildNewsHistoryEntry(input: {
  action: NewsArticleHistoryEntry['action'];
  fromStatus: string;
  toStatus: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  note: string;
  atISO?: string;
}): NewsArticleHistoryEntry {
  return {
    action: input.action,
    fromStatus: input.fromStatus,
    toStatus: input.toStatus,
    actorUid: input.actorUid,
    actorName: input.actorName || input.actorEmail,
    actorEmail: input.actorEmail,
    note: input.note,
    atISO: input.atISO || new Date().toISOString(),
  };
}
