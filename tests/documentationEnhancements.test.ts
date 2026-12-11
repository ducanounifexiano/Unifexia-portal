/// <reference types="node" />
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDocumentNumberLookupKey,
  buildDocumentNumberPatternFromParts,
  buildFolioPatternFromParts,
  computeDocumentExpirationDate,
  createDefaultDateConfig,
  createDefaultDocumentFolioConfig,
  createDefaultDocumentNumberConfig,
  createDefaultValidityConfig,
  formatDocumentNumberFromConfig,
  formatIsoDateWithConfig,
  formatServerOrPreviewFolio,
  formatValiditySummary,
  getDocumentNumberPeriodKey,
  getServerTodayIsoInTimezone,
  isDocumentExpiredByDate,
  normalizeDateConfig,
  normalizeDocumentNumberConfig,
  normalizeDocumentValidityConfig,
  normalizeIdentificationMode,
  resolveExpirationVariableDisplay,
  serviceUsesDocumentNumber,
  serviceUsesFolio,
  validateDateFormatPattern,
  validateDocumentNumberString,
} from '../src/lib/documentUtils/documentFormats.ts';
import {
  assertDownloadableTemplateHasNoUserOrFormVariables,
  buildResolvedVariableMap,
  createDefaultDownloadableTemplateConfig,
  createDefaultTemplateConfig,
  DOWNLOADABLE_TEMPLATE_VARIABLES,
  getAvailableInstitutionalVariables,
  interpolateTemplateText,
} from '../src/lib/documentUtils/documentRenderer.ts';
import type { DynamicFormField } from '../src/types/portal.ts';

test('Modalidades de identificación documental filtran helpers y variables del diseñador', () => {
  assert.equal(normalizeIdentificationMode(undefined), 'folio_only');
  assert.equal(normalizeIdentificationMode('unknown'), 'folio_only');
  assert.equal(normalizeIdentificationMode('document_number_only'), 'document_number_only');
  assert.equal(normalizeIdentificationMode('both'), 'both');

  assert.equal(serviceUsesFolio('folio_only'), true);
  assert.equal(serviceUsesDocumentNumber('folio_only'), false);

  assert.equal(serviceUsesFolio('document_number_only'), false);
  assert.equal(serviceUsesDocumentNumber('document_number_only'), true);

  assert.equal(serviceUsesFolio('both'), true);
  assert.equal(serviceUsesDocumentNumber('both'), true);

  const onlyFolioTokens = getAvailableInstitutionalVariables('folio_only').map((v) => v.token);
  assert.equal(onlyFolioTokens.includes('{{folio}}'), true);
  assert.equal(onlyFolioTokens.includes('{{numero_documento}}'), false);

  const onlyDocNumTokens = getAvailableInstitutionalVariables('document_number_only').map(
    (v) => v.token,
  );
  assert.equal(onlyDocNumTokens.includes('{{folio}}'), false);
  assert.equal(onlyDocNumTokens.includes('{{numero_documento}}'), true);

  const bothTokens = getAvailableInstitutionalVariables('both').map((v) => v.token);
  assert.equal(bothTokens.includes('{{folio}}'), true);
  assert.equal(bothTokens.includes('{{numero_documento}}'), true);
});

test('Configuración y formateo de folio oficial con prefijo, texto adicional, año, separador y ceros', () => {
  const defaults = createDefaultDocumentFolioConfig('UNIFEXIA');
  assert.equal(defaults.prefix, 'UNIFEXIA');
  assert.equal(defaults.padding, 4);

  const patternWithTextAndYear = buildFolioPatternFromParts({
    additionalText: 'REG',
    includeYear: true,
    separator: '-',
  });
  assert.equal(patternWithTextAndYear, '{PREFIX}-{TEXT}-{YYYY}-{SEQ}');

  assert.equal(
    formatServerOrPreviewFolio(
      {
        prefix: 'unifexia',
        additionalText: '',
        includeYear: true,
        separator: '-',
        pattern: '{PREFIX}-{YYYY}-{SEQ}',
        padding: 5,
      },
      1,
      2039,
    ),
    'UNIFEXIA-2039-00001',
  );

  assert.equal(
    formatServerOrPreviewFolio(
      {
        prefix: 'CAN',
        additionalText: 'DEC',
        includeYear: false,
        separator: '_',
        pattern: buildFolioPatternFromParts({
          additionalText: 'DEC',
          includeYear: false,
          separator: '_',
        }),
        padding: 4,
      },
      42,
      2026,
    ),
    'CAN_DEC_0042',
  );
});

