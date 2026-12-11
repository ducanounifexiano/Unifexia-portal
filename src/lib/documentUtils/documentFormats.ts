import type {
  DocumentDateConfig,
  DocumentDateFormatPreset,
  DocumentFolioConfig,
  DocumentIdentificationMode,
  DocumentNumberConfig,
  DocumentNumberResetPolicy,
  DocumentValidityConfig,
  DocumentValidityMode,
} from '../../types/portal';

export interface IsoDateParts {
  year: number;
  month: number; // 1..12
  day: number; // 1..31
}

export const DOCUMENT_IDENTIFICATION_MODE_LABELS: Record<
  DocumentIdentificationMode,
  string
> = {
  folio_only: 'Solo folio oficial',
  document_number_only: 'Solo número de documento',
  both: 'Folio oficial y número de documento',
};

export const DOCUMENT_NUMBER_RESET_LABELS: Record<
  DocumentNumberResetPolicy,
  string
> = {
  never: 'Nunca (consecutivo continuo)',
  annual: 'Reinicio anual',
  monthly: 'Reinicio mensual',
};

export const DOCUMENT_VALIDITY_MODE_LABELS: Record<DocumentValidityMode, string> = {
  indefinite: 'Vigencia indefinida',
  days: 'Plazo por días',
  months: 'Plazo por meses',
  years: 'Plazo por años',
  specific_date: 'Vencimiento en fecha determinada',
};

export const DEFAULT_INSTITUTIONAL_TIMEZONE = 'America/Mexico_City';

export const INSTITUTIONAL_TIMEZONE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'America/Mexico_City', label: 'Ciudad de México / Centro (America/Mexico_City)' },
  { value: 'America/Bogota', label: 'Bogotá / Lima / Quito (America/Bogota)' },
  { value: 'America/Santiago', label: 'Santiago (America/Santiago)' },
  { value: 'America/Argentina/Buenos_Aires', label: 'Buenos Aires (America/Argentina/Buenos_Aires)' },
  { value: 'Europe/Madrid', label: 'Madrid (Europe/Madrid)' },
  { value: 'UTC', label: 'Tiempo Universal Coordinado (UTC)' },
];

export interface DatePresetOption {
  preset: DocumentDateFormatPreset;
  label: string;
  pattern: string;
  example: string;
}

export const DOCUMENT_DATE_PRESETS: DatePresetOption[] = [
  {
    preset: 'iso',
    label: 'Estándar ISO',
    pattern: 'YYYY-MM-DD',
    example: '2000-12-03',
  },
  {
    preset: 'mdy_slash',
    label: 'Mes/Día/Año',
    pattern: 'MM/DD/YYYY',
    example: '12/03/2000',
  },
  {
    preset: 'dmy_slash',
    label: 'Día/Mes/Año',
    pattern: 'DD/MM/YYYY',
    example: '03/12/2000',
  },
  {
    preset: 'spanish_long',
    label: 'Extenso en español',
    pattern: 'D [de] MMMM [de] YYYY',
    example: '3 de diciembre de 2000',
  },
  {
    preset: 'spanish_long_year',
    label: 'Extenso ceremonial',
    pattern: 'D [de] MMMM [del año] YYYY',
    example: '3 de diciembre del año 2000',
  },
  {
    preset: 'custom',
    label: 'Personalizado',
    pattern: 'D [de] MMMM [de] YYYY',
    example: 'Editable manualmente',
  },
];

const SPANISH_MONTHS_LONG = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
] as const;

const SPANISH_MONTHS_SHORT = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
] as const;

export function normalizeIdentificationMode(
  mode?: string | null,
): DocumentIdentificationMode {
  if (mode === 'document_number_only' || mode === 'both' || mode === 'folio_only') {
    return mode;
  }
  return 'folio_only';
}

export function serviceUsesFolio(mode?: DocumentIdentificationMode | string | null): boolean {
  const normalized = normalizeIdentificationMode(mode);
  return normalized === 'folio_only' || normalized === 'both';
}

export function serviceUsesDocumentNumber(
  mode?: DocumentIdentificationMode | string | null,
): boolean {
  const normalized = normalizeIdentificationMode(mode);
  return normalized === 'document_number_only' || normalized === 'both';
}

