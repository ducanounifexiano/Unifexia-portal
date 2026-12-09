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
  writeBatch,
} from 'firebase/firestore';
import { auth, db } from '../config';
import { handleFirestoreError, OperationType } from '../errorHandler';
import {
  extractPortalMediaId,
  fetchAuthorizedMediaResponse,
  uploadProtectedFile,
} from '../storage';
import { generateSafeId, sanitizeText } from '../../validation/schemas';
import { normalizeVerificationCodeId } from '../../documentLabels';
import {
  buildImmutableRenderedSnapshot,
  buildRealPdfBytes,
  buildResolvedVariableMap,
  formatFolioFromConfig,
  normalizeTemplatePages,
  triggerBlobDownload,
} from '../../documentUtils/documentRenderer';
import {
  computeDocumentIsPublic,
  createDefaultInstitutionalDocFolioConfig,
  isInstitutionalDocPubliclyVisible,
  isValidInstitutionalStatusTransition,
} from '../../institutionalDocsLogic';
import { resolveDestinationLabels } from '../../portalDestinations';
import { normalizeInstitutionalBrandName } from '../../portalTheme';
import { buildAuditLogEntry } from './centroFirmasHelperBridge';
import { writeAuditLog } from './adminService';
import type {
  DocumentTemplateConfig,
  DownloadableDocumentRecord,
  GraphicSignatureRecord,
  InstitutionalDocCategoryRecord,
  InstitutionalDocFolioConfig,
  InstitutionalDocTypeOtherParams,
  InstitutionalDocTypeRecord,
  InstitutionalDocTypeStatus,
  InstitutionalDocumentRecord,
  InstitutionalDocumentStatus,
  InstitutionalDocumentVisibility,
  InstitutionalSealRecord,
  IssuingActorRecord,
  LawOrDecreeRecord,
  RenderedDocumentSnapshot,
  UploadedPdfMetadata,
} from '../../../types/portal';

const MAX_INLINE_PDF_BYTES = 550 * 1024;
const MAX_UPLOAD_PDF_BYTES = 15 * 1024 * 1024;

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
    throw new Error(data.error || `Error en solicitud al servidor (HTTP ${res.status}).`);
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
  return (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  );
}

/**
 * Plantilla inicial en blanco para diseñar un Documento Institucional general
 * (sin variables de formularios ciudadanos).
 */
export function createDefaultInstitutionalDocTemplateConfig(
  titleHint = 'Documento Institucional Oficial',
): DocumentTemplateConfig {
  const safeTitle = sanitizeText(titleHint, 180) || 'Documento Institucional Oficial';
  return {
    templateVersion: 1,
    pageSize: 'A4',
    pageOrientation: 'portrait',
    widthMm: 210,
    heightMm: 297,
    marginMm: 14,
    backgroundColor: '#fcfbf9',
    backgroundUrl: '',
    backgroundFit: 'cover',
    elements: [],
    pages: [
      {
        pageId: 'pg_1',
        label: 'Página 1',
        preset: 'A4',
        pageOrientation: 'portrait',
        widthMm: 210,
        heightMm: 297,
        marginMm: 14,
        backgroundColor: '#fcfbf9',
        backgroundUrl: '',
        backgroundFit: 'cover',
        elements: [
          {
            elementId: 'el_entity_top',
            pageId: 'pg_1',
            kind: 'variable',
            label: 'Entidad emisora',
            content: '{{entidad_emisora}}',
            variableToken: '{{entidad_emisora}}',
            x: 10,
            y: 8,
            width: 80,
            height: 7,
            fontSize: 13,
            fontWeight: 'semibold',
            fontStyle: 'normal',
            textDecoration: 'none',
            lineHeight: 1.35,
            zIndex: 2,
            fontFamily: 'serif',
            color: '#0c2340',
            align: 'center',
          },
          {
            elementId: 'el_doc_heading',
            pageId: 'pg_1',
            kind: 'text',
            label: 'Título del documento',
            content: safeTitle,
            variableToken: '',
            x: 10,
            y: 16,
            width: 80,
            height: 9,
            fontSize: 19,
            fontWeight: 'bold',
            fontStyle: 'normal',
            textDecoration: 'none',
            lineHeight: 1.25,
            zIndex: 2,
            fontFamily: 'serif',
            color: '#0c2340',
            align: 'center',
          },
          {
            elementId: 'el_folio_line',
            pageId: 'pg_1',
            kind: 'variable',
            label: 'Folio y fecha oficial',
            content: 'Folio: {{folio}} · Fecha de emisión: {{fecha_emision}}',
            variableToken: '{{folio}}',
            x: 12,
            y: 28,
            width: 76,
            height: 6,
            fontSize: 10.5,
            fontWeight: 'normal',
            fontStyle: 'normal',
            textDecoration: 'none',
            lineHeight: 1.35,
            zIndex: 2,
            fontFamily: 'mono',
            color: '#4f5a69',
            align: 'center',
          },
          {
            elementId: 'el_body_placeholder',
            pageId: 'pg_1',
            kind: 'text',
            label: 'Cuerpo principal',
            content:
              'Texto oficial del documento institucional. Puede editar libremente las secciones, fuentes, firma y sellos desde este diseñador.',
            variableToken: '',
            x: 12,
            y: 38,
            width: 76,
            height: 26,
            fontSize: 12,
            fontWeight: 'normal',
            fontStyle: 'normal',
            textDecoration: 'none',
            lineHeight: 1.5,
            zIndex: 2,
            fontFamily: 'serif',
            color: '#1a1816',
            align: 'left',
          },
          {
            elementId: 'el_qr_box',
            pageId: 'pg_1',
            kind: 'qr',
            label: 'QR de verificación',
            content: '{{qr_verificacion}}',
            variableToken: '{{qr_verificacion}}',
            x: 78,
            y: 78,
            width: 13,
            height: 13,
            fontSize: 10,
            fontWeight: 'normal',
            fontStyle: 'normal',
            textDecoration: 'none',
            lineHeight: 1.2,
            zIndex: 4,
            fontFamily: 'mono',
            color: '#1a1816',
            align: 'center',
          },
        ],
      },
    ],
  };
}

/**
 * 1. GESTIÓN DE CATEGORÍAS DOCUMENTALES
 */
export async function fetchAllInstitutionalDocCategories(): Promise<
  InstitutionalDocCategoryRecord[]
