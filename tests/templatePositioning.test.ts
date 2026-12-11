/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { DocumentTemplateDesigner } from '../src/components/institutional/DocumentTemplateDesigner.tsx';
import {
  NUDGE_PRECISION_OPTIONS,
  alignElementHorizontally,
  alignElementVertically,
  clampElementPosition,
  detectActiveElementAlignments,
  getElementPositionBounds,
  nudgeElementPosition,
  resolveDesignerArrowNudgeDirection,
  roundPercentage,
  setElementDimensionWithinPage,
  setManualElementCoordinate,
} from '../src/lib/documentUtils/templatePositioning.ts';
import {
  DOCUMENT_PAGE_PRESETS,
  createDefaultPageFromPreset,
  createDefaultTemplateConfig,
  normalizeTemplatePages,
} from '../src/lib/documentUtils/documentRenderer.ts';
import type {
  DocumentTemplateElement,
  DocumentTemplateElementKind,
} from '../src/types/portal.ts';

function makeElement(
  overrides: Partial<DocumentTemplateElement> = {},
): DocumentTemplateElement {
  return {
    elementId: 'el_test_1',
    pageId: 'pg_1',
    kind: 'text',
    label: 'Título institucional',
    content: 'República de Unifexia',
    variableToken: '',
    x: 14,
    y: 22,
    width: 38,
    height: 10,
    fontSize: 13,
    fontWeight: 'normal',
    fontFamily: 'serif',
    color: '#1a1816',
    align: 'left',
    zIndex: 2,
    ...overrides,
  };
}

test('Alineación horizontal coloca izquierda, centro exacto considerando ancho y derecha sin alterar Y ni dimensiones', () => {
  const el = makeElement({ x: 14, y: 22, width: 38, height: 10, align: 'right' });

  const left = alignElementHorizontally(el, 'left');
  assert.deepEqual(left, { x: 0, y: 22 });

  const center = alignElementHorizontally(el, 'center');
  assert.deepEqual(center, { x: 31, y: 22 }); // (100 - 38) / 2 = 31

  const right = alignElementHorizontally(el, 'right');
  assert.deepEqual(right, { x: 62, y: 22 }); // 100 - 38 = 62

  // Ancho impar y fraccionario preserva centrado exacto sin deriva
  const oddEl = makeElement({ width: 14.5, height: 12, x: 5, y: 15 });
  assert.deepEqual(alignElementHorizontally(oddEl, 'center'), { x: 42.75, y: 15 });
});

test('Alineación vertical coloca arriba, centro exacto considerando alto y abajo sin alterar X', () => {
  const el = makeElement({ x: 31, y: 22, width: 38, height: 14 });

  assert.deepEqual(alignElementVertically(el, 'top'), { x: 31, y: 0 });
  assert.deepEqual(alignElementVertically(el, 'middle'), { x: 31, y: 43 }); // (100 - 14) / 2 = 43
  assert.deepEqual(alignElementVertically(el, 'bottom'), { x: 31, y: 86 }); // 100 - 14 = 86
});

test('Combinación de alineación horizontal y vertical en página (centro/centro, centro/arriba, centro/abajo, izquierda/centro, derecha/centro)', () => {
  const base = makeElement({ width: 20, height: 16, x: 12, y: 18 });

  // Centro horizontal + Centro vertical
  const cc = {
    ...base,
    ...alignElementVertically(
      { ...base, ...alignElementHorizontally(base, 'center') },
      'middle',
    ),
  };
  assert.equal(cc.x, 40);
  assert.equal(cc.y, 42);
  assert.deepEqual(detectActiveElementAlignments(cc), {
    horizontal: 'center',
    vertical: 'middle',
  });

  // Centro horizontal + Arriba
  const ct = {
    ...base,
    ...alignElementVertically(
      { ...base, ...alignElementHorizontally(base, 'center') },
      'top',
    ),
  };
  assert.equal(ct.x, 40);
  assert.equal(ct.y, 0);
  assert.deepEqual(detectActiveElementAlignments(ct), {
    horizontal: 'center',
    vertical: 'top',
  });

  // Centro horizontal + Abajo
  const cb = {
    ...base,
    ...alignElementVertically(
      { ...base, ...alignElementHorizontally(base, 'center') },
      'bottom',
    ),
  };
  assert.equal(cb.x, 40);
  assert.equal(cb.y, 84);
  assert.deepEqual(detectActiveElementAlignments(cb), {
    horizontal: 'center',
    vertical: 'bottom',
  });

  // Izquierda + Centro vertical
  const lm = {
    ...base,
    ...alignElementVertically(
      { ...base, ...alignElementHorizontally(base, 'left') },
      'middle',
    ),
  };
  assert.equal(lm.x, 0);
  assert.equal(lm.y, 42);
  assert.deepEqual(detectActiveElementAlignments(lm), {
    horizontal: 'left',
    vertical: 'middle',
  });

  // Derecha + Centro vertical
  const rm = {
    ...base,
    ...alignElementVertically(
      { ...base, ...alignElementHorizontally(base, 'right') },
      'middle',
    ),
  };
  assert.equal(rm.x, 80);
  assert.equal(rm.y, 42);
  assert.deepEqual(detectActiveElementAlignments(rm), {
    horizontal: 'right',
    vertical: 'middle',
  });
});

