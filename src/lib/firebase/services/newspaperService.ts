import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../config';
import { handleFirestoreError, OperationType } from '../errorHandler';
import { uploadProtectedFile } from '../storage';
import {
  buildNewsHistoryEntry,
  detectVideoEmbedType,
  isNewsArticleDueForAutoPublish,
  isNewsArticlePubliclyVisible,
  normalizeLegacyNewsArticle,
} from '../../newspaperLogic';
import {
  normalizeRichBlocksForStorage,
  richBlocksToPlainText,
} from '../../richContent';
import {
  FIELD_LIMITS,
  generateSafeId,
  isSafeHttpUrl,
  sanitizeText,
} from '../../validation/schemas';
import { writeAuditLog } from './adminService';
import type {
  EditorialAttachmentItem,
  EditorialExternalLinkItem,
  MediaGalleryItem,
  NewsArticleRecord,
  NewsArticleStatus,
  NewspaperCategoryRecord,
  NewspaperFrontpageConfig,
  NewspaperSectionRecord,
  RichContentBlock,
  VideoAttachmentItem,
} from '../../../types/portal';

function toMillis(ts: { toMillis?: () => number } | null | undefined): number {
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

async function getIdTokenOrThrow(): Promise<string> {
  const current = auth.currentUser;
  if (!current) {
    throw new Error('Se requiere una sesión autenticada.');
  }
  return current.getIdToken();
}

async function validateNewspaperActionOnServer(payload: {
  operation: 'article' | 'catalog' | 'frontpage';
  targetStatus?: NewsArticleStatus;
  scheduledAtISO?: string;
}): Promise<{
  operatorName: string;
  operatorEmail: string;
  serverNowISO: string;
  scheduledAtMs?: number;
}> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/newspaper/validate-action', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    operatorName?: string;
    operatorEmail?: string;
    serverNowISO?: string;
    scheduledAtMs?: number;
  };
  if (!res.ok) {
    throw new Error(
      data.error || 'El servidor rechazó la operación en el Periódico Institucional.',
    );
  }
  return {
    operatorName: data.operatorName || '',
    operatorEmail: data.operatorEmail || '',
    serverNowISO: data.serverNowISO || new Date().toISOString(),
    scheduledAtMs: data.scheduledAtMs,
  };
}

export async function uploadNewspaperAsset(
  file: File,
): Promise<{ downloadUrl: string; storagePath: string; fileName: string; mimeType: string }> {
  const uploaded = await uploadProtectedFile('public/newspaper', file);
  return {
    downloadUrl: uploaded.downloadUrl,
    storagePath: uploaded.storagePath,
    fileName: uploaded.fileName,
    mimeType: file.type || 'application/octet-stream',
  };
}

