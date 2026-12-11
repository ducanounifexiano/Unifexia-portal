import type { DocumentTemplateElement } from '../../types/portal';

export type HorizontalElementAlignment = 'left' | 'center' | 'right';
export type VerticalElementAlignment = 'top' | 'middle' | 'bottom';
export type NudgeDirection = 'left' | 'right' | 'up' | 'down';
export type NudgePrecisionStep = 1 | 0.5 | 0.1;

export const NUDGE_PRECISION_OPTIONS: readonly NudgePrecisionStep[] = [1, 0.5, 0.1];

export const ALIGNMENT_MATCH_TOLERANCE = 0.15;

export interface ElementBoxGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
  locked?: boolean;
}

export interface ElementPositionCoordinates {
  x: number;
  y: number;
}

export interface ActiveElementAlignments {
  horizontal: HorizontalElementAlignment | null;
  vertical: VerticalElementAlignment | null;
}

/**
 * Redondea porcentajes evitando deriva de punto flotante (ej. 14.300000000000002 -> 14.3)
 * y preservando pasos de 0.1%, 0.5% o centrados exactos (ej. 42.75%).
 */
export function roundPercentage(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const rounded = Math.round(value * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

/**
 * Devuelve los límites válidos de X e Y dentro de la página activa (0..100%)
 * considerando el ancho y alto actuales del elemento.
 */
export function getElementPositionBounds(
  width: number,
  height: number,
): { maxX: number; maxY: number } {
  const safeWidth = Number.isFinite(width) ? Math.max(0, Math.min(100, width)) : 0;
  const safeHeight = Number.isFinite(height) ? Math.max(0, Math.min(100, height)) : 0;
  return {
    maxX: roundPercentage(Math.max(0, 100 - safeWidth)),
    maxY: roundPercentage(Math.max(0, 100 - safeHeight)),
  };
}

/**
 * Restringe coordenadas (x, y) al área válida de la página activa.
 */
export function clampElementPosition(
  geometry: Pick<ElementBoxGeometry, 'x' | 'y' | 'width' | 'height'>,
): ElementPositionCoordinates {
  const { maxX, maxY } = getElementPositionBounds(geometry.width, geometry.height);
  const safeX = Number.isFinite(geometry.x) ? geometry.x : 0;
  const safeY = Number.isFinite(geometry.y) ? geometry.y : 0;
  return {
    x: roundPercentage(Math.max(0, Math.min(maxX, safeX))),
    y: roundPercentage(Math.max(0, Math.min(maxY, safeY))),
  };
}

/**
 * Calcula la nueva coordenada X manteniendo intactos Y, ancho, alto y alineación de texto interna.
 */
export function alignElementHorizontally(
  el: ElementBoxGeometry,
  alignment: HorizontalElementAlignment,
): ElementPositionCoordinates {
  if (el.locked) {
    return { x: el.x, y: el.y };
  }
  const { maxX } = getElementPositionBounds(el.width, el.height);
  let nextX = 0;
  if (alignment === 'left') {
    nextX = 0;
  } else if (alignment === 'center') {
    nextX = roundPercentage(maxX / 2);
  } else {
    nextX = maxX;
  }
  return {
    x: nextX,
    y: el.y,
  };
}

/**
 * Calcula la nueva coordenada Y manteniendo intactos X, ancho, alto y alineación de texto interna.
 */
export function alignElementVertically(
  el: ElementBoxGeometry,
  alignment: VerticalElementAlignment,
): ElementPositionCoordinates {
  if (el.locked) {
    return { x: el.x, y: el.y };
  }
  const { maxY } = getElementPositionBounds(el.width, el.height);
  let nextY = 0;
  if (alignment === 'top') {
    nextY = 0;
  } else if (alignment === 'middle') {
    nextY = roundPercentage(maxY / 2);
  } else {
    nextY = maxY;
  }
  return {
    x: el.x,
    y: nextY,
  };
}

/**
 * Desplaza el elemento un paso fino en la dirección indicada, respetando los límites de la página.
 */
export function nudgeElementPosition(
  el: ElementBoxGeometry,
  direction: NudgeDirection,
  step: number,
): ElementPositionCoordinates {
  if (el.locked) {
    return { x: el.x, y: el.y };
  }
  const safeStep = Number.isFinite(step) && step > 0 ? step : 0.5;
  let targetX = el.x;
  let targetY = el.y;

  if (direction === 'left') targetX -= safeStep;
  else if (direction === 'right') targetX += safeStep;
  else if (direction === 'up') targetY -= safeStep;
  else if (direction === 'down') targetY += safeStep;

  return clampElementPosition({
    x: targetX,
    y: targetY,
    width: el.width,
    height: el.height,
  });
}

/**
 * Actualiza manualmente una coordenada (X o Y) desde "Posicionamiento avanzado"
 * manteniendo sincronía y límites dentro de la página.
 */
export function setManualElementCoordinate(
  el: ElementBoxGeometry,
  axis: 'x' | 'y',
  rawValue: number,
): ElementPositionCoordinates {
  if (el.locked) {
    return { x: el.x, y: el.y };
  }
  const safeValue = Number.isFinite(rawValue) ? rawValue : 0;
  return clampElementPosition({
    x: axis === 'x' ? safeValue : el.x,
    y: axis === 'y' ? safeValue : el.y,
    width: el.width,
    height: el.height,
  });
}

/**
 * Actualiza ancho o alto de un elemento y ajusta X/Y si hiciera falta para evitar desbordamiento.
 */
export function setElementDimensionWithinPage(
  el: ElementBoxGeometry,
  dimension: 'width' | 'height',
  rawValue: number,
): Pick<DocumentTemplateElement, 'x' | 'y' | 'width' | 'height'> {
  const minVal = dimension === 'width' ? 4 : 3;
  const safeVal = roundPercentage(
    Math.max(minVal, Math.min(100, Number.isFinite(rawValue) ? rawValue : minVal)),
  );
  const nextWidth = dimension === 'width' ? safeVal : el.width;
  const nextHeight = dimension === 'height' ? safeVal : el.height;
  const clamped = clampElementPosition({
    x: el.x,
    y: el.y,
    width: nextWidth,
    height: nextHeight,
  });
  return {
    x: clamped.x,
    y: clamped.y,
    width: nextWidth,
    height: nextHeight,
  };
}

/**
 * Detecta si la posición actual coincide con alguna alineación horizontal/vertical
 * (ya sea por botón de alineación, flechas, arrastre o entrada manual X/Y).
 */
export function detectActiveElementAlignments(
  el: ElementBoxGeometry,
  tolerance = ALIGNMENT_MATCH_TOLERANCE,
): ActiveElementAlignments {
  const { maxX, maxY } = getElementPositionBounds(el.width, el.height);
  const centerX = roundPercentage(maxX / 2);
  const centerY = roundPercentage(maxY / 2);

  let horizontal: HorizontalElementAlignment | null = null;
  if (Math.abs(el.x - centerX) <= tolerance) {
    horizontal = 'center';
  } else if (Math.abs(el.x - 0) <= tolerance) {
    horizontal = 'left';
  } else if (Math.abs(el.x - maxX) <= tolerance) {
    horizontal = 'right';
  }

  let vertical: VerticalElementAlignment | null = null;
  if (Math.abs(el.y - centerY) <= tolerance) {
    vertical = 'middle';
  } else if (Math.abs(el.y - 0) <= tolerance) {
    vertical = 'top';
  } else if (Math.abs(el.y - maxY) <= tolerance) {
    vertical = 'bottom';
  }

  return { horizontal, vertical };
}

export interface ArrowKeyEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  target?: {
    tagName?: string;
    isContentEditable?: boolean;
    closest?: (selector: string) => unknown;
  } | null;
}

const ARROW_KEY_TO_DIRECTION: Record<string, NudgeDirection> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

/**
 * Determina si una pulsación de flecha del teclado debe mover el elemento seleccionado
 * sin interferir jamás cuando el usuario escribe o navega dentro de campos editables.
 */
export function resolveDesignerArrowNudgeDirection(
  event: ArrowKeyEventLike,
): NudgeDirection | null {
  const direction = ARROW_KEY_TO_DIRECTION[event.key];
  if (!direction) return null;
  if (event.ctrlKey || event.metaKey || event.altKey) return null;

  const target = event.target;
  if (target) {
    const tag = (target.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION') {
      return null;
    }
    if (target.isContentEditable) {
      return null;
    }
    if (typeof target.closest === 'function' && target.closest('[contenteditable="true"]')) {
      return null;
    }
  }

  return direction;
}