test('Configuración, validación, reinicio y clave determinística de número de documento', () => {
  const def = createDefaultDocumentNumberConfig('u');
  assert.equal(def.prefix, 'U');
  assert.equal(def.separator, ' ');
  assert.equal(def.digitLength, 7);
  assert.equal(def.resetPolicy, 'never');

  // Ejemplos oficiales: "U 3344478" y "DUC 62937393"
  assert.equal(
    formatDocumentNumberFromConfig(
      {
        prefix: 'U',
        separator: ' ',
        digitLength: 7,
        pattern: '{PREFIX}{SEP}{SEQ}',
      },
      3344478,
      { year: 2026, month: 5 },
    ),
    'U 3344478',
  );

  assert.equal(
    formatDocumentNumberFromConfig(
      {
        prefix: 'DUC',
        additionalText: 'CIV',
        separator: '-',
        digitLength: 4,
        pattern: buildDocumentNumberPatternFromParts({
          additionalText: 'CIV',
          includeYear: true,
        }),
      },
      9,
      { year: 2026, month: 12 },
    ),
    'DUC-CIV-2026-0009',
  );

  assert.equal(
    formatDocumentNumberFromConfig(
      {
        prefix: 'DUC',
        separator: ' ',
        digitLength: 8,
        pattern: '{PREFIX}{SEP}{SEQ}',
      },
      62937393,
    ),
    'DUC 62937393',
  );

  // Limpieza automática si {TEXT} queda vacío
  const normalized = normalizeDocumentNumberConfig({
    prefix: 'DOC',
    additionalText: '',
    separator: '/',
    pattern: '{PREFIX}{SEP}{TEXT}{SEP}{YYYY}{SEP}{SEQ}',
    digitLength: 3,
  });
  assert.equal(
    formatDocumentNumberFromConfig(normalized, 7, { year: 2026, month: 3 }),
    'DOC/2026/007',
  );

  // Validación alfanumérica
  assert.equal(validateDocumentNumberString('U 3344478').valid, true);
  assert.equal(validateDocumentNumberString('DUC-2026/001.A').valid, true);
  assert.equal(validateDocumentNumberString('X').valid, false);
  assert.equal(validateDocumentNumberString('U$3344').valid, false);

  // Periodos de reinicio
  assert.equal(getDocumentNumberPeriodKey('never', 2026, 4), 'all');
  assert.equal(getDocumentNumberPeriodKey('annual', 2026, 4), '2026');
  assert.equal(getDocumentNumberPeriodKey('monthly', 2026, 4), '2026-04');

  // Claves de búsqueda sin colisión entre separadores y case-insensitive
  const kSpace = buildDocumentNumberLookupKey('u   3344478');
  const kUpper = buildDocumentNumberLookupKey('U 3344478');
  const kHyphen = buildDocumentNumberLookupKey('U-3344478');
  const kUnderscore = buildDocumentNumberLookupKey('U_3344478');
  const kDot = buildDocumentNumberLookupKey('U.3344478');
  const kSlash = buildDocumentNumberLookupKey('U/3344478');

  assert.equal(kSpace, kUpper);
  const distinctKeys = new Set([kUpper, kHyphen, kUnderscore, kDot, kSlash]);
  assert.equal(distinctKeys.size, 5);
  assert.match(kUpper, /^DOCNUM_[A-Z0-9_-]+$/);
});