export function createDefaultDocumentFolioConfig(
  prefix = 'UNX-DOC',
): DocumentFolioConfig {
  return {
    prefix: (prefix || 'UNX-DOC').trim().toUpperCase() || 'UNX-DOC',
    additionalText: '',
    includeYear: true,
    separator: '-',
    pattern: '{PREFIX}-{YYYY}-{SEQ}',
    nextConsecutive: 1,
    padding: 4,
    annualReset: true,
    lastResetYear: new Date().getFullYear(),
    allowManualOverride: false,
  };
}

export function buildFolioPatternFromParts(parts: {
  additionalText?: string;
  includeYear?: boolean;
  separator?: string;
}): string {
  const sep = typeof parts.separator === 'string' ? parts.separator : '-';
  const hasText = Boolean(parts.additionalText && parts.additionalText.trim());
  const includeYear = parts.includeYear !== false;
  const segments = ['{PREFIX}'];
  if (hasText) {
    segments.push('{TEXT}');
  }
  if (includeYear) {
    segments.push('{YYYY}');
  }
  segments.push('{SEQ}');
  return segments.join(sep);
}

export function formatServerOrPreviewFolio(
  config: Partial<DocumentFolioConfig> | undefined,
  sequenceNumber?: number,
  year?: number,
): string {
  const cleanPrefix =
    (config?.prefix || 'UNX-DOC')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '-') || 'UNX-DOC';
  const cleanExtra = (config?.additionalText || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '-');
  const padWidth = Math.min(10, Math.max(2, Math.floor(Number(config?.padding || 4))));
  const seqNum = Math.max(
    1,
    Math.floor(Number(sequenceNumber ?? config?.nextConsecutive ?? 1)),
  );
  const seqStr = String(seqNum).padStart(padWidth, '0');
  const effectiveYear = Math.floor(Number(year || new Date().getFullYear()));
  const yyyy = String(effectiveYear);
  const yy = yyyy.slice(-2);

  let pattern = (config?.pattern || '').trim();
  if (!pattern) {
    pattern = buildFolioPatternFromParts({
      additionalText: cleanExtra,
      includeYear: config?.includeYear !== false,
      separator: config?.separator ?? '-',
    });
  }

  let raw = pattern
    .replace(/\{PREFIX\}/gi, cleanPrefix)
    .replace(/\{TEXT\}/gi, cleanExtra)
    .replace(/\{YYYY\}/gi, yyyy)
    .replace(/\{YY\}/gi, yy)
    .replace(/\{SEQ\}/gi, seqStr)
    .replace(/\{NNN\}/gi, seqStr);

  raw = raw
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);

  return raw || `${cleanPrefix}-${yyyy}-${seqStr}`;
}

export function createDefaultDocumentNumberConfig(
  prefix = 'U',
): DocumentNumberConfig {
  const cleanPrefix =
    (prefix || 'U')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '')
      .slice(0, 16) || 'U';
  return {
    prefix: cleanPrefix,
    additionalText: '',
    separator: ' ',
    digitLength: 7,
    nextConsecutive: 1,
    resetPolicy: 'never',
    pattern: '{PREFIX}{SEP}{SEQ}',
    allowManualOverride: false,
  };
}

export function normalizeDocumentNumberConfig(
  raw?: Partial<DocumentNumberConfig> | null,
  fallbackPrefix = 'U',
): DocumentNumberConfig {
  const base = createDefaultDocumentNumberConfig(fallbackPrefix);
  const prefix =
    typeof raw?.prefix === 'string' && raw.prefix.trim()
      ? raw.prefix.trim().toUpperCase().slice(0, 24)
      : base.prefix;
  const additionalText =
    typeof raw?.additionalText === 'string'
      ? raw.additionalText.trim().toUpperCase().slice(0, 24)
      : '';
  const separator =
    typeof raw?.separator === 'string' ? raw.separator.slice(0, 4) : base.separator;
  const digitLength = Math.min(
    12,
    Math.max(1, Math.floor(Number(raw?.digitLength || base.digitLength))),
  );
  const nextConsecutive = Math.max(
    1,
    Math.floor(Number(raw?.nextConsecutive || base.nextConsecutive)),
  );
  const resetPolicy: DocumentNumberResetPolicy =
    raw?.resetPolicy === 'annual' ||
    raw?.resetPolicy === 'monthly' ||
    raw?.resetPolicy === 'never'
      ? raw.resetPolicy
      : 'never';
  const pattern =
    typeof raw?.pattern === 'string' && raw.pattern.trim()
      ? raw.pattern.trim().slice(0, 64)
      : additionalText
        ? '{PREFIX}{SEP}{TEXT}{SEP}{SEQ}'
        : '{PREFIX}{SEP}{SEQ}';
  return {
    prefix,
    additionalText,
    separator,
    digitLength,
    nextConsecutive,
    resetPolicy,
    pattern,
    allowManualOverride: raw?.allowManualOverride === true,
  };
}

