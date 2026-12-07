import React, { useEffect, useRef, useState } from 'react';
import { Crop, RotateCcw } from 'lucide-react';
import {
  DEFAULT_CROP_RECT,
  type NormalizedCropRect,
} from '../../../../lib/documentUtils/signatureCanvas';

interface GraphicEditorControlsProps {
  sourceDataUrl: string;
  previewDataUrl: string | null;
  removeBg: boolean;
  onRemoveBgChange: (val: boolean) => void;
  threshold: number;
  onThresholdChange: (val: number) => void;
  feather: number;
  onFeatherChange: (val: number) => void;
  contrast: number;
  onContrastChange: (val: number) => void;
  cropRect: NormalizedCropRect;
  onCropRectChange: (next: NormalizedCropRect) => void;
  previewHeightClass?: string;
}

export function GraphicEditorControls({
  sourceDataUrl,
  previewDataUrl,
  removeBg,
  onRemoveBgChange,
  threshold,
  onThresholdChange,
  feather,
  onFeatherChange,
  contrast,
  onContrastChange,
  cropRect,
  onCropRectChange,
  previewHeightClass = 'h-32',
}: GraphicEditorControlsProps) {
  const cropCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);
  const [loadedImage, setLoadedImage] = useState<HTMLImageElement | null>(null);

  useEffect(() => {
    if (!sourceDataUrl) {
      setLoadedImage(null);
      return;
    }
    let active = true;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (active) setLoadedImage(img);
    };
    img.onerror = () => {
      if (active) setLoadedImage(null);
    };
    img.src = sourceDataUrl;
    return () => {
      active = false;
    };
  }, [sourceDataUrl]);

  useEffect(() => {
    const canvas = cropCanvasRef.current;
    if (!canvas || !loadedImage) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const cw = canvas.width;
    const ch = canvas.height;
    ctx.clearRect(0, 0, cw, ch);

    // Fondo damero neutro para distinguir transparencias
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, cw, ch);

    const iw = loadedImage.naturalWidth || loadedImage.width || 1;
    const ih = loadedImage.naturalHeight || loadedImage.height || 1;
    const scale = Math.min((cw - 16) / iw, (ch - 16) / ih);
    const drawW = iw * scale;
    const drawH = ih * scale;
    const offX = (cw - drawW) / 2;
    const offY = (ch - drawH) / 2;

    ctx.drawImage(loadedImage, offX, offY, drawW, drawH);

    // Máscara exterior del área recortada
    const rx = offX + cropRect.x * drawW;
    const ry = offY + cropRect.y * drawH;
    const rw = cropRect.width * drawW;
    const rh = cropRect.height * drawH;

    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.38)';
    ctx.fillRect(offX, offY, drawW, ry - offY);
    ctx.fillRect(offX, ry + rh, drawW, offY + drawH - (ry + rh));
    ctx.fillRect(offX, ry, rx - offX, rh);
    ctx.fillRect(rx + rw, ry, offX + drawW - (rx + rw), rh);

    ctx.strokeStyle = '#b45309';
    ctx.lineWidth = 2;
    ctx.setLineDash([5, 3]);
    ctx.strokeRect(rx, ry, rw, rh);
    ctx.restore();
  }, [loadedImage, cropRect]);

  const toNormalizedImageCoord = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = cropCanvasRef.current;
    if (!canvas || !loadedImage) return null;
    const rect = canvas.getBoundingClientRect();
    const cx = ((e.clientX - rect.left) * canvas.width) / Math.max(1, rect.width);
    const cy = ((e.clientY - rect.top) * canvas.height) / Math.max(1, rect.height);
    const iw = loadedImage.naturalWidth || loadedImage.width || 1;
    const ih = loadedImage.naturalHeight || loadedImage.height || 1;
    const scale = Math.min((canvas.width - 16) / iw, (canvas.height - 16) / ih);
    const drawW = iw * scale;
    const drawH = ih * scale;
    const offX = (canvas.width - drawW) / 2;
    const offY = (canvas.height - drawH) / 2;

    return {
      nx: Math.min(1, Math.max(0, (cx - offX) / Math.max(1, drawW))),
      ny: Math.min(1, Math.max(0, (cy - offY) / Math.max(1, drawH))),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const pt = toNormalizedImageCoord(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: pt.nx, y: pt.ny };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStartRef.current) return;
    const pt = toNormalizedImageCoord(e);
    if (!pt) return;
    const start = dragStartRef.current;
    const x1 = Math.min(start.x, pt.nx);
    const y1 = Math.min(start.y, pt.ny);
    const x2 = Math.max(start.x, pt.nx);
    const y2 = Math.max(start.y, pt.ny);
    const width = Math.max(0.08, Math.min(1 - x1, x2 - x1));
    const height = Math.max(0.08, Math.min(1 - y1, y2 - y1));
    onCropRectChange({
      x: Math.min(0.92, Number(x1.toFixed(3))),
      y: Math.min(0.92, Number(y1.toFixed(3))),
      width: Number(width.toFixed(3)),
      height: Number(height.toFixed(3)),
    });
  };

  const handlePointerUp = () => {
    dragStartRef.current = null;
  };

  const isCropped =
    cropRect.x > 0.005 ||
    cropRect.y > 0.005 ||
    cropRect.width < 0.995 ||
    cropRect.height < 0.995;

  return (
    <div className="space-y-4">
      {sourceDataUrl && (
        <div className="bg-canvas border border-hairline rounded-sm p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-navy-deep">
              <Crop className="w-3.5 h-3.5 text-gold-dark" />
              Recorte interactivo y encuadre de imagen
            </div>
            {isCropped && (
              <button
                type="button"
                onClick={() => onCropRectChange({ ...DEFAULT_CROP_RECT })}
                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border border-hairline bg-surface rounded-sm text-navy-deep hover:bg-white cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Restablecer encuadre completo
              </button>
            )}
          </div>

          <p className="text-[11px] text-ink-muted">
            Arrastre directamente sobre la imagen para delimitar la zona exacta o ajuste los
            márgenes de recorte manualmente.
          </p>

          <canvas
            ref={cropCanvasRef}
            width={440}
            height={210}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="w-full h-44 bg-white border border-hairline rounded-sm touch-none cursor-crosshair object-contain"
          />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-ink-muted block">Izquierda ({Math.round(cropRect.x * 100)}%)</span>
              <input
                type="range"
                min={0}
                max={80}
                value={Math.round(cropRect.x * 100)}
                onChange={(e) => {
                  const nx = Number(e.target.value) / 100;
                  onCropRectChange({
                    ...cropRect,
                    x: nx,
                    width: Math.max(0.08, Math.min(cropRect.width, 1 - nx)),
                  });
                }}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-ink-muted block">Superior ({Math.round(cropRect.y * 100)}%)</span>
              <input
                type="range"
                min={0}
                max={80}
                value={Math.round(cropRect.y * 100)}
                onChange={(e) => {
                  const ny = Number(e.target.value) / 100;
                  onCropRectChange({
                    ...cropRect,
                    y: ny,
                    height: Math.max(0.08, Math.min(cropRect.height, 1 - ny)),
                  });
                }}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-ink-muted block">Ancho ({Math.round(cropRect.width * 100)}%)</span>
              <input
                type="range"
                min={10}
                max={Math.round((1 - cropRect.x) * 100)}
                value={Math.round(cropRect.width * 100)}
                onChange={(e) =>
                  onCropRectChange({
                    ...cropRect,
                    width: Math.max(0.1, Number(e.target.value) / 100),
                  })
                }
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-ink-muted block">Alto ({Math.round(cropRect.height * 100)}%)</span>
              <input
                type="range"
                min={10}
                max={Math.round((1 - cropRect.y) * 100)}
                value={Math.round(cropRect.height * 100)}
                onChange={(e) =>
                  onCropRectChange({
                    ...cropRect,
                    height: Math.max(0.1, Number(e.target.value) / 100),
                  })
                }
                className="w-full"
              />
            </label>
          </div>
        </div>
      )}

      <div className="bg-canvas border border-hairline rounded-sm p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-navy-deep cursor-pointer">
            <input
              type="checkbox"
              checked={removeBg}
              onChange={(e) => onRemoveBgChange(e.target.checked)}
              className="rounded border-hairline"
            />
            Limpiar fondo blanco/uniforme automáticamente a PNG transparente
          </label>
        </div>

        {removeBg && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-ink-muted block">Umbral de limpieza ({threshold})</span>
              <input
                type="range"
                min={12}
                max={105}
                value={threshold}
                onChange={(e) => onThresholdChange(Number(e.target.value))}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-ink-muted block">Suavizado de bordes ({feather})</span>
              <input
                type="range"
                min={2}
                max={38}
                value={feather}
                onChange={(e) => onFeatherChange(Number(e.target.value))}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="text-ink-muted block">
                Contraste ({contrast.toFixed(2)}x)
              </span>
              <input
                type="range"
                min={0.9}
                max={2.1}
                step={0.05}
                value={contrast}
                onChange={(e) => onContrastChange(Number(e.target.value))}
                className="w-full"
              />
            </label>
          </div>
        )}

        {previewDataUrl && (
          <div className="space-y-1">
            <div className="text-[11px] font-semibold text-navy-deep">
              Vista previa PNG transparente final:
            </div>
            <div
              className={`${previewHeightClass} bg-white bg-[linear-gradient(45deg,#f1f5f9_25%,transparent_25%),linear-gradient(-45deg,#f1f5f9_25%,transparent_25%),linear-gradient(45deg,transparent_75%,#f1f5f9_75%),linear-gradient(-45deg,transparent_75%,#f1f5f9_75%)] bg-[length:16px_16px] bg-[position:0_0,0_8px,8px_-8px,-8px_0] border border-hairline rounded-sm flex items-center justify-center p-2`}
            >
              <img
                src={previewDataUrl}
                alt="Vista previa PNG transparente"
                className="max-h-full max-w-full object-contain"
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
