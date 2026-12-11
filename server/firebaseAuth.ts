import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextFunction, Request, Response } from 'express';
import {
  getInitialOwnerEmail,
  readAdminSecurityState,
  writeAdminSecurityState,
} from './adminSecurityState.ts';

export interface DecodedIdToken {
  uid: string;
  sub: string;
  aud: string;
  iss: string;
  exp: number;
  iat: number;
  auth_time?: number;
  email?: string;
  email_verified?: boolean;
  firebase?: {
    sign_in_provider?: string;
    identities?: Record<string, unknown>;
  };
  [key: string]: unknown;
}

const GOOGLE_SECURETOKEN_CERTS_URL =
  'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';

let cachedCerts: Record<string, string> = {};
let cachedCertsExpiresAtMs = 0;
let lastCertFetchMs = 0;

async function getGoogleFirebasePublicCerts(forceRefresh = false): Promise<Record<string, string>> {
  const now = Date.now();
  if (!forceRefresh && cachedCertsExpiresAtMs > now && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  if (forceRefresh && now - lastCertFetchMs < 5000 && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }

  lastCertFetchMs = now;
  const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, { method: 'GET' });
  if (!res.ok) {
    if (Object.keys(cachedCerts).length > 0) {
      return cachedCerts;
    }
    throw new Error(`No se pudieron obtener los certificados públicos de Firebase (HTTP ${res.status}).`);
  }

  const cacheControl = res.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;

  const json = (await res.json()) as Record<string, string>;
  cachedCerts = json;
  cachedCertsExpiresAtMs = now + maxAgeSec * 1000;
  return cachedCerts;
}

function decodeBase64UrlJson<T>(segment: string): T {
  const jsonText = Buffer.from(segment, 'base64url').toString('utf-8');
  return JSON.parse(jsonText) as T;
}

export async function verifyFirebaseIdToken(token: string): Promise<DecodedIdToken> {
  const parts = token.split('.');
  if (parts.length !== 3) {
    throw new Error('Formato JWT inválido.');
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) {
    throw new Error('Segmentos JWT incompletos.');
  }

  const header = decodeBase64UrlJson<{ alg?: string; kid?: string }>(headerB64);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' || !header.kid) {
    throw new Error('Algoritmo o identificador de clave JWT no permitido.');
  }

  let certs = await getGoogleFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getGoogleFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error('Certificado público de Firebase no encontrado para el token.');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureBuf = Buffer.from(signatureB64, 'base64url');
  if (!verifier.verify(certPem, signatureBuf)) {
    throw new Error('Firma digital del token de sesión inválida.');
  }

  const payload = decodeBase64UrlJson<Record<string, unknown>>(payloadB64);
  const config = loadFirebaseAppletConfig();
  const nowSec = Math.floor(Date.now() / 1000);

  const exp = typeof payload.exp === 'number' ? payload.exp : 0;
  const iat = typeof payload.iat === 'number' ? payload.iat : 0;
  const authTime = typeof payload.auth_time === 'number' ? payload.auth_time : iat;
  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  const aud = typeof payload.aud === 'string' ? payload.aud : '';
  const iss = typeof payload.iss === 'string' ? payload.iss : '';

  if (!exp || exp <= nowSec) {
    throw new Error('El token de sesión ha expirado.');
  }
  if (!iat || iat > nowSec + 300) {
    throw new Error('Marca temporal iat del token inválida.');
  }
  if (authTime > nowSec + 300) {
    throw new Error('Marca temporal auth_time del token inválida.');
  }
  if (aud !== config.projectId) {
    throw new Error('Audiencia del token no corresponde al proyecto.');
  }
  if (iss !== `https://securetoken.google.com/${config.projectId}`) {
    throw new Error('Emisor del token no corresponde a Firebase Auth.');
  }
  if (!sub || sub.length > 128) {
    throw new Error('Identificador de usuario (sub) inválido.');
  }

  return {
    ...payload,
    uid: sub,
    sub,
    aud,
    iss,
    exp,
    iat,
    auth_time: authTime,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    email_verified: payload.email_verified === true,
    firebase:
      payload.firebase && typeof payload.firebase === 'object'
        ? (payload.firebase as DecodedIdToken['firebase'])
        : undefined,
  };
}

export const ADMIN_MODULE_KEYS = [
  'dashboard',
  'applications',
  'documents',
  'laws',
  'calls',
  'newspaper',
  'communications',
  'documentary_office',
  'authorities',
  'registry',
  'statuses',
  'settings',
] as const;

