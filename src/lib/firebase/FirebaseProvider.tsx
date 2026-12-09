import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import {
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  onAuthStateChanged,
  onIdTokenChanged,
  reauthenticateWithCredential,
  sendEmailVerification,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  onSnapshot,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { auth, db, googleProvider } from './config';
import { handleFirestoreError, OperationType } from './errorHandler';
import {
  clearActiveAdminAuditContext,
  normalizeAdminCategory,
  setActiveAdminAuditContext,
} from './services/adminService';
import {
  CENTRO_FIRMAS_GRANULAR_KEYS,
  computeHasEffectiveAdminAccess,
} from '../adminAccess';
import type {
  AdminCategory,
  AdminGranularPermissionKey,
  AdminGranularPermissions,
  AdminModuleKey,
  AdminRegistryRecord,
  UserAccountRecord,
} from '../../types/portal';

export interface AdminSetupStatus {
  setupLocked: boolean;
  bootstrapSecretRequired: boolean;
  eligibleForInitialSetup: boolean;
  checked: boolean;
}

interface BackendAdminVerifyResponse {
  authorized?: boolean;
  isRootAdmin?: boolean;
  adminCategory?: AdminCategory | 'none';
  roleLevel?: AdminCategory | 'none';
  accountType?: 'administrative_institutional' | null;
  displayName?: string | null;
  operatorName?: string | null;
  operatorEmail?: string | null;
  modules?: Record<AdminModuleKey, boolean>;
  granularPermissions?: Partial<AdminGranularPermissions>;
  setupLocked?: boolean;
  needsInitialSetup?: boolean;
  eligibleForInitialSetup?: boolean;
}

interface SetupStatusApiResponse {
  setupLocked?: boolean;
  bootstrapSecretRequired?: boolean;
  eligibleForInitialSetup?: boolean;
}

interface FirebaseContextValue {
  user: User | null;
  accountRecord: UserAccountRecord | null;
  adminRecord: AdminRegistryRecord | null;
  adminCategory: AdminCategory | null;
  isRootAdmin: boolean;
  isAnyAdmin: boolean;
  hasEffectiveAdminAccess: boolean;
  backendAdminVerified: boolean;
  isAdminCheckComplete: boolean;
  setupStatus: AdminSetupStatus;
  emailVerificationRequired: boolean;
  hasModulePermission: (mod: AdminModuleKey) => boolean;
  hasGranularPermission: (perm: AdminGranularPermissionKey) => boolean;
  verifyBackendModuleAccess: (mod: AdminModuleKey) => Promise<boolean>;
  refreshAdminAuthorization: () => Promise<void>;
  sendVerificationEmailToCurrentUser: () => Promise<void>;
  reloadCurrentUser: () => Promise<void>;
  isAuthReady: boolean;
  isSigningIn: boolean;
  serverSessionVerified: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<void>;
  registerWithEmail: (email: string, password: string, displayName: string) => Promise<void>;
  changeUserPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  signOutUser: () => Promise<void>;
  clearAuthError: () => void;
}

const FirebaseContext = createContext<FirebaseContextValue | undefined>(undefined);

function sanitizeDisplayName(rawName: string): string {
  return rawName.trim().slice(0, 120) || 'Usuario registrado';
}

function buildInitialUsername(user: User): string {
  const emailPrefix = (user.email || 'usuario').split('@')[0] || 'usuario';
  const cleaned = emailPrefix.toLowerCase().replace(/[^a-z0-9_.-]/g, '');
  const suffix = user.uid.slice(0, 4).toLowerCase();
  const base = (cleaned.slice(0, 28) || 'usuario').padEnd(3, '0');
  return `${base}_${suffix}`.slice(0, 40);
}

function mapAuthErrorToSpanish(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code: unknown }).code)
      : '';
  switch (code) {
    case 'auth/popup-closed-by-user':
      return 'La ventana de inicio de sesión con Google se cerró antes de completar el acceso (puede ocurrir si cerraste la ventana, si usas un navegador interno de WhatsApp/Telegram o si una extensión/bloqueador o modo privado impidió la comunicación con la ventana emergente). Intenta en Chrome normal permitiendo ventanas emergentes o ingresa con Correo y contraseña.';
    case 'auth/cancelled-popup-request':
      return 'Se canceló la solicitud anterior de ventana emergente porque se abrió otra. Intente una sola vez nuevamente.';
    case 'auth/popup-blocked':
      return 'El navegador bloqueó la ventana emergente de Google. Permita las ventanas emergentes para este sitio e intente de nuevo.';
    case 'auth/unauthorized-domain':
      return 'Este dominio aún no está autorizado en Firebase Authentication. Agréguelo en Firebase Console > Authentication > Settings > Authorized domains.';
    case 'auth/operation-not-allowed':
      return 'El proveedor Correo/Contraseña no está activado aún en Firebase Console. Use el acceso con Google o habilítelo en Authentication > Sign-in method.';
    case 'auth/invalid-email':
      return 'El formato del correo electrónico no es válido.';
    case 'auth/network-request-failed':
      return 'Error de conexión al comunicarse con Firebase Authentication. Verifique su red o bloqueadores de contenido.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Credenciales inválidas. Verifique correo y contraseña.';
    case 'auth/email-already-in-use':
      return 'Ya existe una cuenta registrada con ese correo electrónico.';
    case 'auth/weak-password':
      return 'La contraseña debe tener al menos 6 caracteres.';
    case 'auth/requires-recent-login':
      return 'Por seguridad, vuelva a iniciar sesión antes de modificar su contraseña.';
    case 'auth/too-many-requests':
      return 'Demasiados intentos recientes. Espere unos minutos antes de volver a intentar.';
    default:
      return error instanceof Error
        ? error.message
        : 'No fue posible completar la operación de autenticación.';
  }
}

