import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface AdminSecurityState {
  setupLocked: boolean;
  masterAdminUid: string | null;
  masterAdminEmail: string | null;
  recoveryEnabled: boolean;
  recoveryEmail: string | null;
  recoveryKeySalt: string | null;
  recoveryKeyHash: string | null;
  failedRecoveryAttempts: number;
  recoveryLockedUntilMs: number;
  updatedAtISO: string;
}

const DEFAULT_INITIAL_OWNER_EMAIL = 'ducanado.soberano.de.unifexia@gmail.com';
const STATE_FILE_PATH = path.resolve(process.cwd(), '.unifexia-admin-security.json');
const TMP_STATE_FILE_PATH = path.join(os.tmpdir(), '.unifexia-admin-security.json');
const MAX_RECOVERY_ATTEMPTS = 5;
const RECOVERY_COOLDOWN_MS = 15 * 60 * 1000;

let memoryFallbackState: AdminSecurityState | null = null;

function createDefaultState(): AdminSecurityState {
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
    updatedAtISO: new Date().toISOString(),
  };
}

export function getInitialOwnerEmail(): string {
  const envEmail = process.env.ADMIN_INITIAL_OWNER_EMAIL;
  if (envEmail && envEmail.trim().length >= 3) {
    return envEmail.trim().toLowerCase();
  }
  return DEFAULT_INITIAL_OWNER_EMAIL;
}

export function isBootstrapSecretConfigured(): boolean {
  return Boolean(
    process.env.ADMIN_BOOTSTRAP_SECRET && process.env.ADMIN_BOOTSTRAP_SECRET.trim().length > 0,
  );
}

export function verifyBootstrapSecretIfConfigured(candidateSecret: string): boolean {
  const configured = process.env.ADMIN_BOOTSTRAP_SECRET?.trim();
  if (!configured) {
    return true;
  }
  const candidate = candidateSecret.trim();
  if (!candidate) {
    return false;
  }
  const expectedDigest = crypto.createHash('sha256').update(configured).digest();
  const actualDigest = crypto.createHash('sha256').update(candidate).digest();
  return crypto.timingSafeEqual(expectedDigest, actualDigest);
}

export function readAdminSecurityState(): AdminSecurityState {
  for (const candidatePath of [STATE_FILE_PATH, TMP_STATE_FILE_PATH]) {
    try {
      if (fs.existsSync(candidatePath)) {
        const raw = fs.readFileSync(candidatePath, 'utf-8');
        const parsed = JSON.parse(raw) as Partial<AdminSecurityState>;
        return {
          ...createDefaultState(),
          ...parsed,
        };
      }
    } catch {
      // Continuar con respaldo en /tmp o memoria
    }
  }
  return memoryFallbackState ? { ...memoryFallbackState } : createDefaultState();
}

export function writeAdminSecurityState(next: AdminSecurityState): void {
  const payload: AdminSecurityState = {
    ...next,
    updatedAtISO: new Date().toISOString(),
  };
  memoryFallbackState = payload;

  try {
    fs.writeFileSync(STATE_FILE_PATH, JSON.stringify(payload, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
    return;
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code !== 'EROFS' && code !== 'EACCES' && code !== 'EPERM') {
      throw err;
    }
  }

  try {
    fs.writeFileSync(TMP_STATE_FILE_PATH, JSON.stringify(payload, null, 2), {
      encoding: 'utf-8',
      mode: 0o600,
    });
  } catch {
    // En entornos serverless restringidos permanece respaldado en memoryFallbackState
  }
}

function hashSecretScrypt(secret: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret.trim().toUpperCase(), salt, 64).toString('hex');
  return { salt, hash: derived };
}

function generateRecoveryKeyPlaintext(): string {
  const bytes = crypto.randomBytes(24).toString('hex').toUpperCase();
  const groups = bytes.match(/.{1,8}/g) || [bytes];
  return `UNX-REC-${groups.join('-')}`;
}

export function prepareInitialRecoveryCredential(input: {
  masterAdminUid: string;
  masterAdminEmail: string;
  recoveryEmail: string;
}): string {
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
    recoveryLockedUntilMs: 0,
  });
  return recoveryKey;
}

export function markServerSetupLocked(input: {
  masterAdminUid: string;
  masterAdminEmail: string;
}): void {
  const current = readAdminSecurityState();
  writeAdminSecurityState({
    ...current,
    setupLocked: true,
    masterAdminUid: input.masterAdminUid,
    masterAdminEmail: input.masterAdminEmail.trim().toLowerCase(),
  });
}

export function rotateAdminRecoveryKey(input: {
  actorUid: string;
  actorEmail: string;
  recoveryEmail: string;
}): string {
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
    recoveryLockedUntilMs: 0,
  });
  return recoveryKey;
}

export function verifyAndConsumeRecoveryKey(input: {
  candidateKey: string;
  callerUid: string;
  callerEmail: string;
}): { ok: true; newRecoveryKey: string; recoveryEmail: string } | { ok: false; status: number; error: string } {
  const current = readAdminSecurityState();
  const now = Date.now();

  if (current.recoveryLockedUntilMs > now) {
    const minutesLeft = Math.ceil((current.recoveryLockedUntilMs - now) / 60000);
    return {
      ok: false,
      status: 429,
      error: `Recuperación bloqueada temporalmente por intentos fallidos. Reintente en ${minutesLeft} minuto(s).`,
    };
  }

  if (!current.recoveryEnabled || !current.recoveryKeySalt || !current.recoveryKeyHash || !current.recoveryEmail) {
    return {
      ok: false,
      status: 403,
      error: 'No hay una clave de recuperación activa configurada en el servidor.',
    };
  }

  if (input.callerEmail.trim().toLowerCase() !== current.recoveryEmail.trim().toLowerCase()) {
    const attempts = current.failedRecoveryAttempts + 1;
    writeAdminSecurityState({
      ...current,
      failedRecoveryAttempts: attempts,
      recoveryLockedUntilMs: attempts >= MAX_RECOVERY_ATTEMPTS ? now + RECOVERY_COOLDOWN_MS : 0,
    });
    return {
      ok: false,
      status: 403,
      error: 'El correo autenticado no coincide con el correo de recuperación designado.',
    };
  }

  const candidateNormalized = input.candidateKey.trim().toUpperCase();
  if (candidateNormalized.length < 16) {
    return {
      ok: false,
      status: 400,
      error: 'Formato de clave de recuperación inválido.',
    };
  }

  const candidateDerived = crypto.scryptSync(candidateNormalized, current.recoveryKeySalt, 64);
  const storedHashBuf = Buffer.from(current.recoveryKeyHash, 'hex');

  const matches =
    candidateDerived.length === storedHashBuf.length &&
    crypto.timingSafeEqual(candidateDerived, storedHashBuf);

  if (!matches) {
    const attempts = current.failedRecoveryAttempts + 1;
    writeAdminSecurityState({
      ...current,
      failedRecoveryAttempts: attempts,
      recoveryLockedUntilMs: attempts >= MAX_RECOVERY_ATTEMPTS ? now + RECOVERY_COOLDOWN_MS : 0,
    });
    return {
      ok: false,
      status: 403,
      error: 'Clave de recuperación inválida.',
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
    recoveryLockedUntilMs: 0,
  });

  return {
    ok: true,
    newRecoveryKey,
    recoveryEmail: current.recoveryEmail.trim().toLowerCase(),
  };
}