export const ADMIN_GRANULAR_KEYS = [
  'manageIssuersAndSeals',
  'createIssuingActors',
  'editIssuingActors',
  'registerGraphicSignatures',
  'editGraphicSignatures',
  'registerInstitutionalSeals',
  'editInstitutionalSeals',
  'suspendReactivateIssuingResources',
  'deleteIssuingResources',
  'viewIssuingHistory',
  'manageDocumentServices',
  'issueManualDocuments',
  'approveDocuments',
  'annulDocuments',
  'reissueDocuments',
  'manageCalls',
  'evaluateCalls',
  'publishCallResults',
  'editNewspaperArticles',
  'reviewApproveNewspaper',
  'publishScheduleNewspaper',
  'manageNewspaperCatalog',
  'manageNewspaperFrontpage',
  'editCommunications',
  'reviewApproveCommunications',
  'publishScheduleCommunications',
  'manageCommunicationAudiences',
  'manageCommunicationCatalog',
] as const;

export type ServerAdminModuleKey = (typeof ADMIN_MODULE_KEYS)[number];
export type ServerAdminGranularKey = (typeof ADMIN_GRANULAR_KEYS)[number];
export type ServerAdminCategory =
  | 'none'
  | 'master_admin'
  | 'technical_admin'
  | 'governmental_admin'
  | 'honorific_admin';

export interface FirebaseAppletConfig {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket?: string;
}

export interface ServerAdminAuthorization {
  authorized: boolean;
  isRootAdmin: boolean;
  adminCategory: ServerAdminCategory;
  roleLevel: ServerAdminCategory;
  accountType: 'administrative_institutional' | null;
  displayName: string | null;
  operatorName: string | null;
  operatorEmail: string | null;
  modules: Record<ServerAdminModuleKey, boolean>;
  granularPermissions: Record<ServerAdminGranularKey, boolean>;
  setupLocked: boolean;
  needsInitialSetup: boolean;
  eligibleForInitialSetup: boolean;
}

export interface AuthenticatedRequest extends Request {
  authUser?: DecodedIdToken;
  rawBearerToken?: string;
  adminAuth?: ServerAdminAuthorization;
}

let cachedConfig: FirebaseAppletConfig | null = null;

export function loadFirebaseAppletConfig(): FirebaseAppletConfig {
  if (cachedConfig) {
    return cachedConfig;
  }
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
    path.resolve(currentDir, 'firebase-applet-config.json'),
    path.resolve(currentDir, '../firebase-applet-config.json'),
    path.resolve(currentDir, '../../firebase-applet-config.json'),
  ];
  const configPath = candidates.find((p) => fs.existsSync(p));
  if (configPath) {
    const raw = fs.readFileSync(configPath, 'utf-8');
    cachedConfig = JSON.parse(raw) as FirebaseAppletConfig;
    return cachedConfig;
  }

  const envProjectId =
    process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '';
  if (envProjectId) {
    cachedConfig = {
      projectId: envProjectId,
      appId: process.env.FIREBASE_APP_ID || process.env.VITE_FIREBASE_APP_ID || '',
      apiKey: process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || '',
      authDomain:
        process.env.FIREBASE_AUTH_DOMAIN ||
        process.env.VITE_FIREBASE_AUTH_DOMAIN ||
        `${envProjectId}.firebaseapp.com`,
      firestoreDatabaseId:
        process.env.FIREBASE_DATABASE_ID ||
        process.env.VITE_FIREBASE_DATABASE_ID ||
        '(default)',
      storageBucket:
        process.env.FIREBASE_STORAGE_BUCKET ||
        process.env.VITE_FIREBASE_STORAGE_BUCKET ||
        undefined,
    };
    return cachedConfig;
  }

  throw new Error('No se encontró firebase-applet-config.json en el entorno de ejecución.');
}

export function getFirebaseAdminAuth() {
  return {
    verifyIdToken: verifyFirebaseIdToken,
  };
}

function createModuleMap(defaultValue: boolean): Record<ServerAdminModuleKey, boolean> {
  return {
    dashboard: defaultValue,
    applications: defaultValue,
    documents: defaultValue,
    laws: defaultValue,
    calls: defaultValue,
    newspaper: defaultValue,
    communications: defaultValue,
    documentary_office: defaultValue,
    authorities: defaultValue,
    registry: defaultValue,
    statuses: defaultValue,
    settings: defaultValue,
  };
}

function createGranularMap(
  defaultValue: boolean,
): Record<ServerAdminGranularKey, boolean> {
  return {
    manageIssuersAndSeals: defaultValue,
    createIssuingActors: defaultValue,
    editIssuingActors: defaultValue,
    registerGraphicSignatures: defaultValue,
    editGraphicSignatures: defaultValue,
    registerInstitutionalSeals: defaultValue,
    editInstitutionalSeals: defaultValue,
    suspendReactivateIssuingResources: defaultValue,
    deleteIssuingResources: defaultValue,
    viewIssuingHistory: defaultValue,
    manageDocumentServices: defaultValue,
    issueManualDocuments: defaultValue,
    approveDocuments: defaultValue,
    annulDocuments: defaultValue,
    reissueDocuments: defaultValue,
    manageCalls: defaultValue,
    evaluateCalls: defaultValue,
    publishCallResults: defaultValue,
    editNewspaperArticles: defaultValue,
    reviewApproveNewspaper: defaultValue,
    publishScheduleNewspaper: defaultValue,
    manageNewspaperCatalog: defaultValue,
    manageNewspaperFrontpage: defaultValue,
    editCommunications: defaultValue,
    reviewApproveCommunications: defaultValue,
    publishScheduleCommunications: defaultValue,
    manageCommunicationAudiences: defaultValue,
    manageCommunicationCatalog: defaultValue,
  };
}

