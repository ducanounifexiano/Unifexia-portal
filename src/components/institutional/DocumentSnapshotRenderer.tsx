import React, { useEffect, useRef, useState } from 'react';
import { Download, FileCode, Lock, Printer, QrCode } from 'lucide-react';
import {
  buildPrintableSnapshotHtml,
  buildRealPdfBytes,
  generateQrDataUrlForDocument,
  interpolateTemplateText,
  normalizeTemplatePages,
  resolveFontOption,
  triggerBlobDownload,
} from '../../lib/documentUtils/documentRenderer';
import { clampElementPosition } from '../../lib/documentUtils/templatePositioning';
import type {
  DocumentTemplateElement,
  DocumentTemplatePage,
  RenderedDocumentSnapshot,
} from '../../types/portal';

interface DocumentSnapshotRendererProps {
  snapshot: RenderedDocumentSnapshot;
  folio?: string;
  documentNumber?: string;
  verificationCode: string;
  title: string;
  expiresAtISO?: string;
  validitySummary?: string;
  formattedExpirationDate?: string;
  isSampleWatermark?: boolean;
  interactive?: boolean;
  activePageId?: string;
  onChangeActivePage?: (pageId: string) => void;
  selectedElementId?: string;
  onSelectElement?: (elementId: string) => void;
  onMoveElement?: (elementId: string, x: number, y: number) => void;
  onResizeElement?: (elementId: string, width: number, height: number) => void;
  showActionToolbar?: boolean;
  hideHtmlExport?: boolean;
  maxWidthClassName?: string;
}