test('Desplazamiento fino soporta 4 direcciones, precisiones 1%, 0.5% y 0.1%, evita deriva flotante y respeta límites de página', () => {
  assert.deepEqual([...NUDGE_PRECISION_OPTIONS], [1, 0.5, 0.1]);

  let el = makeElement({ x: 14, y: 22, width: 38, height: 10 });

  // Paso 1%
  el = { ...el, ...nudgeElementPosition(el, 'right', 1) };
  assert.deepEqual({ x: el.x, y: el.y }, { x: 15, y: 22 });
  el = { ...el, ...nudgeElementPosition(el, 'down', 1) };
  assert.deepEqual({ x: el.x, y: el.y }, { x: 15, y: 23 });

  // Paso 0.5%
  el = { ...el, ...nudgeElementPosition(el, 'left', 0.5) };
  assert.deepEqual({ x: el.x, y: el.y }, { x: 14.5, y: 23 });
  el = { ...el, ...nudgeElementPosition(el, 'up', 0.5) };
  assert.deepEqual({ x: el.x, y: el.y }, { x: 14.5, y: 22.5 });

  // Paso 0.1% sin deriva flotante (0.1 + 0.2 en IEEE 754)
  let decimalEl = makeElement({ x: 0.1, y: 0.2, width: 10, height: 10 });
  decimalEl = { ...decimalEl, ...nudgeElementPosition(decimalEl, 'right', 0.2) };
  decimalEl = { ...decimalEl, ...nudgeElementPosition(decimalEl, 'down', 0.1) };
  assert.equal(decimalEl.x, 0.3);
  assert.equal(decimalEl.y, 0.3);

  // Límites inferiores (0, 0) y superiores (100 - width, 100 - height)
  const atOrigin = nudgeElementPosition(
    makeElement({ x: 0.2, y: 0.1, width: 25, height: 15 }),
    'left',
    1,
  );
  assert.equal(atOrigin.x, 0);
  const atTopEdge = nudgeElementPosition(
    makeElement({ x: 0.2, y: 0.1, width: 25, height: 15 }),
    'up',
    1,
  );
  assert.equal(atTopEdge.y, 0);

  const atRightEdge = nudgeElementPosition(
    makeElement({ x: 74.5, y: 84.5, width: 25, height: 15 }),
    'right',
    1,
  );
  assert.equal(atRightEdge.x, 75);
  const atBottomEdge = nudgeElementPosition(
    makeElement({ x: 74.5, y: 84.5, width: 25, height: 15 }),
    'down',
    1,
  );
  assert.equal(atBottomEdge.y, 85);
});

