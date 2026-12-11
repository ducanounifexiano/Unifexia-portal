import type {
  PDFDocument,
  PDFFont,
  PDFImage,
} from 'pdf-lib';
import { fetchAuthorizedMediaResponse } from '../firebase/storage';
import {
  createDefaultDocumentFolioConfig,
  formatIsoDateWithConfig,
  formatServerOrPreviewFolio,
  formatValiditySummary,
  resolveExpirationVariableDisplay,
  serviceUsesDocumentNumber,
  serviceUsesFolio,
} from './documentFormats';
import type {
  DocumentDateConfig,
  DocumentFontFamily,
  DocumentFolioConfig,
  DocumentIdentificationMode,
  DocumentTemplateConfig,
  DocumentTemplateElement,
  DocumentTemplatePage,
  DocumentTemplatePagePreset,
  DocumentValidityConfig,
  DynamicFormField,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  RenderedDocumentAssetSnapshot,
  RenderedDocumentSnapshot,
} from '../../types/portal';

const MM_TO_PT = 2.83464567;

export interface InstitutionalVariableDefinition {
  token: string;
  label: string;
  kind: 'text' | 'signature' | 'seal' | 'qr';
  description: string;
}

export interface DocumentFontOption {
  id: DocumentFontFamily;
  label: string;
  cssFamily: string;
  pdfStandardBase: 'Times' | 'Helvetica' | 'Courier';
}

export const DOCUMENT_FONT_OPTIONS: DocumentFontOption[] = [
  {
    id: 'serif',
    label: 'Clásica institucional (Serif)',
    cssFamily: 'Georgia, "Times New Roman", Times, serif',
    pdfStandardBase: 'Times',
  },
  {
    id: 'garamond',
    label: 'Garamond / Cancillería',
    cssFamily: '"EB Garamond", Garamond, "Times New Roman", serif',
    pdfStandardBase: 'Times',
  },
  {
    id: 'palatino',
    label: 'Palatino / Ceremonial',
    cssFamily: '"Palatino Linotype", Palatino, Georgia, serif',
    pdfStandardBase: 'Times',
  },
  {
    id: 'baskerville',
    label: 'Baskerville / Decreto',
    cssFamily: 'Baskerville, "Times New Roman", Georgia, serif',
    pdfStandardBase: 'Times',
  },
  {
    id: 'georgia',
    label: 'Georgia / Editorial',
    cssFamily: 'Georgia, serif',
    pdfStandardBase: 'Times',
  },
  {
    id: 'times',
    label: 'Times Roman / Jurídica',
    cssFamily: '"Times New Roman", Times, serif',
    pdfStandardBase: 'Times',
  },
  {
    id: 'sans',
    label: 'Institucional moderna (Sans)',
    cssFamily: 'Inter, system-ui, -apple-system, sans-serif',
    pdfStandardBase: 'Helvetica',
  },
  {
    id: 'helvetica',
    label: 'Helvetica / Administrativa',
    cssFamily: '"Helvetica Neue", Helvetica, Arial, sans-serif',
    pdfStandardBase: 'Helvetica',
  },
  {
    id: 'mono',
    label: 'Monoespaciada (Folio / Códigos)',
    cssFamily: '"JetBrains Mono", "Courier New", monospace',
    pdfStandardBase: 'Courier',
  },
  {
    id: 'courier',
    label: 'Courier / Notarial',
    cssFamily: '"Courier New", Courier, monospace',
    pdfStandardBase: 'Courier',
  },
];

export interface DocumentPagePresetMeta {
  preset: DocumentTemplatePagePreset;
  label: string;
  widthMm: number;
  heightMm: number;
  defaultOrientation: 'portrait' | 'landscape';
}

export const DOCUMENT_PAGE_PRESETS: DocumentPagePresetMeta[] = [
  {
    preset: 'A4',
    label: 'A4 (210 × 297 mm)',
    widthMm: 210,
    heightMm: 297,
    defaultOrientation: 'portrait',
  },
  {
    preset: 'Carta',
    label: 'Carta / Letter (215.9 × 279.4 mm)',
    widthMm: 215.9,
    heightMm: 279.4,
    defaultOrientation: 'portrait',
  },
  {
    preset: 'Oficio',
    label: 'Oficio / Legal (215.9 × 330 mm)',
    widthMm: 215.9,
    heightMm: 330,
    defaultOrientation: 'portrait',
  },
  {
    preset: 'Certificado',
    label: 'Certificado / Diploma (279.4 × 215.9 mm)',
    widthMm: 279.4,
    heightMm: 215.9,
    defaultOrientation: 'landscape',
  },
  {
    preset: 'Credencial',
    label: 'Credencial ISO CR-80 (85.6 × 54 mm)',
    widthMm: 85.6,
    heightMm: 54,
    defaultOrientation: 'landscape',
  },
  {
    preset: 'custom',
    label: 'Personalizado (mm)',
    widthMm: 210,
    heightMm: 297,
    defaultOrientation: 'portrait',
  },
];

export function resolveFontOption(fontId?: DocumentFontFamily): DocumentFontOption {
  return (
    DOCUMENT_FONT_OPTIONS.find((f) => f.id === fontId) || DOCUMENT_FONT_OPTIONS[0]
  );
}

/**
 * Biblioteca oficial de variables institucionales para el Diseñador de Documentos.
 * Regla estricta: ninguna firma manuscrita/gráfica puede denominarse `{{firma_digital}}`.
 */