export function buildDocumentNumberPatternFromParts(parts: {
  additionalText?: string;
  includeYear?: boolean;
}): string {
  const hasText = Boolean(parts.additionalText && parts.additionalText.trim());
  const segments = ['{PREFIX}'];
  if (hasText) {
    segments.push('{TEXT}');
  }
  if (parts.includeYear) {
    segments.push('{YYYY}');
  }
  segments.push('{SEQ}');
  return segments.join('{SEP}');
}

export function formatDocumentNumberFromConfig(
  config: Partial<DocumentNumberConfig> | undefined,
  sequenceNumber?: number,
  dateParts?: { year?: number; month?: number },
): string {
  const cfg = normalizeDocumentNumberConfig(config);
  const seqNum = Math.max(
    1,
    Math.floor(Number(sequenceNumber ?? cfg.nextConsecutive ?? 1)),
  );
  const seqStr = String(seqNum).padStart(cfg.digitLength, '0');
  const nowYear = dateParts?.year || new Date().getFullYear();
  const nowMonth = dateParts?.month || new Date().getMonth() + 1;
  const yyyy = String(nowYear);
  const yy = yyyy.slice(-2);
  const mm = String(nowMonth).padStart(2, '0');

  let formatted = (cfg.pattern || '{PREFIX}{SEP}{SEQ}')
    .replace(/\{PREFIX\}/gi, cfg.prefix)
    .replace(/\{TEXT\}/gi, cfg.additionalText || '')
    .replace(/\{SEP\}/gi, cfg.separator)
    .replace(/\{YYYY\}/gi, yyyy)
    .replace(/\{YY\}/gi, yy)
    .replace(/\{MM\}/gi, mm)
    .replace(/\{SEQ\}/gi, seqStr);

  // Clean duplicated separators if optional {TEXT} was empty
  if (cfg.separator) {
    const escapedSep = cfg.separator.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    formatted = formatted.replace(new RegExp(`(${escapedSep}){2,}`, 'g'), cfg.separator);
    formatted = formatted.replace(new RegExp(`^${escapedSep}|${escapedSep}$`, 'g'), '');
  }

  return formatted.replace(/\s{2,}/g, ' ').trim().slice(0, 64);
}

export function validateDocumentNumberString(raw: string): {
  valid: boolean;
  normalized: string;
  reason?: string;
} {
  const collapsed = (raw || '').replace(/\s+/g, ' ').trim();
  if (collapsed.length < 2 || collapsed.length > 64) {
    return {
      valid: false,
      normalized: collapsed,
      reason: 'El número de documento debe tener entre 2 y 64 caracteres.',
    };
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9 _./-]{0,62}[a-zA-Z0-9]$/.test(collapsed)) {
    return {
      valid: false,
      normalized: collapsed,
      reason:
        'El número de documento solo admite letras, números, espacios, guiones (-), puntos (.) o diagonales (/), sin espacios al inicio ni al final.',
    };
  }
  return { valid: true, normalized: collapsed };
}

/**
 * Convierte un número de documento alfanumérico (p. ej. "U 3344478" o "DUC-2026/001")
 * en una clave determinística segura para Firestore (`^[a-zA-Z0-9_-]+$`), sin colisiones
 * entre distintos separadores ni mayúsculas/minúsculas.
 */