> {
  const path = 'institutionalDocCategories';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as InstitutionalDocCategoryRecord)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function saveInstitutionalDocCategory(input: {
  categoryId?: string;
  code: string;
  name: string;
  description: string;
  isActive: boolean;
  actorUid: string;
  actorEmail: string;
}): Promise<InstitutionalDocCategoryRecord> {
  const cleanCode = sanitizeText(input.code, 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
  const cleanName = sanitizeText(input.name, 120);
  const cleanDesc = sanitizeText(input.description, 600);
  const categoryId = input.categoryId || generateSafeId('catdoc');

  await postJsonAuth('/api/institutional-docs/validate-category', {
    categoryId,
    code: cleanCode,
    name: cleanName,
  });

  const ref = doc(db, 'institutionalDocCategories', categoryId);
  const existing = await getDoc(ref);

  try {
    if (existing.exists()) {
      await updateDoc(ref, {
        code: cleanCode,
        name: cleanName,
        description: cleanDesc,
        isActive: input.isActive,
        updatedByUid: input.actorUid,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        categoryId,
        code: cleanCode,
        name: cleanName,
        description: cleanDesc,
        isActive: input.isActive,
        createdByUid: input.actorUid,
        updatedByUid: input.actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: existing.exists() ? 'update_inst_doc_category' : 'create_inst_doc_category',
      module: 'laws',
      targetCollection: 'institutionalDocCategories',
      targetId: categoryId,
      summary: `Categoría documental "${cleanName}" (${cleanCode}) ${input.isActive ? 'activa' : 'inactiva'}.`,
    });

    const refreshed = await getDoc(ref);
    return refreshed.data() as InstitutionalDocCategoryRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `institutionalDocCategories/${categoryId}`);
  }
}

export async function toggleInstitutionalDocCategoryActive(input: {
  category: InstitutionalDocCategoryRecord;
  isActive: boolean;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const path = `institutionalDocCategories/${input.category.categoryId}`;
  try {
    await updateDoc(doc(db, 'institutionalDocCategories', input.category.categoryId), {
      isActive: input.isActive,
      updatedByUid: input.actorUid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: input.isActive ? 'activate_inst_doc_category' : 'deactivate_inst_doc_category',
      module: 'laws',
      targetCollection: 'institutionalDocCategories',
      targetId: input.category.categoryId,
      summary: `Categoría "${input.category.name}" ${input.isActive ? 'activada' : 'desactivada'}.`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * 2. GESTIÓN DE FICHAS (TIPOS DE DOCUMENTOS)
 */
export async function fetchAllInstitutionalDocTypes(): Promise<
  InstitutionalDocTypeRecord[]
> {
  const path = 'institutionalDocTypes';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) => d.data() as InstitutionalDocTypeRecord)
      .sort((a, b) => a.name.localeCompare(b.name));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function createInstitutionalDocType(input: {
  code: string;
  name: string;
  description: string;
  status: InstitutionalDocTypeStatus;
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<InstitutionalDocTypeRecord> {
  const typeId = generateSafeId('doctype');
  const cleanCode = sanitizeText(input.code, 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
  const cleanName = sanitizeText(input.name, 160);
  const cleanDesc = sanitizeText(input.description, 1200);

  await postJsonAuth('/api/institutional-docs/validate-ficha-config', {
    typeId,
    code: cleanCode,
    name: cleanName,
    allowedEntityIds: [],
    allowedAuthorityIds: [],
  });

  const nowISO = new Date().toISOString();
  const payload = {
    typeId,
    code: cleanCode,
    name: cleanName,
    description: cleanDesc,
    status: input.status,
    allowedCategoryIds: [],
    complementaryInfo: '',
    folioConfig: createDefaultInstitutionalDocFolioConfig(cleanCode),
    allowedEntityIds: [],
    allowedAuthorityIds: [],
    otherParams: {
      defaultVisibility: 'public' as InstitutionalDocumentVisibility,
      requireVerificationRecord: true,
      defaultTargetPageKey: 'leyes',
      defaultTargetSubpageKey: '',
      allowHistoricalDates: true,
      notes: '',
    } satisfies InstitutionalDocTypeOtherParams,
    migratedLegacyKind: '',
    modificationHistory: [
      {
        action: 'created',
        summary: `Ficha creada (${cleanCode}) con estado ${input.status}.`,
        actorUid: input.actorUid,
        actorName: sanitizeText(input.actorName, 120),
        atISO: nowISO,
      },
    ],
    createdByUid: input.actorUid,
    updatedByUid: input.actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'institutionalDocTypes', typeId), payload);
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'create_inst_doc_type',
      module: 'laws',
      targetCollection: 'institutionalDocTypes',
      targetId: typeId,
      summary: `Ficha documental "${cleanName}" (${cleanCode}) creada.`,
    });
    const snap = await getDoc(doc(db, 'institutionalDocTypes', typeId));
    return snap.data() as InstitutionalDocTypeRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `institutionalDocTypes/${typeId}`);
  }
}

export async function saveInstitutionalDocTypeConfig(input: {
  existing: InstitutionalDocTypeRecord;
  code: string;
  name: string;
  description: string;
  status: InstitutionalDocTypeStatus;
  allowedCategoryIds: string[];
  complementaryInfo: string;
  folioConfig: InstitutionalDocFolioConfig;
  allowedEntityIds: string[];
  allowedAuthorityIds: string[];
  otherParams: InstitutionalDocTypeOtherParams;
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<InstitutionalDocTypeRecord> {
  const { existing } = input;
  const cleanCode = sanitizeText(input.code, 48).toUpperCase().replace(/[^A-Z0-9_-]/g, '-');
  const cleanName = sanitizeText(input.name, 160);
  const cleanDesc = sanitizeText(input.description, 1200);

  await postJsonAuth('/api/institutional-docs/validate-ficha-config', {
    typeId: existing.typeId,
    code: cleanCode,
    name: cleanName,
    allowedEntityIds: input.allowedEntityIds,
    allowedAuthorityIds: input.allowedAuthorityIds,
  });

  const cleanFolioConfig: InstitutionalDocFolioConfig = {
    prefix: sanitizeText(input.folioConfig.prefix || cleanCode, 48)
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '-'),
    pattern: sanitizeText(input.folioConfig.pattern || '{PREFIX}-{YYYY}-{SEQ}', 80),
    nextConsecutive: Math.max(1, Math.floor(Number(input.folioConfig.nextConsecutive || 1))),
    padding: Math.min(8, Math.max(2, Math.floor(Number(input.folioConfig.padding || 4)))),
    annualReset: Boolean(input.folioConfig.annualReset),
    year: Math.min(
      2200,
      Math.max(2000, Math.floor(Number(input.folioConfig.year || new Date().getFullYear()))),
    ),
    presentationNote: sanitizeText(input.folioConfig.presentationNote || '', 300),
  };

  const nowISO = new Date().toISOString();
  const nextHistory = [
    ...(existing.modificationHistory || []).slice(-39),
    {
      action: 'configured',
      summary: `Configuración actualizada (${cleanCode}, estado: ${input.status}).`,
      actorUid: input.actorUid,
      actorName: sanitizeText(input.actorName, 120),
      atISO: nowISO,
    },
  ];

  const path = `institutionalDocTypes/${existing.typeId}`;
  try {
    await updateDoc(doc(db, 'institutionalDocTypes', existing.typeId), {
      code: cleanCode,
      name: cleanName,
      description: cleanDesc,
      status: input.status,
      allowedCategoryIds: Array.from(new Set(input.allowedCategoryIds)).slice(0, 40),
      complementaryInfo: sanitizeText(input.complementaryInfo, 2000),
      folioConfig: cleanFolioConfig,
      allowedEntityIds: Array.from(new Set(input.allowedEntityIds)).slice(0, 50),
      allowedAuthorityIds: Array.from(new Set(input.allowedAuthorityIds)).slice(0, 100),
      otherParams: {
        defaultVisibility: input.otherParams.defaultVisibility || 'public',
        requireVerificationRecord: input.otherParams.requireVerificationRecord !== false,
        defaultTargetPageKey: sanitizeText(
          input.otherParams.defaultTargetPageKey || 'leyes',
          80,
        ),
        defaultTargetSubpageKey: sanitizeText(
          input.otherParams.defaultTargetSubpageKey || '',
          80,
        ),
        allowHistoricalDates: input.otherParams.allowHistoricalDates !== false,
        notes: sanitizeText(input.otherParams.notes || '', 800),
      },
      modificationHistory: nextHistory,
      updatedByUid: input.actorUid,
      updatedAt: serverTimestamp(),
    });

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'update_inst_doc_type',
      module: 'laws',
      targetCollection: 'institutionalDocTypes',
      targetId: existing.typeId,
      summary: `Configuración de ficha "${cleanName}" (${cleanCode}) guardada.`,
    });

    const refreshed = await getDoc(doc(db, 'institutionalDocTypes', existing.typeId));
    return refreshed.data() as InstitutionalDocTypeRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function transitionInstitutionalDocTypeStatus(input: {
  docType: InstitutionalDocTypeRecord;
  nextStatus: InstitutionalDocTypeStatus;
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<void> {
  const { docType, nextStatus } = input;
  const nowISO = new Date().toISOString();
  const nextHistory = [
    ...(docType.modificationHistory || []).slice(-39),
    {
      action: `status_${nextStatus}`,
      summary: `Estado de ficha cambiado a ${nextStatus}.`,
      actorUid: input.actorUid,
      actorName: sanitizeText(input.actorName, 120),
      atISO: nowISO,
    },
  ];
  const path = `institutionalDocTypes/${docType.typeId}`;
  try {
    await updateDoc(doc(db, 'institutionalDocTypes', docType.typeId), {
      status: nextStatus,
      modificationHistory: nextHistory,
      updatedByUid: input.actorUid,
      updatedAt: serverTimestamp(),
    });
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: `doc_type_${nextStatus}`,
      module: 'laws',
      targetCollection: 'institutionalDocTypes',
      targetId: docType.typeId,
      summary: `Ficha "${docType.name}" marcada como "${nextStatus}".`,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

/**
 * 3. CONSULTA DE DOCUMENTOS Y CONTADORES (SIN DESPERDICIAR FOLIOS)
 */
function normalizeInstitutionalDocBrand(
  record: InstitutionalDocumentRecord,
): InstitutionalDocumentRecord {
  return {
    ...record,
    issuerEntityName:
      normalizeInstitutionalBrandName(record.issuerEntityName) ||
      record.issuerEntityName,
  };
}

export async function fetchAllInstitutionalDocuments(): Promise<
  InstitutionalDocumentRecord[]
> {
  const path = 'institutionalDocuments';
  try {
    const snap = await getDocs(collection(db, path));
    return snap.docs
      .map((d) =>
        normalizeInstitutionalDocBrand(d.data() as InstitutionalDocumentRecord),
      )
      .sort((a, b) => {
        const aTime = toMillis(a.updatedAt) || Date.parse(a.incorporatedAtISO || '') || 0;
        const bTime = toMillis(b.updatedAt) || Date.parse(b.incorporatedAtISO || '') || 0;
        return bTime - aTime;
      });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchPublicInstitutionalDocuments(): Promise<
  InstitutionalDocumentRecord[]
> {
  const path = 'institutionalDocuments';
  try {
    const q = query(
      collection(db, path),
      where('status', '==', 'published'),
      where('visibility', '==', 'public'),
      where('isPublic', '==', true),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) =>
        normalizeInstitutionalDocBrand(d.data() as InstitutionalDocumentRecord),
      )
      .filter((d) => isInstitutionalDocPubliclyVisible(d))
      .sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchAuthenticatedRestrictedDocuments(): Promise<
  InstitutionalDocumentRecord[]
> {
  const path = 'institutionalDocuments';
  try {
    const q = query(
      collection(db, path),
      where('status', '==', 'published'),
      where('visibility', '==', 'restricted_auth'),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) =>
        normalizeInstitutionalDocBrand(d.data() as InstitutionalDocumentRecord),
      )
      .sort((a, b) => (b.issueDate || '').localeCompare(a.issueDate || ''));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function previewNextFolioForType(
  docType: InstitutionalDocTypeRecord,
): Promise<string> {
  const cfg = docType.folioConfig || createDefaultInstitutionalDocFolioConfig(docType.code);
  const currentYear = cfg.annualReset ? new Date().getFullYear() : cfg.year;
  let nextSeq = Math.max(1, Number(cfg.nextConsecutive || 1));

  try {
    const counterSnap = await getDoc(doc(db, 'institutionalDocCounters', docType.typeId));
    if (counterSnap.exists()) {
      const data = counterSnap.data() as { counter?: number; year?: number };
      const storedCounter = Number(data.counter || 0);
      const storedYear = Number(data.year || 0);
      if (cfg.annualReset && storedYear && storedYear !== currentYear) {
        nextSeq = 1;
      } else {
        nextSeq = Math.max(storedCounter + 1, nextSeq);
      }
    }
  } catch {
    // Fallback a estimación local si el contador aún no existe
  }

  return formatFolioFromConfig(cfg, nextSeq, currentYear);
}

export async function checkInstitutionalFolioAvailability(
  folio: string,
  excludeDocId?: string,
): Promise<{ available: boolean; reason?: string }> {
  return postJsonAuth<{ available: boolean; reason?: string }>(
    '/api/institutional-docs/check-folio-availability',
    {
      folio: folio.trim(),
      excludeDocId: excludeDocId || '',
    },
  );
}

/**
 * 4. SUBIDA Y RESGUARDO PRIVADO/PÚBLICO DE PDF
 */
export async function validatePdfFileForUpload(file: File): Promise<{
  bytes: Uint8Array;
  sha256Checksum: string;
}> {
  if (file.size <= 0 || file.size > MAX_UPLOAD_PDF_BYTES) {
    throw new Error('El archivo PDF debe pesar entre 1 byte y 15 MB.');
  }
  const isPdfMime =
    file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  if (!isPdfMime) {
    throw new Error('Solo se permiten archivos en formato PDF (.pdf).');
  }
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (!hasPdfMagicBytes(bytes)) {
    throw new Error(
      'El archivo seleccionado no tiene una cabecera PDF válida (%PDF-). Verifique que sea un PDF íntegro.',
    );
  }
  const sha256Checksum = await computeSha256Hex(buffer);
  return { bytes, sha256Checksum };
}

async function persistPdfBytesSecurely(input: {
  bytes: Uint8Array;
  fileName: string;
  sha256Checksum: string;
  docId: string;
  actorUid: string;
  status: InstitutionalDocumentStatus;
  visibility: InstitutionalDocumentVisibility;
}): Promise<UploadedPdfMetadata> {
  const { bytes, fileName, sha256Checksum, docId, actorUid, status, visibility } = input;
  const isPublished = status === 'published';
  const targetIsPublic = computeDocumentIsPublic(status, visibility);
  const folder = targetIsPublic
    ? `public/institutional/docs/${docId}`
    : `private/institutional/${docId}`;
  const uploadedAtISO = new Date().toISOString();

  const fileObj = new File(
    [bytes.buffer as ArrayBuffer],
    fileName.endsWith('.pdf') ? fileName : `${fileName}.pdf`,
    { type: 'application/pdf' },
  );

  try {
    const uploaded = await uploadProtectedFile(folder, fileObj);
    return {
      fileName: fileObj.name,
      fileSize: bytes.byteLength,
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
      msg.includes('depósito de Firebase Storage') ||
      msg.includes('Firebase Storage rechazó') ||
      msg.includes('No fue posible subir');

    if (isBucketMissing && bytes.byteLength <= MAX_INLINE_PDF_BYTES) {
      const blobId = generateSafeId('instpdf');
      const base64Data = uint8ToBase64(bytes);
      try {
        await setDoc(doc(db, 'institutionalDocumentFiles', blobId), {
          blobId,
          docId,
          fileName: sanitizeText(fileObj.name, 160),
          contentType: 'application/pdf',
          fileSize: bytes.byteLength,
          sha256Checksum,
          base64Data,
          visibility,
          isPublished,
          isPublic: targetIsPublic,
          createdByUid: actorUid,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `institutionalDocumentFiles/${blobId}`,
        );
      }

      return {
        fileName: fileObj.name,
        fileSize: bytes.byteLength,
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

/**
 * 5. INCORPORACIÓN FINAL DE DOCUMENTO (SUBIDA O DISEÑO PDF) TRAS VISTA PREVIA CONFIRMADA
 */
export interface IncorporateInstitutionalDocumentInput {
  docType: InstitutionalDocTypeRecord;
  creationMode: 'upload' | 'design';
  title: string;
  description: string;
  complementaryInfo: string;
  customFolio: string;
  categoryIds: string[];
  issuerEntityId: string;
  issuerAuthorityId: string;
  issueDate: string;
  historicalDateNote: string;
  status: InstitutionalDocumentStatus;
  visibility: InstitutionalDocumentVisibility;
  targetPageKey: string;
  targetSubpageKey: string;
  // Para subida de PDF
  rawPdfBytes?: Uint8Array | null;
  rawPdfFileName?: string;
  rawPdfSha256?: string;
  // Para diseño PDF
  templateConfig?: DocumentTemplateConfig | null;
  actors: IssuingActorRecord[];
  signatures: GraphicSignatureRecord[];
  seals: InstitutionalSealRecord[];
  actorUid: string;
  actorEmail: string;
  actorName: string;
}

export async function incorporateInstitutionalDocument(
  input: IncorporateInstitutionalDocumentInput,
): Promise<InstitutionalDocumentRecord> {
  const {
    docType,
    creationMode,
    actorUid,
    actorEmail,
    actorName,
    signatures,
    seals,
  } = input;

  if (docType.status !== 'active') {
    throw new Error('La ficha seleccionada no se encuentra activa para incorporar documentos.');
  }

  if (creationMode === 'upload' && (!input.rawPdfBytes || input.rawPdfBytes.byteLength < 10)) {
    throw new Error('Debe adjuntar un archivo PDF válido antes de confirmar el guardado.');
  }
  if (creationMode === 'design' && !input.templateConfig) {
    throw new Error('No hay diseño documental cargado para generar el PDF.');
  }

  const docId = generateSafeId('instdoc');
  const pages = input.templateConfig ? normalizeTemplatePages(input.templateConfig) : [];
  const allElements = pages.flatMap((p) => p.elements);
  const signatureIds = Array.from(
    new Set(
      allElements
        .filter((el) => el.kind === 'signature' && el.resourceId)
        .map((el) => el.resourceId!),
    ),
  );
  const sealIds = Array.from(
    new Set(
      allElements
        .filter((el) => el.kind === 'seal' && el.resourceId)
        .map((el) => el.resourceId!),
    ),
  );

  // Validación estricta en servidor + asignación atómica de folio SOLO en confirmación final
  const serverValidation = await postJsonAuth<{
    ok: boolean;
    folio: string;
    folioIsCustom: boolean;
    verificationCode: string;
    sha256Checksum: string;
    incorporatedAtISO: string;
    categoryNamesSnapshot: string[];
    entityId: string;
    entityName: string;
    authorityId: string;
    authorityName: string;
    authorityTitle: string;
    operatorName: string;
    operatorEmail: string;
  }>('/api/institutional-docs/validate-incorporation', {
    docId,
    typeId: docType.typeId,
    title: sanitizeText(input.title, 240),
    customFolio: input.customFolio.trim(),
    creationMode,
    issueDate: input.issueDate,
    categoryIds: input.categoryIds,
    issuerEntityId: input.issuerEntityId,
    issuerAuthorityId: input.issuerAuthorityId,
    signatureIds,
    sealIds,
    templateSerialized: input.templateConfig ? JSON.stringify(input.templateConfig) : '',
    autoAllocateIfBlank: true,
  });

  const finalFolio = serverValidation.folio;
  const verificationCode = serverValidation.verificationCode;
  const todayISO = new Date().toISOString().slice(0, 10);
  const isHistoricalDate = input.issueDate.slice(0, 10) !== todayISO;
  const targetIsPublic = computeDocumentIsPublic(input.status, input.visibility);
  const destLabels = resolveDestinationLabels(
    input.targetPageKey || docType.otherParams?.defaultTargetPageKey || 'leyes',
    input.targetSubpageKey || docType.otherParams?.defaultTargetSubpageKey || '',
  );

  let renderedSnapshot: RenderedDocumentSnapshot | null = null;
  let uploadedPdfMeta: UploadedPdfMetadata | null = null;
  let finalSha256 = serverValidation.sha256Checksum;

  if (creationMode === 'design' && input.templateConfig) {
    const variableMap = buildResolvedVariableMap({
      folio: finalFolio,
      verificationCode,
      issueDate: input.issueDate,
      issuerEntityName: serverValidation.entityName,
      issuerAuthorityName: serverValidation.authorityName,
      issuerAuthorityTitle: serverValidation.authorityTitle,
      recipientFullName: undefined,
      formValues: {},
    });

    renderedSnapshot = buildImmutableRenderedSnapshot({
      templateConfig: input.templateConfig,
      resolvedVariables: variableMap,
      signatures,
      seals,
      issuerEntityName: serverValidation.entityName,
      issuerAuthorityName: serverValidation.authorityName,
      issuerAuthorityTitle: serverValidation.authorityTitle,
      isPreviewSample: false,
    });

    const pdfBytes = await buildRealPdfBytes({
      snapshot: renderedSnapshot,
      folio: finalFolio,
      verificationCode,
      title: input.title,
      isSampleWatermark: false,
    });
    finalSha256 =
      (await computeSha256Hex(pdfBytes.buffer as ArrayBuffer)) ||
      serverValidation.sha256Checksum;

    uploadedPdfMeta = await persistPdfBytesSecurely({
      bytes: pdfBytes,
      fileName: `${finalFolio || docId}.pdf`,
      sha256Checksum: finalSha256,
      docId,
      actorUid,
      status: input.status,
      visibility: input.visibility,
    });
  } else if (creationMode === 'upload' && input.rawPdfBytes) {
    finalSha256 =
      input.rawPdfSha256 ||
      (await computeSha256Hex(input.rawPdfBytes.buffer as ArrayBuffer)) ||
      serverValidation.sha256Checksum;

    uploadedPdfMeta = await persistPdfBytesSecurely({
      bytes: input.rawPdfBytes,
      fileName: input.rawPdfFileName || `${finalFolio}.pdf`,
      sha256Checksum: finalSha256,
      docId,
      actorUid,
      status: input.status,
      visibility: input.visibility,
    });
  }

  const shouldIndexForVerification =
    targetIsPublic && docType.otherParams?.requireVerificationRecord !== false;
  const officeRecordId = shouldIndexForVerification ? generateSafeId('ofc') : '';
  const nowISO = serverValidation.incorporatedAtISO;
  const codeDocKey = normalizeVerificationCodeId(verificationCode);
  const opName = sanitizeText(actorName || serverValidation.operatorName || actorEmail, 120);

  const batch = writeBatch(db);
  batch.set(doc(db, 'institutionalDocuments', docId), {
    docId,
    typeId: docType.typeId,
    typeCodeSnapshot: sanitizeText(docType.code, 48),
    typeNameSnapshot: sanitizeText(docType.name, 160),
    title: sanitizeText(input.title, 240),
    description: sanitizeText(input.description, 2500),
    complementaryInfo: sanitizeText(input.complementaryInfo, 2500),
    folio: finalFolio,
    folioIsCustom: serverValidation.folioIsCustom,
    verificationCode,
    sha256Checksum: finalSha256,
    categoryIds: Array.from(new Set(input.categoryIds)).slice(0, 20),
    categoryNamesSnapshot: serverValidation.categoryNamesSnapshot.slice(0, 20),
    issuerEntityId: serverValidation.entityId,
    issuerEntityName: sanitizeText(serverValidation.entityName, 180),
    issuerAuthorityId: serverValidation.authorityId,
    issuerAuthorityName: sanitizeText(serverValidation.authorityName, 180),
    issuerAuthorityTitle: sanitizeText(serverValidation.authorityTitle, 160),
    issueDate: input.issueDate.slice(0, 40),
    isHistoricalDate,
    historicalDateNote: sanitizeText(input.historicalDateNote, 400),
    incorporatedAtISO: nowISO,
    creationMode,
    uploadedPdfMeta,
    fileUrl: uploadedPdfMeta?.fileUrl || '',
    storagePath: uploadedPdfMeta?.storagePath || '',
    inlineBlobDocId: uploadedPdfMeta?.inlineBlobDocId || '',
    templateConfig:
      creationMode === 'design' && input.templateConfig
        ? JSON.parse(JSON.stringify(input.templateConfig))
        : null,
    designVersion:
      creationMode === 'design' ? input.templateConfig?.templateVersion || 1 : 0,
    renderedSnapshot,
    status: input.status,
    visibility: input.visibility,
    isPublic: targetIsPublic,
    targetPageKey: sanitizeText(
      input.targetPageKey || docType.otherParams?.defaultTargetPageKey || 'leyes',
      80,
    ),
    targetPageLabel: sanitizeText(destLabels.pageLabel, 120),
    targetSubpageKey: sanitizeText(input.targetSubpageKey || '', 80),
    targetSubpageLabel: sanitizeText(destLabels.subpageLabel || '', 120),
    officeRecordId,
    legacyOrigin: '',
    legacyOriginId: '',
    publishedAtISO: input.status === 'published' ? nowISO : '',
    publishedByUid: input.status === 'published' ? actorUid : '',
    publishedByName: input.status === 'published' ? opName : '',
    changeHistory: [
      {
        status: input.status,
        action: creationMode === 'design' ? 'created_from_design' : 'incorporated_pdf',
        reason:
          input.status === 'published'
            ? 'Documento incorporado y publicado explícitamente.'
            : `Documento guardado en estado "${input.status}".`,
        actorUid,
        actorName: opName,
        atISO: nowISO,
      },
    ],
    createdByUid: actorUid,
    createdByEmail: actorEmail.slice(0, 254),
    createdByName: opName,
    updatedByUid: actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  if (shouldIndexForVerification) {
    const authorityDisplay =
      serverValidation.authorityName || serverValidation.entityName || docType.name;
    const verifPayload = {
      folio: finalFolio,
      verificationCode,
      documentId: docId,
      officeRecordId,
      title: sanitizeText(input.title, 200),
      category: sanitizeText(serverValidation.categoryNamesSnapshot[0] || 'institutional', 64),
      issuingAuthority: sanitizeText(authorityDisplay, 160),
      issueDate: input.issueDate.slice(0, 40),
      sha256Checksum: finalSha256,
      status: 'active',
      documentKind: 'institutional',
      updatedAt: serverTimestamp(),
    };
    batch.set(doc(db, 'documentVerifications', finalFolio), verifPayload);
    batch.set(doc(db, 'documentVerificationCodes', codeDocKey), verifPayload);

    batch.set(doc(db, 'documentaryOffice', officeRecordId), {
      recordId: officeRecordId,
      folio: finalFolio,
      recordType: 'issuance',
      linkedDocumentId: docId,
      subject: sanitizeText(
        `Documento Institucional (${docType.name}): ${input.title}`,
        220,
      ),
      issuingAuthority: sanitizeText(authorityDisplay, 160),
      status: 'certified',
      notes: sanitizeText(
        `Incorporado por ${opName} (${creationMode === 'design' ? 'Diseñado' : 'PDF subido'}).`,
        2000,
      ),
      handledByUid: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const logId = generateSafeId('log');
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditLogEntry({
      logId,
      actorUid,
      actorEmail,
      operatorName: opName,
      action:
        input.status === 'published'
          ? 'publish_institutional_doc'
          : 'incorporate_institutional_doc',
      module: 'laws',
      targetCollection: 'institutionalDocuments',
      targetId: docId,
      summary: `Documento "${input.title}" (${finalFolio}) incorporado en ficha "${docType.name}" con estado ${input.status} (${input.visibility}).`,
    }),
  );

  try {
    await batch.commit();
    const saved = await getDoc(doc(db, 'institutionalDocuments', docId));
    return saved.data() as InstitutionalDocumentRecord;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `institutionalDocuments/${docId}`);
  }
}

/**
 * 6. TRANSICIONES EXPLÍCITAS DE ESTADO Y VISIBILIDAD (SIN PUBLICACIÓN ACCIDENTAL)
 */
export async function transitionInstitutionalDocumentStatus(input: {
  docRecord: InstitutionalDocumentRecord;
  nextStatus: InstitutionalDocumentStatus;
  nextVisibility?: InstitutionalDocumentVisibility;
  reason: string;
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<InstitutionalDocumentRecord> {
  const { docRecord, nextStatus, actorUid, actorEmail, actorName } = input;
  const effectiveVisibility = input.nextVisibility || docRecord.visibility || 'public';

  if (!isValidInstitutionalStatusTransition(docRecord.status, nextStatus)) {
    throw new Error(
      `Transición no permitida de "${docRecord.status}" hacia "${nextStatus}".`,
    );
  }

  const targetIsPublic = computeDocumentIsPublic(nextStatus, effectiveVisibility);
  const nowISO = new Date().toISOString();
  const opName = sanitizeText(actorName || actorEmail, 120);
  const cleanReason =
    sanitizeText(input.reason, 400) ||
    `Estado actualizado a "${nextStatus}" (${effectiveVisibility}).`;

  const batch = writeBatch(db);
  const nextHistory = [
    ...(docRecord.changeHistory || []).slice(-60),
    {
      status: nextStatus,
      action: `transition_to_${nextStatus}`,
      reason: cleanReason,
      actorUid,
      actorName: opName,
      atISO: nowISO,
    },
  ];

  const needOfficeId =
    targetIsPublic && !docRecord.officeRecordId
      ? generateSafeId('ofc')
      : docRecord.officeRecordId || '';

  batch.update(doc(db, 'institutionalDocuments', docRecord.docId), {
    status: nextStatus,
    visibility: effectiveVisibility,
    isPublic: targetIsPublic,
    officeRecordId: needOfficeId,
    publishedAtISO:
      nextStatus === 'published'
        ? docRecord.publishedAtISO || nowISO
        : docRecord.publishedAtISO || '',
    publishedByUid: nextStatus === 'published' ? actorUid : docRecord.publishedByUid || '',
    publishedByName: nextStatus === 'published' ? opName : docRecord.publishedByName || '',
    changeHistory: nextHistory,
    updatedByUid: actorUid,
    updatedAt: serverTimestamp(),
  });

  if (docRecord.inlineBlobDocId) {
    batch.update(doc(db, 'institutionalDocumentFiles', docRecord.inlineBlobDocId), {
      isPublished: nextStatus === 'published',
      visibility: effectiveVisibility,
      isPublic: targetIsPublic,
    });
  }

  const portalMediaId = docRecord.fileUrl ? extractPortalMediaId(docRecord.fileUrl) : null;
  if (portalMediaId) {
    const nextMediaScope = targetIsPublic ? 'public' : 'restricted_auth';
    const mediaSnap = await getDoc(doc(db, 'portalMedia', portalMediaId)).catch(() => null);
    if (mediaSnap?.exists()) {
      const mediaData = mediaSnap.data() as { chunkCount?: number };
      batch.update(doc(db, 'portalMedia', portalMediaId), {
        isPublic: targetIsPublic,
        accessScope: nextMediaScope,
      });
      const count = Number(mediaData.chunkCount || 0);
      for (let idx = 0; idx < count; idx += 1) {
        batch.update(doc(db, 'portalMediaChunks', `${portalMediaId}_c${idx}`), {
          isPublic: targetIsPublic,
          accessScope: nextMediaScope,
        });
      }
    }
  }

  const codeKey = normalizeVerificationCodeId(docRecord.verificationCode);
  const existingVerifSnap = await getDoc(doc(db, 'documentVerifications', docRecord.folio));

  if (targetIsPublic) {
    const authorityDisplay =
      docRecord.issuerAuthorityName ||
      docRecord.issuerEntityName ||
      docRecord.typeNameSnapshot ||
      'Unifexia';
    const verifPayload = {
      folio: docRecord.folio,
      verificationCode: docRecord.verificationCode,
      documentId: docRecord.docId,
      officeRecordId: needOfficeId,
      title: sanitizeText(docRecord.title, 200),
      category: sanitizeText(
        docRecord.categoryNamesSnapshot?.[0] || docRecord.typeNameSnapshot || 'institutional',
        64,
      ),
      issuingAuthority: sanitizeText(authorityDisplay, 160),
      issueDate: docRecord.issueDate,
      sha256Checksum: docRecord.sha256Checksum,
      status: 'active',
      statusReason: cleanReason,
      statusChangedAtISO: nowISO,
      documentKind: 'institutional',
      updatedAt: serverTimestamp(),
    };
    batch.set(doc(db, 'documentVerifications', docRecord.folio), verifPayload, {
      merge: true,
    });
    if (codeKey) {
      batch.set(doc(db, 'documentVerificationCodes', codeKey), verifPayload, {
        merge: true,
      });
    }
    if (!docRecord.officeRecordId && needOfficeId) {
      batch.set(doc(db, 'documentaryOffice', needOfficeId), {
        recordId: needOfficeId,
        folio: docRecord.folio,
        recordType: 'issuance',
        linkedDocumentId: docRecord.docId,
        subject: sanitizeText(
          `Documento Institucional (${docRecord.typeNameSnapshot}): ${docRecord.title}`,
          220,
        ),
        issuingAuthority: sanitizeText(authorityDisplay, 160),
        status: 'certified',
        notes: cleanReason,
        handledByUid: actorUid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } else if (existingVerifSnap.exists()) {
    const patch = {
      status: 'revoked',
      statusReason: cleanReason,
      statusChangedAtISO: nowISO,
      updatedAt: serverTimestamp(),
    };
    batch.update(doc(db, 'documentVerifications', docRecord.folio), patch);
    if (codeKey) {
      batch.set(doc(db, 'documentVerificationCodes', codeKey), patch, { merge: true });
    }
  }

  const logId = generateSafeId('log');
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditLogEntry({
      logId,
      actorUid,
      actorEmail,
      operatorName: opName,
      action: `inst_doc_status_${nextStatus}`,
      module: 'laws',
      targetCollection: 'institutionalDocuments',
      targetId: docRecord.docId,
      summary: `Documento "${docRecord.title}" (${docRecord.folio}) actualizado a "${nextStatus}" (${effectiveVisibility}): ${cleanReason}`,
    }),
  );

  try {
    await batch.commit();
    const updated = await getDoc(doc(db, 'institutionalDocuments', docRecord.docId));
    return updated.data() as InstitutionalDocumentRecord;
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.UPDATE,
      `institutionalDocuments/${docRecord.docId}`,
    );
  }
}

export async function deleteDraftInstitutionalDocument(input: {
  docRecord: InstitutionalDocumentRecord;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const { docRecord, actorUid, actorEmail } = input;
  if (docRecord.status !== 'draft' || docRecord.isPublic) {
    throw new Error('Solo pueden eliminarse borradores internos no publicados.');
  }
  try {
    if (docRecord.inlineBlobDocId) {
      await deleteDoc(
        doc(db, 'institutionalDocumentFiles', docRecord.inlineBlobDocId),
      ).catch(() => undefined);
    }
    await deleteDoc(doc(db, 'institutionalDocuments', docRecord.docId));
    await writeAuditLog({
      actorUid,
      actorEmail,
      action: 'delete_inst_doc_draft',
      module: 'laws',
      targetCollection: 'institutionalDocuments',
      targetId: docRecord.docId,
      summary: `Borrador eliminado: "${docRecord.title}" (${docRecord.folio}).`,
    });
  } catch (err) {
    handleFirestoreError(
      err,
      OperationType.DELETE,
      `institutionalDocuments/${docRecord.docId}`,
    );
  }
}

/**
 * 7. DESCARGA SEGURA DE PDF (STORAGE, INLINE BLOB O RENDER SNAPSHOT)
 */
export async function fetchInstitutionalPdfBytes(
  docRecord: InstitutionalDocumentRecord,
): Promise<Uint8Array | null> {
  if (docRecord.inlineBlobDocId) {
    const primarySnap = await getDoc(
      doc(db, 'institutionalDocumentFiles', docRecord.inlineBlobDocId),
    ).catch(() => null);
    if (primarySnap?.exists()) {
      const data = primarySnap.data() as { base64Data?: string };
      if (data.base64Data) return base64ToUint8(data.base64Data);
    }

    // Compatibilidad con registros migrados desde downloadableDocumentFiles
    const legacySnap = await getDoc(
      doc(db, 'downloadableDocumentFiles', docRecord.inlineBlobDocId),
    ).catch(() => null);
    if (legacySnap?.exists()) {
      const data = legacySnap.data() as { base64Data?: string };
      if (data.base64Data) return base64ToUint8(data.base64Data);
    }
  }

  if (docRecord.fileUrl && /^https?:\/\//i.test(docRecord.fileUrl)) {
    try {
      const res = await fetchAuthorizedMediaResponse(docRecord.fileUrl);
      if (res.ok) {
        const buf = await res.arrayBuffer();
        return new Uint8Array(buf);
      }
    } catch {
      // Fallback abajo
    }
  }

  if (docRecord.creationMode === 'design' && docRecord.renderedSnapshot) {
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

export async function downloadInstitutionalDocumentPdf(
  docRecord: InstitutionalDocumentRecord,
): Promise<void> {
  const safeSlug = (docRecord.folio || docRecord.title || 'documento-unifexia')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');

  const bytes = await fetchInstitutionalPdfBytes(docRecord);
  if (bytes) {
    triggerBlobDownload(bytes, `${safeSlug}.pdf`, 'application/pdf');
    return;
  }

  if (docRecord.fileUrl && /^https?:\/\//i.test(docRecord.fileUrl)) {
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

  throw new Error('No se encontró un archivo PDF disponible para este documento.');
}

/**
 * 8. CONSOLIDACIÓN IDEMPOTENTE DESDE LEYES Y DECRETOS + DOCUMENTOS DESCARGABLES
 * Preserva todos los archivos, folios, códigos de verificación y snapshots existentes.
 */
export interface LegacyInstitutionalMigrationResult {
  pendingCount: number;
  migratedCount: number;
  createdTypesCount: number;
  createdCategoriesCount: number;
  details: string[];
}

export async function countPendingLegacyInstitutionalDocs(): Promise<{
  pendingLawsCount: number;
  pendingDownloadablesCount: number;
  totalPending: number;
}> {
  const [existingDocs, lawsSnap, dlSnap] = await Promise.all([
    fetchAllInstitutionalDocuments().catch(() => [] as InstitutionalDocumentRecord[]),
    getDocs(collection(db, 'lawsAndDecrees')).catch(() => null),
    getDocs(collection(db, 'downloadableDocuments')).catch(() => null),
  ]);

  const migratedIds = new Set(
    existingDocs.map((d) => d.legacyOriginId).filter(Boolean),
  );
  const lawsList = lawsSnap
    ? lawsSnap.docs.map((d) => d.data() as LawOrDecreeRecord)
    : [];
  const dlList = dlSnap
    ? dlSnap.docs.map((d) => d.data() as DownloadableDocumentRecord)
    : [];

  const pendingLawsCount = lawsList.filter((l) => !migratedIds.has(l.actId)).length;
  const pendingDownloadablesCount = dlList.filter(
    (d) => !migratedIds.has(d.docId),
  ).length;

  return {
    pendingLawsCount,
    pendingDownloadablesCount,
    totalPending: pendingLawsCount + pendingDownloadablesCount,
  };
}

export async function migrateLegacyInstitutionalDocs(input: {
  actorUid: string;
  actorEmail: string;
  actorName: string;
}): Promise<LegacyInstitutionalMigrationResult> {
  const { actorUid, actorEmail, actorName } = input;
  const [existingDocs, existingTypes, existingCats, lawsSnap, dlSnap] = await Promise.all([
    fetchAllInstitutionalDocuments(),
    fetchAllInstitutionalDocTypes(),
    fetchAllInstitutionalDocCategories(),
    getDocs(collection(db, 'lawsAndDecrees')).catch(() => null),
    getDocs(collection(db, 'downloadableDocuments')).catch(() => null),
  ]);

  const migratedIds = new Set(
    existingDocs.map((d) => d.legacyOriginId).filter(Boolean),
  );
  const lawsList = (lawsSnap
    ? lawsSnap.docs.map((d) => d.data() as LawOrDecreeRecord)
    : []
  ).filter((l) => !migratedIds.has(l.actId));

  const dlList = (dlSnap
    ? dlSnap.docs.map((d) => d.data() as DownloadableDocumentRecord)
    : []
  ).filter((d) => !migratedIds.has(d.docId));

  const result: LegacyInstitutionalMigrationResult = {
    pendingCount: lawsList.length + dlList.length,
    migratedCount: 0,
    createdTypesCount: 0,
    createdCategoriesCount: 0,
    details: [],
  };

  if (result.pendingCount === 0) {
    return result;
  }

  const batch = writeBatch(db);
  const nowISO = new Date().toISOString();
  const opName = sanitizeText(actorName || actorEmail, 120);

  // Asegurar categoría base solo para clasificar registros heredados
  let legacyNormCategory = existingCats.find(
    (c) => c.code === 'NORMATIVO' || c.code === 'INSTITUCIONAL',
  );
  if (!legacyNormCategory) {
    const catId = 'cat_migrated_institutional';
    legacyNormCategory = {
      categoryId: catId,
      code: 'INSTITUCIONAL',
      name: 'Institucional / Normativo',
      description: 'Categoría documental base consolidada durante la reorganización.',
      isActive: true,
      createdByUid: actorUid,
      updatedByUid: actorUid,
      createdAt: null,
      updatedAt: null,
    };
    batch.set(doc(db, 'institutionalDocCategories', catId), {
      ...legacyNormCategory,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    result.createdCategoriesCount += 1;
  }

  let lawsType = existingTypes.find(
    (t) => t.migratedLegacyKind === 'lawsAndDecrees' || t.code === 'LEYES-DECRETOS',
  );
  if (lawsList.length > 0 && !lawsType) {
    const typeId = 'type_legacy_laws_decrees';
    lawsType = {
      typeId,
      code: 'LEYES-DECRETOS',
      name: 'Leyes y Decretos',
      description:
        'Disposiciones normativas, leyes, decretos y resoluciones consolidadas del acervo oficial.',
      status: 'active',
      allowedCategoryIds: [legacyNormCategory.categoryId],
      complementaryInfo: 'Ficha consolidada sin pérdida de datos desde Leyes y Decretos.',
      folioConfig: createDefaultInstitutionalDocFolioConfig('LEY'),
      allowedEntityIds: [],
      allowedAuthorityIds: [],
      otherParams: {
        defaultVisibility: 'public',
        requireVerificationRecord: true,
        defaultTargetPageKey: 'leyes',
        defaultTargetSubpageKey: '',
        allowHistoricalDates: true,
        notes: 'Publicación en /leyes.',
      },
      migratedLegacyKind: 'lawsAndDecrees',
      createdByUid: actorUid,
      updatedByUid: actorUid,
      createdAt: null,
      updatedAt: null,
    };
    batch.set(doc(db, 'institutionalDocTypes', typeId), {
      ...lawsType,
      modificationHistory: [
        {
          action: 'migrated',
          summary: 'Ficha creada automáticamente al consolidar Leyes y Decretos.',
          actorUid,
          actorName: opName,
          atISO: nowISO,
        },
      ],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    result.createdTypesCount += 1;
  }

  let dlType = existingTypes.find(
    (t) =>
      t.migratedLegacyKind === 'downloadableDocuments' ||
      t.code === 'DOCS-DESCARGABLES',
  );
  if (dlList.length > 0 && !dlType) {
    const typeId = 'type_legacy_downloadables';
    dlType = {
      typeId,
      code: 'DOCS-DESCARGABLES',
      name: 'Documentos Descargables Consolidados',
      description:
        'Documentos institucionales generales trasladados desde el anterior módulo Documentación.',
      status: 'active',
      allowedCategoryIds: [legacyNormCategory.categoryId],
      complementaryInfo:
        'Conserva folios originales, códigos de verificación y destino de publicación.',
      folioConfig: createDefaultInstitutionalDocFolioConfig('DOC-INST'),
      allowedEntityIds: [],
      allowedAuthorityIds: [],
      otherParams: {
        defaultVisibility: 'public',
        requireVerificationRecord: true,
        defaultTargetPageKey: 'informacion-institucional',
        defaultTargetSubpageKey: '',
        allowHistoricalDates: true,
        notes: 'Consolidación sin pérdida de datos.',
      },
      migratedLegacyKind: 'downloadableDocuments',
      createdByUid: actorUid,
      updatedByUid: actorUid,
      createdAt: null,
      updatedAt: null,
    };
    batch.set(doc(db, 'institutionalDocTypes', typeId), {
      ...dlType,
      modificationHistory: [
        {
          action: 'migrated',
          summary: 'Ficha creada automáticamente al consolidar documentos descargables.',
          actorUid,
          actorName: opName,
          atISO: nowISO,
        },
      ],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    result.createdTypesCount += 1;
  }

  for (const act of lawsList) {
    if (!lawsType) break;
    const docId = `inst_law_${act.actId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const mappedStatus: InstitutionalDocumentStatus =
      act.status === 'published'
        ? 'published'
        : act.status === 'repealed'
          ? 'revoked'
          : 'draft';
    const isPub = mappedStatus === 'published';
    const cleanFolio =
      sanitizeText(act.documentNumber, 64).replace(/[^a-zA-Z0-9_-]/g, '-') || docId;

    batch.set(doc(db, 'institutionalDocuments', docId), {
      docId,
      typeId: lawsType.typeId,
      typeCodeSnapshot: lawsType.code,
      typeNameSnapshot: lawsType.name,
      title: sanitizeText(act.title, 240),
      description: sanitizeText(act.summary, 2500),
      complementaryInfo: act.powerOrBody ? `Órgano vinculado: ${act.powerOrBody}` : '',
      folio: cleanFolio,
      folioIsCustom: true,
      verificationCode: '',
      sha256Checksum: '',
      categoryIds: [legacyNormCategory.categoryId],
      categoryNamesSnapshot: [legacyNormCategory.name],
      issuerEntityId: '',
      issuerEntityName: sanitizeText(act.powerOrBody || '', 180),
      issuerAuthorityId: '',
      issuerAuthorityName: sanitizeText(act.issuingAuthority || '', 180),
      issuerAuthorityTitle: '',
      issueDate: sanitizeText(act.publicationDate || nowISO.slice(0, 10), 40),
      isHistoricalDate: true,
      historicalDateNote: 'Consolidado desde registro histórico de Leyes y Decretos.',
      incorporatedAtISO: nowISO,
      creationMode: 'upload',
      uploadedPdfMeta: act.pdfUrl
        ? {
            fileName: `${cleanFolio}.pdf`,
            fileSize: 0,
            contentType: 'application/pdf',
            storagePath: act.storagePath || '',
            fileUrl: act.pdfUrl,
            sha256Checksum: '',
            uploadedAtISO: nowISO,
            inlineBlobDocId: '',
          }
        : null,
      fileUrl: act.pdfUrl || '',
      storagePath: act.storagePath || '',
      inlineBlobDocId: '',
      templateConfig: null,
      designVersion: 0,
      renderedSnapshot: null,
      status: mappedStatus,
      visibility: 'public',
      isPublic: isPub,
      targetPageKey: 'leyes',
      targetPageLabel: 'Documentos Institucionales',
      targetSubpageKey: '',
      targetSubpageLabel: '',
      officeRecordId: '',
      legacyOrigin: 'lawsAndDecrees',
      legacyOriginId: act.actId,
      publishedAtISO: isPub ? nowISO : '',
      publishedByUid: isPub ? actorUid : '',
      publishedByName: isPub ? opName : '',
      changeHistory: [
        {
          status: mappedStatus,
          action: 'migrated_legacy_law',
          reason: `Consolidado desde Leyes y Decretos (${act.documentNumber}).`,
          actorUid,
          actorName: opName,
          atISO: nowISO,
        },
      ],
      createdByUid: act.createdByUid || actorUid,
      createdByEmail: actorEmail.slice(0, 254),
      createdByName: opName,
      updatedByUid: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    result.migratedCount += 1;
    result.details.push(`Norma "${act.title}" (${act.documentNumber}) consolidada.`);
  }

  for (const dl of dlList) {
    if (!dlType) break;
    const docId = `inst_dl_${dl.docId.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    const mappedStatus: InstitutionalDocumentStatus =
      dl.status === 'active'
        ? 'published'
        : dl.status === 'revoked'
          ? 'revoked'
          : dl.status === 'superseded'
            ? 'archived'
            : 'draft';
    const targetVisibility: InstitutionalDocumentVisibility = 'public';
    const isPub = mappedStatus === 'published' && dl.isPublic === true;

    batch.set(doc(db, 'institutionalDocuments', docId), {
      docId,
      typeId: dlType.typeId,
      typeCodeSnapshot: dlType.code,
      typeNameSnapshot: dlType.name,
      title: sanitizeText(dl.title || 'Documento consolidado', 240),
      description: sanitizeText(dl.description || '', 2500),
      complementaryInfo: sanitizeText(dl.publicNote || '', 2500),
      folio: sanitizeText(dl.folio || docId, 64),
      folioIsCustom: Boolean(dl.folio),
      verificationCode: sanitizeText(dl.verificationCode || '', 64),
      sha256Checksum: sanitizeText(dl.sha256Checksum || '', 128),
      categoryIds: [legacyNormCategory.categoryId],
      categoryNamesSnapshot: [legacyNormCategory.name],
      issuerEntityId: sanitizeText(dl.issuerEntityId || '', 128),
      issuerEntityName: sanitizeText(dl.issuerEntityName || '', 180),
      issuerAuthorityId: sanitizeText(dl.issuerAuthorityId || '', 128),
      issuerAuthorityName: sanitizeText(dl.issuerAuthorityName || '', 180),
      issuerAuthorityTitle: sanitizeText(dl.issuerAuthorityTitle || '', 160),
      issueDate: sanitizeText(dl.issueDate || nowISO.slice(0, 10), 40),
      isHistoricalDate: false,
      historicalDateNote: '',
      incorporatedAtISO: dl.issuedAtISO || nowISO,
      creationMode: dl.sourceMode === 'design' ? 'design' : 'upload',
      uploadedPdfMeta: dl.uploadedPdfMeta || null,
      fileUrl: dl.fileUrl || '',
      storagePath: dl.storagePath || '',
      inlineBlobDocId: dl.inlineBlobDocId || '',
      templateConfig: dl.templateConfig || null,
      designVersion: dl.versionNumber || 1,
      renderedSnapshot: dl.renderedSnapshot || null,
      status: mappedStatus,
      visibility: targetVisibility,
      isPublic: isPub,
      targetPageKey: sanitizeText(dl.targetPageKey || 'informacion-institucional', 80),
      targetPageLabel: sanitizeText(dl.targetPageLabel || '', 120),
      targetSubpageKey: sanitizeText(dl.targetSubpageKey || '', 80),
      targetSubpageLabel: sanitizeText(dl.targetSubpageLabel || '', 120),
      officeRecordId: sanitizeText(dl.officeRecordId || '', 128),
      replacesDocumentId: sanitizeText(dl.replacesDocumentId || '', 128),
      replacesFolio: sanitizeText(dl.replacesFolio || '', 64),
      replacedByDocumentId: sanitizeText(dl.replacedByDocumentId || '', 128),
      replacedByFolio: sanitizeText(dl.replacedByFolio || '', 64),
      legacyOrigin: 'downloadableDocuments',
      legacyOriginId: dl.docId,
      publishedAtISO: isPub ? dl.issuedAtISO || nowISO : '',
      publishedByUid: isPub ? dl.issuedByUid || actorUid : '',
      publishedByName: isPub ? dl.issuedByName || opName : '',
      changeHistory: [
        {
          status: mappedStatus,
          action: 'migrated_legacy_downloadable',
          reason: `Consolidado desde documento descargable (${dl.folio || dl.docId}).`,
          actorUid,
          actorName: opName,
          atISO: nowISO,
        },
      ],
      createdByUid: dl.createdByUid || actorUid,
      createdByEmail: dl.createdByEmail || actorEmail.slice(0, 254),
      createdByName: opName,
      updatedByUid: actorUid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    result.migratedCount += 1;
    result.details.push(
      `Documento descargable "${dl.title}" (${dl.folio || dl.docId}) consolidado.`,
    );
  }

  const logId = generateSafeId('log');
  batch.set(
    doc(db, 'auditLogs', logId),
    buildAuditLogEntry({
      logId,
      actorUid,
      actorEmail,
      operatorName: opName,
      action: 'migrate_legacy_institutional_docs',
      module: 'laws',
      targetCollection: 'institutionalDocuments',
      targetId: 'legacy_consolidation',
      summary: `Consolidación en Documentos Institucionales: ${result.migratedCount} documentos migrados sin pérdida de datos.`,
    }),
  );

  try {
    await batch.commit();
    return result;
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'institutionalDocuments');
  }
}