export const INSTITUTIONAL_TEMPLATE_VARIABLES: InstitutionalVariableDefinition[] = [
  {
    token: '{{entidad_emisora}}',
    label: 'Entidad emisora',
    kind: 'text',
    description: 'Nombre oficial de la entidad seleccionada en Centro de Firmas y Sellos.',
  },
  {
    token: '{{autoridad_emisora}}',
    label: 'Autoridad emisora',
    kind: 'text',
    description: 'Nombre de la autoridad institucional responsable de la emisión.',
  },
  {
    token: '{{cargo_autoridad_emisora}}',
    label: 'Cargo de autoridad emisora',
    kind: 'text',
    description: 'Cargo o investidura oficial de la autoridad emisora.',
  },
  {
    token: '{{folio}}',
    label: 'Folio oficial',
    kind: 'text',
    description: 'Folio consecutivo asignado al documento emitido.',
  },
  {
    token: '{{numero_documento}}',
    label: 'Número de documento',
    kind: 'text',
    description: 'Identificador alfanumérico configurado para el servicio documental.',
  },
  {
    token: '{{codigo_verificacion}}',
    label: 'Código de verificación',
    kind: 'text',
    description: 'Código único verificable en /verificar.',
  },
  {
    token: '{{fecha_emision}}',
    label: 'Fecha de emisión',
    kind: 'text',
    description: 'Fecha oficial de emisión formateada según la configuración del servicio.',
  },
  {
    token: '{{fecha_vencimiento}}',
    label: 'Fecha de vencimiento',
    kind: 'text',
    description: 'Fecha calculada de expiración del documento o texto configurado si es indefinida.',
  },
  {
    token: '{{vigencia}}',
    label: 'Vigencia del documento',
    kind: 'text',
    description: 'Resumen legible de la vigencia del documento (ej. Indefinida, 6 meses, 2 años).',
  },
  {
    token: '{{destinatario}}',
    label: 'Nombre del destinatario',
    kind: 'text',
    description: 'Titular o destinatario del documento obtenido del contexto de emisión o solicitud.',
  },
  {
    token: '{{firma_autoridad_emisora}}',
    label: 'Firma gráfica de autoridad emisora',
    kind: 'signature',
    description: 'Imagen PNG transparente de firma manuscrita (no criptográfica).',
  },
  {
    token: '{{sello_autoridad_emisora}}',
    label: 'Sello de autoridad emisora',
    kind: 'seal',
    description: 'Sello específico seleccionado por ID único de la autoridad emisora.',
  },
  {
    token: '{{sello_entidad_emisora}}',
    label: 'Sello de entidad emisora',
    kind: 'seal',
    description: 'Sello específico seleccionado por ID único de la entidad emisora.',
  },
  {
    token: '{{qr_verificacion}}',
    label: 'Código QR de verificación',
    kind: 'qr',
    description: 'QR generado automáticamente con enlace al verificador público.',
  },
];

export function getAvailableInstitutionalVariables(
  identificationMode?: DocumentIdentificationMode,
): InstitutionalVariableDefinition[] {
  const usesFolio = serviceUsesFolio(identificationMode);
  const usesDocNum = serviceUsesDocumentNumber(identificationMode);
  return INSTITUTIONAL_TEMPLATE_VARIABLES.filter((v) => {
    if (v.token === '{{folio}}' && !usesFolio) return false;
    if (v.token === '{{numero_documento}}' && !usesDocNum) return false;
    return true;
  });
}

/**
 * Variables permitidas en documentos institucionales descargables.
 * Excluye explícitamente destinatario, número de documento y campos de formulario o solicitud.
 */
export const DOWNLOADABLE_TEMPLATE_VARIABLES: InstitutionalVariableDefinition[] =
  INSTITUTIONAL_TEMPLATE_VARIABLES.filter(
    (v) => v.token !== '{{destinatario}}' && v.token !== '{{numero_documento}}',
  );

export function createDefaultFolioConfig(prefix = 'UNX-DOC'): DocumentFolioConfig {
  return createDefaultDocumentFolioConfig(prefix);
}

export function formatFolioFromConfig(
  config: Partial<DocumentFolioConfig> | undefined,
  sequenceNumber?: number,
  year?: number,
): string {
  return formatServerOrPreviewFolio(config, sequenceNumber, year);
}

export function createDefaultPageFromPreset(
  preset: DocumentTemplatePagePreset = 'A4',
  label = 'Página',
  existingCount = 0,
): DocumentTemplatePage {
  const meta =
    DOCUMENT_PAGE_PRESETS.find((p) => p.preset === preset) || DOCUMENT_PAGE_PRESETS[0];
  return {
    pageId: `pg_${Date.now().toString(36)}_${existingCount + 1}`,
    label: label.includes(' ') ? label : `${label} ${existingCount + 1}`,
    preset: meta.preset,
    pageOrientation: meta.defaultOrientation,
    widthMm: meta.widthMm,
    heightMm: meta.heightMm,
    marginMm: preset === 'Credencial' ? 4 : 12,
    backgroundColor: '#fcfbf9',
    backgroundUrl: '',
    backgroundFit: 'cover',
    elements: [],
  };
}

export function normalizeTemplatePages(
  config: DocumentTemplateConfig,
): DocumentTemplatePage[] {
  if (Array.isArray(config.pages) && config.pages.length > 0) {
    return config.pages.map((page, idx) => {
      const orient = page.pageOrientation || 'portrait';
      const w = Number(page.widthMm) > 20 ? Number(page.widthMm) : 210;
      const h = Number(page.heightMm) > 20 ? Number(page.heightMm) : 297;
      return {
        pageId: page.pageId || `pg_${idx + 1}`,
        label: page.label || `Página ${idx + 1}`,
        preset: page.preset || 'A4',
        pageOrientation: orient,
        widthMm: w,
        heightMm: h,
        marginMm: Number.isFinite(page.marginMm) ? Number(page.marginMm) : 12,
        backgroundColor: page.backgroundColor || '#fcfbf9',
        backgroundUrl: page.backgroundUrl || '',
        backgroundFit: page.backgroundFit || 'cover',
        elements: Array.isArray(page.elements) ? page.elements : [],
      };
    });
  }

  const orient = config.pageOrientation || 'portrait';
  let widthMm = Number(config.widthMm) > 20 ? Number(config.widthMm) : 210;
  let heightMm = Number(config.heightMm) > 20 ? Number(config.heightMm) : 297;
  if (orient === 'landscape' && widthMm < heightMm) {
    [widthMm, heightMm] = [heightMm, widthMm];
  }

  return [
    {
      pageId: 'pg_1',
      label: 'Página 1',
      preset: config.pageSize || 'A4',
      pageOrientation: orient,
      widthMm,
      heightMm,
      marginMm: Number.isFinite(config.marginMm) ? Number(config.marginMm) : 12,
      backgroundColor: config.backgroundColor || '#fcfbf9',
      backgroundUrl: config.backgroundUrl || '',
      backgroundFit: config.backgroundFit || 'cover',
      elements: Array.isArray(config.elements) ? config.elements : [],
    },
  ];
}

