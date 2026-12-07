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
  buildCommunicationHistoryEntry,
  buildCommunicationIndexedFlags,
  isCommunicationDueForAutoPublish,
  isCommunicationPublicPortalVisible,
  isUserEligibleForCommunication,
  resolveCommunicationAudienceType,
  resolveCommunicationPlacement,
} from '../../communicationsLogic';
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
  AccountCategory,
  CommunicationAudienceType,
  CommunicationCategoryRecord,
  CommunicationExpiryBehavior,
  CommunicationPlacement,
  CommunicationReadAckRecord,
  CommunicationStatus,
  CommunicationTypeRecord,
  EditorialAttachmentItem,
  EditorialExternalLinkItem,
  OfficialCommunicationRecord,
  RichContentBlock,
  UserAccountRecord,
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

async function validateCommunicationActionOnServer(payload: {
  operation: 'communication' | 'catalog';
  targetStatus?: CommunicationStatus;
  audienceType?: CommunicationAudienceType;
  placement?: CommunicationPlacement;
  issuerEntityId?: string;
  issuerAuthorityId?: string;
  issuingAuthority?: string;
  scheduledAtISO?: string;
  validFromISO?: string;
  validUntilISO?: string;
  audienceChanged?: boolean;
}): Promise<{
  entityId: string;
  entityName: string;
  authorityId: string;
  authorityName: string;
  authorityTitle: string;
  issuingAuthority: string;
  scheduledAtMs: number;
  validUntilMs: number;
  operatorName: string;
  operatorEmail: string;
  serverNowISO: string;
}> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/communications/validate-action', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as {
    error?: string;
    entityId?: string;
    entityName?: string;
    authorityId?: string;
    authorityName?: string;
    authorityTitle?: string;
    issuingAuthority?: string;
    scheduledAtMs?: number;
    validUntilMs?: number;
    operatorName?: string;
    operatorEmail?: string;
    serverNowISO?: string;
  };
  if (!res.ok) {
    throw new Error(
      data.error || 'El servidor rechazó la operación en Comunicados Oficiales.',
    );
  }
  return {
    entityId: data.entityId || '',
    entityName: data.entityName || '',
    authorityId: data.authorityId || '',
    authorityName: data.authorityName || '',
    authorityTitle: data.authorityTitle || '',
    issuingAuthority: data.issuingAuthority || payload.issuingAuthority || '',
    scheduledAtMs: Number(data.scheduledAtMs || 0),
    validUntilMs: Number(data.validUntilMs || 0),
    operatorName: data.operatorName || '',
    operatorEmail: data.operatorEmail || '',
    serverNowISO: data.serverNowISO || new Date().toISOString(),
  };
}

export async function uploadCommunicationAsset(input: {
  file: File;
  commId?: string;
  isPublicPlacement: boolean;
}): Promise<{ downloadUrl: string; storagePath: string; fileName: string; mimeType: string }> {
  const safeId = input.commId?.trim() || generateSafeId('comm');
  const folder = input.isPublicPlacement
    ? `public/institutional/communications-${safeId}`
    : `private/communications/${safeId}`;
  const uploaded = await uploadProtectedFile(folder, input.file);
  return {
    downloadUrl: uploaded.downloadUrl,
    storagePath: uploaded.storagePath,
    fileName: uploaded.fileName,
    mimeType: input.file.type || 'application/octet-stream',
  };
}

export async function fetchAllOfficialCommunications(): Promise<
  OfficialCommunicationRecord[]
> {
  const path = 'communications';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as OfficialCommunicationRecord)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublicPortalCommunications(): Promise<
  OfficialCommunicationRecord[]