export function buildDocumentNumberLookupKey(rawDocumentNumber: string): string {
  const clean = (rawDocumentNumber || '').replace(/\s+/g, ' ').trim().toUpperCase();
  if (!clean) return '';
  let encoded = '';
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (/[A-Z0-9]/.test(ch)) {
      encoded += ch;
    } else if (ch === ' ') {
      encoded += '_';
    } else if (ch === '-') {
      encoded += '-H-';
    } else if (ch === '_') {
      encoded += '-U-';
    } else if (ch === '.') {
      encoded += '-D-';
    } else if (ch === '/') {
      encoded += '-S-';
    }
  }
  return `DOCNUM_${encoded}`.slice(0, 120);
}

export function getDocumentNumberPeriodKey(
  resetPolicy: DocumentNumberResetPolicy,
  year: number,
  month: number,
): string {
  if (resetPolicy === 'annual') {
    return String(year);
  }
  if (resetPolicy === 'monthly') {
    return `${year}-${String(month).padStart(2, '0')}`;
  }
  return 'all';
}

export function createDefaultDateConfig(): DocumentDateConfig {
  return {
    preset: 'spanish_long',
    customPattern: 'D [de] MMMM [de] YYYY',
  };
}

export function normalizeDateConfig(
  raw?: Partial<DocumentDateConfig> | null,
): DocumentDateConfig {
  const preset: DocumentDateFormatPreset =
    raw?.preset === 'iso' ||
    raw?.preset === 'mdy_slash' ||
    raw?.preset === 'dmy_slash' ||
    raw?.preset === 'spanish_long' ||
    raw?.preset === 'spanish_long_year' ||
    raw?.preset === 'custom'
      ? raw.preset
      : 'iso';
  const presetMeta = DOCUMENT_DATE_PRESETS.find((p) => p.preset === preset);
  return {
    preset,
    customPattern:
      preset === 'custom'
        ? (raw?.customPattern || 'D [de] MMMM [de] YYYY').trim()
        : presetMeta?.pattern || 'YYYY-MM-DD',
  };
}

export function daysInCalendarMonth(year: number, month: number): number {
  if (month === 2) {
    const isLeap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return isLeap ? 29 : 28;
  }
  if ([4, 6, 9, 11].includes(month)) return 30;
  return 31;
}

export function parseIsoDateParts(raw: string | undefined | null): IsoDateParts | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || year < 1000 || year > 9999) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  const maxDay = daysInCalendarMonth(year, month);
  if (!Number.isInteger(day) || day < 1 || day > maxDay) return null;
  return { year, month, day };
}

export function formatIsoDatePartsToCanonical(parts: IsoDateParts): string {
  const y = String(parts.year).padStart(4, '0');
  const m = String(parts.month).padStart(2, '0');
  const d = String(parts.day).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isValidIsoDateString(raw: string | undefined | null): boolean {
  if (!raw || typeof raw !== 'string') return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) && parseIsoDateParts(raw.trim()) !== null;
}

type DatePatternSegment =
  | { type: 'literal'; value: string }
  | { type: 'token'; token: 'YYYY' | 'YY' | 'MMMM' | 'MMM' | 'MM' | 'M' | 'DD' | 'D' };

const SUPPORTED_DATE_TOKENS = [
  'YYYY',
  'YY',
  'MMMM',
  'MMM',
  'MM',
  'M',
  'DD',
  'D',
] as const;

