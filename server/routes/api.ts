import crypto from 'node:crypto';
import net from 'node:net';
import express, { type Request, type Response, type Router } from 'express';
import {
  getInitialOwnerEmail,
  isBootstrapSecretConfigured,
  markServerSetupLocked,
  prepareInitialRecoveryCredential,
  rotateAdminRecoveryKey,
  verifyAndConsumeRecoveryKey,
  verifyBootstrapSecretIfConfigured,
} from '../adminSecurityState.ts';
import {
  ADMIN_MODULE_KEYS,
  checkFirestoreDocExists,
  fetchFirestoreRestDoc,
  fetchFirestoreRestDocWithStatus,
  getFirebaseAdminAuth,
  isRemoteOrLocalSetupLocked,
  listAdminsViaRest,
  listCollectionDocsViaRest,
  loadFirebaseAppletConfig,
  normalizeServerAdminCategory,
  requireAdminAuthorization,
  resolveServerAdminAuthorization,
  runAtomicCounterIncrement,
  runFirestoreEqualityQuery,
  runFirestoreQueryDocs,
  verifyBearerToken,
  verifyMasterAdminDocsInFirestore,
  type AuthenticatedRequest,
  type ServerAdminCategory,
  type ServerAdminGranularKey,
  type ServerAdminModuleKey,
} from '../firebaseAuth.ts';
import {
  computeValidUntilISO,
  evaluateStatusAccessConditions,
  isValidStatusCode,
  matchesAutomaticStatusRule,
  normalizeServiceInstitutionalEffects,
  normalizeStatusCode,
  resolveAssignmentEffectiveLifecycle,
  resolveEffectiveReversalPolicy,
  serviceEffectMatchesTriggerEvent,
} from '../../src/lib/statusRules.ts';
import {
  buildDocumentNumberLookupKey,
  computeDocumentExpirationDate,
  formatDocumentNumberFromConfig,
  formatIsoDateWithConfig,
  formatServerOrPreviewFolio,
  formatValiditySummary,
  getDocumentNumberPeriodKey,
  getPatternForDateConfig,
  getServerTodayIsoInTimezone,
  isValidIanaTimezone,
  isValidIsoDateString,
  normalizeDateConfig,
  normalizeDocumentNumberConfig,
  normalizeDocumentValidityConfig,
  normalizeIdentificationMode,
  parseIsoDateParts,
  resolveExpirationVariableDisplay,
  serviceUsesDocumentNumber,
  serviceUsesFolio,
  validateDateFormatPattern,
  validateDocumentNumberString,
} from '../../src/lib/documentUtils/documentFormats.ts';
import type {
  AccountCategory,
  DocumentDateConfig,
  DocumentFolioConfig,
  DocumentNumberConfig,
  DocumentServiceInstitutionalEffects,
  DocumentValidityConfig,
  InstitutionalMemberSectionKey,
  InstitutionalStatusRecord,
  StatusAssignmentRecord,
  UserAccountRecord,
} from '../../src/types/portal.ts';

function isPrivateOrLocalHost(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  if (
    lower === 'localhost' ||
    lower.endsWith('.local') ||
    lower === 'metadata.google.internal'
  ) {
    return true;
  }
  if (net.isIP(lower)) {
    if (
      lower === '127.0.0.1' ||
      lower === '::1' ||
      lower.startsWith('10.') ||
      lower.startsWith('192.168.') ||
      lower.startsWith('169.254.') ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80:')
    ) {
      return true;
    }
    const octets = lower.split('.').map(Number);
    if (octets.length === 4 && octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) {
      return true;
    }
  }
  return false;
}

export function validateSafeExternalUrl(rawUrl: string): { valid: boolean; reason?: string } {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: true };
  }
  if (trimmed.length > 2048) {
    return { valid: false, reason: 'La URL supera la longitud máxima permitida.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, reason: 'Formato de URL inválido.' };
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { valid: false, reason: 'Solo se permiten enlaces HTTP o HTTPS.' };
  }
  const isPortalMediaLocalPath =
    (parsed.hostname.toLowerCase() === 'localhost' || parsed.hostname === '127.0.0.1') &&
    parsed.pathname.startsWith('/api/media/');
  if (!isPortalMediaLocalPath && isPrivateOrLocalHost(parsed.hostname)) {
    return { valid: false, reason: 'No se permiten direcciones locales o privadas.' };
  }
  return { valid: true };
}

function extractCookieValue(req: Request, cookieName: string): string {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return '';
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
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
  return '';
}

function isHttpsRequest(req: Request): boolean {
  const xfProto = req.headers['x-forwarded-proto'];
  if (typeof xfProto === 'string' && xfProto.toLowerCase().includes('https')) {
    return true;
  }
  return req.secure;
}

function isResourceWithinValidityDates(
  validFrom?: unknown,
  validUntil?: unknown,
): { valid: boolean; reason?: string } {
  const todayISO = new Date().toISOString().slice(0, 10);
  const from = typeof validFrom === 'string' ? validFrom.trim().slice(0, 10) : '';
  const until = typeof validUntil === 'string' ? validUntil.trim().slice(0, 10) : '';
  if (from && todayISO < from) {
    return { valid: false, reason: `El recurso aún no entra en vigencia (vigente desde ${from}).` };
  }
  if (until && todayISO > until) {
    return { valid: false, reason: `El recurso expiró su fecha de vigencia (${until}).` };
  }
  return { valid: true };
}

