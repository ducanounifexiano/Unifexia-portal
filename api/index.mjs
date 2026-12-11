// server/vercelApp.ts
import express2 from "express";

// server/routes/api.ts
import crypto3 from "node:crypto";
import net from "node:net";
import express from "express";

// server/adminSecurityState.ts
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
var DEFAULT_INITIAL_OWNER_EMAIL = "ducanado.soberano.de.unifexia@gmail.com";
var STATE_FILE_PATH = path.resolve(process.cwd(), ".unifexia-admin-security.json");
var TMP_STATE_FILE_PATH = path.join(os.tmpdir(), ".unifexia-admin-security.json");
var MAX_RECOVERY_ATTEMPTS = 5;
var RECOVERY_COOLDOWN_MS = 15 * 60 * 1e3;
var memoryFallbackState = null;
function createDefaultState() {
  return {
    setupLocked: false,
    masterAdminUid: null,
    masterAdminEmail: null,
    recoveryEnabled: false,
    recoveryEmail: null,
    recoveryKeySalt: null,
    recoveryKeyHash: null,
    failedRecoveryAttempts: 0,
    recoveryLockedUntilMs: 0,
    updatedAtISO: (/* @__PURE__ */ new Date()).toISOString()
  };
}
function getInitialOwnerEmail() {
  const envEmail = process.env.ADMIN_INITIAL_OWNER_EMAIL;
  if (envEmail && envEmail.trim().length >= 3) {
    return envEmail.trim().toLowerCase();
  }
  return DEFAULT_INITIAL_OWNER_EMAIL;
}
function isBootstrapSecretConfigured() {
  return Boolean(
    process.env.ADMIN_BOOTSTRAP_SECRET && process.env.ADMIN_BOOTSTRAP_SECRET.trim().length > 0
  );
}
function verifyBootstrapSecretIfConfigured(candidateSecret) {
  const configured = process.env.ADMIN_BOOTSTRAP_SECRET?.trim();
  if (!configured) {
    return true;
  }
  const candidate = candidateSecret.trim();
  if (!candidate) {
    return false;
  }
  const expectedDigest = crypto.createHash("sha256").update(configured).digest();
  const actualDigest = crypto.createHash("sha256").update(candidate).digest();
  return crypto.timingSafeEqual(expectedDigest, actualDigest);
}
function readAdminSecurityState() {
  for (const candidatePath of [STATE_FILE_PATH, TMP_STATE_FILE_PATH]) {
    try {
      if (fs.existsSync(candidatePath)) {
        const raw = fs.readFileSync(candidatePath, "utf-8");
        const parsed = JSON.parse(raw);
        return {
          ...createDefaultState(),
          ...parsed
        };
      }
    } catch {
    }
  }
  return memoryFallbackState ? { ...memoryFallbackState } : createDefaultState();
}
function writeAdminSecurityState(next) {
  const payload = {
    ...next,
    updatedAtISO: (/* @__PURE__ */ new Date()).toISOString()
  };
  memoryFallbackState = payload;
  try {
    fs.writeFileSync(STATE_FILE_PATH, JSON.stringify(payload, null, 2), {
      encoding: "utf-8",
      mode: 384
    });
    return;
  } catch (err) {
    const code = err?.code;
    if (code !== "EROFS" && code !== "EACCES" && code !== "EPERM") {
      throw err;
    }
  }
  try {
    fs.writeFileSync(TMP_STATE_FILE_PATH, JSON.stringify(payload, null, 2), {
      encoding: "utf-8",
      mode: 384
    });
  } catch {
  }
}
function hashSecretScrypt(secret, saltHex) {
  const salt = saltHex || crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(secret.trim().toUpperCase(), salt, 64).toString("hex");
  return { salt, hash: derived };
}
function generateRecoveryKeyPlaintext() {
  const bytes = crypto.randomBytes(24).toString("hex").toUpperCase();
  const groups = bytes.match(/.{1,8}/g) || [bytes];
  return `UNX-REC-${groups.join("-")}`;
}
function prepareInitialRecoveryCredential(input) {
  const recoveryKey = generateRecoveryKeyPlaintext();
  const { salt, hash } = hashSecretScrypt(recoveryKey);
  const current = readAdminSecurityState();
  writeAdminSecurityState({
    ...current,
    masterAdminUid: input.masterAdminUid,
    masterAdminEmail: input.masterAdminEmail.trim().toLowerCase(),
    recoveryEnabled: true,
    recoveryEmail: input.recoveryEmail.trim().toLowerCase(),
    recoveryKeySalt: salt,
    recoveryKeyHash: hash,
    failedRecoveryAttempts: 0,
    recoveryLockedUntilMs: 0
  });
  return recoveryKey;
}
function markServerSetupLocked(input) {
  const current = readAdminSecurityState();
  writeAdminSecurityState({
    ...current,
    setupLocked: true,
    masterAdminUid: input.masterAdminUid,
    masterAdminEmail: input.masterAdminEmail.trim().toLowerCase()
  });
}
function rotateAdminRecoveryKey(input) {
  const recoveryKey = generateRecoveryKeyPlaintext();
  const { salt, hash } = hashSecretScrypt(recoveryKey);
  const current = readAdminSecurityState();
  writeAdminSecurityState({
    ...current,
    setupLocked: true,
    masterAdminUid: current.masterAdminUid || input.actorUid,
    masterAdminEmail: current.masterAdminEmail || input.actorEmail.trim().toLowerCase(),
    recoveryEnabled: true,
    recoveryEmail: input.recoveryEmail.trim().toLowerCase(),
    recoveryKeySalt: salt,
    recoveryKeyHash: hash,
    failedRecoveryAttempts: 0,
    recoveryLockedUntilMs: 0
  });
  return recoveryKey;
}
function verifyAndConsumeRecoveryKey(input) {
  const current = readAdminSecurityState();
  const now = Date.now();
  if (current.recoveryLockedUntilMs > now) {
    const minutesLeft = Math.ceil((current.recoveryLockedUntilMs - now) / 6e4);
    return {
      ok: false,
      status: 429,
      error: `Recuperaci\xF3n bloqueada temporalmente por intentos fallidos. Reintente en ${minutesLeft} minuto(s).`
    };
  }
  if (!current.recoveryEnabled || !current.recoveryKeySalt || !current.recoveryKeyHash || !current.recoveryEmail) {
    return {
      ok: false,
      status: 403,
      error: "No hay una clave de recuperaci\xF3n activa configurada en el servidor."
    };
  }
  if (input.callerEmail.trim().toLowerCase() !== current.recoveryEmail.trim().toLowerCase()) {
    const attempts = current.failedRecoveryAttempts + 1;
    writeAdminSecurityState({
      ...current,
      failedRecoveryAttempts: attempts,
      recoveryLockedUntilMs: attempts >= MAX_RECOVERY_ATTEMPTS ? now + RECOVERY_COOLDOWN_MS : 0
    });
    return {
      ok: false,
      status: 403,
      error: "El correo autenticado no coincide con el correo de recuperaci\xF3n designado."
    };
  }
  const candidateNormalized = input.candidateKey.trim().toUpperCase();
  if (candidateNormalized.length < 16) {
    return {
      ok: false,
      status: 400,
      error: "Formato de clave de recuperaci\xF3n inv\xE1lido."
    };
  }
  const candidateDerived = crypto.scryptSync(candidateNormalized, current.recoveryKeySalt, 64);
  const storedHashBuf = Buffer.from(current.recoveryKeyHash, "hex");
  const matches = candidateDerived.length === storedHashBuf.length && crypto.timingSafeEqual(candidateDerived, storedHashBuf);
  if (!matches) {
    const attempts = current.failedRecoveryAttempts + 1;
    writeAdminSecurityState({
      ...current,
      failedRecoveryAttempts: attempts,
      recoveryLockedUntilMs: attempts >= MAX_RECOVERY_ATTEMPTS ? now + RECOVERY_COOLDOWN_MS : 0
    });
    return {
      ok: false,
      status: 403,
      error: "Clave de recuperaci\xF3n inv\xE1lida."
    };
  }
  const newRecoveryKey = generateRecoveryKeyPlaintext();
  const nextCrypto = hashSecretScrypt(newRecoveryKey);
  writeAdminSecurityState({
    ...current,
    setupLocked: true,
    masterAdminUid: input.callerUid,
    masterAdminEmail: input.callerEmail.trim().toLowerCase(),
    recoveryEnabled: true,
    recoveryEmail: current.recoveryEmail.trim().toLowerCase(),
    recoveryKeySalt: nextCrypto.salt,
    recoveryKeyHash: nextCrypto.hash,
    failedRecoveryAttempts: 0,
    recoveryLockedUntilMs: 0
  });
  return {
    ok: true,
    newRecoveryKey,
    recoveryEmail: current.recoveryEmail.trim().toLowerCase()
  };
}

// server/firebaseAuth.ts
import crypto2 from "node:crypto";
import fs2 from "node:fs";
import path2 from "node:path";
import { fileURLToPath } from "node:url";
var GOOGLE_SECURETOKEN_CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
var cachedCerts = {};
var cachedCertsExpiresAtMs = 0;
var lastCertFetchMs = 0;
async function getGoogleFirebasePublicCerts(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedCertsExpiresAtMs > now && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  if (forceRefresh && now - lastCertFetchMs < 5e3 && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  lastCertFetchMs = now;
  const res = await fetch(GOOGLE_SECURETOKEN_CERTS_URL, { method: "GET" });
  if (!res.ok) {
    if (Object.keys(cachedCerts).length > 0) {
      return cachedCerts;
    }
    throw new Error(`No se pudieron obtener los certificados p\xFAblicos de Firebase (HTTP ${res.status}).`);
  }
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Math.max(60, Number(maxAgeMatch[1])) : 3600;
  const json = await res.json();
  cachedCerts = json;
  cachedCertsExpiresAtMs = now + maxAgeSec * 1e3;
  return cachedCerts;
}
function decodeBase64UrlJson(segment) {
  const jsonText = Buffer.from(segment, "base64url").toString("utf-8");
  return JSON.parse(jsonText);
}
async function verifyFirebaseIdToken(token) {
  const parts = token.split(".");
  if (parts.length !== 3) {
    throw new Error("Formato JWT inv\xE1lido.");
  }
  const [headerB64, payloadB64, signatureB64] = parts;
  if (!headerB64 || !payloadB64 || !signatureB64) {
    throw new Error("Segmentos JWT incompletos.");
  }
  const header = decodeBase64UrlJson(headerB64);
  if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    throw new Error("Algoritmo o identificador de clave JWT no permitido.");
  }
  let certs = await getGoogleFirebasePublicCerts(false);
  let certPem = certs[header.kid];
  if (!certPem) {
    certs = await getGoogleFirebasePublicCerts(true);
    certPem = certs[header.kid];
  }
  if (!certPem) {
    throw new Error("Certificado p\xFAblico de Firebase no encontrado para el token.");
  }
  const verifier = crypto2.createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureBuf = Buffer.from(signatureB64, "base64url");
  if (!verifier.verify(certPem, signatureBuf)) {
    throw new Error("Firma digital del token de sesi\xF3n inv\xE1lida.");
  }
  const payload = decodeBase64UrlJson(payloadB64);
  const config = loadFirebaseAppletConfig();
  const nowSec = Math.floor(Date.now() / 1e3);
  const exp = typeof payload.exp === "number" ? payload.exp : 0;
  const iat = typeof payload.iat === "number" ? payload.iat : 0;
  const authTime = typeof payload.auth_time === "number" ? payload.auth_time : iat;
  const sub = typeof payload.sub === "string" ? payload.sub.trim() : "";
  const aud = typeof payload.aud === "string" ? payload.aud : "";
  const iss = typeof payload.iss === "string" ? payload.iss : "";
  if (!exp || exp <= nowSec) {
    throw new Error("El token de sesi\xF3n ha expirado.");
  }
  if (!iat || iat > nowSec + 300) {
    throw new Error("Marca temporal iat del token inv\xE1lida.");
  }
  if (authTime > nowSec + 300) {
    throw new Error("Marca temporal auth_time del token inv\xE1lida.");
  }
  if (aud !== config.projectId) {
    throw new Error("Audiencia del token no corresponde al proyecto.");
  }
  if (iss !== `https://securetoken.google.com/${config.projectId}`) {
    throw new Error("Emisor del token no corresponde a Firebase Auth.");
  }
  if (!sub || sub.length > 128) {
    throw new Error("Identificador de usuario (sub) inv\xE1lido.");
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
    email: typeof payload.email === "string" ? payload.email : void 0,
    email_verified: payload.email_verified === true,
    firebase: payload.firebase && typeof payload.firebase === "object" ? payload.firebase : void 0
  };
}
var ADMIN_MODULE_KEYS = [
  "dashboard",
  "applications",
  "documents",
  "laws",
  "calls",
  "newspaper",
  "communications",
  "documentary_office",
  "authorities",
  "registry",
  "statuses",
  "settings"
];
var cachedConfig = null;
function loadFirebaseAppletConfig() {
  if (cachedConfig) {
    return cachedConfig;
  }
  const currentDir = path2.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path2.resolve(process.cwd(), "firebase-applet-config.json"),
    path2.resolve(currentDir, "firebase-applet-config.json"),
    path2.resolve(currentDir, "../firebase-applet-config.json"),
    path2.resolve(currentDir, "../../firebase-applet-config.json")
  ];
  const configPath = candidates.find((p) => fs2.existsSync(p));
  if (configPath) {
    const raw = fs2.readFileSync(configPath, "utf-8");
    cachedConfig = JSON.parse(raw);
    return cachedConfig;
  }
  const envProjectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || "";
  if (envProjectId) {
    cachedConfig = {
      projectId: envProjectId,
      appId: process.env.FIREBASE_APP_ID || process.env.VITE_FIREBASE_APP_ID || "",
      apiKey: process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY || "",
      authDomain: process.env.FIREBASE_AUTH_DOMAIN || process.env.VITE_FIREBASE_AUTH_DOMAIN || `${envProjectId}.firebaseapp.com`,
      firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_DATABASE_ID || "(default)",
      storageBucket: process.env.FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET || void 0
    };
    return cachedConfig;
  }
  throw new Error("No se encontr\xF3 firebase-applet-config.json en el entorno de ejecuci\xF3n.");
}
function getFirebaseAdminAuth() {
  return {
    verifyIdToken: verifyFirebaseIdToken
  };
}
function createModuleMap(defaultValue) {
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
    settings: defaultValue
  };
}
function createGranularMap(defaultValue) {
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
    manageCommunicationCatalog: defaultValue
  };
}
function decodeFirestoreValue(val) {
  if (!val) return void 0;
  if ("booleanValue" in val) return Boolean(val.booleanValue);
  if ("stringValue" in val) return val.stringValue ?? "";
  if ("integerValue" in val) return Number(val.integerValue);
  if ("doubleValue" in val) return Number(val.doubleValue);
  if ("arrayValue" in val) {
    return (val.arrayValue?.values || []).map((v) => decodeFirestoreValue(v));
  }
  if ("mapValue" in val) {
    const out = {};
    const fields = val.mapValue?.fields || {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return void 0;
}
function encodeFirestoreValue(val) {
  if (typeof val === "boolean") return { booleanValue: val };
  if (typeof val === "number") {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === "string") return { stringValue: val };
  if (Array.isArray(val)) {
    return {
      arrayValue: {
        values: val.map((item) => encodeFirestoreValue(item))
      }
    };
  }
  if (val && typeof val === "object") {
    return {
      mapValue: {
        fields: encodeFirestoreFields(val)
      }
    };
  }
  return { stringValue: "" };
}
function encodeFirestoreFields(obj) {
  const fields = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== void 0) {
      fields[k] = encodeFirestoreValue(v);
    }
  }
  return fields;
}
function decodeFirestoreDocument(docData) {
  const out = {};
  const fields = docData.fields || {};
  for (const [k, v] of Object.entries(fields)) {
    out[k] = decodeFirestoreValue(v);
  }
  return out;
}
function buildFirestoreDatabaseBaseUrl() {
  const config = loadFirebaseAppletConfig();
  const databaseId = config.firestoreDatabaseId || "(default)";
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    config.projectId
  )}/databases/${encodeURIComponent(databaseId)}`;
}
function buildFirestoreDocResourceName(collectionName, docId) {
  const config = loadFirebaseAppletConfig();
  const databaseId = config.firestoreDatabaseId || "(default)";
  return `projects/${config.projectId}/databases/${databaseId}/documents/${collectionName}/${docId}`;
}
function buildFirestoreDocUrl(collectionName, docId) {
  return `${buildFirestoreDatabaseBaseUrl()}/documents/${encodeURIComponent(
    collectionName
  )}/${encodeURIComponent(docId)}`;
}
async function fetchFirestoreRestDocWithStatus(collectionName, docId, rawBearerToken) {
  try {
    const headers = {};
    if (rawBearerToken) {
      headers.Authorization = `Bearer ${rawBearerToken}`;
    }
    const res = await fetch(buildFirestoreDocUrl(collectionName, docId), {
      method: "GET",
      headers
    });
    if (!res.ok) {
      return { status: res.status, data: null };
    }
    const json = await res.json();
    return { status: 200, data: decodeFirestoreDocument(json) };
  } catch {
    return { status: 502, data: null };
  }
}
async function fetchFirestoreRestDoc(collectionName, docId, rawBearerToken) {
  const result = await fetchFirestoreRestDocWithStatus(
    collectionName,
    docId,
    rawBearerToken
  );
  return result.data;
}
async function checkFirestoreDocExists(collectionName, docId, rawBearerToken) {
  try {
    const res = await fetch(buildFirestoreDocUrl(collectionName, docId), {
      method: "GET",
      headers: { Authorization: `Bearer ${rawBearerToken}` }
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
      error: err instanceof Error ? err.message : "Network error"
    };
  }
}
async function runFirestoreEqualityQuery(collectionName, fieldPath, value, rawBearerToken, limit = 1) {
  try {
    const url = `${buildFirestoreDatabaseBaseUrl()}/documents:runQuery`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${rawBearerToken}`
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op: "EQUAL",
              value: { stringValue: value }
            }
          },
          limit
        }
      })
    });
    if (!res.ok) {
      return { count: 0, error: `HTTP ${res.status}` };
    }
    const rows = await res.json();
    const count = rows.filter((r) => Boolean(r.document)).length;
    return { count };
  } catch (err) {
    return {
      count: 0,
      error: err instanceof Error ? err.message : "Query error"
    };
  }
}
async function listCollectionDocsViaRest(collectionName, rawBearerToken, pageSize = 200) {
  try {
    const url = `${buildFirestoreDatabaseBaseUrl()}/documents/${encodeURIComponent(
      collectionName
    )}?pageSize=${Math.min(500, Math.max(1, pageSize))}`;
    const res = await fetch(url, {
      method: "GET",
      headers: { Authorization: `Bearer ${rawBearerToken}` }
    });
    if (!res.ok) {
      return { ok: false, error: `HTTP ${res.status}` };
    }
    const json = await res.json();
    const docs = (json.documents || []).map((docItem) => decodeFirestoreDocument(docItem));
    return { ok: true, docs };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Network error"
    };
  }
}
async function runFirestoreQueryDocs(collectionName, fieldPath, op, value, rawBearerToken, limit = 100) {
  try {
    const url = `${buildFirestoreDatabaseBaseUrl()}/documents:runQuery`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${rawBearerToken}`
      },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId: collectionName }],
          where: {
            fieldFilter: {
              field: { fieldPath },
              op,
              value: { stringValue: value }
            }
          },
          limit
        }
      })
    });
    if (!res.ok) {
      return { count: 0, docs: [], error: `HTTP ${res.status}` };
    }
    const rows = await res.json();
    const docs = rows.filter((r) => Boolean(r.document)).map((r) => decodeFirestoreDocument(r.document));
    return { count: docs.length, docs };
  } catch (err) {
    return {
      count: 0,
      docs: [],
      error: err instanceof Error ? err.message : "Query error"
    };
  }
}
async function listAdminsViaRest(rawBearerToken) {
  const result = await listCollectionDocsViaRest("admins", rawBearerToken, 200);
  if (!result.ok) {
    return result;
  }
  return { ok: true, admins: result.docs };
}
async function runAtomicCounterIncrement(input) {
  const targetCollection = input.collectionName || "documentCounters";
  const idField = input.idFieldName || "serviceId";
  const effectiveResetPolicy = input.resetPolicy === "never" || input.resetPolicy === "annual" || input.resetPolicy === "monthly" ? input.resetPolicy : input.annualReset ? "annual" : "never";
  const effectivePeriodKey = typeof input.periodKey === "string" && input.periodKey.trim() ? input.periodKey.trim().slice(0, 24) : effectiveResetPolicy === "annual" ? String(input.currentYear) : effectiveResetPolicy === "monthly" ? `${input.currentYear}-${String((/* @__PURE__ */ new Date()).getMonth() + 1).padStart(2, "0")}` : "all";
  const baseUrl = buildFirestoreDatabaseBaseUrl();
  const docUrl = buildFirestoreDocUrl(targetCollection, input.serviceId);
  const resourceName = buildFirestoreDocResourceName(targetCollection, input.serviceId);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const beginRes = await fetch(`${baseUrl}/documents:beginTransaction`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${input.rawBearerToken}`
        },
        body: JSON.stringify({ options: { readWrite: {} } })
      });
      if (!beginRes.ok) {
        return {
          ok: false,
          error: `No se pudo iniciar transacci\xF3n de folio en Firestore (HTTP ${beginRes.status}).`
        };
      }
      const beginJson = await beginRes.json();
      const transaction = beginJson.transaction;
      if (!transaction) {
        return { ok: false, error: "Firestore no devolvi\xF3 identificador de transacci\xF3n." };
      }
      const readRes = await fetch(
        `${docUrl}?transaction=${encodeURIComponent(transaction)}`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${input.rawBearerToken}` }
        }
      );
      let nextSeq = Math.max(1, Math.floor(input.initialNextConsecutive || 1));
      let docExists = false;
      let updateTime;
      if (readRes.ok) {
        const snapJson = await readRes.json();
        docExists = true;
        updateTime = snapJson.updateTime;
        const decoded = decodeFirestoreDocument(snapJson);
        const storedCounter = Number(decoded.counter || 0);
        const storedYear = Number(decoded.year || 0);
        const storedPeriodKey = typeof decoded.periodKey === "string" && decoded.periodKey.trim() ? decoded.periodKey.trim() : storedYear ? String(storedYear) : "";
        const shouldResetAnnual = effectiveResetPolicy === "annual" && (storedPeriodKey && storedPeriodKey !== effectivePeriodKey || storedYear > 0 && storedYear !== input.currentYear);
        const shouldResetMonthly = effectiveResetPolicy === "monthly" && storedCounter > 0 && storedPeriodKey !== effectivePeriodKey;
        if (shouldResetAnnual || shouldResetMonthly) {
          nextSeq = 1;
        } else {
          nextSeq = Math.max(storedCounter + 1, Math.floor(input.initialNextConsecutive || 1));
        }
      } else if (readRes.status !== 404) {
        return {
          ok: false,
          error: `No se pudo leer el contador de folios (HTTP ${readRes.status}).`
        };
      }
      const counterPayload = {
        [idField]: input.serviceId,
        prefix: input.prefix.slice(0, 48),
        counter: nextSeq,
        year: input.currentYear,
        updatedByUid: input.updatedByUid,
        updatedAtISO: (/* @__PURE__ */ new Date()).toISOString()
      };
      if (targetCollection !== "institutionalDocCounters") {
        counterPayload.periodKey = effectivePeriodKey;
        counterPayload.resetPolicy = effectiveResetPolicy;
      }
      const fields = encodeFirestoreFields(counterPayload);
      const commitRes = await fetch(`${baseUrl}/documents:commit`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${input.rawBearerToken}`
        },
        body: JSON.stringify({
          transaction,
          writes: [
            {
              update: {
                name: resourceName,
                fields
              },
              currentDocument: docExists && updateTime ? { updateTime } : docExists ? { exists: true } : { exists: false }
            }
          ]
        })
      });
      if (commitRes.ok) {
        return { ok: true, sequenceNumber: nextSeq, year: input.currentYear };
      }
      if (commitRes.status === 409 || commitRes.status === 400) {
        continue;
      }
      const errText = await commitRes.text().catch(() => "");
      return {
        ok: false,
        error: `No se pudo confirmar la secuencia de folio (HTTP ${commitRes.status}${errText ? `: ${errText.slice(0, 140)}` : ""}).`
      };
    } catch (err) {
      if (attempt === 3) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : "Error inesperado al asignar consecutivo de folio."
        };
      }
    }
  }
  return {
    ok: false,
    error: "Contenci\xF3n concurrente al asignar folio; intente nuevamente."
  };
}
async function isRemoteOrLocalSetupLocked() {
  const local = readAdminSecurityState();
  if (local.setupLocked) {
    return true;
  }
  try {
    const res = await fetch(buildFirestoreDocUrl("systemSetup", "publicStatus"), {
      method: "GET"
    });
    if (!res.ok) {
      return false;
    }
    const docData = await res.json();
    const locked = docData.fields?.setupLocked?.booleanValue === true;
    if (locked) {
      writeAdminSecurityState({
        ...local,
        setupLocked: true
      });
    }
    return locked;
  } catch {
    return local.setupLocked;
  }
}
async function verifyMasterAdminDocsInFirestore(uid, rawBearerToken) {
  try {
    const [statusRes, adminRes] = await Promise.all([
      fetch(buildFirestoreDocUrl("systemSetup", "publicStatus"), {
        method: "GET",
        headers: { Authorization: `Bearer ${rawBearerToken}` }
      }),
      fetch(buildFirestoreDocUrl("admins", uid), {
        method: "GET",
        headers: { Authorization: `Bearer ${rawBearerToken}` }
      })
    ]);
    if (!statusRes.ok || !adminRes.ok) {
      return { ok: false };
    }
    const statusDoc = await statusRes.json();
    const adminDoc = await adminRes.json();
    const locked = statusDoc.fields?.setupLocked?.booleanValue === true;
    const isActive = adminDoc.fields?.isActive?.booleanValue === true;
    const rawCat = adminDoc.fields?.adminCategory?.stringValue || adminDoc.fields?.roleLevel?.stringValue || "";
    if (!locked || !isActive || rawCat !== "master_admin" && rawCat !== "super_admin") {
      return { ok: false };
    }
    return {
      ok: true,
      email: adminDoc.fields?.email?.stringValue
    };
  } catch {
    return { ok: false };
  }
}
function normalizeServerAdminCategory(rawCategory, rawRoleLevel) {
  const candidate = (rawCategory || rawRoleLevel || "").trim();
  if (candidate === "master_admin" || candidate === "super_admin") {
    return "master_admin";
  }
  if (candidate === "technical_admin") {
    return "technical_admin";
  }
  if (candidate === "governmental_admin" || candidate === "administrator") {
    return "governmental_admin";
  }
  if (candidate === "honorific_admin") {
    return "honorific_admin";
  }
  return "none";
}
async function resolveServerAdminAuthorization(decoded, rawBearerToken) {
  const setupLocked = await isRemoteOrLocalSetupLocked();
  const initialOwnerEmail = getInitialOwnerEmail();
  const isInitialOwner = Boolean(decoded.email_verified) && Boolean(decoded.email) && decoded.email.trim().toLowerCase() === initialOwnerEmail;
  const baseDenied = () => ({
    authorized: false,
    isRootAdmin: false,
    adminCategory: "none",
    roleLevel: "none",
    accountType: null,
    displayName: null,
    operatorName: null,
    operatorEmail: null,
    modules: createModuleMap(false),
    granularPermissions: createGranularMap(false),
    setupLocked,
    needsInitialSetup: !setupLocked,
    eligibleForInitialSetup: !setupLocked && isInitialOwner
  });
  if (!decoded.email || !decoded.email_verified) {
    return baseDenied();
  }
  try {
    const response = await fetch(buildFirestoreDocUrl("admins", decoded.uid), {
      method: "GET",
      headers: {
        Authorization: `Bearer ${rawBearerToken}`
      }
    });
    if (!response.ok) {
      return baseDenied();
    }
    const docData = await response.json();
    const fields = docData.fields || {};
    const isActive = fields.isActive?.booleanValue === true;
    const adminCategory = normalizeServerAdminCategory(
      fields.adminCategory?.stringValue,
      fields.roleLevel?.stringValue
    );
    if (!isActive || adminCategory === "none") {
      return baseDenied();
    }
    const displayName = fields.displayName?.stringValue || "Administraci\xF3n";
    const operatorName = fields.operatorName?.stringValue || null;
    const operatorEmail = fields.operatorEmail?.stringValue || decoded.email;
    if (adminCategory === "master_admin") {
      return {
        authorized: true,
        isRootAdmin: true,
        adminCategory: "master_admin",
        roleLevel: "master_admin",
        accountType: "administrative_institutional",
        displayName,
        operatorName,
        operatorEmail,
        modules: createModuleMap(true),
        granularPermissions: createGranularMap(true),
        setupLocked: true,
        needsInitialSetup: false,
        eligibleForInitialSetup: false
      };
    }
    const modulesMap = createModuleMap(false);
    const firestoreModules = fields.modules?.mapValue?.fields || {};
    for (const key of ADMIN_MODULE_KEYS) {
      if (key === "settings" || key === "authorities") {
        modulesMap[key] = false;
      } else {
        modulesMap[key] = firestoreModules[key]?.booleanValue === true;
      }
    }
    const granularMap = createGranularMap(false);
    const firestoreGranular = fields.granularPermissions?.mapValue?.fields;
    if (firestoreGranular) {
      const legacyCentroGrant = firestoreGranular.manageIssuersAndSeals?.booleanValue === true;
      granularMap.manageIssuersAndSeals = modulesMap.documentary_office && legacyCentroGrant;
      granularMap.createIssuingActors = modulesMap.documentary_office && (firestoreGranular.createIssuingActors?.booleanValue === void 0 ? legacyCentroGrant : firestoreGranular.createIssuingActors.booleanValue === true);
      granularMap.editIssuingActors = modulesMap.documentary_office && (firestoreGranular.editIssuingActors?.booleanValue === void 0 ? legacyCentroGrant : firestoreGranular.editIssuingActors.booleanValue === true);
      granularMap.registerGraphicSignatures = modulesMap.documentary_office && (firestoreGranular.registerGraphicSignatures?.booleanValue === void 0 ? legacyCentroGrant : firestoreGranular.registerGraphicSignatures.booleanValue === true);
      granularMap.editGraphicSignatures = modulesMap.documentary_office && (firestoreGranular.editGraphicSignatures?.booleanValue === void 0 ? legacyCentroGrant : firestoreGranular.editGraphicSignatures.booleanValue === true);
      granularMap.registerInstitutionalSeals = modulesMap.documentary_office && (firestoreGranular.registerInstitutionalSeals?.booleanValue === void 0 ? legacyCentroGrant : firestoreGranular.registerInstitutionalSeals.booleanValue === true);
      granularMap.editInstitutionalSeals = modulesMap.documentary_office && (firestoreGranular.editInstitutionalSeals?.booleanValue === void 0 ? legacyCentroGrant : firestoreGranular.editInstitutionalSeals.booleanValue === true);
      granularMap.suspendReactivateIssuingResources = modulesMap.documentary_office && (firestoreGranular.suspendReactivateIssuingResources?.booleanValue === void 0 ? legacyCentroGrant : firestoreGranular.suspendReactivateIssuingResources.booleanValue === true);
      granularMap.deleteIssuingResources = modulesMap.documentary_office && firestoreGranular.deleteIssuingResources?.booleanValue === true;
      granularMap.viewIssuingHistory = modulesMap.documentary_office && (firestoreGranular.viewIssuingHistory?.booleanValue === void 0 ? legacyCentroGrant : firestoreGranular.viewIssuingHistory.booleanValue === true);
      granularMap.manageDocumentServices = modulesMap.documents && firestoreGranular.manageDocumentServices?.booleanValue === true;
      granularMap.issueManualDocuments = modulesMap.documents && firestoreGranular.issueManualDocuments?.booleanValue === true;
      granularMap.approveDocuments = (modulesMap.documents || modulesMap.applications) && firestoreGranular.approveDocuments?.booleanValue === true;
      granularMap.annulDocuments = modulesMap.documents && firestoreGranular.annulDocuments?.booleanValue === true;
      granularMap.reissueDocuments = modulesMap.documents && firestoreGranular.reissueDocuments?.booleanValue === true;
      granularMap.manageCalls = modulesMap.calls && firestoreGranular.manageCalls?.booleanValue === true;
      granularMap.evaluateCalls = modulesMap.calls && firestoreGranular.evaluateCalls?.booleanValue === true;
      granularMap.publishCallResults = modulesMap.calls && firestoreGranular.publishCallResults?.booleanValue === true;
      granularMap.editNewspaperArticles = modulesMap.newspaper && (firestoreGranular.editNewspaperArticles?.booleanValue === void 0 ? true : firestoreGranular.editNewspaperArticles.booleanValue === true);
      granularMap.reviewApproveNewspaper = modulesMap.newspaper && (firestoreGranular.reviewApproveNewspaper?.booleanValue === void 0 ? true : firestoreGranular.reviewApproveNewspaper.booleanValue === true);
      granularMap.publishScheduleNewspaper = modulesMap.newspaper && (firestoreGranular.publishScheduleNewspaper?.booleanValue === void 0 ? true : firestoreGranular.publishScheduleNewspaper.booleanValue === true);
      granularMap.manageNewspaperCatalog = modulesMap.newspaper && (firestoreGranular.manageNewspaperCatalog?.booleanValue === void 0 ? true : firestoreGranular.manageNewspaperCatalog.booleanValue === true);
      granularMap.manageNewspaperFrontpage = modulesMap.newspaper && (firestoreGranular.manageNewspaperFrontpage?.booleanValue === void 0 ? true : firestoreGranular.manageNewspaperFrontpage.booleanValue === true);
      granularMap.editCommunications = modulesMap.communications && (firestoreGranular.editCommunications?.booleanValue === void 0 ? true : firestoreGranular.editCommunications.booleanValue === true);
      granularMap.reviewApproveCommunications = modulesMap.communications && (firestoreGranular.reviewApproveCommunications?.booleanValue === void 0 ? true : firestoreGranular.reviewApproveCommunications.booleanValue === true);
      granularMap.publishScheduleCommunications = modulesMap.communications && (firestoreGranular.publishScheduleCommunications?.booleanValue === void 0 ? true : firestoreGranular.publishScheduleCommunications.booleanValue === true);
      granularMap.manageCommunicationAudiences = modulesMap.communications && (firestoreGranular.manageCommunicationAudiences?.booleanValue === void 0 ? true : firestoreGranular.manageCommunicationAudiences.booleanValue === true);
      granularMap.manageCommunicationCatalog = modulesMap.communications && (firestoreGranular.manageCommunicationCatalog?.booleanValue === void 0 ? true : firestoreGranular.manageCommunicationCatalog.booleanValue === true);
    } else {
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
      accountType: "administrative_institutional",
      displayName,
      operatorName,
      operatorEmail,
      modules: modulesMap,
      granularPermissions: granularMap,
      setupLocked: true,
      needsInitialSetup: false,
      eligibleForInitialSetup: false
    };
  } catch {
    return baseDenied();
  }
}
async function verifyBearerToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({
      error: "Autenticaci\xF3n requerida. Incluya un token Bearer v\xE1lido."
    });
    return;
  }
  const token = authHeader.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "Token de sesi\xF3n vac\xEDo." });
    return;
  }
  try {
    const decoded = await getFirebaseAdminAuth().verifyIdToken(token);
    if (!decoded.email_verified) {
      res.status(403).json({
        code: "EMAIL_NOT_VERIFIED",
        error: "La cuenta requiere verificaci\xF3n de correo electr\xF3nico."
      });
      return;
    }
    req.authUser = decoded;
    req.rawBearerToken = token;
    next();
  } catch {
    res.status(401).json({
      error: "Token de sesi\xF3n inv\xE1lido o expirado."
    });
  }
}
function requireAdminAuthorization(requiredModule) {
  return async (req, res, next) => {
    if (!req.authUser || !req.rawBearerToken) {
      res.status(401).json({ error: "Sesi\xF3n no autenticada." });
      return;
    }
    const adminAuth = await resolveServerAdminAuthorization(
      req.authUser,
      req.rawBearerToken
    );
    req.adminAuth = adminAuth;
    if (!adminAuth.authorized) {
      res.status(403).json({
        error: "Acceso denegado. La cuenta no posee autorizaci\xF3n administrativa activa."
      });
      return;
    }
    if ((requiredModule === "settings" || requiredModule === "authorities") && adminAuth.adminCategory !== "master_admin") {
      res.status(403).json({
        error: "Acceso denegado. La administraci\xF3n de Autoridades, cuentas, permisos y configuraci\xF3n del sistema es exclusiva del Administrador Maestro."
      });
      return;
    }
    if (requiredModule && !adminAuth.modules[requiredModule]) {
      res.status(403).json({
        error: `Acceso denegado. Se requiere permiso expl\xEDcito para el m\xF3dulo "${requiredModule}".`
      });
      return;
    }
    next();
  };
}

