import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../config';
import { handleFirestoreError, OperationType } from '../errorHandler';
import { uploadProtectedFile } from '../storage';
import { generateSafeId, sanitizeText } from '../../validation/schemas';
import { normalizeVerificationCodeId } from '../../documentLabels';
import {
  assertDownloadableTemplateHasNoUserOrFormVariables,
  buildImmutableRenderedSnapshot,
  buildRealPdfBytes,
  buildResolvedVariableMap,
  createDefaultDownloadableTemplateConfig,
  normalizeTemplatePages,
  triggerBlobDownload,
} from '../../documentUtils/documentRenderer';
import { resolveDestinationLabels } from '../../portalDestinations';
import { normalizeInstitutionalBrandName } from '../../portalTheme';
import { buildAuditLogEntry } from './centroFirmasHelperBridge';
import { writeAuditLog } from './adminService';
import type {
  DownloadableDocumentRecord,
  DownloadableSourceMode,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  OfficialDocumentCategory,
  UploadedPdfMetadata,
} from '../../../types/portal';

const MAX_INLINE_PDF_BYTES = 550 * 1024; // ~550 KB -> ~735 KB base64 dentro de límite Firestore 1MB
const MAX_UPLOAD_PDF_BYTES = 15 * 1024 * 1024; // 15 MB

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

async function postJsonAuth<T>(url: string, body: unknown): Promise<T> {
  const idToken = await getIdTokenOrThrow();
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(
      data.error || `Error en solicitud al servidor (HTTP ${res.status}).`,
    );
  }
  return data;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const hash = await crypto.subtle.digest('SHA-256', buffer);
    return Array.from(new Uint8Array(hash))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return '';
}

function hasPdfMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 5) return false;
  // %PDF- -> 0x25 0x50 0x44 0x46 0x2D
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

export function createNewDownloadableDocDraft(input: {
  actorUid: string;
  actorEmail: string;
  sourceMode?: DownloadableSourceMode;
}): DownloadableDocumentRecord {
  const docId = generateSafeId('dldoc');
  const dest = resolveDestinationLabels('informacion-institucional', '');
  return {
    docId,
    title: '',
    description: '',
    categories: ['civil'],
    category: 'civil',
    publicNote: '',
    sourceMode: input.sourceMode || 'design',
    status: 'draft',
    versionNumber: 1,
    folio: '',
    verificationCode: '',
    sha256Checksum: '',
    targetPageKey: 'informacion-institucional',
    targetPageLabel: dest.pageLabel,
    targetSubpageKey: '',
    targetSubpageLabel: '',
    issuerEntityId: '',
    issuerEntityName: '',
    issuerAuthorityId: '',
    issuerAuthorityName: '',
    issuerAuthorityTitle: '',
    templateConfig: createDefaultDownloadableTemplateConfig(
      'Documento Institucional de Unifexia',
    ),
    uploadedPdfMeta: null,
    fileUrl: '',
    storagePath: '',
    inlineBlobDocId: '',
    renderedSnapshot: null,
    isPublic: false,
    createdByUid: input.actorUid,
    createdByEmail: input.actorEmail,
    updatedByUid: input.actorUid,
    createdAt: null,
    updatedAt: null,
  };
}

function normalizeDownloadableDocBrand(
  record: DownloadableDocumentRecord,
): DownloadableDocumentRecord {
  return {
    ...record,
    issuerEntityName:
      normalizeInstitutionalBrandName(record.issuerEntityName) ||
      record.issuerEntityName,
  };
}

export async function fetchAllDownloadableDocuments(): Promise<
  DownloadableDocumentRecord[]
> {
  try {
    const snap = await getDocs(collection(db, 'downloadableDocuments'));
    const list = snap.docs.map((d) =>
      normalizeDownloadableDocBrand(d.data() as DownloadableDocumentRecord),
    );
    return list.sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'downloadableDocuments');
  }
}

export async function fetchPublicDownloadableDocuments(): Promise<
  DownloadableDocumentRecord[]