export function createDefaultTemplateConfig(
  serviceName = 'Documento Oficial de Unifexia',
): DocumentTemplateConfig {
  const defaultElements: DocumentTemplateElement[] = [
    {
      elementId: 'el_header_entity',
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
      elementId: 'el_doc_title',
      pageId: 'pg_1',
      kind: 'text',
      label: 'Título del documento',
      content: serviceName,
      variableToken: '',
      x: 10,
      y: 16,
      width: 80,
      height: 8,
      fontSize: 20,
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
      elementId: 'el_recipient',
      pageId: 'pg_1',
      kind: 'variable',
      label: 'Destinatario',
      content: 'Se expide a favor de: {{destinatario}}',
      variableToken: '{{destinatario}}',
      x: 12,
      y: 34,
      width: 76,
      height: 8,
      fontSize: 14,
      fontWeight: 'semibold',
      fontStyle: 'normal',
      textDecoration: 'none',
      lineHeight: 1.4,
      zIndex: 2,
      fontFamily: 'sans',
      color: '#1a1816',
      align: 'left',
    },
    {
      elementId: 'el_folio_meta',
      pageId: 'pg_1',
      kind: 'variable',
      label: 'Folio y fecha',
      content:
        'Folio: {{folio}} · Fecha de emisión: {{fecha_emision}} · Código: {{codigo_verificacion}}',
      variableToken: '{{folio}}',
      x: 12,
      y: 44,
      width: 76,
      height: 7,
      fontSize: 11,
      fontWeight: 'normal',
      fontStyle: 'normal',
      textDecoration: 'none',
      lineHeight: 1.4,
      zIndex: 2,
      fontFamily: 'mono',
      color: '#4a4640',
      align: 'left',
    },
    {
      elementId: 'el_authority_sig',
      pageId: 'pg_1',
      kind: 'signature',
      label: 'Firma gráfica de autoridad',
      content: '',
      variableToken: '{{firma_autoridad_emisora}}',
      resourceId: '',
      x: 14,
      y: 66,
      width: 34,
      height: 14,
      zIndex: 3,
    },
    {
      elementId: 'el_authority_label',
      pageId: 'pg_1',
      kind: 'variable',
      label: 'Nombre y cargo de autoridad',
      content: '{{autoridad_emisora}}\n{{cargo_autoridad_emisora}}',
      variableToken: '{{autoridad_emisora}}',
      x: 12,
      y: 81,
      width: 38,
      height: 9,
      fontSize: 11,
      fontWeight: 'semibold',
      fontStyle: 'normal',
      textDecoration: 'none',
      lineHeight: 1.35,
      zIndex: 2,
      fontFamily: 'serif',
      color: '#1a1816',
      align: 'center',
    },
    {
      elementId: 'el_seal_entity',
      pageId: 'pg_1',
      kind: 'seal',
      label: 'Sello de entidad / autoridad',
      content: '',
      variableToken: '{{sello_entidad_emisora}}',
      resourceId: '',
      x: 56,
      y: 66,
      width: 20,
      height: 18,
      zIndex: 3,
    },
    {
      elementId: 'el_qr',
      pageId: 'pg_1',
      kind: 'qr',
      label: 'Código QR oficial',
      content: '',
      variableToken: '{{qr_verificacion}}',
      x: 78,
      y: 72,
      width: 15,
      height: 15,
      zIndex: 3,
    },
  ];

  const page1: DocumentTemplatePage = {
    pageId: 'pg_1',
    label: 'Anverso (Página 1)',
    preset: 'A4',
    pageOrientation: 'portrait',
    widthMm: 210,
    heightMm: 297,
    marginMm: 12,
    backgroundUrl: '',
    backgroundColor: '#fcfbf9',
    backgroundFit: 'cover',
    elements: defaultElements,
  };

  return {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    widthMm: 210,
    heightMm: 297,
    marginMm: 12,
    backgroundUrl: '',
    backgroundColor: '#fcfbf9',
    backgroundFit: 'cover',
    elements: defaultElements,
    pages: [page1],
    templateVersion: 1,
    templateVersions: [],
  };
}

export function createDefaultDownloadableTemplateConfig(
  docTitle = 'Documento Institucional de Unifexia',
): DocumentTemplateConfig {
  const defaultElements: DocumentTemplateElement[] = [
    {
      elementId: 'el_dl_header_entity',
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
      elementId: 'el_dl_title',
      pageId: 'pg_1',
      kind: 'text',
      label: 'Título oficial del documento',
      content: docTitle,
      variableToken: '',
      x: 10,
      y: 16,
      width: 80,
      height: 9,
      fontSize: 20,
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
      elementId: 'el_dl_folio_meta',
      pageId: 'pg_1',
      kind: 'variable',
      label: 'Folio, fecha y verificación',
      content:
        'Folio: {{folio}} · Fecha de emisión: {{fecha_emision}} · Código: {{codigo_verificacion}}',
      variableToken: '{{folio}}',
      x: 10,
      y: 28,
      width: 80,
      height: 6,
      fontSize: 10,
      fontWeight: 'normal',
      fontStyle: 'normal',
      textDecoration: 'none',
      lineHeight: 1.35,
      zIndex: 2,
      fontFamily: 'mono',
      color: '#4a4640',
      align: 'center',
    },
    {
      elementId: 'el_dl_body',
      pageId: 'pg_1',
      kind: 'text',
      label: 'Cuerpo normativo / texto oficial',
      content:
        'Disposición o texto institucional oficial emitido para consulta pública y descarga.\n\nRedacte aquí los artículos, capítulos o disposiciones íntegras del documento.',
      variableToken: '',
      x: 12,
      y: 38,
      width: 76,
      height: 24,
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
      elementId: 'el_dl_sig',
      pageId: 'pg_1',
      kind: 'signature',
      label: 'Firma gráfica de autoridad',
      content: '',
      variableToken: '{{firma_autoridad_emisora}}',
      resourceId: '',
      x: 14,
      y: 68,
      width: 34,
      height: 13,
      zIndex: 3,
    },
    {
      elementId: 'el_dl_authority_label',
      pageId: 'pg_1',
      kind: 'variable',
      label: 'Autoridad emisora y cargo',
      content: '{{autoridad_emisora}}\n{{cargo_autoridad_emisora}}',
      variableToken: '{{autoridad_emisora}}',
      x: 12,
      y: 82,
      width: 38,
      height: 9,
      fontSize: 11,
      fontWeight: 'semibold',
      fontStyle: 'normal',
      textDecoration: 'none',
      lineHeight: 1.35,
      zIndex: 2,
      fontFamily: 'serif',
      color: '#1a1816',
      align: 'center',
    },
    {
      elementId: 'el_dl_seal_entity',
      pageId: 'pg_1',
      kind: 'seal',
      label: 'Sello institucional',
      content: '',
      variableToken: '{{sello_entidad_emisora}}',
      resourceId: '',
      x: 56,
      y: 67,
      width: 20,
      height: 18,
      zIndex: 3,
    },
    {
      elementId: 'el_dl_qr',
      pageId: 'pg_1',
      kind: 'qr',
      label: 'Código QR de verificación',
      content: '',
      variableToken: '{{qr_verificacion}}',
      x: 78,
      y: 72,
      width: 15,
      height: 15,
      zIndex: 3,
    },
  ];

  const page1: DocumentTemplatePage = {
    pageId: 'pg_1',
    label: 'Página 1',
    preset: 'A4',
    pageOrientation: 'portrait',
    widthMm: 210,
    heightMm: 297,
    marginMm: 12,
    backgroundUrl: '',
    backgroundColor: '#fcfbf9',
    backgroundFit: 'cover',
    elements: defaultElements,
  };

  return {
    pageSize: 'A4',
    pageOrientation: 'portrait',
    widthMm: 210,
    heightMm: 297,
    marginMm: 12,
    backgroundUrl: '',
    backgroundColor: '#fcfbf9',
    backgroundFit: 'cover',
    elements: defaultElements,
    pages: [page1],
    templateVersion: 1,
    templateVersions: [],
  };
}