// src/lib/statusRules.ts
var ACCOUNT_CATEGORY_LABELS_ES = {
  registered_user: "Usuario registrado (sin ciudadan\xEDa)",
  citizenship_applicant: "Solicitante de ciudadan\xEDa",
  approved_citizen: "Ciudadano aprobado",
  institutional_member: "Miembro institucional acreditado",
  restricted: "Restringido",
  suspended: "Suspendido"
};
function normalizeStatusCode(raw) {
  return (raw || "").trim().toUpperCase().replace(/\s+/g, "_").replace(/[^A-Z0-9_-]/g, "").slice(0, 40);
}
function isValidStatusCode(code) {
  return /^[A-Z0-9][A-Z0-9_-]{1,39}$/.test(code);
}
function resolveAssignmentEffectiveLifecycle(assignment, todayISO = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10)) {
  if (assignment.status === "active" && assignment.validUntilISO && assignment.validUntilISO.trim().length >= 10 && todayISO > assignment.validUntilISO.trim().slice(0, 10)) {
    return "expired";
  }
  return assignment.status;
}
function computeValidUntilISO(validFromISO, validityMode, defaultValidityDays) {
  if (validityMode !== "fixed_term" || !defaultValidityDays || defaultValidityDays <= 0) {
    return "";
  }
  const base = /* @__PURE__ */ new Date(`${validFromISO.slice(0, 10)}T00:00:00.000Z`);
  if (Number.isNaN(base.getTime())) {
    return "";
  }
  base.setUTCDate(base.getUTCDate() + Math.min(36500, Math.floor(defaultValidityDays)));
  return base.toISOString().slice(0, 10);
}
function evaluateStatusAccessConditions(status, account, activeStatusIdsForUser) {
  const cond = status.accessConditions;
  if (!cond) {
    return { eligible: true, reasons: [] };
  }
  const reasons = [];
  if (cond.requireApprovedCitizenship && !account.isCitizen) {
    reasons.push("La cuenta debe contar con ciudadan\xEDa aprobada.");
  }
  if (Array.isArray(cond.allowedAccountCategories) && cond.allowedAccountCategories.length > 0 && !cond.allowedAccountCategories.includes(account.accountCategory)) {
    const allowedLabels = cond.allowedAccountCategories.map((c) => ACCOUNT_CATEGORY_LABELS_ES[c] || c).join(", ");
    reasons.push(`Requiere una cuenta en categor\xEDa: ${allowedLabels}.`);
  }
  if (Array.isArray(cond.requiredExistingStatusIds) && cond.requiredExistingStatusIds.length > 0) {
    const missing = cond.requiredExistingStatusIds.filter(
      (reqId) => !activeStatusIdsForUser.includes(reqId)
    );
    if (missing.length > 0) {
      reasons.push(
        `Faltan condiciones institucionales previas vigentes (${missing.length}).`
      );
    }
  }
  return {
    eligible: reasons.length === 0,
    reasons
  };
}
function matchesAutomaticStatusRule(status, event) {
  if (!status.isActive) return false;
  const mode = status.assignmentMode || "manual";
  if (mode !== "automatic" && mode !== "both") return false;
  const rule = status.automaticRule;
  if (!rule || !rule.enabled) return false;
  if (rule.eventType !== event.eventType) return false;
  if (event.eventType === "document_issued") {
    if (!rule.serviceId) return false;
    return rule.serviceId === (event.serviceId || "");
  }
  if (event.eventType === "application_approved") {
    if (rule.applicationType && rule.applicationType !== (event.applicationType || "")) {
      return false;
    }
    if (rule.serviceId && rule.serviceId !== (event.serviceId || "")) {
      return false;
    }
    return true;
  }
  if (event.eventType === "citizenship_approved") {
    return true;
  }
  return false;
}
var VALID_ADMIN_CATEGORIES_FOR_EFFECTS = /* @__PURE__ */ new Set([
  "master_admin",
  "technical_admin",
  "governmental_admin",
  "honorific_admin"
]);
function createDefaultServiceInstitutionalEffects() {
  return {
    mode: "none",
    grantStatusIds: [],
    triggerEvent: "document_issued",
    requiresPriorApproval: false,
    reversalPolicy: "status_default",
    allowOnReissue: true,
    allowedGrantApproverCategories: [],
    allowedGrantApproverAdminUids: [],
    notes: ""
  };
}
function normalizeServiceInstitutionalEffects(raw) {
  const defaults = createDefaultServiceInstitutionalEffects();
  if (!raw || typeof raw !== "object") {
    return defaults;
  }
  const mode = raw.mode === "grant_statuses" ? "grant_statuses" : "none";
  const grantStatusIds = Array.isArray(raw.grantStatusIds) ? Array.from(
    new Set(
      raw.grantStatusIds.filter((x) => typeof x === "string" && x.trim().length > 0).map((x) => x.trim())
    )
  ).slice(0, 10) : [];
  const triggerEvent = raw.triggerEvent === "application_approved" || raw.triggerEvent === "either" ? raw.triggerEvent : "document_issued";
  const reversalPolicy = raw.reversalPolicy === "keep_history_and_revoke" || raw.reversalPolicy === "flag_review" || raw.reversalPolicy === "keep_active" ? raw.reversalPolicy : "status_default";
  const allowedGrantApproverCategories = Array.isArray(
    raw.allowedGrantApproverCategories
  ) ? Array.from(
    new Set(
      raw.allowedGrantApproverCategories.filter(
        (c) => typeof c === "string" && VALID_ADMIN_CATEGORIES_FOR_EFFECTS.has(c)
      )
    )
  ).slice(0, 5) : [];
  const allowedGrantApproverAdminUids = Array.isArray(raw.allowedGrantApproverAdminUids) ? Array.from(
    new Set(
      raw.allowedGrantApproverAdminUids.filter((x) => typeof x === "string" && x.trim().length > 0).map((x) => x.trim())
    )
  ).slice(0, 30) : [];
  return {
    mode: grantStatusIds.length === 0 ? "none" : mode,
    grantStatusIds: mode === "none" ? [] : grantStatusIds,
    triggerEvent,
    requiresPriorApproval: Boolean(raw.requiresPriorApproval),
    reversalPolicy,
    allowOnReissue: raw.allowOnReissue !== false,
    allowedGrantApproverCategories,
    allowedGrantApproverAdminUids,
    notes: typeof raw.notes === "string" ? raw.notes.trim().slice(0, 500) : ""
  };
}
function serviceEffectMatchesTriggerEvent(service, eventType) {
  const cfg = service?.institutionalEffects;
  if (!cfg || cfg.mode !== "grant_statuses") return [];
  if (!Array.isArray(cfg.grantStatusIds) || cfg.grantStatusIds.length === 0) return [];
  if (eventType === "citizenship_approved") return [];
  if (cfg.triggerEvent === "either") {
    return eventType === "document_issued" || eventType === "application_approved" ? cfg.grantStatusIds : [];
  }
  return cfg.triggerEvent === eventType ? cfg.grantStatusIds : [];
}
function resolveEffectiveReversalPolicy(serviceEffects, statusDef) {
  if (serviceEffects?.reversalPolicy && serviceEffects.reversalPolicy !== "status_default") {
    return serviceEffects.reversalPolicy;
  }
  return statusDef?.automaticRule?.onEventReversed || "keep_history_and_revoke";
}

// src/lib/documentUtils/documentFormats.ts
var DEFAULT_INSTITUTIONAL_TIMEZONE = "America/Mexico_City";
var DOCUMENT_DATE_PRESETS = [
  {
    preset: "iso",
    label: "Est\xE1ndar ISO",
    pattern: "YYYY-MM-DD",
    example: "2000-12-03"
  },
  {
    preset: "mdy_slash",
    label: "Mes/D\xEDa/A\xF1o",
    pattern: "MM/DD/YYYY",
    example: "12/03/2000"
  },
  {
    preset: "dmy_slash",
    label: "D\xEDa/Mes/A\xF1o",
    pattern: "DD/MM/YYYY",
    example: "03/12/2000"
  },
  {
    preset: "spanish_long",
    label: "Extenso en espa\xF1ol",
    pattern: "D [de] MMMM [de] YYYY",
    example: "3 de diciembre de 2000"
  },
  {
    preset: "spanish_long_year",
    label: "Extenso ceremonial",
    pattern: "D [de] MMMM [del a\xF1o] YYYY",
    example: "3 de diciembre del a\xF1o 2000"
  },
  {
    preset: "custom",
    label: "Personalizado",
    pattern: "D [de] MMMM [de] YYYY",
    example: "Editable manualmente"
  }
];
var SPANISH_MONTHS_LONG = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre"
];
var SPANISH_MONTHS_SHORT = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic"
];
function normalizeIdentificationMode(mode) {
  if (mode === "document_number_only" || mode === "both" || mode === "folio_only") {
    return mode;
  }
  return "folio_only";
}
function serviceUsesFolio(mode) {
  const normalized = normalizeIdentificationMode(mode);
  return normalized === "folio_only" || normalized === "both";
}
function serviceUsesDocumentNumber(mode) {
  const normalized = normalizeIdentificationMode(mode);
  return normalized === "document_number_only" || normalized === "both";
}
function buildFolioPatternFromParts(parts) {
  const sep = typeof parts.separator === "string" ? parts.separator : "-";
  const hasText = Boolean(parts.additionalText && parts.additionalText.trim());
  const includeYear = parts.includeYear !== false;
  const segments = ["{PREFIX}"];
  if (hasText) {
    segments.push("{TEXT}");
  }
  if (includeYear) {
    segments.push("{YYYY}");
  }
  segments.push("{SEQ}");
  return segments.join(sep);
}
function formatServerOrPreviewFolio(config, sequenceNumber, year) {
  const cleanPrefix = (config?.prefix || "UNX-DOC").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "-") || "UNX-DOC";
  const cleanExtra = (config?.additionalText || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "-");
  const padWidth = Math.min(10, Math.max(2, Math.floor(Number(config?.padding || 4))));
  const seqNum = Math.max(
    1,
    Math.floor(Number(sequenceNumber ?? config?.nextConsecutive ?? 1))
  );
  const seqStr = String(seqNum).padStart(padWidth, "0");
  const effectiveYear = Math.floor(Number(year || (/* @__PURE__ */ new Date()).getFullYear()));
  const yyyy = String(effectiveYear);
  const yy = yyyy.slice(-2);
  let pattern = (config?.pattern || "").trim();
  if (!pattern) {
    pattern = buildFolioPatternFromParts({
      additionalText: cleanExtra,
      includeYear: config?.includeYear !== false,
      separator: config?.separator ?? "-"
    });
  }
  let raw = pattern.replace(/\{PREFIX\}/gi, cleanPrefix).replace(/\{TEXT\}/gi, cleanExtra).replace(/\{YYYY\}/gi, yyyy).replace(/\{YY\}/gi, yy).replace(/\{SEQ\}/gi, seqStr).replace(/\{NNN\}/gi, seqStr);
  raw = raw.replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
  return raw || `${cleanPrefix}-${yyyy}-${seqStr}`;
}
function createDefaultDocumentNumberConfig(prefix = "U") {
  const cleanPrefix = (prefix || "U").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 16) || "U";
  return {
    prefix: cleanPrefix,
    additionalText: "",
    separator: " ",
    digitLength: 7,
    nextConsecutive: 1,
    resetPolicy: "never",
    pattern: "{PREFIX}{SEP}{SEQ}",
    allowManualOverride: false
  };
}
function normalizeDocumentNumberConfig(raw, fallbackPrefix = "U") {
  const base = createDefaultDocumentNumberConfig(fallbackPrefix);
  const prefix = typeof raw?.prefix === "string" && raw.prefix.trim() ? raw.prefix.trim().toUpperCase().slice(0, 24) : base.prefix;
  const additionalText = typeof raw?.additionalText === "string" ? raw.additionalText.trim().toUpperCase().slice(0, 24) : "";
  const separator = typeof raw?.separator === "string" ? raw.separator.slice(0, 4) : base.separator;
  const digitLength = Math.min(
    12,
    Math.max(1, Math.floor(Number(raw?.digitLength || base.digitLength)))
  );
  const nextConsecutive = Math.max(
    1,
    Math.floor(Number(raw?.nextConsecutive || base.nextConsecutive))
  );
  const resetPolicy = raw?.resetPolicy === "annual" || raw?.resetPolicy === "monthly" || raw?.resetPolicy === "never" ? raw.resetPolicy : "never";
  const pattern = typeof raw?.pattern === "string" && raw.pattern.trim() ? raw.pattern.trim().slice(0, 64) : additionalText ? "{PREFIX}{SEP}{TEXT}{SEP}{SEQ}" : "{PREFIX}{SEP}{SEQ}";
  return {
    prefix,
    additionalText,
    separator,
    digitLength,
    nextConsecutive,
    resetPolicy,
    pattern,
    allowManualOverride: raw?.allowManualOverride === true
  };
}
function formatDocumentNumberFromConfig(config, sequenceNumber, dateParts) {
  const cfg = normalizeDocumentNumberConfig(config);
  const seqNum = Math.max(
    1,
    Math.floor(Number(sequenceNumber ?? cfg.nextConsecutive ?? 1))
  );
  const seqStr = String(seqNum).padStart(cfg.digitLength, "0");
  const nowYear = dateParts?.year || (/* @__PURE__ */ new Date()).getFullYear();
  const nowMonth = dateParts?.month || (/* @__PURE__ */ new Date()).getMonth() + 1;
  const yyyy = String(nowYear);
  const yy = yyyy.slice(-2);
  const mm = String(nowMonth).padStart(2, "0");
  let formatted = (cfg.pattern || "{PREFIX}{SEP}{SEQ}").replace(/\{PREFIX\}/gi, cfg.prefix).replace(/\{TEXT\}/gi, cfg.additionalText || "").replace(/\{SEP\}/gi, cfg.separator).replace(/\{YYYY\}/gi, yyyy).replace(/\{YY\}/gi, yy).replace(/\{MM\}/gi, mm).replace(/\{SEQ\}/gi, seqStr);
  if (cfg.separator) {
    const escapedSep = cfg.separator.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    formatted = formatted.replace(new RegExp(`(${escapedSep}){2,}`, "g"), cfg.separator);
    formatted = formatted.replace(new RegExp(`^${escapedSep}|${escapedSep}$`, "g"), "");
  }
  return formatted.replace(/\s{2,}/g, " ").trim().slice(0, 64);
}
function validateDocumentNumberString(raw) {
  const collapsed = (raw || "").replace(/\s+/g, " ").trim();
  if (collapsed.length < 2 || collapsed.length > 64) {
    return {
      valid: false,
      normalized: collapsed,
      reason: "El n\xFAmero de documento debe tener entre 2 y 64 caracteres."
    };
  }
  if (!/^[a-zA-Z0-9][a-zA-Z0-9 _./-]{0,62}[a-zA-Z0-9]$/.test(collapsed)) {
    return {
      valid: false,
      normalized: collapsed,
      reason: "El n\xFAmero de documento solo admite letras, n\xFAmeros, espacios, guiones (-), puntos (.) o diagonales (/), sin espacios al inicio ni al final."
    };
  }
  return { valid: true, normalized: collapsed };
}
function buildDocumentNumberLookupKey(rawDocumentNumber) {
  const clean = (rawDocumentNumber || "").replace(/\s+/g, " ").trim().toUpperCase();
  if (!clean) return "";
  let encoded = "";
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (/[A-Z0-9]/.test(ch)) {
      encoded += ch;
    } else if (ch === " ") {
      encoded += "_";
    } else if (ch === "-") {
      encoded += "-H-";
    } else if (ch === "_") {
      encoded += "-U-";
    } else if (ch === ".") {
      encoded += "-D-";
    } else if (ch === "/") {
      encoded += "-S-";
    }
  }
  return `DOCNUM_${encoded}`.slice(0, 120);
}
function getDocumentNumberPeriodKey(resetPolicy, year, month) {
  if (resetPolicy === "annual") {
    return String(year);
  }
  if (resetPolicy === "monthly") {
    return `${year}-${String(month).padStart(2, "0")}`;
  }
  return "all";
}
function normalizeDateConfig(raw) {
  const preset = raw?.preset === "iso" || raw?.preset === "mdy_slash" || raw?.preset === "dmy_slash" || raw?.preset === "spanish_long" || raw?.preset === "spanish_long_year" || raw?.preset === "custom" ? raw.preset : "iso";
  const presetMeta = DOCUMENT_DATE_PRESETS.find((p) => p.preset === preset);
  return {
    preset,
    customPattern: preset === "custom" ? (raw?.customPattern || "D [de] MMMM [de] YYYY").trim() : presetMeta?.pattern || "YYYY-MM-DD"
  };
}
function daysInCalendarMonth(year, month) {
  if (month === 2) {
    const isLeap = year % 4 === 0 && year % 100 !== 0 || year % 400 === 0;
    return isLeap ? 29 : 28;
  }
  if ([4, 6, 9, 11].includes(month)) return 30;
  return 31;
}
function parseIsoDateParts(raw) {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/.exec(trimmed);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isInteger(year) || year < 1e3 || year > 9999) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  const maxDay = daysInCalendarMonth(year, month);
  if (!Number.isInteger(day) || day < 1 || day > maxDay) return null;
  return { year, month, day };
}
function formatIsoDatePartsToCanonical(parts) {
  const y = String(parts.year).padStart(4, "0");
  const m = String(parts.month).padStart(2, "0");
  const d = String(parts.day).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function isValidIsoDateString(raw) {
  if (!raw || typeof raw !== "string") return false;
  return /^\d{4}-\d{2}-\d{2}$/.test(raw.trim()) && parseIsoDateParts(raw.trim()) !== null;
}
var SUPPORTED_DATE_TOKENS = [
  "YYYY",
  "YY",
  "MMMM",
  "MMM",
  "MM",
  "M",
  "DD",
  "D"
];
function parseAndValidateDateFormatPattern(pattern) {
  const trimmed = (pattern || "").trim();
  if (!trimmed) {
    return {
      valid: false,
      segments: [],
      reason: "El patr\xF3n personalizado de fecha no puede estar vac\xEDo."
    };
  }
  if (trimmed.length > 80) {
    return {
      valid: false,
      segments: [],
      reason: "El patr\xF3n personalizado no puede superar 80 caracteres."
    };
  }
  const segments = [];
  let tokenCount = 0;
  let i = 0;
  while (i < trimmed.length) {
    const ch = trimmed[i];
    if (ch === "[") {
      const closeIdx = trimmed.indexOf("]", i + 1);
      if (closeIdx === -1) {
        return {
          valid: false,
          segments: [],
          reason: 'Falta cerrar un corchete "]" en el texto literal del formato de fecha.'
        };
      }
      const literalText = trimmed.slice(i + 1, closeIdx);
      if (literalText.includes("[")) {
        return {
          valid: false,
          segments: [],
          reason: 'No se permiten corchetes anidados "[" dentro de un literal.'
        };
      }
      segments.push({ type: "literal", value: literalText });
      i = closeIdx + 1;
      continue;
    }
    if (ch === "]") {
      return {
        valid: false,
        segments: [],
        reason: 'Corchete de cierre "]" sin su apertura "[" correspondiente.'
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
          reason: `Token o palabra no reconocida "${word}". Use \xFAnicamente YYYY, YY, MMMM, MMM, MM, M, DD, D; el texto literal como "de" debe ir entre corchetes (ejemplo: D [de] MMMM [de] YYYY).`
        };
      }
      segments.push({ type: "token", token: matchedToken });
      tokenCount += 1;
      i += word.length;
      continue;
    }
    if (/[\s\-/.,:]/.test(ch) || /[0-9]/.test(ch)) {
      segments.push({ type: "literal", value: ch });
      i += 1;
      continue;
    }
    return {
      valid: false,
      segments: [],
      reason: `Car\xE1cter no admitido "${ch}" fuera de corchetes. Si es texto literal, enci\xE9rrelo en [...].`
    };
  }
  if (tokenCount === 0) {
    return {
      valid: false,
      segments: [],
      reason: "El formato debe incluir al menos un token de fecha (como DD, MM, MMMM o YYYY)."
    };
  }
  return { valid: true, segments };
}
function validateDateFormatPattern(pattern) {
  const res = parseAndValidateDateFormatPattern(pattern);
  return { valid: res.valid, reason: res.reason };
}
function getPatternForDateConfig(config) {
  const preset = config?.preset || "iso";
  if (preset === "custom") {
    return (config?.customPattern || "D [de] MMMM [de] YYYY").trim();
  }
  const found = DOCUMENT_DATE_PRESETS.find((p) => p.preset === preset);
  return found?.pattern || "YYYY-MM-DD";
}
function formatIsoDateWithConfig(rawIsoDate, dateConfig) {
  const parts = parseIsoDateParts(rawIsoDate);
  if (!parts) {
    return typeof rawIsoDate === "string" ? rawIsoDate.trim() : "";
  }
  const pattern = getPatternForDateConfig(dateConfig);
  const parsed = parseAndValidateDateFormatPattern(pattern);
  if (!parsed.valid) {
    return formatIsoDatePartsToCanonical(parts);
  }
  const yyyy = String(parts.year).padStart(4, "0");
  const yy = yyyy.slice(-2);
  const mm = String(parts.month).padStart(2, "0");
  const m = String(parts.month);
  const mmmm = SPANISH_MONTHS_LONG[parts.month - 1];
  const mmm = SPANISH_MONTHS_SHORT[parts.month - 1];
  const dd = String(parts.day).padStart(2, "0");
  const d = String(parts.day);
  return parsed.segments.map((seg) => {
    if (seg.type === "literal") return seg.value;
    switch (seg.token) {
      case "YYYY":
        return yyyy;
      case "YY":
        return yy;
      case "MMMM":
        return mmmm;
      case "MMM":
        return mmm;
      case "MM":
        return mm;
      case "M":
        return m;
      case "DD":
        return dd;
      case "D":
        return d;
    }
  }).join("");
}
function isValidIanaTimezone(timezone) {
  if (!timezone || typeof timezone !== "string" || !timezone.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone.trim() }).format(/* @__PURE__ */ new Date());
    return true;
  } catch {
    return false;
  }
}
function getServerTodayIsoInTimezone(timezone, now = /* @__PURE__ */ new Date()) {
  const tz = isValidIanaTimezone(timezone) ? timezone.trim() : DEFAULT_INSTITUTIONAL_TIMEZONE;
  try {
    const formatted = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit"
    }).format(now);
    if (isValidIsoDateString(formatted)) {
      return formatted;
    }
  } catch {
  }
  return now.toISOString().slice(0, 10);
}
function normalizeDocumentValidityConfig(raw) {
  const mode = raw?.mode === "indefinite" || raw?.mode === "days" || raw?.mode === "months" || raw?.mode === "years" || raw?.mode === "specific_date" ? raw.mode : "indefinite";
  const indefiniteDisplayMode = raw?.indefiniteDisplayMode === "empty" || raw?.indefiniteDisplayMode === "indefinite_label" || raw?.indefiniteDisplayMode === "custom_text" ? raw.indefiniteDisplayMode : "indefinite_label";
  const amount = mode === "days" || mode === "months" || mode === "years" ? Math.max(1, Math.min(36500, Math.floor(Number(raw?.amount || 1)))) : void 0;
  const timezone = isValidIanaTimezone(raw?.timezone) ? raw.timezone.trim() : DEFAULT_INSTITUTIONAL_TIMEZONE;
  return {
    mode,
    ...amount !== void 0 ? { amount } : {},
    timezone,
    indefiniteDisplayMode,
    indefiniteCustomText: typeof raw?.indefiniteCustomText === "string" ? raw.indefiniteCustomText.trim().slice(0, 120) : "Vigencia indefinida",
    allowManualOverride: raw?.allowManualOverride === true
  };
}
function addCalendarDaysToIsoDate(isoDate, days) {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;
  const utc = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return formatIsoDatePartsToCanonical({
    year: utc.getUTCFullYear(),
    month: utc.getUTCMonth() + 1,
    day: utc.getUTCDate()
  });
}
function addCalendarMonthsToIsoDate(isoDate, months) {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;
  const totalMonths = parts.year * 12 + (parts.month - 1) + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonth = totalMonths % 12 + 1;
  const clampedDay = Math.min(parts.day, daysInCalendarMonth(targetYear, targetMonth));
  return formatIsoDatePartsToCanonical({
    year: targetYear,
    month: targetMonth,
    day: clampedDay
  });
}
function addCalendarYearsToIsoDate(isoDate, years) {
  const parts = parseIsoDateParts(isoDate);
  if (!parts) return isoDate;
  const targetYear = parts.year + years;
  const clampedDay = Math.min(parts.day, daysInCalendarMonth(targetYear, parts.month));
  return formatIsoDatePartsToCanonical({
    year: targetYear,
    month: parts.month,
    day: clampedDay
  });
}
function computeDocumentExpirationDate(input) {
  const startParts = parseIsoDateParts(input.startDateISO);
  if (!startParts) {
    return {
      valid: false,
      startDateISO: input.startDateISO,
      expiresAtISO: "",
      mode: "indefinite",
      reason: "La fecha de inicio o emisi\xF3n no tiene un formato calendario v\xE1lido (YYYY-MM-DD)."
    };
  }
  const canonicalStart = formatIsoDatePartsToCanonical(startParts);
  const cfg = normalizeDocumentValidityConfig(input.config);
  if (cfg.mode === "indefinite") {
    return {
      valid: true,
      startDateISO: canonicalStart,
      expiresAtISO: "",
      mode: "indefinite"
    };
  }
  if (cfg.mode === "days") {
    const amount = Math.max(1, Math.floor(cfg.amount || 1));
    return {
      valid: true,
      startDateISO: canonicalStart,
      expiresAtISO: addCalendarDaysToIsoDate(canonicalStart, amount),
      mode: "days"
    };
  }
  if (cfg.mode === "months") {
    const amount = Math.max(1, Math.floor(cfg.amount || 1));
    return {
      valid: true,
      startDateISO: canonicalStart,
      expiresAtISO: addCalendarMonthsToIsoDate(canonicalStart, amount),
      mode: "months"
    };
  }
  if (cfg.mode === "years") {
    const amount = Math.max(1, Math.floor(cfg.amount || 1));
    return {
      valid: true,
      startDateISO: canonicalStart,
      expiresAtISO: addCalendarYearsToIsoDate(canonicalStart, amount),
      mode: "years"
    };
  }
  const specificRaw = (input.specificExpirationDateISO || "").trim();
  const specificParts = parseIsoDateParts(specificRaw);
  if (!specificParts) {
    return {
      valid: false,
      startDateISO: canonicalStart,
      expiresAtISO: "",
      mode: "specific_date",
      reason: "Este servicio exige indicar una fecha determinada de vencimiento v\xE1lida (YYYY-MM-DD)."
    };
  }
  const canonicalSpecific = formatIsoDatePartsToCanonical(specificParts);
  if (canonicalSpecific < canonicalStart) {
    return {
      valid: false,
      startDateISO: canonicalStart,
      expiresAtISO: "",
      mode: "specific_date",
      reason: `La fecha de vencimiento (${canonicalSpecific}) no puede ser anterior a la fecha de emisi\xF3n (${canonicalStart}).`
    };
  }
  return {
    valid: true,
    startDateISO: canonicalStart,
    expiresAtISO: canonicalSpecific,
    mode: "specific_date"
  };
}
function formatValiditySummary(config, expiresAtISO, dateConfig) {
  const cfg = normalizeDocumentValidityConfig(config);
  if (cfg.mode === "indefinite") {
    if (cfg.indefiniteDisplayMode === "custom_text" && cfg.indefiniteCustomText) {
      return cfg.indefiniteCustomText;
    }
    return "Vigencia indefinida";
  }
  if (cfg.mode === "days") {
    const n = Math.max(1, cfg.amount || 1);
    return n === 1 ? "1 d\xEDa" : `${n} d\xEDas`;
  }
  if (cfg.mode === "months") {
    const n = Math.max(1, cfg.amount || 1);
    return n === 1 ? "1 mes" : `${n} meses`;
  }
  if (cfg.mode === "years") {
    const n = Math.max(1, cfg.amount || 1);
    return n === 1 ? "1 a\xF1o" : `${n} a\xF1os`;
  }
  if (expiresAtISO && isValidIsoDateString(expiresAtISO)) {
    return `Hasta el ${formatIsoDateWithConfig(expiresAtISO, dateConfig)}`;
  }
  return "Fecha determinada";
}
function resolveExpirationVariableDisplay(expiresAtISO, validityConfig, dateConfig) {
  const cleanExp = typeof expiresAtISO === "string" ? expiresAtISO.trim() : "";
  if (cleanExp && isValidIsoDateString(cleanExp)) {
    return formatIsoDateWithConfig(cleanExp, dateConfig);
  }
  const cfg = normalizeDocumentValidityConfig(validityConfig);
  if (cfg.indefiniteDisplayMode === "empty") {
    return "";
  }
  if (cfg.indefiniteDisplayMode === "custom_text") {
    return cfg.indefiniteCustomText || "";
  }
  return "Vigencia indefinida";
}

