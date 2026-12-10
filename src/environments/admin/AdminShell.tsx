import { Suspense, lazy, useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpenCheck,
  BriefcaseBusiness,
  CheckCircle2,
  ClipboardList,
  Copy,
  FileText,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Lock,
  LogIn,
  LogOut,
  Mail,
  MailCheck,
  Megaphone,
  Menu,
  Newspaper,
  Scale,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Tags,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { CoatOfArmsSlot } from '../../components/layout/CoatOfArmsSlot';
import { LoadingState } from '../../components/ui/LoadingState';
import { useI18n } from '../../i18n';
import { useFirebase } from '../../lib/firebase/FirebaseProvider';
import {
  ADMIN_CATEGORY_LABELS,
  completeInitialMasterSetup,
  completeMasterRecovery,
  normalizeAdminCategory,
} from '../../lib/firebase/services/adminService';
import type { AdminModuleId } from '../../types/navigation';
import type { AdminModuleKey } from '../../types/portal';
const AdminDashboardModule = lazy(() =>
  import('./modules/AdminDashboardModule').then((m) => ({
    default: m.AdminDashboardModule,
  })),
);
const ApplicationsModule = lazy(() =>
  import('./modules/ApplicationsModule').then((m) => ({
    default: m.ApplicationsModule,
  })),
);
const AuthoritiesModule = lazy(() =>
  import('./modules/AuthoritiesModule').then((m) => ({
    default: m.AuthoritiesModule,
  })),
);
const CallsModule = lazy(() =>
  import('./modules/CallsModule').then((m) => ({ default: m.CallsModule })),
);
const CentroFirmasSellosModule = lazy(() =>
  import('./modules/CentroFirmasSellosModule').then((m) => ({
    default: m.CentroFirmasSellosModule,
  })),
);
const CommunicationsModule = lazy(() =>
  import('./modules/CommunicationsModule').then((m) => ({
    default: m.CommunicationsModule,
  })),
);
const DocumentsModule = lazy(() =>
  import('./modules/DocumentsModule').then((m) => ({
    default: m.DocumentsModule,
  })),
);
const LawsModule = lazy(() =>
  import('./modules/LawsModule').then((m) => ({ default: m.LawsModule })),
);
const NewspaperModule = lazy(() =>
  import('./modules/NewspaperModule').then((m) => ({
    default: m.NewspaperModule,
  })),
);
const RegistryModule = lazy(() =>
  import('./modules/RegistryModule').then((m) => ({ default: m.RegistryModule })),
);
const SettingsModule = lazy(() =>
  import('./modules/SettingsModule').then((m) => ({ default: m.SettingsModule })),
);
const StatusesModule = lazy(() =>
  import('./modules/StatusesModule').then((m) => ({ default: m.StatusesModule })),
);

interface AdminShellProps {
  moduleId: AdminModuleId;
  coatOfArmsUrl?: string;
  onNavigate: (path: string) => void;
}

const ADMIN_MODULE_IDS: AdminModuleId[] = [
  'panel',
  'solicitudes',
  'documentos',
  'leyes',
  'convocatorias',
  'periodico-admin',
  'comunicados',
  'centro-firmas-sellos',
  'autoridades',
  'registro',
  'estados-institucionales',
  'configuracion',
];

const ROUTE_TO_PERMISSION_KEY: Record<AdminModuleId, AdminModuleKey> = {
  panel: 'dashboard',
  solicitudes: 'applications',
  documentos: 'documents',
  leyes: 'laws',
  convocatorias: 'calls',
  'periodico-admin': 'newspaper',
  comunicados: 'communications',
  'centro-firmas-sellos': 'documentary_office',
  autoridades: 'authorities',
  registro: 'registry',
  'estados-institucionales': 'statuses',
  configuracion: 'settings',
};

const MODULE_ICONS: Record<AdminModuleId, typeof LayoutDashboard> = {
  panel: LayoutDashboard,
  solicitudes: ClipboardList,
  documentos: FileText,
  leyes: Scale,
  convocatorias: Megaphone,
  'periodico-admin': Newspaper,
  comunicados: Mail,
  'centro-firmas-sellos': BookOpenCheck,
  autoridades: Landmark,
  registro: Users,
  'estados-institucionales': Tags,
  configuracion: Settings,
};

function StandaloneAdminGateFrame({
  coatOfArmsUrl,
  onNavigate,
  children,
}: {
  coatOfArmsUrl?: string;
  onNavigate: (path: string) => void;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen w-full overflow-x-clip flex flex-col bg-sovereign-blue text-white">
      <header className="border-b border-white/15 bg-navy-deep/70 backdrop-blur-md">
        <div className="mx-auto max-w-6xl px-3.5 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="rounded-[4px] bg-white p-1 shrink-0">
              <CoatOfArmsSlot src={coatOfArmsUrl || undefined} variant="compact" />
            </div>
            <div className="min-w-0">
              <p className="font-serif text-sm sm:text-lg font-semibold text-white truncate">
                Administración Institucional
              </p>
              <p className="text-[10px] sm:text-[11px] uppercase tracking-widest text-gold-trim truncate">
                Ducanado Republicano Samaritano Soberano de Unifexia
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-1.5 rounded-[4px] border border-white/20 bg-white/10 px-2.5 sm:px-3.5 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Portal público</span>
          </button>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-3.5 sm:px-6 lg:px-8 py-8 sm:py-12 min-w-0">
        <div className="w-full max-w-2xl min-w-0 text-ink">{children}</div>
      </main>
    </div>
  );
}

export function AdminShell({ moduleId, coatOfArmsUrl, onNavigate }: AdminShellProps) {
  const { t } = useI18n();
  const {
    user,
    adminRecord,
    adminCategory,
    isRootAdmin,
    isAnyAdmin,
    backendAdminVerified,
    isAdminCheckComplete,
    setupStatus,
    emailVerificationRequired,
    hasModulePermission,
    verifyBackendModuleAccess,
    refreshAdminAuthorization,
    sendVerificationEmailToCurrentUser,
    reloadCurrentUser,
    isAuthReady,
    isSigningIn,
    authError,
    signInWithGoogle,
    signInWithEmail,
    signOutUser,
    clearAuthError,
  } = useFirebase();

  const [mobileAdminDrawerOpen, setMobileAdminDrawerOpen] = useState(false);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [loginError, setLoginError] = useState<string | null>(null);
  const [backendModuleChecking, setBackendModuleChecking] = useState(false);
  const [backendModuleAllowed, setBackendModuleAllowed] = useState<boolean | null>(null);

  // Verificación de correo
  const [verificationMsg, setVerificationMsg] = useState<string | null>(null);
  const [verificationBusy, setVerificationBusy] = useState(false);

  // Configuración inicial controlada del primer Administrador Maestro
  const [setupOperatorName, setSetupOperatorName] = useState('');
  const [setupRecoveryEmail, setSetupRecoveryEmail] = useState('');
  const [setupBootstrapSecret, setSetupBootstrapSecret] = useState('');
  const [setupBusy, setSetupBusy] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [generatedRecoveryKey, setGeneratedRecoveryKey] = useState<string | null>(null);
  const [recoveryKeySavedAck, setRecoveryKeySavedAck] = useState(false);

  // Recuperación controlada
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryKeyInput, setRecoveryKeyInput] = useState('');
  const [recoveryOperatorName, setRecoveryOperatorName] = useState('');
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [rotatedRecoveryKey, setRotatedRecoveryKey] = useState<string | null>(null);

  const activeModule = t.adminPanel.modules[moduleId];
  const activePermissionKey = ROUTE_TO_PERMISSION_KEY[moduleId];
  const hasVerifiedAdminSession = Boolean(
    isAuthReady && isAdminCheckComplete && user && isAnyAdmin && backendAdminVerified,
  );
  const isMasterOnlyRoute =
    activePermissionKey === 'authorities' || activePermissionKey === 'settings';
  const canAccessActive =
    hasVerifiedAdminSession &&
    (!isMasterOnlyRoute || isRootAdmin) &&
    hasModulePermission(activePermissionKey) &&
    backendModuleAllowed === true;

  useEffect(() => {
    if (user?.email && !setupRecoveryEmail) {
      setSetupRecoveryEmail(user.email);
    }
    if (user?.displayName && !setupOperatorName) {
      setSetupOperatorName(user.displayName);
    }
  }, [user, setupRecoveryEmail, setupOperatorName]);

  useEffect(() => {
    let active = true;
    if (!hasVerifiedAdminSession) {
      setBackendModuleAllowed(false);
      setBackendModuleChecking(false);
      return;
    }

    setBackendModuleChecking(true);
    void verifyBackendModuleAccess(activePermissionKey).then((allowed) => {
      if (!active) return;
      setBackendModuleAllowed(allowed);
      setBackendModuleChecking(false);
    });

    return () => {
      active = false;
    };
  }, [hasVerifiedAdminSession, activePermissionKey, verifyBackendModuleAccess]);

  const handleEmailLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    clearAuthError();
    try {
      await signInWithEmail(emailInput, passwordInput);
    } catch (err) {
      setLoginError(
        err instanceof Error
          ? err.message
          : 'No fue posible iniciar sesión administrativa.',
      );
    }
  };

  const handleResendVerification = async () => {
    setVerificationBusy(true);
    setVerificationMsg(null);
    try {
      await sendVerificationEmailToCurrentUser();
      setVerificationMsg(
        'Correo de verificación enviado. Revise su bandeja y luego presione "Ya verifiqué — Reintentar".',
      );
    } catch (err) {
      setVerificationMsg(
        err instanceof Error ? err.message : 'No se pudo reenviar el correo.',
      );
    } finally {
      setVerificationBusy(false);
    }
  };

  const handleInitialSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSetupBusy(true);
    setSetupError(null);
    try {
      const result = await completeInitialMasterSetup({
        operatorName: setupOperatorName,
        recoveryEmail: setupRecoveryEmail || user?.email || '',
        bootstrapSecret: setupBootstrapSecret,
      });
      setGeneratedRecoveryKey(result.recoveryKey);
    } catch (err) {
      setSetupError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar el establecimiento inicial.',
      );
    } finally {
      setSetupBusy(false);
    }
  };

  const handleMasterRecoverySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryBusy(true);
    setRecoveryError(null);
    try {
      const result = await completeMasterRecovery({
        recoveryKey: recoveryKeyInput,
        operatorName: recoveryOperatorName || user?.displayName || 'Operador de Recuperación',
      });
      setRotatedRecoveryKey(result.newRecoveryKey);
    } catch (err) {
      setRecoveryError(
        err instanceof Error ? err.message : 'No se pudo validar la recuperación.',
      );
    } finally {
      setRecoveryBusy(false);
    }
  };

  if (!isAuthReady || !isAdminCheckComplete || !setupStatus.checked) {
    return (
      <StandaloneAdminGateFrame coatOfArmsUrl={coatOfArmsUrl} onNavigate={onNavigate}>
        <div className="rounded-[4px] border border-hairline bg-surface p-5 sm:p-8">
          <LoadingState message="Verificando autorización administrativa en servidor..." />
        </div>
      </StandaloneAdminGateFrame>
    );
  }

  // 1. Pantalla de inicio de sesión administrativo separada
  if (!user) {
    return (
      <StandaloneAdminGateFrame coatOfArmsUrl={coatOfArmsUrl} onNavigate={onNavigate}>
        <section className="rounded-[4px] border border-hairline border-t-4 border-t-gold-trim bg-surface p-5 sm:p-8 space-y-6 shadow-[0_16px_40px_rgba(0,0,0,0.22)]">
          <div className="space-y-2">
            <p className="text-xs uppercase tracking-widest text-gold font-semibold flex items-center gap-2">
              <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Portal Administrativo Independiente</span>
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-ink break-words">
              {t.adminPanel.authRequiredTitle}
            </h1>
            <p className="text-sm leading-relaxed text-ink-muted">
              {t.adminPanel.authRequiredBody} Las cuentas administrativas operan en un entorno separado del portal público y de «Mi Espacio», y no admiten registro abierto.
            </p>
            {!setupStatus.setupLocked && (
              <div className="rounded-[4px] border border-accent/30 bg-accent-soft/50 p-3.5 text-xs text-ink leading-relaxed">
                Estado inicial del sistema: <strong>Configuración inicial pendiente</strong>. Inicie sesión con la cuenta institucional autorizada para establecer al primer <strong>Administrador maestro</strong>.
              </div>
            )}
          </div>

          {(authError || loginError) && (
            <div className="rounded-[4px] border border-danger/30 bg-surface-muted px-4 py-3 text-sm text-danger flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <span className="break-words">{authError || loginError}</span>
              <button
                type="button"
                onClick={() => {
                  clearAuthError();
                  setLoginError(null);
                }}
                className="text-xs underline shrink-0 self-start sm:self-auto"
              >
                Ocultar
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3.5">
            <button
              type="button"
              disabled={isSigningIn}
              onClick={() => void signInWithGoogle()}
              className="rounded-[4px] w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-3 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors whitespace-normal sm:whitespace-nowrap text-center min-h-[44px]"
            >
              <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {isSigningIn
                  ? t.navigation.actions.signingIn
                  : t.navigation.actions.signInGoogle}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="rounded-[4px] w-full sm:w-auto px-5 py-3 text-sm font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted transition-colors whitespace-normal sm:whitespace-nowrap text-center min-h-[44px]"
            >
              {t.navigation.actions.returnHome}
            </button>
          </div>

          <form
            onSubmit={handleEmailLogin}
            className="border-t border-hairline pt-6 space-y-4"
          >
            <p className="text-xs uppercase tracking-widest text-ink-muted font-medium">
              Acceso administrativo con correo verificado y contraseña
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Correo electrónico institucional
                </label>
                <input
                  type="email"
                  required
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
              <div>
                <label className="block text-xs text-ink-muted mb-1">Contraseña</label>
                <input
                  type="password"
                  required
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  className="rounded-[4px] w-full border border-hairline bg-canvas px-3 py-2 text-sm min-h-[42px]"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={isSigningIn}
              className="rounded-[4px] px-5 py-2.5 text-sm font-medium border border-hairline bg-surface-muted text-ink hover:bg-canvas disabled:opacity-60 min-h-[42px]"
            >
              Verificar credenciales administrativas
            </button>
          </form>
        </section>
      </StandaloneAdminGateFrame>
    );
  }

  // 2. Verificación de correo requerida
  if (emailVerificationRequired) {
    return (
      <StandaloneAdminGateFrame coatOfArmsUrl={coatOfArmsUrl} onNavigate={onNavigate}>
        <section className="rounded-[4px] border border-gold-border bg-surface p-5 sm:p-8 space-y-5 shadow-[0_16px_40px_rgba(0,0,0,0.22)]">
          <div className="flex items-center gap-2.5 text-ink">
            <MailCheck className="h-5 w-5 text-accent shrink-0" aria-hidden="true" />
            <h1 className="font-serif text-2xl sm:text-3xl font-semibold break-words">
              Verificación de Correo Requerida
            </h1>
          </div>
          <p className="text-sm text-ink-muted leading-relaxed break-words">
            La sesión iniciada con <strong className="break-all">{user.email}</strong> aún no tiene el correo electrónico verificado en Firebase Authentication. Por seguridad, tanto la autorización administrativa como las reglas de base de datos exigen verificación previa del correo.
          </p>
          {verificationMsg && (
            <div className="rounded-[4px] border border-hairline bg-surface-muted p-3.5 text-xs text-ink">
              {verificationMsg}
            </div>
          )}
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              disabled={verificationBusy}
              onClick={() => void handleResendVerification()}
              className="rounded-[4px] px-4 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
            >
              Enviar correo de verificación
            </button>
            <button
              type="button"
              onClick={() => void reloadCurrentUser()}
              className="rounded-[4px] px-4 py-2.5 text-sm font-medium border border-hairline bg-surface-muted hover:bg-canvas"
            >
              Ya verifiqué — Reintentar
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="rounded-[4px] px-4 py-2.5 text-sm font-medium border border-hairline bg-surface hover:bg-surface-muted"
            >
              Cerrar sesión
            </button>
          </div>
        </section>
      </StandaloneAdminGateFrame>
    );
  }

  // 3. Establecimiento inicial del primer Administrador Maestro
  if (!isAnyAdmin && !setupStatus.setupLocked && setupStatus.eligibleForInitialSetup) {
    if (generatedRecoveryKey) {
      return (
        <StandaloneAdminGateFrame coatOfArmsUrl={coatOfArmsUrl} onNavigate={onNavigate}>
          <section className="rounded-[4px] border border-accent/40 bg-surface p-5 sm:p-8 space-y-6 shadow-[0_16px_40px_rgba(0,0,0,0.22)]">
            <div className="flex items-center gap-2.5 text-green">
              <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden="true" />
              <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-ink break-words">
                Administrador Maestro Establecido y Bloqueo Activado
              </h1>
            </div>
            <p className="text-sm text-ink-muted leading-relaxed">
              La cuenta administrativa institucional <strong>Administración</strong> (categoría <strong>Administrador maestro</strong>) quedó registrada y el flujo de configuración inicial ha quedado <strong>permanentemente bloqueado</strong>.
            </p>
            <div className="rounded-[4px] border border-gold-border bg-surface-muted p-5 space-y-3">
              <p className="text-xs uppercase tracking-widest text-gold font-semibold">
                Clave Única de Recuperación de Emergencia (guárdela fuera del sistema)
              </p>
              <div className="flex flex-wrap items-center justify-between gap-3 bg-surface border border-hairline px-4 py-3">
                <code className="font-mono text-sm font-semibold text-ink break-all">
                  {generatedRecoveryKey}
                </code>
                <button
                  type="button"
                  onClick={() => void navigator.clipboard?.writeText(generatedRecoveryKey)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Copiar</span>
                </button>
              </div>
              <p className="text-xs text-ink-muted leading-relaxed">
                Esta clave no volverá a mostrarse en pantalla. Se almacena únicamente mediante hash criptográfico <code>scrypt</code> en el servidor para recuperación controlada en el correo designado ({setupRecoveryEmail || user.email}).
              </p>
            </div>
            <label className="flex items-center gap-2.5 text-sm text-ink">
              <input
                type="checkbox"
                checked={recoveryKeySavedAck}
                onChange={(e) => setRecoveryKeySavedAck(e.target.checked)}
              />
              <span>Confirmo que he resguardado la clave de recuperación en lugar seguro.</span>
            </label>
            <button
              type="button"
              disabled={!recoveryKeySavedAck}
              onClick={() => void refreshAdminAuthorization()}
              className="rounded-[4px] px-5 py-3 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-50"
            >
              Acceder al Portal Administrativo
            </button>
          </section>
        </StandaloneAdminGateFrame>
      );
    }

    return (
      <StandaloneAdminGateFrame coatOfArmsUrl={coatOfArmsUrl} onNavigate={onNavigate}>
        <section className="rounded-[4px] border border-hairline border-t-4 border-t-gold-trim bg-surface p-5 sm:p-8 space-y-6 shadow-[0_16px_40px_rgba(0,0,0,0.22)]">
          <div className="space-y-2">
            <p className="text-xs uppercase tracking-widest text-gold font-semibold flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Inicialización Controlada de Seguridad</span>
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-ink break-words">
              Establecer Primer Administrador Maestro
            </h1>
            <p className="text-sm text-ink-muted leading-relaxed break-words">
              Sesión verificada: <strong className="break-all">{user.email}</strong>. Esta operación creará la cuenta institucional <strong>Administración</strong> con categoría <strong>Administrador maestro</strong>, registrará al operador responsable para trazabilidad y bloqueará permanentemente este asistente inicial.
            </p>
          </div>

          {setupError && (
            <div className="rounded-[4px] border border-danger/30 bg-surface-muted p-4 text-sm text-danger">
              {setupError}
            </div>
          )}

          <form onSubmit={handleInitialSetupSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">
                Nombre del operador humano autorizado responsable *
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={120}
                value={setupOperatorName}
                onChange={(e) => setSetupOperatorName(e.target.value)}
                placeholder="Ej. Responsable de Cancillería Digital"
                className="rounded-[4px] w-full border border-hairline bg-canvas px-3.5 py-2.5 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">
                Correo electrónico designado para recuperación controlada *
              </label>
              <input
                type="email"
                required
                value={setupRecoveryEmail}
                onChange={(e) => setSetupRecoveryEmail(e.target.value)}
                className="rounded-[4px] w-full border border-hairline bg-canvas px-3.5 py-2.5 text-sm"
              />
            </div>

            {setupStatus.bootstrapSecretRequired && (
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">
                  Clave de inicialización del entorno (ADMIN_BOOTSTRAP_SECRET) *
                </label>
                <input
                  type="password"
                  required
                  value={setupBootstrapSecret}
                  onChange={(e) => setSetupBootstrapSecret(e.target.value)}
                  className="rounded-[4px] w-full border border-hairline bg-canvas px-3.5 py-2.5 text-sm font-mono"
                />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="submit"
                disabled={setupBusy}
                className="rounded-[4px] px-5 py-3 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
              >
                {setupBusy
                  ? 'Inicializando y bloqueando...'
                  : 'Confirmar y bloquear configuración inicial'}
              </button>
              <button
                type="button"
                onClick={() => void signOutUser()}
                className="rounded-[4px] px-4 py-3 text-sm font-medium border border-hairline bg-surface hover:bg-surface-muted"
              >
                Cerrar sesión
              </button>
            </div>
          </form>
        </section>
      </StandaloneAdminGateFrame>
    );
  }

  // 4. Denegación 403 + recuperación controlada
  if (!isAnyAdmin || !backendAdminVerified) {
    if (rotatedRecoveryKey) {
      return (
        <StandaloneAdminGateFrame coatOfArmsUrl={coatOfArmsUrl} onNavigate={onNavigate}>
          <section className="rounded-[4px] border border-accent/40 bg-surface p-5 sm:p-8 space-y-5 shadow-[0_16px_40px_rgba(0,0,0,0.22)]">
            <h1 className="font-serif text-2xl sm:text-3xl font-semibold text-ink break-words">
              Acceso de Administrador Maestro Restaurado
            </h1>
            <p className="text-sm text-ink-muted">
              La clave anterior fue consumida y reemplazada automáticamente por una nueva clave de recuperación de un solo uso:
            </p>
            <div className="rounded-[4px] border border-gold-border bg-surface-muted p-4">
              <code className="font-mono text-sm font-semibold text-ink break-all">
                {rotatedRecoveryKey}
              </code>
            </div>
            <button
              type="button"
              onClick={() => void refreshAdminAuthorization()}
              className="rounded-[4px] px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover"
            >
              Ingresar al Portal Administrativo
            </button>
          </section>
        </StandaloneAdminGateFrame>
      );
    }

    return (
      <StandaloneAdminGateFrame coatOfArmsUrl={coatOfArmsUrl} onNavigate={onNavigate}>
        <section className="rounded-[4px] border border-danger/30 bg-surface p-5 sm:p-8 space-y-5 shadow-[0_16px_40px_rgba(0,0,0,0.22)]">
          <div className="flex items-center gap-2.5 text-danger">
            <ShieldAlert className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h1 className="font-serif text-2xl sm:text-3xl font-semibold">403 · Acceso Denegado</h1>
          </div>
          <p className="text-sm text-ink-muted leading-relaxed break-words">
            La cuenta autenticada (<strong className="break-all">{user.email}</strong>) no cuenta con autorización administrativa activa verificada en el servidor. Una cuenta ciudadana, registrada, política, nobiliaria, eclesiástica o militar no otorga por sí misma acceso administrativo.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <button
              type="button"
              onClick={() => onNavigate('/mi-espacio')}
              className="rounded-[4px] px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors"
            >
              Ir a Mi Espacio
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="rounded-[4px] px-5 py-2.5 text-sm font-medium border border-hairline bg-surface hover:bg-surface-muted transition-colors"
            >
              Cerrar sesión
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="rounded-[4px] px-5 py-2.5 text-sm font-medium border border-hairline bg-surface hover:bg-surface-muted transition-colors"
            >
              {t.navigation.actions.returnHome}
            </button>
          </div>

          {setupStatus.setupLocked && (
            <div className="border-t border-hairline pt-4">
              <button
                type="button"
                onClick={() => setRecoveryOpen((v) => !v)}
                className="inline-flex items-center gap-2 text-xs text-ink-muted hover:text-ink underline"
              >
                <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Recuperación controlada de Administrador Maestro</span>
              </button>

              {recoveryOpen && (
                <form
                  onSubmit={handleMasterRecoverySubmit}
                  className="mt-4 rounded-[4px] border border-hairline bg-surface-muted p-5 space-y-4"
                >
                  <p className="text-xs text-ink-muted leading-relaxed break-words">
                    Disponible únicamente si su correo verificado (<span className="break-all">{user.email}</span>) coincide con el correo de recuperación designado y proporciona la clave criptográfica vigente.
                  </p>
                  {recoveryError && (
                    <div className="rounded-[4px] border border-danger/30 bg-surface p-3 text-xs text-danger">
                      {recoveryError}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-ink-muted mb-1">
                        Clave de recuperación *
                      </label>
                      <input
                        type="text"
                        required
                        value={recoveryKeyInput}
                        onChange={(e) => setRecoveryKeyInput(e.target.value)}
                        placeholder="UNX-REC-..."
                        className="rounded-[4px] w-full border border-hairline bg-surface px-3 py-2 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-ink-muted mb-1">
                        Operador responsable *
                      </label>
                      <input
                        type="text"
                        required
                        value={recoveryOperatorName}
                        onChange={(e) => setRecoveryOperatorName(e.target.value)}
                        placeholder="Nombre del operador"
                        className="rounded-[4px] w-full border border-hairline bg-surface px-3 py-2 text-xs"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={recoveryBusy}
                    className="rounded-[4px] px-4 py-2 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                  >
                    {recoveryBusy ? 'Validando...' : 'Restaurar acceso maestro'}
                  </button>
                </form>
              )}
            </div>
          )}
        </section>
      </StandaloneAdminGateFrame>
    );
  }

  // 5. PORTAL ADMINISTRATIVO INDEPENDIENTE (Autenticado y verificado en servidor)
  const permittedModules = ADMIN_MODULE_IDS.filter((id) => {
    const permKey = ROUTE_TO_PERMISSION_KEY[id];
    if ((permKey === 'authorities' || permKey === 'settings') && !isRootAdmin) {
      return false;
    }
    return hasModulePermission(permKey);
  });
  const resolvedCategory = adminCategory || normalizeAdminCategory(adminRecord);
  const categoryLabel = ADMIN_CATEGORY_LABELS[resolvedCategory];

  const renderSidebarBody = (closeDrawer?: () => void) => (
    <div className="flex flex-col h-full bg-sovereign-blue text-white">
      {/* Cabecera institucional de la consola */}
      <div className="px-5 py-5 border-b border-white/12 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <div className="rounded-[4px] bg-white p-1 shrink-0">
              <CoatOfArmsSlot src={coatOfArmsUrl || undefined} variant="compact" />
            </div>
            <div className="min-w-0">
              <p className="font-serif text-lg font-semibold leading-tight text-white truncate">
                Administración
              </p>
              <p className="text-[10px] uppercase tracking-widest text-gold-trim truncate">
                Ducanado Republicano Samaritano Soberano de Unifexia
              </p>
            </div>
          </div>
          {closeDrawer && (
            <button
              type="button"
              onClick={closeDrawer}
              aria-label="Cerrar menú administrativo"
              className="rounded-[4px] inline-flex items-center justify-center h-9 w-9 border border-white/20 text-white hover:bg-white/10 shrink-0"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="rounded-[4px] border border-white/15 bg-white/8 px-3 py-2.5 space-y-1">
          <p className="text-[11px] uppercase tracking-wider text-gold-trim font-semibold">
            {categoryLabel}
          </p>
          <p className="text-xs font-medium text-white truncate">
            {adminRecord?.displayName || 'Administración'}
          </p>
          <p className="text-[11px] text-slate-300 truncate">
            Operador: {adminRecord?.operatorName || user.email}
          </p>
        </div>
      </div>

      {/* Navegación exclusiva de módulos administrativos autorizados */}
      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        <p className="px-3 pb-1.5 text-[10px] uppercase tracking-widest text-slate-300 font-semibold">
          {t.adminPanel.modulesHeading}
        </p>
        <nav aria-label={t.adminPanel.modulesHeading} className="space-y-1">
          {permittedModules.map((id) => {
            const mod = t.adminPanel.modules[id];
            const Icon = MODULE_ICONS[id];
            const isActive = id === moduleId;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onNavigate(mod.path);
                  if (closeDrawer) closeDrawer();
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full text-left rounded-[4px] px-3 py-2.5 transition-colors flex items-center justify-between gap-2.5 ${
                  isActive
                    ? 'bg-white text-navy-deep font-semibold shadow-sm'
                    : 'text-slate-100 hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      isActive ? 'text-accent' : 'text-gold-trim'
                    }`}
                    aria-hidden="true"
                  />
                  <span className="text-xs sm:text-[13px] truncate">{mod.title}</span>
                </span>
                <span
                  className={`font-mono text-[11px] tabular-nums shrink-0 ${
                    isActive ? 'text-gold font-semibold' : 'text-slate-300'
                  }`}
                >
                  {mod.order}
                </span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Salidas y sesión */}
      <div className="p-3 border-t border-white/12 space-y-1.5 bg-navy-deep/40">
        <button
          type="button"
          onClick={() => {
            onNavigate('/mi-espacio');
            if (closeDrawer) closeDrawer();
          }}
          className="w-full rounded-[4px] px-3 py-2 text-left text-xs font-medium text-slate-100 hover:bg-white/10 transition-colors flex items-center gap-2"
        >
          <UserCog className="h-3.5 w-3.5 text-gold-trim shrink-0" aria-hidden="true" />
          <span>Mi Espacio Administrativo</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onNavigate('/');
            if (closeDrawer) closeDrawer();
          }}
          className="w-full rounded-[4px] px-3 py-2 text-left text-xs font-medium text-slate-200 hover:bg-white/10 transition-colors flex items-center gap-2"
        >
          <ArrowLeft className="h-3.5 w-3.5 text-slate-300 shrink-0" aria-hidden="true" />
          <span>Ver portal público</span>
        </button>

        <button
          type="button"
          onClick={() => void signOutUser()}
          className="w-full rounded-[4px] px-3 py-2 text-left text-xs font-medium text-white bg-white/10 hover:bg-danger/80 transition-colors flex items-center gap-2"
        >
          <LogOut className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t.navigation.actions.signOut}</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen w-full overflow-x-clip flex bg-canvas text-ink">
      {/* Barra lateral fija en escritorio */}
      <aside className="hidden lg:flex lg:w-72 lg:flex-col lg:fixed lg:inset-y-0 border-r border-navy-deep z-30">
        {renderSidebarBody()}
      </aside>

      {/* Menú lateral móvil exclusivo del entorno administrativo */}
      {mobileAdminDrawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-navy-deep/60 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="Navegación administrativa"
        >
          <div className="w-80 max-w-[85vw] h-full shadow-2xl">
            {renderSidebarBody(() => setMobileAdminDrawerOpen(false))}
          </div>
          <div
            className="flex-1"
            onClick={() => setMobileAdminDrawerOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Área operativa derecha */}
      <div className="lg:pl-72 flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 h-16 bg-surface border-b border-hairline px-3.5 sm:px-8 flex items-center justify-between gap-2 sm:gap-4 shadow-[0_1px_6px_rgba(9,29,58,0.04)]">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileAdminDrawerOpen(true)}
              aria-label="Abrir navegación administrativa"
              className="lg:hidden rounded-[4px] inline-flex items-center justify-center h-10 w-10 border border-hairline bg-surface-muted text-ink hover:bg-canvas shrink-0"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] uppercase tracking-wider text-ink-muted">
                <span className="text-accent font-semibold">Administración Institucional</span>
                <span aria-hidden="true">/</span>
                <span className="hidden sm:inline text-gold font-semibold">
                  {categoryLabel}
                </span>
                <span aria-hidden="true" className="hidden sm:inline">
                  /
                </span>
                <span className="font-mono tabular-nums">
                  Módulo {activeModule.order}
                </span>
              </div>
              <p className="font-serif text-lg sm:text-xl font-semibold text-ink truncate leading-tight">
                {activeModule.title}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('/mi-espacio')}
              className="hidden sm:inline-flex items-center gap-1.5 rounded-[4px] px-3 py-2 text-xs font-medium border border-hairline bg-surface-muted text-ink hover:border-accent/40 hover:bg-surface transition-colors whitespace-nowrap"
            >
              <UserCog className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              <span>Mi Espacio Administrativo</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/')}
              className="hidden md:inline-flex items-center gap-1.5 rounded-[4px] px-3 py-2 text-xs font-medium border border-hairline bg-surface text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors whitespace-nowrap"
            >
              <span>Portal público</span>
            </button>
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="inline-flex items-center gap-1.5 rounded-[4px] px-2.5 sm:px-3.5 py-2 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover transition-colors whitespace-nowrap"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.navigation.actions.signOut}</span>
            </button>
          </div>
        </header>

        <main className="flex-1 min-w-0 px-3.5 sm:px-8 py-5 sm:py-9 max-w-[1440px] w-full mx-auto space-y-5 sm:space-y-6">
          {/* Cinta de trazabilidad institucional y RBAC */}
          <div className="rounded-[4px] border border-hairline bg-surface px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs text-ink-muted min-w-0">
            <div className="flex items-start sm:items-center gap-2 text-ink min-w-0">
              <Lock className="h-3.5 w-3.5 text-green shrink-0 mt-0.5 sm:mt-0" aria-hidden="true" />
              <span className="min-w-0 break-words">
                <strong className="font-semibold">{t.adminPanel.rbacNoticeTitle}:</strong>{' '}
                Toda operación se asienta en bitácora bajo{' '}
                <strong>{adminRecord?.displayName || 'Administración'}</strong> (
                <span className="break-all">{adminRecord?.operatorEmail || user.email}</span>).
              </span>
            </div>
            <span className="font-mono text-[11px] text-accent shrink-0">
              {permittedModules.length} módulos autorizados
            </span>
          </div>

          <section className="min-w-0 rounded-[4px] border border-hairline bg-surface p-4 sm:p-8 shadow-[0_1px_6px_rgba(9,29,58,0.04)]">
            {backendModuleChecking ? (
              <LoadingState message="Verificando permisos del módulo en servidor..." />
            ) : !canAccessActive ? (
              <div className="rounded-[4px] border border-danger/30 bg-surface-muted p-6 space-y-3">
                <p className="text-sm font-semibold text-danger flex items-center gap-2">
                  <Lock className="h-4 w-4" aria-hidden="true" />
                  <span>403 · Módulo no autorizado para esta categoría administrativa</span>
                </p>
                <p className="text-sm text-ink-muted leading-relaxed">
                  Su categoría (<strong>{categoryLabel}</strong>) o asignación modular no incluye acceso al módulo <strong>{activeModule.title}</strong>.
                </p>
              </div>
            ) : (
              <Suspense fallback={<LoadingState message="Cargando módulo administrativo..." />}>
                {moduleId === 'panel' && (
                  <AdminDashboardModule onNavigate={onNavigate} />
                )}
                {moduleId === 'solicitudes' && <ApplicationsModule />}
                {moduleId === 'documentos' && <DocumentsModule />}
                {moduleId === 'leyes' && <LawsModule />}
                {moduleId === 'convocatorias' && <CallsModule />}
                {moduleId === 'periodico-admin' && <NewspaperModule />}
                {moduleId === 'comunicados' && <CommunicationsModule onNavigate={onNavigate} />}
                {moduleId === 'centro-firmas-sellos' && <CentroFirmasSellosModule />}
                {moduleId === 'autoridades' && isRootAdmin && <AuthoritiesModule />}
                {moduleId === 'registro' && <RegistryModule />}
                {moduleId === 'estados-institucionales' && <StatusesModule />}
                {moduleId === 'configuracion' && isRootAdmin && <SettingsModule />}
              </Suspense>
            )}
          </section>
        </main>
      </div>
    </div>
  );
}