export function FirebaseProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [accountRecord, setAccountRecord] = useState<UserAccountRecord | null>(null);
  const [adminRecord, setAdminRecord] = useState<AdminRegistryRecord | null>(null);
  const [backendAdminVerified, setBackendAdminVerified] = useState(false);
  const [backendAdminModules, setBackendAdminModules] = useState<
    Record<AdminModuleKey, boolean> | null
  >(null);
  const [backendGranularPermissions, setBackendGranularPermissions] = useState<
    Partial<AdminGranularPermissions> | null
  >(null);
  const [backendAdminCategory, setBackendAdminCategory] = useState<AdminCategory | null>(
    null,
  );
  const [setupStatus, setSetupStatus] = useState<AdminSetupStatus>({
    setupLocked: true,
    bootstrapSecretRequired: false,
    eligibleForInitialSetup: false,
    checked: false,
  });
  const [emailVerificationRequired, setEmailVerificationRequired] = useState(false);
  const [isAdminCheckComplete, setIsAdminCheckComplete] = useState(false);
  const [isAuthReady, setIsAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [serverSessionVerified, setServerSessionVerified] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [sessionNonce, setSessionNonce] = useState(0);

  useEffect(() => {
    async function testConnection() {
      try {
        await getDocFromServer(doc(db, 'test', 'connection'));
      } catch (error) {
        if (error instanceof Error && error.message.includes('the client is offline')) {
          console.error('Verifique la configuración de conexión a Firebase.');
        }
      }
    }
    void testConnection();
  }, []);

  useEffect(() => {
    let unsubUserDoc: (() => void) | null = null;
    let unsubAdminDoc: (() => void) | null = null;
    let mounted = true;

    const cleanupSubs = () => {
      if (unsubUserDoc) {
        unsubUserDoc();
        unsubUserDoc = null;
      }
      if (unsubAdminDoc) {
        unsubAdminDoc();
        unsubAdminDoc = null;
      }
    };

    const unsubscribeToken = onIdTokenChanged(auth, async (currentUser) => {
      try {
        if (currentUser && currentUser.emailVerified) {
          const idToken = await currentUser.getIdToken();
          if (idToken) {
            await fetch('/api/auth/media-session', {
              method: 'POST',
              headers: { Authorization: `Bearer ${idToken}` },
              credentials: 'include',
            });
          }
        } else {
          await fetch('/api/auth/media-session/clear', {
            method: 'POST',
            credentials: 'include',
          });
        }
      } catch {
        // Ignora errores transitorios de red al sincronizar sesión multimedia
      }
    });

    const unsubscribeAuth = onAuthStateChanged(auth, async (currentUser) => {
      cleanupSubs();
      if (!mounted) return;

      setUser(currentUser);
      setServerSessionVerified(false);
      setBackendAdminVerified(false);
      setBackendAdminModules(null);
      setBackendGranularPermissions(null);
      setBackendAdminCategory(null);
      setEmailVerificationRequired(false);
      setIsAdminCheckComplete(false);

      if (!currentUser) {
        clearActiveAdminAuditContext();
        setAccountRecord(null);
        setAdminRecord(null);
        try {
          const setupRes = await fetch('/api/admin/setup-status');
          if (setupRes.ok && mounted) {
            const setupJson = (await setupRes.json()) as SetupStatusApiResponse;
            setSetupStatus({
              setupLocked: setupJson.setupLocked !== false,
              bootstrapSecretRequired: Boolean(setupJson.bootstrapSecretRequired),
              eligibleForInitialSetup: false,
              checked: true,
            });
          } else if (mounted) {
            setSetupStatus((prev) => ({ ...prev, checked: true }));
          }
        } catch {
          if (mounted) {
            setSetupStatus((prev) => ({ ...prev, checked: true }));
          }
        }
        if (mounted) {
          setIsAdminCheckComplete(true);
          setIsAuthReady(true);
        }
        return;
      }

      if (!currentUser.email || !currentUser.emailVerified) {
        clearActiveAdminAuditContext();
        setAccountRecord(null);
        setAdminRecord(null);
        setEmailVerificationRequired(true);
        try {
          const setupRes = await fetch('/api/admin/setup-status');
          if (setupRes.ok && mounted) {
            const setupJson = (await setupRes.json()) as SetupStatusApiResponse;
            setSetupStatus({
              setupLocked: setupJson.setupLocked !== false,
              bootstrapSecretRequired: Boolean(setupJson.bootstrapSecretRequired),
              eligibleForInitialSetup: false,
              checked: true,
            });
          }
        } catch {
          // ignore
        }
        if (mounted) {
          setIsAdminCheckComplete(true);
          setIsAuthReady(true);
        }
        return;
      }

      let isAuthorizedAdmin = false;
      let eligibleInitial = false;
      let setupLockedRemote = true;
      let bootstrapSecretReq = false;

      try {
        const token = await currentUser.getIdToken(true);
        const [verifyRes, adminVerifyRes, setupStatusRes] = await Promise.all([
          fetch('/api/auth/verify-session', {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          }),
          fetch('/api/admin/verify-access', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ strict: false }),
          }),
          fetch('/api/admin/setup-status', {
            headers: { Authorization: `Bearer ${token}` },
          }),
        ]);

        if (!mounted) return;
        setServerSessionVerified(verifyRes.ok);

        if (setupStatusRes.ok) {
          const setupJson = (await setupStatusRes.json()) as SetupStatusApiResponse;
          setupLockedRemote = setupJson.setupLocked !== false;
          bootstrapSecretReq = Boolean(setupJson.bootstrapSecretRequired);
          eligibleInitial = Boolean(setupJson.eligibleForInitialSetup);
        }

        if (adminVerifyRes.ok) {
          const adminData = (await adminVerifyRes.json()) as BackendAdminVerifyResponse;
          isAuthorizedAdmin = adminData.authorized === true;
          const cat =
            adminData.adminCategory && adminData.adminCategory !== 'none'
              ? adminData.adminCategory
              : null;
          setBackendAdminVerified(isAuthorizedAdmin);
          setBackendAdminCategory(isAuthorizedAdmin ? cat : null);
          setBackendAdminModules(
            isAuthorizedAdmin && adminData.modules ? adminData.modules : null,
          );
          setBackendGranularPermissions(
            isAuthorizedAdmin && adminData.granularPermissions
              ? adminData.granularPermissions
              : null,
          );
          if (typeof adminData.setupLocked === 'boolean') {
            setupLockedRemote = adminData.setupLocked;
          }
          if (typeof adminData.eligibleForInitialSetup === 'boolean') {
            eligibleInitial = adminData.eligibleForInitialSetup;
          }
        }
      } catch {
        if (!mounted) return;
        setServerSessionVerified(false);
        setBackendAdminVerified(false);
        setBackendAdminModules(null);
        setBackendGranularPermissions(null);
        setBackendAdminCategory(null);
      } finally {
        if (mounted) {
          setSetupStatus({
            setupLocked: setupLockedRemote,
            bootstrapSecretRequired: bootstrapSecretReq,
            eligibleForInitialSetup: eligibleInitial,
            checked: true,
          });
          setIsAdminCheckComplete(true);
        }
      }

      if (!mounted) return;

      // Escuchar siempre el documento administrativo propio /admins/{uid}
      const adminRef = doc(db, 'admins', currentUser.uid);
      let hasAdminDocSnapshot = false;
      try {
        const adminSnap = await getDoc(adminRef);
        hasAdminDocSnapshot = adminSnap.exists();
        if (mounted) {
          setAdminRecord(
            adminSnap.exists() ? (adminSnap.data() as AdminRegistryRecord) : null,
          );
        }
      } catch {
        hasAdminDocSnapshot = false;
        if (mounted) setAdminRecord(null);
      }

      let skipFirstAdminSnapshot = true;
      unsubAdminDoc = onSnapshot(
        adminRef,
        (snap) => {
          const nextData = snap.exists() ? (snap.data() as AdminRegistryRecord) : null;
          setAdminRecord(nextData);
          if (skipFirstAdminSnapshot) {
            skipFirstAdminSnapshot = false;
            return;
          }
          if (!nextData || !nextData.isActive) {
            setBackendAdminVerified(false);
            setBackendAdminModules(null);
            setBackendGranularPermissions(null);
            setBackendAdminCategory(null);
            return;
          }
          void (async () => {
            try {
              const refreshedToken = await currentUser.getIdToken();
              const res = await fetch('/api/admin/verify-access', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${refreshedToken}`,
                },
                body: JSON.stringify({ strict: false }),
              });
              if (!mounted) return;
              if (!res.ok) {
                setBackendAdminVerified(false);
                setBackendAdminModules(null);
                setBackendGranularPermissions(null);
                setBackendAdminCategory(null);
                return;
              }
              const data = (await res.json()) as BackendAdminVerifyResponse;
              const ok = data.authorized === true;
              const nextCat =
                data.adminCategory && data.adminCategory !== 'none'
                  ? data.adminCategory
                  : null;
              setBackendAdminVerified(ok);
              setBackendAdminCategory(ok ? nextCat : null);
              setBackendAdminModules(ok && data.modules ? data.modules : null);
              setBackendGranularPermissions(
                ok && data.granularPermissions ? data.granularPermissions : null,
              );
            } catch {
              // Keep existing verification state only while offline
            }
          })();
        },
        () => {
          setAdminRecord(null);
          setBackendAdminVerified(false);
          setBackendAdminModules(null);
          setBackendGranularPermissions(null);
          setBackendAdminCategory(null);
        },
      );

      // Si es cuenta administrativa institucional (o titular en flujo de inicialización en /admin),
      // NO se crea registro ciudadano personal en /users/{uid}.
      const isPendingInitialAdminOnAdminRoute =
        eligibleInitial &&
        !setupLockedRemote &&
        typeof window !== 'undefined' &&
        window.location.pathname.startsWith('/admin');

      if (isAuthorizedAdmin || hasAdminDocSnapshot || isPendingInitialAdminOnAdminRoute) {
        setAccountRecord(null);
        setIsAuthReady(true);
        return;
      }

      const userPath = `users/${currentUser.uid}`;
      const userRef = doc(db, 'users', currentUser.uid);

      try {
        const snapshot = await getDoc(userRef);
        if (!snapshot.exists()) {
          const initialPayload = {
            uid: currentUser.uid,
            username: buildInitialUsername(currentUser),
            displayName: sanitizeDisplayName(
              currentUser.displayName || currentUser.email,
            ),
            legalNameVerified: false,
            email: currentUser.email.slice(0, 254),
            avatarPreset: 'crest-neutral' as const,
            accountCategory: 'registered_user' as const,
            institutionalStatusId: '',
            institutionalStatusLabel: 'Cuenta registrada (sin ciudadanía)',
            institutionalStatusIds: [],
            allowedDocTiers: [],
            isCitizen: false,
            citizenRecordId: '',
            preferredLocale: 'es' as const,
            emailNotifications: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };
          await setDoc(userRef, initialPayload);
        }
      } catch (error) {
        try {
          handleFirestoreError(error, OperationType.GET, userPath);
        } catch {
          setAuthError('No fue posible sincronizar el registro base de la cuenta.');
        }
      }

      unsubUserDoc = onSnapshot(
        userRef,
        (snap) => {
          setAccountRecord(snap.exists() ? (snap.data() as UserAccountRecord) : null);
          setIsAuthReady(true);
        },
        (error) => {
          try {
            handleFirestoreError(error, OperationType.GET, userPath);
          } catch {
            setAuthError('Permiso denegado al consultar el perfil de cuenta.');
            setIsAuthReady(true);
          }
        },
      );
    });

    return () => {
      mounted = false;
      unsubscribeToken();
      unsubscribeAuth();
      cleanupSubs();
    };
  }, [sessionNonce]);

  // Mantener sincronizado el contexto del operador humano responsable para auditoría
  useEffect(() => {
    if (user?.emailVerified && backendAdminVerified && adminRecord?.isActive) {
      setActiveAdminAuditContext({
        adminAccountLabel: adminRecord.displayName || 'Administración',
        adminCategory:
          backendAdminCategory ||
          normalizeAdminCategory(adminRecord),
        operatorId: user.uid,
        operatorName:
          adminRecord.operatorName || user.displayName || 'Operador Autorizado',
        operatorEmail: adminRecord.operatorEmail || user.email || '',
      });
    } else {
      clearActiveAdminAuditContext();
    }
  }, [user, backendAdminVerified, backendAdminCategory, adminRecord]);

  const refreshAdminAuthorization = useCallback(async () => {
    const current = auth.currentUser;
    if (current) {
      await current.reload();
      await current.getIdToken(true);
    }
    setSessionNonce((n) => n + 1);
  }, []);

  const sendVerificationEmailToCurrentUser = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) {
      throw new Error('No hay sesión activa para enviar verificación.');
    }
    try {
      await sendEmailVerification(current);
    } catch (error) {
      throw new Error(mapAuthErrorToSpanish(error));
    }
  }, []);

  const reloadCurrentUser = useCallback(async () => {
    const current = auth.currentUser;
    if (!current) return;
    await current.reload();
    await current.getIdToken(true);
    setSessionNonce((n) => n + 1);
  }, []);

  const signInWithGoogle = useCallback(async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      setAuthError(mapAuthErrorToSpanish(error));
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string) => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
    } catch (error) {
      setAuthError(mapAuthErrorToSpanish(error));
      throw error;
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const registerWithEmail = useCallback(
    async (email: string, password: string, displayName: string) => {
      setIsSigningIn(true);
      setAuthError(null);
      try {
        const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
        await updateProfile(cred.user, {
          displayName: sanitizeDisplayName(displayName),
        });
        await sendEmailVerification(cred.user).catch(() => undefined);
      } catch (error) {
        setAuthError(mapAuthErrorToSpanish(error));
        throw error;
      } finally {
        setIsSigningIn(false);
      }
    },
    [],
  );

  const changeUserPassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      const current = auth.currentUser;
      if (!current || !current.email) {
        throw new Error('No hay una sesión activa con correo.');
      }
      const hasPasswordProvider = current.providerData.some(
        (p) => p.providerId === 'password',
      );
      if (!hasPasswordProvider) {
        throw new Error(
          'Esta cuenta utiliza autenticación federada de Google. La contraseña se administra desde su cuenta de Google.',
        );
      }
      try {
        const credential = EmailAuthProvider.credential(current.email, currentPassword);
        await reauthenticateWithCredential(current, credential);
        await updatePassword(current, newPassword);
      } catch (error) {
        throw new Error(mapAuthErrorToSpanish(error));
      }
    },
    [],
  );

  const signOutUser = useCallback(async () => {
    setAuthError(null);
    clearActiveAdminAuditContext();
    setBackendAdminVerified(false);
    setBackendAdminModules(null);
    setBackendGranularPermissions(null);
    setBackendAdminCategory(null);
    setEmailVerificationRequired(false);
    await signOut(auth);
  }, []);

  const clearAuthError = useCallback(() => {
    setAuthError(null);
  }, []);

  const resolvedCategory: AdminCategory | null =
    backendAdminVerified && backendAdminCategory ? backendAdminCategory : null;

  const isRootAdmin = Boolean(
    user?.emailVerified &&
      backendAdminVerified &&
      resolvedCategory === 'master_admin' &&
      adminRecord?.isActive,
  );

  const isAnyAdmin = Boolean(
    user?.emailVerified &&
      backendAdminVerified &&
      adminRecord &&
      adminRecord.isActive &&
      resolvedCategory !== null,
  );

  const hasEffectiveAdminAccess = computeHasEffectiveAdminAccess({
    isAuthReady,
    isAdminCheckComplete,
    emailVerified: Boolean(user?.emailVerified),
    backendAdminVerified,
    adminCategory: resolvedCategory,
    adminRecord,
    backendAdminModules,
  });

  const hasModulePermission = useCallback(
    (mod: AdminModuleKey): boolean => {
      if (!backendAdminVerified || !backendAdminModules || !adminRecord?.isActive) {
        return false;
      }
      if (resolvedCategory === 'master_admin') {
        return true;
      }
      if (mod === 'settings' || mod === 'authorities') {
        return false;
      }
      return Boolean(backendAdminModules[mod]) && Boolean(adminRecord.modules?.[mod]);
    },
    [backendAdminVerified, backendAdminModules, resolvedCategory, adminRecord],
  );

  const hasGranularPermission = useCallback(
    (perm: AdminGranularPermissionKey): boolean => {
      if (!backendAdminVerified || !backendAdminModules || !adminRecord?.isActive) {
        return false;
      }
      if (resolvedCategory === 'master_admin') {
        return true;
      }
      const backendVal = backendGranularPermissions?.[perm];
      const clientVal = adminRecord.granularPermissions?.[perm];
      if (typeof backendVal === 'boolean' || typeof clientVal === 'boolean') {
        if (backendVal === false || clientVal === false) return false;
        if (backendVal === true && clientVal === true) return true;
        if (backendVal === true && clientVal === undefined) return true;
      }
      if (CENTRO_FIRMAS_GRANULAR_KEYS.includes(perm)) {
        if (!backendAdminModules.documentary_office || !adminRecord.modules?.documentary_office) {
          return false;
        }
        if (perm === 'deleteIssuingResources') {
          return false;
        }
        return Boolean(
          backendGranularPermissions?.manageIssuersAndSeals &&
            adminRecord.granularPermissions?.manageIssuersAndSeals,
        );
      }
      // Compatibilidad con cuentas delegadas previas sin clave granular explícita para ese permiso
      if (perm === 'manageIssuersAndSeals') {
        return Boolean(backendAdminModules.documentary_office && adminRecord.modules?.documentary_office);
      }
      if (
        perm === 'manageDocumentServices' ||
        perm === 'issueManualDocuments' ||
        perm === 'approveDocuments' ||
        perm === 'annulDocuments' ||
        perm === 'reissueDocuments'
      ) {
        return Boolean(backendAdminModules.documents && adminRecord.modules?.documents);
      }
      if (
        perm === 'manageCalls' ||
        perm === 'evaluateCalls' ||
        perm === 'publishCallResults'
      ) {
        return Boolean(backendAdminModules.calls && adminRecord.modules?.calls);
      }
      if (
        perm === 'editNewspaperArticles' ||
        perm === 'reviewApproveNewspaper' ||
        perm === 'publishScheduleNewspaper' ||
        perm === 'manageNewspaperCatalog' ||
        perm === 'manageNewspaperFrontpage'
      ) {
        return Boolean(backendAdminModules.newspaper && adminRecord.modules?.newspaper);
      }
      if (
        perm === 'editCommunications' ||
        perm === 'reviewApproveCommunications' ||
        perm === 'publishScheduleCommunications' ||
        perm === 'manageCommunicationAudiences' ||
        perm === 'manageCommunicationCatalog'
      ) {
        return Boolean(backendAdminModules.communications && adminRecord.modules?.communications);
      }
      return false;
    },
    [
      backendAdminVerified,
      backendAdminModules,
      backendGranularPermissions,
      resolvedCategory,
      adminRecord,
    ],
  );

  const verifyBackendModuleAccess = useCallback(
    async (mod: AdminModuleKey): Promise<boolean> => {
      const current = auth.currentUser;
      if (!current || !current.emailVerified) return false;
      try {
        const token = await current.getIdToken();
        const res = await fetch('/api/admin/verify-access', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ module: mod, strict: true }),
        });
        if (!res.ok) return false;
        const data = (await res.json()) as BackendAdminVerifyResponse;
        return data.authorized === true && Boolean(data.modules?.[mod]);
      } catch {
        return false;
      }
    },
    [],
  );

  return (
    <FirebaseContext.Provider
      value={{
        user,
        accountRecord,
        adminRecord,
        adminCategory: resolvedCategory,
        isRootAdmin,
        isAnyAdmin,
        hasEffectiveAdminAccess,
        backendAdminVerified,
        isAdminCheckComplete,
        setupStatus,
        emailVerificationRequired,
        hasModulePermission,
        hasGranularPermission,
        verifyBackendModuleAccess,
        refreshAdminAuthorization,
        sendVerificationEmailToCurrentUser,
        reloadCurrentUser,
        isAuthReady,
        isSigningIn,
        serverSessionVerified,
        authError,
        signInWithGoogle,
        signInWithEmail,
        registerWithEmail,
        changeUserPassword,
        signOutUser,
        clearAuthError,
      }}
    >
      {children}
    </FirebaseContext.Provider>
  );
}

export function useFirebase(): FirebaseContextValue {
  const ctx = useContext(FirebaseContext);
  if (!ctx) {
    throw new Error('useFirebase debe utilizarse dentro de FirebaseProvider.');
  }
  return ctx;
}
