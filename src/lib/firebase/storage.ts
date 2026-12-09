import {
  doc,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import { app, auth, db } from './config';
import { handleFirestoreError, OperationType } from './errorHandler';
import { generateSafeId, sanitizeText } from '../validation/schemas';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB
// 510 KiB = 522,240 bytes (divisible entre 3 para chunking Base64 limpio y < 700 KB por doc Firestore)
const RAW_CHUNK_SIZE_BYTES = 510 * 1024;
const MAX_CHUNKS_PER_BATCH = 6;
const STORAGE_ATTEMPT_TIMEOUT_MS = 5500;

let storageFallbackPreferred = false;

export interface UploadedStorageFile {
  storagePath: string;
  downloadUrl: string;
  fileName: string;
  contentType: string;
  size: number;
}

function normalizeMimeType(file: File): string {
  const raw = (file.type || '').trim().toLowerCase();
  if (raw === 'image/jpg') return 'image/jpeg';
  if (ALLOWED_MIME_TYPES.has(raw)) return raw;

  const lowerName = (file.name || '').trim().toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) return 'image/jpeg';
  if (lowerName.endsWith('.webp')) return 'image/webp';
  return raw;
}

export function validateUploadFile(file: File): string | null {
  const normalizedMime = normalizeMimeType(file);
  if (!ALLOWED_MIME_TYPES.has(normalizedMime)) {
    return 'Formato no permitido. Use PDF, PNG, JPG o WEBP.';
  }
  if (file.size <= 0 || file.size > MAX_FILE_SIZE_BYTES) {
    return 'El archivo debe pesar entre 1 byte y 15 MB.';
  }
  return null;
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned.slice(0, 96) || 'documento.pdf';
}

function uint8ToBase64(bytes: Uint8Array): string {
  const sliceLen = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += sliceLen) {
    const chunk = bytes.subarray(i, Math.min(i + sliceLen, bytes.length));
    parts.push(String.fromCharCode(...chunk));
  }
  return btoa(parts.join(''));
}