function buildIntegrityTuple(input: {
  folio?: string;
  documentNumber?: string;
  title: string;
  category: string;
  issuingAuthority: string;
  issueDate: string;
  expiresAtISO?: string;
  uid: string;
}) {
  const canonicalPayload = JSON.stringify({
    folio: (input.folio || '').slice(0, 64),
    documentNumber: (input.documentNumber || '').slice(0, 64),
    title: input.title.slice(0, 200),
    category: input.category.slice(0, 64),
    issuingAuthority: input.issuingAuthority.slice(0, 160),
    issueDate: input.issueDate.slice(0, 40),
    expiresAtISO: (input.expiresAtISO || '').slice(0, 40),
    issuedByUid: input.uid,
    nonce: crypto.randomBytes(4).toString('hex'),
  });
  const sha256Checksum = crypto.createHash('sha256').update(canonicalPayload).digest('hex');
  const verificationCode = `UNF-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
  return { sha256Checksum, verificationCode };
}

function formatServerFolio(input: {
  prefix: string;
  pattern: string;
  sequenceNumber: number;
  padding: number;
  year: number;
}): string {
  const cleanPrefix =
    (input.prefix || 'UNX-DOC')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9_-]/g, '-') || 'UNX-DOC';
  const padWidth = Math.min(8, Math.max(2, Math.floor(input.padding || 4)));
  const seqStr = String(input.sequenceNumber).padStart(padWidth, '0');
  const yyyy = String(input.year);
  const yy = yyyy.slice(-2);
  const pattern = (input.pattern || '{PREFIX}-{YYYY}-{SEQ}').trim();

  const raw = pattern
    .replace(/\{PREFIX\}/gi, cleanPrefix)
    .replace(/\{YYYY\}/gi, yyyy)
    .replace(/\{YY\}/gi, yy)
    .replace(/\{SEQ\}/gi, seqStr)
    .replace(/\{NNN\}/gi, seqStr);

  return raw
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
}

export function createApiRouter(): Router {
  const router = express.Router();

  router.get('/health', (_req, res: Response) => {
    res.json({
      ok: true,
      service: 'unifexia-institutional-portal',
      timestamp: new Date().toISOString(),
    });
  });

  router.post(
    '/auth/media-session',
    verifyBearerToken,
    (req: AuthenticatedRequest, res: Response) => {
      const token = req.rawBearerToken || '';
      const secure = isHttpsRequest(req);
      const attrs = [
        `unifexia_media_token=${encodeURIComponent(token)}`,
        'Path=/api/media',
        'HttpOnly',
        'Max-Age=3300',
        secure ? 'SameSite=None' : 'SameSite=Lax',
      ];
      if (secure) {
        attrs.push('Secure');
      }
      res.setHeader('Set-Cookie', attrs.join('; '));
      res.json({ ok: true });
    },
  );

  router.post('/auth/media-session/clear', (req: Request, res: Response) => {
    const secure = isHttpsRequest(req);
    const attrs = [
      'unifexia_media_token=',
      'Path=/api/media',
      'HttpOnly',
      'Max-Age=0',
      secure ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (secure) {
      attrs.push('Secure');
    }
    res.setHeader('Set-Cookie', attrs.join('; '));
    res.json({ ok: true });
  });

  router.get('/media/:mediaId', async (req: Request, res: Response) => {
    const mediaId = typeof req.params.mediaId === 'string' ? req.params.mediaId.trim() : '';
    if (!mediaId || !/^[a-zA-Z0-9_-]{3,128}$/.test(mediaId)) {
      res.status(400).json({ error: 'Identificador multimedia inválido.' });
      return;
    }

    const authHeader = req.headers.authorization;
    const headerToken =
      authHeader && authHeader.startsWith('Bearer ')
        ? authHeader.slice('Bearer '.length).trim()
        : '';
    const cookieToken = extractCookieValue(req, 'unifexia_media_token');
    const rawCandidateToken = headerToken || cookieToken;

    let validToken: string | undefined;
    if (rawCandidateToken) {
      try {
        await getFirebaseAdminAuth().verifyIdToken(rawCandidateToken);
        validToken = rawCandidateToken;
      } catch {
        validToken = undefined;
      }
    }

    const docRes = await fetchFirestoreRestDocWithStatus(
      'portalMedia',
      mediaId,
      validToken,
    );

    if (docRes.status === 404) {
      res.status(404).json({ error: 'El recurso multimedia solicitado no existe.' });
      return;
    }
    if (docRes.status === 401 || docRes.status === 403 || !docRes.data) {
      res.status(validToken ? 403 : 401).json({
        error: 'No cuenta con autorización para acceder a este archivo.',
      });
      return;
    }

    const mediaDoc = docRes.data;
    const allowedMime = new Set([
      'application/pdf',
      'image/png',
      'image/jpeg',
      'image/webp',
    ]);
    const contentType =
      typeof mediaDoc.contentType === 'string' && allowedMime.has(mediaDoc.contentType)
        ? mediaDoc.contentType
        : 'application/octet-stream';
    const rawFileName =
      typeof mediaDoc.fileName === 'string' && mediaDoc.fileName.trim()
        ? mediaDoc.fileName.trim()
        : 'archivo';
    const safeFileName = rawFileName.replace(/["\\\r\n]/g, '_').slice(0, 120);
    const chunkCount =
      typeof mediaDoc.chunkCount === 'number' && Number.isFinite(mediaDoc.chunkCount)
        ? Math.max(0, Math.min(40, Math.floor(mediaDoc.chunkCount)))
        : 0;
    const isPublic = mediaDoc.isPublic === true;

    let binaryBuffer: Buffer;
    if (chunkCount === 0) {
      const b64 = typeof mediaDoc.base64Data === 'string' ? mediaDoc.base64Data : '';
      if (!b64) {
        res.status(404).json({ error: 'El contenido del archivo está vacío.' });
        return;
      }
      binaryBuffer = Buffer.from(b64, 'base64');
    } else {
      const chunkBuffers: Buffer[] = new Array<Buffer>(chunkCount);
      const concurrency = 6;
      for (let start = 0; start < chunkCount; start += concurrency) {
        const end = Math.min(chunkCount, start + concurrency);
        const batchIndices: number[] = [];
        for (let idx = start; idx < end; idx += 1) {
          batchIndices.push(idx);
        }
        const results = await Promise.all(
          batchIndices.map((idx) =>
            fetchFirestoreRestDocWithStatus(
              'portalMediaChunks',
              `${mediaId}_c${idx}`,
              validToken,
            ),
          ),
        );
        for (let offset = 0; offset < results.length; offset += 1) {
          const item = results[offset];
          if (item.status !== 200 || !item.data || typeof item.data.base64Data !== 'string') {
            res.status(item.status === 401 || item.status === 403 ? item.status : 502).json({
              error: 'No fue posible reconstruir completamente el archivo multimedia.',
            });
            return;
          }
          chunkBuffers[batchIndices[offset]] = Buffer.from(item.data.base64Data, 'base64');
        }
      }
      binaryBuffer = Buffer.concat(chunkBuffers);
    }

    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(binaryBuffer.length));
    res.setHeader('Content-Disposition', `inline; filename="${safeFileName}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (isPublic) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else {
      res.setHeader('Cache-Control', 'private, max-age=300');
    }
    res.status(200).send(binaryBuffer);
  });

  router.get('/system/capabilities', async (_req, res: Response) => {
    const config = loadFirebaseAppletConfig();
    const setupLocked = await isRemoteOrLocalSetupLocked();
    res.json({
      authProvider: 'firebase-auth',
      firebaseAdminInitialized: true,
      tokenVerificationOnServer: true,
      adminBackendVerification: true,
      firestoreDatabaseId: config.firestoreDatabaseId,
      storageBucketConfigured: Boolean(config.storageBucket),
      adminSdkFirestoreEnabled: process.env.ENABLE_ADMIN_SDK_FIRESTORE === 'true',
      setupLocked,
      bootstrapSecretConfigured: isBootstrapSecretConfigured(),
      emailPasswordProviderNote:
        'Acceso institucional mediante Firebase Auth (Google o Correo/Contraseña con verificación obligatoria).',
      storageRulesNote: config.storageBucket
        ? 'Firebase Storage configurado con reglas institucionales.'
        : 'Bucket de Storage administrado por Firebase Applet Config.',
      notes: [
        'La verificación criptográfica RS256 de tokens de identidad se ejecuta en Express con las claves públicas oficiales de Firebase Auth.',
        'La autorización administrativa por 4 categorías oficiales en 2 naturalezas institucionales y permisos granulares se valida en backend sobre /admins/{uid} y en firestore.rules.',
        'El Centro de Firmas y Sellos valida vigencia y estado activo antes de emitir documentos oficiales.',
      ],
    });
  });

  router.get('/admin/setup-status', async (req: Request, res: Response) => {
    const setupLocked = await isRemoteOrLocalSetupLocked();
    const bootstrapSecretRequired = isBootstrapSecretConfigured();
    let eligibleForInitialSetup = false;

    const authHeader = req.headers.authorization;
    if (!setupLocked && authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice('Bearer '.length).trim();
      if (token) {
        try {
          const decoded = await getFirebaseAdminAuth().verifyIdToken(token);
          const ownerEmail = getInitialOwnerEmail();
          eligibleForInitialSetup =
            Boolean(decoded.email_verified) &&
            Boolean(decoded.email) &&
            decoded.email!.trim().toLowerCase() === ownerEmail;
        } catch {
          eligibleForInitialSetup = false;
        }
      }
    }

    res.json({
      setupLocked,
      bootstrapSecretRequired,
      eligibleForInitialSetup,
    });
  });

  router.post(
    '/admin/setup/initialize',
    verifyBearerToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const setupLocked = await isRemoteOrLocalSetupLocked();
      if (setupLocked) {
        res.status(403).json({
          error:
            'La configuración inicial del Administrador Maestro se encuentra permanentemente bloqueada.',
        });
        return;
      }

      const user = req.authUser!;
      const callerEmail = (user.email || '').trim().toLowerCase();
      const expectedOwnerEmail = getInitialOwnerEmail();

      if (!callerEmail || callerEmail !== expectedOwnerEmail) {
        res.status(403).json({
          error:
            'Esta cuenta no está autorizada para ejecutar el establecimiento inicial del Administrador Maestro.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const bootstrapSecret =
        typeof body.bootstrapSecret === 'string' ? body.bootstrapSecret : '';
      if (!verifyBootstrapSecretIfConfigured(bootstrapSecret)) {
        res.status(403).json({
          error: 'La clave de inicialización institucional proporcionada es incorrecta.',
        });
        return;
      }

      const operatorName =
        typeof body.operatorName === 'string' ? body.operatorName.trim().slice(0, 120) : '';
      if (operatorName.length < 2) {
        res.status(400).json({
          error: 'Debe especificar el nombre del operador autorizado responsable.',
        });
        return;
      }

      const rawRecoveryEmail =
        typeof body.recoveryEmail === 'string' ? body.recoveryEmail.trim().toLowerCase() : '';
      const recoveryEmail = rawRecoveryEmail || callerEmail;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail)) {
        res.status(400).json({
          error: 'El correo electrónico de recuperación indicado no tiene un formato válido.',
        });
        return;
      }

      const recoveryKey = prepareInitialRecoveryCredential({
        masterAdminUid: user.uid,
        masterAdminEmail: callerEmail,
        recoveryEmail,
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
          initializedAtISO: new Date().toISOString(),
        },
      });
    },
  );

  router.post(
    '/admin/setup/confirm-lock',
    verifyBearerToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const user = req.authUser!;
      const verification = await verifyMasterAdminDocsInFirestore(
        user.uid,
        req.rawBearerToken!,
      );
      if (!verification.ok) {
        res.status(409).json({
          error:
            'No se pudo confirmar el bloqueo de configuración inicial en Firestore. Verifique la persistencia en /systemSetup y /admins.',
        });
        return;
      }

      markServerSetupLocked({
        masterAdminUid: user.uid,
        masterAdminEmail: user.email || verification.email || getInitialOwnerEmail(),
      });

      res.json({ ok: true, setupLocked: true });
    },
  );

  router.post(
    '/admin/recover-access',
    verifyBearerToken,
    (req: AuthenticatedRequest, res: Response) => {
      const user = req.authUser!;
      const body = (req.body || {}) as Record<string, unknown>;
      const candidateKey =
        typeof body.recoveryKey === 'string' ? body.recoveryKey.trim() : '';

      if (!candidateKey) {
        res.status(400).json({
          error: 'Debe proporcionar la clave de recuperación institucional.',
        });
        return;
      }

      const result = verifyAndConsumeRecoveryKey({
        candidateKey,
        callerUid: user.uid,
        callerEmail: user.email || '',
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
        masterAdminEmail: (user.email || '').toLowerCase(),
      });
    },
  );

  router.post(
    '/admin/recovery/rotate-key',
    verifyBearerToken,
    requireAdminAuthorization('settings'),
    (req: AuthenticatedRequest, res: Response) => {
      const user = req.authUser!;
      const body = (req.body || {}) as Record<string, unknown>;
      const rawRecoveryEmail =
        typeof body.recoveryEmail === 'string' ? body.recoveryEmail.trim().toLowerCase() : '';
      const recoveryEmail = rawRecoveryEmail || (user.email || '').toLowerCase();

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recoveryEmail)) {
        res.status(400).json({
          error: 'El correo electrónico de recuperación indicado es inválido.',
        });
        return;
      }

      const recoveryKey = rotateAdminRecoveryKey({
        actorUid: user.uid,
        actorEmail: user.email || '',
        recoveryEmail,
      });

      res.json({
        ok: true,
        recoveryKey,
        recoveryEmail,
      });
    },
  );

  router.post(
    '/auth/verify-session',
    verifyBearerToken,
    (req: AuthenticatedRequest, res: Response) => {
      const user = req.authUser!;
      res.json({
        verified: true,
        uid: user.uid,
        email: user.email || null,
        emailVerified: Boolean(user.email_verified),
        signInProvider: user.firebase?.sign_in_provider || null,
      });
    },
  );

  router.post(
    '/admin/verify-access',
    verifyBearerToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const requestedModuleRaw =
        typeof body.module === 'string' ? body.module.trim() : '';
      const requireStrict = body.strict === true;

      const authorization = await resolveServerAdminAuthorization(
        req.authUser!,
        req.rawBearerToken!,
      );

      if (!authorization.authorized) {
        if (requireStrict) {
          res.status(403).json({
            ...authorization,
            error: 'Acceso administrativo denegado para esta cuenta.',
          });
          return;
        }
        res.json(authorization);
        return;
      }

      if (
        requestedModuleRaw &&
        (ADMIN_MODULE_KEYS as readonly string[]).includes(requestedModuleRaw)
      ) {
        const modKey = requestedModuleRaw as ServerAdminModuleKey;
        if (
          (modKey === 'settings' || modKey === 'authorities') &&
          authorization.adminCategory !== 'master_admin'
        ) {
          res.status(403).json({
            authorized: false,
            adminCategory: authorization.adminCategory,
            error:
              'Permiso denegado: la administración de Autoridades, cuentas y configuración es exclusiva del Administrador Maestro.',
          });
          return;
        }
        if (!authorization.modules[modKey]) {
          res.status(403).json({
            authorized: false,
            adminCategory: authorization.adminCategory,
            error: `Permiso denegado para el módulo administrativo "${modKey}".`,
          });
          return;
        }
      }

      res.json(authorization);
    },
  );

  /**
   * Validación estricta en servidor para operaciones del módulo Autoridades (solo Administrador Maestro).
   * - Valida compatibilidad estricta entre naturaleza y categoría (matriz 2×2).
   * - Bloquea privilegios en Autoridades/Configuración para cuentas no maestras.
   * - Impide autodegradación, autoinhabilitación, autorretiro o autoeliminación.
   * - Protege al único Administrador Maestro activo.
   * - Verifica dependencias históricas antes de permitir eliminación institucional.
   */
  router.post(
    '/admin/authorities/validate-config',
    verifyBearerToken,
    requireAdminAuthorization('authorities'),
    async (req: AuthenticatedRequest, res: Response) => {
      const callerUid = req.authUser!.uid;
      const body = (req.body || {}) as Record<string, unknown>;

      const actionRaw = typeof body.action === 'string' ? body.action.trim() : '';
      if (
        !['create', 'update', 'toggle_active', 'revoke', 'delete_institutional'].includes(
          actionRaw,
        )
      ) {
        res.status(400).json({ error: 'Acción administrativa de Autoridades inválida.' });
        return;
      }
      const action = actionRaw as
        | 'create'
        | 'update'
        | 'toggle_active'
        | 'revoke'
        | 'delete_institutional';

      const targetUid = typeof body.targetUid === 'string' ? body.targetUid.trim() : '';
      if (!targetUid || !/^[a-zA-Z0-9_-]{1,128}$/.test(targetUid)) {
        res.status(400).json({ error: 'El UID objetivo tiene un formato inválido.' });
        return;
      }

      const accountNature =
        body.accountNature === 'institutional' || body.accountNature === 'personal_holder'
          ? body.accountNature
          : null;
      if (!accountNature) {
        res.status(400).json({
          error: 'Debe especificar una naturaleza de cuenta válida (institutional o personal_holder).',
        });
        return;
      }

      const validCategories: ServerAdminCategory[] = [
        'master_admin',
        'technical_admin',
        'governmental_admin',
        'honorific_admin',
      ];
      const adminCategoryRaw =
        typeof body.adminCategory === 'string' ? body.adminCategory.trim() : '';
      if (!validCategories.includes(adminCategoryRaw as ServerAdminCategory)) {
        res.status(400).json({ error: 'Categoría administrativa inválida.' });
        return;
      }
      const adminCategory = adminCategoryRaw as Exclude<ServerAdminCategory, 'none'>;

      const compatible =
        (accountNature === 'institutional' &&
          (adminCategory === 'master_admin' || adminCategory === 'technical_admin')) ||
        (accountNature === 'personal_holder' &&
          (adminCategory === 'governmental_admin' || adminCategory === 'honorific_admin'));
      if (!compatible) {
        res.status(400).json({
          error:
            'Combinación incompatible entre naturaleza de cuenta y categoría administrativa.',
        });
        return;
      }

      const isActive = body.isActive === true;

      if (targetUid === callerUid) {
        if (
          action === 'revoke' ||
          action === 'delete_institutional' ||
          (action === 'toggle_active' && !isActive) ||
          (action === 'update' && (adminCategory !== 'master_admin' || !isActive))
        ) {
          res.status(403).json({
            error:
              'Por seguridad institucional no puede degradar, inhabilitar, retirar ni eliminar su propia cuenta de Administrador Maestro en sesión.',
          });
          return;
        }
      }

      const rawModules =
        body.modules && typeof body.modules === 'object'
          ? (body.modules as Record<string, unknown>)
          : {};
      const rawGranular =
        body.granularPermissions && typeof body.granularPermissions === 'object'
          ? (body.granularPermissions as Record<string, unknown>)
          : {};

      const sanitizedModules: Record<ServerAdminModuleKey, boolean> = {
        dashboard: adminCategory === 'master_admin' ? true : Boolean(rawModules.dashboard),
        applications: adminCategory === 'master_admin' ? true : Boolean(rawModules.applications),
        documents: adminCategory === 'master_admin' ? true : Boolean(rawModules.documents),
        laws: adminCategory === 'master_admin' ? true : Boolean(rawModules.laws),
        calls: adminCategory === 'master_admin' ? true : Boolean(rawModules.calls),
        newspaper: adminCategory === 'master_admin' ? true : Boolean(rawModules.newspaper),
        communications:
          adminCategory === 'master_admin' ? true : Boolean(rawModules.communications),
        documentary_office:
          adminCategory === 'master_admin' ? true : Boolean(rawModules.documentary_office),
        authorities: adminCategory === 'master_admin',
        registry: adminCategory === 'master_admin' ? true : Boolean(rawModules.registry),
        statuses: adminCategory === 'master_admin' ? true : Boolean(rawModules.statuses),
        settings: adminCategory === 'master_admin',
      };

      const sanitizedGranularPermissions: Record<ServerAdminGranularKey, boolean> =
        adminCategory === 'master_admin'
          ? {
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
              manageCommunicationCatalog: true,
            }
          : {
              manageIssuersAndSeals:
                sanitizedModules.documentary_office && Boolean(rawGranular.manageIssuersAndSeals),
              createIssuingActors:
                sanitizedModules.documentary_office && Boolean(rawGranular.createIssuingActors),
              editIssuingActors:
                sanitizedModules.documentary_office && Boolean(rawGranular.editIssuingActors),
              registerGraphicSignatures:
                sanitizedModules.documentary_office &&
                Boolean(rawGranular.registerGraphicSignatures),
              editGraphicSignatures:
                sanitizedModules.documentary_office && Boolean(rawGranular.editGraphicSignatures),
              registerInstitutionalSeals:
                sanitizedModules.documentary_office &&
                Boolean(rawGranular.registerInstitutionalSeals),
              editInstitutionalSeals:
                sanitizedModules.documentary_office && Boolean(rawGranular.editInstitutionalSeals),
              suspendReactivateIssuingResources:
                sanitizedModules.documentary_office &&
                Boolean(rawGranular.suspendReactivateIssuingResources),
              deleteIssuingResources:
                sanitizedModules.documentary_office && Boolean(rawGranular.deleteIssuingResources),
              viewIssuingHistory:
                sanitizedModules.documentary_office && Boolean(rawGranular.viewIssuingHistory),
              manageDocumentServices:
                sanitizedModules.documents && Boolean(rawGranular.manageDocumentServices),
              issueManualDocuments:
                sanitizedModules.documents && Boolean(rawGranular.issueManualDocuments),
              approveDocuments:
                (sanitizedModules.documents || sanitizedModules.applications) &&
                Boolean(rawGranular.approveDocuments),
              annulDocuments:
                sanitizedModules.documents && Boolean(rawGranular.annulDocuments),
              reissueDocuments:
                sanitizedModules.documents && Boolean(rawGranular.reissueDocuments),
              manageCalls: sanitizedModules.calls && Boolean(rawGranular.manageCalls),
              evaluateCalls: sanitizedModules.calls && Boolean(rawGranular.evaluateCalls),
              publishCallResults:
                sanitizedModules.calls && Boolean(rawGranular.publishCallResults),
              editNewspaperArticles:
                sanitizedModules.newspaper && Boolean(rawGranular.editNewspaperArticles),
              reviewApproveNewspaper:
                sanitizedModules.newspaper && Boolean(rawGranular.reviewApproveNewspaper),
              publishScheduleNewspaper:
                sanitizedModules.newspaper && Boolean(rawGranular.publishScheduleNewspaper),
              manageNewspaperCatalog:
                sanitizedModules.newspaper && Boolean(rawGranular.manageNewspaperCatalog),
              manageNewspaperFrontpage:
                sanitizedModules.newspaper && Boolean(rawGranular.manageNewspaperFrontpage),
              editCommunications:
                sanitizedModules.communications && Boolean(rawGranular.editCommunications),
              reviewApproveCommunications:
                sanitizedModules.communications &&
                Boolean(rawGranular.reviewApproveCommunications),
              publishScheduleCommunications:
                sanitizedModules.communications &&
                Boolean(rawGranular.publishScheduleCommunications),
              manageCommunicationAudiences:
                sanitizedModules.communications &&
                Boolean(rawGranular.manageCommunicationAudiences),
              manageCommunicationCatalog:
                sanitizedModules.communications &&
                Boolean(rawGranular.manageCommunicationCatalog),
            };

      const adminsResult = await listAdminsViaRest(req.rawBearerToken!);
      if (!adminsResult.ok) {
        res.status(502).json({
          error: 'No fue posible consultar el registro administrativo para validar reglas de protección.',
        });
        return;
      }

      const existingTarget = adminsResult.admins.find((adm) => adm.uid === targetUid);
      const existingCategory = existingTarget
        ? normalizeServerAdminCategory(
            typeof existingTarget.adminCategory === 'string'
              ? existingTarget.adminCategory
              : undefined,
            typeof existingTarget.roleLevel === 'string' ? existingTarget.roleLevel : undefined,
          )
        : 'none';
      const existingWasActiveMaster =
        Boolean(existingTarget?.isActive) && existingCategory === 'master_admin';

      const removesMasterContinuity =
        existingWasActiveMaster &&
        (action === 'revoke' ||
          action === 'delete_institutional' ||
          (action === 'toggle_active' && !isActive) ||
          (action === 'update' && (adminCategory !== 'master_admin' || !isActive)));

      if (removesMasterContinuity) {
        const otherActiveMasters = adminsResult.admins.filter((adm) => {
          if (adm.uid === targetUid || adm.isActive !== true) return false;
          const cat = normalizeServerAdminCategory(
            typeof adm.adminCategory === 'string' ? adm.adminCategory : undefined,
            typeof adm.roleLevel === 'string' ? adm.roleLevel : undefined,
          );
          return cat === 'master_admin';
        });

        if (otherActiveMasters.length === 0) {
          res.status(409).json({
            error:
              'Protección institucional: no puede inhabilitar, degradar, retirar ni eliminar al único Administrador Maestro activo.',
          });
          return;
        }
      }

      if (action === 'delete_institutional') {
        if (accountNature !== 'institutional') {
          res.status(400).json({
            error:
              'Las cuentas con titular personal no se eliminan; utilice el retiro de condición administrativa.',
          });
          return;
        }

        const reasons: string[] = [];
        const bootstrapDoc = await fetchFirestoreRestDoc(
          'systemSetup',
          'adminBootstrap',
          req.rawBearerToken!,
        );
        if (bootstrapDoc && bootstrapDoc.masterAdminUid === targetUid) {
          reasons.push('La cuenta figura como titular maestro en systemSetup/adminBootstrap.');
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
          logsTarget,
        ] = await Promise.all([
          runFirestoreEqualityQuery('documents', 'issuedByUid', targetUid, req.rawBearerToken!, 1),
          runFirestoreEqualityQuery(
            'documents',
            'managedByAdminUid',
            targetUid,
            req.rawBearerToken!,
            1,
          ),
          runFirestoreEqualityQuery(
            'documentServices',
            'createdByUid',
            targetUid,
            req.rawBearerToken!,
            1,
          ),
          runFirestoreEqualityQuery('calls', 'createdByUid', targetUid, req.rawBearerToken!, 1),
          runFirestoreEqualityQuery(
            'applications',
            'submittedByAdminUid',
            targetUid,
            req.rawBearerToken!,
            1,
          ),
          runFirestoreEqualityQuery(
            'applications',
            'reviewerUid',
            targetUid,
            req.rawBearerToken!,
            1,
          ),
          runFirestoreEqualityQuery(
            'lawsAndDecrees',
            'createdByUid',
            targetUid,
            req.rawBearerToken!,
            1,
          ),
          runFirestoreEqualityQuery(
            'newsArticles',
            'createdByUid',
            targetUid,
            req.rawBearerToken!,
            1,
          ),
          runFirestoreEqualityQuery(
            'communications',
            'createdByUid',
            targetUid,
            req.rawBearerToken!,
            1,
          ),
          runFirestoreEqualityQuery('auditLogs', 'actorUid', targetUid, req.rawBearerToken!, 1),
          runFirestoreEqualityQuery('auditLogs', 'targetId', targetUid, req.rawBearerToken!, 1),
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
          logsTarget,
        ];
        if (queries.some((q) => Boolean(q.error))) {
          res.status(502).json({
            error: 'No fue posible completar la verificación histórica de dependencias en Firestore.',
          });
          return;
        }

        if (docsIssued.count + docsManaged.count > 0) {
          reasons.push('registra participación en documentos oficiales');
        }
        if (servicesCreated.count > 0) {
          reasons.push('creó servicios documentales');
        }
        if (callsCreated.count > 0) {
          reasons.push('creó convocatorias institucionales');
        }
        if (appsSubmitted.count + appsReviewed.count > 0) {
          reasons.push('intervino en solicitudes o trámites');
        }
        if (lawsCreated.count + newsCreated.count + commsCreated.count > 0) {
          reasons.push('registra autoría en normas o publicaciones');
        }
        if (logsActor.count + logsTarget.count > 0) {
          reasons.push('mantiene asientos en la bitácora inmutable de auditoría');
        }

        res.json({
          ok: true,
          sanitizedCategory: adminCategory,
          sanitizedModules,
          sanitizedGranularPermissions,
          canDelete: reasons.length === 0,
          reasons,
        });
        return;
      }

      res.json({
        ok: true,
        sanitizedCategory: adminCategory,
        sanitizedModules,
        sanitizedGranularPermissions,
      });
    },
  );

  /**
   * Asignación atómica en servidor de identificadores oficiales (folio y/o número de documento)
   * conforme a la modalidad configurada en el servicio documental.
   */
  const handleAllocateServiceIdentifiers = async (req: AuthenticatedRequest, res: Response) => {
    const adminAuth = req.adminAuth!;
    const callerUid = req.authUser!.uid;
    if (!adminAuth.isRootAdmin) {
      if (!adminAuth.modules.documents && !adminAuth.modules.documentary_office) {
        res.status(403).json({
          error: 'Acceso denegado. Se requiere autorización en Documentación.',
        });
        return;
      }
      const hasIssuerPerm =
        adminAuth.granularPermissions.issueManualDocuments ||
        adminAuth.granularPermissions.approveDocuments ||
        adminAuth.granularPermissions.reissueDocuments;
      if (!hasIssuerPerm) {
        res.status(403).json({
          error: 'No cuenta con permiso granular para asignar identificadores oficiales.',
        });
        return;
      }
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const serviceId = typeof body.serviceId === 'string' ? body.serviceId.trim() : '';
    const allowForReissue = body.allowForReissue === true;
    const specificExpirationDate =
      typeof body.specificExpirationDate === 'string'
        ? body.specificExpirationDate.trim()
        : '';
    if (!serviceId || !/^[a-zA-Z0-9_-]{1,128}$/.test(serviceId)) {
      res.status(400).json({ error: 'Identificador de servicio documental inválido.' });
      return;
    }

    const svc = await fetchFirestoreRestDoc(
      'documentServices',
      serviceId,
      req.rawBearerToken!,
    );
    if (!svc) {
      res.status(404).json({ error: 'El servicio documental indicado no existe.' });
      return;
    }

    const status = typeof svc.status === 'string' ? svc.status : '';
    if (!allowForReissue && !['enabled', 'published'].includes(status)) {
      res.status(403).json({
        error: `El servicio se encuentra en estado "${status}" y no puede asignar identificadores para nuevas emisiones.`,
      });
      return;
    }

    const identificationMode = normalizeIdentificationMode(
      typeof svc.identificationMode === 'string' ? svc.identificationMode : undefined,
    );
    const usesFolio = serviceUsesFolio(identificationMode);
    const usesDocNum = serviceUsesDocumentNumber(identificationMode);

    const emissionConfig = (svc.emissionConfig || {}) as Record<string, unknown>;
    const folioConfig = (svc.folioConfig || {}) as Partial<DocumentFolioConfig>;
    const docNumConfig = normalizeDocumentNumberConfig(
      (svc.documentNumberConfig || {}) as Partial<DocumentNumberConfig>,
    );
    const validityConfig = normalizeDocumentValidityConfig(
      (svc.validityConfig || {}) as Partial<DocumentValidityConfig>,
    );
    const dateConfig = normalizeDateConfig(
      (svc.dateConfig || {}) as Partial<DocumentDateConfig>,
    );

    const serverIssuedAtISO = new Date().toISOString();
    const serverIssueDate = getServerTodayIsoInTimezone(validityConfig.timezone);
    const todayParts = parseIsoDateParts(serverIssueDate) || {
      year: new Date().getFullYear(),
      month: new Date().getMonth() + 1,
      day: new Date().getDate(),
    };

    let allocatedFolio = '';
    let folioSequence = 0;
    let folioYear = todayParts.year;

    if (usesFolio) {
      const prefix =
        typeof folioConfig.prefix === 'string' && folioConfig.prefix.trim()
          ? folioConfig.prefix.trim()
          : typeof emissionConfig.folioPrefix === 'string' && emissionConfig.folioPrefix.trim()
            ? emissionConfig.folioPrefix.trim()
            : 'UNX-DOC';
      const nextConsecutive = Math.max(1, Number(folioConfig.nextConsecutive || 1));
      const annualReset = folioConfig.annualReset !== false;

      for (let guard = 0; guard < 5; guard += 1) {
        const inc = await runAtomicCounterIncrement({
          serviceId,
          prefix,
          initialNextConsecutive: nextConsecutive,
          annualReset,
          resetPolicy: annualReset ? 'annual' : 'never',
          periodKey: annualReset ? String(todayParts.year) : 'all',
          currentYear: todayParts.year,
          updatedByUid: callerUid,
          rawBearerToken: req.rawBearerToken!,
          collectionName: 'documentCounters',
        });

        if (!inc.ok) {
          res.status(500).json({ error: inc.error });
          return;
        }

        const candidateFolio = formatServerOrPreviewFolio(
          { ...folioConfig, prefix },
          inc.sequenceNumber,
          inc.year,
        );

        const avail = await verifyFolioGlobalAvailability({
          folio: candidateFolio,
          rawBearerToken: req.rawBearerToken!,
        });
        if (avail.httpError) {
          res.status(502).json({
            error: `No fue posible comprobar unicidad del folio ${candidateFolio}: ${avail.httpError}`,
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
          error:
            'Los siguientes consecutivos de folio ya existen en el registro oficial. Ajuste el consecutivo inicial en Configuración General del servicio.',
        });
        return;
      }
    }

    let allocatedDocumentNumber = '';
    let docNumberSequence = 0;

    if (usesDocNum) {
      const periodKey = getDocumentNumberPeriodKey(
        docNumConfig.resetPolicy,
        todayParts.year,
        todayParts.month,
      );

      for (let guard = 0; guard < 5; guard += 1) {
        const inc = await runAtomicCounterIncrement({
          serviceId,
          prefix: docNumConfig.prefix || 'U',
          initialNextConsecutive: docNumConfig.nextConsecutive,
          annualReset: docNumConfig.resetPolicy === 'annual',
          resetPolicy: docNumConfig.resetPolicy,
          periodKey,
          currentYear: todayParts.year,
          updatedByUid: callerUid,
          rawBearerToken: req.rawBearerToken!,
          collectionName: 'documentNumberCounters',
        });

        if (!inc.ok) {
          res.status(500).json({ error: inc.error });
          return;
        }

        const candidateDocNum = formatDocumentNumberFromConfig(
          docNumConfig,
          inc.sequenceNumber,
          { year: todayParts.year, month: todayParts.month },
        );

        const avail = await verifyDocumentNumberGlobalAvailability({
          documentNumber: candidateDocNum,
          rawBearerToken: req.rawBearerToken!,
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
          error:
            'Los siguientes consecutivos de número de documento ya están ocupados. Ajuste la configuración numérica del servicio.',
        });
        return;
      }
    }

    const expEval =
      validityConfig.mode !== 'specific_date' || specificExpirationDate
        ? computeDocumentExpirationDate({
            startDateISO: serverIssueDate,
            config: validityConfig,
            specificExpirationDateISO: specificExpirationDate,
          })
        : null;
    const expiresAtISO = expEval && expEval.valid ? expEval.expiresAtISO : '';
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
      validitySummary,
    });
  };

  router.post(
    '/documents/next-folio',
    verifyBearerToken,
    requireAdminAuthorization(),
    handleAllocateServiceIdentifiers,
  );

  router.post(
    '/documents/allocate-identifiers',
    verifyBearerToken,
    requireAdminAuthorization(),
    handleAllocateServiceIdentifiers,
  );

  /**
   * Validación estricta previa a eliminación física de un servicio documental.
   * Bloquea eliminación si existen documentos emitidos, solicitudes vinculadas o contador de folios/números > 0.
   */
  router.post(
    '/documents/validate-service-delete',
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req: AuthenticatedRequest, res: Response) => {
      const adminAuth = req.adminAuth!;
      if (
        !adminAuth.isRootAdmin &&
        (!adminAuth.modules.documents || !adminAuth.granularPermissions.manageDocumentServices)
      ) {
        res.status(403).json({
          error: 'No cuenta con permisos para administrar o eliminar servicios documentales.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const serviceId = typeof body.serviceId === 'string' ? body.serviceId.trim() : '';
      if (!serviceId || !/^[a-zA-Z0-9_-]{1,128}$/.test(serviceId)) {
        res.status(400).json({ error: 'Identificador de servicio inválido.' });
        return;
      }

      const svc = await fetchFirestoreRestDoc(
        'documentServices',
        serviceId,
        req.rawBearerToken!,
      );
      if (!svc) {
        res.status(404).json({ error: 'El servicio documental no existe.' });
        return;
      }

      const [docsQuery, appsQuery, counterDoc, docNumCounterDoc] = await Promise.all([
        runFirestoreEqualityQuery('documents', 'serviceId', serviceId, req.rawBearerToken!, 1),
        runFirestoreEqualityQuery('applications', 'serviceId', serviceId, req.rawBearerToken!, 1),
        fetchFirestoreRestDoc('documentCounters', serviceId, req.rawBearerToken!),
        fetchFirestoreRestDoc('documentNumberCounters', serviceId, req.rawBearerToken!),
      ]);

      if (docsQuery.error || appsQuery.error) {
        res.status(502).json({
          error: 'No fue posible verificar dependencias históricas del servicio en Firestore.',
        });
        return;
      }

      const issuedCounter = counterDoc ? Number(counterDoc.counter || 0) : 0;
      const issuedDocNumberCounter = docNumCounterDoc
        ? Number(docNumCounterDoc.counter || 0)
        : 0;
      const hasDocuments = docsQuery.count > 0;
      const hasApplications = appsQuery.count > 0;
      const canDelete =
        !hasDocuments &&
        !hasApplications &&
        issuedCounter <= 0 &&
        issuedDocNumberCounter <= 0;

      const reasons: string[] = [];
      if (hasDocuments) reasons.push('existen documentos emitidos asociados');
      if (hasApplications) reasons.push('existen solicitudes históricas vinculadas');
      if (issuedCounter > 0) reasons.push(`se han asignado ${issuedCounter} folio(s)`);
      if (issuedDocNumberCounter > 0) {
        reasons.push(`se han asignado ${issuedDocNumberCounter} número(s) de documento`);
      }

      res.json({
        ok: true,
        canDelete,
        counts: {
          hasDocuments,
          hasApplications,
          issuedCounter,
          issuedDocNumberCounter,
        },
        reason: canDelete
          ? 'El servicio no registra emisiones, identificadores ni solicitudes y puede eliminarse de forma segura.'
          : `No se puede eliminar porque ${reasons.join(', ')}. Debe usar «Archivar» para preservar el historial institucional.`,
      });
    },
  );

  router.post(
    '/documents/validate-service-config',
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req: AuthenticatedRequest, res: Response) => {
      const adminAuth = req.adminAuth!;
      if (
        !adminAuth.isRootAdmin &&
        (!adminAuth.modules.documents ||
          !adminAuth.granularPermissions.manageDocumentServices)
      ) {
        res.status(403).json({
          error:
            'Acceso denegado. Se requiere permiso granular para configurar servicios documentales.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const serviceId = typeof body.serviceId === 'string' ? body.serviceId.trim() : '';
      const rawEffects =
        body.institutionalEffects && typeof body.institutionalEffects === 'object'
          ? (body.institutionalEffects as Partial<DocumentServiceInstitutionalEffects>)
          : undefined;
      const normalizedEffects = normalizeServiceInstitutionalEffects(rawEffects);

      // Validación de modalidad de identificación documental
      const rawIdMode = body.identificationMode;
      if (
        rawIdMode !== undefined &&
        rawIdMode !== 'folio_only' &&
        rawIdMode !== 'document_number_only' &&
        rawIdMode !== 'both'
      ) {
        res.status(400).json({
          error:
            'Modalidad de identificación documental inválida. Debe ser Solo folio, Solo número de documento o Ambos.',
        });
        return;
      }
      const normalizedIdMode = normalizeIdentificationMode(
        typeof rawIdMode === 'string' ? rawIdMode : undefined,
      );

      // Validación de configuración de número de documento cuando aplica
      let normalizedDocNumConfig: DocumentNumberConfig | undefined;
      if (body.documentNumberConfig && typeof body.documentNumberConfig === 'object') {
        const rawDocNum = body.documentNumberConfig as Partial<DocumentNumberConfig>;
        if (
          serviceUsesDocumentNumber(normalizedIdMode) &&
          typeof rawDocNum.prefix === 'string' &&
          !rawDocNum.prefix.trim()
        ) {
          res.status(400).json({
            error:
              'Cuando el servicio utiliza número de documento, debe especificar al menos un prefijo literal o alfanumérico.',
          });
          return;
        }
        normalizedDocNumConfig = normalizeDocumentNumberConfig(rawDocNum);
      }

      // Validación de formato de fechas
      let normalizedDateConfig: DocumentDateConfig | undefined;
      if (body.dateConfig && typeof body.dateConfig === 'object') {
        normalizedDateConfig = normalizeDateConfig(
          body.dateConfig as Partial<DocumentDateConfig>,
        );
        const pattern = getPatternForDateConfig(normalizedDateConfig);
        const patternCheck = validateDateFormatPattern(pattern);
        if (!patternCheck.valid) {
          res.status(400).json({
            error:
              patternCheck.reason ||
              'El formato de fecha configurado no es válido.',
          });
          return;
        }
      }

      // Validación de vigencia documental y zona horaria
      let normalizedValidityConfig: DocumentValidityConfig | undefined;
      if (body.validityConfig && typeof body.validityConfig === 'object') {
        const rawVal = body.validityConfig as Partial<DocumentValidityConfig>;
        if (
          rawVal.timezone !== undefined &&
          typeof rawVal.timezone === 'string' &&
          rawVal.timezone.trim() &&
          !isValidIanaTimezone(rawVal.timezone)
        ) {
          res.status(400).json({
            error: `La zona horaria institucional "${rawVal.timezone}" no es un identificador IANA válido.`,
          });
          return;
        }
        if (
          (rawVal.mode === 'days' || rawVal.mode === 'months' || rawVal.mode === 'years') &&
          (typeof rawVal.amount !== 'number' || rawVal.amount < 1 || rawVal.amount > 36500)
        ) {
          res.status(400).json({
            error: 'La duración de vigencia debe ser un número entero entre 1 y 36500.',
          });
          return;
        }
        normalizedValidityConfig = normalizeDocumentValidityConfig(rawVal);
      }

      const hasEffectsInPayload = rawEffects !== undefined;
      const canConfigureStatuses = adminAuth.isRootAdmin || adminAuth.modules.statuses;

      if (hasEffectsInPayload) {
        if (serviceId) {
          const existingSvc = await fetchFirestoreRestDoc(
            'documentServices',
            serviceId,
            req.rawBearerToken!,
          );
          if (existingSvc) {
            const existingEffects = normalizeServiceInstitutionalEffects(
              (existingSvc.institutionalEffects as Partial<DocumentServiceInstitutionalEffects>) ||
                undefined,
            );
            const effectsChanged =
              JSON.stringify(existingEffects) !== JSON.stringify(normalizedEffects);
            if (
              effectsChanged &&
              (normalizedEffects.mode === 'grant_statuses' ||
                existingEffects.mode === 'grant_statuses') &&
              !canConfigureStatuses
            ) {
              res.status(403).json({
                error:
                  'Solo el Administrador Maestro o un operador con acceso al módulo Estados Institucionales puede habilitar o modificar efectos institucionales en un servicio documental.',
              });
              return;
            }
          } else if (normalizedEffects.mode === 'grant_statuses' && !canConfigureStatuses) {
            res.status(403).json({
              error:
                'Solo el Administrador Maestro o un operador con acceso al módulo Estados Institucionales puede configurar la concesión de estados institucionales.',
            });
            return;
          }
        } else if (normalizedEffects.mode === 'grant_statuses' && !canConfigureStatuses) {
          res.status(403).json({
            error:
              'Solo el Administrador Maestro o un operador con acceso al módulo Estados Institucionales puede configurar la concesión de estados institucionales.',
          });
          return;
        }

        if (normalizedEffects.mode === 'grant_statuses') {
          if (normalizedEffects.grantStatusIds.length === 0) {
            res.status(400).json({
              error:
                'Debe seleccionar al menos un estado del catálogo de Estados Institucionales o elegir "Sin efecto institucional".',
            });
            return;
          }

          const allStatusesRes = await listCollectionDocsViaRest(
            'institutionalStatuses',
            req.rawBearerToken!,
            200,
          );
          if (!allStatusesRes.ok) {
            res.status(502).json({
              error:
                'No fue posible consultar el catálogo de Estados Institucionales para validar los estados seleccionados.',
            });
            return;
          }
          const statusMap = new Map<string, Record<string, unknown>>();
          for (const st of allStatusesRes.docs) {
            if (typeof st.statusId === 'string') {
              statusMap.set(st.statusId, st);
            }
          }

          for (const stId of normalizedEffects.grantStatusIds) {
            const stDoc = statusMap.get(stId);
            if (!stDoc) {
              res.status(400).json({
                error: `El estado institucional "${stId}" no existe en el catálogo oficial de Estados Institucionales.`,
              });
              return;
            }
            if (stDoc.isActive !== true) {
              res.status(409).json({
                error: `El estado "${String(stDoc.name || stId)}" está inhabilitado en Estados Institucionales y no puede configurarse como efecto activo.`,
              });
              return;
            }
          }
        }
      }

      res.json({
        ok: true,
        ...(hasEffectsInPayload ? { institutionalEffects: normalizedEffects } : {}),
        identificationMode: normalizedIdMode,
        ...(normalizedDocNumConfig ? { documentNumberConfig: normalizedDocNumConfig } : {}),
        ...(normalizedDateConfig ? { dateConfig: normalizedDateConfig } : {}),
        ...(normalizedValidityConfig ? { validityConfig: normalizedValidityConfig } : {}),
        validatedAtISO: new Date().toISOString(),
      });
    },
  );

  /**
   * Validación estricta en servidor para emisión/reexpedición desde Documentación:
   * - Bloquea acceso público en nuevos documentos.
   * - Verifica permiso granular del operador y reglas del servicio documental.
   * - Verifica que no exista la variable prohibida `{{firma_digital}}`.
   * - Valida unicidad de folio y autoriza override solo si `allowManualOverride` está activo.
   * - Valida en Centro de Firmas y Sellos que firmas y sellos elegidos estén activos, vigentes y habilitados.
   * - Genera checksum SHA-256 + código único de verificación + fecha oficial del servidor.
   */
  router.post(
    '/documents/validate-issuance',
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req: AuthenticatedRequest, res: Response) => {
      const adminAuth = req.adminAuth!;
      const callerUid = req.authUser!.uid;
      const body = (req.body || {}) as Record<string, unknown>;
      const operation =
        body.operation === 'reissue'
          ? 'reissue'
          : body.operation === 'approve_and_issue'
            ? 'approve_and_issue'
            : 'manual_issue';

      const folio = typeof body.folio === 'string' ? body.folio.trim() : '';
      const rawDocumentNumber =
        typeof body.documentNumber === 'string' ? body.documentNumber.trim() : '';
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const category = typeof body.category === 'string' ? body.category.trim() : '';
      const accessTier = typeof body.accessTier === 'string' ? body.accessTier.trim() : '';
      const issuingAuthority =
        typeof body.issuingAuthority === 'string' ? body.issuingAuthority.trim() : '';
      const requestedIssueDateRaw =
        typeof body.issueDate === 'string' ? body.issueDate.trim() : '';
      const specificExpirationDateRaw =
        typeof body.specificExpirationDate === 'string'
          ? body.specificExpirationDate.trim()
          : typeof body.expiresAtISO === 'string'
            ? body.expiresAtISO.trim()
            : '';
      const folioOverridden = body.folioOverridden === true;
      const documentNumberOverridden = body.documentNumberOverridden === true;
      const overrideReason =
        typeof body.overrideReason === 'string' ? body.overrideReason.trim() : '';
      const serviceId = typeof body.serviceId === 'string' ? body.serviceId.trim() : '';
      const signatureIds = Array.isArray(body.signatureIds)
        ? body.signatureIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [];
      const sealIds = Array.isArray(body.sealIds)
        ? body.sealIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [];
      const templateSerialized =
        typeof body.templateSerialized === 'string' ? body.templateSerialized : '';

      if (templateSerialized.includes('{{firma_digital}}')) {
        res.status(400).json({
          error:
            'La plantilla utiliza la variable prohibida {{firma_digital}}. Use {{firma_autoridad_emisora}} asociada a un recurso gráfico manuscrito.',
        });
        return;
      }

      if (accessTier === 'public') {
        res.status(403).json({
          error:
            'Por privacidad y protección de datos institucionales, ningún documento nuevo puede emitirse con acceso público abierto.',
        });
        return;
      }

      if (!title || !category || !issuingAuthority) {
        res.status(400).json({
          error: 'Faltan campos obligatorios para validar y emitir el documento.',
        });
        return;
      }

      if (!adminAuth.isRootAdmin) {
        if (!adminAuth.modules.documents && !adminAuth.modules.documentary_office) {
          res.status(403).json({
            error: 'Acceso denegado. No tiene habilitado el módulo Documentación.',
          });
          return;
        }
        if (operation === 'manual_issue' && !adminAuth.granularPermissions.issueManualDocuments) {
          res.status(403).json({
            error: 'No cuenta con permiso granular para ejecutar emisiones manuales.',
          });
          return;
        }
        if (operation === 'reissue' && !adminAuth.granularPermissions.reissueDocuments) {
          res.status(403).json({
            error: 'No cuenta con permiso granular para reexpedir documentos.',
          });
          return;
        }
        if (
          operation === 'approve_and_issue' &&
          !adminAuth.granularPermissions.approveDocuments
        ) {
          res.status(403).json({
            error: 'No cuenta con permiso granular para aprobar y emitir solicitudes documentales.',
          });
          return;
        }
      }

      let serviceCategories: string[] = [category];
      let effectiveMode = normalizeIdentificationMode(
        typeof body.identificationMode === 'string' ? body.identificationMode : undefined,
      );
      let validityConfig = normalizeDocumentValidityConfig(undefined);
      let dateConfig = normalizeDateConfig(undefined);
      let serverIssueDate = getServerTodayIsoInTimezone(validityConfig.timezone);
      let effectiveIssueDate = serverIssueDate;
      let expectedEntityId =
        typeof body.issuerEntityId === 'string' ? body.issuerEntityId.trim() : '';
      let expectedAuthorityId =
        typeof body.issuerAuthorityId === 'string' ? body.issuerAuthorityId.trim() : '';

      if (serviceId) {
        const svc = await fetchFirestoreRestDoc(
          'documentServices',
          serviceId,
          req.rawBearerToken!,
        );
        if (!svc) {
          res.status(404).json({
            error: 'El servicio documental seleccionado no existe en el catálogo.',
          });
          return;
        }
        const status = typeof svc.status === 'string' ? svc.status : '';
        if (!['enabled', 'published'].includes(status)) {
          res.status(403).json({
            error: `El servicio documental se encuentra en estado "${status}" y no está habilitado para emitir documentos.`,
          });
          return;
        }
        effectiveMode = normalizeIdentificationMode(
          typeof svc.identificationMode === 'string' ? svc.identificationMode : undefined,
        );
        validityConfig = normalizeDocumentValidityConfig(
          (svc.validityConfig || {}) as Partial<DocumentValidityConfig>,
        );
        dateConfig = normalizeDateConfig(
          (svc.dateConfig || {}) as Partial<DocumentDateConfig>,
        );
        serverIssueDate = getServerTodayIsoInTimezone(validityConfig.timezone);
        effectiveIssueDate = serverIssueDate;

        if (!expectedEntityId && typeof svc.issuerEntityId === 'string') {
          expectedEntityId = svc.issuerEntityId.trim();
        }
        if (!expectedAuthorityId && typeof svc.issuerAuthorityId === 'string') {
          expectedAuthorityId = svc.issuerAuthorityId.trim();
        }
        if (Array.isArray(svc.categories) && svc.categories.length > 0) {
          serviceCategories = Array.from(
            new Set([
              category,
              ...svc.categories.filter((c): c is string => typeof c === 'string'),
            ]),
          );
        }
        if (serviceCategories.includes('religious') && !serviceCategories.includes('clergy')) {
          serviceCategories.push('clergy');
        }
        if (serviceCategories.includes('clergy') && !serviceCategories.includes('religious')) {
          serviceCategories.push('religious');
        }

        const folioConfig = (svc.folioConfig || {}) as Record<string, unknown>;
        const docNumberConfig = normalizeDocumentNumberConfig(
          (svc.documentNumberConfig || {}) as Partial<DocumentNumberConfig>,
        );
        const allowManualFolioOrDate = folioConfig.allowManualOverride === true;
        const allowManualDocNum = docNumberConfig.allowManualOverride === true;
        const requestedIssueDate = requestedIssueDateRaw || serverIssueDate;
        if (requestedIssueDateRaw && !isValidIsoDateString(requestedIssueDateRaw)) {
          res.status(400).json({
            error: 'La fecha de emisión debe utilizar un formato calendario válido (YYYY-MM-DD).',
          });
          return;
        }
        const dateDiffersFromServer =
          Boolean(requestedIssueDateRaw) && requestedIssueDate !== serverIssueDate;

        if ((folioOverridden && serviceUsesFolio(effectiveMode)) || dateDiffersFromServer) {
          if (!allowManualFolioOrDate) {
            res.status(403).json({
              error:
                'Este servicio no autoriza la modificación manual del folio o de la fecha de emisión.',
            });
            return;
          }
          if (overrideReason.length < 5) {
            res.status(400).json({
              error:
                'Debe indicar un motivo explícito de al menos 5 caracteres para modificar manualmente el folio o la fecha oficial.',
            });
            return;
          }
          effectiveIssueDate = requestedIssueDate;
        }

        if (documentNumberOverridden && serviceUsesDocumentNumber(effectiveMode)) {
          if (!allowManualDocNum) {
            res.status(403).json({
              error:
                'Este servicio no autoriza la captura o modificación manual del número de documento.',
            });
            return;
          }
          if (overrideReason.length < 5) {
            res.status(400).json({
              error:
                'Debe indicar un motivo explícito de al menos 5 caracteres para modificar manualmente el número de documento.',
            });
            return;
          }
        }

        const emissionConfig = (svc.emissionConfig || {}) as Record<string, unknown>;
        const allowedModes = Array.isArray(emissionConfig.allowedModes)
          ? (emissionConfig.allowedModes as unknown[])
          : [];
        if (operation === 'manual_issue' && !allowedModes.includes('manual')) {
          res.status(403).json({
            error:
              'Este servicio documental no tiene habilitada la modalidad de emisión manual.',
          });
          return;
        }

        if (!adminAuth.isRootAdmin) {
          const allowedCategories =
            operation === 'reissue'
              ? emissionConfig.allowedReissuerCategories
              : operation === 'approve_and_issue'
                ? emissionConfig.allowedApproverCategories
                : emissionConfig.allowedEmitterCategories;
          if (
            Array.isArray(allowedCategories) &&
            allowedCategories.length > 0 &&
            !allowedCategories.includes(adminAuth.adminCategory)
          ) {
            res.status(403).json({
              error: `Su categoría administrativa (${adminAuth.adminCategory}) no está autorizada para esta operación en el servicio seleccionado.`,
            });
            return;
          }

          const svcPerms = (svc.servicePermissions || {}) as Record<string, unknown>;
          const uidAllowList =
            operation === 'reissue'
              ? svcPerms.allowReissuerAdminUids
              : operation === 'approve_and_issue'
                ? svcPerms.allowApproverAdminUids
                : svcPerms.allowManualByAdminUids;
          if (
            Array.isArray(uidAllowList) &&
            uidAllowList.length > 0 &&
            !uidAllowList.includes(callerUid)
          ) {
            res.status(403).json({
              error:
                'Su cuenta de operador no figura en la lista de operadores autorizados de este servicio.',
            });
            return;
          }

          const svcEffects = normalizeServiceInstitutionalEffects(
            (svc.institutionalEffects as Partial<DocumentServiceInstitutionalEffects>) ||
              undefined,
          );
          if (
            svcEffects.mode === 'grant_statuses' &&
            svcEffects.grantStatusIds.length > 0 &&
            (svcEffects.triggerEvent === 'document_issued' ||
              svcEffects.triggerEvent === 'either')
          ) {
            if (
              svcEffects.allowedGrantApproverCategories.length > 0 &&
              (adminAuth.adminCategory === 'none' ||
                !svcEffects.allowedGrantApproverCategories.includes(
                  adminAuth.adminCategory,
                ))
            ) {
              res.status(403).json({
                error: `Este servicio produce efectos institucionales y exige categoría autorizada para aprobar dicha concesión (${svcEffects.allowedGrantApproverCategories.join(', ')}).`,
              });
              return;
            }
            if (
              svcEffects.allowedGrantApproverAdminUids.length > 0 &&
              !svcEffects.allowedGrantApproverAdminUids.includes(callerUid)
            ) {
              res.status(403).json({
                error:
                  'Este servicio produce efectos institucionales y su cuenta no figura como autoridad autorizada para aprobar dicha concesión.',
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
      let effectiveFolio = '';
      let effectiveDocumentNumber = '';

      if (usesFolio) {
        if (!folio) {
          res.status(400).json({
            error: 'Este servicio requiere folio oficial para emitir el documento.',
          });
          return;
        }
        if (!/^[a-zA-Z0-9_-]{3,64}$/.test(folio)) {
          res.status(400).json({
            error:
              'El folio solo puede contener letras, números, guiones y guion bajo (3 a 64 caracteres).',
          });
          return;
        }
        effectiveFolio = folio;
      }

      if (usesDocNum) {
        if (!rawDocumentNumber) {
          res.status(400).json({
            error: 'Este servicio requiere número de documento para emitir el documento.',
          });
          return;
        }
        const docNumEval = validateDocumentNumberString(rawDocumentNumber);
        if (!docNumEval.valid) {
          res.status(400).json({
            error: docNumEval.reason || 'Número de documento inválido.',
          });
          return;
        }
        effectiveDocumentNumber = docNumEval.normalized;
      }

      // Calcular y validar vigencia/vencimiento oficial
      const validityEval = computeDocumentExpirationDate({
        startDateISO: effectiveIssueDate,
        config: validityConfig,
        specificExpirationDateISO: specificExpirationDateRaw,
      });
      if (!validityEval.valid) {
        res.status(400).json({
          error:
            validityEval.reason ||
            'No fue posible validar la vigencia y fecha de vencimiento del documento.',
        });
        return;
      }
      const expiresAtISO = validityEval.expiresAtISO;
      const validitySummary = formatValiditySummary(validityConfig, expiresAtISO, dateConfig);
      const formattedIssueDate = formatIsoDateWithConfig(effectiveIssueDate, dateConfig);
      const formattedExpirationDate = resolveExpirationVariableDisplay(
        expiresAtISO,
        validityConfig,
        dateConfig,
      );

      if (expectedEntityId) {
        const entityActor = await fetchFirestoreRestDoc(
          'issuingActors',
          expectedEntityId,
          req.rawBearerToken!,
        );
        if (!entityActor || entityActor.status !== 'active') {
          res.status(403).json({
            error:
              'La entidad o institución emisora asignada al servicio no existe o no se encuentra activa en Centro de Firmas y Sellos.',
          });
          return;
        }
      }
      if (expectedAuthorityId) {
        const authorityActor = await fetchFirestoreRestDoc(
          'issuingActors',
          expectedAuthorityId,
          req.rawBearerToken!,
        );
        if (!authorityActor || authorityActor.status !== 'active') {
          res.status(403).json({
            error:
              'La autoridad emisora asignada al servicio no existe o no se encuentra activa en Centro de Firmas y Sellos.',
          });
          return;
        }
      }

      // Verificar unicidad del folio cuando la modalidad utiliza folio
      if (usesFolio && effectiveFolio) {
        const dupCheck = await checkFirestoreDocExists(
          'documentVerifications',
          effectiveFolio,
          req.rawBearerToken!,
        );
        if (dupCheck.error) {
          res.status(502).json({
            error: `No se pudo verificar disponibilidad del folio ${effectiveFolio}: ${dupCheck.error}`,
          });
          return;
        }
        if (dupCheck.exists) {
          res.status(409).json({
            error: `El folio "${effectiveFolio}" ya se encuentra registrado. Genere o utilice un folio distinto.`,
          });
          return;
        }
      }

      // Verificar unicidad del número de documento cuando la modalidad lo utiliza
      if (usesDocNum && effectiveDocumentNumber) {
        const docNumAvail = await verifyDocumentNumberGlobalAvailability({
          documentNumber: effectiveDocumentNumber,
          rawBearerToken: req.rawBearerToken!,
        });
        if (docNumAvail.httpError) {
          res.status(502).json({ error: docNumAvail.httpError });
          return;
        }
        if (!docNumAvail.available) {
          res.status(409).json({
            error:
              docNumAvail.reason ||
              `El número de documento "${effectiveDocumentNumber}" ya se encuentra registrado.`,
          });
          return;
        }
      }

      // Validación viva de firmas y sellos contra Centro de Firmas y Sellos
      for (const sigId of signatureIds) {
        const sig = await fetchFirestoreRestDoc(
          'institutionalSignatures',
          sigId,
          req.rawBearerToken!,
        );
        if (!sig) {
          res.status(400).json({
            error: `La firma gráfica "${sigId}" no existe en el Centro de Firmas y Sellos.`,
          });
          return;
        }
        if (sig.status !== 'active') {
          res.status(403).json({
            error: `La firma "${String(sig.label || sigId)}" tiene estado "${String(sig.status)}" y no puede utilizarse en nuevas emisiones.`,
          });
          return;
        }
        const sigOwnerId = String(sig.ownerActorId || '').trim();
        if (sigOwnerId) {
          const ownerActor = await fetchFirestoreRestDoc(
            'issuingActors',
            sigOwnerId,
            req.rawBearerToken!,
          );
          if (!ownerActor || ownerActor.status !== 'active') {
            res.status(403).json({
              error: `El emisor titular de la firma "${String(sig.label || sigId)}" no se encuentra activo.`,
            });
            return;
          }
          if (expectedAuthorityId && String(sig.ownerActorType || '') === 'authority' && sigOwnerId !== expectedAuthorityId) {
            res.status(403).json({
              error: `La firma personal "${String(sig.label || sigId)}" pertenece a otra autoridad distinta a la configurada en el servicio.`,
            });
            return;
          }
          if (
            (expectedAuthorityId || expectedEntityId) &&
            sigOwnerId !== expectedAuthorityId &&
            sigOwnerId !== expectedEntityId
          ) {
            res.status(403).json({
              error: `La firma "${String(sig.label || sigId)}" no corresponde a la autoridad o entidad emisora configurada.`,
            });
            return;
          }
        }
        const dateCheck = isResourceWithinValidityDates(sig.validFrom, sig.validUntil);
        if (!dateCheck.valid) {
          res.status(403).json({
            error: `Firma "${String(sig.label || sigId)}": ${dateCheck.reason}`,
          });
          return;
        }
        const sigAllowedCats = Array.isArray(sig.allowedDocumentCategories)
          ? sig.allowedDocumentCategories.map((c) => String(c))
          : [];
        if (
          sigAllowedCats.length > 0 &&
          !serviceCategories.some((cat) => sigAllowedCats.includes(cat))
        ) {
          res.status(403).json({
            error: `La firma "${String(sig.label || sigId)}" está restringida y no permite documentos de categoría "${category}".`,
          });
          return;
        }
      }

      for (const sealId of sealIds) {
        const seal = await fetchFirestoreRestDoc(
          'institutionalSeals',
          sealId,
          req.rawBearerToken!,
        );
        if (!seal) {
          res.status(400).json({
            error: `El sello "${sealId}" no existe en el Centro de Firmas y Sellos.`,
          });
          return;
        }
        if (seal.status !== 'active') {
          res.status(403).json({
            error: `El sello "${String(seal.label || sealId)}" tiene estado "${String(seal.status)}" y no puede utilizarse en nuevas emisiones.`,
          });
          return;
        }
        const sealOwnerId = String(seal.ownerActorId || '').trim();
        if (sealOwnerId) {
          const ownerActor = await fetchFirestoreRestDoc(
            'issuingActors',
            sealOwnerId,
            req.rawBearerToken!,
          );
          if (!ownerActor || ownerActor.status !== 'active') {
            res.status(403).json({
              error: `El emisor titular del sello "${String(seal.label || sealId)}" no se encuentra activo.`,
            });
            return;
          }
          if (
            (expectedAuthorityId || expectedEntityId) &&
            sealOwnerId !== expectedEntityId &&
            sealOwnerId !== expectedAuthorityId
          ) {
            res.status(403).json({
              error: `El sello "${String(seal.label || sealId)}" pertenece a otro actor emisor distinto al configurado en el servicio.`,
            });
            return;
          }
        }
        const dateCheck = isResourceWithinValidityDates(seal.validFrom, seal.validUntil);
        if (!dateCheck.valid) {
          res.status(403).json({
            error: `Sello "${String(seal.label || sealId)}": ${dateCheck.reason}`,
          });
          return;
        }
        const sealAllowedCats = Array.isArray(seal.allowedDocumentCategories)
          ? seal.allowedDocumentCategories.map((c) => String(c))
          : [];
        if (
          sealAllowedCats.length > 0 &&
          !serviceCategories.some((cat) => sealAllowedCats.includes(cat))
        ) {
          res.status(403).json({
            error: `El sello "${String(seal.label || sealId)}" está restringido y no permite documentos de categoría "${category}".`,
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
        uid: callerUid,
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
        generatedAt: new Date().toISOString(),
        verifiedByUid: callerUid,
      });
    },
  );

  router.post(
    '/documents/validate-state-transition',
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req: AuthenticatedRequest, res: Response) => {
      const adminAuth = req.adminAuth!;
      const body = (req.body || {}) as Record<string, unknown>;
      const action = body.action === 'reissue' ? 'reissue' : 'annul';
      const serviceId = typeof body.serviceId === 'string' ? body.serviceId.trim() : '';

      if (!adminAuth.isRootAdmin) {
        if (!adminAuth.modules.documents && !adminAuth.modules.documentary_office) {
          res.status(403).json({ error: 'Acceso denegado al módulo Documentación.' });
          return;
        }
        if (action === 'annul' && !adminAuth.granularPermissions.annulDocuments) {
          res.status(403).json({
            error: 'No cuenta con permiso granular para anular o revocar documentos.',
          });
          return;
        }
        if (action === 'reissue' && !adminAuth.granularPermissions.reissueDocuments) {
          res.status(403).json({
            error: 'No cuenta con permiso granular para reexpedir documentos.',
          });
          return;
        }

        if (serviceId) {
          const svc = await fetchFirestoreRestDoc(
            'documentServices',
            serviceId,
            req.rawBearerToken!,
          );
          if (svc) {
            const emissionConfig = (svc.emissionConfig || {}) as Record<string, unknown>;
            const allowedCats =
              action === 'reissue'
                ? emissionConfig.allowedReissuerCategories
                : emissionConfig.allowedAnnullerCategories;
            if (
              Array.isArray(allowedCats) &&
              allowedCats.length > 0 &&
              !allowedCats.includes(adminAuth.adminCategory)
            ) {
              res.status(403).json({
                error: `La configuración del servicio restringe esta acción y excluye a su categoría (${adminAuth.adminCategory}).`,
              });
              return;
            }
          }
        }
      }

      res.json({ ok: true });
    },
  );

  router.post(
    '/documents/generate-integrity',
    verifyBearerToken,
    requireAdminAuthorization(),
    (req: AuthenticatedRequest, res: Response) => {
      const adminAuth = req.adminAuth!;
      if (!adminAuth.modules.documents && !adminAuth.modules.documentary_office) {
        res.status(403).json({
          error:
            'Acceso denegado. Se requiere autorización en el módulo Documentación o Centro de Firmas y Sellos.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const folio = typeof body.folio === 'string' ? body.folio.trim() : '';
      const documentNumber =
        typeof body.documentNumber === 'string' ? body.documentNumber.trim() : '';
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const category = typeof body.category === 'string' ? body.category.trim() : '';
      const issuingAuthority =
        typeof body.issuingAuthority === 'string' ? body.issuingAuthority.trim() : '';
      const issueDate = typeof body.issueDate === 'string' ? body.issueDate.trim() : '';
      const expiresAtISO =
        typeof body.expiresAtISO === 'string' ? body.expiresAtISO.trim() : '';

      if ((!folio && !documentNumber) || !title || !category || !issuingAuthority || !issueDate) {
        res.status(400).json({
          error: 'Faltan campos obligatorios para generar la huella de verificación documental.',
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
        uid: req.authUser!.uid,
      });

      res.json({
        folio: folio.slice(0, 64),
        documentNumber: documentNumber.slice(0, 64),
        sha256Checksum: integrity.sha256Checksum,
        verificationCode: integrity.verificationCode,
        generatedAt: new Date().toISOString(),
        verifiedByUid: req.authUser!.uid,
      });
    },
  );

  const handleCheckIdentifierAvailability = async (req: AuthenticatedRequest, res: Response) => {
    const adminAuth = req.adminAuth!;
    if (
      !adminAuth.modules.documents &&
      !adminAuth.modules.documentary_office &&
      !adminAuth.modules.laws
    ) {
      res.status(403).json({
        error: 'Acceso denegado. Se requiere autorización en Oficina Documental o Documentos Institucionales.',
      });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const folio = typeof body.folio === 'string' ? body.folio.trim() : '';
    const documentNumber =
      typeof body.documentNumber === 'string' ? body.documentNumber.trim() : '';
    const excludeDocId =
      typeof body.excludeDocId === 'string' ? body.excludeDocId.trim() : '';

    if (documentNumber && !folio) {
      const avail = await verifyDocumentNumberGlobalAvailability({
        documentNumber,
        rawBearerToken: req.rawBearerToken!,
        excludeDocId,
      });
      if (avail.httpError) {
        res.status(502).json({ error: avail.httpError });
        return;
      }
      res.json({ available: avail.available, reason: avail.reason });
      return;
    }

    if (folio && documentNumber) {
      const [folioAvail, docNumAvail] = await Promise.all([
        verifyFolioGlobalAvailability({
          folio,
          rawBearerToken: req.rawBearerToken!,
          excludeDocId,
        }),
        verifyDocumentNumberGlobalAvailability({
          documentNumber,
          rawBearerToken: req.rawBearerToken!,
          excludeDocId,
        }),
      ]);
      if (folioAvail.httpError || docNumAvail.httpError) {
        res.status(502).json({ error: folioAvail.httpError || docNumAvail.httpError });
        return;
      }
      const available = folioAvail.available && docNumAvail.available;
      const reason = !folioAvail.available
        ? folioAvail.reason
        : !docNumAvail.available
          ? docNumAvail.reason
          : undefined;
      res.json({ available, reason });
      return;
    }

    const avail = await verifyFolioGlobalAvailability({
      folio,
      rawBearerToken: req.rawBearerToken!,
      excludeDocId,
    });
    if (avail.httpError) {
      res.status(502).json({ error: avail.httpError });
      return;
    }
    res.json({ available: avail.available, reason: avail.reason });
  };

  router.post(
    '/documents/check-folio-availability',
    verifyBearerToken,
    requireAdminAuthorization(),
    handleCheckIdentifierAvailability,
  );

  router.post(
    '/documents/check-identifier-availability',
    verifyBearerToken,
    requireAdminAuthorization(),
    handleCheckIdentifierAvailability,
  );

  router.post(
    '/documents/validate-downloadable-issuance',
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req: AuthenticatedRequest, res: Response) => {
      const adminAuth = req.adminAuth!;
      const callerUid = req.authUser!.uid;

      if (!adminAuth.isRootAdmin) {
        if (!adminAuth.modules.documents) {
          res.status(403).json({
            error: 'Acceso denegado. Se requiere acceso al módulo Documentación.',
          });
          return;
        }
        if (
          !adminAuth.granularPermissions.manageDocumentServices &&
          !adminAuth.granularPermissions.issueManualDocuments
        ) {
          res.status(403).json({
            error:
              'Su cuenta no dispone de permiso granular para emitir documentos institucionales descargables.',
          });
          return;
        }
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const docId = typeof body.docId === 'string' ? body.docId.trim() : '';
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const folio = typeof body.folio === 'string' ? body.folio.trim() : '';
      const sourceMode = body.sourceMode === 'upload' ? 'upload' : 'design';
      const targetPageKey =
        typeof body.targetPageKey === 'string' ? body.targetPageKey.trim() : '';
      const categories = Array.isArray(body.categories)
        ? body.categories.filter((c): c is string => typeof c === 'string' && c.trim().length > 0)
        : [];
      const issuerEntityId =
        typeof body.issuerEntityId === 'string' ? body.issuerEntityId.trim() : '';
      const issuerAuthorityId =
        typeof body.issuerAuthorityId === 'string' ? body.issuerAuthorityId.trim() : '';
      const replacesDocumentId =
        typeof body.replacesDocumentId === 'string'
          ? body.replacesDocumentId.trim()
          : '';
      const signatureIds = Array.isArray(body.signatureIds)
        ? body.signatureIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [];
      const sealIds = Array.isArray(body.sealIds)
        ? body.sealIds.filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
        : [];
      const templateSerialized =
        typeof body.templateSerialized === 'string' ? body.templateSerialized : '';

      if (title.length < 3 || title.length > 200) {
        res.status(400).json({
          error: 'El nombre del documento debe tener entre 3 y 200 caracteres.',
        });
        return;
      }

      if (!/^[a-zA-Z0-9_-]{3,64}$/.test(folio)) {
        res.status(400).json({
          error:
            'El folio manual es obligatorio y debe contener entre 3 y 64 caracteres (letras, números, guiones y guion bajo).',
        });
        return;
      }

      if (!targetPageKey) {
        res.status(400).json({
          error: 'Debe seleccionar una página pública de destino válida.',
        });
        return;
      }

      if (categories.length === 0) {
        res.status(400).json({
          error: 'Debe asignar al menos una categoría documental oficial.',
        });
        return;
      }

      if (!issuerEntityId || !issuerAuthorityId) {
        res.status(400).json({
          error:
            'Debe seleccionar una entidad emisora y una autoridad emisora activas de Centro de Firmas y Sellos.',
        });
        return;
      }

      if (sourceMode === 'design') {
        if (templateSerialized.includes('{{firma_digital}}')) {
          res.status(400).json({
            error:
              'La plantilla utiliza la variable prohibida {{firma_digital}}. Use {{firma_autoridad_emisora}}.',
          });
          return;
        }
        if (
          templateSerialized.includes('{{destinatario}}') ||
          /\{\{campo_[a-zA-Z0-9_]+\}\}/.test(templateSerialized)
        ) {
          res.status(400).json({
            error:
              'Los documentos descargables no pueden contener variables de destinatario o de formularios ({{destinatario}}, {{campo_*}}).',
          });
          return;
        }
      }

      const [entityActor, authorityActor] = await Promise.all([
        fetchFirestoreRestDoc('issuingActors', issuerEntityId, req.rawBearerToken!),
        fetchFirestoreRestDoc('issuingActors', issuerAuthorityId, req.rawBearerToken!),
      ]);

      if (!entityActor || entityActor.status !== 'active') {
        res.status(403).json({
          error:
            'La entidad emisora seleccionada no existe o no se encuentra activa en Centro de Firmas y Sellos.',
        });
        return;
      }

      if (!authorityActor || authorityActor.status !== 'active') {
        res.status(403).json({
          error:
            'La autoridad emisora seleccionada no existe o no se encuentra activa en Centro de Firmas y Sellos.',
        });
        return;
      }

      const verifCheck = await checkFirestoreDocExists(
        'documentVerifications',
        folio,
        req.rawBearerToken!,
      );
      if (verifCheck.error) {
        res.status(502).json({
          error: `No se pudo validar unicidad del folio ${folio}: ${verifCheck.error}`,
        });
        return;
      }
      if (verifCheck.exists) {
        res.status(409).json({
          error: `El folio "${folio}" ya existe en el registro oficial de verificación. Asigne un folio único.`,
        });
        return;
      }

      const dlDocsCheck = await runFirestoreEqualityQuery(
        'downloadableDocuments',
        'folio',
        folio,
        req.rawBearerToken!,
        2,
      );
      if (!dlDocsCheck.error && dlDocsCheck.count > 0) {
        let sameDraftOnly = false;
        if (docId && dlDocsCheck.count === 1) {
          const ownDoc = await fetchFirestoreRestDoc(
            'downloadableDocuments',
            docId,
            req.rawBearerToken!,
          );
          if (ownDoc && ownDoc.folio === folio && ownDoc.status === 'draft') {
            sameDraftOnly = true;
          }
        }
        if (!sameDraftOnly) {
          res.status(409).json({
            error: `El folio "${folio}" ya está en uso por otro documento descargable.`,
          });
          return;
        }
      }

      let normalizedCats = [...categories];
      if (normalizedCats.includes('religious') && !normalizedCats.includes('clergy')) {
        normalizedCats.push('clergy');
      }
      if (normalizedCats.includes('clergy') && !normalizedCats.includes('religious')) {
        normalizedCats.push('religious');
      }

      if (sourceMode === 'design') {
        for (const sigId of signatureIds) {
          const sig = await fetchFirestoreRestDoc(
            'institutionalSignatures',
            sigId,
            req.rawBearerToken!,
          );
          if (!sig || sig.status !== 'active') {
            res.status(403).json({
              error: `La firma gráfica "${sigId}" no existe o no se encuentra activa.`,
            });
            return;
          }
          const sigOwnerId = String(sig.ownerActorId || '').trim();
          if (sigOwnerId) {
            const ownerActor = await fetchFirestoreRestDoc(
              'issuingActors',
              sigOwnerId,
              req.rawBearerToken!,
            );
            if (!ownerActor || ownerActor.status !== 'active') {
              res.status(403).json({
                error: `El titular de la firma "${String(sig.label || sigId)}" no se encuentra activo.`,
              });
              return;
            }
            if (String(sig.ownerActorType || '') === 'authority' && sigOwnerId !== issuerAuthorityId) {
              res.status(403).json({
                error: `La firma personal "${String(sig.label || sigId)}" no pertenece a la autoridad emisora seleccionada.`,
              });
              return;
            }
            if (sigOwnerId !== issuerAuthorityId && sigOwnerId !== issuerEntityId) {
              res.status(403).json({
                error: `La firma "${String(sig.label || sigId)}" no corresponde al emisor configurado.`,
              });
              return;
            }
          }
          const dateCheck = isResourceWithinValidityDates(sig.validFrom, sig.validUntil);
          if (!dateCheck.valid) {
            res.status(403).json({
              error: `Firma "${String(sig.label || sigId)}": ${dateCheck.reason}`,
            });
            return;
          }
          const sigAllowedCats = Array.isArray(sig.allowedDocumentCategories)
            ? sig.allowedDocumentCategories.map((c) => String(c))
            : [];
          if (
            sigAllowedCats.length > 0 &&
            !normalizedCats.some((cat) => sigAllowedCats.includes(cat))
          ) {
            res.status(403).json({
              error: `La firma "${String(sig.label || sigId)}" no está habilitada para las categorías seleccionadas.`,
            });
            return;
          }
        }

        for (const sealId of sealIds) {
          const seal = await fetchFirestoreRestDoc(
            'institutionalSeals',
            sealId,
            req.rawBearerToken!,
          );
          if (!seal || seal.status !== 'active') {
            res.status(403).json({
              error: `El sello "${sealId}" no existe o no se encuentra activo.`,
            });
            return;
          }
          const sealOwnerId = String(seal.ownerActorId || '').trim();
          if (sealOwnerId) {
            const ownerActor = await fetchFirestoreRestDoc(
              'issuingActors',
              sealOwnerId,
              req.rawBearerToken!,
            );
            if (!ownerActor || ownerActor.status !== 'active') {
              res.status(403).json({
                error: `El emisor titular del sello "${String(seal.label || sealId)}" no se encuentra activo.`,
              });
              return;
            }
            if (sealOwnerId !== issuerEntityId && sealOwnerId !== issuerAuthorityId) {
              res.status(403).json({
                error: `El sello "${String(seal.label || sealId)}" pertenece a otro actor distinto a la entidad o autoridad emisora elegida.`,
              });
              return;
            }
          }
          const dateCheck = isResourceWithinValidityDates(seal.validFrom, seal.validUntil);
          if (!dateCheck.valid) {
            res.status(403).json({
              error: `Sello "${String(seal.label || sealId)}": ${dateCheck.reason}`,
            });
            return;
          }
          const sealAllowedCats = Array.isArray(seal.allowedDocumentCategories)
            ? seal.allowedDocumentCategories.map((c) => String(c))
            : [];
          if (
            sealAllowedCats.length > 0 &&
            !normalizedCats.some((cat) => sealAllowedCats.includes(cat))
          ) {
            res.status(403).json({
              error: `El sello "${String(seal.label || sealId)}" no está habilitado para las categorías seleccionadas.`,
            });
            return;
          }
        }
      }

      let replacesFolio = '';
      if (replacesDocumentId) {
        const prevDoc = await fetchFirestoreRestDoc(
          'downloadableDocuments',
          replacesDocumentId,
          req.rawBearerToken!,
        );
        if (!prevDoc) {
          res.status(404).json({
            error: 'El documento previo indicado para sustitución no existe.',
          });
          return;
        }
        if (prevDoc.status !== 'active') {
          res.status(409).json({
            error: `Solo puede sustituirse un documento vigente (estado actual: "${String(prevDoc.status)}").`,
          });
          return;
        }
        replacesFolio = typeof prevDoc.folio === 'string' ? prevDoc.folio : '';
        if (replacesFolio === folio) {
          res.status(409).json({
            error:
              'La nueva versión sustituta debe contar con un folio nuevo distinto al de la versión anterior.',
          });
          return;
        }
      }

      const issuedAtISO = new Date().toISOString();
      const serverIssueDate = issuedAtISO.slice(0, 10);
      const authorityLabel =
        String(authorityActor.holderName || authorityActor.name || '').trim() ||
        String(entityActor.name || 'Autoridad Emisora');

      const integrity = buildIntegrityTuple({
        folio,
        title,
        category: categories[0],
        issuingAuthority: authorityLabel,
        issueDate: serverIssueDate,
        uid: callerUid,
      });

      res.json({
        ok: true,
        folio,
        issueDate: serverIssueDate,
        issuedAtISO,
        sha256Checksum: integrity.sha256Checksum,
        verificationCode: integrity.verificationCode,
        replacesFolio,
        entityName: String(entityActor.name || ''),
        authorityName: String(authorityActor.holderName || authorityActor.name || ''),
        authorityTitle: String(authorityActor.officialTitle || authorityActor.name || ''),
        operatorName:
          adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || '',
        operatorEmail: adminAuth.operatorEmail || req.authUser?.email || '',
      });
    },
  );

  router.post(
    '/documents/validate-url',
    verifyBearerToken,
    (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const url = typeof body.url === 'string' ? body.url : '';
      const result = validateSafeExternalUrl(url);
      if (!result.valid) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    },
  );

  const CANONICAL_PAGE_KEYS = new Set([
    'inicio',
    'ciudadania',
    'nobleza',
    'clero',
    'gobierno',
    'convocatorias-politicas',
    'leyes',
    'fuerzas-ducanes',
    'periodico',
    'informacion-institucional',
    'verificar',
  ]);
  const CANONICAL_SUBPAGES: Record<string, Set<string>> = {
    gobierno: new Set(['', 'estructura', 'directorio', 'informacion']),
  };
  const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

  function validatePageOrExternalUrl(raw: unknown): { valid: boolean; reason?: string } {
    if (typeof raw !== 'string') return { valid: true };
    const trimmed = raw.trim();
    if (!trimmed) return { valid: true };
    if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
      return trimmed.length <= 512
        ? { valid: true }
        : { valid: false, reason: 'La ruta interna supera la longitud permitida.' };
    }
    return validateSafeExternalUrl(trimmed);
  }

  router.post(
    '/settings/validate-design',
    verifyBearerToken,
    requireAdminAuthorization('settings'),
    (req: AuthenticatedRequest, res: Response) => {
      const adminAuth = req.adminAuth!;
      if (adminAuth.adminCategory !== 'master_admin') {
        res.status(403).json({
          error: 'Solo el Administrador Maestro puede modificar el Diseño Institucional.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const urlsToCheck: [string, unknown][] = [
        ['Constitución (PDF)', body.constitutionUrl],
        ['Escudo Oficial', body.coatOfArmsUrl],
        ['Logotipo Institucional', body.logoUrl],
        ['Bandera Oficial', body.flagUrl],
      ];

      for (const [label, rawUrl] of urlsToCheck) {
        if (typeof rawUrl === 'string' && rawUrl.trim()) {
          const check = validateSafeExternalUrl(rawUrl);
          if (!check.valid) {
            res.status(400).json({ error: `${label}: ${check.reason}` });
            return;
          }
        }
      }

      const sharedAssets = Array.isArray(body.sharedAssets) ? body.sharedAssets : [];
      if (sharedAssets.length > 24) {
        res.status(400).json({ error: 'Se excede el límite de 24 recursos gráficos compartidos.' });
        return;
      }
      for (const asset of sharedAssets) {
        if (asset && typeof asset === 'object') {
          const urlCheck = validateSafeExternalUrl(
            typeof (asset as Record<string, unknown>).url === 'string'
              ? String((asset as Record<string, unknown>).url)
              : '',
          );
          if (!urlCheck.valid) {
            res.status(400).json({ error: `Recurso gráfico compartido inválido: ${urlCheck.reason}` });
            return;
          }
        }
      }

      const themeColors =
        body.themeColors && typeof body.themeColors === 'object'
          ? (body.themeColors as Record<string, unknown>)
          : {};
      for (const [tokenKey, tokenVal] of Object.entries(themeColors)) {
        if (typeof tokenVal !== 'string' || !HEX_COLOR_RE.test(tokenVal.trim())) {
          res.status(400).json({
            error: `Color institucional inválido en "${tokenKey}". Debe usar formato hexadecimal (#RRGGBB).`,
          });
          return;
        }
      }

      const fourPowers = Array.isArray(body.fourPowers) ? body.fourPowers : [];
      if (fourPowers.length > 4) {
        res.status(400).json({ error: 'Los Cuatro Poderes constitucionales no pueden exceder 4 órganos.' });
        return;
      }

      res.json({
        ok: true,
        validatedAtISO: new Date().toISOString(),
        operatorName:
          adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || '',
      });
    },
  );

  router.post(
    '/settings/validate-page',
    verifyBearerToken,
    requireAdminAuthorization('settings'),
    (req: AuthenticatedRequest, res: Response) => {
      const adminAuth = req.adminAuth!;
      if (adminAuth.adminCategory !== 'master_admin') {
        res.status(403).json({
          error: 'Solo el Administrador Maestro puede editar o publicar páginas del portal.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const pageKey = typeof body.pageKey === 'string' ? body.pageKey.trim() : '';
      const subpageKey = typeof body.subpageKey === 'string' ? body.subpageKey.trim() : '';
      const action = typeof body.action === 'string' ? body.action.trim() : 'save_draft';

      if (!CANONICAL_PAGE_KEYS.has(pageKey)) {
        res.status(400).json({
          error: `La página "${pageKey}" no pertenece al catálogo real de navegación del portal.`,
        });
        return;
      }

      const allowedSubs = CANONICAL_SUBPAGES[pageKey] || new Set(['']);
      if (!allowedSubs.has(subpageKey)) {
        res.status(400).json({
          error: `La subpágina "${subpageKey}" no corresponde a "${pageKey}".`,
        });
        return;
      }

      if (action === 'delete_section') {
        const targetSection =
          body.section && typeof body.section === 'object'
            ? (body.section as Record<string, unknown>)
            : null;
        if (targetSection?.isProtected === true) {
          res.status(409).json({
            error:
              typeof targetSection.dependencyNote === 'string' && targetSection.dependencyNote
                ? `Sección protegida por dependencia institucional: ${targetSection.dependencyNote} Puede ocultarla temporalmente sin eliminar su estructura.`
                : 'Esta sección está protegida por dependencias institucionales del portal; oculte su visibilidad en lugar de eliminarla.',
          });
          return;
        }
        res.json({ ok: true, canDelete: true });
        return;
      }

      const headerConfig =
        body.headerConfig && typeof body.headerConfig === 'object'
          ? (body.headerConfig as Record<string, unknown>)
          : {};
      const headerImgCheck = validateSafeExternalUrl(
        typeof headerConfig.coverImageUrl === 'string' ? headerConfig.coverImageUrl : '',
      );
      if (!headerImgCheck.valid) {
        res.status(400).json({ error: `Imagen de portada inválida: ${headerImgCheck.reason}` });
        return;
      }

      const sections = Array.isArray(body.sections) ? body.sections : [];
      if (sections.length > 40) {
        res.status(400).json({ error: 'Una página no puede superar 40 secciones configuradas.' });
        return;
      }

      for (let i = 0; i < sections.length; i += 1) {
        const sec = sections[i] as Record<string, unknown>;
        if (!sec || typeof sec !== 'object') {
          res.status(400).json({ error: `La sección #${i + 1} tiene formato inválido.` });
          return;
        }
        const imgCheck = validateSafeExternalUrl(
          typeof sec.imageUrl === 'string' ? sec.imageUrl : '',
        );
        if (!imgCheck.valid) {
          res.status(400).json({
            error: `Sección "${String(sec.title || i + 1)}": ${imgCheck.reason}`,
          });
          return;
        }
        const links = Array.isArray(sec.links) ? sec.links : [];
        for (const lnk of links) {
          if (lnk && typeof lnk === 'object') {
            const urlCheck = validatePageOrExternalUrl((lnk as Record<string, unknown>).url);
            if (!urlCheck.valid) {
              res.status(400).json({
                error: `Enlace en sección "${String(sec.title || i + 1)}": ${urlCheck.reason}`,
              });
              return;
            }
          }
        }
        const items = Array.isArray(sec.items) ? sec.items : [];
        for (const item of items) {
          if (item && typeof item === 'object') {
            const itemObj = item as Record<string, unknown>;
            const itemImg = validateSafeExternalUrl(
              typeof itemObj.imageUrl === 'string' ? itemObj.imageUrl : '',
            );
            if (!itemImg.valid) {
              res.status(400).json({ error: `Imagen de elemento inválida: ${itemImg.reason}` });
              return;
            }
            const itemUrl = validatePageOrExternalUrl(itemObj.linkUrl);
            if (!itemUrl.valid) {
              res.status(400).json({ error: `Enlace de elemento inválido: ${itemUrl.reason}` });
              return;
            }
          }
        }
      }

      res.json({
        ok: true,
        validatedAtISO: new Date().toISOString(),
        operatorName:
          adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || '',
      });
    },
  );

  // ============================================================================
  // MÓDULO ESTADOS INSTITUCIONALES — Validación de catálogo, asignaciones y automatización
  // ============================================================================

  const VALID_STATUS_CATEGORIES = new Set([
    'citizenship',
    'nobility',
    'clergy',
    'military',
    'government',
    'sanction',
  ]);

  const VALID_MEMBER_SECTION_KEYS = new Set<InstitutionalMemberSectionKey>([
    'political',
    'diplomatic',
    'military',
    'noble',
    'religious',
    'royal',
  ]);

  const VALID_ACCOUNT_CATEGORIES = new Set<AccountCategory>([
    'registered_user',
    'citizenship_applicant',
    'approved_citizen',
    'restricted',
    'suspended',
    'institutional_member',
  ]);

  router.post(
    '/statuses/validate-definition',
    verifyBearerToken,
    requireAdminAuthorization('statuses'),
    async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const statusId = typeof body.statusId === 'string' ? body.statusId.trim() : '';
      const rawCode = typeof body.code === 'string' ? body.code : '';
      const normalizedCode = normalizeStatusCode(rawCode);
      const name = typeof body.name === 'string' ? body.name.trim().slice(0, 120) : '';
      const category = typeof body.category === 'string' ? body.category.trim() : '';
      const assignmentMode =
        body.assignmentMode === 'manual' ||
        body.assignmentMode === 'automatic' ||
        body.assignmentMode === 'both'
          ? body.assignmentMode
          : 'manual';
      const validityMode =
        body.validityMode === 'fixed_term' ? 'fixed_term' : 'indefinite';
      const defaultValidityDays = Number(body.defaultValidityDays || 0);

      if (!isValidStatusCode(normalizedCode)) {
        res.status(400).json({
          error:
            'La clave o código debe tener entre 2 y 40 caracteres alfanuméricos válidos (ej. SEN_TITULAR).',
        });
        return;
      }
      if (name.length < 2) {
        res.status(400).json({ error: 'El título de la condición/estado es obligatorio.' });
        return;
      }
      if (!VALID_STATUS_CATEGORIES.has(category)) {
        res.status(400).json({ error: 'Categoría institucional inválida.' });
        return;
      }
      if (
        validityMode === 'fixed_term' &&
        (!Number.isFinite(defaultValidityDays) ||
          defaultValidityDays < 1 ||
          defaultValidityDays > 36500)
      ) {
        res.status(400).json({
          error: 'Para vigencia por plazo debe indicar entre 1 y 36,500 días.',
        });
        return;
      }

      const rawSections = Array.isArray(body.grantsInstitutionalSections)
        ? body.grantsInstitutionalSections
        : [];
      const sanitizedSections = Array.from(
        new Set(
          rawSections.filter(
            (s): s is InstitutionalMemberSectionKey =>
              typeof s === 'string' &&
              VALID_MEMBER_SECTION_KEYS.has(s as InstitutionalMemberSectionKey),
          ),
        ),
      );

      const rawAccessCond =
        body.accessConditions && typeof body.accessConditions === 'object'
          ? (body.accessConditions as Record<string, unknown>)
          : {};
      const allowedCats = Array.isArray(rawAccessCond.allowedAccountCategories)
        ? rawAccessCond.allowedAccountCategories.filter(
            (c): c is AccountCategory =>
              typeof c === 'string' && VALID_ACCOUNT_CATEGORIES.has(c as AccountCategory),
          )
        : [];
      const requiredExistingStatusIds = Array.isArray(rawAccessCond.requiredExistingStatusIds)
        ? rawAccessCond.requiredExistingStatusIds
            .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
            .filter((id) => id !== statusId)
            .slice(0, 10)
        : [];

      const rawAutoRule =
        body.automaticRule && typeof body.automaticRule === 'object'
          ? (body.automaticRule as Record<string, unknown>)
          : null;
      const autoEnabled =
        (assignmentMode === 'automatic' || assignmentMode === 'both') &&
        Boolean(rawAutoRule?.enabled !== false);

      let validatedServiceName = '';
      if (autoEnabled && rawAutoRule) {
        const eventType =
          typeof rawAutoRule.eventType === 'string' ? rawAutoRule.eventType.trim() : '';
        if (
          !['document_issued', 'application_approved', 'citizenship_approved'].includes(
            eventType,
          )
        ) {
          res.status(400).json({
            error:
              'El evento automático debe corresponder a un evento real del portal (emisión concluida de documento, aprobación de solicitud o ciudadanía aprobada).',
          });
          return;
        }
        if (eventType === 'document_issued') {
          const serviceId =
            typeof rawAutoRule.serviceId === 'string' ? rawAutoRule.serviceId.trim() : '';
          if (!serviceId) {
            res.status(400).json({
              error:
                'Para asignación automática por emisión de documento debe seleccionar un servicio documental real del módulo Documentación.',
            });
            return;
          }
          const svcDoc = await fetchFirestoreRestDoc(
            'documentServices',
            serviceId,
            req.rawBearerToken!,
          );
          if (!svcDoc) {
            res.status(404).json({
              error:
                'El servicio documental seleccionado para la regla automática no existe en Documentación.',
            });
            return;
          }
          validatedServiceName =
            typeof svcDoc.name === 'string' ? svcDoc.name : serviceId;
        }
      }

      // Verificación estricta de unicidad de clave/código en catálogo
      const allStatusesRes = await listCollectionDocsViaRest(
        'institutionalStatuses',
        req.rawBearerToken!,
        200,
      );
      if (!allStatusesRes.ok) {
        res.status(502).json({
          error:
            'No fue posible validar la unicidad de la clave en el catálogo de Estados Institucionales.',
        });
        return;
      }

      const duplicate = allStatusesRes.docs.find((docItem) => {
        const existingCode =
          typeof docItem.code === 'string' ? normalizeStatusCode(docItem.code) : '';
        const existingId = typeof docItem.statusId === 'string' ? docItem.statusId : '';
        return existingCode === normalizedCode && existingId !== statusId;
      });
      if (duplicate) {
        res.status(409).json({
          error: `Ya existe una condición o estado registrado con la clave "${normalizedCode}". Utilice una clave única.`,
        });
        return;
      }

      const operatorName =
        req.adminAuth?.operatorName ||
        req.adminAuth?.displayName ||
        req.authUser?.email ||
        'Administrador';

      res.json({
        ok: true,
        normalizedCode,
        sanitizedSections,
        allowedAccountCategories: allowedCats,
        requiredExistingStatusIds,
        validatedServiceName,
        operatorName,
        validatedAtISO: new Date().toISOString(),
      });
    },
  );

  router.post(
    '/statuses/validate-delete',
    verifyBearerToken,
    requireAdminAuthorization('statuses'),
    async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const statusId = typeof body.statusId === 'string' ? body.statusId.trim() : '';
      if (!statusId || !/^[a-zA-Z0-9_-]{1,128}$/.test(statusId)) {
        res.status(400).json({ error: 'Identificador de estado inválido.' });
        return;
      }

      const statusDoc = await fetchFirestoreRestDoc(
        'institutionalStatuses',
        statusId,
        req.rawBearerToken!,
      );
      if (!statusDoc) {
        res.status(404).json({ error: 'El estado institucional no existe.' });
        return;
      }

      const reasons: string[] = [];
      if (statusDoc.isActive === true) {
        reasons.push('la condición se encuentra activa (inhabilítela primero antes de intentar eliminar)');
      }

      const [
        asgQuery,
        primaryUsersQuery,
        arrayUsersQuery,
        citizensQuery,
        servicesQuery,
      ] = await Promise.all([
        runFirestoreQueryDocs(
          'institutionalStatusAssignments',
          'statusId',
          'EQUAL',
          statusId,
          req.rawBearerToken!,
          1,
        ),
        runFirestoreQueryDocs(
          'users',
          'institutionalStatusId',
          'EQUAL',
          statusId,
          req.rawBearerToken!,
          1,
        ),
        runFirestoreQueryDocs(
          'users',
          'institutionalStatusIds',
          'ARRAY_CONTAINS',
          statusId,
          req.rawBearerToken!,
          1,
        ),
        runFirestoreQueryDocs(
          'citizens',
          'institutionalStatusId',
          'EQUAL',
          statusId,
          req.rawBearerToken!,
          1,
        ),
        runFirestoreQueryDocs(
          'documentServices',
          'requiredStatusIds',
          'ARRAY_CONTAINS',
          statusId,
          req.rawBearerToken!,
          1,
        ),
      ]);

      if (
        [asgQuery, primaryUsersQuery, arrayUsersQuery, citizensQuery, servicesQuery].some(
          (q) => Boolean(q.error),
        )
      ) {
        res.status(502).json({
          error:
            'No fue posible completar la verificación de dependencias en Firestore antes de eliminar.',
        });
        return;
      }

      if (asgQuery.count > 0) {
        reasons.push('posee historial o asignaciones registradas en cuentas de usuario');
      }
      if (primaryUsersQuery.count > 0 || arrayUsersQuery.count > 0) {
        reasons.push('está asignado actualmente a una o más cuentas de usuario');
      }
      if (citizensQuery.count > 0) {
        reasons.push('figura referenciado en expedientes del registro ciudadano');
      }
      if (servicesQuery.count > 0) {
        reasons.push('está configurado como requisito en servicios de la Oficina Documental');
      }

      res.json({
        ok: true,
        canDelete: reasons.length === 0,
        reasons,
      });
    },
  );

  router.post(
    '/statuses/validate-manual-assignment',
    verifyBearerToken,
    requireAdminAuthorization('statuses'),
    async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const targetUid = typeof body.targetUid === 'string' ? body.targetUid.trim() : '';
      const statusId = typeof body.statusId === 'string' ? body.statusId.trim() : '';
      const validFromRaw =
        typeof body.validFromISO === 'string' && body.validFromISO.trim()
          ? body.validFromISO.trim().slice(0, 10)
          : new Date().toISOString().slice(0, 10);
      const customValidUntilRaw =
        typeof body.validUntilISO === 'string' ? body.validUntilISO.trim().slice(0, 10) : '';

      if (!targetUid || !statusId) {
        res.status(400).json({
          error: 'Debe seleccionar una cuenta objetivo y una condición institucional válida.',
        });
        return;
      }

      const [statusRaw, userRaw, userAsgRes, allStatusesRes] = await Promise.all([
        fetchFirestoreRestDoc('institutionalStatuses', statusId, req.rawBearerToken!),
        fetchFirestoreRestDoc('users', targetUid, req.rawBearerToken!),
        runFirestoreQueryDocs(
          'institutionalStatusAssignments',
          'uid',
          'EQUAL',
          targetUid,
          req.rawBearerToken!,
          200,
        ),
        listCollectionDocsViaRest('institutionalStatuses', req.rawBearerToken!, 200),
      ]);

      if (!statusRaw) {
        res.status(404).json({ error: 'La condición institucional seleccionada no existe.' });
        return;
      }
      if (!userRaw) {
        res.status(404).json({ error: 'La cuenta de usuario seleccionada no existe.' });
        return;
      }
      if (userAsgRes.error || !allStatusesRes.ok) {
        res.status(502).json({
          error: 'No fue posible verificar las condiciones y asignaciones vigentes de la cuenta.',
        });
        return;
      }

      const statusDef = statusRaw as unknown as InstitutionalStatusRecord;
      const account = userRaw as unknown as UserAccountRecord;
      const allStatuses = allStatusesRes.docs as unknown as InstitutionalStatusRecord[];
      const userAssignments = userAsgRes.docs as unknown as StatusAssignmentRecord[];

      if (statusDef.isActive !== true) {
        res.status(409).json({
          error: 'No se puede otorgar una condición inhabilitada.',
        });
        return;
      }
      const mode = statusDef.assignmentMode || 'manual';
      if (mode === 'automatic') {
        res.status(409).json({
          error:
            'Esta condición es exclusivamente de asignación automática y no puede otorgarse manualmente.',
        });
        return;
      }

      const todayISO = new Date().toISOString().slice(0, 10);
      const alreadyActive = userAssignments.some(
        (asg) =>
          asg.statusId === statusId &&
          resolveAssignmentEffectiveLifecycle(asg, todayISO) === 'active',
      );
      if (alreadyActive) {
        res.status(409).json({
          error: 'La cuenta ya posee esta condición institucional vigente.',
        });
        return;
      }

      const activeIdsForUser = Array.from(
        new Set([
          ...userAssignments
            .filter((asg) => {
              const st = allStatuses.find((s) => s.statusId === asg.statusId);
              return (
                resolveAssignmentEffectiveLifecycle(asg, todayISO) === 'active' &&
                (!st || st.isActive)
              );
            })
            .map((a) => a.statusId),
          ...(Array.isArray(account.institutionalStatusIds)
            ? account.institutionalStatusIds
            : []),
          ...(account.institutionalStatusId ? [account.institutionalStatusId] : []),
        ]),
      );

      const eligibility = evaluateStatusAccessConditions(
        statusDef,
        account,
        activeIdsForUser,
      );
      if (!eligibility.eligible) {
        res.status(409).json({
          error: `La cuenta no cumple las condiciones de acceso: ${eligibility.reasons.join(' ')}`,
        });
        return;
      }

      const computedValidUntil =
        customValidUntilRaw ||
        computeValidUntilISO(
          validFromRaw,
          statusDef.validityMode,
          statusDef.defaultValidityDays,
        );

      const operatorName =
        req.adminAuth?.operatorName ||
        req.adminAuth?.displayName ||
        req.authUser?.email ||
        'Administrador';

      res.json({
        ok: true,
        validFromISO: validFromRaw,
        validUntilISO: computedValidUntil,
        operatorName,
        validatedAtISO: new Date().toISOString(),
      });
    },
  );

  router.post(
    '/statuses/evaluate-automatic-trigger',
    verifyBearerToken,
    requireAdminAuthorization(),
    async (req: AuthenticatedRequest, res: Response) => {
      const adminAuth = req.adminAuth!;
      if (
        !adminAuth.isRootAdmin &&
        !adminAuth.modules.documents &&
        !adminAuth.modules.documentary_office &&
        !adminAuth.modules.applications &&
        !adminAuth.modules.statuses
      ) {
        res.status(403).json({
          error: 'Sin autorización administrativa para evaluar reglas automáticas de estado.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const triggerEventType =
        typeof body.triggerEventType === 'string' ? body.triggerEventType.trim() : '';
      const targetUid = typeof body.targetUid === 'string' ? body.targetUid.trim() : '';
      const documentId = typeof body.documentId === 'string' ? body.documentId.trim() : '';
      const serviceId = typeof body.serviceId === 'string' ? body.serviceId.trim() : '';
      const applicationId =
        typeof body.applicationId === 'string' ? body.applicationId.trim() : '';
      const applicationType =
        typeof body.applicationType === 'string' ? body.applicationType.trim() : '';
      let isReissue = body.isReissue === true;

      if (
        ![
          'document_issued',
          'document_annulled',
          'application_approved',
          'citizenship_approved',
        ].includes(triggerEventType)
      ) {
        res.status(400).json({ error: 'Tipo de evento disparador inválido.' });
        return;
      }

      if (!targetUid) {
        res.json({
          ok: true,
          toGrant: [],
          toReverse: [],
          skippedReasons: ['Sin cuenta destinataria asociada.'],
        });
        return;
      }

      let verifiedReferenceId = '';
      let verifiedFolio = '';
      let verifiedServiceId = serviceId;
      let verifiedLinkedApplicationId = applicationId;

      if (triggerEventType === 'document_issued' || triggerEventType === 'document_annulled') {
        if (!documentId) {
          res.status(400).json({ error: 'Falta el documentId del documento origen.' });
          return;
        }
        const docRecord = await fetchFirestoreRestDoc(
          'documents',
          documentId,
          req.rawBearerToken!,
        );
        if (!docRecord) {
          res.status(404).json({ error: 'Documento origen no encontrado en Firestore.' });
          return;
        }
        const docStatus = typeof docRecord.status === 'string' ? docRecord.status : '';
        if (triggerEventType === 'document_issued' && docStatus !== 'active') {
          res.status(409).json({
            error:
              'Protección anti-borrador: solo los documentos emitidos vigentes (active) pueden activar estados automáticos.',
          });
          return;
        }
        if (triggerEventType === 'document_annulled' && docStatus !== 'revoked') {
          res.status(409).json({
            error: 'El documento indicado no figura en estado anulado/revocado.',
          });
          return;
        }
        const docRecipientUid = String(
          docRecord.deliveredToUid || docRecord.ownerUid || '',
        ).trim();
        if (docRecipientUid && docRecipientUid !== targetUid) {
          res.status(403).json({
            error:
              'El titular destinatario no coincide con el documento oficial emitido en Firestore.',
          });
          return;
        }
        verifiedReferenceId = documentId;
        verifiedFolio = typeof docRecord.folio === 'string' ? docRecord.folio : '';
        verifiedServiceId =
          typeof docRecord.serviceId === 'string' ? docRecord.serviceId : serviceId;
        verifiedLinkedApplicationId =
          typeof docRecord.linkedApplicationId === 'string'
            ? docRecord.linkedApplicationId.trim()
            : applicationId;
        if (docRecord.reissuedFromDocumentId) {
          isReissue = true;
        }
      } else {
        if (!applicationId) {
          res.status(400).json({ error: 'Falta el applicationId de la resolución.' });
          return;
        }
        const appRecord = await fetchFirestoreRestDoc(
          'applications',
          applicationId,
          req.rawBearerToken!,
        );
        if (!appRecord || appRecord.status !== 'approved') {
          res.status(409).json({
            error:
              'La solicitud o trámite indicado no se encuentra aprobado oficialmente.',
          });
          return;
        }
        if (
          triggerEventType === 'citizenship_approved' &&
          appRecord.type !== 'citizenship'
        ) {
          res.status(409).json({
            error:
              'El evento de ciudadanía aprobada solo procede sobre solicitudes de ciudadanía aprobadas.',
          });
          return;
        }
        const expectedAppUid = String(
          appRecord.beneficiaryTargetUid || appRecord.applicantUid || '',
        ).trim();
        if (expectedAppUid && expectedAppUid !== targetUid) {
          res.status(403).json({
            error:
              'La cuenta beneficiaria no coincide con el titular de la solicitud aprobada.',
          });
          return;
        }
        verifiedReferenceId = applicationId;
        if (!verifiedServiceId && typeof appRecord.serviceId === 'string') {
          verifiedServiceId = appRecord.serviceId.trim();
        }
      }

      const [allStatusesRes, userRaw, userAsgRes, serviceRaw] = await Promise.all([
        listCollectionDocsViaRest('institutionalStatuses', req.rawBearerToken!, 200),
        fetchFirestoreRestDoc('users', targetUid, req.rawBearerToken!),
        runFirestoreQueryDocs(
          'institutionalStatusAssignments',
          'uid',
          'EQUAL',
          targetUid,
          req.rawBearerToken!,
          200,
        ),
        verifiedServiceId
          ? fetchFirestoreRestDoc(
              'documentServices',
              verifiedServiceId,
              req.rawBearerToken!,
            )
          : Promise.resolve(null),
      ]);

      if (!allStatusesRes.ok || userAsgRes.error) {
        res.status(502).json({
          error:
            'No fue posible consultar el catálogo de estados o las asignaciones del usuario.',
        });
        return;
      }
      if (!userRaw) {
        res.json({
          ok: true,
          toGrant: [],
          toReverse: [],
          skippedReasons: ['La cuenta objetivo aún no existe en /users.'],
        });
        return;
      }

      const allStatuses = allStatusesRes.docs as unknown as InstitutionalStatusRecord[];
      const account = userRaw as unknown as UserAccountRecord;
      const userAssignments = userAsgRes.docs as unknown as StatusAssignmentRecord[];
      const todayISO = new Date().toISOString().slice(0, 10);
      const serviceEffects = serviceRaw
        ? normalizeServiceInstitutionalEffects(
            (serviceRaw.institutionalEffects as Partial<DocumentServiceInstitutionalEffects>) ||
              undefined,
          )
        : null;

      if (triggerEventType === 'document_annulled') {
        const affected = userAssignments.filter(
          (asg) =>
            asg.origin === 'automatic' &&
            asg.triggerReferenceId === verifiedReferenceId &&
            resolveAssignmentEffectiveLifecycle(asg, todayISO) === 'active',
        );
        const toReverse = affected.map((asg) => {
          const stDef = allStatuses.find((s) => s.statusId === asg.statusId);
          const ruleBehavior = resolveEffectiveReversalPolicy(serviceEffects, stDef);
          const hasOtherActiveSource = userAssignments.some(
            (other) =>
              other.assignmentId !== asg.assignmentId &&
              other.statusId === asg.statusId &&
              resolveAssignmentEffectiveLifecycle(other, todayISO) === 'active',
          );
          return {
            assignmentId: asg.assignmentId,
            statusId: asg.statusId,
            statusName: asg.statusNameSnapshot,
            behavior: ruleBehavior,
            hasOtherActiveSource,
          };
        });
        res.json({ ok: true, toGrant: [], toReverse, skippedReasons: [] });
        return;
      }

      const activeIdsForUser = Array.from(
        new Set([
          ...userAssignments
            .filter((asg) => {
              const st = allStatuses.find((s) => s.statusId === asg.statusId);
              return (
                resolveAssignmentEffectiveLifecycle(asg, todayISO) === 'active' &&
                (!st || st.isActive)
              );
            })
            .map((a) => a.statusId),
          ...(Array.isArray(account.institutionalStatusIds)
            ? account.institutionalStatusIds
            : []),
          ...(account.institutionalStatusId ? [account.institutionalStatusId] : []),
        ]),
      );

      const skippedReasons: string[] = [];
      const candidateMap = new Map<
        string,
        {
          status: InstitutionalStatusRecord;
          source: 'status_rule' | 'service_effect';
        }
      >();

      const eventKind = triggerEventType as
        | 'document_issued'
        | 'application_approved'
        | 'citizenship_approved';

      // Fuente 1: Reglas automáticas declaradas en el catálogo de Estados Institucionales
      for (const st of allStatuses) {
        if (
          matchesAutomaticStatusRule(st, {
            eventType: eventKind,
            serviceId: verifiedServiceId,
            applicationType,
          })
        ) {
          candidateMap.set(st.statusId, {
            status: st,
            source: 'status_rule',
          });
        }
      }

      // Fuente 2: Apartado "Efectos institucionales de la aprobación" en Servicios Documentales
      if (serviceRaw && serviceEffects && serviceEffects.mode === 'grant_statuses') {
        const effectStatusIds = serviceEffectMatchesTriggerEvent(
          { institutionalEffects: serviceEffects },
          eventKind,
        );
        if (effectStatusIds.length > 0) {
          let serviceEffectAllowed = true;

          if (isReissue && !serviceEffects.allowOnReissue) {
            serviceEffectAllowed = false;
            skippedReasons.push(
              `Efectos de servicio "${String(serviceRaw.name || verifiedServiceId)}": omitidos por política de no repetir concesiones al reexpedir.`,
            );
          }

          if (
            serviceEffectAllowed &&
            serviceEffects.requiresPriorApproval &&
            eventKind === 'document_issued'
          ) {
            if (!verifiedLinkedApplicationId) {
              serviceEffectAllowed = false;
              skippedReasons.push(
                `Efectos de servicio "${String(serviceRaw.name || verifiedServiceId)}": requiere solicitud aprobada previa.`,
              );
            } else {
              const linkedApp = await fetchFirestoreRestDoc(
                'applications',
                verifiedLinkedApplicationId,
                req.rawBearerToken!,
              );
              if (!linkedApp || linkedApp.status !== 'approved') {
                serviceEffectAllowed = false;
                skippedReasons.push(
                  `Efectos de servicio "${String(serviceRaw.name || verifiedServiceId)}": la solicitud vinculada no figura aprobada.`,
                );
              }
            }
          }

          if (serviceEffectAllowed && !adminAuth.isRootAdmin) {
            const catRestricted =
              serviceEffects.allowedGrantApproverCategories.length > 0 &&
              (adminAuth.adminCategory === 'none' ||
                !serviceEffects.allowedGrantApproverCategories.includes(
                  adminAuth.adminCategory,
                ));
            const uidRestricted =
              serviceEffects.allowedGrantApproverAdminUids.length > 0 &&
              !serviceEffects.allowedGrantApproverAdminUids.includes(
                req.authUser!.uid,
              );
            if (catRestricted || uidRestricted) {
              serviceEffectAllowed = false;
              skippedReasons.push(
                `Efectos de servicio "${String(serviceRaw.name || verifiedServiceId)}": el operador actual no está autorizado para aprobar la concesión de estados configurada.`,
              );
            }
          }

          if (serviceEffectAllowed) {
            for (const effStatusId of effectStatusIds) {
              const stDef = allStatuses.find((s) => s.statusId === effStatusId);
              if (!stDef) {
                skippedReasons.push(
                  `Estado "${effStatusId}" referenciado en el servicio ya no existe en el catálogo.`,
                );
                continue;
              }
              if (!stDef.isActive) {
                skippedReasons.push(
                  `${stDef.name}: la condición está inhabilitada en Estados Institucionales.`,
                );
                continue;
              }
              if (!candidateMap.has(stDef.statusId)) {
                candidateMap.set(stDef.statusId, {
                  status: stDef,
                  source: 'service_effect',
                });
              }
            }
          }
        }
      }

      const toGrant: Array<{
        statusId: string;
        statusCode: string;
        statusName: string;
        grantsSections: InstitutionalMemberSectionKey[];
        grantsCitizenTier: boolean;
        validFromISO: string;
        validUntilISO: string;
        eventDedupeKey: string;
        triggerReferenceId: string;
        triggerDocumentFolio: string;
        triggerServiceId: string;
        triggerSource: 'status_rule' | 'service_effect';
      }> = [];

      for (const { status: st, source } of candidateMap.values()) {
        const dedupeKey = `${targetUid}:${st.statusId}:${eventKind}:${verifiedReferenceId}`;
        const duplicateEvent = userAssignments.some(
          (asg) => asg.eventDedupeKey === dedupeKey,
        );
        if (duplicateEvent) {
          skippedReasons.push(`${st.name}: evento ya procesado previamente.`);
          continue;
        }

        // Protección anti-duplicado entre aprobación de solicitud y emisión del documento en servicios 'either'
        if (
          eventKind === 'document_issued' &&
          verifiedLinkedApplicationId &&
          userAssignments.some(
            (asg) =>
              asg.statusId === st.statusId &&
              asg.triggerReferenceId === verifiedLinkedApplicationId,
          )
        ) {
          skippedReasons.push(
            `${st.name}: ya concedido previamente al aprobarse la solicitud vinculada (${verifiedLinkedApplicationId}).`,
          );
          continue;
        }

        const preventDup = st.automaticRule?.preventDuplicates !== false;
        const alreadyActive = userAssignments.some(
          (asg) =>
            asg.statusId === st.statusId &&
            resolveAssignmentEffectiveLifecycle(asg, todayISO) === 'active',
        );
        if (preventDup && alreadyActive) {
          skippedReasons.push(
            `${st.name}: la cuenta ya posee esta condición vigente.`,
          );
          continue;
        }

        const elig = evaluateStatusAccessConditions(st, account, activeIdsForUser);
        if (!elig.eligible) {
          skippedReasons.push(`${st.name}: ${elig.reasons.join(' ')}`);
          continue;
        }

        const validUntilISO = computeValidUntilISO(
          todayISO,
          st.validityMode,
          st.defaultValidityDays,
        );
        const sections = Array.isArray(st.grantsInstitutionalSections)
          ? st.grantsInstitutionalSections
          : [];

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
          triggerSource: source,
        });
      }

      res.json({ ok: true, toGrant, toReverse: [], skippedReasons });
    },
  );

  router.post(
    '/statuses/check-service-eligibility',
    verifyBearerToken,
    async (req: AuthenticatedRequest, res: Response) => {
      const uid = req.authUser!.uid;
      const body = (req.body || {}) as Record<string, unknown>;
      const serviceId = typeof body.serviceId === 'string' ? body.serviceId.trim() : '';
      if (!serviceId) {
        res.status(400).json({ error: 'Identificador de servicio requerido.' });
        return;
      }

      const [svcRaw, userRaw, userAsgRes, allStatusesRes] = await Promise.all([
        fetchFirestoreRestDoc('documentServices', serviceId, req.rawBearerToken!),
        fetchFirestoreRestDoc('users', uid, req.rawBearerToken!),
        runFirestoreQueryDocs(
          'institutionalStatusAssignments',
          'uid',
          'EQUAL',
          uid,
          req.rawBearerToken!,
          200,
        ),
        listCollectionDocsViaRest('institutionalStatuses', req.rawBearerToken!, 200),
      ]);

      if (!svcRaw) {
        res.status(404).json({ error: 'Servicio documental no encontrado.' });
        return;
      }
      if (!userRaw) {
        res.status(403).json({ error: 'Cuenta de usuario no localizada.' });
        return;
      }

      const account = userRaw as unknown as UserAccountRecord;
      const allowedAccountCategories = Array.isArray(svcRaw.allowedAccountCategories)
        ? (svcRaw.allowedAccountCategories as AccountCategory[])
        : [];
      if (
        allowedAccountCategories.length > 0 &&
        !allowedAccountCategories.includes(account.accountCategory)
      ) {
        res.status(403).json({
          eligible: false,
          error: 'Su categoría de cuenta no está autorizada para este servicio documental.',
        });
        return;
      }

      const requiredStatusIds = Array.isArray(svcRaw.requiredStatusIds)
        ? (svcRaw.requiredStatusIds as string[]).filter(Boolean)
        : [];
      if (requiredStatusIds.length === 0) {
        res.json({ ok: true, eligible: true });
        return;
      }

      const allStatuses = allStatusesRes.ok
        ? (allStatusesRes.docs as unknown as InstitutionalStatusRecord[])
        : [];
      const assignments = userAsgRes.error
        ? []
        : (userAsgRes.docs as unknown as StatusAssignmentRecord[]);
      const todayISO = new Date().toISOString().slice(0, 10);

      const activeIds = new Set<string>();
      for (const asg of assignments) {
        const st = allStatuses.find((s) => s.statusId === asg.statusId);
        if (
          resolveAssignmentEffectiveLifecycle(asg, todayISO) === 'active' &&
          (!st || st.isActive)
        ) {
          activeIds.add(asg.statusId);
        }
      }
      for (const id of [
        ...(Array.isArray(account.institutionalStatusIds)
          ? account.institutionalStatusIds
          : []),
        ...(account.institutionalStatusId ? [account.institutionalStatusId] : []),
      ]) {
        const st = allStatuses.find((s) => s.statusId === id);
        const blocked = assignments.some(
          (asg) =>
            asg.statusId === id &&
            resolveAssignmentEffectiveLifecycle(asg, todayISO) !== 'active',
        );
        if (!blocked && st?.isActive) {
          activeIds.add(id);
        }
      }

      const missingNames = requiredStatusIds
        .filter((reqId) => !activeIds.has(reqId))
        .map((reqId) => allStatuses.find((s) => s.statusId === reqId)?.name || reqId);

      if (missingNames.length > 0) {
        res.status(403).json({
          eligible: false,
          error: `Requiere condición institucional vigente: ${missingNames.join(', ')}.`,
        });
        return;
      }

      res.json({ ok: true, eligible: true });
    },
  );

  async function verifyDocumentNumberGlobalAvailability(input: {
    documentNumber: string;
    rawBearerToken: string;
    excludeDocId?: string;
  }): Promise<{ available: boolean; reason?: string; httpError?: string }> {
    const check = validateDocumentNumberString(input.documentNumber);
    if (!check.valid) {
      return {
        available: false,
        reason: check.reason,
      };
    }

    const clean = check.normalized;
    const lookupKey = buildDocumentNumberLookupKey(clean);
    if (!lookupKey) {
      return {
        available: false,
        reason: 'Número de documento inválido para registro de verificación.',
      };
    }

    const verifCheck = await checkFirestoreDocExists(
      'documentVerificationNumbers',
      lookupKey,
      input.rawBearerToken,
    );
    if (verifCheck.error) {
      return {
        available: false,
        httpError: `No se pudo comprobar el índice de números de documento para ${clean}: ${verifCheck.error}`,
      };
    }
    if (verifCheck.exists) {
      return {
        available: false,
        reason: `El número de documento "${clean}" ya pertenece a un documento emitido registrado.`,
      };
    }

    const docsCheck = await runFirestoreEqualityQuery(
      'documents',
      'documentNumber',
      clean,
      input.rawBearerToken,
      2,
    );
    if (docsCheck.error) {
      return {
        available: false,
        httpError: `No se pudo verificar disponibilidad del número de documento ${clean}: ${docsCheck.error}`,
      };
    }
    if (docsCheck.count > 0) {
      let sameDocOnly = false;
      if (input.excludeDocId && docsCheck.count === 1) {
        const ownDoc = await fetchFirestoreRestDoc(
          'documents',
          input.excludeDocId,
          input.rawBearerToken,
        );
        if (ownDoc && ownDoc.documentNumber === clean) {
          sameDocOnly = true;
        }
      }
      if (!sameDocOnly) {
        return {
          available: false,
          reason: `El número de documento "${clean}" ya está asignado a otro documento emitido.`,
        };
      }
    }

    return { available: true };
  }

  async function verifyFolioGlobalAvailability(input: {
    folio: string;
    rawBearerToken: string;
    excludeDocId?: string;
  }): Promise<{ available: boolean; reason?: string; httpError?: string }> {
    const clean = input.folio.trim();
    if (!/^[a-zA-Z0-9_-]{3,64}$/.test(clean)) {
      return {
        available: false,
        reason:
          'El folio debe contener entre 3 y 64 caracteres (solo letras, números, guiones y guion bajo).',
      };
    }

    const verifCheck = await checkFirestoreDocExists(
      'documentVerifications',
      clean,
      input.rawBearerToken,
    );
    if (verifCheck.error) {
      return {
        available: false,
        httpError: `No se pudo comprobar el índice de verificación para ${clean}: ${verifCheck.error}`,
      };
    }
    if (verifCheck.exists) {
      return {
        available: false,
        reason: `El folio "${clean}" ya pertenece a un documento emitido en el índice oficial de verificación.`,
      };
    }

    const [convDocsCheck, dlDocsCheck, instDocsCheck, lawsCheck] = await Promise.all([
      runFirestoreEqualityQuery('documents', 'folio', clean, input.rawBearerToken, 1),
      runFirestoreEqualityQuery(
        'downloadableDocuments',
        'folio',
        clean,
        input.rawBearerToken,
        2,
      ),
      runFirestoreEqualityQuery(
        'institutionalDocuments',
        'folio',
        clean,
        input.rawBearerToken,
        2,
      ),
      runFirestoreEqualityQuery(
        'lawsAndDecrees',
        'documentNumber',
        clean,
        input.rawBearerToken,
        1,
      ),
    ]);

    if (!convDocsCheck.error && convDocsCheck.count > 0) {
      return {
        available: false,
        reason: `El folio "${clean}" ya se encuentra asignado a un documento de Oficina Documental.`,
      };
    }

    if (!lawsCheck.error && lawsCheck.count > 0) {
      return {
        available: false,
        reason: `El folio "${clean}" ya está asignado en el archivo normativo histórico.`,
      };
    }

    if (!dlDocsCheck.error && dlDocsCheck.count > 0) {
      let sameDraftOnly = false;
      if (input.excludeDocId && dlDocsCheck.count === 1) {
        const ownDoc = await fetchFirestoreRestDoc(
          'downloadableDocuments',
          input.excludeDocId,
          input.rawBearerToken,
        );
        if (ownDoc && ownDoc.folio === clean && ownDoc.status === 'draft') {
          sameDraftOnly = true;
        }
      }
      if (!sameDraftOnly) {
        return {
          available: false,
          reason: `El folio "${clean}" ya está registrado en un documento descargable previo.`,
        };
      }
    }

    if (!instDocsCheck.error && instDocsCheck.count > 0) {
      let sameDocOnly = false;
      if (input.excludeDocId && instDocsCheck.count === 1) {
        const ownDoc = await fetchFirestoreRestDoc(
          'institutionalDocuments',
          input.excludeDocId,
          input.rawBearerToken,
        );
        if (ownDoc && ownDoc.folio === clean) {
          sameDocOnly = true;
        }
      }
      if (!sameDocOnly) {
        return {
          available: false,
          reason: `El folio "${clean}" ya está asignado a otro documento en Documentos Institucionales.`,
        };
      }
    }

    return { available: true };
  }

  /**
   * DOCUMENTOS INSTITUCIONALES (ex Leyes y Decretos)
   * Verificación de unicidad, asignación atómica de folio por ficha y validación estricta entidad-autoridad.
   */
  router.post(
    '/institutional-docs/check-folio-availability',
    verifyBearerToken,
    requireAdminAuthorization('laws'),
    async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const folio = typeof body.folio === 'string' ? body.folio.trim() : '';
      const excludeDocId =
        typeof body.excludeDocId === 'string' ? body.excludeDocId.trim() : '';

      const avail = await verifyFolioGlobalAvailability({
        folio,
        rawBearerToken: req.rawBearerToken!,
        excludeDocId,
      });
      if (avail.httpError) {
        res.status(502).json({ error: avail.httpError });
        return;
      }
      res.json({ available: avail.available, reason: avail.reason });
    },
  );

  router.post(
    '/institutional-docs/allocate-folio',
    verifyBearerToken,
    requireAdminAuthorization('laws'),
    async (req: AuthenticatedRequest, res: Response) => {
      const callerUid = req.authUser!.uid;
      const body = (req.body || {}) as Record<string, unknown>;
      const typeId = typeof body.typeId === 'string' ? body.typeId.trim() : '';

      if (!typeId || !/^[a-zA-Z0-9_-]{1,128}$/.test(typeId)) {
        res.status(400).json({ error: 'Identificador de ficha documental inválido.' });
        return;
      }

      const typeDoc = await fetchFirestoreRestDoc(
        'institutionalDocTypes',
        typeId,
        req.rawBearerToken!,
      );
      if (!typeDoc) {
        res.status(404).json({ error: 'La ficha documental seleccionada no existe.' });
        return;
      }
      if (typeDoc.status !== 'active') {
        res.status(409).json({
          error: 'La ficha documental debe encontrarse activa para generar nuevos folios.',
        });
        return;
      }

      const folioCfg =
        (typeDoc.folioConfig as Record<string, unknown> | undefined) || {};
      const prefix = String(folioCfg.prefix || typeDoc.code || 'UNX-INST');
      const pattern = String(folioCfg.pattern || '{PREFIX}-{YYYY}-{SEQ}');
      const padding = Number(folioCfg.padding || 4);
      const annualReset = folioCfg.annualReset !== false;
      const nextConsecutive = Math.max(1, Number(folioCfg.nextConsecutive || 1));
      const configuredYear = Number(folioCfg.year || new Date().getFullYear());
      const currentYear = annualReset ? new Date().getFullYear() : configuredYear;

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const inc = await runAtomicCounterIncrement({
          serviceId: typeId,
          prefix,
          initialNextConsecutive: nextConsecutive,
          annualReset,
          currentYear,
          updatedByUid: callerUid,
          rawBearerToken: req.rawBearerToken!,
          collectionName: 'institutionalDocCounters',
          idFieldName: 'typeId',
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
          year: inc.year,
        });

        const avail = await verifyFolioGlobalAvailability({
          folio: candidateFolio,
          rawBearerToken: req.rawBearerToken!,
        });
        if (avail.httpError) {
          res.status(502).json({ error: avail.httpError });
          return;
        }
        if (avail.available) {
          const nowISO = new Date().toISOString();
          res.json({
            ok: true,
            folio: candidateFolio,
            sequenceNumber: inc.sequenceNumber,
            year: inc.year,
            serverIssueDate: nowISO.slice(0, 10),
            serverIssuedAtISO: nowISO,
          });
          return;
        }
      }

      res.status(409).json({
        error:
          'Los siguientes consecutivos configurados en esta ficha ya se encuentran ocupados. Ajuste la numeración consecutiva en Configuración de la ficha.',
      });
    },
  );

  router.post(
    '/institutional-docs/validate-category',
    verifyBearerToken,
    requireAdminAuthorization('laws'),
    async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const categoryId =
        typeof body.categoryId === 'string' ? body.categoryId.trim() : '';
      const code =
        typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
      const name = typeof body.name === 'string' ? body.name.trim() : '';

      if (!/^[A-Z0-9_-]{2,48}$/.test(code)) {
        res.status(400).json({
          error:
            'El identificador único de categoría debe tener entre 2 y 48 caracteres (A-Z, 0-9, guion o guion bajo).',
        });
        return;
      }
      if (name.length < 2 || name.length > 120) {
        res.status(400).json({
          error: 'El nombre de la categoría debe tener entre 2 y 120 caracteres.',
        });
        return;
      }

      const existing = await runFirestoreQueryDocs(
        'institutionalDocCategories',
        'code',
        'EQUAL',
        code,
        req.rawBearerToken!,
        5,
      );
      if (existing.error) {
        res.status(502).json({
          error: `No fue posible validar unicidad de categoría: ${existing.error}`,
        });
        return;
      }
      const conflict = existing.docs.find(
        (d) => String(d.categoryId || '') !== categoryId,
      );
      if (conflict) {
        res.status(409).json({
          error: `Ya existe una categoría registrada con el identificador único "${code}".`,
        });
        return;
      }

      res.json({ ok: true, normalizedCode: code });
    },
  );

  router.post(
    '/institutional-docs/validate-ficha-config',
    verifyBearerToken,
    requireAdminAuthorization('laws'),
    async (req: AuthenticatedRequest, res: Response) => {
      const body = (req.body || {}) as Record<string, unknown>;
      const typeId = typeof body.typeId === 'string' ? body.typeId.trim() : '';
      const code =
        typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
      const name = typeof body.name === 'string' ? body.name.trim() : '';
      const allowedEntityIds = Array.isArray(body.allowedEntityIds)
        ? body.allowedEntityIds.filter(
            (x): x is string => typeof x === 'string' && x.trim().length > 0,
          )
        : [];
      const allowedAuthorityIds = Array.isArray(body.allowedAuthorityIds)
        ? body.allowedAuthorityIds.filter(
            (x): x is string => typeof x === 'string' && x.trim().length > 0,
          )
        : [];

      if (!/^[A-Z0-9_-]{2,48}$/.test(code)) {
        res.status(400).json({
          error:
            'El identificador interno único de ficha debe contener entre 2 y 48 caracteres alfanuméricos o guiones.',
        });
        return;
      }
      if (name.length < 2 || name.length > 160) {
        res.status(400).json({
          error: 'El nombre de la ficha debe contener entre 2 y 160 caracteres.',
        });
        return;
      }

      const existing = await runFirestoreQueryDocs(
        'institutionalDocTypes',
        'code',
        'EQUAL',
        code,
        req.rawBearerToken!,
        5,
      );
      if (existing.error) {
        res.status(502).json({
          error: `No fue posible comprobar unicidad de la ficha: ${existing.error}`,
        });
        return;
      }
      const conflict = existing.docs.find((d) => String(d.typeId || '') !== typeId);
      if (conflict) {
        res.status(409).json({
          error: `Ya existe otra ficha con el identificador interno único "${code}".`,
        });
        return;
      }

      if (allowedEntityIds.length > 0 || allowedAuthorityIds.length > 0) {
        const actorsRes = await listCollectionDocsViaRest(
          'issuingActors',
          req.rawBearerToken!,
          300,
        );
        if (!actorsRes.ok) {
          res.status(502).json({
            error:
              'No fue posible validar entidades y autoridades frente al Centro de Firmas y Sellos.',
          });
          return;
        }
        const actorMap = new Map<string, Record<string, unknown>>();
        for (const a of actorsRes.docs) {
          if (typeof a.actorId === 'string') {
            actorMap.set(a.actorId, a);
          }
        }

        for (const eid of allowedEntityIds) {
          const ent = actorMap.get(eid);
          if (!ent || (ent.actorType !== 'entity' && ent.actorType !== 'institution')) {
            res.status(400).json({
              error: `La entidad "${eid}" no corresponde a una entidad o institución válida en Centro de Firmas y Sellos.`,
            });
            return;
          }
        }

        for (const aid of allowedAuthorityIds) {
          const authActor = actorMap.get(aid);
          if (!authActor || authActor.actorType !== 'authority') {
            res.status(400).json({
              error: `La autoridad "${aid}" no existe o no tiene tipo autoridad en Centro de Firmas y Sellos.`,
            });
            return;
          }
          const parentId = String(authActor.parentEntityId || '').trim();
          if (
            allowedEntityIds.length > 0 &&
            parentId &&
            !allowedEntityIds.includes(parentId)
          ) {
            res.status(400).json({
              error: `La autoridad "${String(authActor.name || aid)}" pertenece a una entidad no autorizada en esta ficha (${String(authActor.parentEntityName || parentId)}).`,
            });
            return;
          }
        }
      }

      res.json({ ok: true, normalizedCode: code });
    },
  );

  router.post(
    '/institutional-docs/validate-incorporation',
    verifyBearerToken,
    requireAdminAuthorization('laws'),
    async (req: AuthenticatedRequest, res: Response) => {
      const callerUid = req.authUser!.uid;
      const adminAuth = req.adminAuth!;
      const body = (req.body || {}) as Record<string, unknown>;

      const docId = typeof body.docId === 'string' ? body.docId.trim() : '';
      const typeId = typeof body.typeId === 'string' ? body.typeId.trim() : '';
      const title = typeof body.title === 'string' ? body.title.trim() : '';
      const rawCustomFolio =
        typeof body.customFolio === 'string' ? body.customFolio.trim() : '';
      const creationMode = body.creationMode === 'design' ? 'design' : 'upload';
      const issueDate =
        typeof body.issueDate === 'string' ? body.issueDate.trim().slice(0, 40) : '';
      const categoryIds = Array.isArray(body.categoryIds)
        ? body.categoryIds.filter(
            (x): x is string => typeof x === 'string' && x.trim().length > 0,
          )
        : [];
      const issuerEntityId =
        typeof body.issuerEntityId === 'string' ? body.issuerEntityId.trim() : '';
      const issuerAuthorityId =
        typeof body.issuerAuthorityId === 'string' ? body.issuerAuthorityId.trim() : '';
      const templateSerialized =
        typeof body.templateSerialized === 'string' ? body.templateSerialized : '';
      const signatureIds = Array.isArray(body.signatureIds)
        ? body.signatureIds.filter(
            (x): x is string => typeof x === 'string' && x.trim().length > 0,
          )
        : [];
      const sealIds = Array.isArray(body.sealIds)
        ? body.sealIds.filter(
            (x): x is string => typeof x === 'string' && x.trim().length > 0,
          )
        : [];
      const autoAllocateIfBlank = body.autoAllocateIfBlank !== false;

      if (!typeId || !/^[a-zA-Z0-9_-]{1,128}$/.test(typeId)) {
        res.status(400).json({ error: 'Debe seleccionar una ficha documental válida.' });
        return;
      }
      if (title.length < 3 || title.length > 240) {
        res.status(400).json({
          error: 'El título del documento debe contener entre 3 y 240 caracteres.',
        });
        return;
      }
      if (!issueDate || !/^\d{4}-\d{2}-\d{2}/.test(issueDate)) {
        res.status(400).json({
          error: 'Debe indicar una fecha de emisión válida (AAAA-MM-DD).',
        });
        return;
      }
      if (categoryIds.length === 0) {
        res.status(400).json({
          error: 'Debe seleccionar al menos una categoría documental registrada.',
        });
        return;
      }
      if (!issuerEntityId && !issuerAuthorityId) {
        res.status(400).json({
          error:
            'Debe seleccionar al menos una entidad emisora o autoridad emisora del Centro de Firmas y Sellos.',
        });
        return;
      }

      if (creationMode === 'design' && templateSerialized.includes('{{firma_digital}}')) {
        res.status(400).json({
          error:
            'El diseño contiene la variable prohibida `{{firma_digital}}`. Emplee `{{firma_autoridad_emisora}}` vinculada a una firma gráfica válida.',
        });
        return;
      }

      const [typeDoc, catsRes, entityDoc, authorityDoc] = await Promise.all([
        fetchFirestoreRestDoc('institutionalDocTypes', typeId, req.rawBearerToken!),
        listCollectionDocsViaRest('institutionalDocCategories', req.rawBearerToken!, 200),
        issuerEntityId
          ? fetchFirestoreRestDoc('issuingActors', issuerEntityId, req.rawBearerToken!)
          : Promise.resolve(null),
        issuerAuthorityId
          ? fetchFirestoreRestDoc('issuingActors', issuerAuthorityId, req.rawBearerToken!)
          : Promise.resolve(null),
      ]);

      if (!typeDoc) {
        res.status(404).json({ error: 'La ficha documental seleccionada no existe.' });
        return;
      }
      if (typeDoc.status !== 'active') {
        res.status(409).json({
          error: 'No se pueden incorporar nuevos documentos en una ficha inactiva o archivada.',
        });
        return;
      }

      if (!catsRes.ok) {
        res.status(502).json({
          error: 'No fue posible verificar el catálogo oficial de categorías documentales.',
        });
        return;
      }
      const catMap = new Map<string, Record<string, unknown>>();
      for (const c of catsRes.docs) {
        if (typeof c.categoryId === 'string') catMap.set(c.categoryId, c);
      }

      const allowedFichaCats = Array.isArray(typeDoc.allowedCategoryIds)
        ? typeDoc.allowedCategoryIds.map((x) => String(x))
        : [];
      const categoryNamesSnapshot: string[] = [];

      for (const cid of categoryIds) {
        const cat = catMap.get(cid);
        if (!cat || cat.isActive !== true) {
          res.status(400).json({
            error: `La categoría "${cid}" no existe o se encuentra inactiva.`,
          });
          return;
        }
        if (allowedFichaCats.length > 0 && !allowedFichaCats.includes(cid)) {
          res.status(403).json({
            error: `La categoría "${String(cat.name || cid)}" no está habilitada en la configuración de esta ficha.`,
          });
          return;
        }
        categoryNamesSnapshot.push(String(cat.name || cid));
      }

      const allowedEntityIds = Array.isArray(typeDoc.allowedEntityIds)
        ? typeDoc.allowedEntityIds.map((x) => String(x))
        : [];
      const allowedAuthorityIds = Array.isArray(typeDoc.allowedAuthorityIds)
        ? typeDoc.allowedAuthorityIds.map((x) => String(x))
        : [];

      if (issuerEntityId) {
        if (!entityDoc || entityDoc.status !== 'active') {
          res.status(403).json({
            error:
              'La entidad emisora seleccionada no existe o no está activa en Centro de Firmas y Sellos.',
          });
          return;
        }
        if (
          allowedEntityIds.length > 0 &&
          !allowedEntityIds.includes(issuerEntityId)
        ) {
          res.status(403).json({
            error:
              'La entidad emisora seleccionada no está autorizada en la configuración de esta ficha.',
          });
          return;
        }
      }

      if (issuerAuthorityId) {
        if (
          !authorityDoc ||
          authorityDoc.status !== 'active' ||
          authorityDoc.actorType !== 'authority'
        ) {
          res.status(403).json({
            error:
              'La autoridad emisora seleccionada no existe o no está activa en Centro de Firmas y Sellos.',
          });
          return;
        }
        if (
          allowedAuthorityIds.length > 0 &&
          !allowedAuthorityIds.includes(issuerAuthorityId)
        ) {
          res.status(403).json({
            error:
              'La autoridad emisora seleccionada no está autorizada en la configuración de esta ficha.',
          });
          return;
        }
        const authParentEntityId = String(authorityDoc.parentEntityId || '').trim();
        if (issuerEntityId && authParentEntityId && authParentEntityId !== issuerEntityId) {
          res.status(409).json({
            error: `Inconsistencia entidad-autoridad: "${String(authorityDoc.name || issuerAuthorityId)}" está vinculada en Centro de Firmas y Sellos a "${String(authorityDoc.parentEntityName || authParentEntityId)}", no a "${String(entityDoc?.name || issuerEntityId)}".`,
          });
          return;
        }
      }

      if (creationMode === 'design') {
        for (const sigId of signatureIds) {
          const sig = await fetchFirestoreRestDoc(
            'institutionalSignatures',
            sigId,
            req.rawBearerToken!,
          );
          if (!sig || sig.status !== 'active') {
            res.status(403).json({
              error: `La firma gráfica "${sigId}" no existe o no está activa.`,
            });
            return;
          }
          const dateCheck = isResourceWithinValidityDates(sig.validFrom, sig.validUntil);
          if (!dateCheck.valid) {
            res.status(403).json({
              error: `Firma "${String(sig.label || sigId)}": ${dateCheck.reason}`,
            });
            return;
          }
          const ownerId = String(sig.ownerActorId || '').trim();
          if (ownerId) {
            const ownerActor = await fetchFirestoreRestDoc(
              'issuingActors',
              ownerId,
              req.rawBearerToken!,
            );
            if (!ownerActor || ownerActor.status !== 'active') {
              res.status(403).json({
                error: `El titular de la firma "${String(sig.label || sigId)}" no se encuentra activo.`,
              });
              return;
            }
            if (
              issuerAuthorityId &&
              String(sig.ownerActorType || '') === 'authority' &&
              ownerId !== issuerAuthorityId
            ) {
              res.status(403).json({
                error: `La firma personal "${String(sig.label || sigId)}" pertenece a otra autoridad distinta a la seleccionada.`,
              });
              return;
            }
            if (ownerId !== issuerAuthorityId && ownerId !== issuerEntityId) {
              res.status(403).json({
                error: `La firma "${String(sig.label || sigId)}" pertenece a otro actor emisor distinto a la entidad/autoridad elegida.`,
              });
              return;
            }
          }
        }

        for (const sealId of sealIds) {
          const seal = await fetchFirestoreRestDoc(
            'institutionalSeals',
            sealId,
            req.rawBearerToken!,
          );
          if (!seal || seal.status !== 'active') {
            res.status(403).json({
              error: `El sello "${sealId}" no existe o no está activo.`,
            });
            return;
          }
          const dateCheck = isResourceWithinValidityDates(seal.validFrom, seal.validUntil);
          if (!dateCheck.valid) {
            res.status(403).json({
              error: `Sello "${String(seal.label || sealId)}": ${dateCheck.reason}`,
            });
            return;
          }
          const ownerId = String(seal.ownerActorId || '').trim();
          if (ownerId) {
            const ownerActor = await fetchFirestoreRestDoc(
              'issuingActors',
              ownerId,
              req.rawBearerToken!,
            );
            if (!ownerActor || ownerActor.status !== 'active') {
              res.status(403).json({
                error: `El emisor titular del sello "${String(seal.label || sealId)}" no se encuentra activo.`,
              });
              return;
            }
            if (ownerId !== issuerAuthorityId && ownerId !== issuerEntityId) {
              res.status(403).json({
                error: `El sello "${String(seal.label || sealId)}" pertenece a otro actor emisor distinto a la entidad/autoridad elegida.`,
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
          rawBearerToken: req.rawBearerToken!,
          excludeDocId: docId,
        });
        if (avail.httpError) {
          res.status(502).json({ error: avail.httpError });
          return;
        }
        if (!avail.available) {
          res.status(409).json({
            error: avail.reason || `El folio "${finalFolio}" ya se encuentra en uso.`,
          });
          return;
        }
      } else if (autoAllocateIfBlank) {
        const folioCfg =
          (typeDoc.folioConfig as Record<string, unknown> | undefined) || {};
        const prefix = String(folioCfg.prefix || typeDoc.code || 'UNX-INST');
        const pattern = String(folioCfg.pattern || '{PREFIX}-{YYYY}-{SEQ}');
        const padding = Number(folioCfg.padding || 4);
        const annualReset = folioCfg.annualReset !== false;
        const nextConsecutive = Math.max(1, Number(folioCfg.nextConsecutive || 1));
        const configuredYear = Number(folioCfg.year || new Date().getFullYear());
        const currentYear = annualReset ? new Date().getFullYear() : configuredYear;

        for (let attempt = 0; attempt < 5; attempt += 1) {
          const inc = await runAtomicCounterIncrement({
            serviceId: typeId,
            prefix,
            initialNextConsecutive: nextConsecutive,
            annualReset,
            currentYear,
            updatedByUid: callerUid,
            rawBearerToken: req.rawBearerToken!,
            collectionName: 'institutionalDocCounters',
            idFieldName: 'typeId',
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
            year: inc.year,
          });
          const avail = await verifyFolioGlobalAvailability({
            folio: candidate,
            rawBearerToken: req.rawBearerToken!,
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
            error:
              'No fue posible asignar un folio consecutivo disponible. Ajuste el prefijo o consecutivo de la ficha.',
          });
          return;
        }
      }

      const entityName = String(entityDoc?.name || authorityDoc?.parentEntityName || '');
      const authorityName = String(
        authorityDoc?.holderName || authorityDoc?.name || '',
      );
      const authorityTitle = String(
        authorityDoc?.officialTitle || authorityDoc?.name || '',
      );
      const authorityLabel = authorityName || entityName || 'Autoridad Institucional';

      const integrity = buildIntegrityTuple({
        folio: finalFolio || `DRAFT-${docId}`,
        title,
        category: categoryNamesSnapshot[0] || String(typeDoc.name || 'institutional'),
        issuingAuthority: authorityLabel,
        issueDate,
        uid: callerUid,
      });

      res.json({
        ok: true,
        folio: finalFolio,
        folioIsCustom,
        verificationCode: integrity.verificationCode,
        sha256Checksum: integrity.sha256Checksum,
        incorporatedAtISO: new Date().toISOString(),
        categoryNamesSnapshot,
        entityId: issuerEntityId || String(authorityDoc?.parentEntityId || ''),
        entityName,
        authorityId: issuerAuthorityId,
        authorityName,
        authorityTitle,
        operatorName:
          adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || '',
        operatorEmail: adminAuth.operatorEmail || req.authUser?.email || '',
      });
    },
  );

  // =========================================================================
  // MÓDULO PERIÓDICO INSTITUCIONAL (VALIDACIÓN EDITORIAL EN SERVIDOR)
  // =========================================================================
  router.post(
    '/newspaper/validate-action',
    verifyBearerToken,
    requireAdminAuthorization('newspaper'),
    async (req: AuthenticatedRequest, res) => {
      const adminAuth = req.adminAuth!;
      const body = (req.body || {}) as Record<string, unknown>;
      const operation = String(body.operation || '').trim();
      const targetStatus = String(body.targetStatus || 'draft').trim();
      const scheduledAtISO = String(body.scheduledAtISO || '').trim();

      const validStatuses = new Set([
        'draft',
        'in_review',
        'approved',
        'scheduled',
        'published',
        'withdrawn',
        'archived',
      ]);

      if (operation === 'catalog') {
        if (!adminAuth.granularPermissions.manageNewspaperCatalog) {
          res.status(403).json({
            error:
              'No posee permiso granular para administrar secciones o categorías del Periódico Institucional.',
          });
          return;
        }
        res.json({
          ok: true,
          operatorName:
            adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || '',
          operatorEmail: adminAuth.operatorEmail || req.authUser?.email || '',
          serverNowISO: new Date().toISOString(),
        });
        return;
      }

      if (operation === 'frontpage') {
        if (!adminAuth.granularPermissions.manageNewspaperFrontpage) {
          res.status(403).json({
            error:
              'No posee permiso granular para configurar la portada del Periódico Institucional.',
          });
          return;
        }
        res.json({
          ok: true,
          operatorName:
            adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || '',
          operatorEmail: adminAuth.operatorEmail || req.authUser?.email || '',
          serverNowISO: new Date().toISOString(),
        });
        return;
      }

      if (!validStatuses.has(targetStatus)) {
        res.status(400).json({ error: 'Estado editorial de publicación inválido.' });
        return;
      }

      if (
        (targetStatus === 'draft' || targetStatus === 'in_review') &&
        !adminAuth.granularPermissions.editNewspaperArticles &&
        !adminAuth.granularPermissions.reviewApproveNewspaper
      ) {
        res.status(403).json({
          error:
            'No posee permiso granular para redactar, editar o devolver publicaciones.',
        });
        return;
      }

      if (
        targetStatus === 'approved' &&
        !adminAuth.granularPermissions.reviewApproveNewspaper
      ) {
        res.status(403).json({
          error: 'No posee permiso granular para aprobar publicaciones editoriales.',
        });
        return;
      }

      if (
        ['scheduled', 'published', 'withdrawn', 'archived'].includes(targetStatus) &&
        !adminAuth.granularPermissions.publishScheduleNewspaper
      ) {
        res.status(403).json({
          error:
            'No posee permiso granular para programar, publicar, retirar o archivar publicaciones.',
        });
        return;
      }

      let scheduledAtMs = 0;
      if (targetStatus === 'scheduled') {
        if (!scheduledAtISO) {
          res.status(400).json({
            error:
              'Debe indicar una fecha y hora programada válida para programar la publicación.',
          });
          return;
        }
        const parsedMs = Date.parse(scheduledAtISO);
        if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
          res.status(400).json({
            error:
              'La fecha y hora programada debe ser posterior al momento actual.',
          });
          return;
        }
        scheduledAtMs = parsedMs;
      }

      res.json({
        ok: true,
        targetStatus,
        scheduledAtMs,
        operatorName:
          adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || '',
        operatorEmail: adminAuth.operatorEmail || req.authUser?.email || '',
        serverNowISO: new Date().toISOString(),
      });
    },
  );

  // =========================================================================
  // MÓDULO COMUNICADOS OFICIALES (EMISOR, DESTINATARIOS Y VIGENCIA)
  // =========================================================================
  router.post(
    '/communications/validate-action',
    verifyBearerToken,
    requireAdminAuthorization('communications'),
    async (req: AuthenticatedRequest, res) => {
      const adminAuth = req.adminAuth!;
      const body = (req.body || {}) as Record<string, unknown>;
      const operation = String(body.operation || '').trim();

      if (operation === 'catalog') {
        if (!adminAuth.granularPermissions.manageCommunicationCatalog) {
          res.status(403).json({
            error:
              'No posee permiso granular para administrar categorías o tipos de comunicados.',
          });
          return;
        }
        res.json({
          ok: true,
          operatorName:
            adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || '',
          operatorEmail: adminAuth.operatorEmail || req.authUser?.email || '',
          serverNowISO: new Date().toISOString(),
        });
        return;
      }

      const targetStatus = String(body.targetStatus || 'draft').trim();
      const audienceType = String(body.audienceType || 'public').trim();
      const placement = String(body.placement || 'portal_public').trim();
      const issuerEntityId = String(body.issuerEntityId || '').trim();
      const issuerAuthorityId = String(body.issuerAuthorityId || '').trim();
      const legacyIssuingAuthority = String(body.issuingAuthority || '').trim();
      const scheduledAtISO = String(body.scheduledAtISO || '').trim();
      const validFromISO = String(body.validFromISO || '').trim();
      const validUntilISO = String(body.validUntilISO || '').trim();
      const audienceChanged = body.audienceChanged === true;

      const validStatuses = new Set([
        'draft',
        'pending_review',
        'approved',
        'scheduled',
        'published',
        'withdrawn',
        'archived',
      ]);
      if (!validStatuses.has(targetStatus)) {
        res.status(400).json({ error: 'Estado de comunicado inválido.' });
        return;
      }

      if (
        (targetStatus === 'draft' || targetStatus === 'pending_review') &&
        !adminAuth.granularPermissions.editCommunications &&
        !adminAuth.granularPermissions.reviewApproveCommunications
      ) {
        res.status(403).json({
          error: 'No posee permiso granular para redactar o editar comunicados.',
        });
        return;
      }
      if (
        targetStatus === 'approved' &&
        !adminAuth.granularPermissions.reviewApproveCommunications
      ) {
        res.status(403).json({
          error: 'No posee permiso granular para aprobar comunicados oficiales.',
        });
        return;
      }
      if (
        ['scheduled', 'published', 'withdrawn', 'archived'].includes(targetStatus) &&
        !adminAuth.granularPermissions.publishScheduleCommunications
      ) {
        res.status(403).json({
          error:
            'No posee permiso granular para programar, publicar, retirar o archivar comunicados.',
        });
        return;
      }
      if (
        audienceChanged &&
        !adminAuth.granularPermissions.manageCommunicationAudiences
      ) {
        res.status(403).json({
          error:
            'No posee permiso granular para modificar destinatarios o ubicación del comunicado.',
        });
        return;
      }

      if (placement === 'mi_espacio' && audienceType === 'public') {
        res.status(400).json({
          error:
            'Los comunicados exclusivos de Mi Espacio deben dirigirse a usuarios autenticados (no a público anónimo).',
        });
        return;
      }

      let entityDoc: Record<string, unknown> | null = null;
      let authorityDoc: Record<string, unknown> | null = null;

      if (issuerEntityId) {
        entityDoc = await fetchFirestoreRestDoc(
          'issuingActors',
          issuerEntityId,
          req.rawBearerToken!,
        );
        if (!entityDoc || entityDoc.status !== 'active') {
          res.status(403).json({
            error:
              'La entidad emisora seleccionada no existe o no está activa en Centro de Firmas y Sellos.',
          });
          return;
        }
      }

      if (issuerAuthorityId) {
        authorityDoc = await fetchFirestoreRestDoc(
          'issuingActors',
          issuerAuthorityId,
          req.rawBearerToken!,
        );
        if (
          !authorityDoc ||
          authorityDoc.status !== 'active' ||
          authorityDoc.actorType !== 'authority'
        ) {
          res.status(403).json({
            error:
              'La autoridad emisora seleccionada no existe o no está activa en Centro de Firmas y Sellos.',
          });
          return;
        }
        const parentId = String(authorityDoc.parentEntityId || '').trim();
        if (issuerEntityId && parentId && parentId !== issuerEntityId) {
          res.status(409).json({
            error: `La autoridad "${String(authorityDoc.name || issuerAuthorityId)}" está vinculada a "${String(authorityDoc.parentEntityName || parentId)}", no a la entidad seleccionada.`,
          });
          return;
        }
      }

      if (!issuerEntityId && !issuerAuthorityId && !legacyIssuingAuthority) {
        res.status(400).json({
          error:
            'Debe seleccionar una entidad o autoridad emisora registrada en el Centro de Firmas y Sellos.',
        });
        return;
      }

      let scheduledAtMs = 0;
      if (targetStatus === 'scheduled') {
        if (!scheduledAtISO) {
          res.status(400).json({
            error: 'Indique fecha y hora para programar el comunicado.',
          });
          return;
        }
        const parsedMs = Date.parse(scheduledAtISO);
        if (!Number.isFinite(parsedMs) || parsedMs <= Date.now()) {
          res.status(400).json({
            error:
              'La fecha y hora de programación debe ser posterior al momento actual.',
          });
          return;
        }
        scheduledAtMs = parsedMs;
      }

      let validUntilMs = 0;
      if (validUntilISO) {
        const parsedEnd = /^\d{4}-\d{2}-\d{2}$/.test(validUntilISO)
          ? Date.parse(`${validUntilISO}T23:59:59.999Z`)
          : Date.parse(validUntilISO);
        if (!Number.isFinite(parsedEnd)) {
          res.status(400).json({ error: 'Fecha de vencimiento inválida.' });
          return;
        }
        if (validFromISO) {
          const parsedStart = Date.parse(validFromISO);
          if (Number.isFinite(parsedStart) && parsedEnd < parsedStart) {
            res.status(400).json({
              error:
                'La fecha de vencimiento no puede ser anterior al inicio de vigencia.',
            });
            return;
          }
        }
        validUntilMs = parsedEnd;
      }

      const entityName = String(
        entityDoc?.name || authorityDoc?.parentEntityName || '',
      );
      const authorityName = String(
        authorityDoc?.holderName || authorityDoc?.name || '',
      );
      const authorityTitle = String(
        authorityDoc?.officialTitle || authorityDoc?.name || '',
      );
      const canonicalIssuingAuthority =
        authorityName && entityName
          ? `${authorityTitle ? `${authorityTitle} — ` : ''}${authorityName} (${entityName})`
          : authorityName || entityName || legacyIssuingAuthority;

      res.json({
        ok: true,
        targetStatus,
        scheduledAtMs,
        validUntilMs,
        entityId: issuerEntityId || String(authorityDoc?.parentEntityId || ''),
        entityName,
        authorityId: issuerAuthorityId,
        authorityName,
        authorityTitle,
        issuingAuthority: canonicalIssuingAuthority,
        operatorName:
          adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || '',
        operatorEmail: adminAuth.operatorEmail || req.authUser?.email || '',
        serverNowISO: new Date().toISOString(),
      });
    },
  );

  // -------------------------------------------------------------------------
  // Centro de Firmas y Sellos: Validación RBAC, dependencias e integridad
  // -------------------------------------------------------------------------
  const extractTemplateResourceIds = (
    record: Record<string, unknown>,
    kind: 'signature' | 'seal',
  ): Set<string> => {
    const found = new Set<string>();
    const visitElements = (elements: unknown) => {
      if (!Array.isArray(elements)) return;
      for (const item of elements) {
        if (!item || typeof item !== 'object') continue;
        const el = item as Record<string, unknown>;
        if (el.kind === kind && typeof el.resourceId === 'string' && el.resourceId.trim()) {
          found.add(el.resourceId.trim());
        }
      }
    };
    const visitTemplateConfig = (cfg: unknown) => {
      if (!cfg || typeof cfg !== 'object') return;
      const obj = cfg as Record<string, unknown>;
      visitElements(obj.elements);
      if (Array.isArray(obj.pages)) {
        for (const page of obj.pages) {
          if (page && typeof page === 'object') {
            visitElements((page as Record<string, unknown>).elements);
          }
        }
      }
    };

    visitTemplateConfig(record.templateConfig);
    if (record.renderedSnapshot && typeof record.renderedSnapshot === 'object') {
      const snap = record.renderedSnapshot as Record<string, unknown>;
      visitTemplateConfig(snap.templateConfig);
      if (Array.isArray(snap.assets)) {
        for (const asset of snap.assets) {
          if (!asset || typeof asset !== 'object') continue;
          const a = asset as Record<string, unknown>;
          if (a.kind === kind && typeof a.resourceId === 'string' && a.resourceId.trim()) {
            found.add(a.resourceId.trim());
          }
        }
      }
    }
    return found;
  };

  const inspectCentroFirmasDependencies = async (
    resourceType: 'actor' | 'signature' | 'seal',
    resourceId: string,
    rawBearerToken: string,
  ): Promise<{
    ok: true;
    report: {
      canDelete: boolean;
      canReassignRelation: boolean;
      historicalUsageDetected: boolean;
      reasons: string[];
      resourceUsageCounts: Record<string, number>;
      details: Array<{
        category:
          | 'service'
          | 'document'
          | 'institutional_doc'
          | 'downloadable_doc'
          | 'communication'
          | 'doc_type'
          | 'child_actor'
          | 'pending_operation';
        id: string;
        label: string;
        status: string;
        reference?: string;
      }>;
      counts: {
        childActors: number;
        signatures: number;
        seals: number;
        documentServices: number;
        institutionalDocTypes: number;
        issuedDocuments: number;
        institutionalDocuments: number;
        downloadableDocuments: number;
        communications: number;
        pendingOperations: number;
      };
    };
  } | { ok: false; error: string }> => {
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
      pendingOperations: 0,
    };
    const reasons: string[] = [];
    const resourceUsageCounts: Record<string, number> = {};
    const details: Array<{
      category:
        | 'service'
        | 'document'
        | 'institutional_doc'
        | 'downloadable_doc'
        | 'communication'
        | 'doc_type'
        | 'child_actor'
        | 'pending_operation';
      id: string;
      label: string;
      status: string;
      reference?: string;
    }> = [];

    if (resourceType === 'actor') {
      const [
        childrenQ,
        sigsQ,
        sealsQ,
        servicesRes,
        instTypesRes,
        docsRes,
        instDocsRes,
        dlDocsRes,
        commsEntityQ,
        commsAuthQ,
        appsRes,
      ] = await Promise.all([
        runFirestoreQueryDocs('issuingActors', 'parentEntityId', 'EQUAL', resourceId, rawBearerToken, 80),
        runFirestoreQueryDocs('institutionalSignatures', 'ownerActorId', 'EQUAL', resourceId, rawBearerToken, 80),
        runFirestoreQueryDocs('institutionalSeals', 'ownerActorId', 'EQUAL', resourceId, rawBearerToken, 80),
        listCollectionDocsViaRest('documentServices', rawBearerToken, 400),
        listCollectionDocsViaRest('institutionalDocTypes', rawBearerToken, 400),
        listCollectionDocsViaRest('documents', rawBearerToken, 450),
        listCollectionDocsViaRest('institutionalDocuments', rawBearerToken, 450),
        listCollectionDocsViaRest('downloadableDocuments', rawBearerToken, 450),
        runFirestoreQueryDocs('communications', 'issuerEntityId', 'EQUAL', resourceId, rawBearerToken, 200),
        runFirestoreQueryDocs('communications', 'issuerAuthorityId', 'EQUAL', resourceId, rawBearerToken, 200),
        listCollectionDocsViaRest('applications', rawBearerToken, 400),
      ]);

      const queryErrors = [
        childrenQ.error,
        sigsQ.error,
        sealsQ.error,
        servicesRes.ok ? undefined : servicesRes.error,
        instTypesRes.ok ? undefined : instTypesRes.error,
        docsRes.ok ? undefined : docsRes.error,
        instDocsRes.ok ? undefined : instDocsRes.error,
        dlDocsRes.ok ? undefined : dlDocsRes.error,
        commsEntityQ.error,
        commsAuthQ.error,
      ].filter(Boolean);

      if (queryErrors.length > 0) {
        return {
          ok: false,
          error: `No se pudo verificar completamente el grafo de dependencias (${queryErrors[0]}).`,
        };
      }

      const childList = childrenQ.docs.filter((d) => String(d.actorId || '') !== resourceId);
      counts.childActors = childList.length;
      counts.signatures = sigsQ.count;
      counts.seals = sealsQ.count;

      for (const child of childList) {
        details.push({
          category: 'child_actor',
          id: String(child.actorId || ''),
          label: String(child.name || child.actorId || ''),
          status: String(child.status || 'active'),
          reference: String(child.code || ''),
        });
      }

      const ownedSigIds = new Set(
        sigsQ.docs.map((s) => String(s.signatureId || '')).filter(Boolean),
      );
      const ownedSealIds = new Set(
        sealsQ.docs.map((s) => String(s.sealId || '')).filter(Boolean),
      );
      for (const id of [...ownedSigIds, ...ownedSealIds]) {
        resourceUsageCounts[id] = 0;
      }

      const countOwnedUsageInRecord = (rec: Record<string, unknown>, includeForTotalCount = true) => {
        const sigsUsed = extractTemplateResourceIds(rec, 'signature');
        const sealsUsed = extractTemplateResourceIds(rec, 'seal');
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

      const affectedServiceIds = new Set<string>();
      if (servicesRes.ok) {
        for (const svc of servicesRes.docs) {
          const svcId = String(svc.serviceId || '');
          const { sigsUsed, sealsUsed } = countOwnedUsageInRecord(svc, false);
          const directActorMatch =
            String(svc.issuerEntityId || '') === resourceId ||
            String(svc.issuerAuthorityId || '') === resourceId;
          const usesOwnedResource =
            Array.from(sigsUsed).some((id) => ownedSigIds.has(id)) ||
            Array.from(sealsUsed).some((id) => ownedSealIds.has(id));
          if (directActorMatch || usesOwnedResource) {
            counts.documentServices += 1;
            if (svcId) affectedServiceIds.add(svcId);
            details.push({
              category: 'service',
              id: svcId,
              label: String(svc.name || svcId),
              status: String(svc.status || 'created'),
              reference: String(svc.code || ''),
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
              category: 'doc_type',
              id: String(tp.typeId || ''),
              label: String(tp.name || tp.typeId || ''),
              status: String(tp.status || 'active'),
              reference: String(tp.code || ''),
            });
          }
        }
      }

      if (docsRes.ok) {
        for (const docItem of docsRes.docs) {
          const { sigsUsed, sealsUsed } = countOwnedUsageInRecord(docItem, true);
          const directMatch =
            String(docItem.emitterEntityId || '') === resourceId ||
            String(docItem.emitterAuthorityId || '') === resourceId;
          const usesOwnedResource =
            Array.from(sigsUsed).some((id) => ownedSigIds.has(id)) ||
            Array.from(sealsUsed).some((id) => ownedSealIds.has(id));
          if (directMatch || usesOwnedResource) {
            counts.issuedDocuments += 1;
            details.push({
              category: 'document',
              id: String(docItem.documentId || ''),
              label: String(docItem.title || docItem.folio || docItem.documentId || ''),
              status: String(docItem.status || 'active'),
              reference: String(docItem.folio || ''),
            });
            if (String(docItem.status || '') === 'draft') {
              counts.pendingOperations += 1;
              details.push({
                category: 'pending_operation',
                id: String(docItem.documentId || ''),
                label: `Borrador de documento: ${String(docItem.title || docItem.folio || docItem.documentId)}`,
                status: 'draft',
                reference: String(docItem.folio || ''),
              });
            }
          }
        }
      }

      if (instDocsRes.ok) {
        for (const docItem of instDocsRes.docs) {
          const { sigsUsed, sealsUsed } = countOwnedUsageInRecord(docItem, true);
          const directMatch =
            String(docItem.issuerEntityId || '') === resourceId ||
            String(docItem.issuerAuthorityId || '') === resourceId;
          const usesOwnedResource =
            Array.from(sigsUsed).some((id) => ownedSigIds.has(id)) ||
            Array.from(sealsUsed).some((id) => ownedSealIds.has(id));
          if (directMatch || usesOwnedResource) {
            counts.institutionalDocuments += 1;
            const st = String(docItem.status || 'draft');
            details.push({
              category: 'institutional_doc',
              id: String(docItem.docId || ''),
              label: String(docItem.title || docItem.folio || docItem.docId || ''),
              status: st,
              reference: String(docItem.folio || ''),
            });
            if (st === 'draft' || st === 'pending_publication') {
              counts.pendingOperations += 1;
              details.push({
                category: 'pending_operation',
                id: String(docItem.docId || ''),
                label: `Doc. institucional pendiente: ${String(docItem.title || docItem.docId)}`,
                status: st,
                reference: String(docItem.folio || ''),
              });
            }
          }
        }
      }

      if (dlDocsRes.ok) {
        for (const docItem of dlDocsRes.docs) {
          const { sigsUsed, sealsUsed } = countOwnedUsageInRecord(docItem, true);
          const directMatch =
            String(docItem.issuerEntityId || '') === resourceId ||
            String(docItem.issuerAuthorityId || '') === resourceId;
          const usesOwnedResource =
            Array.from(sigsUsed).some((id) => ownedSigIds.has(id)) ||
            Array.from(sealsUsed).some((id) => ownedSealIds.has(id));
          if (directMatch || usesOwnedResource) {
            counts.downloadableDocuments += 1;
            const st = String(docItem.status || 'draft');
            details.push({
              category: 'downloadable_doc',
              id: String(docItem.docId || ''),
              label: String(docItem.title || docItem.folio || docItem.docId || ''),
              status: st,
              reference: String(docItem.folio || ''),
            });
            if (st === 'draft') {
              counts.pendingOperations += 1;
              details.push({
                category: 'pending_operation',
                id: String(docItem.docId || ''),
                label: `Doc. descargable en borrador: ${String(docItem.title || docItem.docId)}`,
                status: 'draft',
                reference: String(docItem.folio || ''),
              });
            }
          }
        }
      }

      const uniqueCommMap = new Map<string, Record<string, unknown>>();
      for (const c of [...commsEntityQ.docs, ...commsAuthQ.docs]) {
        const cid = String(c.commId || '');
        if (cid) uniqueCommMap.set(cid, c);
      }
      counts.communications = uniqueCommMap.size;
      for (const [cid, c] of uniqueCommMap.entries()) {
        details.push({
          category: 'communication',
          id: cid,
          label: String(c.title || c.folio || cid),
          status: String(c.status || 'published'),
          reference: String(c.folio || ''),
        });
      }

      if (appsRes.ok && affectedServiceIds.size > 0) {
        for (const app of appsRes.docs) {
          const st = String(app.status || '');
          const svcId = String(app.serviceId || '');
          if (
            ['draft', 'submitted', 'under_review', 'info_requested'].includes(st) &&
            affectedServiceIds.has(svcId)
          ) {
            counts.pendingOperations += 1;
            details.push({
              category: 'pending_operation',
              id: String(app.applicationId || ''),
              label: `Solicitud abierta: ${String(app.subject || app.applicantName || app.applicationId)}`,
              status: st,
              reference: svcId,
            });
          }
        }
      }

      if (counts.childActors > 0) {
        reasons.push(`Tiene ${counts.childActors} autoridad(es) o dependencia(s) subordinada(s) asociada(s).`);
      }
      if (counts.signatures > 0) {
        reasons.push(`Tiene ${counts.signatures} firma(s) gráfica(s) asociada(s).`);
      }
      if (counts.seals > 0) {
        reasons.push(`Tiene ${counts.seals} sello(s) institucional(es) asociado(s).`);
      }
      if (counts.documentServices > 0) {
        reasons.push(`Está vinculado en ${counts.documentServices} servicio(s) documental(es).`);
      }
      if (counts.institutionalDocTypes > 0) {
        reasons.push(`Está habilitado en ${counts.institutionalDocTypes} ficha(s) de Documentos Institucionales.`);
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
        reasons.push(`Existen ${counts.pendingOperations} operación(es) o borrador(es) pendiente(s) vinculados.`);
      }

      const historicalUsageDetected =
        counts.issuedDocuments > 0 ||
        counts.institutionalDocuments > 0 ||
        counts.downloadableDocuments > 0 ||
        counts.communications > 0;

      const canReassignRelation =
        counts.documentServices === 0 &&
        counts.issuedDocuments === 0 &&
        counts.institutionalDocuments === 0 &&
        counts.downloadableDocuments === 0 &&
        counts.pendingOperations === 0;

      return {
        ok: true,
        report: {
          canDelete: reasons.length === 0,
          canReassignRelation,
          historicalUsageDetected,
          reasons,
          resourceUsageCounts,
          details: details.slice(0, 120),
          counts,
        },
      };
    }

    const kind: 'signature' | 'seal' = resourceType;
    const [servicesRes, docsRes, instDocsRes, dlDocsRes] = await Promise.all([
      listCollectionDocsViaRest('documentServices', rawBearerToken, 400),
      listCollectionDocsViaRest('documents', rawBearerToken, 450),
      listCollectionDocsViaRest('institutionalDocuments', rawBearerToken, 450),
      listCollectionDocsViaRest('downloadableDocuments', rawBearerToken, 450),
    ]);

    const listErrors = [
      servicesRes.ok ? undefined : servicesRes.error,
      docsRes.ok ? undefined : docsRes.error,
      instDocsRes.ok ? undefined : instDocsRes.error,
      dlDocsRes.ok ? undefined : dlDocsRes.error,
    ].filter(Boolean);

    if (listErrors.length > 0) {
      return {
        ok: false,
        error: `No se pudo inspeccionar completamente el historial documental (${listErrors[0]}).`,
      };
    }

    if (servicesRes.ok) {
      for (const svc of servicesRes.docs) {
        if (extractTemplateResourceIds(svc, kind).has(resourceId)) {
          counts.documentServices += 1;
          details.push({
            category: 'service',
            id: String(svc.serviceId || ''),
            label: String(svc.name || svc.serviceId || ''),
            status: String(svc.status || 'created'),
            reference: String(svc.code || ''),
          });
        }
      }
    }
    if (docsRes.ok) {
      for (const docItem of docsRes.docs) {
        if (extractTemplateResourceIds(docItem, kind).has(resourceId)) {
          counts.issuedDocuments += 1;
          details.push({
            category: 'document',
            id: String(docItem.documentId || ''),
            label: String(docItem.title || docItem.folio || docItem.documentId || ''),
            status: String(docItem.status || 'active'),
            reference: String(docItem.folio || ''),
          });
          if (String(docItem.status || '') === 'draft') {
            counts.pendingOperations += 1;
          }
        }
      }
    }
    if (instDocsRes.ok) {
      for (const docItem of instDocsRes.docs) {
        if (extractTemplateResourceIds(docItem, kind).has(resourceId)) {
          counts.institutionalDocuments += 1;
          const st = String(docItem.status || 'draft');
          details.push({
            category: 'institutional_doc',
            id: String(docItem.docId || ''),
            label: String(docItem.title || docItem.folio || docItem.docId || ''),
            status: st,
            reference: String(docItem.folio || ''),
          });
          if (st === 'draft' || st === 'pending_publication') {
            counts.pendingOperations += 1;
          }
        }
      }
    }
    if (dlDocsRes.ok) {
      for (const docItem of dlDocsRes.docs) {
        if (extractTemplateResourceIds(docItem, kind).has(resourceId)) {
          counts.downloadableDocuments += 1;
          const st = String(docItem.status || 'draft');
          details.push({
            category: 'downloadable_doc',
            id: String(docItem.docId || ''),
            label: String(docItem.title || docItem.folio || docItem.docId || ''),
            status: st,
            reference: String(docItem.folio || ''),
          });
          if (st === 'draft') {
            counts.pendingOperations += 1;
          }
        }
      }
    }

    const totalDocUsage =
      counts.issuedDocuments + counts.institutionalDocuments + counts.downloadableDocuments;
    resourceUsageCounts[resourceId] = totalDocUsage;

    const labelNoun = kind === 'signature' ? 'Esta firma' : 'Este sello';
    if (counts.documentServices > 0) {
      reasons.push(
        `${labelNoun} forma parte de la plantilla visual de ${counts.documentServices} servicio(s) documental(es).`,
      );
    }
    if (counts.issuedDocuments > 0) {
      reasons.push(
        `${labelNoun} fue utilizado en ${counts.issuedDocuments} documento(s) oficial(es) emitido(s).`,
      );
    }
    if (counts.institutionalDocuments > 0) {
      reasons.push(
        `${labelNoun} fue incrustado en ${counts.institutionalDocuments} Documento(s) Institucional(es).`,
      );
    }
    if (counts.downloadableDocuments > 0) {
      reasons.push(
        `${labelNoun} fue utilizado en ${counts.downloadableDocuments} documento(s) descargable(s).`,
      );
    }

    const historicalUsageDetected =
      counts.issuedDocuments > 0 ||
      counts.institutionalDocuments > 0 ||
      counts.downloadableDocuments > 0;

    return {
      ok: true,
      report: {
        canDelete: reasons.length === 0,
        canReassignRelation: false,
        historicalUsageDetected,
        reasons,
        resourceUsageCounts,
        details: details.slice(0, 120),
        counts,
      },
    };
  };

  router.post(
    '/centro-firmas/validate-action',
    verifyBearerToken,
    requireAdminAuthorization('documentary_office'),
    async (req: AuthenticatedRequest, res) => {
      const adminAuth = req.adminAuth!;
      const body = (req.body || {}) as Record<string, unknown>;
      const action = String(body.action || '').trim();
      const rawBearerToken = req.rawBearerToken!;

      if (!adminAuth.authorized || (!adminAuth.isRootAdmin && !adminAuth.modules.documentary_office)) {
        res.status(403).json({
          error: 'No posee autorización administrativa activa sobre el módulo Centro de Firmas y Sellos.',
        });
        return;
      }

      const canDoGranular = (key: ServerAdminGranularKey): boolean => {
        if (adminAuth.isRootAdmin) return true;
        return Boolean(adminAuth.granularPermissions[key]);
      };

      const operatorName =
        adminAuth.operatorName || adminAuth.displayName || req.authUser?.email || '';
      const operatorEmail = adminAuth.operatorEmail || req.authUser?.email || '';
      const adminAccountLabel =
        adminAuth.displayName || adminAuth.operatorEmail || req.authUser?.email || req.authUser?.uid || '';
      const serverNowISO = new Date().toISOString();
      const serverTodayISO = serverNowISO.slice(0, 10);

      const validateDates = (fromRaw: unknown, untilRaw: unknown): string | null => {
        const from = String(fromRaw || '').trim();
        const until = String(untilRaw || '').trim();
        if (from && until && from > until) {
          return 'La fecha de término de vigencia no puede ser anterior al inicio de vigencia.';
        }
        return null;
      };

      const validateResourceReactivation = async (input: {
        resourceLabel: string;
        previousStatus: string;
        nextStatus: string;
        ownerActorId: string;
        validUntil: string;
      }): Promise<string | null> => {
        if (input.nextStatus !== 'active') return null;
        if (input.previousStatus === 'revoked') {
          return `"${input.resourceLabel}" se encuentra en estado Revocado y no puede reactivarse. Debe registrarse una nueva versión o recurso formal.`;
        }
        const until = (input.validUntil || '').trim().slice(0, 10);
        if (until && until < serverTodayISO) {
          return `La vigencia de "${input.resourceLabel}" venció el ${until}. Extienda la fecha de término antes de reactivar.`;
        }
        if (input.ownerActorId) {
          const ownerActor = await fetchFirestoreRestDoc(
            'issuingActors',
            input.ownerActorId,
            rawBearerToken,
          );
          if (!ownerActor || ownerActor.status !== 'active') {
            return `No se puede activar "${input.resourceLabel}" porque su emisor propietario tiene estado "${String(ownerActor?.status || 'desconocido')}". Active primero al emisor.`;
          }
        }
        return null;
      };

      if (action === 'check_dependencies') {
        const allowed =
          canDoGranular('editIssuingActors') ||
          canDoGranular('editGraphicSignatures') ||
          canDoGranular('editInstitutionalSeals') ||
          canDoGranular('suspendReactivateIssuingResources') ||
          canDoGranular('deleteIssuingResources') ||
          canDoGranular('viewIssuingHistory') ||
          canDoGranular('manageIssuersAndSeals');
        if (!allowed) {
          res.status(403).json({
            error: 'No cuenta con permiso para inspeccionar dependencias en Centro de Firmas y Sellos.',
          });
          return;
        }
        const resourceType = String(body.resourceType || '').trim();
        const resourceId = String(body.resourceId || '').trim();
        if (!['actor', 'signature', 'seal'].includes(resourceType) || !resourceId) {
          res.status(400).json({ error: 'Indique resourceType y resourceId válidos.' });
          return;
        }
        const dep = await inspectCentroFirmasDependencies(
          resourceType as 'actor' | 'signature' | 'seal',
          resourceId,
          rawBearerToken,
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
          serverNowISO,
        });
        return;
      }

      if (action === 'create_actor' || action === 'edit_actor') {
        const permKey: ServerAdminGranularKey =
          action === 'create_actor' ? 'createIssuingActors' : 'editIssuingActors';
        if (!canDoGranular(permKey)) {
          res.status(403).json({
            error:
              action === 'create_actor'
                ? 'No posee permiso granular para registrar autoridades, entidades o instituciones.'
                : 'No posee permiso granular para editar autoridades, entidades o instituciones.',
          });
          return;
        }

        const actorId = String(body.actorId || '').trim();
        const actorType = String(body.actorType || '').trim();
        const code = String(body.code || '').trim().toUpperCase();
        const name = String(body.name || '').trim();
        const parentEntityId = String(body.parentEntityId || '').trim();
        const status = String(body.status || 'active').trim();
        const relationChangeReason = String(body.relationChangeReason || '').trim();
        const confirmRelationChange = body.confirmRelationChange === true;

        if (!['authority', 'entity', 'institution'].includes(actorType)) {
          res.status(400).json({ error: 'Tipo de actor emisor inválido.' });
          return;
        }
        if (actorId && !/^[a-zA-Z0-9_-]{3,128}$/.test(actorId)) {
          res.status(400).json({
            error: 'El identificador único del emisor solo admite letras, números, guion y guion bajo (3 a 128 caracteres).',
          });
          return;
        }
        if (code.length < 2 || name.length < 2) {
          res.status(400).json({ error: 'Código y nombre visible deben tener al menos 2 caracteres.' });
          return;
        }
        if (!['active', 'disabled', 'suspended', 'revoked', 'archived'].includes(status)) {
          res.status(400).json({ error: 'Estado de emisor inválido.' });
          return;
        }

        const actorsList = await listCollectionDocsViaRest('issuingActors', rawBearerToken, 400);
        if (!actorsList.ok) {
          res.status(502).json({ error: 'No fue posible validar el catálogo de emisores.' });
          return;
        }

        let relationChanged = false;
        let previousParentEntityId = '';
        let previousActorType = actorType;

        if (action === 'create_actor' && actorId) {
          if (actorsList.docs.some((a) => String(a.actorId || '') === actorId)) {
            res.status(409).json({
              error: `El identificador único "${actorId}" ya existe. Asigne un identificador único distinto.`,
            });
            return;
          }
        }

        if (action === 'edit_actor') {
          const existingActor = actorsList.docs.find((a) => String(a.actorId || '') === actorId);
          if (!actorId || !existingActor) {
            res.status(404).json({ error: 'El emisor a editar no fue localizado.' });
            return;
          }
          if (parentEntityId && parentEntityId === actorId) {
            res.status(400).json({ error: 'Un emisor no puede figurar como su propia entidad matriz.' });
            return;
          }
          previousParentEntityId = String(existingActor.parentEntityId || '').trim();
          previousActorType = String(existingActor.actorType || 'authority');
          if (String(existingActor.status || '') === 'revoked' && status === 'active') {
            res.status(409).json({
              error: 'Un emisor revocado no puede reactivarse directamente.',
            });
            return;
          }

          const typeChanged = previousActorType !== actorType;
          const parentChanged = previousParentEntityId !== parentEntityId;
          if (typeChanged || parentChanged) {
            const dep = await inspectCentroFirmasDependencies('actor', actorId, rawBearerToken);
            if (!dep.ok) {
              res.status(502).json({ error: dep.error });
              return;
            }
            const hasProtectedLinks =
              dep.report.counts.documentServices > 0 ||
              dep.report.counts.issuedDocuments > 0 ||
              dep.report.counts.institutionalDocuments > 0 ||
              dep.report.counts.downloadableDocuments > 0 ||
              dep.report.counts.childActors > 0 ||
              dep.report.counts.pendingOperations > 0 ||
              dep.report.counts.signatures > 0;

            if (typeChanged && hasProtectedLinks) {
              res.status(409).json({
                error:
                  'No puede cambiar el tipo de emisor mientras existan firmas, dependencias, servicios o documentos vinculados.',
                report: dep.report,
              });
              return;
            }
            if (parentChanged) {
              relationChanged = true;
              if (!dep.report.canReassignRelation) {
                if (!confirmRelationChange || relationChangeReason.length < 5) {
                  res.status(409).json({
                    error:
                      'Este emisor posee servicios, operaciones o historial documental dependiente. Para reasignar su entidad/institución de pertenencia debe confirmar el cambio e indicar un motivo de al menos 5 caracteres.',
                    report: dep.report,
                  });
                  return;
                }
              }
            }
          }
        }

        const duplicateCode = actorsList.docs.find(
          (a) =>
            String(a.code || '').trim().toUpperCase() === code &&
            String(a.actorId || '') !== actorId,
        );
        if (duplicateCode) {
          res.status(409).json({
            error: `El código "${code}" ya está asignado a "${String(duplicateCode.name || duplicateCode.actorId)}".`,
          });
          return;
        }

        if (
          parentEntityId &&
          !actorsList.docs.some((a) => String(a.actorId || '') === parentEntityId)
        ) {
          res.status(400).json({ error: 'La entidad o institución matriz seleccionada no existe en el catálogo.' });
          return;
        }

        res.json({
          ok: true,
          relationChanged,
          previousParentEntityId,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO,
        });
        return;
      }

      if (action === 'actor_state') {
        if (!canDoGranular('suspendReactivateIssuingResources')) {
          res.status(403).json({
            error: 'No posee permiso granular para deshabilitar, suspender, reactivar, revocar o archivar emisores.',
          });
          return;
        }
        const actorId = String(body.actorId || '').trim();
        const nextStatus = String(body.nextStatus || '').trim();
        const reason = String(body.reason || '').trim();
        if (!actorId || !['active', 'disabled', 'suspended', 'revoked', 'archived'].includes(nextStatus)) {
          res.status(400).json({ error: 'Parámetros inválidos para el cambio de estado.' });
          return;
        }
        if (reason.length < 3) {
          res.status(400).json({ error: 'Debe indicar un motivo institucional de al menos 3 caracteres.' });
          return;
        }
        const existing = await fetchFirestoreRestDoc('issuingActors', actorId, rawBearerToken);
        if (!existing) {
          res.status(404).json({ error: 'El emisor solicitado no existe.' });
          return;
        }
        const prevStatus = String(existing.status || 'active');
        if (prevStatus === 'revoked' && nextStatus === 'active') {
          res.status(409).json({
            error: 'Un emisor revocado no puede reactivarse automáticamente. Registre un nuevo emisor si corresponde.',
          });
          return;
        }
        res.json({
          ok: true,
          previousStatus: prevStatus,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO,
        });
        return;
      }

      if (action === 'delete_actor') {
        if (!canDoGranular('deleteIssuingResources')) {
          res.status(403).json({
            error:
              'Permiso denegado: la eliminación de autoridades/entidades requiere el permiso granular explícito «Eliminar recursos sin uso».',
          });
          return;
        }
        const actorId = String(body.actorId || '').trim();
        if (!actorId) {
          res.status(400).json({ error: 'Falta identificador del emisor.' });
          return;
        }
        const existing = await fetchFirestoreRestDoc('issuingActors', actorId, rawBearerToken);
        if (!existing) {
          res.status(404).json({ error: 'El emisor no fue localizado.' });
          return;
        }
        const dep = await inspectCentroFirmasDependencies('actor', actorId, rawBearerToken);
        if (!dep.ok) {
          res.status(502).json({ error: dep.error });
          return;
        }
        if (!dep.report.canDelete) {
          res.status(409).json({
            error:
              'No es posible eliminar este emisor porque tiene dependencias, recursos asociados o historial documental. Utilice deshabilitar, suspender, revocar o archivar.',
            report: dep.report,
          });
          return;
        }
        res.json({
          ok: true,
          report: dep.report,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO,
        });
        return;
      }

      if (action === 'create_signature' || action === 'edit_signature') {
        const permKey: ServerAdminGranularKey =
          action === 'create_signature' ? 'registerGraphicSignatures' : 'editGraphicSignatures';
        if (!canDoGranular(permKey)) {
          res.status(403).json({
            error:
              action === 'create_signature'
                ? 'No posee permiso granular para registrar firmas gráficas.'
                : 'No posee permiso granular para editar firmas gráficas o sustituir su imagen.',
          });
          return;
        }

        const signatureId = String(body.signatureId || '').trim();
        const ownerActorId = String(body.ownerActorId || '').trim();
        const label = String(body.label || '').trim();
        const status = String(body.status || 'active').trim();
        const ownerTransferReason = String(body.ownerTransferReason || '').trim();
        const validUntil = String(body.validUntil || '').trim();

        if (label.length < 2) {
          res.status(400).json({ error: 'La denominación de la firma debe tener al menos 2 caracteres.' });
          return;
        }
        if (!ownerActorId) {
          res.status(400).json({ error: 'Debe especificar un emisor titular válido.' });
          return;
        }
        if (!['active', 'disabled', 'suspended', 'revoked', 'expired', 'archived'].includes(status)) {
          res.status(400).json({ error: 'Estado de firma inválido.' });
          return;
        }
        const dateError = validateDates(body.validFrom, body.validUntil);
        if (dateError) {
          res.status(400).json({ error: dateError });
          return;
        }

        const targetOwner = await fetchFirestoreRestDoc('issuingActors', ownerActorId, rawBearerToken);
        if (!targetOwner || String(targetOwner.status || '') === 'archived' || String(targetOwner.status || '') === 'revoked') {
          res.status(400).json({
            error: 'La autoridad/entidad titular seleccionada no existe o se encuentra revocada/archivada.',
          });
          return;
        }

        let ownerTransferred = false;
        let previousOwnerActorId = ownerActorId;
        let previousOwnerName = String(targetOwner.holderName || targetOwner.name || '');
        let previousStatus = status;

        if (action === 'edit_signature') {
          if (!signatureId) {
            res.status(400).json({ error: 'Falta signatureId.' });
            return;
          }
          const existing = await fetchFirestoreRestDoc(
            'institutionalSignatures',
            signatureId,
            rawBearerToken,
          );
          if (!existing) {
            res.status(404).json({ error: 'La firma gráfica solicitada no fue encontrada.' });
            return;
          }
          previousStatus = String(existing.status || 'active');
          previousOwnerActorId = String(existing.ownerActorId || '');
          previousOwnerName = String(existing.ownerName || '');
          if (previousOwnerActorId !== ownerActorId) {
            ownerTransferred = true;
            if (ownerTransferReason.length < 5) {
              res.status(400).json({
                error:
                  'El cambio de titularidad requiere una justificación explícita de al menos 5 caracteres.',
              });
              return;
            }
          }
        }

        if (status === 'active') {
          const reactErr = await validateResourceReactivation({
            resourceLabel: label,
            previousStatus: action === 'edit_signature' ? previousStatus : 'new',
            nextStatus: status,
            ownerActorId,
            validUntil,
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
          serverNowISO,
        });
        return;
      }

      if (action === 'signature_state') {
        if (!canDoGranular('suspendReactivateIssuingResources')) {
          res.status(403).json({
            error: 'No posee permiso granular para deshabilitar, suspender, reactivar, revocar o archivar firmas.',
          });
          return;
        }
        const signatureId = String(body.signatureId || '').trim();
        const nextStatus = String(body.nextStatus || '').trim();
        const reason = String(body.reason || '').trim();
        if (
          !signatureId ||
          !['active', 'disabled', 'suspended', 'revoked', 'expired', 'archived'].includes(nextStatus)
        ) {
          res.status(400).json({ error: 'Parámetros inválidos para el estado de la firma.' });
          return;
        }
        if (reason.length < 3) {
          res.status(400).json({ error: 'Indique el motivo del cambio de estado (mínimo 3 caracteres).' });
          return;
        }
        const existing = await fetchFirestoreRestDoc(
          'institutionalSignatures',
          signatureId,
          rawBearerToken,
        );
        if (!existing) {
          res.status(404).json({ error: 'La firma gráfica solicitada no existe.' });
          return;
        }
        const effFrom = body.validFrom !== undefined ? body.validFrom : existing.validFrom;
        const effUntil = body.validUntil !== undefined ? body.validUntil : existing.validUntil;
        const dateError = validateDates(effFrom, effUntil);
        if (dateError) {
          res.status(400).json({ error: dateError });
          return;
        }

        const prevStatus = String(existing.status || 'active');
        if (nextStatus === 'active') {
          const reactErr = await validateResourceReactivation({
            resourceLabel: String(existing.label || signatureId),
            previousStatus: prevStatus,
            nextStatus,
            ownerActorId: String(existing.ownerActorId || ''),
            validUntil: String(effUntil || ''),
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
          serverNowISO,
        });
        return;
      }

      if (action === 'delete_signature') {
        if (!canDoGranular('deleteIssuingResources')) {
          res.status(403).json({
            error:
              'Permiso denegado: la eliminación definitiva requiere el permiso granular «Eliminar recursos sin uso».',
          });
          return;
        }
        const signatureId = String(body.signatureId || '').trim();
        if (!signatureId) {
          res.status(400).json({ error: 'Falta signatureId.' });
          return;
        }
        const existing = await fetchFirestoreRestDoc(
          'institutionalSignatures',
          signatureId,
          rawBearerToken,
        );
        if (!existing) {
          res.status(404).json({ error: 'La firma gráfica no fue encontrada.' });
          return;
        }
        const dep = await inspectCentroFirmasDependencies(
          'signature',
          signatureId,
          rawBearerToken,
        );
        if (!dep.ok) {
          res.status(502).json({ error: dep.error });
          return;
        }
        if (!dep.report.canDelete) {
          res.status(409).json({
            error:
              'No puede eliminar esta firma porque ha sido utilizada en documentos o plantillas de servicios. Utilice deshabilitar, suspender, revocar o archivar.',
            report: dep.report,
          });
          return;
        }
        res.json({
          ok: true,
          report: dep.report,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO,
        });
        return;
      }

      if (action === 'create_seal' || action === 'edit_seal') {
        const permKey: ServerAdminGranularKey =
          action === 'create_seal' ? 'registerInstitutionalSeals' : 'editInstitutionalSeals';
        if (!canDoGranular(permKey)) {
          res.status(403).json({
            error:
              action === 'create_seal'
                ? 'No posee permiso granular para registrar sellos institucionales.'
                : 'No posee permiso granular para editar sellos institucionales o sustituir su imagen.',
          });
          return;
        }

        const sealId = String(body.sealId || '').trim();
        const ownerActorId = String(body.ownerActorId || '').trim();
        const label = String(body.label || '').trim();
        const purpose = String(body.purpose || '').trim();
        const status = String(body.status || 'active').trim();
        const ownerTransferReason = String(body.ownerTransferReason || '').trim();
        const validUntil = String(body.validUntil || '').trim();

        if (label.length < 2 || purpose.length < 2) {
          res.status(400).json({ error: 'Nombre y propósito del sello deben tener al menos 2 caracteres.' });
          return;
        }
        if (!ownerActorId) {
          res.status(400).json({ error: 'Debe especificar un titular válido para el sello.' });
          return;
        }
        if (!['active', 'disabled', 'suspended', 'revoked', 'expired', 'archived'].includes(status)) {
          res.status(400).json({ error: 'Estado de sello inválido.' });
          return;
        }
        const dateError = validateDates(body.validFrom, body.validUntil);
        if (dateError) {
          res.status(400).json({ error: dateError });
          return;
        }

        const targetOwner = await fetchFirestoreRestDoc('issuingActors', ownerActorId, rawBearerToken);
        if (!targetOwner || String(targetOwner.status || '') === 'archived' || String(targetOwner.status || '') === 'revoked') {
          res.status(400).json({
            error: 'La entidad/autoridad titular seleccionada no existe o está revocada/archivada.',
          });
          return;
        }

        let ownerTransferred = false;
        let previousOwnerActorId = ownerActorId;
        let previousOwnerName = String(targetOwner.name || '');
        let previousStatus = status;

        if (action === 'edit_seal') {
          if (!sealId) {
            res.status(400).json({ error: 'Falta sealId.' });
            return;
          }
          const existing = await fetchFirestoreRestDoc('institutionalSeals', sealId, rawBearerToken);
          if (!existing) {
            res.status(404).json({ error: 'El sello institucional solicitado no fue encontrado.' });
            return;
          }
          previousStatus = String(existing.status || 'active');
          previousOwnerActorId = String(existing.ownerActorId || '');
          previousOwnerName = String(existing.ownerName || '');
          if (previousOwnerActorId !== ownerActorId) {
            ownerTransferred = true;
            if (ownerTransferReason.length < 5) {
              res.status(400).json({
                error:
                  'La reasignación de titularidad del sello requiere una justificación explícita (mínimo 5 caracteres).',
              });
              return;
            }
          }
        }

        if (status === 'active') {
          const reactErr = await validateResourceReactivation({
            resourceLabel: label,
            previousStatus: action === 'edit_seal' ? previousStatus : 'new',
            nextStatus: status,
            ownerActorId,
            validUntil,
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
          serverNowISO,
        });
        return;
      }

      if (action === 'seal_state') {
        if (!canDoGranular('suspendReactivateIssuingResources')) {
          res.status(403).json({
            error: 'No posee permiso granular para deshabilitar, suspender, reactivar, revocar o archivar sellos.',
          });
          return;
        }
        const sealId = String(body.sealId || '').trim();
        const nextStatus = String(body.nextStatus || '').trim();
        const reason = String(body.reason || '').trim();
        if (
          !sealId ||
          !['active', 'disabled', 'suspended', 'revoked', 'expired', 'archived'].includes(nextStatus)
        ) {
          res.status(400).json({ error: 'Parámetros inválidos para el estado del sello.' });
          return;
        }
        if (reason.length < 3) {
          res.status(400).json({ error: 'Indique el motivo del cambio de estado (mínimo 3 caracteres).' });
          return;
        }
        const existing = await fetchFirestoreRestDoc('institutionalSeals', sealId, rawBearerToken);
        if (!existing) {
          res.status(404).json({ error: 'El sello institucional solicitado no existe.' });
          return;
        }
        const effFrom = body.validFrom !== undefined ? body.validFrom : existing.validFrom;
        const effUntil = body.validUntil !== undefined ? body.validUntil : existing.validUntil;
        const dateError = validateDates(effFrom, effUntil);
        if (dateError) {
          res.status(400).json({ error: dateError });
          return;
        }

        const prevStatus = String(existing.status || 'active');
        if (nextStatus === 'active') {
          const reactErr = await validateResourceReactivation({
            resourceLabel: String(existing.label || sealId),
            previousStatus: prevStatus,
            nextStatus,
            ownerActorId: String(existing.ownerActorId || ''),
            validUntil: String(effUntil || ''),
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
          serverNowISO,
        });
        return;
      }

      if (action === 'delete_seal') {
        if (!canDoGranular('deleteIssuingResources')) {
          res.status(403).json({
            error:
              'Permiso denegado: la eliminación definitiva de sellos requiere el permiso granular «Eliminar recursos sin uso».',
          });
          return;
        }
        const sealId = String(body.sealId || '').trim();
        if (!sealId) {
          res.status(400).json({ error: 'Falta sealId.' });
          return;
        }
        const existing = await fetchFirestoreRestDoc('institutionalSeals', sealId, rawBearerToken);
        if (!existing) {
          res.status(404).json({ error: 'El sello institucional no fue encontrado.' });
          return;
        }
        const dep = await inspectCentroFirmasDependencies('seal', sealId, rawBearerToken);
        if (!dep.ok) {
          res.status(502).json({ error: dep.error });
          return;
        }
        if (!dep.report.canDelete) {
          res.status(409).json({
            error:
              'No puede eliminar este sello porque ha sido utilizado en documentos o plantillas de servicios. Utilice deshabilitar, suspender, revocar o archivar.',
            report: dep.report,
          });
          return;
        }
        res.json({
          ok: true,
          report: dep.report,
          operatorName,
          operatorEmail,
          adminAccountLabel,
          serverNowISO,
        });
        return;
      }

      res.status(400).json({ error: `Acción no reconocida para Centro de Firmas y Sellos: ${action}` });
    },
  );

  return router;
}