export function assertTemplateHasNoForbiddenVariables(
  template: DocumentTemplateConfig,
): void {
  const serialized = JSON.stringify(template);
  if (serialized.includes('{{firma_digital}}')) {
    throw new Error(
      'Uso prohibido de {{firma_digital}}: las firmas gráficas manuscritas deben utilizar {{firma_autoridad_emisora}} asociada a su identificador único.',
    );
  }
}

export function assertDownloadableTemplateHasNoUserOrFormVariables(
  template: DocumentTemplateConfig,
): void {
  assertTemplateHasNoForbiddenVariables(template);
  const serialized = JSON.stringify(template);
  if (serialized.includes('{{destinatario}}')) {
    throw new Error(
      'Los documentos institucionales descargables no admiten la variable {{destinatario}} de formularios o titulares.',
    );
  }
  if (/\{\{campo_[a-zA-Z0-9_]+\}\}/.test(serialized)) {
    throw new Error(
      'Los documentos institucionales descargables no admiten variables de formulario ({{campo_*}}).',
    );
  }
}

export function interpolateTemplateText(
  text: string,
  variables: Record<string, string>,
): string {
  const lowerMap = new Map<string, string>();
  for (const [k, v] of Object.entries(variables)) {
    lowerMap.set(k.trim().toLowerCase(), v);
  }

  return text.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}/g, (full, rawKey: string) => {
    const key = rawKey.trim();
    const token = `{{${key}}}`;
    if (token in variables) {
      return variables[token];
    }
    if (key in variables) {
      return variables[key];
    }
    const lowerTokenVal = lowerMap.get(token.toLowerCase());
    if (lowerTokenVal !== undefined) {
      return lowerTokenVal;
    }
    const lowerKeyVal = lowerMap.get(key.toLowerCase());
    if (lowerKeyVal !== undefined) {
      return lowerKeyVal;
    }
    return full;
  });
}

export function buildResolvedVariableMap(input: {
  issuerEntityName: string;
  issuerAuthorityName: string;
  issuerAuthorityTitle: string;
  folio: string;
  documentNumber?: string;
  verificationCode: string;
  issueDate: string;
  expiresAtISO?: string;
  validityConfig?: Partial<DocumentValidityConfig>;
  dateConfig?: Partial<DocumentDateConfig>;
  recipientFullName?: string;
  formValues?: Record<string, string | boolean>;
  formFields?: DynamicFormField[];
}): Record<string, string> {
  const formattedIssueDate = input.dateConfig
    ? formatIsoDateWithConfig(input.issueDate, input.dateConfig)
    : input.issueDate;
  const formattedExpirationDate = resolveExpirationVariableDisplay(
    input.expiresAtISO,
    input.validityConfig,
    input.dateConfig,
  );
  const formattedValidity = formatValiditySummary(
    input.validityConfig,
    input.expiresAtISO,
    input.dateConfig,
  );

  const map: Record<string, string> = {
    '{{entidad_emisora}}':
      input.issuerEntityName || 'Ducanado Republicano Samaritano Soberano de Unifexia',
    '{{autoridad_emisora}}': input.issuerAuthorityName || 'Autoridad Institucional',
    '{{cargo_autoridad_emisora}}': input.issuerAuthorityTitle || 'Autoridad Competente',
    '{{folio}}': input.folio || '',
    '{{numero_documento}}': input.documentNumber || '',
    '{{codigo_verificacion}}': input.verificationCode,
    '{{fecha_emision}}': formattedIssueDate,
    '{{fecha_vencimiento}}': formattedExpirationDate,
    '{{vigencia}}': formattedValidity,
  };

  if (input.recipientFullName !== undefined) {
    map['{{destinatario}}'] = input.recipientFullName || 'Titular del Documento';
  }

  const dateFieldKeys = new Set<string>();
  if (Array.isArray(input.formFields)) {
    for (const field of input.formFields) {
      if (field.type === 'date' && field.variableKey) {
        const clean = field.variableKey.replace(/^\{\{|\}\}$/g, '').trim().toLowerCase();
        if (clean) {
          dateFieldKeys.add(clean);
          if (!clean.startsWith('campo_')) {
            dateFieldKeys.add(`campo_${clean}`);
          }
        }
      }
    }
  }

  if (input.formValues) {
    for (const [key, val] of Object.entries(input.formValues)) {
      const normalized = key.replace(/^\{\{|\}\}$/g, '').trim();
      let strVal = typeof val === 'boolean' ? (val ? 'Sí' : 'No') : String(val ?? '');
      if (
        typeof val === 'string' &&
        input.dateConfig &&
        dateFieldKeys.has(normalized.toLowerCase()) &&
        /^\d{4}-\d{2}-\d{2}/.test(strVal.trim())
      ) {
        strVal = formatIsoDateWithConfig(strVal, input.dateConfig);
      }
      map[`{{${normalized}}}`] = strVal;
      map[normalized] = strVal;
      if (!normalized.startsWith('campo_')) {
        map[`{{campo_${normalized}}}`] = strVal;
        map[`campo_${normalized}`] = strVal;
      }
    }
  }
  return map;
}