export interface FirestoreRestValue {
  booleanValue?: boolean;
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  arrayValue?: { values?: FirestoreRestValue[] };
  mapValue?: { fields?: Record<string, FirestoreRestValue> };
}

export interface FirestoreRestDocument {
  name?: string;
  updateTime?: string;
  fields?: Record<string, FirestoreRestValue>;
}

export function decodeFirestoreValue(val?: FirestoreRestValue): unknown {
  if (!val) return undefined;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('stringValue' in val) return val.stringValue ?? '';
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('arrayValue' in val) {
    return (val.arrayValue?.values || []).map((v) => decodeFirestoreValue(v));
  }
  if ('mapValue' in val) {
    const out: Record<string, unknown> = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

export function encodeFirestoreValue(val: unknown): FirestoreRestValue {
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val)
      ? { integerValue: String(val) }
      : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => encodeFirestoreValue(item)),
      },
    };
  }
  if (val && typeof val === 'object') {
    return {
      mapValue: {
        fields: encodeFirestoreFields(val as Record<string, unknown>),
      },
    };
  }
  return { stringValue: '' };
}

export function encodeFirestoreFields(
  obj: Record<string, unknown>,
): Record<string, FirestoreRestValue> {
  const fields: Record<string, FirestoreRestValue> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = encodeFirestoreValue(v);
    }
  }
  return fields;
}

export function decodeFirestoreDocument(
  docData: FirestoreRestDocument,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const fields = docData.fields || {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}

export function buildFirestoreDatabaseBaseUrl(): string {
  const config = loadFirebaseAppletConfig();
  const databaseId = config.firestoreDatabaseId || '(default)';
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    config.projectId,
  )}/databases/${encodeURIComponent(databaseId)}`;
}

export function buildFirestoreDocResourceName(
  collectionName: string,
  docId: string,
): string {
  const config = loadFirebaseAppletConfig();
  const databaseId = config.firestoreDatabaseId || '(default)';
  return `projects/${config.projectId}/databases/${databaseId}/documents/${collectionName}/${docId}`;
}

export function buildFirestoreDocUrl(collectionName: string, docId: string): string {
  return `${buildFirestoreDatabaseBaseUrl()}/documents/${encodeURIComponent(
    collectionName,
  )}/${encodeURIComponent(docId)}`;
}

export async function fetchFirestoreRestDocWithStatus(
  collectionName: string,
  docId: string,
  rawBearerToken?: string,
): Promise<{ status: number; data: Record<string, unknown> | null }> {
  try {
    const headers: Record<string, string> = {};
    if (rawBearerToken) {
      headers.Authorization = `Bearer ${rawBearerToken}`;
    }
    const res = await fetch(buildFirestoreDocUrl(collectionName, docId), {
      method: 'GET',
      headers,
    });
    if (!res.ok) {
      return { status: res.status, data: null };
    }
    const json = (await res.json()) as FirestoreRestDocument;
    return { status: 200, data: decodeFirestoreDocument(json) };
  } catch {
    return { status: 502, data: null };
  }
}

export async function fetchFirestoreRestDoc(
  collectionName: string,
  docId: string,
  rawBearerToken?: string,
): Promise<Record<string, unknown> | null> {
  const result = await fetchFirestoreRestDocWithStatus(
    collectionName,
    docId,
    rawBearerToken,
  );
  return result.data;
}

export async function checkFirestoreDocExists(
  collectionName: string,
  docId: string,
  rawBearerToken: string,
): Promise<{ exists: boolean; error?: string }> {
  try {
    const res = await fetch(buildFirestoreDocUrl(collectionName, docId), {
      method: 'GET',
      headers: { Authorization: `Bearer ${rawBearerToken}` },
    });
    if (res.status === 404) {
      return { exists: false };
    }
    if (!res.ok) {
      return { exists: false, error: `HTTP ${res.status}` };
    }
    return { exists: true };
  } catch (err) {
    return {
      exists: false,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function runFirestoreEqualityQuery(
  collectionName: string,
  fieldPath: string,
  value: string,
  rawBearerToken: string,
  limit = 1,
): Promise<{ count: number; error?: string }> {
  try {
    const url = `${buildFirestoreDatabaseBaseUrl()}/documents:runQuery`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rawBearerToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op: 'EQUAL',
              value: { stringValue: value },
            },
          },
          limit,
        },
      }),
    });
    if (!res.ok) {
      return { count: 0, error: `HTTP ${res.status}` };
    }
    const rows = (await res.json()) as Array<{ document?: FirestoreRestDocument }>;
    const count = rows.filter((r) => Boolean(r.document)).length;
    return { count };
  } catch (err) {
    return {
      count: 0,
      error: err instanceof Error ? err.message : 'Query error',
    };
  }
}

export async function listCollectionDocsViaRest(
  collectionName: string,
  rawBearerToken: string,
  pageSize = 200,
): Promise<{ ok: true; docs: Array<Record<string, unknown>> } | { ok: false; error: string }> {
  try {
    const url = `${buildFirestoreDatabaseBaseUrl()}/documents/${encodeURIComponent(
      collectionName,
    )}?pageSize=${Math.min(500, Math.max(1, pageSize))}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${rawBearerToken}` },
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const json = (await res.json()) as { documents?: FirestoreRestDocument[] };
    const docs = (json.documents || []).map((docItem) => decodeFirestoreDocument(docItem));
    return { ok: true, docs };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error',
    };
  }
}

export async function runFirestoreQueryDocs(
  collectionName: string,
  fieldPath: string,
  op: 'EQUAL' | 'ARRAY_CONTAINS',
  value: string,
  rawBearerToken: string,
  limit = 100,
): Promise<{ count: number; docs: Array<Record<string, unknown>>; error?: string }> {
  try {
    const url = `${buildFirestoreDatabaseBaseUrl()}/documents:runQuery`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${rawBearerToken}`,
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op,
              value: { stringValue: value },
            },
          },
          limit,
        },
      }),
    });
    if (!res.ok) {
      return { count: 0, docs: [], error: `HTTP ${res.status}` };
    }
    const rows = (await res.json()) as Array<{ document?: FirestoreRestDocument }>;
    const docs = rows
      .filter((r) => Boolean(r.document))
      .map((r) => decodeFirestoreDocument(r.document!));
    return { count: docs.length, docs };
  } catch (err) {
    return {
      count: 0,
      docs: [],
      error: err instanceof Error ? err.message : 'Query error',
    };
  }
}