> {
  const path = 'communications';
  try {
    const q = query(
      collection(db, path),
      where('status', '==', 'published'),
      where('audience', '==', 'public'),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as OfficialCommunicationRecord)
      .filter((c) => isCommunicationPublicPortalVisible(c))
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMemberEligibleCommunications(
  account: UserAccountRecord,
  activeStatusIds: string[],
): Promise<OfficialCommunicationRecord[]> {
  const path = 'communications';
  const merged = new Map<string, OfficialCommunicationRecord>();

  const queriesToRun: Promise<OfficialCommunicationRecord[]>[] = [
    getDocs(
      query(
        collection(db, path),
        where('status', '==', 'published'),
        where('audience', '==', 'public'),
      ),
    ).then((s) => s.docs.map((d) => d.data() as OfficialCommunicationRecord)),
    getDocs(
      query(collection(db, path), where('publishedForAllRegistered', '==', true)),
    ).then((s) => s.docs.map((d) => d.data() as OfficialCommunicationRecord)),
    getDocs(
      query(
        collection(db, path),
        where('publishedTargetCategories', 'array-contains', account.accountCategory),
      ),
    ).then((s) => s.docs.map((d) => d.data() as OfficialCommunicationRecord)),
    getDocs(
      query(
        collection(db, path),
        where('publishedTargetUids', 'array-contains', account.uid),
      ),
    ).then((s) => s.docs.map((d) => d.data() as OfficialCommunicationRecord)),
  ];

  if (account.isCitizen) {
    queriesToRun.push(
      getDocs(
        query(
          collection(db, path),
          where('status', '==', 'published'),
          where('audience', '==', 'citizens'),
        ),
      ).then((s) => s.docs.map((d) => d.data() as OfficialCommunicationRecord)),
    );
  }

  const candidateStatusIds = Array.from(
    new Set(
      [
        ...(account.institutionalStatusIds || []),
        ...(account.institutionalStatusId ? [account.institutionalStatusId] : []),
      ].filter(Boolean),
    ),
  ).slice(0, 6);

  for (const stId of candidateStatusIds) {
    queriesToRun.push(
      getDocs(
        query(
          collection(db, path),
          where('publishedTargetStatuses', 'array-contains', stId),
        ),
      ).then((s) => s.docs.map((d) => d.data() as OfficialCommunicationRecord)),
    );
  }

  const settled = await Promise.allSettled(queriesToRun);
  for (const res of settled) {
    if (res.status === 'fulfilled') {
      for (const item of res.value) {
        merged.set(item.commId, item);
      }
    }
  }

  return Array.from(merged.values())
    .filter((comm) => {
      if (!isUserEligibleForCommunication(comm, account, activeStatusIds)) {
        return false;
      }
      const audienceType = resolveCommunicationAudienceType(comm);
      const placement = resolveCommunicationPlacement(comm);
      if (audienceType === 'public' && placement === 'portal_public') {
        // Comunicados configurados exclusivamente para el portal público no saturan la bandeja privada salvo que indiquen ambos
        return false;
      }
      return true;
    })
    .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
}

export interface SaveOfficialCommunicationInput {
  commId?: string;
  referenceCode: string;
  title: string;
  contentBlocks: RichContentBlock[];
  fallbackBody?: string;
  communicationTypeId: string;
  communicationTypeName: string;
  categoryId: string;
  categoryName: string;
  issuerEntityId: string;
  issuerAuthorityId: string;
  legacyIssuingAuthority?: string;
  letterheadImageUrl: string;
  attachments: EditorialAttachmentItem[];
  externalLinks: EditorialExternalLinkItem[];
  audienceType: CommunicationAudienceType;
  placement: CommunicationPlacement;
  targetAccountCategories: AccountCategory[];
  targetStatusIds: string[];
  targetUids: string[];
  targetUserLabels: string[];
  status: CommunicationStatus;
  publishedAt: string;
  scheduledAtISO?: string;
  validFromISO?: string;
  validUntilISO?: string;
  expiryBehavior: CommunicationExpiryBehavior;
  requireReadAck: boolean;
  reviewNotes?: string;
  historyNote?: string;
  actorUid: string;
  actorEmail: string;
}

export async function saveOfficialCommunication(
  input: SaveOfficialCommunicationInput,
): Promise<string> {
  const normalizedBlocks = normalizeRichBlocksForStorage(
    input.contentBlocks,
    input.fallbackBody,
  );
  const plainBody = sanitizeText(
    richBlocksToPlainText(normalizedBlocks) || input.fallbackBody || '',
    FIELD_LIMITS.articleContentMax,
  );

  if (sanitizeText(input.referenceCode, 64).length < 2) {
    throw new Error('El número o código de referencia es obligatorio (mín. 2 caracteres).');
  }
  if (sanitizeText(input.title, 220).length < 3) {
    throw new Error('El título del comunicado debe tener al menos 3 caracteres.');
  }
  if (plainBody.length < 10) {
    throw new Error('El cuerpo del comunicado debe tener al menos 10 caracteres.');
  }

  for (const url of [
    input.letterheadImageUrl,
    ...input.attachments.map((a) => a.url),
    ...input.externalLinks.map((l) => l.url),
  ]) {
    if (url && !isSafeHttpUrl(url)) {
      throw new Error('Todas las URLs de membrete, adjuntos o enlaces deben usar HTTP o HTTPS.');
    }
  }

  const commId = input.commId?.trim() || generateSafeId('comm');
  const path = `communications/${commId}`;

  const ref = doc(db, 'communications', commId);
  const snap = await getDoc(ref).catch(() => null);
  const existing = snap && snap.exists() ? (snap.data() as OfficialCommunicationRecord) : null;

  const prevAudienceType = existing
    ? resolveCommunicationAudienceType(existing)
    : 'public';
  const prevPlacement = existing
    ? resolveCommunicationPlacement(existing)
    : 'portal_public';
  const audienceChanged = existing
    ? prevAudienceType !== input.audienceType ||
      prevPlacement !== input.placement ||
      JSON.stringify(existing.targetAccountCategories || []) !==
        JSON.stringify(input.targetAccountCategories) ||
      JSON.stringify(existing.targetStatusIds || []) !==
        JSON.stringify(input.targetStatusIds) ||
      JSON.stringify(existing.targetUids || []) !== JSON.stringify(input.targetUids) ||
      Boolean(existing.requireReadAck) !== Boolean(input.requireReadAck)
    : input.audienceType !== 'public' ||
      input.placement !== 'portal_public' ||
      input.targetAccountCategories.length > 0 ||
      input.targetStatusIds.length > 0 ||
      input.targetUids.length > 0 ||
      Boolean(input.requireReadAck);

  const serverAuth = await validateCommunicationActionOnServer({
    operation: 'communication',
    targetStatus: input.status,
    audienceType: input.audienceType,
    placement: input.placement,
    issuerEntityId: input.issuerEntityId,
    issuerAuthorityId: input.issuerAuthorityId,
    issuingAuthority: input.legacyIssuingAuthority,
    scheduledAtISO: input.scheduledAtISO,
    validFromISO: input.validFromISO,
    validUntilISO: input.validUntilISO,
    audienceChanged,
  });

  const indexedFlags = buildCommunicationIndexedFlags({
    status: input.status,
    audienceType: input.audienceType,
    targetAccountCategories: input.targetAccountCategories,
    targetStatusIds: input.targetStatusIds,
    targetUids: input.targetUids,
  });

  const nowISO = serverAuth.serverNowISO;
  const actorName = serverAuth.operatorName || input.actorEmail;
  const prevStatus = existing?.status || 'draft';

  const historyAction: Parameters<typeof buildCommunicationHistoryEntry>[0]['action'] = !existing
    ? input.status === 'published'
      ? 'published'
      : input.status === 'scheduled'
        ? 'scheduled'
        : 'created'
    : input.status === 'pending_review'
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
                : prevStatus === 'pending_review' && input.status === 'draft'
                  ? 'returned_draft'
                  : 'edited';

  const historyEntry = buildCommunicationHistoryEntry({
    action: historyAction,
    fromStatus: existing ? prevStatus : 'new',
    toStatus: input.status,
    actorUid: input.actorUid,
    actorName,
    actorEmail: serverAuth.operatorEmail || input.actorEmail,
    note:
      sanitizeText(input.historyNote || '', 320) ||
      (existing
        ? `Actualización del comunicado (${prevStatus} → ${input.status}).`
        : `Comunicado emitido/creado en estado ${input.status}.`),
    atISO: nowISO,
  });

  const cleanAttachments: EditorialAttachmentItem[] = input.attachments
    .filter((a) => a.url.trim())
    .slice(0, 20)
    .map((a) => ({
      id: a.id || generateSafeId('att'),
      title: sanitizeText(a.title || a.fileName || 'Adjunto', 160),
      url: a.url.trim().slice(0, 2048),
      fileName: sanitizeText(a.fileName || 'adjunto', 160),
      storagePath: sanitizeText(a.storagePath || '', 512),
      mimeType: sanitizeText(a.mimeType || 'application/pdf', 80),
    }));

  const cleanLinks: EditorialExternalLinkItem[] = input.externalLinks
    .filter((l) => l.url.trim())
    .slice(0, 20)
    .map((l) => ({
      id: l.id || generateSafeId('lnk'),
      label: sanitizeText(l.label || 'Enlace oficial', 160),
      url: l.url.trim().slice(0, 2048),
    }));

  const payload: Record<string, unknown> = {
    commId,
    referenceCode: sanitizeText(input.referenceCode, 64),
    title: sanitizeText(input.title, 220),
    body: plainBody,
    contentBlocks: normalizedBlocks,
    communicationTypeId: sanitizeText(input.communicationTypeId || '', 128),
    communicationTypeName: sanitizeText(input.communicationTypeName || '', 120),
    categoryId: sanitizeText(input.categoryId || '', 128),
    categoryName: sanitizeText(input.categoryName || '', 120),
    issuingAuthority: sanitizeText(serverAuth.issuingAuthority, 180),
    issuerEntityId: sanitizeText(serverAuth.entityId, 128),
    issuerEntityName: sanitizeText(serverAuth.entityName, 180),
    issuerAuthorityId: sanitizeText(serverAuth.authorityId, 128),
    issuerAuthorityName: sanitizeText(serverAuth.authorityName, 180),
    issuerAuthorityTitle: sanitizeText(serverAuth.authorityTitle, 160),
    letterheadImageUrl: input.letterheadImageUrl.trim().slice(0, 2048),
    attachments: cleanAttachments,
    externalLinks: cleanLinks,
    audienceType: input.audienceType,
    placement: input.audienceType === 'public' ? input.placement : 'mi_espacio',
    targetAccountCategories:
      input.audienceType === 'account_categories'
        ? input.targetAccountCategories.slice(0, 12)
        : [],
    targetStatusIds:
      input.audienceType === 'institutional_statuses'
        ? input.targetStatusIds.slice(0, 30)
        : [],
    targetUids:
      input.audienceType === 'specific_users' ? input.targetUids.slice(0, 100) : [],
    targetUserLabels:
      input.audienceType === 'specific_users'
        ? input.targetUserLabels.slice(0, 100).map((s) => sanitizeText(s, 140))
        : [],
    ...indexedFlags,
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
      input.status === 'scheduled' ? sanitizeText(input.scheduledAtISO || '', 40) : '',
    scheduledAtMs:
      input.status === 'scheduled' ? Number(serverAuth.scheduledAtMs || 0) : 0,
    validFromISO: sanitizeText(input.validFromISO || '', 40),
    validUntilISO: sanitizeText(input.validUntilISO || '', 40),
    validUntilMs: Number(serverAuth.validUntilMs || 0),
    expiryBehavior: input.expiryBehavior,
    requireReadAck: Boolean(input.requireReadAck),
    reviewNotes: sanitizeText(input.reviewNotes ?? existing?.reviewNotes ?? '', 2000),
    reviewedByUid:
      input.status === 'approved' ||
      (prevStatus === 'pending_review' && input.status === 'draft')
        ? input.actorUid
        : existing?.reviewedByUid || '',
    reviewedByName:
      input.status === 'approved' ||
      (prevStatus === 'pending_review' && input.status === 'draft')
        ? actorName
        : existing?.reviewedByName || '',
    reviewedAtISO:
      input.status === 'approved' ||
      (prevStatus === 'pending_review' && input.status === 'draft')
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
    history: [...(existing?.history || []).slice(-55), historyEntry],
    updatedAt: serverTimestamp(),
  };

  try {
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
      action: `communication_${historyAction}`,
      module: 'communications',
      targetCollection: 'communications',
      targetId: commId,
      summary: `Comunicado ${payload.referenceCode}: "${payload.title}" (${prevStatus} → ${input.status}).`,
      overrideContext: { operatorName: actorName },
    });
    return commId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function transitionCommunicationStatus(input: {
  communication: OfficialCommunicationRecord;
  nextStatus: CommunicationStatus;
  scheduledAtISO?: string;
  reviewNotes?: string;
  historyNote?: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const audienceType = resolveCommunicationAudienceType(input.communication);
  const placement = resolveCommunicationPlacement(input.communication);
  const serverAuth = await validateCommunicationActionOnServer({
    operation: 'communication',
    targetStatus: input.nextStatus,
    audienceType,
    placement,
    issuerEntityId: input.communication.issuerEntityId || '',
    issuerAuthorityId: input.communication.issuerAuthorityId || '',
    issuingAuthority: input.communication.issuingAuthority,
    scheduledAtISO: input.scheduledAtISO,
    validFromISO: input.communication.validFromISO || '',
    validUntilISO: input.communication.validUntilISO || '',
    audienceChanged: false,
  });

  const indexedFlags = buildCommunicationIndexedFlags({
    status: input.nextStatus,
    audienceType,
    targetAccountCategories: input.communication.targetAccountCategories,
    targetStatusIds: input.communication.targetStatusIds,
    targetUids: input.communication.targetUids,
  });

  const nowISO = serverAuth.serverNowISO;
  const actorName = serverAuth.operatorName || input.actorEmail;
  const prevStatus = input.communication.status;
  const path = `communications/${input.communication.commId}`;

  const action: Parameters<typeof buildCommunicationHistoryEntry>[0]['action'] =
    input.nextStatus === 'pending_review'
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

  const historyEntry = buildCommunicationHistoryEntry({
    action,
    fromStatus: prevStatus,
    toStatus: input.nextStatus,
    actorUid: input.actorUid,
    actorName,
    actorEmail: serverAuth.operatorEmail || input.actorEmail,
    note:
      sanitizeText(input.historyNote || input.reviewNotes || '', 320) ||
      `Transición de comunicado (${prevStatus} → ${input.nextStatus}).`,
    atISO: nowISO,
  });

  try {
    await updateDoc(doc(db, 'communications', input.communication.commId), {
      ...indexedFlags,
      status: input.nextStatus,
      publishedAt:
        input.nextStatus === 'published'
          ? input.communication.publishedAt || nowISO.slice(0, 10)
          : input.communication.publishedAt || '',
      publishedAtISO:
        input.nextStatus === 'published'
          ? nowISO
          : input.communication.publishedAtISO || '',
      scheduledAtISO:
        input.nextStatus === 'scheduled'
          ? sanitizeText(input.scheduledAtISO || '', 40)
          : '',
      scheduledAtMs:
        input.nextStatus === 'scheduled' ? Number(serverAuth.scheduledAtMs || 0) : 0,
      ...(input.reviewNotes !== undefined
        ? { reviewNotes: sanitizeText(input.reviewNotes, 2000) }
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
      history: [...(input.communication.history || []).slice(-55), historyEntry],
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `communication_${action}`,
      module: 'communications',
      targetCollection: 'communications',
      targetId: input.communication.commId,
      summary: `Comunicado ${input.communication.referenceCode} pasó de ${prevStatus} a ${input.nextStatus}.`,
      overrideContext: { operatorName: actorName },
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function promoteDueScheduledCommunications(
  comms: OfficialCommunicationRecord[],
  actorUid: string,
  actorEmail: string,
): Promise<number> {
  const due = comms.filter((c) => isCommunicationDueForAutoPublish(c));
  let promoted = 0;
  for (const comm of due) {
    try {
      await transitionCommunicationStatus({
        communication: comm,
        nextStatus: 'published',
        historyNote: 'Comunicado programado publicado automáticamente al cumplirse fecha y hora.',
        actorUid,
        actorEmail,
      });
      promoted += 1;
    } catch {
      // Omitir si el operador no tiene permiso de publicación
    }
  }
  return promoted;
}

export async function deleteOfficialCommunication(
  communication: OfficialCommunicationRecord,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  await validateCommunicationActionOnServer({
    operation: 'communication',
    targetStatus: 'withdrawn',
    audienceType: resolveCommunicationAudienceType(communication),
    placement: resolveCommunicationPlacement(communication),
    issuerEntityId: communication.issuerEntityId || '',
    issuerAuthorityId: communication.issuerAuthorityId || '',
    issuingAuthority: communication.issuingAuthority,
  });
  const path = `communications/${communication.commId}`;
  try {
    await deleteDoc(doc(db, 'communications', communication.commId));
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'communication_delete',
      module: 'communications',
      targetCollection: 'communications',
      targetId: communication.commId,
      summary: `Comunicado ${communication.referenceCode} eliminado.`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchCommunicationCategories(): Promise<
  CommunicationCategoryRecord[]
> {
  const path = 'communicationCategories';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as CommunicationCategoryRecord)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCommunicationCategory(input: {
  categoryId?: string;
  code: string;
  name: string;
  description: string;
  status: CommunicationCategoryRecord['status'];
  actorUid: string;
  actorEmail: string;
}): Promise<string> {
  const serverAuth = await validateCommunicationActionOnServer({ operation: 'catalog' });
  const categoryId = input.categoryId?.trim() || generateSafeId('ccat');
  const path = `communicationCategories/${categoryId}`;
  try {
    const ref = doc(db, 'communicationCategories', categoryId);
    const snap = await getDoc(ref);
    const payload = {
      categoryId,
      code: sanitizeText(input.code, 48).toUpperCase(),
      name: sanitizeText(input.name, 120),
      description: sanitizeText(input.description, 600),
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
      action: snap.exists() ? 'update_comm_category' : 'create_comm_category',
      module: 'communications',
      targetCollection: 'communicationCategories',
      targetId: categoryId,
      summary: `Categoría de comunicados "${payload.name}" (${payload.code}) en estado ${payload.status}.`,
      overrideContext: { operatorName: serverAuth.operatorName },
    });
    return categoryId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCommunicationTypes(): Promise<CommunicationTypeRecord[]> {
  const path = 'communicationTypes';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as CommunicationTypeRecord)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveCommunicationType(input: {
  typeId?: string;
  code: string;
  name: string;
  description: string;
  status: CommunicationTypeRecord['status'];
  actorUid: string;
  actorEmail: string;
}): Promise<string> {
  const serverAuth = await validateCommunicationActionOnServer({ operation: 'catalog' });
  const typeId = input.typeId?.trim() || generateSafeId('ctyp');
  const path = `communicationTypes/${typeId}`;
  try {
    const ref = doc(db, 'communicationTypes', typeId);
    const snap = await getDoc(ref);
    const payload = {
      typeId,
      code: sanitizeText(input.code, 48).toUpperCase(),
      name: sanitizeText(input.name, 120),
      description: sanitizeText(input.description, 600),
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
      action: snap.exists() ? 'update_comm_type' : 'create_comm_type',
      module: 'communications',
      targetCollection: 'communicationTypes',
      targetId: typeId,
      summary: `Tipo de comunicado "${payload.name}" (${payload.code}) en estado ${payload.status}.`,
      overrideContext: { operatorName: serverAuth.operatorName },
    });
    return typeId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchMyCommunicationAcks(
  uid: string,
): Promise<CommunicationReadAckRecord[]> {
  const path = 'communicationAcks';
  try {
    const q = query(collection(db, path), where('uid', '==', uid));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CommunicationReadAckRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchAllCommunicationAcks(): Promise<
  CommunicationReadAckRecord[]
> {
  const path = 'communicationAcks';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as CommunicationReadAckRecord)
      .sort((a, b) => (b.acknowledgedAtISO || '').localeCompare(a.acknowledgedAtISO || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function acknowledgeCommunicationRead(
  commId: string,
  account: Pick<UserAccountRecord, 'uid' | 'displayName' | 'username'>,
): Promise<CommunicationReadAckRecord> {
  const ackId = `${commId}_${account.uid}`.slice(0, 180);
  const path = `communicationAcks/${ackId}`;
  const acknowledgedAtISO = new Date().toISOString();
  try {
    const ref = doc(db, 'communicationAcks', ackId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as CommunicationReadAckRecord;
    }
    const payload: Omit<CommunicationReadAckRecord, 'createdAt'> & {
      createdAt: ReturnType<typeof serverTimestamp>;
    } = {
      ackId,
      commId,
      uid: account.uid,
      displayName: sanitizeText(account.displayName, 120),
      username: sanitizeText(account.username, 40),
      acknowledgedAtISO,
      createdAt: serverTimestamp(),
    };
    await setDoc(ref, payload);
    return { ...payload, createdAt: null };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}
