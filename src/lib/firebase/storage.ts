import { getDownloadURL, getStorage, ref, uploadBytes } from 'firebase/storage';
import { app } from './config';

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB

export interface UploadedStorageFile {
  storagePath: string;
  downloadUrl: string;
  fileName: string;
  contentType: string;
  size: number;
}

export function validateUploadFile(file: File): string | null {
  if (!ALLOWED_MIME_TYPES.has(file.type)) {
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

export async function uploadProtectedFile(
  folderPath: string,
  file: File,
): Promise<UploadedStorageFile> {
  const validationError = validateUploadFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const safeName = `${Date.now()}_${sanitizeFileName(file.name)}`;
  const storagePath = `${folderPath.replace(/\/+$/, '')}/${safeName}`;

  try {
    const storage = getStorage(app);
    const fileRef = ref(storage, storagePath);
    const snapshot = await uploadBytes(fileRef, file, {
      contentType: file.type,
    });
    const downloadUrl = await getDownloadURL(snapshot.ref);
    return {
      storagePath,
      downloadUrl,
      fileName: file.name,
      contentType: file.type,
      size: file.size,
    };
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (code === 'storage/unauthorized') {
      throw new Error(
        'Firebase Storage rechazó la carga. Verifique que Firebase Storage esté habilitado y storage.rules desplegado en la consola de Firebase.',
      );
    }
    if (code === 'storage/bucket-not-found' || code === 'storage/project-not-found') {
      throw new Error(
        'El depósito de Firebase Storage no está activado en la consola de Firebase todavía.',
      );
    }
    throw new Error(
      'No fue posible subir el archivo a Firebase Storage. Puede adjuntar un enlace HTTPS verificado o activar Storage en Firebase Console.',
    );
  }
}