export async function fetchAllNewsArticles(): Promise<NewsArticleRecord[]> {
  const path = 'newsArticles';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => normalizeLegacyNewsArticle(d.data() as NewsArticleRecord))
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublicPublishedNewsArticles(): Promise<NewsArticleRecord[]> {
  const path = 'newsArticles';
  try {
    const q = query(collection(db, path), where('status', '==', 'published'));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => normalizeLegacyNewsArticle(d.data() as NewsArticleRecord))
      .filter((art) => isNewsArticlePubliclyVisible(art))
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublicArchivedNewsArticles(): Promise<NewsArticleRecord[]> {
  const path = 'newsArticles';
  try {
    const q = query(collection(db, path), where('status', '==', 'archived'));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => normalizeLegacyNewsArticle(d.data() as NewsArticleRecord))
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface SaveNewspaperArticleInput {
  articleId?: string;
  headline: string;
  subtitle: string;
  leadSummary: string;
  sectionId: string;
  sectionName: string;
  category: string;
  categoryIds: string[];
  categoryNames: string[];
  contentBlocks: RichContentBlock[];
  fallbackContent?: string;
  mainImageUrl: string;
  mainImageCaption: string;
  gallery: MediaGalleryItem[];
  videos: VideoAttachmentItem[];
  externalLinks: EditorialExternalLinkItem[];
  pdfAttachments: EditorialAttachmentItem[];
  authorOrDepartment: string;
  status: NewsArticleStatus;
  publishedAt: string;
  scheduledAtISO?: string;
  reviewNotes?: string;
  historyNote?: string;
  actorUid: string;
  actorEmail: string;
}

export async function saveNewspaperArticle(
  input: SaveNewspaperArticleInput,
): Promise<string> {
  const serverAuth = await validateNewspaperActionOnServer({
    operation: 'article',
    targetStatus: input.status,
    scheduledAtISO: input.scheduledAtISO,
  });

  const normalizedBlocks = normalizeRichBlocksForStorage(
    input.contentBlocks,
    input.fallbackContent,
  );
  const plainContent = sanitizeText(
    richBlocksToPlainText(normalizedBlocks) || input.fallbackContent || '',
    FIELD_LIMITS.articleContentMax,
  );

  if (sanitizeText(input.headline, 220).length < 3) {
    throw new Error('El titular debe tener al menos 3 caracteres.');
  }
  if (plainContent.length < 10) {
    throw new Error('El cuerpo editorial debe tener al menos 10 caracteres efectivos.');
  }

  const urlsToValidate: string[] = [
    input.mainImageUrl,
    ...input.gallery.map((g) => g.url),
    ...input.videos.map((v) => v.url),
    ...input.externalLinks.map((l) => l.url),
    ...input.pdfAttachments.map((p) => p.url),
  ];
  for (const url of urlsToValidate) {
    if (url && !isSafeHttpUrl(url)) {
      throw new Error(
        'Todas las URLs de imágenes, videos, enlaces externos y PDFs deben usar HTTP o HTTPS.',
      );
    }
  }

  const cleanVideos: VideoAttachmentItem[] = input.videos
    .filter((v) => v.url.trim())
    .slice(0, 15)
    .map((v) => ({
      id: v.id || generateSafeId('vid'),
      title: sanitizeText(v.title || 'Material audiovisual', 140),
      url: v.url.trim().slice(0, 2048),
      embedType: v.embedType || detectVideoEmbedType(v.url),
    }));

  const cleanGallery: MediaGalleryItem[] = input.gallery
    .filter((g) => g.url.trim())
    .slice(0, 30)
    .map((g) => ({
      id: g.id || generateSafeId('gal'),
      url: g.url.trim().slice(0, 2048),
      caption: sanitizeText(g.caption || '', 260),
      alt: sanitizeText(g.alt || g.caption || input.headline, 180),
    }));

  const cleanPdfs: EditorialAttachmentItem[] = input.pdfAttachments
    .filter((p) => p.url.trim())
    .slice(0, 20)
    .map((p) => ({
      id: p.id || generateSafeId('pdf'),
      title: sanitizeText(p.title || p.fileName || 'Documento adjunto', 160),
      url: p.url.trim().slice(0, 2048),
      fileName: sanitizeText(p.fileName || 'adjunto.pdf', 160),
      storagePath: sanitizeText(p.storagePath || '', 512),
      mimeType: sanitizeText(p.mimeType || 'application/pdf', 80),
    }));

  const cleanLinks: EditorialExternalLinkItem[] = input.externalLinks
    .filter((l) => l.url.trim())
    .slice(0, 20)
    .map((l) => ({
      id: l.id || generateSafeId('lnk'),
      label: sanitizeText(l.label || 'Enlace de referencia', 160),
      url: l.url.trim().slice(0, 2048),
    }));

  const primaryCategoryLabel = sanitizeText(
    input.categoryNames[0] || input.category || input.sectionName || 'General',
    80,
  );
  const articleId = input.articleId?.trim() || generateSafeId('news');
  const path = `newsArticles/${articleId}`;
  const nowISO = serverAuth.serverNowISO;
  const actorName = serverAuth.operatorName || input.actorEmail;

  try {
    const ref = doc(db, 'newsArticles', articleId);
    const snap = await getDoc(ref);
    const existing = snap.exists() ? (snap.data() as NewsArticleRecord) : null;
    const prevStatus = existing?.status || 'draft';

    const historyAction: Parameters<typeof buildNewsHistoryEntry>[0]['action'] = !existing
      ? input.status === 'published'
        ? 'published'
        : input.status === 'scheduled'
          ? 'scheduled'
          : 'created'
      : input.status === 'in_review'
        ? 'submitted_review'
        : input.status === 'approved'
          ? 'approved'
          : input.status === 'scheduled'
            ? 'scheduled'
            : input.status === 'published'
              ? 'published'
              : input.status === 'withdrawn'
                ? 'withdrawn'
                : input.status === 'archived'
                  ? 'archived'
                  : prevStatus === 'in_review' && input.status === 'draft'
                    ? 'returned_draft'
                    : 'edited';

    const historyEntry = buildNewsHistoryEntry({
      action: historyAction,
      fromStatus: existing ? prevStatus : 'new',
      toStatus: input.status,
      actorUid: input.actorUid,
      actorName,
      actorEmail: serverAuth.operatorEmail || input.actorEmail,
      note:
        sanitizeText(input.historyNote || '', 320) ||
        (existing
          ? `Actualización editorial (${prevStatus} → ${input.status}).`
          : `Publicación creada en estado ${input.status}.`),
      atISO: nowISO,
    });

    const nextHistory = [...(existing?.history || []).slice(-55), historyEntry];

    const payload: Record<string, unknown> = {
      articleId,
      headline: sanitizeText(input.headline, 220),
      subtitle: sanitizeText(input.subtitle || '', 320),
      leadSummary: sanitizeText(input.leadSummary || '', 800),
      sectionId: sanitizeText(input.sectionId || '', 128),
      sectionName: sanitizeText(input.sectionName || '', 120),
      category: primaryCategoryLabel.length >= 2 ? primaryCategoryLabel : 'General',
      categoryIds: input.categoryIds.slice(0, 15),
      categoryNames: input.categoryNames.slice(0, 15).map((c) => sanitizeText(c, 120)),
      content: plainContent,
      contentBlocks: normalizedBlocks,
      mainImageUrl: input.mainImageUrl.trim().slice(0, 2048),
      mainImageCaption: sanitizeText(input.mainImageCaption || '', 320),
      gallery: cleanGallery,
      videoUrl: cleanVideos[0]?.url || '',
      videos: cleanVideos,
      externalUrl: cleanLinks[0]?.url || '',
      externalLinks: cleanLinks,
      pdfUrl: cleanPdfs[0]?.url || '',
      pdfAttachments: cleanPdfs,
      authorOrDepartment: sanitizeText(input.authorOrDepartment, 160),
      status: input.status,
      publishedAt: sanitizeText(
        input.publishedAt ||
          (input.status === 'published' ? nowISO.slice(0, 10) : ''),
        40,
      ),
      publishedAtISO:
        input.status === 'published'
          ? existing?.publishedAtISO || nowISO
          : existing?.publishedAtISO || '',
      scheduledAtISO:
        input.status === 'scheduled'
          ? sanitizeText(input.scheduledAtISO || '', 40)
          : '',
      scheduledAtMs:
        input.status === 'scheduled' ? Number(serverAuth.scheduledAtMs || 0) : 0,
      reviewNotes: sanitizeText(input.reviewNotes ?? existing?.reviewNotes ?? '', 2000),
      reviewedByUid:
        input.status === 'approved' ||
        (prevStatus === 'in_review' && input.status === 'draft')
          ? input.actorUid
          : existing?.reviewedByUid || '',
      reviewedByName:
        input.status === 'approved' ||
        (prevStatus === 'in_review' && input.status === 'draft')
          ? actorName
          : existing?.reviewedByName || '',
      reviewedAtISO:
        input.status === 'approved' ||
        (prevStatus === 'in_review' && input.status === 'draft')
          ? nowISO
          : existing?.reviewedAtISO || '',
      approvedByUid:
        input.status === 'approved' ? input.actorUid : existing?.approvedByUid || '',
      approvedByName:
        input.status === 'approved' ? actorName : existing?.approvedByName || '',
      approvedAtISO:
        input.status === 'approved' ? nowISO : existing?.approvedAtISO || '',
      publishedByUid:
        input.status === 'published'
          ? existing?.publishedByUid || input.actorUid
          : existing?.publishedByUid || '',
      publishedByName:
        input.status === 'published'
          ? existing?.publishedByName || actorName
          : existing?.publishedByName || '',
      withdrawnAtISO:
        input.status === 'withdrawn' ? nowISO : existing?.withdrawnAtISO || '',
      withdrawnByUid:
        input.status === 'withdrawn' ? input.actorUid : existing?.withdrawnByUid || '',
      archivedAtISO:
        input.status === 'archived' ? nowISO : existing?.archivedAtISO || '',
      archivedByUid:
        input.status === 'archived' ? input.actorUid : existing?.archivedByUid || '',
      lastEditedByUid: input.actorUid,
      lastEditedByName: actorName,
      lastEditedAtISO: nowISO,
      history: nextHistory,
      updatedAt: serverTimestamp(),
    };

    if (existing) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        createdByUid: input.actorUid,
        createdByName: actorName,
        createdAt: serverTimestamp(),
      });
    }

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `news_${historyAction}`,
      module: 'newspaper',
      targetCollection: 'newsArticles',
      targetId: articleId,
      summary: `Publicación "${payload.headline}" (${prevStatus} → ${input.status}).`,
      overrideContext: { operatorName: actorName },
    });

    return articleId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function transitionNewspaperArticleStatus(input: {
  article: NewsArticleRecord;
  nextStatus: NewsArticleStatus;
  scheduledAtISO?: string;
  reviewNotes?: string;
  historyNote?: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const serverAuth = await validateNewspaperActionOnServer({
    operation: 'article',
    targetStatus: input.nextStatus,
    scheduledAtISO: input.scheduledAtISO,
  });

  const nowISO = serverAuth.serverNowISO;
  const actorName = serverAuth.operatorName || input.actorEmail;
  const prevStatus = input.article.status;
  const path = `newsArticles/${input.article.articleId}`;

  const action: Parameters<typeof buildNewsHistoryEntry>[0]['action'] =
    input.nextStatus === 'in_review'
      ? 'submitted_review'
      : input.nextStatus === 'approved'
        ? 'approved'
        : input.nextStatus === 'scheduled'
          ? 'scheduled'
          : input.nextStatus === 'published'
            ? 'published'
            : input.nextStatus === 'withdrawn'
              ? 'withdrawn'
              : input.nextStatus === 'archived'
                ? 'archived'
                : 'returned_draft';

  const historyEntry = buildNewsHistoryEntry({
    action,
    fromStatus: prevStatus,
    toStatus: input.nextStatus,
    actorUid: input.actorUid,
    actorName,
    actorEmail: serverAuth.operatorEmail || input.actorEmail,
    note:
      sanitizeText(input.historyNote || input.reviewNotes || '', 320) ||
      `Transición editorial (${prevStatus} → ${input.nextStatus}).`,
    atISO: nowISO,
  });

  try {
    await updateDoc(doc(db, 'newsArticles', input.article.articleId), {
      status: input.nextStatus,
      publishedAt:
        input.nextStatus === 'published'
          ? input.article.publishedAt || nowISO.slice(0, 10)
          : input.article.publishedAt || '',
      publishedAtISO:
        input.nextStatus === 'published'
          ? nowISO
          : input.article.publishedAtISO || '',
      scheduledAtISO:
        input.nextStatus === 'scheduled'
          ? sanitizeText(input.scheduledAtISO || '', 40)
          : '',
      scheduledAtMs:
        input.nextStatus === 'scheduled'
          ? Number(serverAuth.scheduledAtMs || 0)
          : 0,
      ...(input.reviewNotes !== undefined
        ? { reviewNotes: sanitizeText(input.reviewNotes, 2000) }
        : {}),
      ...(input.nextStatus === 'approved' ||
      (prevStatus === 'in_review' && input.nextStatus === 'draft')
        ? {
            reviewedByUid: input.actorUid,
            reviewedByName: actorName,
            reviewedAtISO: nowISO,
          }
        : {}),
      ...(input.nextStatus === 'approved'
        ? {
            approvedByUid: input.actorUid,
            approvedByName: actorName,
            approvedAtISO: nowISO,
          }
        : {}),
      ...(input.nextStatus === 'published'
        ? {
            publishedByUid: input.actorUid,
            publishedByName: actorName,
          }
        : {}),
      ...(input.nextStatus === 'withdrawn'
        ? {
            withdrawnByUid: input.actorUid,
            withdrawnAtISO: nowISO,
          }
        : {}),
      ...(input.nextStatus === 'archived'
        ? {
            archivedByUid: input.actorUid,
            archivedAtISO: nowISO,
          }
        : {}),
      lastEditedByUid: input.actorUid,
      lastEditedByName: actorName,
      lastEditedAtISO: nowISO,
      history: [...(input.article.history || []).slice(-55), historyEntry],
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `news_${action}`,
      module: 'newspaper',
      targetCollection: 'newsArticles',
      targetId: input.article.articleId,
      summary: `Publicación "${input.article.headline}" pasó de ${prevStatus} a ${input.nextStatus}.`,
      overrideContext: { operatorName: actorName },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function promoteDueScheduledNewsArticles(
  articles: NewsArticleRecord[],
  actorUid: string,
  actorEmail: string,
): Promise<number> {
  const due = articles.filter((a) => isNewsArticleDueForAutoPublish(a));
  let promoted = 0;
  for (const art of due) {
    try {
      await transitionNewspaperArticleStatus({
        article: art,
        nextStatus: 'published',
        historyNote: 'Publicación programada ejecutada automáticamente al cumplirse fecha y hora.',
        actorUid,
        actorEmail,
      });
      promoted += 1;
    } catch {
      // Si el usuario actual no posee permiso de publicación, no se promueve
    }
  }
  return promoted;
}

export async function deleteNewspaperArticle(
  article: NewsArticleRecord,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  await validateNewspaperActionOnServer({
    operation: 'article',
    targetStatus: 'withdrawn',
  });
  const path = `newsArticles/${article.articleId}`;
  try {
    await deleteDoc(doc(db, 'newsArticles', article.articleId));
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'news_delete',
      module: 'newspaper',
      targetCollection: 'newsArticles',
      targetId: article.articleId,
      summary: `Publicación "${article.headline}" (${article.articleId}) eliminada.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchNewspaperSections(
  onlyActive = false,
): Promise<NewspaperSectionRecord[]> {
  const path = 'newspaperSections';
  try {
    const q = onlyActive
      ? query(collection(db, path), where('status', '==', 'active'))
      : collection(db, path);
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as NewspaperSectionRecord)
      .sort((a, b) => a.orderIndex - b.orderIndex || a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveNewspaperSection(input: {
  sectionId?: string;
  code: string;
  name: string;
  description: string;
  orderIndex: number;
  status: NewspaperSectionRecord['status'];
  actorUid: string;
  actorEmail: string;
}): Promise<string> {
  const serverAuth = await validateNewspaperActionOnServer({ operation: 'catalog' });
  const sectionId = input.sectionId?.trim() || generateSafeId('nsec');
  const path = `newspaperSections/${sectionId}`;
  try {
    const ref = doc(db, 'newspaperSections', sectionId);
    const snap = await getDoc(ref);
    const payload = {
      sectionId,
      code: sanitizeText(input.code, 48).toUpperCase(),
      name: sanitizeText(input.name, 120),
      description: sanitizeText(input.description, 600),
      orderIndex: Math.max(0, Math.min(1000, Math.floor(input.orderIndex || 0))),
      status: input.status,
      updatedByUid: input.actorUid,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        createdByUid: input.actorUid,
        createdAt: serverTimestamp(),
      });
    }
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: snap.exists() ? 'update_newspaper_section' : 'create_newspaper_section',
      module: 'newspaper',
      targetCollection: 'newspaperSections',
      targetId: sectionId,
      summary: `Sección editorial "${payload.name}" (${payload.code}) en estado ${payload.status}.`,
      overrideContext: { operatorName: serverAuth.operatorName },
    });
    return sectionId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchNewspaperCategories(
  onlyActive = false,
): Promise<NewspaperCategoryRecord[]> {
  const path = 'newspaperCategories';
  try {
    const q = onlyActive
      ? query(collection(db, path), where('status', '==', 'active'))
      : collection(db, path);
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as NewspaperCategoryRecord)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveNewspaperCategory(input: {
  categoryId?: string;
  code: string;
  name: string;
  description: string;
  sectionId: string;
  status: NewspaperCategoryRecord['status'];
  actorUid: string;
  actorEmail: string;
}): Promise<string> {
  const serverAuth = await validateNewspaperActionOnServer({ operation: 'catalog' });
  const categoryId = input.categoryId?.trim() || generateSafeId('ncat');
  const path = `newspaperCategories/${categoryId}`;
  try {
    const ref = doc(db, 'newspaperCategories', categoryId);
    const snap = await getDoc(ref);
    const payload = {
      categoryId,
      code: sanitizeText(input.code, 48).toUpperCase(),
      name: sanitizeText(input.name, 120),
      description: sanitizeText(input.description, 600),
      sectionId: sanitizeText(input.sectionId || '', 128),
      status: input.status,
      updatedByUid: input.actorUid,
      updatedAt: serverTimestamp(),
    };
    if (snap.exists()) {
      await updateDoc(ref, payload);
    } else {
      await setDoc(ref, {
        ...payload,
        createdByUid: input.actorUid,
        createdAt: serverTimestamp(),
      });
    }
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: snap.exists() ? 'update_newspaper_category' : 'create_newspaper_category',
      module: 'newspaper',
      targetCollection: 'newspaperCategories',
      targetId: categoryId,
      summary: `Categoría editorial "${payload.name}" (${payload.code}) en estado ${payload.status}.`,
      overrideContext: { operatorName: serverAuth.operatorName },
    });
    return categoryId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchNewspaperFrontpageConfig(): Promise<NewspaperFrontpageConfig | null> {
  const path = 'newspaperConfig/frontpage';
  try {
    const snap = await getDoc(doc(db, 'newspaperConfig', 'frontpage'));
    return snap.exists() ? (snap.data() as NewspaperFrontpageConfig) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveNewspaperFrontpageConfig(input: {
  leadArticleId: string;
  featuredArticleIds: string[];
  recentOrder: 'publishedAt_desc' | 'manual';
  recentLimit: number;
  visibleSectionIds: string[];
  selectedArticleIds: string[];
  showArchiveSection: boolean;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const serverAuth = await validateNewspaperActionOnServer({ operation: 'frontpage' });
  const path = 'newspaperConfig/frontpage';
  try {
    await setDoc(doc(db, 'newspaperConfig', 'frontpage'), {
      configId: 'frontpage',
      leadArticleId: sanitizeText(input.leadArticleId || '', 128),
      featuredArticleIds: input.featuredArticleIds.slice(0, 12),
      recentOrder: input.recentOrder,
      recentLimit: Math.max(1, Math.min(30, Math.floor(input.recentLimit || 9))),
      visibleSectionIds: input.visibleSectionIds.slice(0, 30),
      selectedArticleIds: input.selectedArticleIds.slice(0, 30),
      showArchiveSection: Boolean(input.showArchiveSection),
      updatedByUid: input.actorUid,
      updatedByName: serverAuth.operatorName || input.actorEmail,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'update_newspaper_frontpage',
      module: 'newspaper',
      targetCollection: 'newspaperConfig',
      targetId: 'frontpage',
      summary: 'Configuración editorial de portada del Periódico Institucional actualizada.',
      overrideContext: { operatorName: serverAuth.operatorName },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
