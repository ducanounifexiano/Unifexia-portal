/**
 * Utilidades de procesamiento gráfico para Centro de Firmas y Sellos.
 * Todas las firmas generadas son firmas manuscritas / gráficas digitales en PNG transparente
 * (NO son firmas digitales criptográficas).
 */

export interface ProcessedPngResult {
  dataUrl: string;
  blob: Blob;
  width: number;
  height: number;
  hasContent: boolean;
}

export interface NormalizedCropRect {
  /** Posición izquierda normalizada (0 a 0.95). */
  x: number;
  /** Posición superior normalizada (0 a 0.95). */
  y: number;
  /** Ancho normalizado (0.05 a 1). */
  width: number;
  /** Alto normalizado (0.05 a 1). */
  height: number;
}

export const DEFAULT_CROP_RECT: NormalizedCropRect = {
  x: 0,
  y: 0,
  width: 1,
  height: 1,
};

export interface BackgroundCleanOptions {
  /** Umbral de luminosidad / distancia al color de fondo (10 - 110). */
  threshold: number;
  /** Suavizado gradual en bordes semi-transparentes (0 - 40). */
  feather: number;
  /** Contraste de tinta (0.8 - 2.2). */
  contrast: number;
  /** Ancho máximo de salida para mantener el PNG compacto (< 200KB). */
  maxDimension: number;
  /** Margen en píxeles tras recortar transparencia. */
  trimPadding: number;
  /** Área de recorte normalizada opcional aplicada antes de limpiar transparencia. */
  cropRect?: NormalizedCropRect;
}

export const DEFAULT_CLEAN_OPTIONS: BackgroundCleanOptions = {
  threshold: 48,
  feather: 18,
  contrast: 1.25,
  maxDimension: 560,
  trimPadding: 14,
};

function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('No se pudo exportar la imagen PNG transparente.'));
        return;
      }
      resolve(blob);
    }, 'image/png');
  });
}

function getTrimBounds(
  imageData: ImageData,
  alphaThreshold = 8,
): { minX: number; minY: number; maxX: number; maxY: number; hasContent: boolean } {
  const { data, width, height } = imageData;
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { minX: 0, minY: 0, maxX: width, maxY: height, hasContent: false };
  }

  return { minX, minY, maxX, maxY, hasContent: true };
}

/**
 * Recorta el lienzo al contorno real de la firma dibujada, preservando fondo transparente
 * y optimizando dimensiones para almacenamiento en PNG.
 */
export async function exportTrimmedCanvasPng(
  sourceCanvas: HTMLCanvasElement,
  maxDimension = 560,
  padding = 16,
): Promise<ProcessedPngResult> {
  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Contexto de lienzo 2D no disponible.');
  }

  const raw = ctx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  const bounds = getTrimBounds(raw);
  if (!bounds.hasContent) {
    const emptyBlob = await canvasToBlob(sourceCanvas);
    return {
      dataUrl: sourceCanvas.toDataURL('image/png'),
      blob: emptyBlob,
      width: sourceCanvas.width,
      height: sourceCanvas.height,
      hasContent: false,
    };
  }

  const cropX = Math.max(0, bounds.minX - padding);
  const cropY = Math.max(0, bounds.minY - padding);
  const cropW = Math.min(sourceCanvas.width - cropX, bounds.maxX - bounds.minX + 1 + padding * 2);
  const cropH = Math.min(sourceCanvas.height - cropY, bounds.maxY - bounds.minY + 1 + padding * 2);

  const scale = Math.min(1, maxDimension / Math.max(cropW, cropH));
  const outW = Math.max(1, Math.round(cropW * scale));
  const outH = Math.max(1, Math.round(cropH * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = outW;
  outCanvas.height = outH;
  const outCtx = outCanvas.getContext('2d');
  if (!outCtx) {
    throw new Error('No se pudo inicializar el lienzo de exportación.');
  }

  outCtx.clearRect(0, 0, outW, outH);
  outCtx.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, 0, 0, outW, outH);

  const dataUrl = outCanvas.toDataURL('image/png');
  const blob = await canvasToBlob(outCanvas);
  return {
    dataUrl,
    blob,
    width: outW,
    height: outH,
    hasContent: true,
  };
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo decodificar la imagen seleccionada.'));
    img.src = src;
  });
}

export function isSupportedImageFile(file: File): boolean {
  const mime = (file.type || '').trim().toLowerCase();
  if (
    mime === 'image/png' ||
    mime === 'image/jpeg' ||
    mime === 'image/jpg' ||
    mime === 'image/webp'
  ) {
    return true;
  }
  const lowerName = (file.name || '').trim().toLowerCase();
  return (
    lowerName.endsWith('.png') ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerName.endsWith('.webp')
  );
}

export async function readFileAsDataUrl(file: File, maxDimension = 1280): Promise<string> {
  if (typeof document !== 'undefined') {
    let bitmap: ImageBitmap | null = null;
    let canvas: HTMLCanvasElement | null = null;
    try {
      if (typeof createImageBitmap === 'function') {
        bitmap = await createImageBitmap(file);
        const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
        const outW = Math.max(1, Math.round(bitmap.width * scale));
        const outH = Math.max(1, Math.round(bitmap.height * scale));
        canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(bitmap, 0, 0, outW, outH);
          bitmap.close();
          bitmap = null;
          return canvas.toDataURL('image/png');
        }
      }
    } catch {
      // fallback FileReader si el navegador no soporta createImageBitmap para este archivo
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

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('No se pudo leer el archivo de imagen.'));
      }
    };
    reader.onerror = () => reject(new Error('Error al leer el archivo local.'));
    reader.readAsDataURL(file);
  });
}