// server/routes/api.ts
function isPrivateOrLocalHost(hostname) {
  const lower = hostname.toLowerCase();
  if (lower === "localhost" || lower.endsWith(".local") || lower === "metadata.google.internal") {
    return true;
  }
  if (net.isIP(lower)) {
    if (lower === "127.0.0.1" || lower === "::1" || lower.startsWith("10.") || lower.startsWith("192.168.") || lower.startsWith("169.254.") || lower.startsWith("fc") || lower.startsWith("fd") || lower.startsWith("fe80:")) {
      return true;
    }
    const octets = lower.split(".").map(Number);
    if (octets.length === 4 && octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) {
      return true;
    }
  }
  return false;
}
function validateSafeExternalUrl(rawUrl) {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: true };
  }
  if (trimmed.length > 2048) {
    return { valid: false, reason: "La URL supera la longitud m\xE1xima permitida." };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: "Formato de URL inv\xE1lido." };
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return { valid: false, reason: "Solo se permiten enlaces HTTP o HTTPS." };
  }
  const isPortalMediaLocalPath = (parsed.hostname.toLowerCase() === "localhost" || parsed.hostname === "127.0.0.1") && parsed.pathname.startsWith("/api/media/");
  if (!isPortalMediaLocalPath && isPrivateOrLocalHost(parsed.hostname)) {
    return { valid: false, reason: "No se permiten direcciones locales o privadas." };
  }
  return { valid: true };
}
function extractCookieValue(req, cookieName) {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return "";
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === cookieName) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return part.slice(eqIdx + 1).trim();
      }
    }
  }
  return "";
}
function isHttpsRequest(req) {
  const xfProto = req.headers["x-forwarded-proto"];
  if (typeof xfProto === "string" && xfProto.toLowerCase().includes("https")) {
    return true;
  }
  return req.secure;
}
function isResourceWithinValidityDates(validFrom, validUntil) {
  const todayISO = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  const from = typeof validFrom === "string" ? validFrom.trim().slice(0, 10) : "";
  const until = typeof validUntil === "string" ? validUntil.trim().slice(0, 10) : "";
  if (from && todayISO < from) {
    return { valid: false, reason: `El recurso a\xFAn no entra en vigencia (vigente desde ${from}).` };
  }
  if (until && todayISO > until) {
    return { valid: false, reason: `El recurso expir\xF3 su fecha de vigencia (${until}).` };
  }
  return { valid: true };
}
function buildIntegrityTuple(input) {
  const canonicalPayload = JSON.stringify({
    folio: (input.folio || "").slice(0, 64),
    documentNumber: (input.documentNumber || "").slice(0, 64),
    title: input.title.slice(0, 200),
    category: input.category.slice(0, 64),
    issuingAuthority: input.issuingAuthority.slice(0, 160),
    issueDate: input.issueDate.slice(0, 40),
    expiresAtISO: (input.expiresAtISO || "").slice(0, 40),
    issuedByUid: input.uid,
    nonce: crypto3.randomBytes(4).toString("hex")
  });
  const sha256Checksum = crypto3.createHash("sha256").update(canonicalPayload).digest("hex");
  const verificationCode = `UNF-${crypto3.randomBytes(6).toString("hex").toUpperCase()}`;
  return { sha256Checksum, verificationCode };
}
function formatServerFolio(input) {
  const cleanPrefix = (input.prefix || "UNX-DOC").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "-") || "UNX-DOC";
  const padWidth = Math.min(8, Math.max(2, Math.floor(input.padding || 4)));
  const seqStr = String(input.sequenceNumber).padStart(padWidth, "0");
  const yyyy = String(input.year);
  const yy = yyyy.slice(-2);
  const pattern = (input.pattern || "{PREFIX}-{YYYY}-{SEQ}").trim();
  const raw = pattern.replace(/\{PREFIX\}/gi, cleanPrefix).replace(/\{YYYY\}/gi, yyyy).replace(/\{YY\}/gi, yy).replace(/\{SEQ\}/gi, seqStr).replace(/\{NNN\}/gi, seqStr);
  return raw.replace(/[^a-zA-Z0-9_-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
}
function createApiRouter() {
  const router = express.Router();
  router.get("/health", (_req, res) => {
    res.json({
      ok: true,
      service: "unifexia-institutional-portal",
      timestamp: (/* @__PURE__ */ new Date()).toISOString()
    });
  });
  router.post(
    "/auth/media-session",
    verifyBearerToken,
    (req, res) => {
      const token = req.rawBearerToken || "";
      const secure = isHttpsRequest(req);
      const attrs = [
        `unifexia_media_token=${encodeURIComponent(token)}`,
        "Path=/api/media",
        "HttpOnly",
        "Max-Age=3300",
        secure ? "SameSite=None" : "SameSite=Lax"
      ];
      if (secure) {
        attrs.push("Secure");
      }
      res.setHeader("Set-Cookie", attrs.join("; "));
      res.json({ ok: true });
    }
  );
  router.post("/auth/media-session/clear", (req, res) => {
    const secure = isHttpsRequest(req);
    const attrs = [
      "unifexia_media_token=",
      "Path=/api/media",
      "HttpOnly",
      "Max-Age=0",
      secure ? "SameSite=None" : "SameSite=Lax"
    ];
    if (secure) {
      attrs.push("Secure");
    }
    res.setHeader("Set-Cookie", attrs.join("; "));
    res.json({ ok: true });
  });
  router.get("/media/:mediaId", async (req, res) => {
    const mediaId = typeof req.params.mediaId === "string" ? req.params.mediaId.trim() : "";
    if (!mediaId || !/^[a-zA-Z0-9_-]{3,128}$/.test(mediaId)) {
      res.status(400).json({ error: "Identificador multimedia inv\xE1lido." });
      return;
    }
    const authHeader = req.headers.authorization;
    const headerToken = authHeader && authHeader.startsWith("Bearer ") ? authHeader.slice("Bearer ".length).trim() : "";
    const cookieToken = extractCookieValue(req, "unifexia_media_token");
    const rawCandidateToken = headerToken || cookieToken;
    let validToken;
    if (rawCandidateToken) {
      try {
        await getFirebaseAdminAuth().verifyIdToken(rawCandidateToken);
        validToken = rawCandidateToken;
      } catch {
        validToken = void 0;
      }
    }
    const docRes = await fetchFirestoreRestDocWithStatus(
      "portalMedia",
      mediaId,
      validToken
    );
    if (docRes.status === 404) {
      res.status(404).json({ error: "El recurso multimedia solicitado no existe." });
      return;
    }
    if (docRes.status === 401 || docRes.status === 403 || !docRes.data) {
      res.status(validToken ? 403 : 401).json({
        error: "No cuenta con autorizaci\xF3n para acceder a este archivo."
      });
      return;
    }
    const mediaDoc = docRes.data;
    const allowedMime = /* @__PURE__ */ new Set([
      "application/pdf",
      "image/png",
      "image/jpeg",
      "image/webp"
    ]);
    const contentType = typeof mediaDoc.contentType === "string" && allowedMime.has(mediaDoc.contentType) ? mediaDoc.contentType : "application/octet-stream";
    const rawFileName = typeof mediaDoc.fileName === "string" && mediaDoc.fileName.trim() ? mediaDoc.fileName.trim() : "archivo";
    const safeFileName = rawFileName.replace(/["\\\r\n]/g, "_").slice(0, 120);
    const chunkCount = typeof mediaDoc.chunkCount === "number" && Number.isFinite(mediaDoc.chunkCount) ? Math.max(0, Math.min(40, Math.floor(mediaDoc.chunkCount))) : 0;
    const isPublic = mediaDoc.isPublic === true;
    let binaryBuffer;
    if (chunkCount === 0) {
      const b64 = typeof mediaDoc.base64Data === "string" ? mediaDoc.base64Data : "";
      if (!b64) {
        res.status(404).json({ error: "El contenido del archivo est\xE1 vac\xEDo." });
        return;
      }
      binaryBuffer = Buffer.from(b64, "base64");
    } else {
      const chunkBuffers = new Array(chunkCount);
      const concurrency = 6;
      for (let start = 0; start < chunkCount; start += concurrency) {
        const end = Math.min(chunkCount, start + concurrency);
        const batchIndices = [];
        for (let idx = start; idx < end; idx += 1) {
          batchIndices.push(idx);
        }
        const results = await Promise.all(
          batchIndices.map(
            (idx) => fetchFirestoreRestDocWithStatus(
              "portalMediaChunks",
              `${mediaId}_c${idx}`,
              validToken
            )
          )
        );
        for (let offset = 0; offset < results.length; offset += 1) {
          const item = results[offset];
          if (item.status !== 200 || !item.data || typeof item.data.base64Data !== "string") {
            res.status(item.status === 401 || item.status === 403 ? item.status : 502).json({
              error: "No fue posible reconstruir completamente el archivo multimedia."
            });
            return;
          }
          chunkBuffers[batchIndices[offset]] = Buffer.from(item.data.base64Data, "base64");
        }
      }
      binaryBuffer = Buffer.concat(chunkBuffers);
    }
    res.setHeader("Content-Type", contentType);
    res.setHeader("Content-Length", String(binaryBuffer.length));
    res.setHeader("Content-Disposition", `inline; filename="${safeFileName}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    if (isPublic) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      res.setHeader("Access-Control-Allow-Origin", "*");
    } else {
      res.setHeader("Cache-Control", "private, max-age=300");
    }
    res.status(200).send(binaryBuffer);
  });
  router.get("/system/capabilities", async (_req, res) => {
    const config = loadFirebaseAppletConfig();
    const setupLocked = await isRemoteOrLocalSetupLocked();
    res.json({
      authProvider: "firebase-auth",
      firebaseAdminInitialized: true,
      tokenVerificationOnServer: true,
      adminBackendVerification: true,
      firestoreDatabaseId: config.firestoreDatabaseId,
      storageBucketConfigured: Boolean(config.storageBucket),
      adminSdkFirestoreEnabled: process.env.ENABLE_ADMIN_SDK_FIRESTORE === "true",
      setupLocked,
      bootstrapSecretConfigured: isBootstrapSecretConfigured(),
      emailPasswordProviderNote: "Acceso institucional mediante Firebase Auth (Google o Correo/Contrase\xF1a con verificaci\xF3n obligatoria).",
      storageRulesNote: config.storageBucket ? "Firebase Storage configurado con reglas institucionales." : "Bucket de Storage administrado por Firebase Applet Config.",
      notes: [
        "La verificaci\xF3n criptogr\xE1fica RS256 de tokens de identidad se ejecuta en Express con las claves p\xFAblicas oficiales de Firebase Auth.",
        "La autorizaci\xF3n administrativa por 4 categor\xEDas oficiales en 2 naturalezas institucionales y permisos granulares se valida en backend sobre /admins/{uid} y en firestore.rules.",
        "El Centro de Firmas y Sellos valida vigencia y estado activo antes de emitir documentos oficiales."
      ]
    });
  });
  router.get("/admin/setup-status", async (req, res) => {
    const setupLocked = await isRemoteOrLocalSetupLocked();
    const bootstrapSecretRequired = isBootstrapSecretConfigured();
    let eligibleForInitialSetup = false;
    const authHeader = req.headers.authorization;
    if (!setupLocked && authHeader && authHeader.startsWith("Bearer ")) {
      const token = authHeader.slice("Bearer ".length).trim();
      if (token) {
        try {
          const decoded = await getFirebaseAdminAuth().verifyIdToken(token);
          const ownerEmail = getInitialOwnerEmail();
          eligibleForInitialSetup = Boolean(decoded.email_verified) && Boolean(decoded.email) && decoded.email.trim().toLowerCase() === ownerEmail;
        } catch {
          eligibleForInitialSetup = false;
        }
      }
    }
    res.json({
      setupLocked,
      bootstrapSecretRequired,
      eligibleForInitialSetup
    });
  });
  router.post(
    "/admin/setup/initialize",
    verifyBearerToken,
    async (req, res) => {
      const setupLocked = await isRemoteOrLocalSetupLocked();
      if (setupLocked) {
        res.status(403).json({
          error: "La configuraci\xF3n inicial del Administrador Maestro se encuentra permanentemente bloqueada."
        });
        return;
      }
      const user = req.authUser;
      const callerEmail = (user.email || "").trim().toLowerCase();
      const expectedOwnerEmail = getInitialOwnerEmail();
      if (!callerEmail || callerEmail !== expectedOwnerEmail) {
        res.status(403).json({
          error: "Esta cuenta no est\xE1 autorizada para ejecutar el establecimiento inicial del Administrador Maestro."
        });
        return;
      }
      const body = req.body || {};
      const bootstrapSecret = typeof body.bootstrapSecret === "string" ? body.bootstrapSecret : "";
      if (!verifyBootstrapSecretIfConfigured(bootstrapSecret)) {
        res.status(403).json({
          error: "La clave de inicializaci\xF3n institucional proporcionada es incorrecta."
        });
        return;
      }
      const operatorName = typeof body.operatorName === "string" ? body.operatorName.trim().slice(0, 120) : "";
      if (operatorName.length < 2) {
        res.status(400).json({
          error: "Debe especificar el nombre del operador autorizado responsable."
        });
        return;
      }
      const rawRecoveryEmail = typeof body.recoveryEmail === "string" ? body.recoveryEmail.trim().toLowerCase() : "";
      const recoveryEmail = rawRecoveryEmail || callerEmail;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail)) {
        res.status(400).json({
          error: "El correo electr\xF3nico de recuperaci\xF3n indicado no tiene un formato v\xE1lido."
        });
        return;
      }
      const recoveryKey = prepareInitialRecoveryCredential({
        masterAdminUid: user.uid,
        masterAdminEmail: callerEmail,
        recoveryEmail
      });
      res.json({
        ok: true,
        recoveryKey,
        setupPayload: {
          masterAdminUid: user.uid,
          masterAdminEmail: callerEmail,
          operatorName,
          operatorEmail: callerEmail,
          recoveryEmail,
          initializedAtISO: (/* @__PURE__ */ new Date()).toISOString()
        }
      });
    }
  );
  router.post(
    "/admin/setup/confirm-lock",
    verifyBearerToken,
    async (req, res) => {
      const user = req.authUser;
      const verification = await verifyMasterAdminDocsInFirestore(
        user.uid,
        req.rawBearerToken
      );
      if (!verification.ok) {
        res.status(409).json({
          error: "No se pudo confirmar el bloqueo de configuraci\xF3n inicial en Firestore. Verifique la persistencia en /systemSetup y /admins."
        });
        return;
      }
      markServerSetupLocked({
        masterAdminUid: user.uid,
        masterAdminEmail: user.email || verification.email || getInitialOwnerEmail()
      });
      res.json({ ok: true, setupLocked: true });
    }
  );
  router.post(
    "/admin/recover-access",
    verifyBearerToken,
    (req, res) => {
      const user = req.authUser;
      const body = req.body || {};
      const candidateKey = typeof body.recoveryKey === "string" ? body.recoveryKey.trim() : "";
      if (!candidateKey) {
        res.status(400).json({
          error: "Debe proporcionar la clave de recuperaci\xF3n institucional."
        });
        return;
      }
      const result = verifyAndConsumeRecoveryKey({
        candidateKey,
        callerUid: user.uid,
        callerEmail: user.email || ""
      });
      if (!result.ok) {
        res.status(result.status).json({ error: result.error });
        return;
      }
      res.json({
        ok: true,
        newRecoveryKey: result.newRecoveryKey,
        recoveryEmail: result.recoveryEmail,
        masterAdminUid: user.uid,
        masterAdminEmail: (user.email || "").toLowerCase()
      });
    }
  );
  router.post(
    "/admin/recovery/rotate-key",
    verifyBearerToken,
    requireAdminAuthorization("settings"),
    (req, res) => {
      const user = req.authUser;
      const body = req.body || {};
      const rawRecoveryEmail = typeof body.recoveryEmail === "string" ? body.recoveryEmail.trim().toLowerCase() : "";
      const recoveryEmail = rawRecoveryEmail || (user.email || "").toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail)) {
        res.status(400).json({
          error: "El correo electr\xF3nico de recuperaci\xF3n indicado es inv\xE1lido."
        });
        return;
      }
      const recoveryKey = rotateAdminRecoveryKey({
        actorUid: user.uid,
        actorEmail: user.email || "",
        recoveryEmail
      });
      res.json({
        ok: true,
        recoveryKey,
        recoveryEmail
      });
    }
  );
  router.post(
    "/auth/verify-session",
    verifyBearerToken,
    (req, res) => {
      const user = req.authUser;
      res.json({
        verified: true,
        uid: user.uid,
        email: user.email || null,
        emailVerified: Boolean(user.email_verified),
        signInProvider: user.firebase?.sign_in_provider || null
      });
    }
  );
  router.post(
    "/admin/verify-access",
    verifyBearerToken,
    async (req, res) => {
      const body = req.body || {};
      const requestedModuleRaw = typeof body.module === "string" ? body.module.trim() : "";
      const requireStrict = body.strict === true;
      const authorization = await resolveServerAdminAuthorization(
        req.authUser,
        req.rawBearerToken
      );
      if (!authorization.authorized) {
        if (requireStrict) {
          res.status(403).json({
            ...authorization,
            error: "Acceso administrativo denegado para esta cuenta."
          });
          return;
        }
        res.json(authorization);
        return;
      }
      if (requestedModuleRaw && ADMIN_MODULE_KEYS.includes(requestedModuleRaw)) {
        const modKey = requestedModuleRaw;
        if ((modKey === "settings" || modKey === "authorities") && authorization.adminCategory !== "master_admin") {
          res.status(403).json({
            authorized: false,
            adminCategory: authorization.adminCategory,
            error: "Permiso denegado: la administraci\xF3n de Autoridades, cuentas y configuraci\xF3n es exclusiva del Administrador Maestro."
          });
          return;
        }
        if (!authorization.modules[modKey]) {
          res.status(403).json({
            authorized: false,
            adminCategory: authorization.adminCategory,
            error: `Permiso denegado para el m\xF3dulo administrativo "${modKey}".`
          });
          return;
        }
      }
      res.json(authorization);
    }
  );
  router.post(
    "/admin/authorities/validate-config",
    verifyBearerToken,
    requireAdminAuthorization("authorities"),
    async (req, res) => {
      const callerUid = req.authUser.uid;
      const body = req.body || {};
      const actionRaw = typeof body.action === "string" ? body.action.trim() : "";
      if (!["create", "update", "toggle_active", "revoke", "delete_institutional"].includes(
        actionRaw
      )) {
        res.status(400).json({ error: "Acci\xF3n administrativa de Autoridades inv\xE1lida." });
        return;
      }
      const action = actionRaw;
      const targetUid = typeof body.targetUid === "string" ? body.targetUid.trim() : "";
      if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
        res.status(400).json({ error: "El UID objetivo tiene un formato inv\xE1lido." });
        return;
      }
      const accountNature = body.accountNature === "institutional" || body.accountNature === "personal_holder" ? body.accountNature : null;
      if (!accountNature) {
        res.status(400).json({
          error: "Debe especificar una naturaleza de cuenta v\xE1lida (institutional o personal_holder)."
        });
        return;
      }
      const validCategories = [
        "master_admin",
        "technical_admin",
        "governmental_admin",
        "honorific_admin"
      ];
      const adminCategoryRaw = typeof body.adminCategory === "string" ? body.adminCategory.trim() : "";
      if (!validCategories.includes(adminCategoryRaw)) {
        res.status(400).json({ error: "Categor\xEDa administrativa inv\xE1lida." });
        return;
      }
      const adminCategory = adminCategoryRaw;
      const compatible = accountNature === "institutional" && (adminCategory === "master_admin" || adminCategory === "technical_admin") || accountNature === "personal_holder" && (adminCategory === "governmental_admin" || adminCategory === "honorific_admin");
      if (!compatible) {
        res.status(400).json({
          error: "Combinaci\xF3n incompatible entre naturaleza de cuenta y categor\xEDa administrativa."
        });
        return;
      }
      const isActive = body.isActive === true;
      if (targetUid === callerUid) {
        if (action === "revoke" || action === "delete_institutional" || action === "toggle_active" && !isActive || action === "update" && (adminCategory !== "master_admin" || !isActive)) {
          res.status(403).json({
            error: "Por seguridad institucional no puede degradar, inhabilitar, retirar ni eliminar su propia cuenta de Administrador Maestro en sesi\xF3n."
          });
          return;
        }
      }
      const rawModules = body.modules && typeof body.modules === "object" ? body.modules : {};
      const rawGranular = body.granularPermissions && typeof body.granularPermissions === "object" ? body.granularPermissions : {};
      const sanitizedModules = {
        dashboard: adminCategory === "master_admin" ? true : Boolean(rawModules.dashboard),
        applications: adminCategory === "master_admin" ? true : Boolean(rawModules.applications),
        documents: adminCategory === "master_admin" ? true : Boolean(rawModules.documents),
        laws: adminCategory === "master_admin" ? true : Boolean(rawModules.laws),
        calls: adminCategory === "master_admin" ? true : Boolean(rawModules.calls),
        newspaper: adminCategory === "master_admin" ? true : Boolean(rawModules.newspaper),
        communications: adminCategory === "master_admin" ? true : Boolean(rawModules.communications),
        documentary_office: adminCategory === "master_admin" ? true : Boolean(rawModules.documentary_office),
        authorities: adminCategory === "master_admin",
        registry: adminCategory === "master_admin" ? true : Boolean(rawModules.registry),
        statuses: adminCategory === "master_admin" ? true : Boolean(rawModules.statuses),
        settings: adminCategory === "master_admin"
      };
      const sanitizedGranularPermissions = adminCategory === "master_admin" ? {
        manageIssuersAndSeals: true,
        createIssuingActors: true,
        editIssuingActors: true,
        registerGraphicSignatures: true,
        editGraphicSignatures: true,
        registerInstitutionalSeals: true,
        editInstitutionalSeals: true,
        suspendReactivateIssuingResources: true,
        deleteIssuingResources: true,
        viewIssuingHistory: true,
        manageDocumentServices: true,
        issueManualDocuments: true,
        approveDocuments: true,
        annulDocuments: true,
        reissueDocuments: true,
        manageCalls: true,
        evaluateCalls: true,
        publishCallResults: true,
        editNewspaperArticles: true,
        reviewApproveNewspaper: true,
        publishScheduleNewspaper: true,
        manageNewspaperCatalog: true,
        manageNewspaperFrontpage: true,
        editCommunications: true,
        reviewApproveCommunications: true,
        publishScheduleCommunications: true,
        manageCommunicationAudiences: true,
        manageCommunicationCatalog: true
      } : {
        manageIssuersAndSeals: sanitizedModules.documentary_office && Boolean(rawGranular.manageIssuersAndSeals),
        createIssuingActors: sanitizedModules.documentary_office && Boolean(rawGranular.createIssuingActors),
        editIssuingActors: sanitizedModules.documentary_office && Boolean(rawGranular.editIssuingActors),
        registerGraphicSignatures: sanitizedModules.documentary_office && Boolean(rawGranular.registerGraphicSignatures),
        editGraphicSignatures: sanitizedModules.documentary_office && Boolean(rawGranular.editGraphicSignatures),
        registerInstitutionalSeals: sanitizedModules.documentary_office && Boolean(rawGranular.registerInstitutionalSeals),
        editInstitutionalSeals: sanitizedModules.documentary_office && Boolean(rawGranular.editInstitutionalSeals),
        suspendReactivateIssuingResources: sanitizedModules.documentary_office && Boolean(rawGranular.suspendReactivateIssuingResources),
        deleteIssuingResources: sanitizedModules.documentary_office && Boolean(rawGranular.deleteIssuingResources),
        viewIssuingHistory: sanitizedModules.documentary_office && Boolean(rawGranular.viewIssuingHistory),
        manageDocumentServices: sanitizedModules.documents && Boolean(rawGranular.manageDocumentServices),
        issueManualDocuments: sanitizedModules.documents && Boolean(rawGranular.issueManualDocuments),
        approveDocuments: (sanitizedModules.documents || sanitizedModules.applications) && Boolean(rawGranular.approveDocuments),
        annulDocuments: sanitizedModules.documents && Boolean(rawGranular.annulDocuments),
        reissueDocuments: sanitizedModules.documents && Boolean(rawGranular.reissueDocuments),
        manageCalls: sanitizedModules.calls && Boolean(rawGranular.manageCalls),
        evaluateCalls: sanitizedModules.calls && Boolean(rawGranular.evaluateCalls),
        publishCallResults: sanitizedModules.calls && Boolean(rawGranular.publishCallResults),
        editNewspaperArticles: sanitizedModules.newspaper && Boolean(rawGranular.editNewspaperArticles),
        reviewApproveNewspaper: sanitizedModules.newspaper && Boolean(rawGranular.reviewApproveNewspaper),
        publishScheduleNewspaper: sanitizedModules.newspaper && Boolean(rawGranular.publishScheduleNewspaper),
        manageNewspaperCatalog: sanitizedModules.newspaper && Boolean(rawGranular.manageNewspaperCatalog),
        manageNewspaperFrontpage: sanitizedModules.newspaper && Boolean(rawGranular.manageNewspaperFrontpage),
        editCommunications: sanitizedModules.communications && Boolean(rawGranular.editCommunications),
        reviewApproveCommunications: sanitizedModules.communications && Boolean(rawGranular.reviewApproveCommunications),
        publishScheduleCommunications: sanitizedModules.communications && Boolean(rawGranular.publishScheduleCommunications),
        manageCommunicationAudiences: sanitizedModules.communications && Boolean(rawGranular.manageCommunicationAudiences),
        manageCommunicationCatalog: sanitizedModules.communications && Boolean(rawGranular.manageCommunicationCatalog)
      };
      const adminsResult = await listAdminsViaRest(req.rawBearerToken);
      if (!adminsResult.ok) {
        res.status(502).json({
          error: "No fue posible consultar el registro administrativo para validar reglas de protecci\xF3n."
        });
        return;
      }
      const existingTarget = adminsResult.admins.find((adm) => adm.uid === targetUid);
      const existingCategory = existingTarget ? normalizeServerAdminCategory(
        typeof existingTarget.adminCategory === "string" ? existingTarget.adminCategory : void 0,
        typeof existingTarget.roleLevel === "string" ? existingTarget.roleLevel : void 0
      ) : "none";
      const existingWasActiveMaster = Boolean(existingTarget?.isActive) && existingCategory === "master_admin";
      const removesMasterContinuity = existingWasActiveMaster && (action === "revoke" || action === "delete_institutional" || action === "toggle_active" && !isActive || action === "update" && (adminCategory !== "master_admin" || !isActive));
      if (removesMasterContinuity) {
        const otherActiveMasters = adminsResult.admins.filter((adm) => {
          if (adm.uid === targetUid || adm.isActive !== true) return false;
          const cat = normalizeServerAdminCategory(
            typeof adm.adminCategory === "string" ? adm.adminCategory : void 0,
            typeof adm.roleLevel === "string" ? adm.roleLevel : void 0
          );
          return cat === "master_admin";
        });
        if (otherActiveMasters.length === 0) {
          res.status(409).json({
            error: "Protecci\xF3n institucional: no puede inhabilitar, degradar, retirar ni eliminar al \xFAnico Administrador Maestro activo."
          });
          return;
        }
      }
      if (action === "delete_institutional") {
        if (accountNature !== "institutional") {
          res.status(400).json({
            error: "Las cuentas con titular personal no se eliminan; utilice el retiro de condici\xF3n administrativa."
          });
          return;
        }
        const reasons = [];
        const bootstrapDoc = await fetchFirestoreRestDoc(
          "systemSetup",
          "adminBootstrap",
          req.rawBearerToken
        );
        if (bootstrapDoc && bootstrapDoc.masterAdminUid === targetUid) {
          reasons.push("La cuenta figura como titular maestro en systemSetup/adminBootstrap.");
        }
        const [
          docsIssued,
          docsManaged,
          servicesCreated,
          callsCreated,
          appsSubmitted,
          appsReviewed,
          lawsCreated,
          newsCreated,
          commsCreated,
          logsActor,
          logsTarget
        ] = await Promise.all([
          runFirestoreEqualityQuery("documents", "issuedByUid", targetUid, req.rawBearerToken, 1),
          runFirestoreEqualityQuery(
            "documents",
            "managedByAdminUid",
            targetUid,
            req.rawBearerToken,
            1
          ),
          runFirestoreEqualityQuery(
            "documentServices",
            "createdByUid",
            targetUid,
            req.rawBearerToken,
            1
          ),
          runFirestoreEqualityQuery("calls", "createdByUid", targetUid, req.rawBearerToken, 1),
          runFirestoreEqualityQuery(
            "applications",
            "submittedByAdminUid",
            targetUid,
            req.rawBearerToken,
            1
          ),
          runFirestoreEqualityQuery(
            "applications",
            "reviewerUid",
            targetUid,
            req.rawBearerToken,
            1
          ),
          runFirestoreEqualityQuery(
            "lawsAndDecrees",
            "createdByUid",
            targetUid,
            req.rawBearerToken,
            1
          ),
          runFirestoreEqualityQuery(
            "newsArticles",
            "createdByUid",
            targetUid,
            req.rawBearerToken,
            1
          ),
          runFirestoreEqualityQuery(
            "communications",
            "createdByUid",
            targetUid,
            req.rawBearerToken,
            1
          ),
          runFirestoreEqualityQuery("auditLogs", "actorUid", targetUid, req.rawBearerToken, 1),
          runFirestoreEqualityQuery("auditLogs", "targetId", targetUid, req.rawBearerToken, 1)
        ]);
        const queries = [
          docsIssued,
          docsManaged,
          servicesCreated,
          callsCreated,
          appsSubmitted,
          appsReviewed,
          lawsCreated,
          newsCreated,
          commsCreated,
          logsActor,
          logsTarget
        ];
        if (queries.some((q) => Boolean(q.error))) {
          res.status(502).json({
            error: "No fue posible completar la verificaci\xF3n hist\xF3rica de dependencias en Firestore."
          });
          return;
        }
        if (docsIssued.count + docsManaged.count > 0) {
          reasons.push("registra participaci\xF3n en documentos oficiales");
        }
        if (servicesCreated.count > 0) {
          reasons.push("cre\xF3 servicios documentales");
        }
        if (callsCreated.count > 0) {
          reasons.push("cre\xF3 convocatorias institucionales");
        }
        if (appsSubmitted.count + appsReviewed.count > 0) {
          reasons.push("intervino en solicitudes o tr\xE1mites");
        }
        if (lawsCreated.count + newsCreated.count + commsCreated.count > 0) {
          reasons.push("registra autor\xEDa en normas o publicaciones");
        }
        if (logsActor.count + logsTarget.count > 0) {
          reasons.push("mantiene asientos en la bit\xE1cora inmutable de auditor\xEDa");
        }
        res.json({
          ok: true,
          sanitizedCategory: adminCategory,
          sanitizedModules,
          sanitizedGranularPermissions,
          canDelete: reasons.length === 0,
          reasons
        });
        return;
      }
      res.json({
        ok: true,
        sanitizedCategory: adminCategory,
        sanitizedModules,
        sanitizedGranularPermissions
      });
    }
  );
  const handleAllocateServiceIdentifiers = async (req, res) => {
    const adminAuth = req.adminAuth;
    const callerUid = req.authUser.uid;
    if (!adminAuth.isRootAdmin) {
      if (!adminAuth.modules.documents && !adminAuth.modules.documentary_office) {
        res.status(403).json({
          error: "Acceso denegado. Se requiere autorizaci\xF3n en Documentaci\xF3n."
        });
        return;
      }
      const hasIssuerPerm = adminAuth.granularPermissions.issueManualDocuments || adminAuth.granularPermissions.approveDocuments || adminAuth.granularPermissions.reissueDocuments;
      if (!hasIssuerPerm) {
        res.status(403).json({
          error: "No cuenta con permiso granular para asignar identificadores oficiales."
        });
        return;
      }
    }
    const body = req.body || {};
    const serviceId = typeof body.serviceId === "string" ? body.serviceId.trim() : "";
    const allowForReissue = body.allowForReissue === true;
    const specificExpirationDate = typeof body.specificExpirationDate === "string" ? body.specificExpirationDate.trim() : "";
    if (!serviceId || !/^[a-zA-Z0-9_-]{1,128}$/.test(serviceId)) {
      res.status(400).json({ error: "Identificador de servicio documental inv\xE1lido." });
      return;
    }
    const svc = await fetchFirestoreRestDoc(
      "documentServices",
      serviceId,
      req.rawBearerToken
    );
    if (!svc) {
      res.status(404).json({ error: "El servicio documental indicado no existe." });
      return;
    }
    const status = typeof svc.status === "string" ? svc.status : "";
    if (!allowForReissue && !["enabled", "published"].includes(status)) {
      res.status(403).json({
        error: `El servicio se encuentra en estado "${status}" y no puede asignar identificadores para nuevas emisiones.`
      });
      return;
    }
    const identificationMode = normalizeIdentificationMode(
      typeof svc.identificationMode === "string" ? svc.identificationMode : void 0
    );
    const usesFolio = serviceUsesFolio(identificationMode);
    const usesDocNum = serviceUsesDocumentNumber(identificationMode);
    const emissionConfig = svc.emissionConfig || {};
    const folioConfig = svc.folioConfig || {};
    const docNumConfig = normalizeDocumentNumberConfig(
      svc.documentNumberConfig || {}
    );
    const validityConfig = normalizeDocumentValidityConfig(
      svc.validityConfig || {}
    );
    const dateConfig = normalizeDateConfig(
      svc.dateConfig || {}
    );
    const serverIssuedAtISO = (/* @__PURE__ */ new Date()).toISOString();
    const serverIssueDate = getServerTodayIsoInTimezone(validityConfig.timezone);
    const todayParts = parseIsoDateParts(serverIssueDate) || {
      year: (/* @__PURE__ */ new Date()).getFullYear(),
      month: (/* @__PURE__ */ new Date()).getMonth() + 1,
      day: (/* @__PURE__ */ new Date()).getDate()
    };
    let allocatedFolio = "";
    let folioSequence = 0;
    let folioYear = todayParts.year;
    if (usesFolio) {
      const prefix = typeof folioConfig.prefix === "string" && folioConfig.prefix.trim() ? folioConfig.prefix.trim() : typeof emissionConfig.folioPrefix === "string" && emissionConfig.folioPrefix.trim() ? emissionConfig.folioPrefix.trim() : "UNX-DOC";
      const nextConsecutive = Math.max(1, Number(folioConfig.nextConsecutive || 1));
      const annualReset = folioConfig.annualReset !== false;
      for (let guard = 0; guard < 5; guard += 1) {
        const inc = await runAtomicCounterIncrement({
          serviceId,
          prefix,
          initialNextConsecutive: nextConsecutive,
          annualReset,
          resetPolicy: annualReset ? "annual" : "never",
          periodKey: annualReset ? String(todayParts.year) : "all",
          currentYear: todayParts.year,
          updatedByUid: callerUid,
          rawBearerToken: req.rawBearerToken,
          collectionName: "documentCounters"
        });
        if (!inc.ok) {
          res.status(500).json({ error: inc.error });
          return;
        }
        const candidateFolio = formatServerOrPreviewFolio(
          { ...folioConfig, prefix },
          inc.sequenceNumber,
          inc.year
        );
        const avail = await verifyFolioGlobalAvailability({
          folio: candidateFolio,
          rawBearerToken: req.rawBearerToken
        });
        if (avail.httpError) {
          res.status(502).json({
            error: `No fue posible comprobar unicidad del folio ${candidateFolio}: ${avail.httpError}`
          });
          return;
        }
        if (avail.available) {
          allocatedFolio = candidateFolio;
          folioSequence = inc.sequenceNumber;
          folioYear = inc.year;
          break;
        }
      }
      if (!allocatedFolio) {
        res.status(409).json({
          error: "Los siguientes consecutivos de folio ya existen en el registro oficial. Ajuste el consecutivo inicial en Configuraci\xF3n General del servicio."
        });
        return;
      }
    }
    let allocatedDocumentNumber = "";
    let docNumberSequence = 0;
    if (usesDocNum) {
      const periodKey = getDocumentNumberPeriodKey(
        docNumConfig.resetPolicy,
        todayParts.year,
        todayParts.month
      );
      for (let guard = 0; guard < 5; guard += 1) {
        const inc = await runAtomicCounterIncrement({
          serviceId,
          prefix: docNumConfig.prefix || "U",
          initialNextConsecutive: docNumConfig.nextConsecutive,
          annualReset: docNumConfig.resetPolicy === "annual",
          resetPolicy: docNumConfig.resetPolicy,
          periodKey,
          currentYear: todayParts.year,
          updatedByUid: callerUid,
          rawBearerToken: req.rawBearerToken,
          collectionName: "documentNumberCounters"
        });
        if (!inc.ok) {
          res.status(500).json({ error: inc.error });
          return;
        }
        const candidateDocNum = formatDocumentNumberFromConfig(
          docNumConfig,
          inc.sequenceNumber,
          { year: todayParts.year, month: todayParts.month }
        );
        const avail = await verifyDocumentNumberGlobalAvailability({
          documentNumber: candidateDocNum,
          rawBearerToken: req.rawBearerToken
        });
        if (avail.httpError) {
          res.status(502).json({ error: avail.httpError });
          return;
        }
        if (avail.available) {
          allocatedDocumentNumber = candidateDocNum;
          docNumberSequence = inc.sequenceNumber;
          break;
        }
      }
      if (!allocatedDocumentNumber) {
        res.status(409).json({
          error: "Los siguientes consecutivos de n\xFAmero de documento ya est\xE1n ocupados. Ajuste la configuraci\xF3n num\xE9rica del servicio."
        });
        return;
      }
    }
    const expEval = validityConfig.mode !== "specific_date" || specificExpirationDate ? computeDocumentExpirationDate({
      startDateISO: serverIssueDate,
      config: validityConfig,
      specificExpirationDateISO: specificExpirationDate
    }) : null;
    const expiresAtISO = expEval && expEval.valid ? expEval.expiresAtISO : "";
    const validitySummary = formatValiditySummary(validityConfig, expiresAtISO, dateConfig);
    res.json({
      ok: true,
      identificationMode,
      folio: allocatedFolio,
      documentNumber: allocatedDocumentNumber,
      sequenceNumber: folioSequence,
      docNumberSequenceNumber: docNumberSequence,
      year: folioYear,
      serverIssueDate,
      serverIssuedAtISO,
      expiresAtISO,
      validityMode: validityConfig.mode,
      validitySummary
    });
  };
  router.post(
    "/documents/next-folio",
    verifyBearerToken,
    requireAdminAuthorization(),
    handleAllocateServiceIdentifiers
  );
  router.post(
    "/documents/allocate-identifiers",
    verifyBearerToken,
    requireAdminAuthorization(),
    handleAllocateServiceIdentifiers
  );
  router.post(
    "/documents/validate-service-delete",
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req, res) => {
      const adminAuth = req.adminAuth;
      if (!adminAuth.isRootAdmin && (!adminAuth.modules.documents || !adminAuth.granularPermissions.manageDocumentServices)) {
        res.status(403).json({
          error: "No cuenta con permisos para administrar o eliminar servicios documentales."
        });
        return;
      }
      const body = req.body || {};
      const serviceId = typeof body.serviceId === "string" ? body.serviceId.trim() : "";
      if (!serviceId || !/^[a-zA-Z0-9_-]{1,128}$/.test(serviceId)) {
        res.status(400).json({ error: "Identificador de servicio inv\xE1lido." });
        return;
      }
      const svc = await fetchFirestoreRestDoc(
        "documentServices",
        serviceId,
        req.rawBearerToken
      );
      if (!svc) {
        res.status(404).json({ error: "El servicio documental no existe." });
        return;
      }
      const [docsQuery, appsQuery, counterDoc, docNumCounterDoc] = await Promise.all([
        runFirestoreEqualityQuery("documents", "serviceId", serviceId, req.rawBearerToken, 1),
        runFirestoreEqualityQuery("applications", "serviceId", serviceId, req.rawBearerToken, 1),
        fetchFirestoreRestDoc("documentCounters", serviceId, req.rawBearerToken),
        fetchFirestoreRestDoc("documentNumberCounters", serviceId, req.rawBearerToken)
      ]);
      if (docsQuery.error || appsQuery.error) {
        res.status(502).json({
          error: "No fue posible verificar dependencias hist\xF3ricas del servicio en Firestore."
        });
        return;
      }
      const issuedCounter = counterDoc ? Number(counterDoc.counter || 0) : 0;
      const issuedDocNumberCounter = docNumCounterDoc ? Number(docNumCounterDoc.counter || 0) : 0;
      const hasDocuments = docsQuery.count > 0;
      const hasApplications = appsQuery.count > 0;
      const canDelete = !hasDocuments && !hasApplications && issuedCounter <= 0 && issuedDocNumberCounter <= 0;
      const reasons = [];
      if (hasDocuments) reasons.push("existen documentos emitidos asociados");
      if (hasApplications) reasons.push("existen solicitudes hist\xF3ricas vinculadas");
      if (issuedCounter > 0) reasons.push(`se han asignado ${issuedCounter} folio(s)`);
      if (issuedDocNumberCounter > 0) {
        reasons.push(`se han asignado ${issuedDocNumberCounter} n\xFAmero(s) de documento`);
      }
      res.json({
        ok: true,
        canDelete,
        counts: {
          hasDocuments,
          hasApplications,
          issuedCounter,
          issuedDocNumberCounter
        },
        reason: canDelete ? "El servicio no registra emisiones, identificadores ni solicitudes y puede eliminarse de forma segura." : `No se puede eliminar porque ${reasons.join(", ")}. Debe usar \xABArchivar\xBB para preservar el historial institucional.`
      });
    }
  );
  router.post(
    "/documents/validate-service-config",
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req, res) => {
      const adminAuth = req.adminAuth;
      if (!adminAuth.isRootAdmin && (!adminAuth.modules.documents || !adminAuth.granularPermissions.manageDocumentServices)) {
        res.status(403).json({
          error: "Acceso denegado. Se requiere permiso granular para configurar servicios documentales."
        });
        return;
      }
      const body = req.body || {};
      const serviceId = typeof body.serviceId === "string" ? body.serviceId.trim() : "";
      const rawEffects = body.institutionalEffects && typeof body.institutionalEffects === "object" ? body.institutionalEffects : void 0;
      const normalizedEffects = normalizeServiceInstitutionalEffects(rawEffects);
      const rawIdMode = body.identificationMode;
      if (rawIdMode !== void 0 && rawIdMode !== "folio_only" && rawIdMode !== "document_number_only" && rawIdMode !== "both") {
        res.status(400).json({
          error: "Modalidad de identificaci\xF3n documental inv\xE1lida. Debe ser Solo folio, Solo n\xFAmero de documento o Ambos."
        });
        return;
      }
      const normalizedIdMode = normalizeIdentificationMode(
        typeof rawIdMode === "string" ? rawIdMode : void 0
      );
      let normalizedDocNumConfig;
      if (body.documentNumberConfig && typeof body.documentNumberConfig === "object") {
        const rawDocNum = body.documentNumberConfig;
        if (serviceUsesDocumentNumber(normalizedIdMode) && typeof rawDocNum.prefix === "string" && !rawDocNum.prefix.trim()) {
          res.status(400).json({
            error: "Cuando el servicio utiliza n\xFAmero de documento, debe especificar al menos un prefijo literal o alfanum\xE9rico."
          });
          return;
        }
        normalizedDocNumConfig = normalizeDocumentNumberConfig(rawDocNum);
      }
      let normalizedDateConfig;
      if (body.dateConfig && typeof body.dateConfig === "object") {
        normalizedDateConfig = normalizeDateConfig(
          body.dateConfig
        );
        const pattern = getPatternForDateConfig(normalizedDateConfig);
        const patternCheck = validateDateFormatPattern(pattern);
        if (!patternCheck.valid) {
          res.status(400).json({
            error: patternCheck.reason || "El formato de fecha configurado no es v\xE1lido."
          });
          return;
        }
      }
      let normalizedValidityConfig;
      if (body.validityConfig && typeof body.validityConfig === "object") {
        const rawVal = body.validityConfig;
        if (rawVal.timezone !== void 0 && typeof rawVal.timezone === "string" && rawVal.timezone.trim() && !isValidIanaTimezone(rawVal.timezone)) {
          res.status(400).json({
            error: `La zona horaria institucional "${rawVal.timezone}" no es un identificador IANA v\xE1lido.`
          });
          return;
        }
        if ((rawVal.mode === "days" || rawVal.mode === "months" || rawVal.mode === "years") && (typeof rawVal.amount !== "number" || rawVal.amount < 1 || rawVal.amount > 36500)) {
          res.status(400).json({
            error: "La duraci\xF3n de vigencia debe ser un n\xFAmero entero entre 1 y 36500."
          });
          return;
        }
        normalizedValidityConfig = normalizeDocumentValidityConfig(rawVal);
      }
      const hasEffectsInPayload = rawEffects !== void 0;
      const canConfigureStatuses = adminAuth.isRootAdmin || adminAuth.modules.statuses;
      if (hasEffectsInPayload) {
        if (serviceId) {
          const existingSvc = await fetchFirestoreRestDoc(
            "documentServices",
            serviceId,
            req.rawBearerToken
          );
          if (existingSvc) {
            const existingEffects = normalizeServiceInstitutionalEffects(
              existingSvc.institutionalEffects || void 0
            );
            const effectsChanged = JSON.stringify(existingEffects) !== JSON.stringify(normalizedEffects);
            if (effectsChanged && (normalizedEffects.mode === "grant_statuses" || existingEffects.mode === "grant_statuses") && !canConfigureStatuses) {
              res.status(403).json({
                error: "Solo el Administrador Maestro o un operador con acceso al m\xF3dulo Estados Institucionales puede habilitar o modificar efectos institucionales en un servicio documental."
              });
              return;
            }
          } else if (normalizedEffects.mode === "grant_statuses" && !canConfigureStatuses) {
            res.status(403).json({
              error: "Solo el Administrador Maestro o un operador con acceso al m\xF3dulo Estados Institucionales puede configurar la concesi\xF3n de estados institucionales."
            });
            return;
          }
        } else if (normalizedEffects.mode === "grant_statuses" && !canConfigureStatuses) {
          res.status(403).json({
            error: "Solo el Administrador Maestro o un operador con acceso al m\xF3dulo Estados Institucionales puede configurar la concesi\xF3n de estados institucionales."
          });
          return;
        }
        if (normalizedEffects.mode === "grant_statuses") {
          if (normalizedEffects.grantStatusIds.length === 0) {
            res.status(400).json({
              error: 'Debe seleccionar al menos un estado del cat\xE1logo de Estados Institucionales o elegir "Sin efecto institucional".'
            });
            return;
          }
          const allStatusesRes = await listCollectionDocsViaRest(
            "institutionalStatuses",
            req.rawBearerToken,
            200
          );
          if (!allStatusesRes.ok) {
            res.status(502).json({
              error: "No fue posible consultar el cat\xE1logo de Estados Institucionales para validar los estados seleccionados."
            });
            return;
          }
          const statusMap = /* @__PURE__ */ new Map();
          for (const st of allStatusesRes.docs) {
            if (typeof st.statusId === "string") {
              statusMap.set(st.statusId, st);
            }
          }
          for (const stId of normalizedEffects.grantStatusIds) {
            const stDoc = statusMap.get(stId);
            if (!stDoc) {
              res.status(400).json({
                error: `El estado institucional "${stId}" no existe en el cat\xE1logo oficial de Estados Institucionales.`
              });
              return;
            }
            if (stDoc.isActive !== true) {
              res.status(409).json({
                error: `El estado "${String(stDoc.name || stId)}" est\xE1 inhabilitado en Estados Institucionales y no puede configurarse como efecto activo.`
              });
              return;
            }
          }
        }
      }
      res.json({
        ok: true,
        ...hasEffectsInPayload ? { institutionalEffects: normalizedEffects } : {},
        identificationMode: normalizedIdMode,
        ...normalizedDocNumConfig ? { documentNumberConfig: normalizedDocNumConfig } : {},
        ...normalizedDateConfig ? { dateConfig: normalizedDateConfig } : {},
        ...normalizedValidityConfig ? { validityConfig: normalizedValidityConfig } : {},
        validatedAtISO: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
  );
  router.post(
    "/documents/validate-issuance",
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req, res) => {
      const adminAuth = req.adminAuth;
      const callerUid = req.authUser.uid;
      const body = req.body || {};
      const operation = body.operation === "reissue" ? "reissue" : body.operation === "approve_and_issue" ? "approve_and_issue" : "manual_issue";
      const folio = typeof body.folio === "string" ? body.folio.trim() : "";
      const rawDocumentNumber = typeof body.documentNumber === "string" ? body.documentNumber.trim() : "";
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const category = typeof body.category === "string" ? body.category.trim() : "";
      const accessTier = typeof body.accessTier === "string" ? body.accessTier.trim() : "";
      const issuingAuthority = typeof body.issuingAuthority === "string" ? body.issuingAuthority.trim() : "";
      const requestedIssueDateRaw = typeof body.issueDate === "string" ? body.issueDate.trim() : "";
      const specificExpirationDateRaw = typeof body.specificExpirationDate === "string" ? body.specificExpirationDate.trim() : typeof body.expiresAtISO === "string" ? body.expiresAtISO.trim() : "";
      const folioOverridden = body.folioOverridden === true;
      const documentNumberOverridden = body.documentNumberOverridden === true;
      const overrideReason = typeof body.overrideReason === "string" ? body.overrideReason.trim() : "";
      const serviceId = typeof body.serviceId === "string" ? body.serviceId.trim() : "";
      const signatureIds = Array.isArray(body.signatureIds) ? body.signatureIds.filter((x) => typeof x === "string" && x.trim().length > 0) : [];
      const sealIds = Array.isArray(body.sealIds) ? body.sealIds.filter((x) => typeof x === "string" && x.trim().length > 0) : [];
      const templateSerialized = typeof body.templateSerialized === "string" ? body.templateSerialized : "";
      if (templateSerialized.includes("{{firma_digital}}")) {
        res.status(400).json({
          error: "La plantilla utiliza la variable prohibida {{firma_digital}}. Use {{firma_autoridad_emisora}} asociada a un recurso gr\xE1fico manuscrito."
        });
        return;
      }
      if (accessTier === "public") {
        res.status(403).json({
          error: "Por privacidad y protecci\xF3n de datos institucionales, ning\xFAn documento nuevo puede emitirse con acceso p\xFAblico abierto."
        });
        return;
      }
      if (!title || !category || !issuingAuthority) {
        res.status(400).json({
          error: "Faltan campos obligatorios para validar y emitir el documento."
        });
        return;
      }
      if (!adminAuth.isRootAdmin) {
        if (!adminAuth.modules.documents && !adminAuth.modules.documentary_office) {
          res.status(403).json({
            error: "Acceso denegado. No tiene habilitado el m\xF3dulo Documentaci\xF3n."
          });
          return;
        }
        if (operation === "manual_issue" && !adminAuth.granularPermissions.issueManualDocuments) {
          res.status(403).json({
            error: "No cuenta con permiso granular para ejecutar emisiones manuales."
          });
          return;
        }
        if (operation === "reissue" && !adminAuth.granularPermissions.reissueDocuments) {
          res.status(403).json({
            error: "No cuenta con permiso granular para reexpedir documentos."
          });
          return;
        }
        if (operation === "approve_and_issue" && !adminAuth.granularPermissions.approveDocuments) {
          res.status(403).json({
            error: "No cuenta con permiso granular para aprobar y emitir solicitudes documentales."
          });
          return;
        }
      }
      let serviceCategories = [category];
      let effectiveMode = normalizeIdentificationMode(
        typeof body.identificationMode === "string" ? body.identificationMode : void 0
      );
      let validityConfig = normalizeDocumentValidityConfig(void 0);
      let dateConfig = normalizeDateConfig(void 0);
      let serverIssueDate = getServerTodayIsoInTimezone(validityConfig.timezone);
      let effectiveIssueDate = serverIssueDate;
      let expectedEntityId = typeof body.issuerEntityId === "string" ? body.issuerEntityId.trim() : "";
      let expectedAuthorityId = typeof body.issuerAuthorityId === "string" ? body.issuerAuthorityId.trim() : "";
      if (serviceId) {
        const svc = await fetchFirestoreRestDoc(
          "documentServices",
          serviceId,
          req.rawBearerToken
        );
        if (!svc) {
          res.status(404).json({
            error: "El servicio documental seleccionado no existe en el cat\xE1logo."
          });
          return;
        }
        const status = typeof svc.status === "string" ? svc.status : "";
        if (!["enabled", "published"].includes(status)) {
          res.status(403).json({
            error: `El servicio documental se encuentra en estado "${status}" y no est\xE1 habilitado para emitir documentos.`
          });
          return;
        }
        effectiveMode = normalizeIdentificationMode(
          typeof svc.identificationMode === "string" ? svc.identificationMode : void 0
        );
        validityConfig = normalizeDocumentValidityConfig(
          svc.validityConfig || {}
        );
        dateConfig = normalizeDateConfig(
          svc.dateConfig || {}
        );
        serverIssueDate = getServerTodayIsoInTimezone(validityConfig.timezone);
        effectiveIssueDate = serverIssueDate;
        if (!expectedEntityId && typeof svc.issuerEntityId === "string") {
          expectedEntityId = svc.issuerEntityId.trim();
        }
        if (!expectedAuthorityId && typeof svc.issuerAuthorityId === "string") {
          expectedAuthorityId = svc.issuerAuthorityId.trim();
        }
        if (Array.isArray(svc.categories) && svc.categories.length > 0) {
          serviceCategories = Array.from(
            /* @__PURE__ */ new Set([
              category,
              ...svc.categories.filter((c) => typeof c === "string")
            ])
          );
        }
        if (serviceCategories.includes("religious") && !serviceCategories.includes("clergy")) {
          serviceCategories.push("clergy");
        }
        if (serviceCategories.includes("clergy") && !serviceCategories.includes("religious")) {
          serviceCategories.push("religious");
        }
        const folioConfig = svc.folioConfig || {};
        const docNumberConfig = normalizeDocumentNumberConfig(
          svc.documentNumberConfig || {}
        );
        const allowManualFolioOrDate = folioConfig.allowManualOverride === true;
        const allowManualDocNum = docNumberConfig.allowManualOverride === true;
        const requestedIssueDate = requestedIssueDateRaw || serverIssueDate;
        if (requestedIssueDateRaw && !isValidIsoDateString(requestedIssueDateRaw)) {
          res.status(400).json({
            error: "La fecha de emisi\xF3n debe utilizar un formato calendario v\xE1lido (YYYY-MM-DD)."
          });
          return;
        }
        const dateDiffersFromServer = Boolean(requestedIssueDateRaw) && requestedIssueDate !== serverIssueDate;
        if (folioOverridden && serviceUsesFolio(effectiveMode) || dateDiffersFromServer) {
          if (!allowManualFolioOrDate) {
            res.status(403).json({
              error: "Este servicio no autoriza la modificaci\xF3n manual del folio o de la fecha de emisi\xF3n."
            });
            return;
          }
          if (overrideReason.length < 5) {
            res.status(400).json({
              error: "Debe indicar un motivo expl\xEDcito de al menos 5 caracteres para modificar manualmente el folio o la fecha oficial."
            });
            return;
          }
          effectiveIssueDate = requestedIssueDate;
        }
        if (documentNumberOverridden && serviceUsesDocumentNumber(effectiveMode)) {
          if (!allowManualDocNum) {
            res.status(403).json({
              error: "Este servicio no autoriza la captura o modificaci\xF3n manual del n\xFAmero de documento."
            });
            return;
          }
          if (overrideReason.length < 5) {
            res.status(400).json({
              error: "Debe indicar un motivo expl\xEDcito de al menos 5 caracteres para modificar manualmente el n\xFAmero de documento."
            });
            return;
          }
        }
        const emissionConfig = svc.emissionConfig || {};
        const allowedModes = Array.isArray(emissionConfig.allowedModes) ? emissionConfig.allowedModes : [];
        if (operation === "manual_issue" && !allowedModes.includes("manual")) {
          res.status(403).json({
            error: "Este servicio documental no tiene habilitada la modalidad de emisi\xF3n manual."
          });
          return;
        }
        if (!adminAuth.isRootAdmin) {
          const allowedCategories = operation === "reissue" ? emissionConfig.allowedReissuerCategories : operation === "approve_and_issue" ? emissionConfig.allowedApproverCategories : emissionConfig.allowedEmitterCategories;
          if (Array.isArray(allowedCategories) && allowedCategories.length > 0 && !allowedCategories.includes(adminAuth.adminCategory)) {
            res.status(403).json({
              error: `Su categor\xEDa administrativa (${adminAuth.adminCategory}) no est\xE1 autorizada para esta operaci\xF3n en el servicio seleccionado.`
            });
            return;
          }
          const svcPerms = svc.servicePermissions || {};
          const uidAllowList = operation === "reissue" ? svcPerms.allowReissuerAdminUids : operation === "approve_and_issue" ? svcPerms.allowApproverAdminUids : svcPerms.allowManualByAdminUids;
          if (Array.isArray(uidAllowList) && uidAllowList.length > 0 && !uidAllowList.includes(callerUid)) {
            res.status(403).json({
              error: "Su cuenta de operador no figura en la lista de operadores autorizados de este servicio."
            });
            return;
          }
          const svcEffects = normalizeServiceInstitutionalEffects(
            svc.institutionalEffects || void 0
          );
          if (svcEffects.mode === "grant_statuses" && svcEffects.grantStatusIds.length > 0 && (svcEffects.triggerEvent === "document_issued" || svcEffects.triggerEvent === "either")) {
            if (svcEffects.allowedGrantApproverCategories.length > 0 && (adminAuth.adminCategory === "none" || !svcEffects.allowedGrantApproverCategories.includes(
              adminAuth.adminCategory
            ))) {
              res.status(403).json({
                error: `Este servicio produce efectos institucionales y exige categor\xEDa autorizada para aprobar dicha concesi\xF3n (${svcEffects.allowedGrantApproverCategories.join(", ")}).`
              });
              return;
            }
            if (svcEffects.allowedGrantApproverAdminUids.length > 0 && !svcEffects.allowedGrantApproverAdminUids.includes(callerUid)) {
              res.status(403).json({
                error: "Este servicio produce efectos institucionales y su cuenta no figura como autoridad autorizada para aprobar dicha concesi\xF3n."
              });
              return;
            }
          }
        }
      } else if (requestedIssueDateRaw && isValidIsoDateString(requestedIssueDateRaw)) {
        effectiveIssueDate = requestedIssueDateRaw;
      }
      const usesFolio = serviceUsesFolio(effectiveMode);
      const usesDocNum = serviceUsesDocumentNumber(effectiveMode);
      let effectiveFolio = "";
      let effectiveDocumentNumber = "";
      if (usesFolio) {
        if (!folio) {
          res.status(400).json({
            error: "Este servicio requiere folio oficial para emitir el documento."
          });
          return;
        }
        if (!/^[a-zA-Z0-9_-]{3,64}$/.test(folio)) {
          res.status(400).json({
            error: "El folio solo puede contener letras, n\xFAmeros, guiones y guion bajo (3 a 64 caracteres)."
          });
          return;
        }
        effectiveFolio = folio;
      }
      if (usesDocNum) {
        if (!rawDocumentNumber) {
          res.status(400).json({
            error: "Este servicio requiere n\xFAmero de documento para emitir el documento."
          });
          return;
        }
        const docNumEval = validateDocumentNumberString(rawDocumentNumber);
        if (!docNumEval.valid) {
          res.status(400).json({
            error: docNumEval.reason || "N\xFAmero de documento inv\xE1lido."
          });
          return;
        }
        effectiveDocumentNumber = docNumEval.normalized;
      }
      const validityEval = computeDocumentExpirationDate({
        startDateISO: effectiveIssueDate,
        config: validityConfig,
        specificExpirationDateISO: specificExpirationDateRaw
      });
      if (!validityEval.valid) {
        res.status(400).json({
          error: validityEval.reason || "No fue posible validar la vigencia y fecha de vencimiento del documento."
        });
        return;
      }
      const expiresAtISO = validityEval.expiresAtISO;
      const validitySummary = formatValiditySummary(validityConfig, expiresAtISO, dateConfig);
      const formattedIssueDate = formatIsoDateWithConfig(effectiveIssueDate, dateConfig);
      const formattedExpirationDate = resolveExpirationVariableDisplay(
        expiresAtISO,
        validityConfig,
        dateConfig
      );
      if (expectedEntityId) {
        const entityActor = await fetchFirestoreRestDoc(
          "issuingActors",
          expectedEntityId,
          req.rawBearerToken
        );
        if (!entityActor || entityActor.status !== "active") {
          res.status(403).json({
            error: "La entidad o instituci\xF3n emisora asignada al servicio no existe o no se encuentra activa en Centro de Firmas y Sellos."
          });
          return;
        }
      }
      if (expectedAuthorityId) {
        const authorityActor = await fetchFirestoreRestDoc(
          "issuingActors",
          expectedAuthorityId,
          req.rawBearerToken
        );
        if (!authorityActor || authorityActor.status !== "active") {
          res.status(403).json({
            error: "La autoridad emisora asignada al servicio no existe o no se encuentra activa en Centro de Firmas y Sellos."
          });
          return;
        }
      }
      if (usesFolio && effectiveFolio) {
        const dupCheck = await checkFirestoreDocExists(
          "documentVerifications",
          effectiveFolio,
          req.rawBearerToken
        );
        if (dupCheck.error) {
          res.status(502).json({
            error: `No se pudo verificar disponibilidad del folio ${effectiveFolio}: ${dupCheck.error}`
          });
          return;
        }
        if (dupCheck.exists) {
          res.status(409).json({
            error: `El folio "${effectiveFolio}" ya se encuentra registrado. Genere o utilice un folio distinto.`
          });
          return;
        }
      }
      if (usesDocNum && effectiveDocumentNumber) {
        const docNumAvail = await verifyDocumentNumberGlobalAvailability({
          documentNumber: effectiveDocumentNumber,
          rawBearerToken: req.rawBearerToken
        });
        if (docNumAvail.httpError) {
          res.status(502).json({ error: docNumAvail.httpError });
          return;
        }
        if (!docNumAvail.available) {
          res.status(409).json({
            error: docNumAvail.reason || `El n\xFAmero de documento "${effectiveDocumentNumber}" ya se encuentra registrado.`
          });
          return;
        }
      }
      for (const sigId of signatureIds) {
        const sig = await fetchFirestoreRestDoc(
          "institutionalSignatures",
          sigId,
          req.rawBearerToken
        );
        if (!sig) {
          res.status(400).json({
            error: `La firma gr\xE1fica "${sigId}" no existe en el Centro de Firmas y Sellos.`
          });
          return;
        }
        if (sig.status !== "active") {
          res.status(403).json({
            error: `La firma "${String(sig.label || sigId)}" tiene estado "${String(sig.status)}" y no puede utilizarse en nuevas emisiones.`
          });
          return;
        }
        const sigOwnerId = String(sig.ownerActorId || "").trim();
        if (sigOwnerId) {
          const ownerActor = await fetchFirestoreRestDoc(
            "issuingActors",
            sigOwnerId,
            req.rawBearerToken
          );
          if (!ownerActor || ownerActor.status !== "active") {
            res.status(403).json({
              error: `El emisor titular de la firma "${String(sig.label || sigId)}" no se encuentra activo.`
            });
            return;
          }
          if (expectedAuthorityId && String(sig.ownerActorType || "") === "authority" && sigOwnerId !== expectedAuthorityId) {
            res.status(403).json({
              error: `La firma personal "${String(sig.label || sigId)}" pertenece a otra autoridad distinta a la configurada en el servicio.`
            });
            return;
          }
          if ((expectedAuthorityId || expectedEntityId) && sigOwnerId !== expectedAuthorityId && sigOwnerId !== expectedEntityId) {
            res.status(403).json({
              error: `La firma "${String(sig.label || sigId)}" no corresponde a la autoridad o entidad emisora configurada.`
            });
            return;
          }
        }
        const dateCheck = isResourceWithinValidityDates(sig.validFrom, sig.validUntil);
        if (!dateCheck.valid) {
          res.status(403).json({
            error: `Firma "${String(sig.label || sigId)}": ${dateCheck.reason}`
          });
          return;
        }
        const sigAllowedCats = Array.isArray(sig.allowedDocumentCategories) ? sig.allowedDocumentCategories.map((c) => String(c)) : [];
        if (sigAllowedCats.length > 0 && !serviceCategories.some((cat) => sigAllowedCats.includes(cat))) {
          res.status(403).json({
            error: `La firma "${String(sig.label || sigId)}" est\xE1 restringida y no permite documentos de categor\xEDa "${category}".`
          });
          return;
        }
      }
      for (const sealId of sealIds) {
        const seal = await fetchFirestoreRestDoc(
          "institutionalSeals",
          sealId,
          req.rawBearerToken
        );
        if (!seal) {
          res.status(400).json({
            error: `El sello "${sealId}" no existe en el Centro de Firmas y Sellos.`
          });
          return;
        }
        if (seal.status !== "active") {
          res.status(403).json({
            error: `El sello "${String(seal.label || sealId)}" tiene estado "${String(seal.status)}" y no puede utilizarse en nuevas emisiones.`
          });
          return;
        }
        const sealOwnerId = String(seal.ownerActorId || "").trim();
        if (sealOwnerId) {
          const ownerActor = await fetchFirestoreRestDoc(
            "issuingActors",
            sealOwnerId,
            req.rawBearerToken
          );
          if (!ownerActor || ownerActor.status !== "active") {
            res.status(403).json({
              error: `El emisor titular del sello "${String(seal.label || sealId)}" no se encuentra activo.`
            });
            return;
          }
          if ((expectedAuthorityId || expectedEntityId) && sealOwnerId !== expectedEntityId && sealOwnerId !== expectedAuthorityId) {
            res.status(403).json({
              error: `El sello "${String(seal.label || sealId)}" pertenece a otro actor emisor distinto al configurado en el servicio.`
            });
            return;
          }
        }
        const dateCheck = isResourceWithinValidityDates(seal.validFrom, seal.validUntil);
        if (!dateCheck.valid) {
          res.status(403).json({
            error: `Sello "${String(seal.label || sealId)}": ${dateCheck.reason}`
          });
          return;
        }
        const sealAllowedCats = Array.isArray(seal.allowedDocumentCategories) ? seal.allowedDocumentCategories.map((c) => String(c)) : [];
        if (sealAllowedCats.length > 0 && !serviceCategories.some((cat) => sealAllowedCats.includes(cat))) {
          res.status(403).json({
            error: `El sello "${String(seal.label || sealId)}" est\xE1 restringido y no permite documentos de categor\xEDa "${category}".`
          });
          return;
        }
      }
      const integrity = buildIntegrityTuple({
        folio: effectiveFolio,
        documentNumber: effectiveDocumentNumber,
        title,
        category,
        issuingAuthority,
        issueDate: effectiveIssueDate,
        expiresAtISO,
        uid: callerUid
      });
      res.json({
        ok: true,
        identificationMode: effectiveMode,
        folio: effectiveFolio.slice(0, 64),
        documentNumber: effectiveDocumentNumber.slice(0, 64),
        issueDate: effectiveIssueDate,
        serverIssueDate,
        validityStartDate: effectiveIssueDate,
        expiresAtISO,
        validityMode: validityConfig.mode,
        validitySummary,
        dateFormatPreset: dateConfig.preset,
        dateFormatPattern: getPatternForDateConfig(dateConfig),
        formattedIssueDate,
        formattedExpirationDate,
        sha256Checksum: integrity.sha256Checksum,
        verificationCode: integrity.verificationCode,
        generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        verifiedByUid: callerUid
      });
    }
  );
  router.post(
    "/documents/validate-state-transition",
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req, res) => {
      const adminAuth = req.adminAuth;
      const body = req.body || {};
      const action = body.action === "reissue" ? "reissue" : "annul";
      const serviceId = typeof body.serviceId === "string" ? body.serviceId.trim() : "";
      if (!adminAuth.isRootAdmin) {
        if (!adminAuth.modules.documents && !adminAuth.modules.documentary_office) {
          res.status(403).json({ error: "Acceso denegado al m\xF3dulo Documentaci\xF3n." });
          return;
        }
        if (action === "annul" && !adminAuth.granularPermissions.annulDocuments) {
          res.status(403).json({
            error: "No cuenta con permiso granular para anular o revocar documentos."
          });
          return;
        }
        if (action === "reissue" && !adminAuth.granularPermissions.reissueDocuments) {
          res.status(403).json({
            error: "No cuenta con permiso granular para reexpedir documentos."
          });
          return;
        }
        if (serviceId) {
          const svc = await fetchFirestoreRestDoc(
            "documentServices",
            serviceId,
            req.rawBearerToken
          );
          if (svc) {
            const emissionConfig = svc.emissionConfig || {};
            const allowedCats = action === "reissue" ? emissionConfig.allowedReissuerCategories : emissionConfig.allowedAnnullerCategories;
            if (Array.isArray(allowedCats) && allowedCats.length > 0 && !allowedCats.includes(adminAuth.adminCategory)) {
              res.status(403).json({
                error: `La configuraci\xF3n del servicio restringe esta acci\xF3n y excluye a su categor\xEDa (${adminAuth.adminCategory}).`
              });
              return;
            }
          }
        }
      }
      res.json({ ok: true });
    }
  );
  router.post(
    "/documents/generate-integrity",
    verifyBearerToken,
    requireAdminAuthorization(),
    (req, res) => {
      const adminAuth = req.adminAuth;
      if (!adminAuth.modules.documents && !adminAuth.modules.documentary_office) {
        res.status(403).json({
          error: "Acceso denegado. Se requiere autorizaci\xF3n en el m\xF3dulo Documentaci\xF3n o Centro de Firmas y Sellos."
        });
        return;
      }
      const body = req.body || {};
      const folio = typeof body.folio === "string" ? body.folio.trim() : "";
      const documentNumber = typeof body.documentNumber === "string" ? body.documentNumber.trim() : "";
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const category = typeof body.category === "string" ? body.category.trim() : "";
      const issuingAuthority = typeof body.issuingAuthority === "string" ? body.issuingAuthority.trim() : "";
      const issueDate = typeof body.issueDate === "string" ? body.issueDate.trim() : "";
      const expiresAtISO = typeof body.expiresAtISO === "string" ? body.expiresAtISO.trim() : "";
      if (!folio && !documentNumber || !title || !category || !issuingAuthority || !issueDate) {
        res.status(400).json({
          error: "Faltan campos obligatorios para generar la huella de verificaci\xF3n documental."
        });
        return;
      }
      const integrity = buildIntegrityTuple({
        folio,
        documentNumber,
        title,
        category,
        issuingAuthority,
        issueDate,
        expiresAtISO,
        uid: req.authUser.uid
      });
      res.json({
        folio: folio.slice(0, 64),
        documentNumber: documentNumber.slice(0, 64),
        sha256Checksum: integrity.sha256Checksum,
        verificationCode: integrity.verificationCode,
        generatedAt: (/* @__PURE__ */ new Date()).toISOString(),
        verifiedByUid: req.authUser.uid
      });
    }
  );
  const handleCheckIdentifierAvailability = async (req, res) => {
    const adminAuth = req.adminAuth;
    if (!adminAuth.modules.documents && !adminAuth.modules.documentary_office && !adminAuth.modules.laws) {
      res.status(403).json({
        error: "Acceso denegado. Se requiere autorizaci\xF3n en Oficina Documental o Documentos Institucionales."
      });
      return;
    }
    const body = req.body || {};
    const folio = typeof body.folio === "string" ? body.folio.trim() : "";
    const documentNumber = typeof body.documentNumber === "string" ? body.documentNumber.trim() : "";
    const excludeDocId = typeof body.excludeDocId === "string" ? body.excludeDocId.trim() : "";
    if (documentNumber && !folio) {
      const avail2 = await verifyDocumentNumberGlobalAvailability({
        documentNumber,
        rawBearerToken: req.rawBearerToken,
        excludeDocId
      });
      if (avail2.httpError) {
        res.status(502).json({ error: avail2.httpError });
        return;
      }
      res.json({ available: avail2.available, reason: avail2.reason });
      return;
    }
    if (folio && documentNumber) {
      const [folioAvail, docNumAvail] = await Promise.all([
        verifyFolioGlobalAvailability({
          folio,
          rawBearerToken: req.rawBearerToken,
          excludeDocId
        }),
        verifyDocumentNumberGlobalAvailability({
          documentNumber,
          rawBearerToken: req.rawBearerToken,
          excludeDocId
        })
      ]);
      if (folioAvail.httpError || docNumAvail.httpError) {
        res.status(502).json({ error: folioAvail.httpError || docNumAvail.httpError });
        return;
      }
      const available = folioAvail.available && docNumAvail.available;
      const reason = !folioAvail.available ? folioAvail.reason : !docNumAvail.available ? docNumAvail.reason : void 0;
      res.json({ available, reason });
      return;
    }
    const avail = await verifyFolioGlobalAvailability({
      folio,
      rawBearerToken: req.rawBearerToken,
      excludeDocId
    });
    if (avail.httpError) {
      res.status(502).json({ error: avail.httpError });
      return;
    }
    res.json({ available: avail.available, reason: avail.reason });
  };
  router.post(
    "/documents/check-folio-availability",
    verifyBearerToken,
    requireAdminAuthorization(),
    handleCheckIdentifierAvailability
  );
  router.post(
    "/documents/check-identifier-availability",
    verifyBearerToken,
    requireAdminAuthorization(),
    handleCheckIdentifierAvailability
  );
  router.post(
    "/documents/validate-downloadable-issuance",
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req, res) => {
      const adminAuth = req.adminAuth;
      const callerUid = req.authUser.uid;
      if (!adminAuth.isRootAdmin) {
        if (!adminAuth.modules.documents) {
          res.status(403).json({
            error: "Acceso denegado. Se requiere acceso al m\xF3dulo Documentaci\xF3n."
          });
          return;
        }
        if (!adminAuth.granularPermissions.manageDocumentServices && !adminAuth.granularPermissions.issueManualDocuments) {
          res.status(403).json({
            error: "Su cuenta no dispone de permiso granular para emitir documentos institucionales descargables."
          });
          return;
        }
      }
      const body = req.body || {};
      const docId = typeof body.docId === "string" ? body.docId.trim() : "";
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const folio = typeof body.folio === "string" ? body.folio.trim() : "";
      const sourceMode = body.sourceMode === "upload" ? "upload" : "design";
      const targetPageKey = typeof body.targetPageKey === "string" ? body.targetPageKey.trim() : "";
      const categories = Array.isArray(body.categories) ? body.categories.filter((c) => typeof c === "string" && c.trim().length > 0) : [];
      const issuerEntityId = typeof body.issuerEntityId === "string" ? body.issuerEntityId.trim() : "";
      const issuerAuthorityId = typeof body.issuerAuthorityId === "string" ? body.issuerAuthorityId.trim() : "";
      const replacesDocumentId = typeof body.replacesDocumentId === "string" ? body.replacesDocumentId.trim() : "";
      const signatureIds = Array.isArray(body.signatureIds) ? body.signatureIds.filter((x) => typeof x === "string" && x.trim().length > 0) : [];
      const sealIds = Array.isArray(body.sealIds) ? body.sealIds.filter((x) => typeof x === "string" && x.trim().length > 0) : [];
      const templateSerialized = typeof body.templateSerialized === "string" ? body.templateSerialized : "";
      if (title.length < 3 || title.length > 200) {
        res.status(400).json({
          error: "El nombre del documento debe tener entre 3 y 200 caracteres."
        });
        return;
      }
      if (!/^[a-zA-Z0-9_-]{3,64}$/.test(folio)) {
        res.status(400).json({
          error: "El folio manual es obligatorio y debe contener entre 3 y 64 caracteres (letras, n\xFAmeros, guiones y guion bajo)."
        });
        return;
      }
      if (!targetPageKey) {
        res.status(400).json({
          error: "Debe seleccionar una p\xE1gina p\xFAblica de destino v\xE1lida."
        });
        return;
      }
      if (categories.length === 0) {
        res.status(400).json({
          error: "Debe asignar al menos una categor\xEDa documental oficial."
        });
        return;
      }
      if (!issuerEntityId || !issuerAuthorityId) {
        res.status(400).json({
          error: "Debe seleccionar una entidad emisora y una autoridad emisora activas de Centro de Firmas y Sellos."
        });
        return;
      }
      if (sourceMode === "design") {
        if (templateSerialized.includes("{{firma_digital}}")) {
          res.status(400).json({
            error: "La plantilla utiliza la variable prohibida {{firma_digital}}. Use {{firma_autoridad_emisora}}."
          });
          return;
        }
        if (templateSerialized.includes("{{destinatario}}") || /\{\{campo_[a-zA-Z0-9_]+\}\}/.test(templateSerialized)) {
          res.status(400).json({
            error: "Los documentos descargables no pueden contener variables de destinatario o de formularios ({{destinatario}}, {{campo_*}})."
          });
          return;
        }
      }
      const [entityActor, authorityActor] = await Promise.all([
        fetchFirestoreRestDoc("issuingActors", issuerEntityId, req.rawBearerToken),
        fetchFirestoreRestDoc("issuingActors", issuerAuthorityId, req.rawBearerToken)
      ]);
      if (!entityActor || entityActor.status !== "active") {
        res.status(403).json({
          error: "La entidad emisora seleccionada no existe o no se encuentra activa en Centro de Firmas y Sellos."
        });
        return;
      }
      if (!authorityActor || authorityActor.status !== "active") {
        res.status(403).json({
          error: "La autoridad emisora seleccionada no existe o no se encuentra activa en Centro de Firmas y Sellos."
        });
        return;
      }
      const verifCheck = await checkFirestoreDocExists(
        "documentVerifications",
        folio,
        req.rawBearerToken
      );
      if (verifCheck.error) {
        res.status(502).json({
          error: `No se pudo validar unicidad del folio ${folio}: ${verifCheck.error}`
        });
        return;
      }
      if (verifCheck.exists) {
        res.status(409).json({
          error: `El folio "${folio}" ya existe en el registro oficial de verificaci\xF3n. Asigne un folio \xFAnico.`
        });
        return;
      }
      const dlDocsCheck = await runFirestoreEqualityQuery(
        "downloadableDocuments",
        "folio",
        folio,
        req.rawBearerToken,
        2
      );
      if (!dlDocsCheck.error && dlDocsCheck.count > 0) {
        let sameDraftOnly = false;
        if (docId && dlDocsCheck.count === 1) {
          const ownDoc = await fetchFirestoreRestDoc(
            "downloadableDocuments",
            docId,
            req.rawBearerToken
          );
          if (ownDoc && ownDoc.folio === folio && ownDoc.status === "draft") {
            sameDraftOnly = true;
          }
        }
        if (!sameDraftOnly) {
          res.status(409).json({
            error: `El folio "${folio}" ya est\xE1 en uso por otro documento descargable.`
          });
          return;
        }
      }
      let normalizedCats = [...categories];
      if (normalizedCats.includes("religious") && !normalizedCats.includes("clergy")) {
        normalizedCats.push("clergy");
      }
      if (normalizedCats.includes("clergy") && !normalizedCats.includes("religious")) {
        normalizedCats.push("religious");
      }
      if (sourceMode === "design") {
        for (const sigId of signatureIds) {
          const sig = await fetchFirestoreRestDoc(
            "institutionalSignatures",
            sigId,
            req.rawBearerToken
          );
          if (!sig || sig.status !== "active") {
            res.status(403).json({
              error: `La firma gr\xE1fica "${sigId}" no existe o no se encuentra activa.`
            });
            return;
          }
          const sigOwnerId = String(sig.ownerActorId || "").trim();
          if (sigOwnerId) {
            const ownerActor = await fetchFirestoreRestDoc(
              "issuingActors",
              sigOwnerId,
              req.rawBearerToken
            );
            if (!ownerActor || ownerActor.status !== "active") {
              res.status(403).json({
                error: `El titular de la firma "${String(sig.label || sigId)}" no se encuentra activo.`
              });
              return;
            }
            if (String(sig.ownerActorType || "") === "authority" && sigOwnerId !== issuerAuthorityId) {
              res.status(403).json({
                error: `La firma personal "${String(sig.label || sigId)}" no pertenece a la autoridad emisora seleccionada.`
              });
              return;
            }
            if (sigOwnerId !== issuerAuthorityId && sigOwnerId !== issuerEntityId) {
              res.status(403).json({
                error: `La firma "${String(sig.label || sigId)}" no corresponde al emisor configurado.`
              });
              return;
            }
          }
          const dateCheck = isResourceWithinValidityDates(sig.validFrom, sig.validUntil);
          if (!dateCheck.valid) {
            res.status(403).json({
              error: `Firma "${String(sig.label || sigId)}": ${dateCheck.reason}`
            });
            return;
          }
          const sigAllowedCats = Array.isArray(sig.allowedDocumentCategories) ? sig.allowedDocumentCategories.map((c) => String(c)) : [];
          if (sigAllowedCats.length > 0 && !normalizedCats.some((cat) => sigAllowedCats.includes(cat))) {
            res.status(403).json({
              error: `La firma "${String(sig.label || sigId)}" no est\xE1 habilitada para las categor\xEDas seleccionadas.`
            });
            return;
          }
        }
        for (const sealId of sealIds) {
          const seal = await fetchFirestoreRestDoc(
            "institutionalSeals",
            sealId,
            req.rawBearerToken
          );
          if (!seal || seal.status !== "active") {
            res.status(403).json({
              error: `El sello "${sealId}" no existe o no se encuentra activo.`
            });
            return;
          }
          const sealOwnerId = String(seal.ownerActorId || "").trim();
          if (sealOwnerId) {
            const ownerActor = await fetchFirestoreRestDoc(
              "issuingActors",
              sealOwnerId,
              req.rawBearerToken
            );
            if (!ownerActor || ownerActor.status !== "active") {
              res.status(403).json({
                error: `El emisor titular del sello "${String(seal.label || sealId)}" no se encuentra activo.`
              });
              return;
            }
            if (sealOwnerId !== issuerEntityId && sealOwnerId !== issuerAuthorityId) {
              res.status(403).json({
                error: `El sello "${String(seal.label || sealId)}" pertenece a otro actor distinto a la entidad o autoridad emisora elegida.`
              });
              return;
            }
          }
          const dateCheck = isResourceWithinValidityDates(seal.validFrom, seal.validUntil);
          if (!dateCheck.valid) {
            res.status(403).json({
              error: `Sello "${String(seal.label || sealId)}": ${dateCheck.reason}`
            });
            return;
          }
          const sealAllowedCats = Array.isArray(seal.allowedDocumentCategories) ? seal.allowedDocumentCategories.map((c) => String(c)) : [];
          if (sealAllowedCats.length > 0 && !normalizedCats.some((cat) => sealAllowedCats.includes(cat))) {
            res.status(403).json({
              error: `El sello "${String(seal.label || sealId)}" no est\xE1 habilitado para las categor\xEDas seleccionadas.`
            });
            return;
          }
        }
      }
      let replacesFolio = "";
      if (replacesDocumentId) {
        const prevDoc = await fetchFirestoreRestDoc(
          "downloadableDocuments",
          replacesDocumentId,
          req.rawBearerToken
        );
        if (!prevDoc) {
          res.status(404).json({
            error: "El documento previo indicado para sustituci\xF3n no existe."
          });
          return;
        }
        if (prevDoc.status !== "active") {
          res.status(409).json({
            error: `Solo puede sustituirse un documento vigente (estado actual: "${String(prevDoc.status)}").`
          });
          return;
        }
        replacesFolio = typeof prevDoc.folio === "string" ? prevDoc.folio : "";
        if (replacesFolio === folio) {
          res.status(409).json({
            error: "La nueva versi\xF3n sustituta debe contar con un folio nuevo distinto al de la versi\xF3n anterior."
          });
          return;
        }
      }
      const issuedAtISO = (/* @__PURE__ */ new Date()).toISOString();
      const serverIssueDate = issuedAtISO.slice(0, 10);
      const authorityLabel = String(authorityActor.holderName || authorityActor.name || "").trim() || String(entityActor.name || "Autoridad Emisora");
      const integrity = buildIntegrityTuple({
        folio,
        title,
        category: categories[0],
        issuingAuthority: authorityLabel,
        issueDate: serverIssueDate,
        uid: callerUid
      });
      res.json({
        ok: true,
        folio,
        issueDate: serverIssueDate,
        issuedAtISO,
        sha256Checksum: integrity.sha256Checksum,
        verificationCode: integrity.verificationCode,
        replacesFolio,
        entityName: String(entityActor.name || ""),
        authorityName: String(authorityActor.holderName || authorityActor.name || ""),
        authorityTitle: String(authorityActor.officialTitle || authorityActor.name || ""),
        operatorName: adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || "",
        operatorEmail: adminAuth.operatorEmail || req.authUser?.email || ""
      });
    }
  );
  router.post(
    "/documents/validate-url",
    verifyBearerToken,
    (req, res) => {
      const body = req.body || {};
      const url = typeof body.url === "string" ? body.url : "";
      const result = validateSafeExternalUrl(url);
      if (!result.valid) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    }
  );
  const CANONICAL_PAGE_KEYS = /* @__PURE__ */ new Set([
    "inicio",
    "ciudadania",
    "nobleza",
    "clero",
    "gobierno",
    "convocatorias-politicas",
    "leyes",
    "fuerzas-ducanes",
    "periodico",
    "informacion-institucional",
    "verificar"
  ]);
  const CANONICAL_SUBPAGES = {
    gobierno: /* @__PURE__ */ new Set(["", "estructura", "directorio", "informacion"])
  };
  const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;
  function validatePageOrExternalUrl(raw) {
    if (typeof raw !== "string") return { valid: true };
    const trimmed = raw.trim();
    if (!trimmed) return { valid: true };
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
      return trimmed.length <= 512 ? { valid: true } : { valid: false, reason: "La ruta interna supera la longitud permitida." };
    }
    return validateSafeExternalUrl(trimmed);
  }
  router.post(
    "/settings/validate-design",
    verifyBearerToken,
    requireAdminAuthorization("settings"),
    (req, res) => {
      const adminAuth = req.adminAuth;
      if (adminAuth.adminCategory !== "master_admin") {
        res.status(403).json({
          error: "Solo el Administrador Maestro puede modificar el Dise\xF1o Institucional."
        });
        return;
      }
      const body = req.body || {};
      const urlsToCheck = [
        ["Constituci\xF3n (PDF)", body.constitutionUrl],
        ["Escudo Oficial", body.coatOfArmsUrl],
        ["Logotipo Institucional", body.logoUrl],
        ["Bandera Oficial", body.flagUrl]
      ];
      for (const [label, rawUrl] of urlsToCheck) {
        if (typeof rawUrl === "string" && rawUrl.trim()) {
          const check = validateSafeExternalUrl(rawUrl);
          if (!check.valid) {
            res.status(400).json({ error: `${label}: ${check.reason}` });
            return;
          }
        }
      }
      const sharedAssets = Array.isArray(body.sharedAssets) ? body.sharedAssets : [];
      if (sharedAssets.length > 24) {
        res.status(400).json({ error: "Se excede el l\xEDmite de 24 recursos gr\xE1ficos compartidos." });
        return;
      }
      for (const asset of sharedAssets) {
        if (asset && typeof asset === "object") {
          const urlCheck = validateSafeExternalUrl(
            typeof asset.url === "string" ? String(asset.url) : ""
          );
          if (!urlCheck.valid) {
            res.status(400).json({ error: `Recurso gr\xE1fico compartido inv\xE1lido: ${urlCheck.reason}` });
            return;
          }
        }
      }
      const themeColors = body.themeColors && typeof body.themeColors === "object" ? body.themeColors : {};
      for (const [tokenKey, tokenVal] of Object.entries(themeColors)) {
        if (typeof tokenVal !== "string" || !HEX_COLOR_RE.test(tokenVal.trim())) {
          res.status(400).json({
            error: `Color institucional inv\xE1lido en "${tokenKey}". Debe usar formato hexadecimal (#RRGGBB).`
          });
          return;
        }
      }
      const fourPowers = Array.isArray(body.fourPowers) ? body.fourPowers : [];
      if (fourPowers.length > 4) {
        res.status(400).json({ error: "Los Cuatro Poderes constitucionales no pueden exceder 4 \xF3rganos." });
        return;
      }
      res.json({
        ok: true,
        validatedAtISO: (/* @__PURE__ */ new Date()).toISOString(),
        operatorName: adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || ""
      });
    }
  );
  router.post(
    "/settings/validate-page",
    verifyBearerToken,
    requireAdminAuthorization("settings"),
    (req, res) => {
      const adminAuth = req.adminAuth;
      if (adminAuth.adminCategory !== "master_admin") {
        res.status(403).json({
          error: "Solo el Administrador Maestro puede editar o publicar p\xE1ginas del portal."
        });
        return;
      }
      const body = req.body || {};
      const pageKey = typeof body.pageKey === "string" ? body.pageKey.trim() : "";
      const subpageKey = typeof body.subpageKey === "string" ? body.subpageKey.trim() : "";
      const action = typeof body.action === "string" ? body.action.trim() : "save_draft";
      if (!CANONICAL_PAGE_KEYS.has(pageKey)) {
        res.status(400).json({
          error: `La p\xE1gina "${pageKey}" no pertenece al cat\xE1logo real de navegaci\xF3n del portal.`
        });
        return;
      }
      const allowedSubs = CANONICAL_SUBPAGES[pageKey] || /* @__PURE__ */ new Set([""]);
      if (!allowedSubs.has(subpageKey)) {
        res.status(400).json({
          error: `La subp\xE1gina "${subpageKey}" no corresponde a "${pageKey}".`
        });
        return;
      }
      if (action === "delete_section") {
        const targetSection = body.section && typeof body.section === "object" ? body.section : null;
        if (targetSection?.isProtected === true) {
          res.status(409).json({
            error: typeof targetSection.dependencyNote === "string" && targetSection.dependencyNote ? `Secci\xF3n protegida por dependencia institucional: ${targetSection.dependencyNote} Puede ocultarla temporalmente sin eliminar su estructura.` : "Esta secci\xF3n est\xE1 protegida por dependencias institucionales del portal; oculte su visibilidad en lugar de eliminarla."
          });
          return;
        }
        res.json({ ok: true, canDelete: true });
        return;
      }
      const headerConfig = body.headerConfig && typeof body.headerConfig === "object" ? body.headerConfig : {};
      const headerImgCheck = validateSafeExternalUrl(
        typeof headerConfig.coverImageUrl === "string" ? headerConfig.coverImageUrl : ""
      );
      if (!headerImgCheck.valid) {
        res.status(400).json({ error: `Imagen de portada inv\xE1lida: ${headerImgCheck.reason}` });
        return;
      }
      const sections = Array.isArray(body.sections) ? body.sections : [];
      if (sections.length > 40) {
        res.status(400).json({ error: "Una p\xE1gina no puede superar 40 secciones configuradas." });
        return;
      }
      for (let i = 0; i < sections.length; i += 1) {
        const sec = sections[i];
        if (!sec || typeof sec !== "object") {
          res.status(400).json({ error: `La secci\xF3n #${i + 1} tiene formato inv\xE1lido.` });
          return;
        }
        const imgCheck = validateSafeExternalUrl(
          typeof sec.imageUrl === "string" ? sec.imageUrl : ""
        );
        if (!imgCheck.valid) {
          res.status(400).json({
            error: `Secci\xF3n "${String(sec.title || i + 1)}": ${imgCheck.reason}`
          });
          return;
        }
        const links = Array.isArray(sec.links) ? sec.links : [];
        for (const lnk of links) {
          if (lnk && typeof lnk === "object") {
            const urlCheck = validatePageOrExternalUrl(lnk.url);
            if (!urlCheck.valid) {
              res.status(400).json({
                error: `Enlace en secci\xF3n "${String(sec.title || i + 1)}": ${urlCheck.reason}`
              });
              return;
            }
          }
        }
        const items = Array.isArray(sec.items) ? sec.items : [];
        for (const item of items) {
          if (item && typeof item === "object") {
            const itemObj = item;
            const itemImg = validateSafeExternalUrl(
              typeof itemObj.imageUrl === "string" ? itemObj.imageUrl : ""
            );
            if (!itemImg.valid) {
              res.status(400).json({ error: `Imagen de elemento inv\xE1lida: ${itemImg.reason}` });
              return;
            }
            const itemUrl = validatePageOrExternalUrl(itemObj.linkUrl);
            if (!itemUrl.valid) {
              res.status(400).json({ error: `Enlace de elemento inv\xE1lido: ${itemUrl.reason}` });
              return;
            }
          }
        }
      }
      res.json({
        ok: true,
        validatedAtISO: (/* @__PURE__ */ new Date()).toISOString(),
        operatorName: adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || ""
      });
    }
  );
  const VALID_STATUS_CATEGORIES = /* @__PURE__ */ new Set([
    "citizenship",
    "nobility",
    "clergy",
    "military",
    "government",
    "sanction"
  ]);
  const VALID_MEMBER_SECTION_KEYS = /* @__PURE__ */ new Set([
    "political",
    "diplomatic",
    "military",
    "noble",
    "religious",
    "royal"
  ]);
  const VALID_ACCOUNT_CATEGORIES = /* @__PURE__ */ new Set([
    "registered_user",
    "citizenship_applicant",
    "approved_citizen",
    "restricted",
    "suspended",
    "institutional_member"
  ]);
  router.post(
    "/statuses/validate-definition",
    verifyBearerToken,
    requireAdminAuthorization("statuses"),
    async (req, res) => {
      const body = req.body || {};
      const statusId = typeof body.statusId === "string" ? body.statusId.trim() : "";
      const rawCode = typeof body.code === "string" ? body.code : "";
      const normalizedCode = normalizeStatusCode(rawCode);
      const name = typeof body.name === "string" ? body.name.trim().slice(0, 120) : "";
      const category = typeof body.category === "string" ? body.category.trim() : "";
      const assignmentMode = body.assignmentMode === "manual" || body.assignmentMode === "automatic" || body.assignmentMode === "both" ? body.assignmentMode : "manual";
      const validityMode = body.validityMode === "fixed_term" ? "fixed_term" : "indefinite";
      const defaultValidityDays = Number(body.defaultValidityDays || 0);
      if (!isValidStatusCode(normalizedCode)) {
        res.status(400).json({
          error: "La clave o c\xF3digo debe tener entre 2 y 40 caracteres alfanum\xE9ricos v\xE1lidos (ej. SEN_TITULAR)."
        });
        return;
      }
      if (name.length < 2) {
        res.status(400).json({ error: "El t\xEDtulo de la condici\xF3n/estado es obligatorio." });
        return;
      }
      if (!VALID_STATUS_CATEGORIES.has(category)) {
        res.status(400).json({ error: "Categor\xEDa institucional inv\xE1lida." });
        return;
      }
      if (validityMode === "fixed_term" && (!Number.isFinite(defaultValidityDays) || defaultValidityDays < 1 || defaultValidityDays > 36500)) {
        res.status(400).json({
          error: "Para vigencia por plazo debe indicar entre 1 y 36,500 d\xEDas."
        });
        return;
      }
      const rawSections = Array.isArray(body.grantsInstitutionalSections) ? body.grantsInstitutionalSections : [];
      const sanitizedSections = Array.from(
        new Set(
          rawSections.filter(
            (s) => typeof s === "string" && VALID_MEMBER_SECTION_KEYS.has(s)
          )
        )
      );
      const rawAccessCond = body.accessConditions && typeof body.accessConditions === "object" ? body.accessConditions : {};
      const allowedCats = Array.isArray(rawAccessCond.allowedAccountCategories) ? rawAccessCond.allowedAccountCategories.filter(
        (c) => typeof c === "string" && VALID_ACCOUNT_CATEGORIES.has(c)
      ) : [];
      const requiredExistingStatusIds = Array.isArray(rawAccessCond.requiredExistingStatusIds) ? rawAccessCond.requiredExistingStatusIds.filter((id) => typeof id === "string" && id.trim().length > 0).filter((id) => id !== statusId).slice(0, 10) : [];
      const rawAutoRule = body.automaticRule && typeof body.automaticRule === "object" ? body.automaticRule : null;
      const autoEnabled = (assignmentMode === "automatic" || assignmentMode === "both") && Boolean(rawAutoRule?.enabled !== false);
      let validatedServiceName = "";
      if (autoEnabled && rawAutoRule) {
        const eventType = typeof rawAutoRule.eventType === "string" ? rawAutoRule.eventType.trim() : "";
        if (!["document_issued", "application_approved", "citizenship_approved"].includes(
          eventType
        )) {
          res.status(400).json({
            error: "El evento autom\xE1tico debe corresponder a un evento real del portal (emisi\xF3n concluida de documento, aprobaci\xF3n de solicitud o ciudadan\xEDa aprobada)."
          });
          return;
        }
        if (eventType === "document_issued") {
          const serviceId = typeof rawAutoRule.serviceId === "string" ? rawAutoRule.serviceId.trim() : "";
          if (!serviceId) {
            res.status(400).json({
              error: "Para asignaci\xF3n autom\xE1tica por emisi\xF3n de documento debe seleccionar un servicio documental real del m\xF3dulo Documentaci\xF3n."
            });
            return;
          }
          const svcDoc = await fetchFirestoreRestDoc(
            "documentServices",
            serviceId,
            req.rawBearerToken
          );
          if (!svcDoc) {
            res.status(404).json({
              error: "El servicio documental seleccionado para la regla autom\xE1tica no existe en Documentaci\xF3n."
            });
            return;
          }
          validatedServiceName = typeof svcDoc.name === "string" ? svcDoc.name : serviceId;
        }
      }
      const allStatusesRes = await listCollectionDocsViaRest(
        "institutionalStatuses",
        req.rawBearerToken,
        200
      );
      if (!allStatusesRes.ok) {
        res.status(502).json({
          error: "No fue posible validar la unicidad de la clave en el cat\xE1logo de Estados Institucionales."
        });
        return;
      }
      const duplicate = allStatusesRes.docs.find((docItem) => {
        const existingCode = typeof docItem.code === "string" ? normalizeStatusCode(docItem.code) : "";
        const existingId = typeof docItem.statusId === "string" ? docItem.statusId : "";
        return existingCode === normalizedCode && existingId !== statusId;
      });
      if (duplicate) {
        res.status(409).json({
          error: `Ya existe una condici\xF3n o estado registrado con la clave "${normalizedCode}". Utilice una clave \xFAnica.`
        });
        return;
      }
      const operatorName = req.adminAuth?.operatorName || req.adminAuth?.displayName || req.authUser?.email || "Administrador";
      res.json({
        ok: true,
        normalizedCode,
        sanitizedSections,
        allowedAccountCategories: allowedCats,
        requiredExistingStatusIds,
        validatedServiceName,
        operatorName,
        validatedAtISO: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
  );
  router.post(
    "/statuses/validate-delete",
    verifyBearerToken,
    requireAdminAuthorization("statuses"),
    async (req, res) => {
      const body = req.body || {};
      const statusId = typeof body.statusId === "string" ? body.statusId.trim() : "";
      if (!statusId || !/^[a-zA-Z0-9_-]{1,128}$/.test(statusId)) {
        res.status(400).json({ error: "Identificador de estado inv\xE1lido." });
        return;
      }
      const statusDoc = await fetchFirestoreRestDoc(
        "institutionalStatuses",
        statusId,
        req.rawBearerToken
      );
      if (!statusDoc) {
        res.status(404).json({ error: "El estado institucional no existe." });
        return;
      }
      const reasons = [];
      if (statusDoc.isActive === true) {
        reasons.push("la condici\xF3n se encuentra activa (inhabil\xEDtela primero antes de intentar eliminar)");
      }
      const [
        asgQuery,
        primaryUsersQuery,
        arrayUsersQuery,
        citizensQuery,
        servicesQuery
      ] = await Promise.all([
        runFirestoreQueryDocs(
          "institutionalStatusAssignments",
          "statusId",
          "EQUAL",
          statusId,
          req.rawBearerToken,
          1
        ),
        runFirestoreQueryDocs(
          "users",
          "institutionalStatusId",
          "EQUAL",
          statusId,
          req.rawBearerToken,
          1
        ),
        runFirestoreQueryDocs(
          "users",
          "institutionalStatusIds",
          "ARRAY_CONTAINS",
          statusId,
          req.rawBearerToken,
          1
        ),
        runFirestoreQueryDocs(
          "citizens",
          "institutionalStatusId",
          "EQUAL",
          statusId,
          req.rawBearerToken,
          1
        ),
        runFirestoreQueryDocs(
          "documentServices",
          "requiredStatusIds",
          "ARRAY_CONTAINS",
          statusId,
          req.rawBearerToken,
          1
        )
      ]);
      if ([asgQuery, primaryUsersQuery, arrayUsersQuery, citizensQuery, servicesQuery].some(
        (q) => Boolean(q.error)
      )) {
        res.status(502).json({
          error: "No fue posible completar la verificaci\xF3n de dependencias en Firestore antes de eliminar."
        });
        return;
      }
      if (asgQuery.count > 0) {
        reasons.push("posee historial o asignaciones registradas en cuentas de usuario");
      }
      if (primaryUsersQuery.count > 0 || arrayUsersQuery.count > 0) {
        reasons.push("est\xE1 asignado actualmente a una o m\xE1s cuentas de usuario");
      }
      if (citizensQuery.count > 0) {
        reasons.push("figura referenciado en expedientes del registro ciudadano");
      }
      if (servicesQuery.count > 0) {
        reasons.push("est\xE1 configurado como requisito en servicios de la Oficina Documental");
      }
      res.json({
        ok: true,
        canDelete: reasons.length === 0,
        reasons
      });
    }
  );
  router.post(
    "/statuses/validate-manual-assignment",
    verifyBearerToken,
    requireAdminAuthorization("statuses"),
    async (req, res) => {
      const body = req.body || {};
      const targetUid = typeof body.targetUid === "string" ? body.targetUid.trim() : "";
      const statusId = typeof body.statusId === "string" ? body.statusId.trim() : "";
      const validFromRaw = typeof body.validFromISO === "string" && body.validFromISO.trim() ? body.validFromISO.trim().slice(0, 10) : (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const customValidUntilRaw = typeof body.validUntilISO === "string" ? body.validUntilISO.trim().slice(0, 10) : "";
      if (!targetUid || !statusId) {
        res.status(400).json({
          error: "Debe seleccionar una cuenta objetivo y una condici\xF3n institucional v\xE1lida."
        });
        return;
      }
      const [statusRaw, userRaw, userAsgRes, allStatusesRes] = await Promise.all([
        fetchFirestoreRestDoc("institutionalStatuses", statusId, req.rawBearerToken),
        fetchFirestoreRestDoc("users", targetUid, req.rawBearerToken),
        runFirestoreQueryDocs(
          "institutionalStatusAssignments",
          "uid",
          "EQUAL",
          targetUid,
          req.rawBearerToken,
          200
        ),
        listCollectionDocsViaRest("institutionalStatuses", req.rawBearerToken, 200)
      ]);
      if (!statusRaw) {
        res.status(404).json({ error: "La condici\xF3n institucional seleccionada no existe." });
        return;
      }
      if (!userRaw) {
        res.status(404).json({ error: "La cuenta de usuario seleccionada no existe." });
        return;
      }
      if (userAsgRes.error || !allStatusesRes.ok) {
        res.status(502).json({
          error: "No fue posible verificar las condiciones y asignaciones vigentes de la cuenta."
        });
        return;
      }
      const statusDef = statusRaw;
      const account = userRaw;
      const allStatuses = allStatusesRes.docs;
      const userAssignments = userAsgRes.docs;
      if (statusDef.isActive !== true) {
        res.status(409).json({
          error: "No se puede otorgar una condici\xF3n inhabilitada."
        });
        return;
      }
      const mode = statusDef.assignmentMode || "manual";
      if (mode === "automatic") {
        res.status(409).json({
          error: "Esta condici\xF3n es exclusivamente de asignaci\xF3n autom\xE1tica y no puede otorgarse manualmente."
        });
        return;
      }
      const todayISO = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const alreadyActive = userAssignments.some(
        (asg) => asg.statusId === statusId && resolveAssignmentEffectiveLifecycle(asg, todayISO) === "active"
      );
      if (alreadyActive) {
        res.status(409).json({
          error: "La cuenta ya posee esta condici\xF3n institucional vigente."
        });
        return;
      }
      const activeIdsForUser = Array.from(
        /* @__PURE__ */ new Set([
          ...userAssignments.filter((asg) => {
            const st = allStatuses.find((s) => s.statusId === asg.statusId);
            return resolveAssignmentEffectiveLifecycle(asg, todayISO) === "active" && (!st || st.isActive);
          }).map((a) => a.statusId),
          ...Array.isArray(account.institutionalStatusIds) ? account.institutionalStatusIds : [],
          ...account.institutionalStatusId ? [account.institutionalStatusId] : []
        ])
      );
      const eligibility = evaluateStatusAccessConditions(
        statusDef,
        account,
        activeIdsForUser
      );
      if (!eligibility.eligible) {
        res.status(409).json({
          error: `La cuenta no cumple las condiciones de acceso: ${eligibility.reasons.join(" ")}`
        });
        return;
      }
      const computedValidUntil = customValidUntilRaw || computeValidUntilISO(
        validFromRaw,
        statusDef.validityMode,
        statusDef.defaultValidityDays
      );
      const operatorName = req.adminAuth?.operatorName || req.adminAuth?.displayName || req.authUser?.email || "Administrador";
      res.json({
        ok: true,
        validFromISO: validFromRaw,
        validUntilISO: computedValidUntil,
        operatorName,
        validatedAtISO: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
  );
  router.post(
    "/statuses/evaluate-automatic-trigger",
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req, res) => {
      const adminAuth = req.adminAuth;
      if (!adminAuth.isRootAdmin && !adminAuth.modules.documents && !adminAuth.modules.documentary_office && !adminAuth.modules.applications && !adminAuth.modules.statuses) {
        res.status(403).json({
          error: "Sin autorizaci\xF3n administrativa para evaluar reglas autom\xE1ticas de estado."
        });
        return;
      }
      const body = req.body || {};
      const triggerEventType = typeof body.triggerEventType === "string" ? body.triggerEventType.trim() : "";
      const targetUid = typeof body.targetUid === "string" ? body.targetUid.trim() : "";
      const documentId = typeof body.documentId === "string" ? body.documentId.trim() : "";
      const serviceId = typeof body.serviceId === "string" ? body.serviceId.trim() : "";
      const applicationId = typeof body.applicationId === "string" ? body.applicationId.trim() : "";
      const applicationType = typeof body.applicationType === "string" ? body.applicationType.trim() : "";
      let isReissue = body.isReissue === true;
      if (![
        "document_issued",
        "document_annulled",
        "application_approved",
        "citizenship_approved"
      ].includes(triggerEventType)) {
        res.status(400).json({ error: "Tipo de evento disparador inv\xE1lido." });
        return;
      }
      if (!targetUid) {
        res.json({
          ok: true,
          toGrant: [],
          toReverse: [],
          skippedReasons: ["Sin cuenta destinataria asociada."]
        });
        return;
      }
      let verifiedReferenceId = "";
      let verifiedFolio = "";
      let verifiedServiceId = serviceId;
      let verifiedLinkedApplicationId = applicationId;
      if (triggerEventType === "document_issued" || triggerEventType === "document_annulled") {
        if (!documentId) {
          res.status(400).json({ error: "Falta el documentId del documento origen." });
          return;
        }
        const docRecord = await fetchFirestoreRestDoc(
          "documents",
          documentId,
          req.rawBearerToken
        );
        if (!docRecord) {
          res.status(404).json({ error: "Documento origen no encontrado en Firestore." });
          return;
        }
        const docStatus = typeof docRecord.status === "string" ? docRecord.status : "";
        if (triggerEventType === "document_issued" && docStatus !== "active") {
          res.status(409).json({
            error: "Protecci\xF3n anti-borrador: solo los documentos emitidos vigentes (active) pueden activar estados autom\xE1ticos."
          });
          return;
        }
        if (triggerEventType === "document_annulled" && docStatus !== "revoked") {
          res.status(409).json({
            error: "El documento indicado no figura en estado anulado/revocado."
          });
          return;
        }
        const docRecipientUid = String(
          docRecord.deliveredToUid || docRecord.ownerUid || ""
        ).trim();
        if (docRecipientUid && docRecipientUid !== targetUid) {
          res.status(403).json({
            error: "El titular destinatario no coincide con el documento oficial emitido en Firestore."
          });
          return;
        }
        verifiedReferenceId = documentId;
        verifiedFolio = typeof docRecord.folio === "string" ? docRecord.folio : "";
        verifiedServiceId = typeof docRecord.serviceId === "string" ? docRecord.serviceId : serviceId;
        verifiedLinkedApplicationId = typeof docRecord.linkedApplicationId === "string" ? docRecord.linkedApplicationId.trim() : applicationId;
        if (docRecord.reissuedFromDocumentId) {
          isReissue = true;
        }
      } else {
        if (!applicationId) {
          res.status(400).json({ error: "Falta el applicationId de la resoluci\xF3n." });
          return;
        }
        const appRecord = await fetchFirestoreRestDoc(
          "applications",
          applicationId,
          req.rawBearerToken
        );
        if (!appRecord || appRecord.status !== "approved") {
          res.status(409).json({
            error: "La solicitud o tr\xE1mite indicado no se encuentra aprobado oficialmente."
          });
          return;
        }
        if (triggerEventType === "citizenship_approved" && appRecord.type !== "citizenship") {
          res.status(409).json({
            error: "El evento de ciudadan\xEDa aprobada solo procede sobre solicitudes de ciudadan\xEDa aprobadas."
          });
          return;
        }
        const expectedAppUid = String(
          appRecord.beneficiaryTargetUid || appRecord.applicantUid || ""
        ).trim();
        if (expectedAppUid && expectedAppUid !== targetUid) {
          res.status(403).json({
            error: "La cuenta beneficiaria no coincide con el titular de la solicitud aprobada."
          });
          return;
        }
        verifiedReferenceId = applicationId;
        if (!verifiedServiceId && typeof appRecord.serviceId === "string") {
          verifiedServiceId = appRecord.serviceId.trim();
        }
      }
      const [allStatusesRes, userRaw, userAsgRes, serviceRaw] = await Promise.all([
        listCollectionDocsViaRest("institutionalStatuses", req.rawBearerToken, 200),
        fetchFirestoreRestDoc("users", targetUid, req.rawBearerToken),
        runFirestoreQueryDocs(
          "institutionalStatusAssignments",
          "uid",
          "EQUAL",
          targetUid,
          req.rawBearerToken,
          200
        ),
        verifiedServiceId ? fetchFirestoreRestDoc(
          "documentServices",
          verifiedServiceId,
          req.rawBearerToken
        ) : Promise.resolve(null)
      ]);
      if (!allStatusesRes.ok || userAsgRes.error) {
        res.status(502).json({
          error: "No fue posible consultar el cat\xE1logo de estados o las asignaciones del usuario."
        });
        return;
      }
      if (!userRaw) {
        res.json({
          ok: true,
          toGrant: [],
          toReverse: [],
          skippedReasons: ["La cuenta objetivo a\xFAn no existe en /users."]
        });
        return;
      }
      const allStatuses = allStatusesRes.docs;
      const account = userRaw;
      const userAssignments = userAsgRes.docs;
      const todayISO = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const serviceEffects = serviceRaw ? normalizeServiceInstitutionalEffects(
        serviceRaw.institutionalEffects || void 0
      ) : null;
      if (triggerEventType === "document_annulled") {
        const affected = userAssignments.filter(
          (asg) => asg.origin === "automatic" && asg.triggerReferenceId === verifiedReferenceId && resolveAssignmentEffectiveLifecycle(asg, todayISO) === "active"
        );
        const toReverse = affected.map((asg) => {
          const stDef = allStatuses.find((s) => s.statusId === asg.statusId);
          const ruleBehavior = resolveEffectiveReversalPolicy(serviceEffects, stDef);
          const hasOtherActiveSource = userAssignments.some(
            (other) => other.assignmentId !== asg.assignmentId && other.statusId === asg.statusId && resolveAssignmentEffectiveLifecycle(other, todayISO) === "active"
          );
          return {
            assignmentId: asg.assignmentId,
            statusId: asg.statusId,
            statusName: asg.statusNameSnapshot,
            behavior: ruleBehavior,
            hasOtherActiveSource
          };
        });
        res.json({ ok: true, toGrant: [], toReverse, skippedReasons: [] });
        return;
      }
      const activeIdsForUser = Array.from(
        /* @__PURE__ */ new Set([
          ...userAssignments.filter((asg) => {
            const st = allStatuses.find((s) => s.statusId === asg.statusId);
            return resolveAssignmentEffectiveLifecycle(asg, todayISO) === "active" && (!st || st.isActive);
          }).map((a) => a.statusId),
          ...Array.isArray(account.institutionalStatusIds) ? account.institutionalStatusIds : [],
          ...account.institutionalStatusId ? [account.institutionalStatusId] : []
        ])
      );
      const skippedReasons = [];
      const candidateMap = /* @__PURE__ */ new Map();
      const eventKind = triggerEventType;
      for (const st of allStatuses) {
        if (matchesAutomaticStatusRule(st, {
          eventType: eventKind,
          serviceId: verifiedServiceId,
          applicationType
        })) {
          candidateMap.set(st.statusId, {
            status: st,
            source: "status_rule"
          });
        }
      }
      if (serviceRaw && serviceEffects && serviceEffects.mode === "grant_statuses") {
        const effectStatusIds = serviceEffectMatchesTriggerEvent(
          { institutionalEffects: serviceEffects },
          eventKind
        );
        if (effectStatusIds.length > 0) {
          let serviceEffectAllowed = true;
          if (isReissue && !serviceEffects.allowOnReissue) {
            serviceEffectAllowed = false;
            skippedReasons.push(
              `Efectos de servicio "${String(serviceRaw.name || verifiedServiceId)}": omitidos por pol\xEDtica de no repetir concesiones al reexpedir.`
            );
          }
          if (serviceEffectAllowed && serviceEffects.requiresPriorApproval && eventKind === "document_issued") {
            if (!verifiedLinkedApplicationId) {
              serviceEffectAllowed = false;
              skippedReasons.push(
                `Efectos de servicio "${String(serviceRaw.name || verifiedServiceId)}": requiere solicitud aprobada previa.`
              );
            } else {
              const linkedApp = await fetchFirestoreRestDoc(
                "applications",
                verifiedLinkedApplicationId,
                req.rawBearerToken
              );
              if (!linkedApp || linkedApp.status !== "approved") {
                serviceEffectAllowed = false;
                skippedReasons.push(
                  `Efectos de servicio "${String(serviceRaw.name || verifiedServiceId)}": la solicitud vinculada no figura aprobada.`
                );
              }
            }
          }
          if (serviceEffectAllowed && !adminAuth.isRootAdmin) {
            const catRestricted = serviceEffects.allowedGrantApproverCategories.length > 0 && (adminAuth.adminCategory === "none" || !serviceEffects.allowedGrantApproverCategories.includes(
              adminAuth.adminCategory
            ));
            const uidRestricted = serviceEffects.allowedGrantApproverAdminUids.length > 0 && !serviceEffects.allowedGrantApproverAdminUids.includes(
              req.authUser.uid
            );
            if (catRestricted || uidRestricted) {
              serviceEffectAllowed = false;
              skippedReasons.push(
                `Efectos de servicio "${String(serviceRaw.name || verifiedServiceId)}": el operador actual no est\xE1 autorizado para aprobar la concesi\xF3n de estados configurada.`
              );
            }
          }
          if (serviceEffectAllowed) {
            for (const effStatusId of effectStatusIds) {
              const stDef = allStatuses.find((s) => s.statusId === effStatusId);
              if (!stDef) {
                skippedReasons.push(
                  `Estado "${effStatusId}" referenciado en el servicio ya no existe en el cat\xE1logo.`
                );
                continue;
              }
              if (!stDef.isActive) {
                skippedReasons.push(
                  `${stDef.name}: la condici\xF3n est\xE1 inhabilitada en Estados Institucionales.`
                );
                continue;
              }
              if (!candidateMap.has(stDef.statusId)) {
                candidateMap.set(stDef.statusId, {
                  status: stDef,
                  source: "service_effect"
                });
              }
            }
          }
        }
      }
      const toGrant = [];
      for (const { status: st, source } of candidateMap.values()) {
        const dedupeKey = `${targetUid}:${st.statusId}:${eventKind}:${verifiedReferenceId}`;
        const duplicateEvent = userAssignments.some(
          (asg) => asg.eventDedupeKey === dedupeKey
        );
        if (duplicateEvent) {
          skippedReasons.push(`${st.name}: evento ya procesado previamente.`);
          continue;
        }
        if (eventKind === "document_issued" && verifiedLinkedApplicationId && userAssignments.some(
          (asg) => asg.statusId === st.statusId && asg.triggerReferenceId === verifiedLinkedApplicationId
        )) {
          skippedReasons.push(
            `${st.name}: ya concedido previamente al aprobarse la solicitud vinculada (${verifiedLinkedApplicationId}).`
          );
          continue;
        }
        const preventDup = st.automaticRule?.preventDuplicates !== false;
        const alreadyActive = userAssignments.some(
          (asg) => asg.statusId === st.statusId && resolveAssignmentEffectiveLifecycle(asg, todayISO) === "active"
        );
        if (preventDup && alreadyActive) {
          skippedReasons.push(
            `${st.name}: la cuenta ya posee esta condici\xF3n vigente.`
          );
          continue;
        }
        const elig = evaluateStatusAccessConditions(st, account, activeIdsForUser);
        if (!elig.eligible) {
          skippedReasons.push(`${st.name}: ${elig.reasons.join(" ")}`);
          continue;
        }
        const validUntilISO = computeValidUntilISO(
          todayISO,
          st.validityMode,
          st.defaultValidityDays
        );
        const sections = Array.isArray(st.grantsInstitutionalSections) ? st.grantsInstitutionalSections : [];
        toGrant.push({
          statusId: st.statusId,
          statusCode: st.code,
          statusName: st.name,
          grantsSections: sections,
          grantsCitizenTier: false,
          validFromISO: todayISO,
          validUntilISO,
          eventDedupeKey: dedupeKey,
          triggerReferenceId: verifiedReferenceId,
          triggerDocumentFolio: verifiedFolio,
          triggerServiceId: verifiedServiceId,
          triggerSource: source
        });
      }
      res.json({ ok: true, toGrant, toReverse: [], skippedReasons });
    }
  );
  router.post(
    "/statuses/check-service-eligibility",
    verifyBearerToken,
    async (req, res) => {
      const uid = req.authUser.uid;
      const body = req.body || {};
      const serviceId = typeof body.serviceId === "string" ? body.serviceId.trim() : "";
      if (!serviceId) {
        res.status(400).json({ error: "Identificador de servicio requerido." });
        return;
      }
      const [svcRaw, userRaw, userAsgRes, allStatusesRes] = await Promise.all([
        fetchFirestoreRestDoc("documentServices", serviceId, req.rawBearerToken),
        fetchFirestoreRestDoc("users", uid, req.rawBearerToken),
        runFirestoreQueryDocs(
          "institutionalStatusAssignments",
          "uid",
          "EQUAL",
          uid,
          req.rawBearerToken,
          200
        ),
        listCollectionDocsViaRest("institutionalStatuses", req.rawBearerToken, 200)
      ]);
      if (!svcRaw) {
        res.status(404).json({ error: "Servicio documental no encontrado." });
        return;
      }
      if (!userRaw) {
        res.status(403).json({ error: "Cuenta de usuario no localizada." });
        return;
      }
      const account = userRaw;
      const allowedAccountCategories = Array.isArray(svcRaw.allowedAccountCategories) ? svcRaw.allowedAccountCategories : [];
      if (allowedAccountCategories.length > 0 && !allowedAccountCategories.includes(account.accountCategory)) {
        res.status(403).json({
          eligible: false,
          error: "Su categor\xEDa de cuenta no est\xE1 autorizada para este servicio documental."
        });
        return;
      }
      const requiredStatusIds = Array.isArray(svcRaw.requiredStatusIds) ? svcRaw.requiredStatusIds.filter(Boolean) : [];
      if (requiredStatusIds.length === 0) {
        res.json({ ok: true, eligible: true });
        return;
      }
      const allStatuses = allStatusesRes.ok ? allStatusesRes.docs : [];
      const assignments = userAsgRes.error ? [] : userAsgRes.docs;
      const todayISO = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
      const activeIds = /* @__PURE__ */ new Set();
      for (const asg of assignments) {
        const st = allStatuses.find((s) => s.statusId === asg.statusId);
        if (resolveAssignmentEffectiveLifecycle(asg, todayISO) === "active" && (!st || st.isActive)) {
          activeIds.add(asg.statusId);
        }
      }
      for (const id of [
        ...Array.isArray(account.institutionalStatusIds) ? account.institutionalStatusIds : [],
        ...account.institutionalStatusId ? [account.institutionalStatusId] : []
      ]) {
        const st = allStatuses.find((s) => s.statusId === id);
        const blocked = assignments.some(
          (asg) => asg.statusId === id && resolveAssignmentEffectiveLifecycle(asg, todayISO) !== "active"
        );
        if (!blocked && st?.isActive) {
          activeIds.add(id);
        }
      }
      const missingNames = requiredStatusIds.filter((reqId) => !activeIds.has(reqId)).map((reqId) => allStatuses.find((s) => s.statusId === reqId)?.name || reqId);
      if (missingNames.length > 0) {
        res.status(403).json({
          eligible: false,
          error: `Requiere condici\xF3n institucional vigente: ${missingNames.join(", ")}.`
        });
        return;
      }
      res.json({ ok: true, eligible: true });
    }
  );
  async function verifyDocumentNumberGlobalAvailability(input) {
    const check = validateDocumentNumberString(input.documentNumber);
    if (!check.valid) {
      return {
        available: false,
        reason: check.reason
      };
    }
    const clean = check.normalized;
    const lookupKey = buildDocumentNumberLookupKey(clean);
    if (!lookupKey) {
      return {
        available: false,
        reason: "N\xFAmero de documento inv\xE1lido para registro de verificaci\xF3n."
      };
    }
    const verifCheck = await checkFirestoreDocExists(
      "documentVerificationNumbers",
      lookupKey,
      input.rawBearerToken
    );
    if (verifCheck.error) {
      return {
        available: false,
        httpError: `No se pudo comprobar el \xEDndice de n\xFAmeros de documento para ${clean}: ${verifCheck.error}`
      };
    }
    if (verifCheck.exists) {
      return {
        available: false,
        reason: `El n\xFAmero de documento "${clean}" ya pertenece a un documento emitido registrado.`
      };
    }
    const docsCheck = await runFirestoreEqualityQuery(
      "documents",
      "documentNumber",
      clean,
      input.rawBearerToken,
      2
    );
    if (docsCheck.error) {
      return {
        available: false,
        httpError: `No se pudo verificar disponibilidad del n\xFAmero de documento ${clean}: ${docsCheck.error}`
      };
    }
    if (docsCheck.count > 0) {
      let sameDocOnly = false;
      if (input.excludeDocId && docsCheck.count === 1) {
        const ownDoc = await fetchFirestoreRestDoc(
          "documents",
          input.excludeDocId,
          input.rawBearerToken
        );
        if (ownDoc && ownDoc.documentNumber === clean) {
          sameDocOnly = true;
        }
      }
      if (!sameDocOnly) {
        return {
          available: false,
          reason: `El n\xFAmero de documento "${clean}" ya est\xE1 asignado a otro documento emitido.`
        };
      }
    }
    return { available: true };
  }
  async function verifyFolioGlobalAvailability(input) {
    const clean = input.folio.trim();
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(clean)) {
      return {
        available: false,
        reason: "El folio debe contener entre 3 y 64 caracteres (solo letras, n\xFAmeros, guiones y guion bajo)."
      };
    }
    const verifCheck = await checkFirestoreDocExists(
      "documentVerifications",
      clean,
      input.rawBearerToken
    );
    if (verifCheck.error) {
      return {
        available: false,
        httpError: `No se pudo comprobar el \xEDndice de verificaci\xF3n para ${clean}: ${verifCheck.error}`
      };
    }
    if (verifCheck.exists) {
      return {
        available: false,
        reason: `El folio "${clean}" ya pertenece a un documento emitido en el \xEDndice oficial de verificaci\xF3n.`
      };
    }
    const [convDocsCheck, dlDocsCheck, instDocsCheck, lawsCheck] = await Promise.all([
      runFirestoreEqualityQuery("documents", "folio", clean, input.rawBearerToken, 1),
      runFirestoreEqualityQuery(
        "downloadableDocuments",
        "folio",
        clean,
        input.rawBearerToken,
        2
      ),
      runFirestoreEqualityQuery(
        "institutionalDocuments",
        "folio",
        clean,
        input.rawBearerToken,
        2
      ),
      runFirestoreEqualityQuery(
        "lawsAndDecrees",
        "documentNumber",
        clean,
        input.rawBearerToken,
        1
      )
    ]);
    if (!convDocsCheck.error && convDocsCheck.count > 0) {
      return {
        available: false,
        reason: `El folio "${clean}" ya se encuentra asignado a un documento de Oficina Documental.`
      };
    }
    if (!lawsCheck.error && lawsCheck.count > 0) {
      return {
        available: false,
        reason: `El folio "${clean}" ya est\xE1 asignado en el archivo normativo hist\xF3rico.`
      };
    }
    if (!dlDocsCheck.error && dlDocsCheck.count > 0) {
      let sameDraftOnly = false;
      if (input.excludeDocId && dlDocsCheck.count === 1) {
        const ownDoc = await fetchFirestoreRestDoc(
          "downloadableDocuments",
          input.excludeDocId,
          input.rawBearerToken
        );
        if (ownDoc && ownDoc.folio === clean && ownDoc.status === "draft") {
          sameDraftOnly = true;
        }
      }
      if (!sameDraftOnly) {
        return {
          available: false,
          reason: `El folio "${clean}" ya est\xE1 registrado en un documento descargable previo.`
        };
      }
    }
    if (!instDocsCheck.error && instDocsCheck.count > 0) {
      let sameDocOnly = false;
      if (input.excludeDocId && instDocsCheck.count === 1) {
        const ownDoc = await fetchFirestoreRestDoc(
          "institutionalDocuments",
          input.excludeDocId,
          input.rawBearerToken
        );
        if (ownDoc && ownDoc.folio === clean) {
          sameDocOnly = true;
        }
      }
      if (!sameDocOnly) {
        return {
          available: false,
          reason: `El folio "${clean}" ya est\xE1 asignado a otro documento en Documentos Institucionales.`
        };
      }
    }
    return { available: true };
  }
  router.post(
    "/institutional-docs/check-folio-availability",
    verifyBearerToken,
    requireAdminAuthorization("laws"),
    async (req, res) => {
      const body = req.body || {};
      const folio = typeof body.folio === "string" ? body.folio.trim() : "";
      const excludeDocId = typeof body.excludeDocId === "string" ? body.excludeDocId.trim() : "";
      const avail = await verifyFolioGlobalAvailability({
        folio,
        rawBearerToken: req.rawBearerToken,
        excludeDocId
      });
      if (avail.httpError) {
        res.status(502).json({ error: avail.httpError });
        return;
      }
      res.json({ available: avail.available, reason: avail.reason });
    }
  );
  router.post(
    "/institutional-docs/allocate-folio",
    verifyBearerToken,
    requireAdminAuthorization("laws"),
    async (req, res) => {
      const callerUid = req.authUser.uid;
      const body = req.body || {};
      const typeId = typeof body.typeId === "string" ? body.typeId.trim() : "";
      if (!typeId || !/^[a-zA-Z0-9_-]{1,128}$/.test(typeId)) {
        res.status(400).json({ error: "Identificador de ficha documental inv\xE1lido." });
        return;
      }
      const typeDoc = await fetchFirestoreRestDoc(
        "institutionalDocTypes",
        typeId,
        req.rawBearerToken
      );
      if (!typeDoc) {
        res.status(404).json({ error: "La ficha documental seleccionada no existe." });
        return;
      }
      if (typeDoc.status !== "active") {
        res.status(409).json({
          error: "La ficha documental debe encontrarse activa para generar nuevos folios."
        });
        return;
      }
      const folioCfg = typeDoc.folioConfig || {};
      const prefix = String(folioCfg.prefix || typeDoc.code || "UNX-INST");
      const pattern = String(folioCfg.pattern || "{PREFIX}-{YYYY}-{SEQ}");
      const padding = Number(folioCfg.padding || 4);
      const annualReset = folioCfg.annualReset !== false;
      const nextConsecutive = Math.max(1, Number(folioCfg.nextConsecutive || 1));
      const configuredYear = Number(folioCfg.year || (/* @__PURE__ */ new Date()).getFullYear());
      const currentYear = annualReset ? (/* @__PURE__ */ new Date()).getFullYear() : configuredYear;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const inc = await runAtomicCounterIncrement({
          serviceId: typeId,
          prefix,
          initialNextConsecutive: nextConsecutive,
          annualReset,
          currentYear,
          updatedByUid: callerUid,
          rawBearerToken: req.rawBearerToken,
          collectionName: "institutionalDocCounters",
          idFieldName: "typeId"
        });
        if (!inc.ok) {
          res.status(500).json({ error: inc.error });
          return;
        }
        const candidateFolio = formatServerFolio({
          prefix,
          pattern,
          sequenceNumber: inc.sequenceNumber,
          padding,
          year: inc.year
        });
        const avail = await verifyFolioGlobalAvailability({
          folio: candidateFolio,
          rawBearerToken: req.rawBearerToken
        });
        if (avail.httpError) {
          res.status(502).json({ error: avail.httpError });
          return;
        }
        if (avail.available) {
          const nowISO = (/* @__PURE__ */ new Date()).toISOString();
          res.json({
            ok: true,
            folio: candidateFolio,
            sequenceNumber: inc.sequenceNumber,
            year: inc.year,
            serverIssueDate: nowISO.slice(0, 10),
            serverIssuedAtISO: nowISO
          });
          return;
        }
      }
      res.status(409).json({
        error: "Los siguientes consecutivos configurados en esta ficha ya se encuentran ocupados. Ajuste la numeraci\xF3n consecutiva en Configuraci\xF3n de la ficha."
      });
    }
  );
  router.post(
    "/institutional-docs/validate-category",
    verifyBearerToken,
    requireAdminAuthorization("laws"),
    async (req, res) => {
      const body = req.body || {};
      const categoryId = typeof body.categoryId === "string" ? body.categoryId.trim() : "";
      const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
      const name = typeof body.name === "string" ? body.name.trim() : "";
      if (!/^[A-Z0-9_-]{2,48}$/.test(code)) {
        res.status(400).json({
          error: "El identificador \xFAnico de categor\xEDa debe tener entre 2 y 48 caracteres (A-Z, 0-9, guion o guion bajo)."
        });
        return;
      }
      if (name.length < 2 || name.length > 120) {
        res.status(400).json({
          error: "El nombre de la categor\xEDa debe tener entre 2 y 120 caracteres."
        });
        return;
      }
      const existing = await runFirestoreQueryDocs(
        "institutionalDocCategories",
        "code",
        "EQUAL",
        code,
        req.rawBearerToken,
        5
      );
      if (existing.error) {
        res.status(502).json({
          error: `No fue posible validar unicidad de categor\xEDa: ${existing.error}`
        });
        return;
      }
      const conflict = existing.docs.find(
        (d) => String(d.categoryId || "") !== categoryId
      );
      if (conflict) {
        res.status(409).json({
          error: `Ya existe una categor\xEDa registrada con el identificador \xFAnico "${code}".`
        });
        return;
      }
      res.json({ ok: true, normalizedCode: code });
    }
  );
  router.post(
    "/institutional-docs/validate-ficha-config",
    verifyBearerToken,
    requireAdminAuthorization("laws"),
    async (req, res) => {
      const body = req.body || {};
      const typeId = typeof body.typeId === "string" ? body.typeId.trim() : "";
      const code = typeof body.code === "string" ? body.code.trim().toUpperCase() : "";
      const name = typeof body.name === "string" ? body.name.trim() : "";
      const allowedEntityIds = Array.isArray(body.allowedEntityIds) ? body.allowedEntityIds.filter(
        (x) => typeof x === "string" && x.trim().length > 0
      ) : [];
      const allowedAuthorityIds = Array.isArray(body.allowedAuthorityIds) ? body.allowedAuthorityIds.filter(
        (x) => typeof x === "string" && x.trim().length > 0
      ) : [];
      if (!/^[A-Z0-9_-]{2,48}$/.test(code)) {
        res.status(400).json({
          error: "El identificador interno \xFAnico de ficha debe contener entre 2 y 48 caracteres alfanum\xE9ricos o guiones."
        });
        return;
      }
      if (name.length < 2 || name.length > 160) {
        res.status(400).json({
          error: "El nombre de la ficha debe contener entre 2 y 160 caracteres."
        });
        return;
      }
      const existing = await runFirestoreQueryDocs(
        "institutionalDocTypes",
        "code",
        "EQUAL",
        code,
        req.rawBearerToken,
        5
      );
      if (existing.error) {
        res.status(502).json({
          error: `No fue posible comprobar unicidad de la ficha: ${existing.error}`
        });
        return;
      }
      const conflict = existing.docs.find((d) => String(d.typeId || "") !== typeId);
      if (conflict) {
        res.status(409).json({
          error: `Ya existe otra ficha con el identificador interno \xFAnico "${code}".`
        });
        return;
      }
      if (allowedEntityIds.length > 0 || allowedAuthorityIds.length > 0) {
        const actorsRes = await listCollectionDocsViaRest(
          "issuingActors",
          req.rawBearerToken,
          300
        );
        if (!actorsRes.ok) {
          res.status(502).json({
            error: "No fue posible validar entidades y autoridades frente al Centro de Firmas y Sellos."
          });
          return;
        }
        const actorMap = /* @__PURE__ */ new Map();
        for (const a of actorsRes.docs) {
          if (typeof a.actorId === "string") {
            actorMap.set(a.actorId, a);
          }
        }
        for (const eid of allowedEntityIds) {
          const ent = actorMap.get(eid);
          if (!ent || ent.actorType !== "entity" && ent.actorType !== "institution") {
            res.status(400).json({
              error: `La entidad "${eid}" no corresponde a una entidad o instituci\xF3n v\xE1lida en Centro de Firmas y Sellos.`
            });
            return;
          }
        }
        for (const aid of allowedAuthorityIds) {
          const authActor = actorMap.get(aid);
          if (!authActor || authActor.actorType !== "authority") {
            res.status(400).json({
              error: `La autoridad "${aid}" no existe o no tiene tipo autoridad en Centro de Firmas y Sellos.`
            });
            return;
          }
          const parentId = String(authActor.parentEntityId || "").trim();
          if (allowedEntityIds.length > 0 && parentId && !allowedEntityIds.includes(parentId)) {
            res.status(400).json({
              error: `La autoridad "${String(authActor.name || aid)}" pertenece a una entidad no autorizada en esta ficha (${String(authActor.parentEntityName || parentId)}).`
            });
            return;
          }
        }
      }
      res.json({ ok: true, normalizedCode: code });
    }
  );
  router.post(
    "/institutional-docs/validate-incorporation",
    verifyBearerToken,
    requireAdminAuthorization("laws"),
    async (req, res) => {
      const callerUid = req.authUser.uid;
      const adminAuth = req.adminAuth;
      const body = req.body || {};
      const docId = typeof body.docId === "string" ? body.docId.trim() : "";
      const typeId = typeof body.typeId === "string" ? body.typeId.trim() : "";
      const title = typeof body.title === "string" ? body.title.trim() : "";
      const rawCustomFolio = typeof body.customFolio === "string" ? body.customFolio.trim() : "";
      const creationMode = body.creationMode === "design" ? "design" : "upload";
      const issueDate = typeof body.issueDate === "string" ? body.issueDate.trim().slice(0, 40) : "";
      const categoryIds = Array.isArray(body.categoryIds) ? body.categoryIds.filter(
        (x) => typeof x === "string" && x.trim().length > 0
      ) : [];
      const issuerEntityId = typeof body.issuerEntityId === "string" ? body.issuerEntityId.trim() : "";
      const issuerAuthorityId = typeof body.issuerAuthorityId === "string" ? body.issuerAuthorityId.trim() : "";
      const templateSerialized = typeof body.templateSerialized === "string" ? body.templateSerialized : "";
      const signatureIds = Array.isArray(body.signatureIds) ? body.signatureIds.filter(
        (x) => typeof x === "string" && x.trim().length > 0
      ) : [];
      const sealIds = Array.isArray(body.sealIds) ? body.sealIds.filter(
        (x) => typeof x === "string" && x.trim().length > 0
      ) : [];
      const autoAllocateIfBlank = body.autoAllocateIfBlank !== false;
      if (!typeId || !/^[a-zA-Z0-9_-]{1,128}$/.test(typeId)) {
        res.status(400).json({ error: "Debe seleccionar una ficha documental v\xE1lida." });
        return;
      }
      if (title.length < 3 || title.length > 240) {
        res.status(400).json({
          error: "El t\xEDtulo del documento debe contener entre 3 y 240 caracteres."
        });
        return;
      }
      if (!issueDate || !/^\d{4}-\d{2}-\d{2}/.test(issueDate)) {
        res.status(400).json({
          error: "Debe indicar una fecha de emisi\xF3n v\xE1lida (AAAA-MM-DD)."
        });
        return;
      }
      if (categoryIds.length === 0) {
        res.status(400).json({
          error: "Debe seleccionar al menos una categor\xEDa documental registrada."
        });
        return;
      }
      if (!issuerEntityId && !issuerAuthorityId) {
        res.status(400).json({
          error: "Debe seleccionar al menos una entidad emisora o autoridad emisora del Centro de Firmas y Sellos."
        });
        return;
      }
      if (creationMode === "design" && templateSerialized.includes("{{firma_digital}}")) {
        res.status(400).json({
          error: "El dise\xF1o contiene la variable prohibida `{{firma_digital}}`. Emplee `{{firma_autoridad_emisora}}` vinculada a una firma gr\xE1fica v\xE1lida."
        });
        return;
      }
      const [typeDoc, catsRes, entityDoc, authorityDoc] = await Promise.all([
        fetchFirestoreRestDoc("institutionalDocTypes", typeId, req.rawBearerToken),
        listCollectionDocsViaRest("institutionalDocCategories", req.rawBearerToken, 200),
        issuerEntityId ? fetchFirestoreRestDoc("issuingActors", issuerEntityId, req.rawBearerToken) : Promise.resolve(null),
        issuerAuthorityId ? fetchFirestoreRestDoc("issuingActors", issuerAuthorityId, req.rawBearerToken) : Promise.resolve(null)
      ]);
      if (!typeDoc) {
        res.status(404).json({ error: "La ficha documental seleccionada no existe." });
        return;
      }
      if (typeDoc.status !== "active") {
        res.status(409).json({
          error: "No se pueden incorporar nuevos documentos en una ficha inactiva o archivada."
        });
        return;
      }
      if (!catsRes.ok) {
        res.status(502).json({
          error: "No fue posible verificar el cat\xE1logo oficial de categor\xEDas documentales."
        });
        return;
      }
      const catMap = /* @__PURE__ */ new Map();
      for (const c of catsRes.docs) {
        if (typeof c.categoryId === "string") catMap.set(c.categoryId, c);
      }
      const allowedFichaCats = Array.isArray(typeDoc.allowedCategoryIds) ? typeDoc.allowedCategoryIds.map((x) => String(x)) : [];
      const categoryNamesSnapshot = [];
      for (const cid of categoryIds) {
        const cat = catMap.get(cid);
        if (!cat || cat.isActive !== true) {
          res.status(400).json({
            error: `La categor\xEDa "${cid}" no existe o se encuentra inactiva.`
          });
          return;
        }
        if (allowedFichaCats.length > 0 && !allowedFichaCats.includes(cid)) {
          res.status(403).json({
            error: `La categor\xEDa "${String(cat.name || cid)}" no est\xE1 habilitada en la configuraci\xF3n de esta ficha.`
          });
          return;
        }
        categoryNamesSnapshot.push(String(cat.name || cid));
      }
      const allowedEntityIds = Array.isArray(typeDoc.allowedEntityIds) ? typeDoc.allowedEntityIds.map((x) => String(x)) : [];
      const allowedAuthorityIds = Array.isArray(typeDoc.allowedAuthorityIds) ? typeDoc.allowedAuthorityIds.map((x) => String(x)) : [];
      if (issuerEntityId) {
        if (!entityDoc || entityDoc.status !== "active") {
          res.status(403).json({
            error: "La entidad emisora seleccionada no existe o no est\xE1 activa en Centro de Firmas y Sellos."
          });
          return;
        }
        if (allowedEntityIds.length > 0 && !allowedEntityIds.includes(issuerEntityId)) {
          res.status(403).json({
            error: "La entidad emisora seleccionada no est\xE1 autorizada en la configuraci\xF3n de esta ficha."
          });
          return;
        }
      }
      if (issuerAuthorityId) {
        if (!authorityDoc || authorityDoc.status !== "active" || authorityDoc.actorType !== "authority") {
          res.status(403).json({
            error: "La autoridad emisora seleccionada no existe o no est\xE1 activa en Centro de Firmas y Sellos."
          });
          return;
        }
        if (allowedAuthorityIds.length > 0 && !allowedAuthorityIds.includes(issuerAuthorityId)) {
          res.status(403).json({
            error: "La autoridad emisora seleccionada no est\xE1 autorizada en la configuraci\xF3n de esta ficha."
          });
          return;
        }
        const authParentEntityId = String(authorityDoc.parentEntityId || "").trim();
        if (issuerEntityId && authParentEntityId && authParentEntityId !== issuerEntityId) {
          res.status(409).json({
            error: `Inconsistencia entidad-autoridad: "${String(authorityDoc.name || issuerAuthorityId)}" est\xE1 vinculada en Centro de Firmas y Sellos a "${String(authorityDoc.parentEntityName || authParentEntityId)}", no a "${String(entityDoc?.name || issuerEntityId)}".`
          });
          return;
        }
      }
      if (creationMode === "design") {
        for (const sigId of signatureIds) {
          const sig = await fetchFirestoreRestDoc(
            "institutionalSignatures",
            sigId,
            req.rawBearerToken
          );
          if (!sig || sig.status !== "active") {
            res.status(403).json({
              error: `La firma gr\xE1fica "${sigId}" no existe o no est\xE1 activa.`
            });
            return;
          }
          const dateCheck = isResourceWithinValidityDates(sig.validFrom, sig.validUntil);
          if (!dateCheck.valid) {
            res.status(403).json({
              error: `Firma "${String(sig.label || sigId)}": ${dateCheck.reason}`
            });
            return;
          }
          const ownerId = String(sig.ownerActorId || "").trim();
          if (ownerId) {
            const ownerActor = await fetchFirestoreRestDoc(
              "issuingActors",
              ownerId,
              req.rawBearerToken
            );
            if (!ownerActor || ownerActor.status !== "active") {
              res.status(403).json({
                error: `El titular de la firma "${String(sig.label || sigId)}" no se encuentra activo.`
              });
              return;
            }
            if (issuerAuthorityId && String(sig.ownerActorType || "") === "authority" && ownerId !== issuerAuthorityId) {
              res.status(403).json({
                error: `La firma personal "${String(sig.label || sigId)}" pertenece a otra autoridad distinta a la seleccionada.`
              });
              return;
            }
            if (ownerId !== issuerAuthorityId && ownerId !== issuerEntityId) {
              res.status(403).json({
                error: `La firma "${String(sig.label || sigId)}" pertenece a otro actor emisor distinto a la entidad/autoridad elegida.`
              });
              return;
            }
          }
        }
        for (const sealId of sealIds) {
          const seal = await fetchFirestoreRestDoc(
            "institutionalSeals",
            sealId,
            req.rawBearerToken
          );
          if (!seal || seal.status !== "active") {
            res.status(403).json({
              error: `El sello "${sealId}" no existe o no est\xE1 activo.`
            });
            return;
          }
          const dateCheck = isResourceWithinValidityDates(seal.validFrom, seal.validUntil);
          if (!dateCheck.valid) {
            res.status(403).json({
              error: `Sello "${String(seal.label || sealId)}": ${dateCheck.reason}`
            });
            return;
          }
          const ownerId = String(seal.ownerActorId || "").trim();
          if (ownerId) {
            const ownerActor = await fetchFirestoreRestDoc(
              "issuingActors",
              ownerId,
              req.rawBearerToken
            );
            if (!ownerActor || ownerActor.status !== "active") {
              res.status(403).json({
                error: `El emisor titular del sello "${String(seal.label || sealId)}" no se encuentra activo.`
              });
              return;
            }
            if (ownerId !== issuerAuthorityId && ownerId !== issuerEntityId) {
              res.status(403).json({
                error: `El sello "${String(seal.label || sealId)}" pertenece a otro actor emisor distinto a la entidad/autoridad elegida.`
              });
              return;
            }
          }
        }
      }
      let finalFolio = rawCustomFolio;
      let folioIsCustom = Boolean(rawCustomFolio);
      if (finalFolio) {
        const avail = await verifyFolioGlobalAvailability({
          folio: finalFolio,
          rawBearerToken: req.rawBearerToken,
          excludeDocId: docId
        });
        if (avail.httpError) {
          res.status(502).json({ error: avail.httpError });
          return;
        }
        if (!avail.available) {
          res.status(409).json({
            error: avail.reason || `El folio "${finalFolio}" ya se encuentra en uso.`
          });
          return;
        }
      } else if (autoAllocateIfBlank) {
        const folioCfg = typeDoc.folioConfig || {};
        const prefix = String(folioCfg.prefix || typeDoc.code || "UNX-INST");
        const pattern = String(folioCfg.pattern || "{PREFIX}-{YYYY}-{SEQ}");
        const padding = Number(folioCfg.padding || 4);
        const annualReset = folioCfg.annualReset !== false;
        const nextConsecutive = Math.max(1, Number(folioCfg.nextConsecutive || 1));
        const configuredYear = Number(folioCfg.year || (/* @__PURE__ */ new Date()).getFullYear());
        const currentYear = annualReset ? (/* @__PURE__ */ new Date()).getFullYear() : configuredYear;
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const inc = await runAtomicCounterIncrement({
            serviceId: typeId,
            prefix,
            initialNextConsecutive: nextConsecutive,
            annualReset,
            currentYear,
            updatedByUid: callerUid,
            rawBearerToken: req.rawBearerToken,
            collectionName: "institutionalDocCounters",
            idFieldName: "typeId"
          });
          if (!inc.ok) {
            res.status(500).json({ error: inc.error });
            return;
          }
          const candidate = formatServerFolio({
            prefix,
            pattern,
            sequenceNumber: inc.sequenceNumber,
            padding,
            year: inc.year
          });
          const avail = await verifyFolioGlobalAvailability({
            folio: candidate,
            rawBearerToken: req.rawBearerToken
          });
          if (avail.httpError) {
            res.status(502).json({ error: avail.httpError });
            return;
          }
          if (avail.available) {
            finalFolio = candidate;
            folioIsCustom = false;
            break;
          }
        }
        if (!finalFolio) {
          res.status(409).json({
            error: "No fue posible asignar un folio consecutivo disponible. Ajuste el prefijo o consecutivo de la ficha."
          });
          return;
        }
      }
      const entityName = String(entityDoc?.name || authorityDoc?.parentEntityName || "");
      const authorityName = String(
        authorityDoc?.holderName || authorityDoc?.name || ""
      );
      const authorityTitle = String(
        authorityDoc?.officialTitle || authorityDoc?.name || ""
      );
      const authorityLabel = authorityName || entityName || "Autoridad Institucional";
      const integrity = buildIntegrityTuple({
        folio: finalFolio || `DRAFT-${docId}`,
        title,
        category: categoryNamesSnapshot[0] || String(typeDoc.name || "institutional"),
        issuingAuthority: authorityLabel,
        issueDate,
        uid: callerUid
      });
      res.json({
        ok: true,
        folio: finalFolio,
        folioIsCustom,
        verificationCode: integrity.verificationCode,
        sha256Checksum: integrity.sha256Checksum,
        incorporatedAtISO: (/* @__PURE__ */ new Date()).toISOString(),
        categoryNamesSnapshot,
        entityId: issuerEntityId || String(authorityDoc?.parentEntityId || ""),
        entityName,
        authorityId: issuerAuthorityId,
        authorityName,
        authorityTitle,
        operatorName: adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || "",
        operatorEmail: adminAuth.operatorEmail || req.authUser?.email || ""
      });
    }
  );
  router.post(
    "/newspaper/validate-action",
    verifyBearerToken,
    requireAdminAuthorization("newspaper"),
    async (req, res) => {
      const adminAuth = req.adminAuth;
      const body = req.body || {};
      const operation = String(body.operation || "").trim();
      const targetStatus = String(body.targetStatus || "draft").trim();
      const scheduledAtISO = String(body.scheduledAtISO || "").trim();
      const validStatuses = /* @__PURE__ */ new Set([
        "draft",
        "in_review",
        "approved",
        "scheduled",
        "published",
        "withdrawn",
        "archived"
      ]);
      if (operation === "catalog") {
        if (!adminAuth.granularPermissions.manageNewspaperCatalog) {
          res.status(403).json({
            error: "No posee permiso granular para administrar secciones o categor\xEDas del Peri\xF3dico Institucional."
          });
          return;
        }
        res.json({
          ok: true,
          operatorName: adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || "",
          operatorEmail: adminAuth.operatorEmail || req.authUser?.email || "",
          serverNowISO: (/* @__PURE__ */ new Date()).toISOString()
        });
        return;
      }
      if (operation === "frontpage") {
        if (!adminAuth.granularPermissions.manageNewspaperFrontpage) {
          res.status(403).json({
            error: "No posee permiso granular para configurar la portada del Peri\xF3dico Institucional."
          });
          return;
        }
        res.json({
          ok: true,
          operatorName: adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || "",
          operatorEmail: adminAuth.operatorEmail || req.authUser?.email || "",
          serverNowISO: (/* @__PURE__ */ new Date()).toISOString()
        });
        return;
      }
      if (!validStatuses.has(targetStatus)) {
        res.status(400).json({ error: "Estado editorial de publicaci\xF3n inv\xE1lido." });
        return;
      }
      if ((targetStatus === "draft" || targetStatus === "in_review") && !adminAuth.granularPermissions.editNewspaperArticles && !adminAuth.granularPermissions.reviewApproveNewspaper) {
        res.status(403).json({
          error: "No posee permiso granular para redactar, editar o devolver publicaciones."
        });
        return;
      }
      if (targetStatus === "approved" && !adminAuth.granularPermissions.reviewApproveNewspaper) {
        res.status(403).json({
          error: "No posee permiso granular para aprobar publicaciones editoriales."
        });
        return;
      }
      if (["scheduled", "published", "withdrawn", "archived"].includes(targetStatus) && !adminAuth.granularPermissions.publishScheduleNewspaper) {
        res.status(403).json({
          error: "No posee permiso granular para programar, publicar, retirar o archivar publicaciones."
        });
        return;
      }
      let scheduledAtMs = 0;
      if (targetStatus === "scheduled") {
        if (!scheduledAtISO) {
          res.status(400).json({
            error: "Debe indicar una fecha y hora programada v\xE1lida para programar la publicaci\xF3n."
          });
          return;
        }
        const parsedMs = Date.parse(scheduledAtISO);
        if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
          res.status(400).json({
            error: "La fecha y hora programada debe ser posterior al momento actual."
          });
          return;
        }
        scheduledAtMs = parsedMs;
      }
      res.json({
        ok: true,
        targetStatus,
        scheduledAtMs,
        operatorName: adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || "",
        operatorEmail: adminAuth.operatorEmail || req.authUser?.email || "",
        serverNowISO: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
  );
  router.post(
    "/communications/validate-action",
    verifyBearerToken,
    requireAdminAuthorization("communications"),
    async (req, res) => {
      const adminAuth = req.adminAuth;
      const body = req.body || {};
      const operation = String(body.operation || "").trim();
      if (operation === "catalog") {
        if (!adminAuth.granularPermissions.manageCommunicationCatalog) {
          res.status(403).json({
            error: "No posee permiso granular para administrar categor\xEDas o tipos de comunicados."
          });
          return;
        }
        res.json({
          ok: true,
          operatorName: adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || "",
          operatorEmail: adminAuth.operatorEmail || req.authUser?.email || "",
          serverNowISO: (/* @__PURE__ */ new Date()).toISOString()
        });
        return;
      }
      const targetStatus = String(body.targetStatus || "draft").trim();
      const audienceType = String(body.audienceType || "public").trim();
      const placement = String(body.placement || "portal_public").trim();
      const issuerEntityId = String(body.issuerEntityId || "").trim();
      const issuerAuthorityId = String(body.issuerAuthorityId || "").trim();
      const legacyIssuingAuthority = String(body.issuingAuthority || "").trim();
      const scheduledAtISO = String(body.scheduledAtISO || "").trim();
      const validFromISO = String(body.validFromISO || "").trim();
      const validUntilISO = String(body.validUntilISO || "").trim();
      const audienceChanged = body.audienceChanged === true;
      const validStatuses = /* @__PURE__ */ new Set([
        "draft",
        "pending_review",
        "approved",
        "scheduled",
        "published",
        "withdrawn",
        "archived"
      ]);
      if (!validStatuses.has(targetStatus)) {
        res.status(400).json({ error: "Estado de comunicado inv\xE1lido." });
        return;
      }
      if ((targetStatus === "draft" || targetStatus === "pending_review") && !adminAuth.granularPermissions.editCommunications && !adminAuth.granularPermissions.reviewApproveCommunications) {
        res.status(403).json({
          error: "No posee permiso granular para redactar o editar comunicados."
        });
        return;
      }
      if (targetStatus === "approved" && !adminAuth.granularPermissions.reviewApproveCommunications) {
        res.status(403).json({
          error: "No posee permiso granular para aprobar comunicados oficiales."
        });
        return;
      }
      if (["scheduled", "published", "withdrawn", "archived"].includes(targetStatus) && !adminAuth.granularPermissions.publishScheduleCommunications) {
        res.status(403).json({
          error: "No posee permiso granular para programar, publicar, retirar o archivar comunicados."
        });
        return;
      }
      if (audienceChanged && !adminAuth.granularPermissions.manageCommunicationAudiences) {
        res.status(403).json({
          error: "No posee permiso granular para modificar destinatarios o ubicaci\xF3n del comunicado."
        });
        return;
      }
      if (placement === "mi_espacio" && audienceType === "public") {
        res.status(400).json({
          error: "Los comunicados exclusivos de Mi Espacio deben dirigirse a usuarios autenticados (no a p\xFAblico an\xF3nimo)."
        });
        return;
      }
      let entityDoc = null;
      let authorityDoc = null;
      if (issuerEntityId) {
        entityDoc = await fetchFirestoreRestDoc(
          "issuingActors",
          issuerEntityId,
          req.rawBearerToken
        );
        if (!entityDoc || entityDoc.status !== "active") {
          res.status(403).json({
            error: "La entidad emisora seleccionada no existe o no est\xE1 activa en Centro de Firmas y Sellos."
          });
          return;
        }
      }
      if (issuerAuthorityId) {
        authorityDoc = await fetchFirestoreRestDoc(
          "issuingActors",
          issuerAuthorityId,
          req.rawBearerToken
        );
        if (!authorityDoc || authorityDoc.status !== "active" || authorityDoc.actorType !== "authority") {
          res.status(403).json({
            error: "La autoridad emisora seleccionada no existe o no est\xE1 activa en Centro de Firmas y Sellos."
          });
          return;
        }
        const parentId = String(authorityDoc.parentEntityId || "").trim();
        if (issuerEntityId && parentId && parentId !== issuerEntityId) {
          res.status(409).json({
            error: `La autoridad "${String(authorityDoc.name || issuerAuthorityId)}" est\xE1 vinculada a "${String(authorityDoc.parentEntityName || parentId)}", no a la entidad seleccionada.`
          });
          return;
        }
      }
      if (!issuerEntityId && !issuerAuthorityId && !legacyIssuingAuthority) {
        res.status(400).json({
          error: "Debe seleccionar una entidad o autoridad emisora registrada en el Centro de Firmas y Sellos."
        });
        return;
      }
      let scheduledAtMs = 0;
      if (targetStatus === "scheduled") {
        if (!scheduledAtISO) {
          res.status(400).json({
            error: "Indique fecha y hora para programar el comunicado."
          });
          return;
        }
        const parsedMs = Date.parse(scheduledAtISO);
        if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
          res.status(400).json({
            error: "La fecha y hora de programaci\xF3n debe ser posterior al momento actual."
          });
          return;
        }
        scheduledAtMs = parsedMs;
      }
      let validUntilMs = 0;
      if (validUntilISO) {
        const parsedEnd = /^\d{4}-\d{2}-\d{2}$/.test(validUntilISO) ? Date.parse(`${validUntilISO}T23:59:59.999Z`) : Date.parse(validUntilISO);
        if (!Number.isFinite(parsedEnd)) {
          res.status(400).json({ error: "Fecha de vencimiento inv\xE1lida." });
          return;
        }
        if (validFromISO) {
          const parsedStart = Date.parse(validFromISO);
          if (Number.isFinite(parsedStart) && parsedEnd < parsedStart) {
            res.status(400).json({
              error: "La fecha de vencimiento no puede ser anterior al inicio de vigencia."
            });
            return;
          }
        }
        validUntilMs = parsedEnd;
      }
      const entityName = String(
        entityDoc?.name || authorityDoc?.parentEntityName || ""
      );
      const authorityName = String(
        authorityDoc?.holderName || authorityDoc?.name || ""
      );
      const authorityTitle = String(
        authorityDoc?.officialTitle || authorityDoc?.name || ""
      );
      const canonicalIssuingAuthority = authorityName && entityName ? `${authorityTitle ? `${authorityTitle} \u2014 ` : ""}${authorityName} (${entityName})` : authorityName || entityName || legacyIssuingAuthority;
      res.json({
        ok: true,
        targetStatus,
        scheduledAtMs,
        validUntilMs,
        entityId: issuerEntityId || String(authorityDoc?.parentEntityId || ""),
        entityName,
        authorityId: issuerAuthorityId,
        authorityName,
        authorityTitle,
        issuingAuthority: canonicalIssuingAuthority,
        operatorName: adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || "",
        operatorEmail: adminAuth.operatorEmail || req.authUser?.email || "",
        serverNowISO: (/* @__PURE__ */ new Date()).toISOString()
      });
    }
  );
  const extractTemplateResourceIds = (record, kind) => {
    const found = /* @__PURE__ */ new Set();
    const visitElements = (elements) => {
      if (!Array.isArray(elements)) return;
      for (const item of elements) {
        if (!item || typeof item !== "object") continue;
        const el = item;
        if (el.kind === kind && typeof el.resourceId === "string" && el.resourceId.trim()) {
          found.add(el.resourceId.trim());
        }
      }
    };
    const visitTemplateConfig = (cfg) => {
      if (!cfg || typeof cfg !== "object") return;
      const obj = cfg;
      visitElements(obj.elements);
      if (Array.isArray(obj.pages)) {
        for (const page of obj.pages) {
          if (page && typeof page === "object") {
            visitElements(page.elements);
          }
        }
      }
    };
    visitTemplateConfig(record.templateConfig);
    if (record.renderedSnapshot && typeof record.renderedSnapshot === "object") {
      const snap = record.renderedSnapshot;
      visitTemplateConfig(snap.templateConfig);
      if (Array.isArray(snap.assets)) {
        for (const asset of snap.assets) {
          if (!asset || typeof asset !== "object") continue;
          const a = asset;
          if (a.kind === kind && typeof a.resourceId === "string" && a.resourceId.trim()) {
            found.add(a.resourceId.trim());
          }
        }
      }
    }
    return found;
  };
  const inspectCentroFirmasDependencies = async (resourceType, resourceId, rawBearerToken) => {
    const counts = {
      childActors: 0,
      signatures: 0,
      seals: 0,
      documentServices: 0,
      institutionalDocTypes: 0,
      issuedDocuments: 0,
      institutionalDocuments: 0,
      downloadableDocuments: 0,
      communications: 0,
      pendingOperations: 0
    };
    const reasons = [];
    const resourceUsageCounts = {};
    const details = [];
    if (resourceType === "actor") {
      const [
        childrenQ,
        sigsQ,
        sealsQ,
        servicesRes2,
        instTypesRes,
        docsRes2,
        instDocsRes2,
        dlDocsRes2,
        commsEntityQ,
        commsAuthQ,
        appsRes
      ] = await Promise.all([
        runFirestoreQueryDocs("issuingActors", "parentEntityId", "EQUAL", resourceId, rawBearerToken, 80),
        runFirestoreQueryDocs("institutionalSignatures", "ownerActorId", "EQUAL", resourceId, rawBearerToken, 80),
        runFirestoreQueryDocs("institutionalSeals", "ownerActorId", "EQUAL", resourceId, rawBearerToken, 80),
        listCollectionDocsViaRest("documentServices", rawBearerToken, 400),
        listCollectionDocsViaRest("institutionalDocTypes", rawBearerToken, 400),
        listCollectionDocsViaRest("documents", rawBearerToken, 450),
        listCollectionDocsViaRest("institutionalDocuments", rawBearerToken, 450),
        listCollectionDocsViaRest("downloadableDocuments", rawBearerToken, 450),
        runFirestoreQueryDocs("communications", "issuerEntityId", "EQUAL", resourceId, rawBearerToken, 200),
        runFirestoreQueryDocs("communications", "issuerAuthorityId", "EQUAL", resourceId, rawBearerToken, 200),
        listCollectionDocsViaRest("applications", rawBearerToken, 400)
      ]);
      const queryErrors = [
        childrenQ.error,
        sigsQ.error,
        sealsQ.error,
        servicesRes2.ok ? void 0 : servicesRes2.error,
        instTypesRes.ok ? void 0 : instTypesRes.error,
        docsRes2.ok ? void 0 : docsRes2.error,
        instDocsRes2.ok ? void 0 : instDocsRes2.error,
        dlDocsRes2.ok ? void 0 : dlDocsRes2.error,
        commsEntityQ.error,
        commsAuthQ.error
      ].filter(Boolean);
      if (queryErrors.length > 0) {
        return {
          ok: false,
          error: `No se pudo verificar completamente el grafo de dependencias (${queryErrors[0]}).`
        };
      }
      const childList = childrenQ.docs.filter((d) => String(d.actorId || "") !== resourceId);
      counts.childActors = childList.length;
      counts.signatures = sigsQ.count;
      counts.seals = sealsQ.count;
      for (const child of childList) {
        details.push({
          category: "child_actor",
          id: String(child.actorId || ""),
          label: String(child.name || child.actorId || ""),
          status: String(child.status || "active"),
          reference: String(child.code || "")
        });
      }
      const ownedSigIds = new Set(
        sigsQ.docs.map((s) => String(s.signatureId || "")).filter(Boolean)
      );
      const ownedSealIds = new Set(
        sealsQ.docs.map((s) => String(s.sealId || "")).filter(Boolean)
      );
      for (const id of [...ownedSigIds, ...ownedSealIds]) {
        resourceUsageCounts[id] = 0;
      }
      const countOwnedUsageInRecord = (rec, includeForTotalCount = true) => {
        const sigsUsed = extractTemplateResourceIds(rec, "signature");
        const sealsUsed = extractTemplateResourceIds(rec, "seal");
        for (const sId of sigsUsed) {
          if (ownedSigIds.has(sId) && includeForTotalCount) {
            resourceUsageCounts[sId] = (resourceUsageCounts[sId] || 0) + 1;
          }
        }
        for (const sealId of sealsUsed) {
          if (ownedSealIds.has(sealId) && includeForTotalCount) {
            resourceUsageCounts[sealId] = (resourceUsageCounts[sealId] || 0) + 1;
          }
        }
        return { sigsUsed, sealsUsed };
      };
      const affectedServiceIds = /* @__PURE__ */ new Set();
      if (servicesRes2.ok) {
        for (const svc of servicesRes2.docs) {
          const svcId = String(svc.serviceId || "");
          const { sigsUsed, sealsUsed } = countOwnedUsageInRecord(svc, false);
          const directActorMatch = String(svc.issuerEntityId || "") === resourceId || String(svc.issuerAuthorityId || "") === resourceId;
          const usesOwnedResource = Array.from(sigsUsed).some((id) => ownedSigIds.has(id)) || Array.from(sealsUsed).some((id) => ownedSealIds.has(id));
          if (directActorMatch || usesOwnedResource) {
            counts.documentServices += 1;
            if (svcId) affectedServiceIds.add(svcId);
            details.push({
              category: "service",
              id: svcId,
              label: String(svc.name || svcId),
              status: String(svc.status || "created"),
              reference: String(svc.code || "")
            });
          }
        }
      }
      if (instTypesRes.ok) {
        for (const tp of instTypesRes.docs) {
          const entities = Array.isArray(tp.allowedEntityIds) ? tp.allowedEntityIds : [];
          const authorities = Array.isArray(tp.allowedAuthorityIds) ? tp.allowedAuthorityIds : [];
          if (entities.includes(resourceId) || authorities.includes(resourceId)) {
            counts.institutionalDocTypes += 1;
            details.push({
              category: "doc_type",
              id: String(tp.typeId || ""),
              label: String(tp.name || tp.typeId || ""),
              status: String(tp.status || "active"),
              reference: String(tp.code || "")
            });
          }
        }
      }
      if (docsRes2.ok) {
        for (const docItem of docsRes2.docs) {
          const { sigsUsed, sealsUsed } = countOwnedUsageInRecord(docItem, true);
          const directMatch = String(docItem.emitterEntityId || "") === resourceId || String(docItem.emitterAuthorityId || "") === resourceId;
          const usesOwnedResource = Array.from(sigsUsed).some((id) => ownedSigIds.has(id)) || Array.from(sealsUsed).some((id) => ownedSealIds.has(id));
          if (directMatch || usesOwnedResource) {
            counts.issuedDocuments += 1;
            details.push({
              category: "document",
              id: String(docItem.documentId || ""),
              label: String(docItem.title || docItem.folio || docItem.documentId || ""),
              status: String(docItem.status || "active"),
              reference: String(docItem.folio || "")
            });
            if (String(docItem.status || "") === "draft") {
              counts.pendingOperations += 1;
              details.push({
                category: "pending_operation",
                id: String(docItem.documentId || ""),
                label: `Borrador de documento: ${String(docItem.title || docItem.folio || docItem.documentId)}`,
                status: "draft",
                reference: String(docItem.folio || "")
              });
            }
          }
        }
      }
      if (instDocsRes2.ok) {
        for (const docItem of instDocsRes2.docs) {
          const { sigsUsed, sealsUsed } = countOwnedUsageInRecord(docItem, true);
          const directMatch = String(docItem.issuerEntityId || "") === resourceId || String(docItem.issuerAuthorityId || "") === resourceId;
          const usesOwnedResource = Array.from(sigsUsed).some((id) => ownedSigIds.has(id)) || Array.from(sealsUsed).some((id) => ownedSealIds.has(id));
          if (directMatch || usesOwnedResource) {
            counts.institutionalDocuments += 1;
            const st = String(docItem.status || "draft");
            details.push({
              category: "institutional_doc",
              id: String(docItem.docId || ""),
              label: String(docItem.title || docItem.folio || docItem.docId || ""),
              status: st,
              reference: String(docItem.folio || "")
            });
            if (st === "draft" || st === "pending_publication") {
              counts.pendingOperations += 1;
              details.push({
                category: "pending_operation",
                id: String(docItem.docId || ""),
                label: `Doc. institucional pendiente: ${String(docItem.title || docItem.docId)}`,
                status: st,
                reference: String(docItem.folio || "")
              });
            }
          }
        }
      }
      if (dlDocsRes2.ok) {
        for (const docItem of dlDocsRes2.docs) {
          const { sigsUsed, sealsUsed } = countOwnedUsageInRecord(docItem, true);
          const directMatch = String(docItem.issuerEntityId || "") === resourceId || String(docItem.issuerAuthorityId || "") === resourceId;
          const usesOwnedResource = Array.from(sigsUsed).some((id) => ownedSigIds.has(id)) || Array.from(sealsUsed).some((id) => ownedSealIds.has(id));
          if (directMatch || usesOwnedResource) {
            counts.downloadableDocuments += 1;
            const st = String(docItem.status || "draft");
            details.push({
              category: "downloadable_doc",
              id: String(docItem.docId || ""),
              label: String(docItem.title || docItem.folio || docItem.docId || ""),
              status: st,
              reference: String(docItem.folio || "")
            });
            if (st === "draft") {
              counts.pendingOperations += 1;
              details.push({
                category: "pending_operation",
                id: String(docItem.docId || ""),
                label: `Doc. descargable en borrador: ${String(docItem.title || docItem.docId)}`,
                status: "draft",
                reference: String(docItem.folio || "")
              });
            }
          }
        }
      }
      const uniqueCommMap = /* @__PURE__ */ new Map();
      for (const c of [...commsEntityQ.docs, ...commsAuthQ.docs]) {
        const cid = String(c.commId || "");
        if (cid) uniqueCommMap.set(cid, c);
      }
      counts.communications = uniqueCommMap.size;
      for (const [cid, c] of uniqueCommMap.entries()) {
        details.push({
          category: "communication",
          id: cid,
          label: String(c.title || c.folio || cid),
          status: String(c.status || "published"),
          reference: String(c.folio || "")
        });
      }
      if (appsRes.ok && affectedServiceIds.size > 0) {
        for (const app2 of appsRes.docs) {
          const st = String(app2.status || "");
          const svcId = String(app2.serviceId || "");
          if (["draft", "submitted", "under_review", "info_requested"].includes(st) && affectedServiceIds.has(svcId)) {
            counts.pendingOperations += 1;
            details.push({
              category: "pending_operation",
              id: String(app2.applicationId || ""),
              label: `Solicitud abierta: ${String(app2.subject || app2.applicantName || app2.applicationId)}`,
              status: st,
              reference: svcId
            });
          }
        }
      }
      if (counts.childActors > 0) {
        reasons.push(`Tiene ${counts.childActors} autoridad(es) o dependencia(s) subordinada(s) asociada(s).`);
      }
      if (counts.signatures > 0) {
        reasons.push(`Tiene ${counts.signatures} firma(s) gr\xE1fica(s) asociada(s).`);
      }
      if (counts.seals > 0) {
        reasons.push(`Tiene ${counts.seals} sello(s) institucional(es) asociado(s).`);
      }
      if (counts.documentServices > 0) {
        reasons.push(`Est\xE1 vinculado en ${counts.documentServices} servicio(s) documental(es).`);
      }
      if (counts.institutionalDocTypes > 0) {
        reasons.push(`Est\xE1 habilitado en ${counts.institutionalDocTypes} ficha(s) de Documentos Institucionales.`);
      }
      if (counts.issuedDocuments > 0) {
        reasons.push(`Figura como emisor en ${counts.issuedDocuments} documento(s) oficial(es) emitido(s).`);
      }
      if (counts.institutionalDocuments > 0) {
        reasons.push(`Figura como emisor en ${counts.institutionalDocuments} Documento(s) Institucional(es).`);
      }
      if (counts.downloadableDocuments > 0) {
        reasons.push(`Figura en ${counts.downloadableDocuments} documento(s) descargable(s).`);
      }
      if (counts.communications > 0) {
        reasons.push(`Figura como emisor en ${counts.communications} comunicado(s) oficial(es).`);
      }
      if (counts.pendingOperations > 0) {
        reasons.push(`Existen ${counts.pendingOperations} operaci\xF3n(es) o borrador(es) pendiente(s) vinculados.`);
      }
      const historicalUsageDetected2 = counts.issuedDocuments > 0 || counts.institutionalDocuments > 0 || counts.downloadableDocuments > 0 || counts.communications > 0;
      const canReassignRelation = counts.documentServices === 0 && counts.issuedDocuments === 0 && counts.institutionalDocuments === 0 && counts.downloadableDocuments === 0 && counts.pendingOperations === 0;
      return {
        ok: true,
        report: {
          canDelete: reasons.length === 0,
          canReassignRelation,
          historicalUsageDetected: historicalUsageDetected2,
          reasons,
          resourceUsageCounts,
          details: details.slice(0, 120),
          counts
        }
      };
    }
    const kind = resourceType;
    const [servicesRes, docsRes, instDocsRes, dlDocsRes] = await Promise.all([
      listCollectionDocsViaRest("documentServices", rawBearerToken, 400),
      listCollectionDocsViaRest("documents", rawBearerToken, 450),
      listCollectionDocsViaRest("institutionalDocuments", rawBearerToken, 450),
      listCollectionDocsViaRest("downloadableDocuments", rawBearerToken, 450)
    ]);
    const listErrors = [
      servicesRes.ok ? void 0 : servicesRes.error,
      docsRes.ok ? void 0 : docsRes.error,
      instDocsRes.ok ? void 0 : instDocsRes.error,
      dlDocsRes.ok ? void 0 : dlDocsRes.error
    ].filter(Boolean);
    if (listErrors.length > 0) {
      return {
        ok: false,
        error: `No se pudo inspeccionar completamente el historial documental (${listErrors[0]}).`
      };
    }
    if (servicesRes.ok) {
      for (const svc of servicesRes.docs) {
        if (extractTemplateResourceIds(svc, kind).has(resourceId)) {
          counts.documentServices += 1;
          details.push({
            category: "service",
            id: String(svc.serviceId || ""),
            label: String(svc.name || svc.serviceId || ""),
            status: String(svc.status || "created"),
            reference: String(svc.code || "")
          });
        }
      }
    }
    if (docsRes.ok) {
      for (const docItem of docsRes.docs) {
        if (extractTemplateResourceIds(docItem, kind).has(resourceId)) {
          counts.issuedDocuments += 1;
          details.push({
            category: "document",
            id: String(docItem.documentId || ""),
            label: String(docItem.title || docItem.folio || docItem.documentId || ""),
            status: String(docItem.status || "active"),
            reference: String(docItem.folio || "")
          });
          if (String(docItem.status || "") === "draft") {
            counts.pendingOperations += 1;
          }
        }
      }
    }
    if (instDocsRes.ok) {
      for (const docItem of instDocsRes.docs) {
        if (extractTemplateResourceIds(docItem, kind).has(resourceId)) {
          counts.institutionalDocuments += 1;
          const st = String(docItem.status || "draft");
          details.push({
            category: "institutional_doc",
            id: String(docItem.docId || ""),
            label: String(docItem.title || docItem.folio || docItem.docId || ""),
            status: st,
            reference: String(docItem.folio || "")
          });
          if (st === "draft" || st === "pending_publication") {
            counts.pendingOperations += 1;
          }
        }
      }
    }
    if (dlDocsRes.ok) {
      for (const docItem of dlDocsRes.docs) {
        if (extractTemplateResourceIds(docItem, kind).has(resourceId)) {
          counts.downloadableDocuments += 1;
          const st = String(docItem.status || "draft");
          details.push({
            category: "downloadable_doc",
            id: String(docItem.docId || ""),
            label: String(docItem.title || docItem.folio || docItem.docId || ""),
            status: st,
            reference: String(docItem.folio || "")
          });
          if (st === "draft") {
            counts.pendingOperations += 1;
          }
        }
      }
    }
    const totalDocUsage = counts.issuedDocuments + counts.institutionalDocuments + counts.downloadableDocuments;
    resourceUsageCounts[resourceId] = totalDocUsage;
    const labelNoun = kind === "signature" ? "Esta firma" : "Este sello";
    if (counts.documentServices > 0) {
      reasons.push(
        `${labelNoun} forma parte de la plantilla visual de ${counts.documentServices} servicio(s) documental(es).`
      );
    }
    if (counts.issuedDocuments > 0) {
      reasons.push(
        `${labelNoun} fue utilizado en ${counts.issuedDocuments} documento(s) oficial(es) emitido(s).`
      );
    }
    if (counts.institutionalDocuments > 0) {
      reasons.push(
        `${labelNoun} fue incrustado en ${counts.institutionalDocuments} Documento(s) Institucional(es).`
      );
    }
    if (counts.downloadableDocuments > 0) {
      reasons.push(
        `${labelNoun} fue utilizado en ${counts.downloadableDocuments} documento(s) descargable(s).`
      );
    }
    const historicalUsageDetected = counts.issuedDocuments > 0 || counts.institutionalDocuments > 0 || counts.downloadableDocuments > 0;
    return {
      ok: true,
      report: {
        canDelete: reasons.length === 0,
        canReassignRelation: false,
        historicalUsageDetected,
        reasons,
        resourceUsageCounts,
        details: details.slice(0, 120),
        counts
      }
    };
  };
  router.post(
    "/centro-firmas/validate-action",
    verifyBearerToken,
    requireAdminAuthorization("documentary_office"),
    async (req, res) => {
      const adminAuth = req.adminAuth;
      const body = req.body || {};
      const action = String(body.action || "").trim();
      const rawBearerToken = req.rawBearerToken;
      if (!adminAuth.authorized || !adminAuth.isRootAdmin && !adminAuth.modules.documentary_office) {
        res.status(403).json({
          error: "No posee autorizaci\xF3n administrativa activa sobre el m\xF3dulo Centro de Firmas y Sellos."
        });
        return;
      }
      const canDoGranular = (key) => {
        if (adminAuth.isRootAdmin) return true;
        return Boolean(adminAuth.granularPermissions[key]);
      };
      const operatorName = adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || "";
      const operatorEmail = adminAuth.operatorEmail || req.authUser?.email || "";
      const adminAccountLabel = adminAuth.displayName || adminAuth.operatorEmail || req.authUser?.email || req.authUser?.uid || "";
      const serverNowISO = (/* @__PURE__ */ new Date()).toISOString();
      const serverTodayISO = serverNowISO.slice(0, 10);
      const validateDates = (fromRaw, untilRaw) => {
        const from = String(fromRaw || "").trim();
        const until = String(untilRaw || "").trim();
        if (from && until && from > until) {
          return "La fecha de t\xE9rmino de vigencia no puede ser anterior al inicio de vigencia.";
        }
        return null;
      };
      const validateResourceReactivation = async (input) => {
        if (input.nextStatus !== "active") return null;
        if (input.previousStatus === "revoked") {
          return `"${input.resourceLabel}" se encuentra en estado Revocado y no puede reactivarse. Debe registrarse una nueva versi\xF3n o recurso formal.`;
        }
        const until = (input.validUntil || "").trim().slice(0, 10);
        if (until && until < serverTodayISO) {
          return `La vigencia de "${input.resourceLabel}" venci\xF3 el ${until}. Extienda la fecha de t\xE9rmino antes de reactivar.`;
        }
        if (input.ownerActorId) {
          const ownerActor = await fetchFirestoreRestDoc(
            "issuingActors",
            input.ownerActorId,
            rawBearerToken
          );
          if (!ownerActor || ownerActor.status !== "active") {
            return `No se puede activar "${input.resourceLabel}" porque su emisor propietario tiene estado "${String(ownerActor?.status || "desconocido")}". Active primero al emisor.`;
          }
        }
        return null;
      };
      if (action === "check_dependencies") {
        const allowed = canDoGranular("editIssuingActors") || canDoGranular("editGraphicSignatures") || canDoGranular("editInstitutionalSeals") || canDoGranular("suspendReactivateIssuingResources") || canDoGranular("deleteIssuingResources") || canDoGranular("viewIssuingHistory") || canDoGranular("manageIssuersAndSeals");
        if (!allowed) {
          res.status(403).json({
            error: "No cuenta con permiso para inspeccionar dependencias en Centro de Firmas y Sellos."
          });
          return;
        }
        const resourceType = String(body.resourceType || "").trim();
        const resourceId = String(body.resourceId || "").trim();
        if (!["actor", "signature", "seal"].includes(resourceType) || !resourceId) {
          res.status(400).json({ error: "Indique resourceType y resourceId v\xE1lidos." });
          return;
        }
        const dep = await inspectCentroFirmasDependencies(
          resourceType,
          resourceId,
          rawBearerToken
        );
        if (!dep.ok) {
          res.status(502).json({ error: dep.error });
          return;
        }
        res.json({
          ok: true,
          report: dep.report,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO
        });
        return;
      }
      if (action === "create_actor" || action === "edit_actor") {
        const permKey = action === "create_actor" ? "createIssuingActors" : "editIssuingActors";
        if (!canDoGranular(permKey)) {
          res.status(403).json({
            error: action === "create_actor" ? "No posee permiso granular para registrar autoridades, entidades o instituciones." : "No posee permiso granular para editar autoridades, entidades o instituciones."
          });
          return;
        }
        const actorId = String(body.actorId || "").trim();
        const actorType = String(body.actorType || "").trim();
        const code = String(body.code || "").trim().toUpperCase();
        const name = String(body.name || "").trim();
        const parentEntityId = String(body.parentEntityId || "").trim();
        const status = String(body.status || "active").trim();
        const relationChangeReason = String(body.relationChangeReason || "").trim();
        const confirmRelationChange = body.confirmRelationChange === true;
        if (!["authority", "entity", "institution"].includes(actorType)) {
          res.status(400).json({ error: "Tipo de actor emisor inv\xE1lido." });
          return;
        }
        if (actorId && !/^[a-zA-Z0-9_-]{3,128}$/.test(actorId)) {
          res.status(400).json({
            error: "El identificador \xFAnico del emisor solo admite letras, n\xFAmeros, guion y guion bajo (3 a 128 caracteres)."
          });
          return;
        }
        if (code.length < 2 || name.length < 2) {
          res.status(400).json({ error: "C\xF3digo y nombre visible deben tener al menos 2 caracteres." });
          return;
        }
        if (!["active", "disabled", "suspended", "revoked", "archived"].includes(status)) {
          res.status(400).json({ error: "Estado de emisor inv\xE1lido." });
          return;
        }
        const actorsList = await listCollectionDocsViaRest("issuingActors", rawBearerToken, 400);
        if (!actorsList.ok) {
          res.status(502).json({ error: "No fue posible validar el cat\xE1logo de emisores." });
          return;
        }
        let relationChanged = false;
        let previousParentEntityId = "";
        let previousActorType = actorType;
        if (action === "create_actor" && actorId) {
          if (actorsList.docs.some((a) => String(a.actorId || "") === actorId)) {
            res.status(409).json({
              error: `El identificador \xFAnico "${actorId}" ya existe. Asigne un identificador \xFAnico distinto.`
            });
            return;
          }
        }
        if (action === "edit_actor") {
          const existingActor = actorsList.docs.find((a) => String(a.actorId || "") === actorId);
          if (!actorId || !existingActor) {
            res.status(404).json({ error: "El emisor a editar no fue localizado." });
            return;
          }
          if (parentEntityId && parentEntityId === actorId) {
            res.status(400).json({ error: "Un emisor no puede figurar como su propia entidad matriz." });
            return;
          }
          previousParentEntityId = String(existingActor.parentEntityId || "").trim();
          previousActorType = String(existingActor.actorType || "authority");
          if (String(existingActor.status || "") === "revoked" && status === "active") {
            res.status(409).json({
              error: "Un emisor revocado no puede reactivarse directamente."
            });
            return;
          }
          const typeChanged = previousActorType !== actorType;
          const parentChanged = previousParentEntityId !== parentEntityId;
          if (typeChanged || parentChanged) {
            const dep = await inspectCentroFirmasDependencies("actor", actorId, rawBearerToken);
            if (!dep.ok) {
              res.status(502).json({ error: dep.error });
              return;
            }
            const hasProtectedLinks = dep.report.counts.documentServices > 0 || dep.report.counts.issuedDocuments > 0 || dep.report.counts.institutionalDocuments > 0 || dep.report.counts.downloadableDocuments > 0 || dep.report.counts.childActors > 0 || dep.report.counts.pendingOperations > 0 || dep.report.counts.signatures > 0;
            if (typeChanged && hasProtectedLinks) {
              res.status(409).json({
                error: "No puede cambiar el tipo de emisor mientras existan firmas, dependencias, servicios o documentos vinculados.",
                report: dep.report
              });
              return;
            }
            if (parentChanged) {
              relationChanged = true;
              if (!dep.report.canReassignRelation) {
                if (!confirmRelationChange || relationChangeReason.length < 5) {
                  res.status(409).json({
                    error: "Este emisor posee servicios, operaciones o historial documental dependiente. Para reasignar su entidad/instituci\xF3n de pertenencia debe confirmar el cambio e indicar un motivo de al menos 5 caracteres.",
                    report: dep.report
                  });
                  return;
                }
              }
            }
          }
        }
        const duplicateCode = actorsList.docs.find(
          (a) => String(a.code || "").trim().toUpperCase() === code && String(a.actorId || "") !== actorId
        );
        if (duplicateCode) {
          res.status(409).json({
            error: `El c\xF3digo "${code}" ya est\xE1 asignado a "${String(duplicateCode.name || duplicateCode.actorId)}".`
          });
          return;
        }
        if (parentEntityId && !actorsList.docs.some((a) => String(a.actorId || "") === parentEntityId)) {
          res.status(400).json({ error: "La entidad o instituci\xF3n matriz seleccionada no existe en el cat\xE1logo." });
          return;
        }
        res.json({
          ok: true,
          relationChanged,
          previousParentEntityId,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO
        });
        return;
      }
      if (action === "actor_state") {
        if (!canDoGranular("suspendReactivateIssuingResources")) {
          res.status(403).json({
            error: "No posee permiso granular para deshabilitar, suspender, reactivar, revocar o archivar emisores."
          });
          return;
        }
        const actorId = String(body.actorId || "").trim();
        const nextStatus = String(body.nextStatus || "").trim();
        const reason = String(body.reason || "").trim();
        if (!actorId || !["active", "disabled", "suspended", "revoked", "archived"].includes(nextStatus)) {
          res.status(400).json({ error: "Par\xE1metros inv\xE1lidos para el cambio de estado." });
          return;
        }
        if (reason.length < 3) {
          res.status(400).json({ error: "Debe indicar un motivo institucional de al menos 3 caracteres." });
          return;
        }
        const existing = await fetchFirestoreRestDoc("issuingActors", actorId, rawBearerToken);
        if (!existing) {
          res.status(404).json({ error: "El emisor solicitado no existe." });
          return;
        }
        const prevStatus = String(existing.status || "active");
        if (prevStatus === "revoked" && nextStatus === "active") {
          res.status(409).json({
            error: "Un emisor revocado no puede reactivarse autom\xE1ticamente. Registre un nuevo emisor si corresponde."
          });
          return;
        }
        res.json({
          ok: true,
          previousStatus: prevStatus,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO
        });
        return;
      }
      if (action === "delete_actor") {
        if (!canDoGranular("deleteIssuingResources")) {
          res.status(403).json({
            error: "Permiso denegado: la eliminaci\xF3n de autoridades/entidades requiere el permiso granular expl\xEDcito \xABEliminar recursos sin uso\xBB."
          });
          return;
        }
        const actorId = String(body.actorId || "").trim();
        if (!actorId) {
          res.status(400).json({ error: "Falta identificador del emisor." });
          return;
        }
        const existing = await fetchFirestoreRestDoc("issuingActors", actorId, rawBearerToken);
        if (!existing) {
          res.status(404).json({ error: "El emisor no fue localizado." });
          return;
        }
        const dep = await inspectCentroFirmasDependencies("actor", actorId, rawBearerToken);
        if (!dep.ok) {
          res.status(502).json({ error: dep.error });
          return;
        }
        if (!dep.report.canDelete) {
          res.status(409).json({
            error: "No es posible eliminar este emisor porque tiene dependencias, recursos asociados o historial documental. Utilice deshabilitar, suspender, revocar o archivar.",
            report: dep.report
          });
          return;
        }
        res.json({
          ok: true,
          report: dep.report,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO
        });
        return;
      }
      if (action === "create_signature" || action === "edit_signature") {
        const permKey = action === "create_signature" ? "registerGraphicSignatures" : "editGraphicSignatures";
        if (!canDoGranular(permKey)) {
          res.status(403).json({
            error: action === "create_signature" ? "No posee permiso granular para registrar firmas gr\xE1ficas." : "No posee permiso granular para editar firmas gr\xE1ficas o sustituir su imagen."
          });
          return;
        }
        const signatureId = String(body.signatureId || "").trim();
        const ownerActorId = String(body.ownerActorId || "").trim();
        const label = String(body.label || "").trim();
        const status = String(body.status || "active").trim();
        const ownerTransferReason = String(body.ownerTransferReason || "").trim();
        const validUntil = String(body.validUntil || "").trim();
        if (label.length < 2) {
          res.status(400).json({ error: "La denominaci\xF3n de la firma debe tener al menos 2 caracteres." });
          return;
        }
        if (!ownerActorId) {
          res.status(400).json({ error: "Debe especificar un emisor titular v\xE1lido." });
          return;
        }
        if (!["active", "disabled", "suspended", "revoked", "expired", "archived"].includes(status)) {
          res.status(400).json({ error: "Estado de firma inv\xE1lido." });
          return;
        }
        const dateError = validateDates(body.validFrom, body.validUntil);
        if (dateError) {
          res.status(400).json({ error: dateError });
          return;
        }
        const targetOwner = await fetchFirestoreRestDoc("issuingActors", ownerActorId, rawBearerToken);
        if (!targetOwner || String(targetOwner.status || "") === "archived" || String(targetOwner.status || "") === "revoked") {
          res.status(400).json({
            error: "La autoridad/entidad titular seleccionada no existe o se encuentra revocada/archivada."
          });
          return;
        }
        let ownerTransferred = false;
        let previousOwnerActorId = ownerActorId;
        let previousOwnerName = String(targetOwner.holderName || targetOwner.name || "");
        let previousStatus = status;
        if (action === "edit_signature") {
          if (!signatureId) {
            res.status(400).json({ error: "Falta signatureId." });
            return;
          }
          const existing = await fetchFirestoreRestDoc(
            "institutionalSignatures",
            signatureId,
            rawBearerToken
          );
          if (!existing) {
            res.status(404).json({ error: "La firma gr\xE1fica solicitada no fue encontrada." });
            return;
          }
          previousStatus = String(existing.status || "active");
          previousOwnerActorId = String(existing.ownerActorId || "");
          previousOwnerName = String(existing.ownerName || "");
          if (previousOwnerActorId !== ownerActorId) {
            ownerTransferred = true;
            if (ownerTransferReason.length < 5) {
              res.status(400).json({
                error: "El cambio de titularidad requiere una justificaci\xF3n expl\xEDcita de al menos 5 caracteres."
              });
              return;
            }
          }
        }
        if (status === "active") {
          const reactErr = await validateResourceReactivation({
            resourceLabel: label,
            previousStatus: action === "edit_signature" ? previousStatus : "new",
            nextStatus: status,
            ownerActorId,
            validUntil
          });
          if (reactErr) {
            res.status(409).json({ error: reactErr });
            return;
          }
        }
        res.json({
          ok: true,
          ownerTransferred,
          previousOwnerActorId,
          previousOwnerName,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO
        });
        return;
      }
      if (action === "signature_state") {
        if (!canDoGranular("suspendReactivateIssuingResources")) {
          res.status(403).json({
            error: "No posee permiso granular para deshabilitar, suspender, reactivar, revocar o archivar firmas."
          });
          return;
        }
        const signatureId = String(body.signatureId || "").trim();
        const nextStatus = String(body.nextStatus || "").trim();
        const reason = String(body.reason || "").trim();
        if (!signatureId || !["active", "disabled", "suspended", "revoked", "expired", "archived"].includes(nextStatus)) {
          res.status(400).json({ error: "Par\xE1metros inv\xE1lidos para el estado de la firma." });
          return;
        }
        if (reason.length < 3) {
          res.status(400).json({ error: "Indique el motivo del cambio de estado (m\xEDnimo 3 caracteres)." });
          return;
        }
        const existing = await fetchFirestoreRestDoc(
          "institutionalSignatures",
          signatureId,
          rawBearerToken
        );
        if (!existing) {
          res.status(404).json({ error: "La firma gr\xE1fica solicitada no existe." });
          return;
        }
        const effFrom = body.validFrom !== void 0 ? body.validFrom : existing.validFrom;
        const effUntil = body.validUntil !== void 0 ? body.validUntil : existing.validUntil;
        const dateError = validateDates(effFrom, effUntil);
        if (dateError) {
          res.status(400).json({ error: dateError });
          return;
        }
        const prevStatus = String(existing.status || "active");
        if (nextStatus === "active") {
          const reactErr = await validateResourceReactivation({
            resourceLabel: String(existing.label || signatureId),
            previousStatus: prevStatus,
            nextStatus,
            ownerActorId: String(existing.ownerActorId || ""),
            validUntil: String(effUntil || "")
          });
          if (reactErr) {
            res.status(409).json({ error: reactErr });
            return;
          }
        }
        res.json({
          ok: true,
          previousStatus: prevStatus,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO
        });
        return;
      }
      if (action === "delete_signature") {
        if (!canDoGranular("deleteIssuingResources")) {
          res.status(403).json({
            error: "Permiso denegado: la eliminaci\xF3n definitiva requiere el permiso granular \xABEliminar recursos sin uso\xBB."
          });
          return;
        }
        const signatureId = String(body.signatureId || "").trim();
        if (!signatureId) {
          res.status(400).json({ error: "Falta signatureId." });
          return;
        }
        const existing = await fetchFirestoreRestDoc(
          "institutionalSignatures",
          signatureId,
          rawBearerToken
        );
        if (!existing) {
          res.status(404).json({ error: "La firma gr\xE1fica no fue encontrada." });
          return;
        }
        const dep = await inspectCentroFirmasDependencies(
          "signature",
          signatureId,
          rawBearerToken
        );
        if (!dep.ok) {
          res.status(502).json({ error: dep.error });
          return;
        }
        if (!dep.report.canDelete) {
          res.status(409).json({
            error: "No puede eliminar esta firma porque ha sido utilizada en documentos o plantillas de servicios. Utilice deshabilitar, suspender, revocar o archivar.",
            report: dep.report
          });
          return;
        }
        res.json({
          ok: true,
          report: dep.report,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO
        });
        return;
      }
      if (action === "create_seal" || action === "edit_seal") {
        const permKey = action === "create_seal" ? "registerInstitutionalSeals" : "editInstitutionalSeals";
        if (!canDoGranular(permKey)) {
          res.status(403).json({
            error: action === "create_seal" ? "No posee permiso granular para registrar sellos institucionales." : "No posee permiso granular para editar sellos institucionales o sustituir su imagen."
          });
          return;
        }
        const sealId = String(body.sealId || "").trim();
        const ownerActorId = String(body.ownerActorId || "").trim();
        const label = String(body.label || "").trim();
        const purpose = String(body.purpose || "").trim();
        const status = String(body.status || "active").trim();
        const ownerTransferReason = String(body.ownerTransferReason || "").trim();
        const validUntil = String(body.validUntil || "").trim();
        if (label.length < 2 || purpose.length < 2) {
          res.status(400).json({ error: "Nombre y prop\xF3sito del sello deben tener al menos 2 caracteres." });
          return;
        }
        if (!ownerActorId) {
          res.status(400).json({ error: "Debe especificar un titular v\xE1lido para el sello." });
          return;
        }
        if (!["active", "disabled", "suspended", "revoked", "expired", "archived"].includes(status)) {
          res.status(400).json({ error: "Estado de sello inv\xE1lido." });
          return;
        }
        const dateError = validateDates(body.validFrom, body.validUntil);
        if (dateError) {
          res.status(400).json({ error: dateError });
          return;
        }
        const targetOwner = await fetchFirestoreRestDoc("issuingActors", ownerActorId, rawBearerToken);
        if (!targetOwner || String(targetOwner.status || "") === "archived" || String(targetOwner.status || "") === "revoked") {
          res.status(400).json({
            error: "La entidad/autoridad titular seleccionada no existe o est\xE1 revocada/archivada."
          });
          return;
        }
        let ownerTransferred = false;
        let previousOwnerActorId = ownerActorId;
        let previousOwnerName = String(targetOwner.name || "");
        let previousStatus = status;
        if (action === "edit_seal") {
          if (!sealId) {
            res.status(400).json({ error: "Falta sealId." });
            return;
          }
          const existing = await fetchFirestoreRestDoc("institutionalSeals", sealId, rawBearerToken);
          if (!existing) {
            res.status(404).json({ error: "El sello institucional solicitado no fue encontrado." });
            return;
          }
          previousStatus = String(existing.status || "active");
          previousOwnerActorId = String(existing.ownerActorId || "");
          previousOwnerName = String(existing.ownerName || "");
          if (previousOwnerActorId !== ownerActorId) {
            ownerTransferred = true;
            if (ownerTransferReason.length < 5) {
              res.status(400).json({
                error: "La reasignaci\xF3n de titularidad del sello requiere una justificaci\xF3n expl\xEDcita (m\xEDnimo 5 caracteres)."
              });
              return;
            }
          }
        }
        if (status === "active") {
          const reactErr = await validateResourceReactivation({
            resourceLabel: label,
            previousStatus: action === "edit_seal" ? previousStatus : "new",
            nextStatus: status,
            ownerActorId,
            validUntil
          });
          if (reactErr) {
            res.status(409).json({ error: reactErr });
            return;
          }
        }
        res.json({
          ok: true,
          ownerTransferred,
          previousOwnerActorId,
          previousOwnerName,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO
        });
        return;
      }
      if (action === "seal_state") {
        if (!canDoGranular("suspendReactivateIssuingResources")) {
          res.status(403).json({
            error: "No posee permiso granular para deshabilitar, suspender, reactivar, revocar o archivar sellos."
          });
          return;
        }
        const sealId = String(body.sealId || "").trim();
        const nextStatus = String(body.nextStatus || "").trim();
        const reason = String(body.reason || "").trim();
        if (!sealId || !["active", "disabled", "suspended", "revoked", "expired", "archived"].includes(nextStatus)) {
          res.status(400).json({ error: "Par\xE1metros inv\xE1lidos para el estado del sello." });
          return;
        }
        if (reason.length < 3) {
          res.status(400).json({ error: "Indique el motivo del cambio de estado (m\xEDnimo 3 caracteres)." });
          return;
        }
        const existing = await fetchFirestoreRestDoc("institutionalSeals", sealId, rawBearerToken);
        if (!existing) {
          res.status(404).json({ error: "El sello institucional solicitado no existe." });
          return;
        }
        const effFrom = body.validFrom !== void 0 ? body.validFrom : existing.validFrom;
        const effUntil = body.validUntil !== void 0 ? body.validUntil : existing.validUntil;
        const dateError = validateDates(effFrom, effUntil);
        if (dateError) {
          res.status(400).json({ error: dateError });
          return;
        }
        const prevStatus = String(existing.status || "active");
        if (nextStatus === "active") {
          const reactErr = await validateResourceReactivation({
            resourceLabel: String(existing.label || sealId),
            previousStatus: prevStatus,
            nextStatus,
            ownerActorId: String(existing.ownerActorId || ""),
            validUntil: String(effUntil || "")
          });
          if (reactErr) {
            res.status(409).json({ error: reactErr });
            return;
          }
        }
        res.json({
          ok: true,
          previousStatus: prevStatus,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO
        });
        return;
      }
      if (action === "delete_seal") {
        if (!canDoGranular("deleteIssuingResources")) {
          res.status(403).json({
            error: "Permiso denegado: la eliminaci\xF3n definitiva de sellos requiere el permiso granular \xABEliminar recursos sin uso\xBB."
          });
          return;
        }
        const sealId = String(body.sealId || "").trim();
        if (!sealId) {
          res.status(400).json({ error: "Falta sealId." });
          return;
        }
        const existing = await fetchFirestoreRestDoc("institutionalSeals", sealId, rawBearerToken);
        if (!existing) {
          res.status(404).json({ error: "El sello institucional no fue encontrado." });
          return;
        }
        const dep = await inspectCentroFirmasDependencies("seal", sealId, rawBearerToken);
        if (!dep.ok) {
          res.status(502).json({ error: dep.error });
          return;
        }
        if (!dep.report.canDelete) {
          res.status(409).json({
            error: "No puede eliminar este sello porque ha sido utilizado en documentos o plantillas de servicios. Utilice deshabilitar, suspender, revocar o archivar.",
            report: dep.report
          });
          return;
        }
        res.json({
          ok: true,
          report: dep.report,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO
        });
        return;
      }
      res.status(400).json({ error: `Acci\xF3n no reconocida para Centro de Firmas y Sellos: ${action}` });
    }
  );
  return router;
}

// server/vercelApp.ts
var app = express2();
app.set("trust proxy", 1);
var jsonParser = express2.json({ limit: "1mb" });
app.use((req, res, next) => {
  if (req.method === "GET" || req.method === "HEAD") {
    next();
    return;
  }
  if (req.readableEnded) {
    next();
    return;
  }
  jsonParser(req, res, next);
});
app.use((req, _res, next) => {
  const rawUrl = req.url || "/";
  const parsed = new URL(rawUrl, "http://localhost");
  const forwardedPath = parsed.searchParams.get("__vercel_api_path");
  if (forwardedPath !== null) {
    parsed.searchParams.delete("__vercel_api_path");
    const qs = parsed.searchParams.toString();
    const normalizedPath = forwardedPath.replace(/^\/+/, "");
    req.url = `/api/${normalizedPath}${qs ? `?${qs}` : ""}`;
  }
  next();
});
app.use("/api", createApiRouter());
app.use("/api", (_req, res) => {
  res.status(404).json({ error: "Ruta de API no encontrada." });
});
app.use((err, _req, res, _next) => {
  console.error("Error en API Vercel:", err);
  if (!res.headersSent) {
    res.status(500).json({ error: "Error interno en el servicio API." });
  }
});
function handler(req, res) {
  try {
    return app(req, res);
  } catch (err) {
    console.error("Error al invocar handler Vercel:", err);
    if (!res.headersSent) {
      res.status(500).json({ error: "Error al procesar la solicitud en el servidor." });
    }
  }
}
export {
  handler as default
};
