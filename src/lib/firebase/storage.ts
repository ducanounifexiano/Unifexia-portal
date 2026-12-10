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
const IMAGE_OPTIMIZE_THRESHOLD_BYTES = 450 * 1024;
const MAX_IMAGE_LONG_EDGE = 1920;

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

async function readImageDimensionsFromHeader(
  file: File,
): Promise<{ width: number; height: number } | null> {
  try {
    const headerBuf = await file.slice(0, 65536).arrayBuffer();
    const bytes = new Uint8Array(headerBuf);
    const view = new DataView(headerBuf);

    // PNG IHDR
    if (
      bytes.length >= 24 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47
    ) {
      const width = view.getUint32(16);
      const height = view.getUint32(20);
      if (width > 0 && height > 0) return { width, height };
    }

    // JPEG SOF markers
    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      let offset = 2;
      while (offset + 9 < bytes.length) {
        if (bytes[offset] !== 0xff) {
          offset += 1;
          continue;
        }
        const marker = bytes[offset + 1];
        if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          offset += 2;
          continue;
        }
        if (offset + 4 >= bytes.length) break;
        const segLen = view.getUint16(offset + 2);
        if (
          (marker >= 0xc0 && marker <= 0xc3) ||
          (marker >= 0xc5 && marker <= 0xc7) ||
          (marker >= 0xc9 && marker <= 0xcb) ||
          (marker >= 0xcd && marker <= 0xcf)
        ) {
          if (offset + 9 <= bytes.length) {
            const height = view.getUint16(offset + 5);
            const width = view.getUint16(offset + 7);
            if (width > 0 && height > 0) return { width, height };
          }
          break;
        }
        if (segLen < 2) break;
        offset += 2 + segLen;
      }
    }

    return null;
  } catch {
    return null;
  }
}

function canvasHasTransparency(ctx: CanvasRenderingContext2D, width: number, height: number): boolean {
  try {
    const data = ctx.getImageData(0, 0, width, height).data;
    // Muestreo rápido de canal alfa
    const step = data.length > 1000000 ? 16 : 4;
    for (let i = 3; i < data.length; i += step) {
      if (data[i] < 252) return true;
    }
    return false;
  } catch {
    return true;
  }
}

function encodeCanvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