export async function listAdminsViaRest(
  rawBearerToken: string,
): Promise<{ ok: true; admins: Array<Record<string, unknown>> } | { ok: false; error: string }> {
  const result = await listCollectionDocsViaRest('admins', rawBearerToken, 200);
  if (!result.ok) {
    return result;
  }
  return { ok: true, admins: result.docs };
}

export async function runAtomicCounterIncrement(input: {
  serviceId: string;
  prefix: string;
  initialNextConsecutive: number;
  annualReset: boolean;
  resetPolicy?: 'never' | 'annual' | 'monthly';
  periodKey?: string;
  currentYear: number;
  updatedByUid: string;
  rawBearerToken: string;
  collectionName?: 'documentCounters' | 'documentNumberCounters' | 'institutionalDocCounters';
  idFieldName?: 'serviceId' | 'typeId';
}): Promise<{ ok: true; sequenceNumber: number; year: number } | { ok: false; error: string }> {
  const targetCollection = input.collectionName || 'documentCounters';
  const idField = input.idFieldName || 'serviceId';
  const effectiveResetPolicy: 'never' | 'annual' | 'monthly' =
    input.resetPolicy === 'never' ||
    input.resetPolicy === 'annual' ||
    input.resetPolicy === 'monthly'
      ? input.resetPolicy
      : input.annualReset
        ? 'annual'
        : 'never';
  const effectivePeriodKey =
    typeof input.periodKey === 'string' && input.periodKey.trim()
      ? input.periodKey.trim().slice(0, 24)
      : effectiveResetPolicy === 'annual'
        ? String(input.currentYear)
        : effectiveResetPolicy === 'monthly'
          ? `${input.currentYear}-${String(new Date().getMonth() + 1).padStart(2, '0')}`
          : 'all';
  const baseUrl = buildFirestoreDatabaseBaseUrl();
  const docUrl = buildFirestoreDocUrl(targetCollection, input.serviceId);
  const resourceName = buildFirestoreDocResourceName(targetCollection, input.serviceId);

  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const beginRes = await fetch(`${baseUrl}/documents:beginTransaction`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${input.rawBearerToken}`,
        },
        body: JSON.stringify({ options: { readWrite: {} } }),
      });

      if (!beginRes.ok) {
        return {
          ok: false,
          error: `No se pudo iniciar transacción de folio en Firestore (HTTP ${beginRes.status}).`,
        };
      }

      const beginJson = (await beginRes.json()) as { transaction?: string };
      const transaction = beginJson.transaction;
      if (!transaction) {
        return { ok: false, error: 'Firestore no devolvió identificador de transacción.' };
      }

      const readRes = await fetch(
        `${docUrl}?transaction=${encodeURIComponent(transaction)}`,
        {
          method: 'GET',
          headers: { Authorization: `Bearer ${input.rawBearerToken}` },
        },
      );

      let nextSeq = Math.max(1, Math.floor(input.initialNextConsecutive || 1));
      let docExists = false;
      let updateTime: string | undefined;

      if (readRes.ok) {
        const snapJson = (await readRes.json()) as FirestoreRestDocument;
        docExists = true;
        updateTime = snapJson.updateTime;
        const decoded = decodeFirestoreDocument(snapJson);
        const storedCounter = Number(decoded.counter || 0);
        const storedYear = Number(decoded.year || 0);
        const storedPeriodKey =
          typeof decoded.periodKey === 'string' && decoded.periodKey.trim()
            ? decoded.periodKey.trim()
            : storedYear
              ? String(storedYear)
              : '';
        const shouldResetAnnual =
          effectiveResetPolicy === 'annual' &&
          ((storedPeriodKey && storedPeriodKey !== effectivePeriodKey) ||
            (storedYear > 0 && storedYear !== input.currentYear));
        const shouldResetMonthly =
          effectiveResetPolicy === 'monthly' &&
          storedCounter > 0 &&
          storedPeriodKey !== effectivePeriodKey;

        if (shouldResetAnnual || shouldResetMonthly) {
          nextSeq = 1;
        } else {
          nextSeq = Math.max(storedCounter + 1, Math.floor(input.initialNextConsecutive || 1));
        }
      } else if (readRes.status !== 404) {
        return {
          ok: false,
          error: `No se pudo leer el contador de folios (HTTP ${readRes.status}).`,
        };
      }

      const counterPayload: Record<string, unknown> = {
        [idField]: input.serviceId,
        prefix: input.prefix.slice(0, 48),
        counter: nextSeq,
        year: input.currentYear,
        updatedByUid: input.updatedByUid,
        updatedAtISO: new Date().toISOString(),
      };
      if (targetCollection !== 'institutionalDocCounters') {
        counterPayload.periodKey = effectivePeriodKey;
        counterPayload.resetPolicy = effectiveResetPolicy;
      }
      const fields = encodeFirestoreFields(counterPayload);

      const commitRes = await fetch(`${baseUrl}/documents:commit`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${input.rawBearerToken}`,
        },
        body: JSON.stringify({
          transaction,
          writes: [
            {
              update: {
                name: resourceName,
                fields,
              },
              currentDocument:
                docExists && updateTime
                  ? { updateTime }
                  : docExists
                    ? { exists: true }
                    : { exists: false },
            },
          ],
        }),
      });

      if (commitRes.ok) {
        return { ok: true, sequenceNumber: nextSeq, year: input.currentYear };
      }

      // Conflicto optimista o aborto concurrente -> reintentar
      if (commitRes.status === 409 || commitRes.status === 400) {
        continue;
      }

      const errText = await commitRes.text().catch(() => '');
      return {
        ok: false,
        error: `No se pudo confirmar la secuencia de folio (HTTP ${commitRes.status}${
          errText ? `: ${errText.slice(0, 140)}` : ''
        }).`,
      };
    } catch (err) {
      if (attempt === 3) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : 'Error inesperado al asignar consecutivo de folio.',
        };
      }
    }
  }

  return {
    ok: false,
    error: 'Contención concurrente al asignar folio; intente nuevamente.',
  };
}