export function parseAndValidateDateFormatPattern(pattern: string): {
  valid: boolean;
  segments: DatePatternSegment[];
  reason?: string;
} {
  const trimmed = (pattern || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      segments: [],
      reason: 'El patrón personalizado de fecha no puede estar vacío.',
    };
  }
  if (trimmed.length > 80) {
    return {
      valid: false,
      segments: [],
      reason: 'El patrón personalizado no puede superar 80 caracteres.',
    };
  }

  const segments: DatePatternSegment[] = [];
  let tokenCount = 0;
  let i = 0;

  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (ch === '[') {
      const closeIdx = trimmed.indexOf(']', i + 1);
      if (closeIdx === -1) {
        return {
          valid: false,
          segments: [],
          reason: 'Falta cerrar un corchete "]" en el texto literal del formato de fecha.',
        };
      }
      const literalText = trimmed.slice(i + 1, closeIdx);
      if (literalText.includes('[')) {
        return {
          valid: false,
          segments: [],
          reason: 'No se permiten corchetes anidados "[" dentro de un literal.',
        };
      }
      segments.push({ type: 'literal', value: literalText });
      i = closeIdx + 1;
      continue;
    }

    if (ch === ']') {
      return {
        valid: false,
        segments: [],
        reason: 'Corchete de cierre "]" sin su apertura "[" correspondiente.',
      };
    }

    if (/[A-Za-z]/.test(ch)) {
      const rest = trimmed.slice(i);
      const wordMatch = /^[A-Za-z]+/.exec(rest);
      const word = wordMatch ? wordMatch[0] : ch;
      const matchedToken = SUPPORTED_DATE_TOKENS.find((tok) => tok === word);
      if (!matchedToken) {
        return {
          valid: false,
          segments: [],
          reason: `Token o palabra no reconocida "${word}". Use únicamente YYYY, YY, MMMM, MMM, MM, M, DD, D; el texto literal como "de" debe ir entre corchetes (ejemplo: D [de] MMMM [de] YYYY).`,
        };
      }
      segments.push({ type: 'token', token: matchedToken });
      tokenCount += 1;
      i += word.length;
      continue;
    }

    if (/[\s\-/.,:]/.test(ch) || /[0-9]/.test(ch)) {
      segments.push({ type: 'literal', value: ch });
      i += 1;
      continue;
    }

    return {
      valid: false,
      segments: [],
      reason: `Carácter no admitido "${ch}" fuera de corchetes. Si es texto literal, enciérrelo en [...].`,
    };
  }

  if (tokenCount === 0) {
    return {
      valid: false,
      segments: [],
      reason: 'El formato debe incluir al menos un token de fecha (como DD, MM, MMMM o YYYY).',
    };
  }

  return { valid: true, segments };
}

export function validateDateFormatPattern(pattern: string): {
  valid: boolean;
  reason?: string;
} {
  const res = parseAndValidateDateFormatPattern(pattern);
  return { valid: res.valid, reason: res.reason };
}

export function getPatternForDateConfig(config?: Partial<DocumentDateConfig> | null): string {
  const preset = config?.preset || 'iso';
  if (preset === 'custom') {
    return (config?.customPattern || 'D [de] MMMM [de] YYYY').trim();
  }
  const found = DOCUMENT_DATE_PRESETS.find((p) => p.preset === preset);
  return found?.pattern || 'YYYY-MM-DD';
}

export function formatIsoDateWithConfig(
  rawIsoDate: string | undefined | null,
  dateConfig?: Partial<DocumentDateConfig> | null,
): string {
  const parts = parseIsoDateParts(rawIsoDate);
  if (!parts) {
    return typeof rawIsoDate === 'string' ? rawIsoDate.trim() : '';
  }
  const pattern = getPatternForDateConfig(dateConfig);
  const parsed = parseAndValidateDateFormatPattern(pattern);
  if (!parsed.valid) {
    return formatIsoDatePartsToCanonical(parts);
  }

  const yyyy = String(parts.year).padStart(4, '0');
  const yy = yyyy.slice(-2);
  const mm = String(parts.month).padStart(2, '0');
  const m = String(parts.month);
  const mmmm = SPANISH_MONTHS_LONG[parts.month - 1];
  const mmm = SPANISH_MONTHS_SHORT[parts.month - 1];
  const dd = String(parts.day).padStart(2, '0');
  const d = String(parts.day);

  return parsed.segments
    .map((seg) => {
      if (seg.type === 'literal') return seg.value;
      switch (seg.token) {
        case 'YYYY':
          return yyyy;
        case 'YY':
          return yy;
        case 'MMMM':
          return mmmm;
        case 'MMM':
          return mmm;
        case 'MM':
          return mm;
        case 'M':
          return m;
        case 'DD':
          return dd;
        case 'D':
          return d;
      }
    })
    .join('');
}

export function isValidIanaTimezone(timezone?: string | null): boolean {
  if (!timezone || typeof timezone !== 'string' || !timezone.trim()) return false;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone.trim() }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function getServerTodayIsoInTimezone(
  timezone?: string | null,
  now: Date = new Date(),
): string {
  const tz = isValidIanaTimezone(timezone)
    ? timezone!.trim()
    : DEFAULT_INSTITUTIONAL_TIMEZONE;
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    if (isValidIsoDateString(formatted)) {
      return formatted;
    }
  } catch {
    // fallback UTC
  }
  return now.toISOString().slice(0, 10);
}