export function buildImmutableRenderedSnapshot(input: {
  templateConfig: DocumentTemplateConfig;
  resolvedVariables: Record<string, string>;
  signatures: GraphicSignatureRecord[];
  seals: InstitutionalSealRecord[];
  issuerEntityName: string;
  issuerAuthorityName: string;
  issuerAuthorityTitle: string;
  isPreviewSample?: boolean;
}): RenderedDocumentSnapshot {
  assertTemplateHasNoForbiddenVariables(input.templateConfig);

  const pages = normalizeTemplatePages(input.templateConfig);
  const assets: RenderedDocumentAssetSnapshot[] = [];
  const seenResourceKeys = new Set<string>();
  const sigById = new Map(input.signatures.map((s) => [s.signatureId, s]));
  const sealById = new Map(input.seals.map((s) => [s.sealId, s]));

  for (const page of pages) {
    for (const el of page.elements) {
      if (el.kind === 'signature' && el.resourceId) {
        const key = `sig:${el.resourceId}`;
        if (seenResourceKeys.has(key)) continue;
        const sig = sigById.get(el.resourceId);
        if (sig) {
          seenResourceKeys.add(key);
          assets.push({
            resourceId: sig.signatureId,
            kind: 'signature',
            label: sig.label,
            ownerName: sig.ownerName,
            ownerTitle: sig.ownerTitle,
            imageUrl: sig.imageDataUrl || sig.transparentPngUrl || sig.originalFileUrl,
            isCryptographic: false,
          });
        }
      }
      if (el.kind === 'seal' && el.resourceId) {
        const key = `seal:${el.resourceId}`;
        if (seenResourceKeys.has(key)) continue;
        const seal = sealById.get(el.resourceId);
        if (seal) {
          seenResourceKeys.add(key);
          assets.push({
            resourceId: seal.sealId,
            kind: 'seal',
            label: seal.label,
            ownerName: seal.ownerName,
            imageUrl: seal.imageDataUrl || seal.transparentPngUrl || seal.originalFileUrl,
          });
        }
      }
    }
  }

  const clonedConfig = JSON.parse(
    JSON.stringify(input.templateConfig),
  ) as DocumentTemplateConfig;
  clonedConfig.pages = JSON.parse(JSON.stringify(pages)) as DocumentTemplatePage[];
  clonedConfig.elements = clonedConfig.pages[0]?.elements || [];

  return {
    templateConfig: clonedConfig,
    resolvedVariables: { ...input.resolvedVariables },
    assets,
    issuerEntityName: input.issuerEntityName,
    issuerAuthorityName: input.issuerAuthorityName,
    issuerAuthorityTitle: input.issuerAuthorityTitle,
    capturedAtISO: new Date().toISOString(),
    templateVersion: input.templateConfig.templateVersion || 1,
    ...(input.isPreviewSample ? { isPreviewSample: true } : {}),
  };
}