export function computePixelCropFromNormalized(
  naturalWidth: number,
  naturalHeight: number,
  cropRect?: NormalizedCropRect,
): { sx: number; sy: number; sw: number; sh: number } {
  const nw = Math.max(1, Math.round(naturalWidth));
  const nh = Math.max(1, Math.round(naturalHeight));
  if (!cropRect) {
    return { sx: 0, sy: 0, sw: nw, sh: nh };
  }
  const nx = Math.min(0.95, Math.max(0, cropRect.x));
  const ny = Math.min(0.95, Math.max(0, cropRect.y));
  const nW = Math.min(1 - nx, Math.max(0.05, cropRect.width));
  const nH = Math.min(1 - ny, Math.max(0.05, cropRect.height));
  const sx = Math.round(nx * nw);
  const sy = Math.round(ny * nh);
  const sw = Math.max(1, Math.round(nW * nw));
  const sh = Math.max(1, Math.round(nH * nh));
  return { sx, sy, sw, sh };
}

/**
 * Recorta opcionalmente la imagen, elimina fondos blancos o uniformes muestreando las esquinas,
 * aplica ajuste de contraste y recorta márgenes vacíos generando un PNG transparente.
 */
export async function cleanUploadedGraphicToTransparentPng(
  imageSrc: string,
  options: Partial<BackgroundCleanOptions> = {},
  removeBackground = true,
): Promise<ProcessedPngResult> {
  const opts = { ...DEFAULT_CLEAN_OPTIONS, ...options };
  const img = await loadImageElement(imageSrc);

  const natW = img.naturalWidth || img.width || 1;
  const natH = img.naturalHeight || img.height || 1;
  const { sx, sy, sw, sh } = computePixelCropFromNormalized(natW, natH, opts.cropRect);

  const scale = Math.min(1, opts.maxDimension / Math.max(sw, sh));
  const workW = Math.max(1, Math.round(sw * scale));
  const workH = Math.max(1, Math.round(sh * scale));

  const workCanvas = document.createElement('canvas');
  workCanvas.width = workW;
  workCanvas.height = workH;
  const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Contexto 2D no disponible para procesar imagen.');
  }

  ctx.clearRect(0, 0, workW, workH);
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, workW, workH);

  if (removeBackground) {
    const imgData = ctx.getImageData(0, 0, workW, workH);
    const data = imgData.data;

    // Muestrear las cuatro esquinas para detectar color de fondo uniforme o papel blanco
    const corners = [
      0,
      (workW - 1) * 4,
      (workH - 1) * workW * 4,
      ((workH - 1) * workW + (workW - 1)) * 4,
    ];
    let bgR = 0;
    let bgG = 0;
    let bgB = 0;
    let cornerCount = 0;

    for (const idx of corners) {
      if (data[idx + 3] > 20) {
        bgR += data[idx];
        bgG += data[idx + 1];
        bgB += data[idx + 2];
        cornerCount++;
      }
    }

    if (cornerCount > 0) {
      bgR = Math.round(bgR / cornerCount);
      bgG = Math.round(bgG / cornerCount);
      bgB = Math.round(bgB / cornerCount);

      const bgLuminance = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB;
      const usePaperRef = bgLuminance > 155;
      const refR = usePaperRef ? bgR : 255;
      const refG = usePaperRef ? bgG : 255;
      const refB = usePaperRef ? bgB : 255;

      const hardCut = opts.threshold;
      const softCut = opts.threshold + Math.max(4, opts.feather);

      for (let i = 0; i < data.length; i += 4) {
        const origA = data[i + 3];
        if (origA === 0) continue;

        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        const dist = Math.sqrt(
          (r - refR) * (r - refR) +
            (g - refG) * (g - refG) +
            (b - refB) * (b - refB),
        );

        // También considera luminancia muy cercana al blanco en imágenes escaneadas
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const effectiveDist = usePaperRef
          ? Math.min(dist, Math.max(0, 255 - lum) * 1.45)
          : dist;

        if (effectiveDist <= hardCut) {
          data[i + 3] = 0;
        } else if (effectiveDist < softCut) {
          const factor = (effectiveDist - hardCut) / (softCut - hardCut);
          data[i + 3] = Math.round(origA * Math.min(1, Math.max(0, factor)));
        }

        // Ajuste de contraste sobre trazos conservados
        if (data[i + 3] > 0 && opts.contrast !== 1) {
          data[i] = Math.min(255, Math.max(0, Math.round((r - 128) * opts.contrast + 128)));
          data[i + 1] = Math.min(255, Math.max(0, Math.round((g - 128) * opts.contrast + 128)));
          data[i + 2] = Math.min(255, Math.max(0, Math.round((b - 128) * opts.contrast + 128)));
        }
      }

      ctx.putImageData(imgData, 0, 0);
    }
  }

  return exportTrimmedCanvasPng(workCanvas, opts.maxDimension, opts.trimPadding);
}