export function createDefaultValidityConfig(): DocumentValidityConfig {
  return {
    mode: 'indefinite',
    amount: 1,
    timezone: DEFAULT_INSTITUTIONAL_TIMEZONE,
    indefiniteDisplayMode: 'indefinite_label',
    indefiniteCustomText: 'Vigencia indefinida',
    allowManualOverride: false,
  };
}

export function normalizeDocumentValidityConfig(
  raw?: Partial<DocumentValidityConfig> | null,
): DocumentValidityConfig {
  const mode: DocumentValidityMode =
    raw?.mode === 'indefinite' ||
    raw?.mode === 'days' ||
    raw?.mode === 'months' ||
    raw?.mode === 'years' ||
    raw?.mode === 'specific_date'
      ? raw.mode
      : 'indefinite';
  const indefiniteDisplayMode =
    raw?.indefiniteDisplayMode === 'empty' ||
    raw?.indefiniteDisplayMode === 'indefinite_label' ||
    raw?.indefiniteDisplayMode === 'custom_text'
      ? raw.indefiniteDisplayMode
      : 'indefinite_label';
  const amount =
    mode === 'days' || mode === 'months' || mode === 'years'
      ? Math.max(1, Math.min(36500, Math.floor(Number(raw?.amount || 1))))
      : undefined;
  const timezone = isValidIanaTimezone(raw?.timezone)
    ? raw!.timezone!.trim()
    : DEFAULT_INSTITUTIONAL_TIMEZONE;
  return {
    mode,
    ...(amount !== undefined ? { amount } : {}),
    timezone,
    indefiniteDisplayMode,
    indefiniteCustomText:
      typeof raw?.indefiniteCustomText === 'string'
        ? raw.indefiniteCustomText.trim().slice(0, 120)
        : 'Vigencia indefinida',
    allowManualOverride: raw?.allowManualOverride === true,
  };
}

export function addCalendarDaysToIsoDate(isoDate: string, days: number): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return formatIsoDatePartsToCanonical({
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate(),
  });
}

export function addCalendarMonthsToIsoDate(isoDate: string, months: number): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;
  const totalMonths = parts.year * 12 + (parts.month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = (totalMonths % 12) + 1;
  const clampedDay = Math.min(parts.day, daysInCalendarMonth(targetYear, targetMonth));
  return formatIsoDatePartsToCanonical({
    year: targetYear,
    month: targetMonth,
    day: clampedDay,
  });
}

export function addCalendarYearsToIsoDate(isoDate: string, years: number): string {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;
  const targetYear = parts.year + years;
  const clampedDay = Math.min(parts.day, daysInCalendarMonth(targetYear, parts.month));
  return formatIsoDatePartsToCanonical({
    year: targetYear,
    month: parts.month,
    day: clampedDay,
  });
}