export async function isRemoteOrLocalSetupLocked(): Promise<boolean> {
  const local = readAdminSecurityState();
  if (local.setupLocked) {
    return true;
  }

  try {
    const res = await fetch(buildFirestoreDocUrl('systemSetup', 'publicStatus'), {
      method: 'GET',
    });
    if (!res.ok) {
      return false;
    }
    const docData = (await res.json()) as FirestoreRestDocument;
    const locked = docData.fields?.setupLocked?.booleanValue === true;
    if (locked) {
      writeAdminSecurityState({
        ...local,
        setupLocked: true,
      });
    }
    return locked;
  } catch {
    return local.setupLocked;
  }
}

export async function verifyMasterAdminDocsInFirestore(
  uid: string,
  rawBearerToken: string,
): Promise<{ ok: boolean; email?: string }> {
  try {
    const [statusRes, adminRes] = await Promise.all([
      fetch(buildFirestoreDocUrl('systemSetup', 'publicStatus'), {
        method: 'GET',
        headers: { Authorization: `Bearer ${rawBearerToken}` },
      }),
      fetch(buildFirestoreDocUrl('admins', uid), {
        method: 'GET',
        headers: { Authorization: `Bearer ${rawBearerToken}` },
      }),
    ]);

    if (!statusRes.ok || !adminRes.ok) {
      return { ok: false };
    }

    const statusDoc = (await statusRes.json()) as FirestoreRestDocument;
    const adminDoc = (await adminRes.json()) as FirestoreRestDocument;
    const locked = statusDoc.fields?.setupLocked?.booleanValue === true;
    const isActive = adminDoc.fields?.isActive?.booleanValue === true;
    const rawCat =
      adminDoc.fields?.adminCategory?.stringValue ||
      adminDoc.fields?.roleLevel?.stringValue ||
      '';

    if (!locked || !isActive || (rawCat !== 'master_admin' && rawCat !== 'super_admin')) {
      return { ok: false };
    }

    return {
      ok: true,
      email: adminDoc.fields?.email?.stringValue,
    };
  } catch {
    return { ok: false };
  }
}