export async function generateQrDataUrlForDocument(
  folio: string,
  verificationCode: string,
  documentNumber?: string,
): Promise<string> {
  const params: string[] = [];
  if (folio && folio.trim()) {
    params.push(`folio=${encodeURIComponent(folio.trim())}`);
  }
  if (documentNumber && documentNumber.trim()) {
    params.push(`numero=${encodeURIComponent(documentNumber.trim())}`);
  }
  if (verificationCode && verificationCode.trim()) {
    params.push(`codigo=${encodeURIComponent(verificationCode.trim())}`);
  }
  const verifyPath = params.length > 0 ? `/verificar?${params.join('&')}` : '/verificar';
  const fullUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${verifyPath}` : verifyPath;
  const { default: QRCode } = await import('qrcode');
  return QRCode.toDataURL(fullUrl, {
    width: 240,
    margin: 1,
    color: { dark: '#0c2340', light: '#ffffff' },
  });
}

function parseHexColorToRgb(hexColor?: string): [number, number, number] {
  const clean = (hexColor || '').trim();
  const match = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{3})$/.exec(clean);
  if (!match) return [0.1, 0.09, 0.08];
  let raw = match[1];
  if (raw.length === 3) {
    raw = raw
      .split('')
      .map((c) => c + c)
      .join('');
  }
  const r = parseInt(raw.slice(0, 2), 16) / 255;
  const g = parseInt(raw.slice(2, 4), 16) / 255;
  const b = parseInt(raw.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function base64DataUrlToBytes(dataUrl: string): {
  mime: string;
  bytes: Uint8Array;
} | null {
  const match = /^data:([^;,]+);base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const b64 = match[2];
  if (typeof atob === 'function') {
    const bin = atob(b64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      arr[i] = bin.charCodeAt(i);
    }
    return { mime, bytes: arr };
  }
  const buf = Buffer.from(b64, 'base64');
  return { mime, bytes: new Uint8Array(buf) };
}

async function embedImageIntoPdfDoc(
  pdfDoc: PDFDocument,
  source: string,
  cache: Map<string, PDFImage | null>,
): Promise<PDFImage | null> {
  const cleanSrc = (source || '').trim();
  if (!cleanSrc) return null;
  if (cache.has(cleanSrc)) return cache.get(cleanSrc) ?? null;

  try {
    let bytes: Uint8Array | null = null;
    let mime = '';

    if (cleanSrc.startsWith('data:')) {
      const parsed = base64DataUrlToBytes(cleanSrc);
      if (!parsed) {
        cache.set(cleanSrc, null);
        return null;
      }
      bytes = parsed.bytes;
      mime = parsed.mime;
    } else if (
      /^https?:\/\//i.test(cleanSrc) ||
      (typeof window !== 'undefined' && cleanSrc.startsWith('/'))
    ) {
      const res = await fetchAuthorizedMediaResponse(cleanSrc);
      if (!res.ok) {
        cache.set(cleanSrc, null);
        return null;
      }
      mime = (res.headers.get('content-type') || '').toLowerCase();
      bytes = new Uint8Array(await res.arrayBuffer());
    }

    if (!bytes || bytes.byteLength === 0) {
      cache.set(cleanSrc, null);
      return null;
    }

    const isPng =
      mime.includes('png') ||
      (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47);
    const isJpg =
      mime.includes('jpeg') ||
      mime.includes('jpg') ||
      (bytes[0] === 0xff && bytes[1] === 0xd8);
    const isWebp =
      mime.includes('webp') ||
      (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46);

    if (isWebp && typeof document !== 'undefined' && typeof Blob !== 'undefined') {
      try {
        const ab = new ArrayBuffer(bytes.byteLength);
        new Uint8Array(ab).set(bytes);
        const blobUrl = URL.createObjectURL(new Blob([ab], { type: 'image/webp' }));
        try {
          const pngBytes = await new Promise<Uint8Array | null>((resolve) => {
            const img = new Image();
            img.onload = () => {
              const canvas = document.createElement('canvas');
              canvas.width = img.naturalWidth || img.width || 1;
              canvas.height = img.naturalHeight || img.height || 1;
              const ctx = canvas.getContext('2d');
              if (!ctx) {
                resolve(null);
                return;
              }
              ctx.drawImage(img, 0, 0);
              canvas.toBlob((outBlob) => {
                if (!outBlob) {
                  resolve(null);
                  return;
                }
                void outBlob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)));
              }, 'image/png');
            };
            img.onerror = () => resolve(null);
            img.src = blobUrl;
          });
          if (pngBytes && pngBytes.byteLength > 0) {
            bytes = pngBytes;
          }
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      } catch {
        // fallback normal debajo
      }
    }

    let embedded: PDFImage | null = null;
    if (isPng) {
      embedded = await pdfDoc.embedPng(bytes);
    } else if (isJpg) {
      embedded = await pdfDoc.embedJpg(bytes);
    } else {
      embedded = await pdfDoc
        .embedPng(bytes)
        .catch(() => pdfDoc.embedJpg(bytes))
        .catch(() => null);
    }
    cache.set(cleanSrc, embedded);
    return embedded;
  } catch {
    cache.set(cleanSrc, null);
    return null;
  }
}

function wrapTextLinesForPdf(
  text: string,
  font: PDFFont,
  fontSizePt: number,
  maxWidthPt: number,
): string[] {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];
  const safeMaxW = Math.max(24, maxWidthPt);

  for (const para of paragraphs) {
    if (!para.trim()) {
      lines.push('');
      continue;
    }
    const words = para.split(/\s+/);
    let currentLine = '';
    for (const word of words) {
      const candidate = currentLine ? `${currentLine} ${word}` : word;
      let width = 0;
      try {
        width = font.widthOfTextAtSize(candidate, fontSizePt);
      } catch {
        width = candidate.length * fontSizePt * 0.52;
      }
      if (width <= safeMaxW || !currentLine) {
        currentLine = candidate;
      } else {
        lines.push(currentLine);
        currentLine = word;
      }
    }
    if (currentLine) {
      lines.push(currentLine);
    }
  }
  return lines;
}

function sanitizePdfDrawableText(raw: string): string {
  // WinAnsi encoding in StandardFonts supports Latin-1 + common punctuation cleanly.
  return raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/[^\x09\x0A\x20-\xFF]/g, ' ');
}

/**
 * Genera un PDF binario real (.pdf) multipágina mediante `pdf-lib` respetando
 * dimensiones exactas de cada página, tipografías, firmas, sellos, QR y marca de agua de muestra.
 */
export async function buildRealPdfBytes(input: {
  snapshot: RenderedDocumentSnapshot;
  folio: string;
  documentNumber?: string;
  verificationCode: string;
  title: string;
  isSampleWatermark?: boolean;
}): Promise<Uint8Array> {
  const { templateConfig, resolvedVariables, assets } = input.snapshot;
  const pages = normalizeTemplatePages(templateConfig);
  const assetMap = new Map(assets.map((a) => [a.resourceId, a]));

  const [{ PDFDocument, StandardFonts, degrees, rgb }, qrDataUrl] = await Promise.all([
    import('pdf-lib'),
    generateQrDataUrlForDocument(
      input.folio,
      input.verificationCode,
      input.documentNumber,
    ).catch(() => ''),
  ]);

  const primaryIdLabel =
    [input.folio, input.documentNumber].filter(Boolean).join(' · ') || 'SIN-ID';
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(`${input.title} — ${primaryIdLabel}`);
  pdfDoc.setAuthor(input.snapshot.issuerEntityName || 'Ducanado Republicano Samaritano Soberano de Unifexia');
  pdfDoc.setCreator('Portal Institucional Oficial de Unifexia');

  const fontCache: Record<string, PDFFont> = {
    Times_normal: await pdfDoc.embedFont(StandardFonts.TimesRoman),
    Times_bold: await pdfDoc.embedFont(StandardFonts.TimesRomanBold),
    Times_italic: await pdfDoc.embedFont(StandardFonts.TimesRomanItalic),
    Times_bolditalic: await pdfDoc.embedFont(StandardFonts.TimesRomanBoldItalic),
    Helvetica_normal: await pdfDoc.embedFont(StandardFonts.Helvetica),
    Helvetica_bold: await pdfDoc.embedFont(StandardFonts.HelveticaBold),
    Helvetica_italic: await pdfDoc.embedFont(StandardFonts.HelveticaOblique),
    Helvetica_bolditalic: await pdfDoc.embedFont(StandardFonts.HelveticaBoldOblique),
    Courier_normal: await pdfDoc.embedFont(StandardFonts.Courier),
    Courier_bold: await pdfDoc.embedFont(StandardFonts.CourierBold),
    Courier_italic: await pdfDoc.embedFont(StandardFonts.CourierOblique),
    Courier_bolditalic: await pdfDoc.embedFont(StandardFonts.CourierBoldOblique),
  };

  const imageCache = new Map<string, PDFImage | null>();
  const qrEmbedded = qrDataUrl
    ? await embedImageIntoPdfDoc(pdfDoc, qrDataUrl, imageCache)
    : null;

  for (const pageSpec of pages) {
    const pageWidthPt = Math.max(100, pageSpec.widthMm * MM_TO_PT);
    const pageHeightPt = Math.max(100, pageSpec.heightMm * MM_TO_PT);
    const pdfPage = pdfDoc.addPage([pageWidthPt, pageHeightPt]);

    const [bgR, bgG, bgB] = parseHexColorToRgb(pageSpec.backgroundColor || '#fcfbf9');
    pdfPage.drawRectangle({
      x: 0,
      y: 0,
      width: pageWidthPt,
      height: pageHeightPt,
      color: rgb(bgR, bgG, bgB),
    });

    if (pageSpec.backgroundUrl) {
      const bgImg = await embedImageIntoPdfDoc(pdfDoc, pageSpec.backgroundUrl, imageCache);
      if (bgImg) {
        const fit = pageSpec.backgroundFit || 'cover';
        if (fit === 'fill') {
          pdfPage.drawImage(bgImg, { x: 0, y: 0, width: pageWidthPt, height: pageHeightPt });
        } else {
          const imgRatio = bgImg.width / Math.max(1, bgImg.height);
          const pageRatio = pageWidthPt / pageHeightPt;
          let drawW = pageWidthPt;
          let drawH = pageHeightPt;
          if (fit === 'contain') {
            if (imgRatio > pageRatio) {
              drawH = pageWidthPt / imgRatio;
            } else {
              drawW = pageHeightPt * imgRatio;
            }
          } else {
            if (imgRatio > pageRatio) {
              drawW = pageHeightPt * imgRatio;
            } else {
              drawH = pageWidthPt / imgRatio;
            }
          }
          pdfPage.drawImage(bgImg, {
            x: (pageWidthPt - drawW) / 2,
            y: (pageHeightPt - drawH) / 2,
            width: drawW,
            height: drawH,
          });
        }
      }
    }

    const sortedElements = [...pageSpec.elements].sort(
      (a, b) => (a.zIndex ?? 1) - (b.zIndex ?? 1),
    );

    for (const el of sortedElements) {
      const boxX = (el.x / 100) * pageWidthPt;
      const boxW = Math.max(10, (el.width / 100) * pageWidthPt);
      const boxH = Math.max(10, (el.height / 100) * pageHeightPt);
      const boxTopY = pageHeightPt - (el.y / 100) * pageHeightPt;
      const boxBottomY = boxTopY - boxH;

      if (el.kind === 'text' || el.kind === 'variable') {
        const rawText = el.content || el.variableToken || '';
        const interpolated = sanitizePdfDrawableText(
          interpolateTemplateText(rawText, resolvedVariables),
        );
        const fontOption = resolveFontOption(el.fontFamily);
        const isBold = el.fontWeight === 'bold' || el.fontWeight === 'semibold';
        const isItalic = el.fontStyle === 'italic';
        const variantKey =
          isBold && isItalic
            ? 'bolditalic'
            : isBold
              ? 'bold'
              : isItalic
                ? 'italic'
                : 'normal';
        const font =
          fontCache[`${fontOption.pdfStandardBase}_${variantKey}`] ||
          fontCache.Times_normal;

        // Scale font size slightly relative to A4 width (210mm) so credencial / certificado match preview
        const fontSizePt = Math.max(6, Math.min(72, (el.fontSize || 13) * 0.78));
        const lineHeightMultiplier = el.lineHeight || 1.35;
        const lineStepPt = fontSizePt * lineHeightMultiplier;
        const [r, g, b] = parseHexColorToRgb(el.color || '#1a1816');
        const textColor = rgb(r, g, b);

        const wrapped = wrapTextLinesForPdf(interpolated, font, fontSizePt, boxW);
        let cursorY = boxTopY - fontSizePt;

        for (const line of wrapped) {
          if (cursorY < boxBottomY - fontSizePt * 0.35) break;
          if (line.length > 0) {
            let lineWidthPt = 0;
            try {
              lineWidthPt = font.widthOfTextAtSize(line, fontSizePt);
            } catch {
              lineWidthPt = line.length * fontSizePt * 0.5;
            }
            const drawX =
              el.align === 'center'
                ? boxX + Math.max(0, (boxW - lineWidthPt) / 2)
                : el.align === 'right'
                  ? boxX + Math.max(0, boxW - lineWidthPt)
                  : boxX;

            pdfPage.drawText(line, {
              x: drawX,
              y: cursorY,
              size: fontSizePt,
              font,
              color: textColor,
            });

            if (el.textDecoration === 'underline') {
              pdfPage.drawLine({
                start: { x: drawX, y: cursorY - 1.5 },
                end: { x: drawX + lineWidthPt, y: cursorY - 1.5 },
                thickness: Math.max(0.6, fontSizePt * 0.06),
                color: textColor,
              });
            }
          }
          cursorY -= lineStepPt;
        }
      } else if (el.kind === 'image' && el.imageUrl) {
        const img = await embedImageIntoPdfDoc(pdfDoc, el.imageUrl, imageCache);
        if (img) {
          const ratio = Math.min(boxW / Math.max(1, img.width), boxH / Math.max(1, img.height));
          const drawW = img.width * ratio;
          const drawH = img.height * ratio;
          pdfPage.drawImage(img, {
            x: boxX + (boxW - drawW) / 2,
            y: boxBottomY + (boxH - drawH) / 2,
            width: drawW,
            height: drawH,
          });
        }
      } else if (el.kind === 'signature' || el.kind === 'seal') {
        const asset = el.resourceId ? assetMap.get(el.resourceId) : undefined;
        if (asset?.imageUrl) {
          const img = await embedImageIntoPdfDoc(pdfDoc, asset.imageUrl, imageCache);
          if (img) {
            const ratio = Math.min(
              boxW / Math.max(1, img.width),
              boxH / Math.max(1, img.height),
            );
            const drawW = img.width * ratio;
            const drawH = img.height * ratio;
            pdfPage.drawImage(img, {
              x: boxX + (boxW - drawW) / 2,
              y: boxBottomY + (boxH - drawH) / 2,
              width: drawW,
              height: drawH,
            });
          }
        }
      } else if (el.kind === 'qr' && qrEmbedded) {
        const side = Math.min(boxW, boxH);
        pdfPage.drawImage(qrEmbedded, {
          x: boxX + (boxW - side) / 2,
          y: boxBottomY + (boxH - side) / 2,
          width: side,
          height: side,
        });
      }
    }

    if (input.isSampleWatermark) {
      const wmText = 'MUESTRA - SIN VALIDEZ OFICIAL';
      const wmFont = fontCache.Helvetica_bold;
      const wmSize = Math.max(12, Math.min(34, pageWidthPt * 0.055));
      pdfPage.drawText(wmText, {
        x: pageWidthPt * 0.14,
        y: pageHeightPt * 0.36,
        size: wmSize,
        font: wmFont,
        color: rgb(0.65, 0.12, 0.12),
        opacity: 0.22,
        rotate: degrees(32),
      });
    }
  }

  return pdfDoc.save();
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Genera una versión HTML autocontenida y multipágina como respaldo de impresión.
 */
export async function buildPrintableSnapshotHtml(input: {
  snapshot: RenderedDocumentSnapshot;
  folio: string;
  documentNumber?: string;
  verificationCode: string;
  title: string;
  isSampleWatermark?: boolean;
}): Promise<string> {
  const { templateConfig, resolvedVariables, assets } = input.snapshot;
  const pages = normalizeTemplatePages(templateConfig);
  const qrDataUrl = await generateQrDataUrlForDocument(
    input.folio,
    input.verificationCode,
    input.documentNumber,
  ).catch(() => '');
  const assetMap = new Map(assets.map((a) => [a.resourceId, a]));
  const primaryIdSummary = [
    input.folio ? `Folio ${input.folio}` : '',
    input.documentNumber ? `N.° ${input.documentNumber}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const sheetsHtml = pages
    .map((pageSpec) => {
      const scale = 3.78; // ~96dpi CSS px per mm
      const widthPx = Math.round(pageSpec.widthMm * scale);
      const heightPx = Math.round(pageSpec.heightMm * scale);
      const sorted = [...pageSpec.elements].sort(
        (a, b) => (a.zIndex ?? 1) - (b.zIndex ?? 1),
      );

      const elementsHtml = sorted
        .map((el: DocumentTemplateElement) => {
          const style = `position:absolute;left:${el.x}%;top:${el.y}%;width:${el.width}%;height:${el.height}%;z-index:${
            el.zIndex ?? 1
          };`;
          if (el.kind === 'text' || el.kind === 'variable') {
            const rawText = el.content || el.variableToken || '';
            const interpolated = interpolateTemplateText(rawText, resolvedVariables);
            const fontOpt = resolveFontOption(el.fontFamily);
            const fontWeight =
              el.fontWeight === 'bold'
                ? '700'
                : el.fontWeight === 'semibold'
                  ? '600'
                  : '400';
            const fontStyle = el.fontStyle === 'italic' ? 'italic' : 'normal';
            const textDecoration =
              el.textDecoration === 'underline' ? 'underline' : 'none';
            const letterSpacing = el.letterSpacing ? `${el.letterSpacing}px` : 'normal';
            return `<div style="${style}font-family:${fontOpt.cssFamily};font-size:${
              el.fontSize || 13
            }px;font-weight:${fontWeight};font-style:${fontStyle};text-decoration:${textDecoration};letter-spacing:${letterSpacing};color:${
              el.color || '#1a1816'
            };text-align:${el.align || 'left'};white-space:pre-line;line-height:${
              el.lineHeight || 1.4
            };overflow:hidden;">${escapeHtml(interpolated)}</div>`;
          }
          if (el.kind === 'image' && el.imageUrl) {
            return `<div style="${style}display:flex;align-items:center;justify-content:center;"><img src="${escapeHtml(
              el.imageUrl,
            )}" alt="${escapeHtml(el.label)}" style="max-width:100%;max-height:100%;object-fit:contain;" /></div>`;
          }
          if (el.kind === 'signature' || el.kind === 'seal') {
            const asset = el.resourceId ? assetMap.get(el.resourceId) : undefined;
            if (!asset?.imageUrl) {
              return `<div style="${style}border:1px dashed #cbd5e1;display:flex;align-items:center;justify-content:center;font-size:10px;color:#64748b;">${escapeHtml(
                el.label,
              )}</div>`;
            }
            return `<div style="${style}display:flex;align-items:center;justify-content:center;"><img src="${escapeHtml(
              asset.imageUrl,
            )}" alt="${escapeHtml(asset.label)}" style="max-width:100%;max-height:100%;object-fit:contain;" /></div>`;
          }
          if (el.kind === 'qr' && qrDataUrl) {
            return `<div style="${style}display:flex;flex-direction:column;align-items:center;justify-content:center;"><img src="${qrDataUrl}" alt="QR Verificación" style="max-width:100%;max-height:100%;object-fit:contain;" /></div>`;
          }
          return '';
        })
        .join('\n');

      const watermarkHtml = input.isSampleWatermark
        ? `<div style="position:absolute;inset:0;pointer-events:none;display:flex;align-items:center;justify-content:center;overflow:hidden;z-index:40;">
            <div style="transform:rotate(-32deg);font-family:system-ui,sans-serif;font-size:36px;font-weight:700;letter-spacing:0.14em;color:rgba(153,27,27,0.18);border:4px solid rgba(153,27,27,0.18);padding:12px 28px;text-align:center;white-space:nowrap;">
              MUESTRA · SIN VALIDEZ OFICIAL
            </div>
          </div>`
        : '';

      const bgFit = pageSpec.backgroundFit || 'cover';
      const bgImg = pageSpec.backgroundUrl
        ? `background-image:url('${escapeHtml(pageSpec.backgroundUrl)}');background-size:${
            bgFit === 'fill' ? '100% 100%' : bgFit
          };background-position:center;background-repeat:no-repeat;`
        : '';

      return `<div class="sheet" style="width:${widthPx}px;height:${heightPx}px;background-color:${
        pageSpec.backgroundColor || '#fcfbf9'
      };${bgImg}">
        ${elementsHtml}
        ${watermarkHtml}
      </div>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(input.title)} — ${escapeHtml(primaryIdSummary || input.verificationCode)}</title>
<style>
  @page { margin: 0; }
  body { margin: 0; padding: 24px; background: #e2e8f0; font-family: system-ui, sans-serif; display: flex; flex-direction: column; align-items: center; gap: 20px; }
  .sheet { position: relative; box-shadow: 0 10px 30px rgba(0,0,0,0.15); overflow: hidden; page-break-after: always; }
  .print-bar { display: flex; gap: 12px; align-items: center; }
  @media print {
    body { padding: 0; background: #ffffff; gap: 0; }
    .print-bar { display: none; }
    .sheet { box-shadow: none; }
  }
</style>
</head>
<body>
  <div class="print-bar">
    <button onclick="window.print()" style="padding:10px 18px;background:#0c2340;color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:13px;font-weight:600;">
      Imprimir / Guardar PDF
    </button>
    <span style="font-size:12px;color:#334155;">${escapeHtml(input.title)}${
      primaryIdSummary ? ` · ${escapeHtml(primaryIdSummary)}` : ''
    }</span>
  </div>
  ${sheetsHtml}
</body>
</html>`;
}

export function triggerBlobDownload(
  content: Blob | Uint8Array | string,
  fileName: string,
  mimeType: string,
): void {
  let blob: Blob;
  if (content instanceof Blob) {
    blob = content;
  } else if (content instanceof Uint8Array) {
    const copy = new Uint8Array(content.byteLength);
    copy.set(content);
    blob = new Blob([copy.buffer], { type: mimeType });
  } else {
    blob = new Blob([content], { type: mimeType });
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}