export function computeDocumentExpirationDate(input: {
  startDateISO: string;
  config?: Partial<DocumentValidityConfig> | null;
  specificExpirationDateISO?: string | null;
}): {
  valid: boolean;
  startDateISO: string;
  expiresAtISO: string;
  mode: DocumentValidityMode;
  reason?: string;
} {
  const startParts = parseIsoDateParts(input.startDateISO);
  if (!startParts) {
    return {
      valid: false,
      startDateISO: input.startDateISO,
      expiresAtISO: '',
      mode: 'indefinite',
      reason: 'La fecha de inicio o emisión no tiene un formato calendario válido (YYYY-MM-DD).',
    };
  }
  const canonicalStart = formatIsoDatePartsToCanonical(startParts);
  const cfg = normalizeDocumentValidityConfig(input.config);

  if (cfg.mode === 'indefinite') {
    return {
      valid: true,
      startDateISO: canonicalStart,
      expiresAtISO: '',
      mode: 'indefinite',
    };
  }

  if (cfg.mode === 'days') {
    const amount = Math.max(1, Math.floor(cfg.amount || 1));
    return {
      valid: true,
      startDateISO: canonicalStart,
      expiresAtISO: addCalendarDaysToIsoDate(canonicalStart, amount),
      mode: 'days',
    };
  }

  if (cfg.mode === 'months') {
    const amount = Math.max(1, Math.floor(cfg.amount || 1));
    return {
      valid: true,
      startDateISO: canonicalStart,
      expiresAtISO: addCalendarMonthsToIsoDate(canonicalStart, amount),
      mode: 'months',
    };
  }

  if (cfg.mode === 'years') {
    const amount = Math.max(1, Math.floor(cfg.amount || 1));
    return {
      valid: true,
      startDateISO: canonicalStart,
      expiresAtISO: addCalendarYearsToIsoDate(canonicalStart, amount),
      mode: 'years',
    };
  }

  // specific_date
  const specificRaw = (input.specificExpirationDateISO || '').trim();
  const specificParts = parseIsoDateParts(specificRaw);
  if (!specificParts) {
    return {
      valid: false,
      startDateISO: canonicalStart,
      expiresAtISO: '',
      mode: 'specific_date',
      reason:
        'Este servicio exige indicar una fecha determinada de vencimiento válida (YYYY-MM-DD).',
    };
  }
  const canonicalSpecific = formatIsoDatePartsToCanonical(specificParts);
  if (canonicalSpecific < canonicalStart) {
    return {
      valid: false,
      startDateISO: canonicalStart,
      expiresAtISO: '',
      mode: 'specific_date',
      reason: `La fecha de vencimiento (${canonicalSpecific}) no puede ser anterior a la fecha de emisión (${canonicalStart}).`,
    };
  }
  return {
    valid: true,
    startDateISO: canonicalStart,
    expiresAtISO: canonicalSpecific,
    mode: 'specific_date',
  };
}

export function formatValiditySummary(
  config?: Partial<DocumentValidityConfig> | null,
  expiresAtISO?: string | null,
  dateConfig?: Partial<DocumentDateConfig> | null,
): string {
  const cfg = normalizeDocumentValidityConfig(config);
  if (cfg.mode === 'indefinite') {
    if (cfg.indefiniteDisplayMode === 'custom_text' && cfg.indefiniteCustomText) {
      return cfg.indefiniteCustomText;
    }
    return 'Vigencia indefinida';
  }
  if (cfg.mode === 'days') {
    const n = Math.max(1, cfg.amount || 1);
    return n === 1 ? '1 día' : `${n} días`;
  }
  if (cfg.mode === 'months') {
    const n = Math.max(1, cfg.amount || 1);
    return n === 1 ? '1 mes' : `${n} meses`;
  }
  if (cfg.mode === 'years') {
    const n = Math.max(1, cfg.amount || 1);
    return n === 1 ? '1 año' : `${n} años`;
  }
  if (expiresAtISO && isValidIsoDateString(expiresAtISO)) {
    return `Hasta el ${formatIsoDateWithConfig(expiresAtISO, dateConfig)}`;
  }
  return 'Fecha determinada';
}

export function resolveExpirationVariableDisplay(
  expiresAtISO: string | undefined | null,
  validityConfig?: Partial<DocumentValidityConfig> | null,
  dateConfig?: Partial<DocumentDateConfig> | null,
): string {
  const cleanExp = typeof expiresAtISO === 'string' ? expiresAtISO.trim() : '';
  if (cleanExp && isValidIsoDateString(cleanExp)) {
    return formatIsoDateWithConfig(cleanExp, dateConfig);
  }
  const cfg = normalizeDocumentValidityConfig(validityConfig);
  if (cfg.indefiniteDisplayMode === 'empty') {
    return '';
  }
  if (cfg.indefiniteDisplayMode === 'custom_text') {
    return cfg.indefiniteCustomText || '';
  }
  return 'Vigencia indefinida';
}

export function isDocumentExpiredByDate(
  expiresAtISO: string | undefined | null,
  referenceTodayISO: string,
): boolean {
  if (!expiresAtISO || !isValidIsoDateString(expiresAtISO)) return false;
  if (!isValidIsoDateString(referenceTodayISO)) return false;
  return referenceTodayISO.trim() > expiresAtISO.trim();
}