test('Sincronización bidireccional con X/Y manuales en Posicionamiento avanzado y detección de alineación activa', () => {
  const el = makeElement({ x: 10, y: 10, width: 20, height: 20 });

  // Edición manual de X/Y refleja estado activo de alineación
  const manualCenter = {
    ...el,
    ...setManualElementCoordinate(
      { ...el, ...setManualElementCoordinate(el, 'x', 40) },
      'y',
      40,
    ),
  };
  assert.equal(manualCenter.x, 40);
  assert.equal(manualCenter.y, 40);
  assert.deepEqual(detectActiveElementAlignments(manualCenter), {
    horizontal: 'center',
    vertical: 'middle',
  });

  // Valores fuera de rango se ajustan a los límites de página
  const clampedManual = setManualElementCoordinate(el, 'x', 95);
  assert.equal(clampedManual.x, 80); // maxX = 100 - 20

  const clampedNegative = setManualElementCoordinate(el, 'y', -12);
  assert.equal(clampedNegative.y, 0);

  // Redimensionar ancho/alto cerca del borde reajusta X/Y si se desbordaría
  const resized = setElementDimensionWithinPage(
    makeElement({ x: 80, y: 85, width: 15, height: 10 }),
    'width',
    30,
  );
  assert.deepEqual(resized, { x: 70, y: 85, width: 30, height: 10 });
});

test('Separación estricta entre posición de caja en página y alineación interna de texto', () => {
  const el = makeElement({
    kind: 'text',
    x: 12,
    y: 25,
    width: 40,
    height: 12,
    align: 'right',
  });

  const centeredOnPage = {
    ...el,
    ...alignElementHorizontally(el, 'center'),
  };
  assert.equal(centeredOnPage.x, 30);
  assert.equal(centeredOnPage.align, 'right'); // La alineación interna del texto no cambia

  const nudged = {
    ...centeredOnPage,
    ...nudgeElementPosition(centeredOnPage, 'left', 0.5),
  };
  assert.equal(nudged.x, 29.5);
  assert.equal(nudged.align, 'right');
});

test('Bloqueo de elemento (locked) impide alineación, desplazamiento fino y cambios manuales de coordenadas', () => {
  const lockedEl = makeElement({ x: 18, y: 34, width: 24, height: 12, locked: true });

  assert.deepEqual(alignElementHorizontally(lockedEl, 'center'), { x: 18, y: 34 });
  assert.deepEqual(alignElementVertically(lockedEl, 'middle'), { x: 18, y: 34 });
  assert.deepEqual(nudgeElementPosition(lockedEl, 'right', 1), { x: 18, y: 34 });
  assert.deepEqual(setManualElementCoordinate(lockedEl, 'x', 0), { x: 18, y: 34 });
});

test('Teclado con flechas mueve elemento seleccionado pero nunca interfiere en inputs, textareas, selects o contenteditable', () => {
  assert.equal(
    resolveDesignerArrowNudgeDirection({ key: 'ArrowLeft', target: { tagName: 'DIV' } }),
    'left',
  );
  assert.equal(
    resolveDesignerArrowNudgeDirection({ key: 'ArrowRight', target: { tagName: 'BUTTON' } }),
    'right',
  );
  assert.equal(
    resolveDesignerArrowNudgeDirection({ key: 'ArrowUp', target: null }),
    'up',
  );
  assert.equal(
    resolveDesignerArrowNudgeDirection({ key: 'ArrowDown', target: { tagName: 'BODY' } }),
    'down',
  );

  // Nunca interceptar dentro de campos de escritura o selectores
  for (const tagName of ['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']) {
    assert.equal(
      resolveDesignerArrowNudgeDirection({ key: 'ArrowLeft', target: { tagName } }),
      null,
    );
  }
  assert.equal(
    resolveDesignerArrowNudgeDirection({
      key: 'ArrowRight',
      target: { tagName: 'DIV', isContentEditable: true },
    }),
    null,
  );
  assert.equal(
    resolveDesignerArrowNudgeDirection({
      key: 'ArrowUp',
      target: { tagName: 'SPAN', closest: () => ({}) },
    }),
    null,
  );

  // No interceptar atajos con modificadores del navegador
  assert.equal(
    resolveDesignerArrowNudgeDirection({
      key: 'ArrowLeft',
      altKey: true,
      target: { tagName: 'DIV' },
    }),
    null,
  );
  assert.equal(
    resolveDesignerArrowNudgeDirection({
      key: 'ArrowRight',
      metaKey: true,
      target: { tagName: 'DIV' },
    }),
    null,
  );
});