test('Presentación de fechas, presets, patrones personalizados y cero desfase por zona horaria', () => {
  const defDate = createDefaultDateConfig();
  assert.equal(defDate.preset, 'spanish_long');

  assert.equal(formatIsoDateWithConfig('2000-12-03', { preset: 'iso' }), '2000-12-03');
  assert.equal(formatIsoDateWithConfig('2000-12-03', { preset: 'mdy_slash' }), '12/03/2000');
  assert.equal(formatIsoDateWithConfig('2000-12-03', { preset: 'dmy_slash' }), '03/12/2000');
  assert.equal(
    formatIsoDateWithConfig('2000-12-03', { preset: 'spanish_long' }),
    '3 de diciembre de 2000',
  );
  assert.equal(
    formatIsoDateWithConfig('2000-12-03', { preset: 'spanish_long_year' }),
    '3 de diciembre del año 2000',
  );
  assert.equal(
    formatIsoDateWithConfig('2000-12-03', {
      preset: 'custom',
      customPattern: 'DD MMM YYYY',
    }),
    '03 dic 2000',
  );

  // Validación estricta de patrones personalizados
  assert.equal(validateDateFormatPattern('D [de] MMMM [del año] YYYY').valid, true);
  assert.equal(validateDateFormatPattern('').valid, false);
  assert.equal(validateDateFormatPattern('D de MMMM de YYYY').valid, false);
  assert.equal(validateDateFormatPattern('D [sin cerrar').valid, false);
  assert.equal(validateDateFormatPattern('[solo literal]').valid, false);

  // Normalización y formato seguro en zona horaria configurada
  assert.equal(normalizeDateConfig({ preset: 'spanish_long_year' }).preset, 'spanish_long_year');
  const todayInMex = getServerTodayIsoInTimezone(
    'America/Mexico_City',
    new Date('2026-07-01T02:00:00.000Z'),
  );
  assert.equal(todayInMex, '2026-06-30');
});

test('Cálculo de vigencia, expiración exacta de calendario y resolución de variables', () => {
  const defVal = createDefaultValidityConfig();
  assert.equal(defVal.mode, 'indefinite');

  const indefiniteRes = computeDocumentExpirationDate({
    startDateISO: '2026-05-10',
    config: { mode: 'indefinite' },
  });
  assert.equal(indefiniteRes.valid, true);
  assert.equal(indefiniteRes.expiresAtISO, '');

  const daysRes = computeDocumentExpirationDate({
    startDateISO: '2026-05-10',
    config: { mode: 'days', amount: 30 },
  });
  assert.equal(daysRes.valid, true);
  assert.equal(daysRes.expiresAtISO, '2026-06-09');

  // Clamping a fin de mes en meses (31 ene + 1 mes = 28 feb)
  const monthsEom = computeDocumentExpirationDate({
    startDateISO: '2026-01-31',
    config: { mode: 'months', amount: 1 },
  });
  assert.equal(monthsEom.valid, true);
  assert.equal(monthsEom.expiresAtISO, '2026-02-28');

  // Año bisiesto a no bisiesto (29 feb 2024 + 1 año = 28 feb 2025)
  const leapYearRes = computeDocumentExpirationDate({
    startDateISO: '2024-02-29',
    config: { mode: 'years', amount: 1 },
  });
  assert.equal(leapYearRes.valid, true);
  assert.equal(leapYearRes.expiresAtISO, '2025-02-28');

  // Fecha específica rechaza falta de fecha o fecha anterior a emisión
  const missingSpecific = computeDocumentExpirationDate({
    startDateISO: '2026-05-10',
    config: { mode: 'specific_date' },
    specificExpirationDateISO: '',
  });
  assert.equal(missingSpecific.valid, false);

  const pastSpecific = computeDocumentExpirationDate({
    startDateISO: '2026-05-10',
    config: { mode: 'specific_date' },
    specificExpirationDateISO: '2026-05-09',
  });
  assert.equal(pastSpecific.valid, false);

  const validSpecific = computeDocumentExpirationDate({
    startDateISO: '2026-05-10',
    config: { mode: 'specific_date' },
    specificExpirationDateISO: '2028-12-31',
  });
  assert.equal(validSpecific.valid, true);
  assert.equal(validSpecific.expiresAtISO, '2028-12-31');

  // Textos configurables para vigencia indefinida
  assert.equal(
    resolveExpirationVariableDisplay('', { mode: 'indefinite', indefiniteDisplayMode: 'empty' }),
    '',
  );
  assert.equal(
    resolveExpirationVariableDisplay('', {
      mode: 'indefinite',
      indefiniteDisplayMode: 'indefinite_label',
    }),
    'Vigencia indefinida',
  );
  assert.equal(
    resolveExpirationVariableDisplay('', {
      mode: 'indefinite',
      indefiniteDisplayMode: 'custom_text',
      indefiniteCustomText: 'Permanente salvo revocación',
    }),
    'Permanente salvo revocación',
  );

  // Detección real de expiración por calendario
  assert.equal(isDocumentExpiredByDate('2026-05-10', '2026-05-10'), false);
  assert.equal(isDocumentExpiredByDate('2026-05-10', '2026-05-11'), true);
  assert.equal(isDocumentExpiredByDate('', '2026-05-11'), false);

  // Resumen legible de vigencia
  const normalizedYears = normalizeDocumentValidityConfig({ mode: 'years', amount: 2 });
  assert.equal(formatValiditySummary(normalizedYears), '2 años');
});