> {
  try {
    const q = query(
      collection(db, 'downloadableDocuments'),
      where('status', '==', 'active'),
      where('isPublic', '==', true),
    );
    const snap = await getDocs(q);
    const list = snap.docs.map((d) =>
      normalizeDownloadableDocBrand(d.data() as DownloadableDocumentRecord),
    );
    return list.sort((a, b) => {
      const aDate = a.issuedAtISO || '';
      const bDate = b.issuedAtISO || '';
      return bDate.localeCompare(aDate);
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'downloadableDocuments');
  }
}

export async function checkManualFolioAvailability(
  folio: string,
  excludeDocId?: string,
): Promise<{ available: boolean; reason?: string }> {
  return postJsonAuth<{ available: boolean; reason?: string }>(
    '/api/documents/check-folio-availability',
    {
      folio: folio.trim(),
      excludeDocId: excludeDocId || '',
    },
  );
}

/**
 * Sube un PDF existente conservando sus bytes exactos sin convertirlo a plantilla editable.
 * Prioriza Firebase Storage; si Storage aún no está habilitado y el PDF pesa <= 550 KB,
 * persiste los bytes íntegros sin alterar en `downloadableDocumentFiles`.
 */
export async function validateAndUploadRawPdfForDownloadable(input: {
  file: File;
  docId: string;
  actorUid: string;
}): Promise<UploadedPdfMetadata> {
  const { file, docId, actorUid } = input;
  if (file.size <= 0 || file.size > MAX_UPLOAD_PDF_BYTES) {
    throw new Error('El archivo PDF debe pesar entre 1 byte y 15 MB.');
  }

  const isPdfMime =
    file.type === 'application/pdf' ||
    file.name.toLowerCase().endsWith('.pdf');
  if (!isPdfMime) {
    throw new Error('Solo se admiten documentos oficiales en formato PDF (.pdf).');
  }

  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (!hasPdfMagicBytes(bytes)) {
    throw new Error(
      'El archivo seleccionado no posee una cabecera PDF válida (%PDF-). Verifique que sea un PDF íntegro.',
    );
  }

  const sha256Checksum = await computeSha256Hex(buffer);
  const uploadedAtISO = new Date().toISOString();

  try {
    const uploaded = await uploadProtectedFile(
      `public/institutional/downloadable/${docId}`,
      file,
    );
    return {
      fileName: file.name,
      fileSize: file.size,
      contentType: 'application/pdf',
      storagePath: uploaded.storagePath,
      fileUrl: uploaded.downloadUrl,
      sha256Checksum,
      uploadedAtISO,
      inlineBlobDocId: '',
    };
  } catch (storageErr) {
    const msg = storageErr instanceof Error ? storageErr.message : '';
    const isBucketMissing =
      msg.includes('depósito de Firebase Storage no está activado') ||
      msg.includes('Firebase Storage rechazó') ||
      msg.includes('No fue posible subir el archivo');

    if (isBucketMissing && file.size <= MAX_INLINE_PDF_BYTES) {
      const blobId = generateSafeId('dlpdf');
      const base64Data = uint8ToBase64(bytes);
      try {
        await setDoc(doc(db, 'downloadableDocumentFiles', blobId), {
          blobId,
          docId,
          fileName: sanitizeText(file.name, 160),
          contentType: 'application/pdf',
          fileSize: file.size,
          sha256Checksum,
          base64Data,
          isPublic: false,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `downloadableDocumentFiles/${blobId}`,
        );
      }

      return {
        fileName: file.name,
        fileSize: file.size,
        contentType: 'application/pdf',
        storagePath: '',
        fileUrl: '',
        sha256Checksum,
        uploadedAtISO,
        inlineBlobDocId: blobId,
      };
    }

    throw new Error(
      msg ||
        'No fue posible almacenar el PDF. Verifique que Firebase Storage esté habilitado o que el PDF no exceda 550 KB para respaldo directo.',
    );
  }
}

export async function fetchStoredPdfBytes(
  docRecord: DownloadableDocumentRecord,
): Promise<Uint8Array | null> {
  if (docRecord.inlineBlobDocId) {
    try {
      const snap = await getDoc(
        doc(db, 'downloadableDocumentFiles', docRecord.inlineBlobDocId),
      );
      if (snap.exists()) {
        const data = snap.data() as { base64Data?: string };
        if (data.base64Data) {
          return base64ToUint8(data.base64Data);
        }
      }
    } catch (err) {
      handleFirestoreError(
        err,
        OperationType.GET,
        `downloadableDocumentFiles/${docRecord.inlineBlobDocId}`,
      );
    }
  }

  if (docRecord.fileUrl && docRecord.fileUrl.startsWith('https://')) {
    const res = await fetch(docRecord.fileUrl);
    if (res.ok) {
      const buf = await res.arrayBuffer();
      return new Uint8Array(buf);
    }
  }

  if (docRecord.sourceMode === 'design' && docRecord.renderedSnapshot) {
    return buildRealPdfBytes({
      snapshot: docRecord.renderedSnapshot,
      folio: docRecord.folio,
      verificationCode: docRecord.verificationCode,
      title: docRecord.title,
      isSampleWatermark: false,
    });
  }

  return null;
}

export async function downloadIssuedDownloadablePdf(
  docRecord: DownloadableDocumentRecord,
): Promise<void> {
  const safeSlug = (docRecord.folio || docRecord.title || 'documento-unifexia')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');

  if (docRecord.fileUrl && docRecord.fileUrl.startsWith('https://')) {
    try {
      const res = await fetch(docRecord.fileUrl);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        triggerBlobDownload(new Uint8Array(buf), `${safeSlug}.pdf`, 'application/pdf');
        return;
      }
    } catch {
      // Si CORS impide fetch directo desde Storage, abrir enlace seguro directo en pestaña o anchor de descarga
      const anchor = document.createElement('a');
      anchor.href = docRecord.fileUrl;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.download = `${safeSlug}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      return;
    }
  }

  const bytes = await fetchStoredPdfBytes(docRecord);
  if (!bytes) {
    throw new Error('No se encontró el archivo PDF emitido para este documento.');
  }
  triggerBlobDownload(bytes, `${safeSlug}.pdf`, 'application/pdf');
}

export async function saveDownloadableDocumentDraft(input: {
  draft: DownloadableDocumentRecord;
  actorUid: string;
  actorEmail: string;
}): Promise<DownloadableDocumentRecord> {
  const { draft, actorUid, actorEmail } = input;
  const title = sanitizeText(draft.title, 200);
  if (title.length < 3) {
    throw new Error(
      'Debe indicar el nombre del documento (mínimo 3 caracteres) para guardar el borrador.',
    );
  }

  if (draft.sourceMode === 'design') {
    assertDownloadableTemplateHasNoUserOrFormVariables(draft.templateConfig);
  }

  const cleanCategories: OfficialDocumentCategory[] =
    draft.categories.length > 0 ? draft.categories : ['civil'];
  const destLabels = resolveDestinationLabels(
    draft.targetPageKey,
    draft.targetSubpageKey,
  );
  const cleanFolio = draft.folio.trim();
  if (cleanFolio && !/^[a-zA-Z0-9_-]{3,64}$/.test(cleanFolio)) {
    throw new Error(
      'El folio solo puede incluir letras, números, guiones y guion bajo (3 a 64 caracteres).',
    );
  }

  const docRef = doc(db, 'downloadableDocuments', draft.docId);
  let exists = false;
  let existingCreatedAt: unknown = null;
  let existingStatus = 'draft';
  try {
    const snap = await getDoc(docRef);
    if (snap.exists()) {
      exists = true;
      const existingData = snap.data() as DownloadableDocumentRecord;
      existingCreatedAt = existingData.createdAt;
      existingStatus = existingData.status;
      if (existingStatus !== 'draft') {
        throw new Error(
          'Este documento ya fue emitido y es inmutable. Utilice «Sustituir versión» para emitir una nueva versión.',
        );
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('inmutable')) throw err;
    handleFirestoreError(err, OperationType.GET, `downloadableDocuments/${draft.docId}`);
  }

  const payload: Record<string, unknown> = {
    docId: draft.docId,
    title,
    description: sanitizeText(draft.description, 1500),
    categories: cleanCategories,
    category: cleanCategories[0],
    publicNote: sanitizeText(draft.publicNote || '', 600),
    sourceMode: draft.sourceMode,
    status: 'draft',
    versionNumber: Math.max(1, Math.floor(draft.versionNumber || 1)),
    folio: cleanFolio,
    verificationCode: '',
    sha256Checksum: '',
    targetPageKey: draft.targetPageKey,
    targetPageLabel: destLabels.pageLabel,
    targetSubpageKey: draft.targetSubpageKey || '',
    targetSubpageLabel: destLabels.subpageLabel || '',
    issuerEntityId: draft.issuerEntityId || '',
    issuerEntityName: sanitizeText(draft.issuerEntityName || '', 160),
    issuerAuthorityId: draft.issuerAuthorityId || '',
    issuerAuthorityName: sanitizeText(draft.issuerAuthorityName || '', 160),
    issuerAuthorityTitle: sanitizeText(draft.issuerAuthorityTitle || '', 160),
    templateConfig: draft.templateConfig,
    uploadedPdfMeta: draft.uploadedPdfMeta || null,
    fileUrl: draft.uploadedPdfMeta?.fileUrl || draft.fileUrl || '',
    storagePath: draft.uploadedPdfMeta?.storagePath || draft.storagePath || '',
    inlineBlobDocId:
      draft.uploadedPdfMeta?.inlineBlobDocId || draft.inlineBlobDocId || '',
    renderedSnapshot: null,
    isPublic: false,
    replacesDocumentId: draft.replacesDocumentId || '',
    replacesFolio: draft.replacesFolio || '',
    createdByUid: draft.createdByUid || actorUid,
    createdByEmail: draft.createdByEmail || actorEmail,
    updatedByUid: actorUid,
    createdAt: exists ? existingCreatedAt : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(docRef, payload);
  } catch (err) {
    handleFirestoreError(
      err,
      exists ? OperationType.UPDATE : OperationType.CREATE,
      `downloadableDocuments/${draft.docId}`,
    );
  }

  await writeAuditLog({
    actorUid,
    actorEmail,
    action: exists ? 'update_downloadable_draft' : 'create_downloadable_draft',
    module: 'documents',
    targetCollection: 'downloadableDocuments',
    targetId: draft.docId,
    summary: `Borrador de documento descargable "${title}" (${cleanFolio || 'sin folio'}) guardado.`,
  });

  const savedSnap = await getDoc(docRef);
  return savedSnap.data() as DownloadableDocumentRecord;
}

export async function deleteDownloadableDocumentDraft(
  docRecord: DownloadableDocumentRecord,
  actorUid: string,
  actorEmail: string,
): Promise<void> {
  if (docRecord.status !== 'draft') {
    throw new Error(
      'Solo pueden eliminarse borradores no emitidos. Los documentos emitidos son históricos e inmutables.',
    );
  }

  try {
    await deleteDoc(doc(db, 'downloadableDocuments', docRecord.docId));
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `downloadableDocuments/${docRecord.docId}`,
    );
  }

  await writeAuditLog({
    actorUid,
    actorEmail,
    action: 'delete_downloadable_draft',
    module: 'documents',
    targetCollection: 'downloadableDocuments',
    targetId: docRecord.docId,
    summary: `Borrador descargable "${docRecord.title || docRecord.docId}" eliminado antes de emisión.`,
  });
}

export async function emitDownloadableDocument(input: {
  draft: DownloadableDocumentRecord;
  signatures: GraphicSignatureRecord[];
  seals: InstitutionalSealRecord[];
  actorUid: string;
  actorEmail: string;
  actorName?: string;
}): Promise<DownloadableDocumentRecord> {
  const { draft, signatures, seals, actorUid, actorEmail, actorName } = input;
  const title = sanitizeText(draft.title, 200);
  const cleanFolio = draft.folio.trim();

  if (title.length < 3) {
    throw new Error('El nombre oficial del documento es obligatorio (mínimo 3 caracteres).');
  }
  if (!/^[a-zA-Z0-9_-]{3,64}$/.test(cleanFolio)) {
    throw new Error(
      'Debe ingresar un folio manual válido (3 a 64 caracteres: letras, números, guiones y guion bajo).',
    );
  }
  if (!draft.targetPageKey) {
    throw new Error('Debe seleccionar una página pública de destino.');
  }
  if (!draft.categories || draft.categories.length === 0) {
    throw new Error('Debe seleccionar al menos una categoría documental oficial.');
  }
  if (!draft.issuerEntityId || !draft.issuerAuthorityId) {
    throw new Error(
      'Debe seleccionar entidad emisora y autoridad emisora desde Centro de Firmas y Sellos.',
    );
  }

  let signatureIds: string[] = [];
  let sealIds: string[] = [];

  if (draft.sourceMode === 'design') {
    assertDownloadableTemplateHasNoUserOrFormVariables(draft.templateConfig);
    const pages = normalizeTemplatePages(draft.templateConfig);
    const allElements = pages.flatMap((p) => p.elements);
    signatureIds = allElements
      .filter((el) => el.kind === 'signature' && el.resourceId)
      .map((el) => el.resourceId as string);
    sealIds = allElements
      .filter((el) => el.kind === 'seal' && el.resourceId)
      .map((el) => el.resourceId as string);
  } else {
    const hasUploadedFile =
      Boolean(draft.uploadedPdfMeta?.fileUrl) ||
      Boolean(draft.uploadedPdfMeta?.inlineBlobDocId) ||
      Boolean(draft.fileUrl) ||
      Boolean(draft.inlineBlobDocId);
    if (!hasUploadedFile) {
      throw new Error(
        'Debe adjuntar un archivo PDF válido en la pestaña Diseñador antes de emitir.',
      );
    }
  }

  // 1. Validación autoritativa en servidor + verificación de unicidad de folio y vigencia de firmas/sellos
  const serverValidation = await postJsonAuth<{
    ok: true;
    folio: string;
    issueDate: string;
    issuedAtISO: string;
    sha256Checksum: string;
    verificationCode: string;
    replacesFolio: string;
    entityName: string;
    authorityName: string;
    authorityTitle: string;
    operatorName: string;
    operatorEmail: string;
  }>('/api/documents/validate-downloadable-issuance', {
    docId: draft.docId,
    title,
    folio: cleanFolio,
    sourceMode: draft.sourceMode,
    targetPageKey: draft.targetPageKey,
    categories: draft.categories,
    issuerEntityId: draft.issuerEntityId,
    issuerAuthorityId: draft.issuerAuthorityId,
    replacesDocumentId: draft.replacesDocumentId || '',
    signatureIds,
    sealIds,
    templateSerialized:
      draft.sourceMode === 'design' ? JSON.stringify(draft.templateConfig) : '',
  });

  // Si sustituye documento previo, leerlo para conocer su verificationCode y verificar estado actual
  let previousDoc: DownloadableDocumentRecord | null = null;
  if (draft.replacesDocumentId) {
    const prevSnap = await getDoc(
      doc(db, 'downloadableDocuments', draft.replacesDocumentId),
    );
    if (!prevSnap.exists()) {
      throw new Error('El documento previo para sustitución no existe.');
    }
    previousDoc = prevSnap.data() as DownloadableDocumentRecord;
    if (previousDoc.status !== 'active') {
      throw new Error('Solo puede sustituirse un documento actualmente vigente.');
    }
  }

  const destLabels = resolveDestinationLabels(
    draft.targetPageKey,
    draft.targetSubpageKey,
  );
  const entityName = serverValidation.entityName || draft.issuerEntityName;
  const authorityName = serverValidation.authorityName || draft.issuerAuthorityName;
  const authorityTitle = serverValidation.authorityTitle || draft.issuerAuthorityTitle;

  let finalFileUrl = draft.uploadedPdfMeta?.fileUrl || draft.fileUrl || '';
  let finalStoragePath = draft.uploadedPdfMeta?.storagePath || draft.storagePath || '';
  let finalInlineBlobId =
    draft.uploadedPdfMeta?.inlineBlobDocId || draft.inlineBlobDocId || '';
  let finalChecksum =
    draft.sourceMode === 'upload' && draft.uploadedPdfMeta?.sha256Checksum
      ? draft.uploadedPdfMeta.sha256Checksum
      : serverValidation.sha256Checksum;
  let finalSnapshot = null;

  if (draft.sourceMode === 'design') {
    const resolvedVars = buildResolvedVariableMap({
      issuerEntityName: entityName,
      issuerAuthorityName: authorityName,
      issuerAuthorityTitle: authorityTitle,
      folio: serverValidation.folio,
      verificationCode: serverValidation.verificationCode,
      issueDate: serverValidation.issueDate,
    });
    finalSnapshot = buildImmutableRenderedSnapshot({
      templateConfig: draft.templateConfig,
      resolvedVariables: resolvedVars,
      signatures,
      seals,
      issuerEntityName: entityName,
      issuerAuthorityName: authorityName,
      issuerAuthorityTitle: authorityTitle,
      isPreviewSample: false,
    });

    const pdfBytes = await buildRealPdfBytes({
      snapshot: finalSnapshot,
      folio: serverValidation.folio,
      verificationCode: serverValidation.verificationCode,
      title,
      isSampleWatermark: false,
    });

    const strictBuffer = new ArrayBuffer(pdfBytes.byteLength);
    new Uint8Array(strictBuffer).set(pdfBytes);

    finalChecksum = await computeSha256Hex(strictBuffer);
    if (!finalChecksum) {
      finalChecksum = serverValidation.sha256Checksum;
    }

    const pdfFile = new File(
      [strictBuffer],
      `${serverValidation.folio}.pdf`,
      { type: 'application/pdf' },
    );

    try {
      const uploaded = await uploadProtectedFile(
        `public/institutional/downloadable/${draft.docId}`,
        pdfFile,
      );
      finalFileUrl = uploaded.downloadUrl;
      finalStoragePath = uploaded.storagePath;
    } catch {
      // Si Storage aún no está habilitado en consola, intentamos respaldar bytes PDF inmutables si <= 550 KB;
      // en todo caso `renderedSnapshot` queda guardado de forma inmutable para descarga sin regenerar folio.
      if (pdfBytes.byteLength <= MAX_INLINE_PDF_BYTES) {
        const blobId = generateSafeId('dlpdf');
        await setDoc(doc(db, 'downloadableDocumentFiles', blobId), {
          blobId,
          docId: draft.docId,
          fileName: `${serverValidation.folio}.pdf`,
          contentType: 'application/pdf',
          fileSize: pdfBytes.byteLength,
          sha256Checksum: finalChecksum,
          base64Data: uint8ToBase64(pdfBytes),
          isPublic: true,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        });
        finalInlineBlobId = blobId;
      }
    }
  }

  // Verificar si el documento ya existía como borrador en Firestore
  const dlDocRef = doc(db, 'downloadableDocuments', draft.docId);
  const existingDraftSnap = await getDoc(dlDocRef);
  if (existingDraftSnap.exists()) {
    const existingData = existingDraftSnap.data() as DownloadableDocumentRecord;
    if (existingData.status !== 'draft') {
      throw new Error('Este documento ya fue emitido y no puede volver a emitirse.');
    }
  }

  const officeRecordId = generateSafeId('dof');
  const logId = generateSafeId('audit');
  const normCode = normalizeVerificationCodeId(serverValidation.verificationCode);

  const batch = writeBatch(db);

  const emittedPayload: Record<string, unknown> = {
    docId: draft.docId,
    title,
    description: sanitizeText(draft.description, 1500),
    categories: draft.categories,
    category: draft.categories[0],
    publicNote: sanitizeText(draft.publicNote || '', 600),
    sourceMode: draft.sourceMode,
    status: 'active',
    versionNumber: Math.max(1, Math.floor(draft.versionNumber || 1)),
    folio: serverValidation.folio,
    verificationCode: serverValidation.verificationCode,
    sha256Checksum: finalChecksum,
    targetPageKey: draft.targetPageKey,
    targetPageLabel: destLabels.pageLabel,
    targetSubpageKey: draft.targetSubpageKey || '',
    targetSubpageLabel: destLabels.subpageLabel || '',
    issuerEntityId: draft.issuerEntityId,
    issuerEntityName: entityName,
    issuerAuthorityId: draft.issuerAuthorityId,
    issuerAuthorityName: authorityName,
    issuerAuthorityTitle: authorityTitle,
    templateConfig: draft.templateConfig,
    uploadedPdfMeta: draft.uploadedPdfMeta || null,
    fileUrl: finalFileUrl,
    storagePath: finalStoragePath,
    inlineBlobDocId: finalInlineBlobId,
    renderedSnapshot: finalSnapshot,
    isPublic: true,
    replacesDocumentId: draft.replacesDocumentId || '',
    replacesFolio: previousDoc?.folio || draft.replacesFolio || '',
    issuedAtISO: serverValidation.issuedAtISO,
    issueDate: serverValidation.issueDate,
    issuedByUid: actorUid,
    issuedByName: serverValidation.operatorName || actorEmail,
    issuedByEmail: serverValidation.operatorEmail || actorEmail,
    officeRecordId,
    createdByUid: draft.createdByUid || actorUid,
    createdByEmail: draft.createdByEmail || actorEmail,
    updatedByUid: actorUid,
    createdAt: existingDraftSnap.exists()
      ? (existingDraftSnap.data() as DownloadableDocumentRecord).createdAt
      : serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  batch.set(dlDocRef, emittedPayload);

  // Si existía inlineBlobDocId de subida previa en borrador, publicarlo
  if (finalInlineBlobId && draft.sourceMode === 'upload') {
    batch.update(doc(db, 'downloadableDocumentFiles', finalInlineBlobId), {
      isPublic: true,
    });
  }

  // Índice público de verificación /verificar (folio + código)
  const verificationBase: Record<string, unknown> = {
    folio: serverValidation.folio,
    verificationCode: serverValidation.verificationCode,
    documentId: draft.docId,
    officeRecordId,
    title,
    category: draft.categories[0],
    issuingAuthority: `${authorityName} · ${entityName}`,
    issueDate: serverValidation.issueDate,
    sha256Checksum: finalChecksum,
    status: 'active',
    documentKind: 'downloadable',
    updatedAt: serverTimestamp(),
  };
  if (previousDoc?.folio) {
    verificationBase.replacesFolio = previousDoc.folio;
  }

  batch.set(doc(db, 'documentVerifications', serverValidation.folio), verificationBase);
  batch.set(
    doc(db, 'documentVerificationCodes', normCode),
    verificationBase,
  );

  // Asiento en Centro de Firmas y Sellos (Libro histórico documental)
  batch.set(doc(db, 'documentaryOffice', officeRecordId), {
    recordId: officeRecordId,
    folio: serverValidation.folio,
    recordType: 'issuance',
    linkedDocumentId: draft.docId,
    subject: `${previousDoc ? '[SUSTITUCIÓN] ' : ''}${title} (${destLabels.pageLabel}${
      destLabels.subpageLabel ? ` → ${destLabels.subpageLabel}` : ''
    })`,
    issuingAuthority: `${authorityName} (${entityName})`,
    status: 'certified',
    notes: previousDoc
      ? `Documento institucional descargable v${emittedPayload.versionNumber} emitido en sustitución del folio ${previousDoc.folio}.`
      : `Documento institucional descargable v${emittedPayload.versionNumber} emitido para publicación pública.`,
    handledByUid: actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // Sustitución atómica del documento anterior y sus índices de verificación
  if (previousDoc) {
    batch.update(doc(db, 'downloadableDocuments', previousDoc.docId), {
      status: 'superseded',
      isPublic: false,
      replacedByDocumentId: draft.docId,
      replacedByFolio: serverValidation.folio,
      supersededAtISO: serverValidation.issuedAtISO,
      supersededByUid: actorUid,
      updatedAt: serverTimestamp(),
    });

    const supReason = `Sustituido por la versión v${emittedPayload.versionNumber} (Folio ${serverValidation.folio}).`;
    batch.update(doc(db, 'documentVerifications', previousDoc.folio), {
      status: 'superseded',
      replacedByFolio: serverValidation.folio,
      replacedByDocumentId: draft.docId,
      statusReason: supReason,
      statusChangedAtISO: serverValidation.issuedAtISO,
      updatedAt: serverTimestamp(),
    });

    if (previousDoc.verificationCode) {
      const oldNormCode = normalizeVerificationCodeId(previousDoc.verificationCode);
      batch.update(doc(db, 'documentVerificationCodes', oldNormCode), {
        status: 'superseded',
        replacedByFolio: serverValidation.folio,
        replacedByDocumentId: draft.docId,
        statusReason: supReason,
        statusChangedAtISO: serverValidation.issuedAtISO,
        updatedAt: serverTimestamp(),
      });
    }
  }

  batch.set(doc(db, 'auditLogs', logId), {
    ...buildAuditLogEntry({
      logId,
      actorUid,
      actorEmail,
      operatorName: serverValidation.operatorName || actorName || actorEmail,
      action: previousDoc
        ? 'substitute_downloadable_document'
        : 'emit_downloadable_document',
      module: 'documents',
      targetCollection: 'downloadableDocuments',
      targetId: draft.docId,
      summary: previousDoc
        ? `Emitida versión v${emittedPayload.versionNumber} (${serverValidation.folio}) sustituyendo a ${previousDoc.folio}.`
        : `Emitido y publicado documento descargable "${title}" con folio ${serverValidation.folio}.`,
    }),
    createdAt: serverTimestamp(),
  });

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.WRITE,
      `downloadableDocuments/${draft.docId}`,
    );
  }

  const emittedSnap = await getDoc(dlDocRef);
  return emittedSnap.data() as DownloadableDocumentRecord;
}

/**
 * Crea un nuevo borrador de sustitución a partir de un documento emitido vigente (`status === 'active'`),
 * conservando sus metadatos y diseño inicial (si aplica) y exigiendo un nuevo folio único antes de emitir.
 */
export async function createSubstitutionDraftFromActive(input: {
  activeDoc: DownloadableDocumentRecord;
  actorUid: string;
  actorEmail: string;
}): Promise<DownloadableDocumentRecord> {
  const { activeDoc, actorUid, actorEmail } = input;
  if (activeDoc.status !== 'active') {
    throw new Error(
      'Solo los documentos emitidos actualmente vigentes pueden sustituirse por una nueva versión.',
    );
  }

  const newDocId = generateSafeId('dldoc');
  const nextVersion = Math.max(2, (activeDoc.versionNumber || 1) + 1);
  const clonedTemplate =
    activeDoc.sourceMode === 'design'
      ? JSON.parse(JSON.stringify(activeDoc.templateConfig))
      : createDefaultDownloadableTemplateConfig(activeDoc.title);

  const newDraft: DownloadableDocumentRecord = {
    docId: newDocId,
    title: activeDoc.title,
    description: activeDoc.description,
    categories:
      activeDoc.categories && activeDoc.categories.length > 0
        ? [...activeDoc.categories]
        : [activeDoc.category],
    category: activeDoc.category,
    publicNote: activeDoc.publicNote || '',
    sourceMode: activeDoc.sourceMode,
    status: 'draft',
    versionNumber: nextVersion,
    folio: '', // Obligatorio asignar un nuevo folio manual
    verificationCode: '',
    sha256Checksum: '',
    targetPageKey: activeDoc.targetPageKey,
    targetPageLabel: activeDoc.targetPageLabel,
    targetSubpageKey: activeDoc.targetSubpageKey || '',
    targetSubpageLabel: activeDoc.targetSubpageLabel || '',
    issuerEntityId: activeDoc.issuerEntityId,
    issuerEntityName: activeDoc.issuerEntityName,
    issuerAuthorityId: activeDoc.issuerAuthorityId,
    issuerAuthorityName: activeDoc.issuerAuthorityName,
    issuerAuthorityTitle: activeDoc.issuerAuthorityTitle,
    templateConfig: clonedTemplate,
    uploadedPdfMeta: null,
    fileUrl: '',
    storagePath: '',
    inlineBlobDocId: '',
    renderedSnapshot: null,
    isPublic: false,
    replacesDocumentId: activeDoc.docId,
    replacesFolio: activeDoc.folio,
    createdByUid: actorUid,
    createdByEmail: actorEmail,
    updatedByUid: actorUid,
    createdAt: null,
    updatedAt: null,
  };

  return saveDownloadableDocumentDraft({
    draft: newDraft,
    actorUid,
    actorEmail,
  });
}