export function extractPortalMediaId(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  const match = /\/api\/media\/(pmedia_[a-zA-Z0-9_-]+)(?:[?#].*)?$/i.exec(trimmed);
  return match ? match[1] : null;
}

export function isPortalMediaUrl(rawUrl: string): boolean {
  return extractPortalMediaId(rawUrl) !== null;
}

export function resolvePortalMediaRequestUrl(rawUrl: string): string {
  const mediaId = extractPortalMediaId(rawUrl);
  if (mediaId && typeof window !== 'undefined' && window.location?.origin) {
    return `${window.location.origin}/api/media/${mediaId}`;
  }
  return (rawUrl || '').trim();
}

export async function fetchAuthorizedMediaResponse(rawUrl: string): Promise<Response> {
  const resolved = resolvePortalMediaRequestUrl(rawUrl);
  if (isPortalMediaUrl(resolved)) {
    const headers: Record<string, string> = {};
    const currentUser = auth.currentUser;
    if (currentUser) {
      try {
        const token = await currentUser.getIdToken();
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
      } catch {
        // Permite continuar con cookie de sesión o como recurso público
      }
    }
    return fetch(resolved, {
      method: 'GET',
      headers,
      credentials: 'include',
    });
  }
  return fetch(resolved, { method: 'GET' });
}

function resolveAccessPolicy(folderPath: string): {
  cleanFolder: string;
  isPublic: boolean;
  accessScope: 'public' | 'restricted_auth' | 'owner_or_admin';
} {
  const cleanFolder = folderPath.trim().replace(/^\/+|\/+$/g, '').slice(0, 240) || 'uploads';
  if (cleanFolder.startsWith('public/')) {
    return { cleanFolder, isPublic: true, accessScope: 'public' };
  }
  if (cleanFolder.startsWith('private/users/') || cleanFolder.startsWith('protected/')) {
    return { cleanFolder, isPublic: false, accessScope: 'owner_or_admin' };
  }
  return { cleanFolder, isPublic: false, accessScope: 'restricted_auth' };
}

async function uploadViaFirestoreMediaFallback(
  folderPath: string,
  file: File,
  contentType: string,
): Promise<UploadedStorageFile> {
  const currentUser = auth.currentUser;
  if (!currentUser || !currentUser.emailVerified) {
    throw new Error(
      'Debe iniciar sesión con una cuenta institucional verificada para subir archivos.',
    );
  }

  const rawBuffer = await file.arrayBuffer();
  const rawBytes = new Uint8Array(rawBuffer);
  if (rawBytes.byteLength <= 0 || rawBytes.byteLength > MAX_FILE_SIZE_BYTES) {
    throw new Error('El archivo debe pesar entre 1 byte y 15 MB.');
  }

  const mediaId = generateSafeId('pmedia');
  const { cleanFolder, isPublic, accessScope } = resolveAccessPolicy(folderPath);
  const safeDisplayFileName = sanitizeText(file.name || 'archivo', 160) || 'archivo';

  if (rawBytes.byteLength <= RAW_CHUNK_SIZE_BYTES) {
    const base64Data = uint8ToBase64(rawBytes);
    try {
      await setDoc(doc(db, 'portalMedia', mediaId), {
        mediaId,
        folderPath: cleanFolder,
        fileName: safeDisplayFileName,
        contentType,
        fileSize: rawBytes.byteLength,
        chunkCount: 0,
        base64Data,
        isPublic,
        accessScope,
        uploadedByUid: currentUser.uid,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `portalMedia/${mediaId}`);
    }
  } else {
    const chunkCount = Math.ceil(rawBytes.byteLength / RAW_CHUNK_SIZE_BYTES);
    if (chunkCount > 40) {
      throw new Error('El archivo excede la capacidad máxima de almacenamiento segmentado (15 MB).');
    }

    const firstEnd = Math.min(chunkCount, MAX_CHUNKS_PER_BATCH);
    try {
      const initialBatch = writeBatch(db);
      initialBatch.set(doc(db, 'portalMedia', mediaId), {
        mediaId,
        folderPath: cleanFolder,
        fileName: safeDisplayFileName,
        contentType,
        fileSize: rawBytes.byteLength,
        chunkCount,
        base64Data: '',
        isPublic,
        accessScope,
        uploadedByUid: currentUser.uid,
        createdAt: serverTimestamp(),
      });

      for (let i = 0; i < firstEnd; i += 1) {
        const startByte = i * RAW_CHUNK_SIZE_BYTES;
        const endByte = Math.min((i + 1) * RAW_CHUNK_SIZE_BYTES, rawBytes.byteLength);
        const chunkBase64 = uint8ToBase64(rawBytes.subarray(startByte, endByte));
        const chunkId = `${mediaId}_c${i}`;
        initialBatch.set(doc(db, 'portalMediaChunks', chunkId), {
          chunkId,
          mediaId,
          chunkIndex: i,
          base64Data: chunkBase64,
          isPublic,
          accessScope,
          uploadedByUid: currentUser.uid,
          createdAt: serverTimestamp(),
        });
      }
      await initialBatch.commit();

      for (let start = firstEnd; start < chunkCount; start += MAX_CHUNKS_PER_BATCH) {
        const end = Math.min(chunkCount, start + MAX_CHUNKS_PER_BATCH);
        const batch = writeBatch(db);
        for (let i = start; i < end; i += 1) {
          const startByte = i * RAW_CHUNK_SIZE_BYTES;
          const endByte = Math.min((i + 1) * RAW_CHUNK_SIZE_BYTES, rawBytes.byteLength);
          const chunkBase64 = uint8ToBase64(rawBytes.subarray(startByte, endByte));
          const chunkId = `${mediaId}_c${i}`;
          batch.set(doc(db, 'portalMediaChunks', chunkId), {
            chunkId,
            mediaId,
            chunkIndex: i,
            base64Data: chunkBase64,
            isPublic,
            accessScope,
            uploadedByUid: currentUser.uid,
            createdAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `portalMedia/${mediaId}`);
    }
  }

  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://unifexia-portal.vercel.app';

  return {
    storagePath: `firestore-media/${mediaId}`,
    downloadUrl: `${origin}/api/media/${mediaId}`,
    fileName: file.name,
    contentType,
    size: rawBytes.byteLength,
  };
}

async function tryUploadToFirebaseStorage(
  storagePath: string,
  file: File,
  contentType: string,
): Promise<UploadedStorageFile> {
  const storage = getStorage(app);
  storage.maxUploadRetryTime = 4000;
  storage.maxOperationRetryTime = 4000;

  const fileRef = ref(storage, storagePath);

  const timeoutPromise = new Promise<never>((_, reject) => {
    setTimeout(() => {
      reject(new Error('storage/timeout'));
    }, STORAGE_ATTEMPT_TIMEOUT_MS);
  });

  const snapshot = await Promise.race([
    uploadBytes(fileRef, file, { contentType }),
    timeoutPromise,
  ]);
  const downloadUrl = await Promise.race([
    getDownloadURL(snapshot.ref),
    timeoutPromise,
  ]);

  return {
    storagePath,
    downloadUrl,
    fileName: file.name,
    contentType,
    size: file.size,
  };
}

export async function uploadProtectedFile(
  folderPath: string,
  file: File,
): Promise<UploadedStorageFile> {
  const validationError = validateUploadFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const normalizedMime = normalizeMimeType(file);
  const safeName = `${Date.now()}_${sanitizeFileName(file.name)}`;
  const storagePath = `${folderPath.replace(/\/+$/, '')}/${safeName}`;

  if (!storageFallbackPreferred) {
    try {
      return await tryUploadToFirebaseStorage(storagePath, file, normalizedMime);
    } catch {
      storageFallbackPreferred = true;
    }
  }

  return uploadViaFirestoreMediaFallback(folderPath, file, normalizedMime);
}