test('Compatibilidad con todos los tipos de elemento, múltiples páginas y tamaños/orientaciones de documento', () => {
  const kinds: DocumentTemplateElementKind[] = [
    'text',
    'variable',
    'image',
    'signature',
    'seal',
    'qr',
  ];

  for (const kind of kinds) {
    const el = makeElement({
      elementId: `el_${kind}`,
      kind,
      width: kind === 'qr' ? 14 : 22,
      height: kind === 'qr' ? 14 : 12,
      x: 5,
      y: 5,
    });
    const centeredX = alignElementHorizontally(el, 'center');
    const centeredXY = alignElementVertically({ ...el, ...centeredX }, 'middle');
    assert.deepEqual(
      detectActiveElementAlignments({ ...el, ...centeredXY }),
      { horizontal: 'center', vertical: 'middle' },
    );
  }

  // Todos los formatos de página y orientaciones preservan centrado porcentual exacto
  for (const presetMeta of DOCUMENT_PAGE_PRESETS) {
    const page = createDefaultPageFromPreset(presetMeta.preset, `Hoja ${presetMeta.preset}`, 0);
    assert.ok(page.widthMm > 0 && page.heightMm > 0);
    const shield = makeElement({
      elementId: 'shield',
      kind: 'image',
      x: 0,
      y: 0,
      width: 16,
      height: 16,
    });
    const centered = {
      ...shield,
      ...alignElementVertically(
        { ...shield, ...alignElementHorizontally(shield, 'center') },
        'middle',
      ),
    };
    assert.equal(centered.x, 42);
    assert.equal(centered.y, 42);
  }

  // Multipágina y compatibilidad retroactiva con plantillas previas
  const legacyConfig = createDefaultTemplateConfig();
  const page2 = createDefaultPageFromPreset('Certificado', 'Página 2', 1);
  page2.elements = [
    makeElement({ elementId: 'p2_qr', pageId: page2.pageId, kind: 'qr', x: 8, y: 8, width: 14, height: 14 }),
  ];
  const pages = normalizeTemplatePages({
    ...legacyConfig,
    pages: [normalizeTemplatePages(legacyConfig)[0], page2],
  });
  assert.equal(pages.length, 2);
  const movedPage2El = {
    ...pages[1].elements[0],
    ...alignElementHorizontally(pages[1].elements[0], 'right'),
  };
  assert.equal(movedPage2El.x, 86);
  // Página 1 permanece intacta
  assert.equal(pages[0].elements[0].x, legacyConfig.elements[0].x);
  assert.deepEqual(getElementPositionBounds(200, -5), { maxX: 0, maxY: 100 });
  assert.equal(roundPercentage(14.300000000000002), 14.3);
  assert.deepEqual(
    clampElementPosition({ x: 90, y: -4, width: 20, height: 15 }),
    { x: 80, y: 0 },
  );
});

test('Renderizado inicial de DocumentTemplateDesigner muestra alineación visual y desplazamiento fino con Posicionamiento avanzado cerrado por defecto', () => {
  const config = createDefaultTemplateConfig('Certificado Oficial');
  const html = renderToStaticMarkup(
    React.createElement(DocumentTemplateDesigner, {
      templateConfig: config,
      onChangeTemplateConfig: () => {},
      documentTitle: 'Certificado Oficial',
      folioPreview: 'UNX-2026-0001',
      issuerEntityName: 'Ducanado de Unifexia',
      issuerAuthorityName: 'Autoridad Emisora',
      issuerAuthorityTitle: 'Dirección Documental',
      allSignatures: [],
      allSeals: [],
      eligibleSignatures: [],
      eligibleSeals: [],
      actorUid: 'admin_1',
    }),
  );

  assert.equal(html.includes('Posición del elemento en la página'), true);
  assert.equal(html.includes('Alineación horizontal'), true);
  assert.equal(html.includes('Alineación vertical'), true);
  assert.equal(html.includes('Desplazamiento fino'), true);
  assert.equal(html.includes('1%'), true);
  assert.equal(html.includes('0.5%'), true);
  assert.equal(html.includes('0.1%'), true);
  assert.equal(html.includes('Alineación del texto'), true);
  assert.equal(html.includes('Posicionamiento avanzado'), true);
  assert.equal(html.includes('aria-expanded="false"'), true);
  // Los campos manuales X e Y no aparecen visibles hasta abrir Posicionamiento avanzado
  assert.equal(html.includes('Posición X (%)'), false);
  assert.equal(html.includes('Posición Y (%)'), false);
});

