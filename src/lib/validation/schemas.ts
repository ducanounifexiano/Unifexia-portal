export const FIELD_LIMITS = {
  idMax: 128,
  usernameMin: 3,
  usernameMax: 40,
  displayNameMax: 120,
  subjectMin: 3,
  subjectMax: 180,
  statementMin: 10,
  statementMax: 4000,
  titleMax: 220,
  summaryMax: 2500,
  articleContentMax: 20000,
  urlMax: 2048,
} as const;

export function isValidEntityId(id: string): boolean {
  return id.length >= 1 && id.length <= FIELD_LIMITS.idMax && /^[a-zA-Z0-9_-]+$/.test(id);
}

export function isValidUsername(username: string): boolean {
  return (
    username.length >= FIELD_LIMITS.usernameMin &&
    username.length <= FIELD_LIMITS.usernameMax &&
    /^[a-zA-Z0-9_.-]+$/.test(username)
  );
}

export function sanitizeText(value: string, maxLength: number): string {
  return value.trim().slice(0, maxLength);
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true;
  if (trimmed.length > FIELD_LIMITS.urlMax) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function generateSafeId(prefix: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'id';
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 12);
  return `${cleanPrefix}_${Date.now()}_${rand}`;
}

export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      return value;
    }
    const cleaned: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
      if (val !== undefined) {
        cleaned[key] = stripUndefinedDeep(val);
      }
    }
    return cleaned as T;
  }
  return value;
}