test('Resolución de variables {{destinatario}}, {{numero_documento}}, {{vigencia}} y campos fecha del formulario; aislamiento en descargables', () => {
  const formFields: DynamicFormField[] = [
    {
      fieldId: 'f_name',
      label: 'Nombre completo declarado',
      variableKey: 'nombre_completo',
      type: 'text',
      required: true,
    },
    {
      fieldId: 'f_birth',
      label: 'Fecha de nacimiento',
      variableKey: 'fecha_nacimiento',
      type: 'date',
      required: true,
    },
  ];

  const resolved = buildResolvedVariableMap({
    issuerEntityName: 'Cancillería de Unifexia',
    issuerAuthorityName: 'Secretario General',
    issuerAuthorityTitle: 'Canciller',
    folio: '',
    documentNumber: 'U 3344478',
    verificationCode: 'UNX-VRF-9988',
    issueDate: '2026-06-15',
    expiresAtISO: '2027-06-15',
    validityConfig: { mode: 'years', amount: 1 },
    dateConfig: { preset: 'spanish_long_year' },
    recipientFullName: 'Elena Sofía Valdivia',
    formFields,
    formValues: {
      nombre_completo: 'Elena Valdivia (Formulario)',
      fecha_nacimiento: '2000-12-03',
    },
  });

  // {{destinatario}} proviene del contexto de emisión y es independiente de {{campo_nombre_completo}}
  assert.equal(resolved['{{destinatario}}'], 'Elena Sofía Valdivia');
  assert.equal(resolved['{{campo_nombre_completo}}'], 'Elena Valdivia (Formulario)');
  assert.equal(resolved['{{numero_documento}}'], 'U 3344478');
  assert.equal(resolved['{{folio}}'], '');
  assert.equal(resolved['{{fecha_emision}}'], '15 de junio del año 2026');
  assert.equal(resolved['{{fecha_vencimiento}}'], '15 de junio del año 2027');
  assert.equal(resolved['{{vigencia}}'], '1 año');
  assert.equal(resolved['{{campo_fecha_nacimiento}}'], '3 de diciembre del año 2000');

  assert.equal(
    interpolateTemplateText(
      'Titular: {{destinatario}} | Doc: {{numero_documento}} | Nacimiento: {{campo_fecha_nacimiento}} | Vigencia: {{vigencia}}',
      resolved,
    ),
    'Titular: Elena Sofía Valdivia | Doc: U 3344478 | Nacimiento: 3 de diciembre del año 2000 | Vigencia: 1 año',
  );

  // Documentos descargables prohíben {{destinatario}} y {{campo_*}}
  assert.equal(
    DOWNLOADABLE_TEMPLATE_VARIABLES.some((v) => v.token === '{{destinatario}}'),
    false,
  );
  const validDownloadable = createDefaultDownloadableTemplateConfig('Ley Orgánica');
  assert.doesNotThrow(() =>
    assertDownloadableTemplateHasNoUserOrFormVariables(validDownloadable),
  );

  const invalidDownloadableWithRecipient = createDefaultTemplateConfig('Con destinatario');
  assert.throws(() =>
    assertDownloadableTemplateHasNoUserOrFormVariables(invalidDownloadableWithRecipient),
  );

  const invalidDownloadableWithFormField = createDefaultDownloadableTemplateConfig('Con campo');
  invalidDownloadableWithFormField.pages![0].elements[0].content = '{{campo_curp}}';
  assert.throws(() =>
    assertDownloadableTemplateHasNoUserOrFormVariables(invalidDownloadableWithFormField),
  );
});