async function optimizeImageFileForLowMemory(
  file: File,
  normalizedMime: string,
): Promise<{ file: File; contentType: string }> {
  if (
    typeof document === 'undefined' ||
    normalizedMime === 'application/pdf' ||
    file.size <= IMAGE_OPTIMIZE_THRESHOLD_BYTES
  ) {
    return { file, contentType: normalizedMime };
  }

  let bitmap: ImageBitmap | null = null;
  let canvas: HTMLCanvasElement | null = null;

  try {
    const headerDims = await readImageDimensionsFromHeader(file);

    if (typeof createImageBitmap === 'function') {
      if (headerDims) {
        const longSide = Math.max(headerDims.width, headerDims.height);
        const resizeOpts: ImageBitmapOptions =
          longSide > MAX_IMAGE_LONG_EDGE
            ? headerDims.width >= headerDims.height
              ? { resizeWidth: MAX_IMAGE_LONG_EDGE, resizeQuality: 'high' }
              : { resizeHeight: MAX_IMAGE_LONG_EDGE, resizeQuality: 'high' }
            : {};
        try {
          bitmap = await createImageBitmap(file, resizeOpts);
        } catch {
          bitmap = await createImageBitmap(file);
        }
      } else {
        bitmap = await createImageBitmap(file);
      }
    }

    let sourceWidth = bitmap?.width || 0;
    let sourceHeight = bitmap?.height || 0;

    if (!bitmap) {
      const objectUrl = URL.createObjectURL(file);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error('No se pudo decodificar la imagen.'));
          el.src = objectUrl;
        });
        sourceWidth = img.naturalWidth || img.width || 1;
        sourceHeight = img.naturalHeight || img.height || 1;
        const scale = Math.min(1, MAX_IMAGE_LONG_EDGE / Math.max(sourceWidth, sourceHeight));
        const outW = Math.max(1, Math.round(sourceWidth * scale));
        const outH = Math.max(1, Math.round(sourceHeight * scale));
        canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) return { file, contentType: normalizedMime };
        ctx.drawImage(img, 0, 0, outW, outH);
      } finally {
        URL.revokeObjectURL(objectUrl);
      }
    } else {
      const scale = Math.min(1, MAX_IMAGE_LONG_EDGE / Math.max(sourceWidth, sourceHeight));
      const outW = Math.max(1, Math.round(sourceWidth * scale));
      const outH = Math.max(1, Math.round(sourceHeight * scale));
      canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) return { file, contentType: normalizedMime };
      ctx.drawImage(bitmap, 0, 0, outW, outH);
      bitmap.close();
      bitmap = null;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return { file, contentType: normalizedMime };

    const checkAlpha = normalizedMime === 'image/png' || normalizedMime === 'image/webp';
    const hasAlpha = checkAlpha ? canvasHasTransparency(ctx, canvas.width, canvas.height) : false;

    const targetMime = hasAlpha
      ? normalizedMime === 'image/webp'
        ? 'image/webp'
        : 'image/png'
      : normalizedMime === 'image/webp'
        ? 'image/webp'
        : 'image/jpeg';

    const blob = await encodeCanvasToBlob(
      canvas,
      targetMime,
      targetMime === 'image/png' ? undefined : 0.85,
    );

    if (!blob || blob.size <= 0 || blob.size >= file.size) {
      return { file, contentType: normalizedMime };
    }

    const ext =
      targetMime === 'image/png'
        ? '.png'
        : targetMime === 'image/webp'
          ? '.webp'
          : '.jpg';
    const baseName = (file.name || 'imagen').replace(/\.[^.]+$/, '') || 'imagen';
    const optimizedFile = new File([blob], `${baseName}${ext}`, {
      type: targetMime,
      lastModified: Date.now(),
    });
    return { file: optimizedFile, contentType: targetMime };
  } catch {
    return { file, contentType: normalizedMime };
  } finally {
    if (bitmap) {
      try {
        bitmap.close();
      } catch {
        // ignore
      }
    }
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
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

  const totalSize = file.size;
  if (totalSize <= 0 || totalSize > MAX_FILE_SIZE_BYTES) {
    throw new Error('El archivo debe pesar entre 1 byte y 15 MB.');
  }

  const mediaId = generateSafeId('pmedia');
  const { cleanFolder, isPublic, accessScope } = resolveAccessPolicy(folderPath);
  const safeDisplayFileName = sanitizeText(file.name || 'archivo', 160) || 'archivo';

  if (totalSize <= RAW_CHUNK_SIZE_BYTES) {
    const rawBuffer = await file.arrayBuffer();
    const base64Data = uint8ToBase64(new Uint8Array(rawBuffer));
    try {
      await setDoc(doc(db, 'portalMedia', mediaId), {
        mediaId,
        folderPath: cleanFolder,
        fileName: safeDisplayFileName,
        contentType,
        fileSize: totalSize,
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
    const chunkCount = Math.ceil(totalSize / RAW_CHUNK_SIZE_BYTES);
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
        fileSize: totalSize,
        chunkCount,
        base64Data: '',
        isPublic,
        accessScope,
        uploadedByUid: currentUser.uid,
        createdAt: serverTimestamp(),
      });

      for (let i = 0; i < firstEnd; i += 1) {
        const startByte = i * RAW_CHUNK_SIZE_BYTES;
        const endByte = Math.min((i + 1) * RAW_CHUNK_SIZE_BYTES, totalSize);
        const sliceBuf = await file.slice(startByte, endByte).arrayBuffer();
        const chunkBase64 = uint8ToBase64(new Uint8Array(sliceBuf));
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
          const endByte = Math.min((i + 1) * RAW_CHUNK_SIZE_BYTES, totalSize);
          const sliceBuf = await file.slice(startByte, endByte).arrayBuffer();
          const chunkBase64 = uint8ToBase64(new Uint8Array(sliceBuf));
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
    size: totalSize,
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
  const prepared = await optimizeImageFileForLowMemory(file, normalizedMime);
  const effectiveFile = prepared.file;
  const effectiveMime = prepared.contentType;

  const safeName = `${Date.now()}_${sanitizeFileName(effectiveFile.name)}`;
  const storagePath = `${folderPath.replace(/\/+$/, '')}/${safeName}`;

  if (!storageFallbackPreferred) {
    try {
      return await tryUploadToFirebaseStorage(storagePath, effectiveFile, effectiveMime);
    } catch {
      storageFallbackPreferred = true;
    }
  }

  return uploadViaFirestoreMediaFallback(folderPath, effectiveFile, effectiveMime);
}