export function normalizeServerAdminCategory(
  rawCategory?: string,
  rawRoleLevel?: string,
): ServerAdminCategory {
  const candidate = (rawCategory || rawRoleLevel || '').trim();
  if (candidate === 'master_admin' || candidate === 'super_admin') {
    return 'master_admin';
  }
  if (candidate === 'technical_admin') {
    return 'technical_admin';
  }
  if (candidate === 'governmental_admin' || candidate === 'administrator') {
    return 'governmental_admin';
  }
  if (candidate === 'honorific_admin') {
    return 'honorific_admin';
  }
  return 'none';
}

export async function resolveServerAdminAuthorization(
  decoded: DecodedIdToken,
  rawBearerToken: string,
): Promise<ServerAdminAuthorization> {
  const setupLocked = await isRemoteOrLocalSetupLocked();
  const initialOwnerEmail = getInitialOwnerEmail();
  const isInitialOwner =
    Boolean(decoded.email_verified) &&
    Boolean(decoded.email) &&
    decoded.email!.trim().toLowerCase() === initialOwnerEmail;

  const baseDenied = (): ServerAdminAuthorization => ({
    authorized: false,
    isRootAdmin: false,
    adminCategory: 'none',
    roleLevel: 'none',
    accountType: null,
    displayName: null,
    operatorName: null,
    operatorEmail: null,
    modules: createModuleMap(false),
    granularPermissions: createGranularMap(false),
    setupLocked,
    needsInitialSetup: !setupLocked,
    eligibleForInitialSetup: !setupLocked && isInitialOwner,
  });

  if (!decoded.email || !decoded.email_verified) {
    return baseDenied();
  }

  try {
    const response = await fetch(buildFirestoreDocUrl('admins', decoded.uid), {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${rawBearerToken}`,
      },
    });

    if (!response.ok) {
      return baseDenied();
    }

    const docData = (await response.json()) as FirestoreRestDocument;
    const fields = docData.fields || {};
    const isActive = fields.isActive?.booleanValue === true;
    const adminCategory = normalizeServerAdminCategory(
      fields.adminCategory?.stringValue,
      fields.roleLevel?.stringValue,
    );

    if (!isActive || adminCategory === 'none') {
      return baseDenied();
    }

    const displayName = fields.displayName?.stringValue || 'Administración';
    const operatorName = fields.operatorName?.stringValue || null;
    const operatorEmail = fields.operatorEmail?.stringValue || decoded.email;

    if (adminCategory === 'master_admin') {
      return {
        authorized: true,
        isRootAdmin: true,
        adminCategory: 'master_admin',
        roleLevel: 'master_admin',
        accountType: 'administrative_institutional',
        displayName,
        operatorName,
        operatorEmail,
        modules: createModuleMap(true),
        granularPermissions: createGranularMap(true),
        setupLocked: true,
        needsInitialSetup: false,
        eligibleForInitialSetup: false,
      };
    }

    const modulesMap = createModuleMap(false);
    const firestoreModules = fields.modules?.mapValue?.fields || {};
    for (const key of ADMIN_MODULE_KEYS) {
      if (key === 'settings' || key === 'authorities') {
        modulesMap[key] = false;
      } else {
        modulesMap[key] = firestoreModules[key]?.booleanValue === true;
      }
    }

    const granularMap = createGranularMap(false);
    const firestoreGranular = fields.granularPermissions?.mapValue?.fields;
    if (firestoreGranular) {
      const legacyCentroGrant =
        firestoreGranular.manageIssuersAndSeals?.booleanValue === true;
      granularMap.manageIssuersAndSeals =
        modulesMap.documentary_office && legacyCentroGrant;
      granularMap.createIssuingActors =
        modulesMap.documentary_office &&
        (firestoreGranular.createIssuingActors?.booleanValue === undefined
          ? legacyCentroGrant
          : firestoreGranular.createIssuingActors.booleanValue === true);
      granularMap.editIssuingActors =
        modulesMap.documentary_office &&
        (firestoreGranular.editIssuingActors?.booleanValue === undefined
          ? legacyCentroGrant
          : firestoreGranular.editIssuingActors.booleanValue === true);
      granularMap.registerGraphicSignatures =
        modulesMap.documentary_office &&
        (firestoreGranular.registerGraphicSignatures?.booleanValue === undefined
          ? legacyCentroGrant
          : firestoreGranular.registerGraphicSignatures.booleanValue === true);
      granularMap.editGraphicSignatures =
        modulesMap.documentary_office &&
        (firestoreGranular.editGraphicSignatures?.booleanValue === undefined
          ? legacyCentroGrant
          : firestoreGranular.editGraphicSignatures.booleanValue === true);
      granularMap.registerInstitutionalSeals =
        modulesMap.documentary_office &&
        (firestoreGranular.registerInstitutionalSeals?.booleanValue === undefined
          ? legacyCentroGrant
          : firestoreGranular.registerInstitutionalSeals.booleanValue === true);
      granularMap.editInstitutionalSeals =
        modulesMap.documentary_office &&
        (firestoreGranular.editInstitutionalSeals?.booleanValue === undefined
          ? legacyCentroGrant
          : firestoreGranular.editInstitutionalSeals.booleanValue === true);
      granularMap.suspendReactivateIssuingResources =
        modulesMap.documentary_office &&
        (firestoreGranular.suspendReactivateIssuingResources?.booleanValue === undefined
          ? legacyCentroGrant
          : firestoreGranular.suspendReactivateIssuingResources.booleanValue === true);
      granularMap.deleteIssuingResources =
        modulesMap.documentary_office &&
        firestoreGranular.deleteIssuingResources?.booleanValue === true;
      granularMap.viewIssuingHistory =
        modulesMap.documentary_office &&
        (firestoreGranular.viewIssuingHistory?.booleanValue === undefined
          ? legacyCentroGrant
          : firestoreGranular.viewIssuingHistory.booleanValue === true);
      granularMap.manageDocumentServices =
        modulesMap.documents &&
        firestoreGranular.manageDocumentServices?.booleanValue === true;
      granularMap.issueManualDocuments =
        modulesMap.documents &&
        firestoreGranular.issueManualDocuments?.booleanValue === true;
      granularMap.approveDocuments =
        (modulesMap.documents || modulesMap.applications) &&
        firestoreGranular.approveDocuments?.booleanValue === true;
      granularMap.annulDocuments =
        modulesMap.documents &&
        firestoreGranular.annulDocuments?.booleanValue === true;
      granularMap.reissueDocuments =
        modulesMap.documents &&
        firestoreGranular.reissueDocuments?.booleanValue === true;
      granularMap.manageCalls =
        modulesMap.calls && firestoreGranular.manageCalls?.booleanValue === true;
      granularMap.evaluateCalls =
        modulesMap.calls && firestoreGranular.evaluateCalls?.booleanValue === true;
      granularMap.publishCallResults =
        modulesMap.calls &&
        firestoreGranular.publishCallResults?.booleanValue === true;
      // Para permisos nuevos en Periódico y Comunicados: si el campo aún no existe en cuentas previas, heredar módulo activo
      granularMap.editNewspaperArticles =
        modulesMap.newspaper &&
        (firestoreGranular.editNewspaperArticles?.booleanValue === undefined
          ? true
          : firestoreGranular.editNewspaperArticles.booleanValue === true);
      granularMap.reviewApproveNewspaper =
        modulesMap.newspaper &&
        (firestoreGranular.reviewApproveNewspaper?.booleanValue === undefined
          ? true
          : firestoreGranular.reviewApproveNewspaper.booleanValue === true);
      granularMap.publishScheduleNewspaper =
        modulesMap.newspaper &&
        (firestoreGranular.publishScheduleNewspaper?.booleanValue === undefined
          ? true
          : firestoreGranular.publishScheduleNewspaper.booleanValue === true);
      granularMap.manageNewspaperCatalog =
        modulesMap.newspaper &&
        (firestoreGranular.manageNewspaperCatalog?.booleanValue === undefined
          ? true
          : firestoreGranular.manageNewspaperCatalog.booleanValue === true);
      granularMap.manageNewspaperFrontpage =
        modulesMap.newspaper &&
        (firestoreGranular.manageNewspaperFrontpage?.booleanValue === undefined
          ? true
          : firestoreGranular.manageNewspaperFrontpage.booleanValue === true);
      granularMap.editCommunications =
        modulesMap.communications &&
        (firestoreGranular.editCommunications?.booleanValue === undefined
          ? true
          : firestoreGranular.editCommunications.booleanValue === true);
      granularMap.reviewApproveCommunications =
        modulesMap.communications &&
        (firestoreGranular.reviewApproveCommunications?.booleanValue === undefined
          ? true
          : firestoreGranular.reviewApproveCommunications.booleanValue === true);
      granularMap.publishScheduleCommunications =
        modulesMap.communications &&
        (firestoreGranular.publishScheduleCommunications?.booleanValue === undefined
          ? true
          : firestoreGranular.publishScheduleCommunications.booleanValue === true);
      granularMap.manageCommunicationAudiences =
        modulesMap.communications &&
        (firestoreGranular.manageCommunicationAudiences?.booleanValue === undefined
          ? true
          : firestoreGranular.manageCommunicationAudiences.booleanValue === true);
      granularMap.manageCommunicationCatalog =
        modulesMap.communications &&
        (firestoreGranular.manageCommunicationCatalog?.booleanValue === undefined
          ? true
          : firestoreGranular.manageCommunicationCatalog.booleanValue === true);
    } else {
      // Compatibilidad controlada para cuentas existentes previas a granularPermissions:
      granularMap.manageIssuersAndSeals = modulesMap.documentary_office;
      granularMap.createIssuingActors = modulesMap.documentary_office;
      granularMap.editIssuingActors = modulesMap.documentary_office;
      granularMap.registerGraphicSignatures = modulesMap.documentary_office;
      granularMap.editGraphicSignatures = modulesMap.documentary_office;
      granularMap.registerInstitutionalSeals = modulesMap.documentary_office;
      granularMap.editInstitutionalSeals = modulesMap.documentary_office;
      granularMap.suspendReactivateIssuingResources = modulesMap.documentary_office;
      granularMap.deleteIssuingResources = false;
      granularMap.viewIssuingHistory = modulesMap.documentary_office;
      granularMap.manageDocumentServices = modulesMap.documents;
      granularMap.issueManualDocuments = modulesMap.documents || modulesMap.documentary_office;
      granularMap.approveDocuments = modulesMap.documents || modulesMap.applications;
      granularMap.annulDocuments = modulesMap.documents;
      granularMap.reissueDocuments = modulesMap.documents;
      granularMap.manageCalls = modulesMap.calls;
      granularMap.evaluateCalls = modulesMap.calls;
      granularMap.publishCallResults = modulesMap.calls;
      granularMap.editNewspaperArticles = modulesMap.newspaper;
      granularMap.reviewApproveNewspaper = modulesMap.newspaper;
      granularMap.publishScheduleNewspaper = modulesMap.newspaper;
      granularMap.manageNewspaperCatalog = modulesMap.newspaper;
      granularMap.manageNewspaperFrontpage = modulesMap.newspaper;
      granularMap.editCommunications = modulesMap.communications;
      granularMap.reviewApproveCommunications = modulesMap.communications;
      granularMap.publishScheduleCommunications = modulesMap.communications;
      granularMap.manageCommunicationAudiences = modulesMap.communications;
      granularMap.manageCommunicationCatalog = modulesMap.communications;
    }

    return {
      authorized: true,
      isRootAdmin: false,
      adminCategory,
      roleLevel: adminCategory,
      accountType: 'administrative_institutional',
      displayName,
      operatorName,
      operatorEmail,
      modules: modulesMap,
      granularPermissions: granularMap,
      setupLocked: true,
      needsInitialSetup: false,
      eligibleForInitialSetup: false,
    };
  } catch {
    return baseDenied();
  }
}

export async function verifyBearerToken(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({
      error: 'Autenticación requerida. Incluya un token Bearer válido.',
    });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Token de sesión vacío.' });
    return;
  }

  try {
    const decoded = await getFirebaseAdminAuth().verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({
        code: 'EMAIL_NOT_VERIFIED',
        error: 'La cuenta requiere verificación de correo electrónico.',
      });
      return;
    }
    req.authUser = decoded;
    req.rawBearerToken = token;
    next();
  } catch {
    res.status(401).json({
      error: 'Token de sesión inválido o expirado.',
    });
  }
}

export function requireAdminAuthorization(requiredModule?: ServerAdminModuleKey) {
  return async (
    req: AuthenticatedRequest,
    res: Response,
    next: NextFunction,
  ): Promise<void> => {
    if (!req.authUser || !req.rawBearerToken) {
      res.status(401).json({ error: 'Sesión no autenticada.' });
      return;
    }

    const adminAuth = await resolveServerAdminAuthorization(
      req.authUser,
      req.rawBearerToken,
    );
    req.adminAuth = adminAuth;

    if (!adminAuth.authorized) {
      res.status(403).json({
        error: 'Acceso denegado. La cuenta no posee autorización administrativa activa.',
      });
      return;
    }

    if (
      (requiredModule === 'settings' || requiredModule === 'authorities') &&
      adminAuth.adminCategory !== 'master_admin'
    ) {
      res.status(403).json({
        error:
          'Acceso denegado. La administración de Autoridades, cuentas, permisos y configuración del sistema es exclusiva del Administrador Maestro.',
      });
      return;
    }

    if (requiredModule && !adminAuth.modules[requiredModule]) {
      res.status(403).json({
        error: `Acceso denegado. Se requiere permiso explícito para el módulo "${requiredModule}".`,
      });
      return;
    }

    next();
  };
}