export function DocumentSnapshotRenderer({
  snapshot,
  folio = '',
  documentNumber = '',
  verificationCode,
  title,
  expiresAtISO,
  validitySummary,
  formattedExpirationDate,
  isSampleWatermark = false,
  interactive = false,
  activePageId,
  onChangeActivePage,
  selectedElementId,
  onSelectElement,
  onMoveElement,
  onResizeElement,
  showActionToolbar = false,
  hideHtmlExport = false,
  maxWidthClassName = 'max-w-[780px]',
}: DocumentSnapshotRendererProps) {
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [downloadingHtml, setDownloadingHtml] = useState(false);
  const [exportError, setExportError] = useState('');
  const [internalPageId, setInternalPageId] = useState<string>('');
  const [viewAllPages, setViewAllPages] = useState<boolean>(!interactive);

  const sheetRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const dragStateRef = useRef<{
    mode: 'move' | 'resize';
    pageId: string;
    elementId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    generateQrDataUrlForDocument(folio, verificationCode, documentNumber)
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [folio, documentNumber, verificationCode]);

  const { templateConfig, resolvedVariables, assets } = snapshot;
  const pages = normalizeTemplatePages(templateConfig);
  const assetMap = new Map(assets.map((a) => [a.resourceId, a]));

  const currentActivePageId =
    (activePageId && pages.some((p) => p.pageId === activePageId) ? activePageId : '') ||
    (internalPageId && pages.some((p) => p.pageId === internalPageId) ? internalPageId : '') ||
    pages[0]?.pageId ||
    'pg_1';

  const selectPage = (pageId: string) => {
    setInternalPageId(pageId);
    onChangeActivePage?.(pageId);
  };

  const safeFileSlug = (
    [folio, documentNumber, title].find((v) => Boolean(v && v.trim())) || 'documento'
  )
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-');

  const identifierSummary = [
    folio?.trim() ? `Folio ${folio.trim()}` : '',
    documentNumber?.trim() ? `N° ${documentNumber.trim()}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const handleDownloadPdf = async () => {
    setDownloadingPdf(true);
    setExportError('');
    try {
      const pdfBytes = await buildRealPdfBytes({
        snapshot,
        folio,
        documentNumber,
        verificationCode,
        title,
        isSampleWatermark,
      });
      triggerBlobDownload(
        pdfBytes,
        isSampleWatermark ? `${safeFileSlug}-muestra.pdf` : `${safeFileSlug}.pdf`,
        'application/pdf',
      );
    } catch (err) {
      setExportError(
        err instanceof Error
          ? err.message
          : 'No fue posible generar el archivo PDF.',
      );
    } finally {
      setDownloadingPdf(false);
    }
  };

  const handleDownloadHtml = async () => {
    setDownloadingHtml(true);
    setExportError('');
    try {
      const html = await buildPrintableSnapshotHtml({
        snapshot,
        folio,
        documentNumber,
        verificationCode,
        title,
        isSampleWatermark,
      });
      triggerBlobDownload(
        html,
        isSampleWatermark ? `${safeFileSlug}-muestra.html` : `${safeFileSlug}.html`,
        'text/html;charset=utf-8',
      );
    } finally {
      setDownloadingHtml(false);
    }
  };

  const handlePointerDownElement = (
    e: React.PointerEvent<HTMLDivElement>,
    pageId: string,
    el: DocumentTemplateElement,
    mode: 'move' | 'resize' = 'move',
  ) => {
    if (!interactive) return;
    e.stopPropagation();
    onSelectElement?.(el.elementId);
    if (el.locked) return;
    if (mode === 'move' && !onMoveElement) return;
    if (mode === 'resize' && !onResizeElement) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    dragStateRef.current = {
      mode,
      pageId,
      elementId: el.elementId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: el.x,
      origY: el.y,
      origW: el.width,
      origH: el.height,
    };
  };

  const handlePointerMoveElement = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const sheet = sheetRefs.current[drag.pageId];
    if (!sheet) return;
    const rect = sheet.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const dxPct = ((e.clientX - drag.startClientX) / rect.width) * 100;
    const dyPct = ((e.clientY - drag.startClientY) / rect.height) * 100;

    if (drag.mode === 'move' && onMoveElement) {
      const clamped = clampElementPosition({
        x: drag.origX + dxPct,
        y: drag.origY + dyPct,
        width: drag.origW,
        height: drag.origH,
      });
      onMoveElement(drag.elementId, clamped.x, clamped.y);
    } else if (drag.mode === 'resize' && onResizeElement) {
      const nextW = Math.max(4, Math.min(100 - drag.origX, Math.round((drag.origW + dxPct) * 10) / 10));
      const nextH = Math.max(3, Math.min(100 - drag.origY, Math.round((drag.origH + dyPct) * 10) / 10));
      onResizeElement(drag.elementId, nextW, nextH);
    }
  };

  const handlePointerUpElement = () => {
    dragStateRef.current = null;
  };

  const pagesToRender: DocumentTemplatePage[] =
    interactive || !viewAllPages
      ? pages.filter((p) => p.pageId === currentActivePageId)
      : pages;

  return (
    <div className={`w-full mx-auto min-w-0 ${maxWidthClassName}`}>
      {showActionToolbar && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 bg-canvas border border-hairline px-3.5 py-2.5 rounded-sm print:hidden">
          <div className="text-xs text-ink-muted min-w-0">
            <span className="font-semibold text-navy-deep">{title}</span>
            {identifierSummary && (
              <>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="font-mono">{identifierSummary}</span>
              </>
            )}
            <span className="mx-1.5 text-slate-300">·</span>
            <span>{pages.length} pág.</span>
            {(formattedExpirationDate || expiresAtISO || validitySummary) && (
              <>
                <span className="mx-1.5 text-slate-300">·</span>
                <span>
                  {formattedExpirationDate || expiresAtISO
                    ? `Vence: ${formattedExpirationDate || expiresAtISO}`
                    : validitySummary}
                </span>
              </>
            )}
            {isSampleWatermark && (
              <>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="text-red-800 font-semibold">Muestra sin validez oficial</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={downloadingPdf}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep transition-colors cursor-pointer disabled:opacity-60"
            >
              <Download className="w-3.5 h-3.5" />
              {downloadingPdf
                ? 'Generando PDF...'
                : isSampleWatermark
                  ? 'Descargar PDF de prueba (.pdf)'
                  : 'Descargar PDF (.pdf)'}
            </button>
            {!hideHtmlExport && (
              <button
                type="button"
                onClick={handleDownloadHtml}
                disabled={downloadingHtml}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-medium border border-hairline bg-surface text-ink-muted rounded-sm hover:bg-canvas transition-colors cursor-pointer disabled:opacity-60"
                title="Descargar copia HTML imprimible"
              >
                <FileCode className="w-3.5 h-3.5" />
                .html
              </button>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-2.5 py-2 text-xs font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-canvas transition-colors cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Imprimir
            </button>
          </div>
        </div>
      )}

      {exportError && (
        <div className="mb-3 rounded-sm border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
          {exportError}
        </div>
      )}

      {!interactive && pages.length > 1 && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex flex-wrap gap-1.5">
            {pages.map((p, idx) => {
              const active = !viewAllPages && p.pageId === currentActivePageId;
              return (
                <button
                  key={p.pageId}
                  type="button"
                  onClick={() => {
                    setViewAllPages(false);
                    selectPage(p.pageId);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-sm border cursor-pointer ${
                    active
                      ? 'bg-sovereign-blue text-white border-sovereign-blue'
                      : 'bg-surface text-ink-muted border-hairline hover:text-navy-deep'
                  }`}
                >
                  {idx + 1}. {p.label} ({p.widthMm}×{p.heightMm}mm)
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setViewAllPages((v) => !v)}
            className="text-xs font-semibold text-sovereign-blue hover:underline cursor-pointer"
          >
            {viewAllPages ? 'Ver por página' : `Ver todas (${pages.length})`}
          </button>
        </div>
      )}

      <div className="space-y-5">
        {pagesToRender.map((pageSpec) => {
          const sortedElements = [...pageSpec.elements].sort(
            (a, b) => (a.zIndex ?? 1) - (b.zIndex ?? 1),
          );
          const bgFit = pageSpec.backgroundFit || 'cover';
          return (
            <div key={pageSpec.pageId} className="space-y-1">
              {!interactive && pages.length > 1 && (
                <div className="flex items-center justify-between text-[11px] text-ink-muted print:hidden">
                  <span>{pageSpec.label}</span>
                  <span>
                    {pageSpec.preset} · {pageSpec.widthMm} × {pageSpec.heightMm} mm ·{' '}
                    {pageSpec.pageOrientation === 'landscape' ? 'Horizontal' : 'Vertical'}
                  </span>
                </div>
              )}

              <div
                ref={(node) => {
                  sheetRefs.current[pageSpec.pageId] = node;
                }}
                onClick={() => interactive && onSelectElement?.('')}
                style={{
                  aspectRatio: `${pageSpec.widthMm} / ${pageSpec.heightMm}`,
                  backgroundColor: pageSpec.backgroundColor || '#fcfbf9',
                  backgroundImage: pageSpec.backgroundUrl
                    ? `url("${pageSpec.backgroundUrl}")`
                    : undefined,
                  backgroundSize: bgFit === 'fill' ? '100% 100%' : bgFit,
                  backgroundPosition: 'center',
                  backgroundRepeat: 'no-repeat',
                }}
                className="relative w-full border border-hairline shadow-sm overflow-hidden select-none rounded-sm"
              >
                {sortedElements.map((el) => {
                  const isSelected = interactive && selectedElementId === el.elementId;
                  const fontOption = resolveFontOption(el.fontFamily);
                  const fontWeightClass =
                    el.fontWeight === 'bold'
                      ? 'font-bold'
                      : el.fontWeight === 'semibold'
                        ? 'font-semibold'
                        : 'font-normal';
                  const textAlignClass =
                    el.align === 'center'
                      ? 'text-center'
                      : el.align === 'right'
                        ? 'text-right'
                        : 'text-left';

                  let inner: React.ReactNode = null;

                  if (el.kind === 'text' || el.kind === 'variable') {
                    const raw = el.content || el.variableToken || '';
                    const rendered = interpolateTemplateText(raw, resolvedVariables);
                    inner = (
                      <div
                        style={{
                          fontFamily: fontOption.cssFamily,
                          fontSize: `${Math.max(8, el.fontSize || 13)}px`,
                          fontStyle: el.fontStyle === 'italic' ? 'italic' : 'normal',
                          textDecoration:
                            el.textDecoration === 'underline' ? 'underline' : 'none',
                          letterSpacing: el.letterSpacing
                            ? `${el.letterSpacing}px`
                            : undefined,
                          color: el.color || '#1a1816',
                          lineHeight: el.lineHeight || 1.4,
                        }}
                        className={`w-full h-full whitespace-pre-line overflow-hidden ${fontWeightClass} ${textAlignClass}`}
                      >
                        {rendered}
                      </div>
                    );
                  } else if (el.kind === 'image') {
                    inner = el.imageUrl ? (
                      <img
                        src={el.imageUrl}
                        alt={el.label}
                        draggable={false}
                        className="w-full h-full object-contain pointer-events-none"
                      />
                    ) : (
                      <div className="w-full h-full border border-dashed border-slate-300 flex items-center justify-center text-[10px] text-slate-500 px-1 text-center">
                        {el.label}
                      </div>
                    );
                  } else if (el.kind === 'signature' || el.kind === 'seal') {
                    const asset = el.resourceId ? assetMap.get(el.resourceId) : undefined;
                    inner = asset?.imageUrl ? (
                      <img
                        src={asset.imageUrl}
                        alt={asset.label}
                        draggable={false}
                        className="w-full h-full object-contain pointer-events-none"
                      />
                    ) : (
                      <div className="w-full h-full border border-dashed border-slate-300 bg-white/50 flex flex-col items-center justify-center text-[10px] text-slate-600 px-1 text-center">
                        <span className="font-semibold">
                          {el.kind === 'signature' ? 'Firma gráfica' : 'Sello'}
                        </span>
                        <span className="truncate max-w-full">{el.label}</span>
                      </div>
                    );
                  } else if (el.kind === 'qr') {
                    inner = qrDataUrl ? (
                      <img
                        src={qrDataUrl}
                        alt="QR de verificación"
                        draggable={false}
                        className="w-full h-full object-contain pointer-events-none bg-white p-0.5"
                      />
                    ) : (
                      <div className="w-full h-full border border-dashed border-slate-300 flex flex-col items-center justify-center text-[10px] text-slate-500">
                        <QrCode className="w-5 h-5" />
                        <span>QR</span>
                      </div>
                    );
                  }

                  return (
                    <div
                      key={el.elementId}
                      onClick={(e) => {
                        if (interactive) e.stopPropagation();
                      }}
                      onPointerDown={(e) =>
                        handlePointerDownElement(e, pageSpec.pageId, el, 'move')
                      }
                      onPointerMove={handlePointerMoveElement}
                      onPointerUp={handlePointerUpElement}
                      onPointerCancel={handlePointerUpElement}
                      style={{
                        left: `${el.x}%`,
                        top: `${el.y}%`,
                        width: `${el.width}%`,
                        height: `${el.height}%`,
                        zIndex: isSelected ? 25 : el.zIndex ?? 2,
                      }}
                      className={`absolute ${
                        interactive
                          ? el.locked
                            ? 'cursor-not-allowed'
                            : 'cursor-move touch-none'
                          : ''
                      } ${
                        isSelected
                          ? 'ring-2 ring-sovereign-blue bg-sovereign-blue/5'
                          : interactive
                            ? 'hover:ring-1 hover:ring-slate-400'
                            : ''
                      }`}
                      title={
                        interactive
                          ? el.locked
                            ? `${el.label} (bloqueado)`
                            : `${el.label} (arrastrar para mover)`
                          : el.label
                      }
                    >
                      {inner}

                      {isSelected && el.locked && (
                        <span className="absolute -top-2 -right-2 w-4 h-4 rounded-full bg-slate-700 text-white flex items-center justify-center">
                          <Lock className="w-2.5 h-2.5" />
                        </span>
                      )}

                      {isSelected && !el.locked && onResizeElement && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          onPointerDown={(e) =>
                            handlePointerDownElement(e, pageSpec.pageId, el, 'resize')
                          }
                          onPointerMove={handlePointerMoveElement}
                          onPointerUp={handlePointerUpElement}
                          onPointerCancel={handlePointerUpElement}
                          className="absolute -bottom-1.5 -right-1.5 w-3.5 h-3.5 bg-sovereign-blue border-2 border-white rounded-xs cursor-nwse-resize touch-none shadow"
                          title="Arrastrar para redimensionar"
                        />
                      )}
                    </div>
                  );
                })}

                {isSampleWatermark && (
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center overflow-hidden z-30">
                    <div
                      style={{ transform: 'rotate(-30deg)' }}
                      className="border-4 border-red-900/20 px-6 py-3 text-red-900/20 font-bold tracking-[0.16em] text-lg sm:text-3xl uppercase whitespace-nowrap text-center"
                    >
                      MUESTRA · SIN VALIDEZ OFICIAL
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
