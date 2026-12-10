import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Lock, LogIn, LogOut, MailCheck } from 'lucide-react';
import { LoadingState } from '../../components/ui/LoadingState';
import { useI18n } from '../../i18n';
import { useFirebase } from '../../lib/firebase/FirebaseProvider';
import {
  fetchActiveInstitutionalStatuses,
  fetchMyApplications,
  fetchMyCitizenRecord,
  fetchMyDocuments,
} from '../../lib/firebase/services/memberService';
import {
  acknowledgeCommunicationRead,
  fetchMemberEligibleCommunications,
  fetchMyCommunicationAcks,
} from '../../lib/firebase/services/communicationsService';
import {
  resolveActiveStatusIdsForAccount,
  resolveUserInstitutionalSections,
} from '../../lib/documentLabels';
import { fetchMemberVisibleDocumentServices } from '../../lib/firebase/services/documentationService';
import { fetchStatusAssignmentsForUser } from '../../lib/firebase/services/statusesService';
import { fetchPublicCalls } from '../../lib/firebase/services/portalService';
import type { MemberSectionId } from '../../types/navigation';
import type {
  ApplicationRecord,
  CitizenRecord,
  CommunicationReadAckRecord,
  DocumentRecord,
  DocumentServiceRecord,
  InstitutionalCallRecord,
  InstitutionalStatusRecord,
  OfficialCommunicationRecord,
  StatusAssignmentRecord,
} from '../../types/portal';
const AdminMemberShell = lazy(() =>
  import('./AdminMemberShell').then((m) => ({ default: m.AdminMemberShell })),
);
const MemberDashboardSection = lazy(() =>
  import('./sections/MemberDashboardSection').then((m) => ({
    default: m.MemberDashboardSection,
  })),
);
const MyApplicationsSection = lazy(() =>
  import('./sections/MyApplicationsSection').then((m) => ({
    default: m.MyApplicationsSection,
  })),
);
const MyDocumentsSection = lazy(() =>
  import('./sections/MyDocumentsSection').then((m) => ({
    default: m.MyDocumentsSection,
  })),
);
const ProfileSection = lazy(() =>
  import('./sections/ProfileSection').then((m) => ({
    default: m.ProfileSection,
  })),
);

interface MemberShellProps {
  sectionId: MemberSectionId;
  queryParams: URLSearchParams;
  onNavigate: (path: string) => void;
}

const MEMBER_SECTION_IDS: MemberSectionId[] = [
  'panel-personal',
  'perfil',
  'mis-documentos',
  'mis-solicitudes',
  'documentos-reservados',
];

const ALLOWED_DOC_SERVICE_SUBJECTS = new Set([
  'Solicitud de Credencial Ciudadana',
  'Solicitud de Certificado Oficial',
]);

function describeIntendedProcedure(targetUrl: string): string | null {
  if (!targetUrl) return null;
  const [, rawQuery = ''] = targetUrl.split('?');
  const params = new URLSearchParams(rawQuery);
  const tipo = params.get('tipo');
  const asunto = params.get('asunto') || '';
  switch (tipo) {
    case 'documentation':
      return asunto.trim().slice(0, 180) ||
        (ALLOWED_DOC_SERVICE_SUBJECTS.has(asunto)
          ? asunto
          : 'Solicitud de Documentación Institucional');
    case 'identity_correction':
      return 'Corrección de Identidad o Nombre Legal';
    case 'citizenship':
      return 'Solicitud de Ciudadanía';
    case 'nobility':
      return 'Trámite de Nobleza';
    case 'clergy':
      return 'Trámite de Clero';
    case 'ducanes_forces':
      return 'Postulación a Fuerzas Ducanes';
    case 'call_submission':
      return 'Postulación a Convocatoria Oficial';
    default:
      if (targetUrl.startsWith('/mi-espacio/mis-documentos')) {
        return 'Mis Documentos';
      }
      if (targetUrl.startsWith('/mi-espacio/documentos-reservados')) {
        return 'Documentos Institucionales Autorizados';
      }
      if (targetUrl.startsWith('/mi-espacio/mis-solicitudes')) {
        return 'Mis Solicitudes y Trámites';
      }
      return 'su trámite en Mi Espacio';
  }
}

export function MemberShell({ sectionId, queryParams, onNavigate }: MemberShellProps) {
  const { t } = useI18n();
  const {
    user,
    accountRecord,
    isAnyAdmin,
    hasEffectiveAdminAccess,
    backendAdminVerified,
    isAdminCheckComplete,
    emailVerificationRequired,
    sendVerificationEmailToCurrentUser,
    reloadCurrentUser,
    isAuthReady,
    isSigningIn,
    authError,
    signInWithGoogle,
    signInWithEmail,
    registerWithEmail,
    signOutUser,
    clearAuthError,
  } = useFirebase();

  const rawRedirect = queryParams.get('redirect') || '';
  const safeRedirect =
    rawRedirect.startsWith('/mi-espacio') && !rawRedirect.startsWith('//')
      ? rawRedirect
      : '';
  const initialMode = queryParams.get('modo') === 'crear' ? 'register' : 'login';

  const [authMode, setAuthMode] = useState<'login' | 'register'>(initialMode);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [verificationMsg, setVerificationMsg] = useState<string | null>(null);

  const [loadingData, setLoadingData] = useState(false);
  const [citizenRecord, setCitizenRecord] = useState<CitizenRecord | null>(null);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [citizenComms, setCitizenComms] = useState<OfficialCommunicationRecord[]>([]);
  const [communicationAcks, setCommunicationAcks] = useState<
    CommunicationReadAckRecord[]
  >([]);
  const [openCalls, setOpenCalls] = useState<InstitutionalCallRecord[]>([]);
  const [allCalls, setAllCalls] = useState<InstitutionalCallRecord[]>([]);
  const [docServices, setDocServices] = useState<DocumentServiceRecord[]>([]);
  const [activeStatuses, setActiveStatuses] = useState<InstitutionalStatusRecord[]>([]);
  const [statusAssignments, setStatusAssignments] = useState<StatusAssignmentRecord[]>([]);

  useEffect(() => {
    if (queryParams.get('modo') === 'crear') {
      setAuthMode('register');
    }
  }, [queryParams]);

  // Redirección automática al trámite originalmente solicitado tras autenticar
  useEffect(() => {
    if (isAuthReady && user && accountRecord && safeRedirect && !isAnyAdmin) {
      onNavigate(safeRedirect);
    }
  }, [isAuthReady, user, accountRecord, safeRedirect, isAnyAdmin, onNavigate]);

  const loadMemberData = useCallback(async () => {
    if (!user || !accountRecord || (isAnyAdmin && backendAdminVerified)) return;
    setLoadingData(true);
    const results = await Promise.allSettled([
      accountRecord.isCitizen
        ? fetchMyCitizenRecord(user.uid, accountRecord.citizenRecordId)
        : Promise.resolve(null),
      fetchMyApplications(user.uid),
      fetchMyDocuments(user.uid, accountRecord.isCitizen, accountRecord.allowedDocTiers),
      fetchPublicCalls(),
      fetchMemberVisibleDocumentServices(),
      fetchActiveInstitutionalStatuses().catch(() => [] as InstitutionalStatusRecord[]),
      fetchStatusAssignmentsForUser(user.uid).catch(() => [] as StatusAssignmentRecord[]),
      fetchMyCommunicationAcks(user.uid).catch(() => [] as CommunicationReadAckRecord[]),
    ]);

    if (results[0].status === 'fulfilled') setCitizenRecord(results[0].value);
    if (results[1].status === 'fulfilled') setApplications(results[1].value);
    if (results[2].status === 'fulfilled') setDocuments(results[2].value);
    if (results[3].status === 'fulfilled') {
      const callsList = results[3].value;
      setAllCalls(callsList);
      setOpenCalls(
        callsList.filter((c) => {
          const isOpen = c.status === 'open' || c.status === 'published';
          if (!isOpen) return false;
          if (c.allowedAccountCategories && c.allowedAccountCategories.length > 0) {
            return c.allowedAccountCategories.includes(accountRecord.accountCategory);
          }
          return true;
        }),
      );
    }
    if (results[4].status === 'fulfilled') {
      setDocServices(
        results[4].value.filter((s) => {
          if (s.allowedAccountCategories && s.allowedAccountCategories.length > 0) {
            return s.allowedAccountCategories.includes(accountRecord.accountCategory);
          }
          return true;
        }),
      );
    }
    const resolvedStatuses =
      results[5].status === 'fulfilled' ? results[5].value : [];
    const resolvedAssignments =
      results[6].status === 'fulfilled' ? results[6].value : [];
    setActiveStatuses(resolvedStatuses);
    setStatusAssignments(resolvedAssignments);
    if (results[7].status === 'fulfilled') {
      setCommunicationAcks(results[7].value);
    }

    const effectiveStatusIds = resolveActiveStatusIdsForAccount(
      accountRecord,
      resolvedStatuses,
      resolvedAssignments,
    );
    try {
      const eligibleComms = await fetchMemberEligibleCommunications(
        accountRecord,
        effectiveStatusIds,
      );
      setCitizenComms(eligibleComms);
    } catch {
      setCitizenComms([]);
    }
    setLoadingData(false);
  }, [user, accountRecord, isAnyAdmin, backendAdminVerified]);

  const handleAcknowledgeCommunication = async (commId: string) => {
    if (!accountRecord) return;
    const saved = await acknowledgeCommunicationRead(commId, accountRecord);
    setCommunicationAcks((prev) =>
      prev.some((a) => a.commId === commId) ? prev : [...prev, saved],
    );
  };

  const activeStatusIds = resolveActiveStatusIdsForAccount(
    accountRecord,
    activeStatuses,
    statusAssignments,
  );
  const unlockedSections = resolveUserInstitutionalSections(
    accountRecord,
    activeStatuses,
    statusAssignments,
  );

  useEffect(() => {
    void loadMemberData();
  }, [loadMemberData]);

  // Las cuentas administrativas activas acceden al Mi Espacio institucional especial (nunca al ciudadano)
  if (isAuthReady && isAdminCheckComplete && user && isAnyAdmin && backendAdminVerified) {
    return (
      <Suspense fallback={<LoadingState message="Cargando espacio administrativo..." />}>
        <AdminMemberShell sectionId={sectionId} onNavigate={onNavigate} />
      </Suspense>
    );
  }

  const handleEmailAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (authMode === 'login') {
        await signInWithEmail(emailInput, passwordInput);
      } else {
        await registerWithEmail(emailInput, passwordInput, nameInput);
      }
    } catch {
      // Error surfaced via authError in context
    }
  };

  const intendedProcedureLabel = describeIntendedProcedure(
    safeRedirect ||
      (sectionId !== 'panel-personal' ? t.memberSpace.sections[sectionId].path : ''),
  );

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl px-3.5 sm:px-6 lg:px-8 py-6 sm:py-12 space-y-8">
      <div className="rounded-[4px] bg-sovereign-blue text-white border border-royal px-4 py-6 sm:px-8 sm:py-8 shadow-[0_8px_24px_rgba(9,29,58,0.10)] flex flex-col md:flex-row md:items-end md:justify-between gap-5 sm:gap-6">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.16em] text-gold-trim font-semibold">
            {t.navigation.environments.member}
          </p>
          <h1 className="mt-1.5 font-serif text-3xl sm:text-4xl font-semibold text-white">
            {t.memberSpace.heading}
          </h1>
          <p className="mt-1.5 text-sm sm:text-base text-slate-200 max-w-2xl">
            {t.memberSpace.subtitle}
          </p>
        </div>

        {user && (
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="rounded-[4px] self-start md:self-auto inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border border-white/25 bg-white/10 text-white hover:bg-white/20 transition-colors whitespace-nowrap shrink-0 min-h-[44px]"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{t.navigation.actions.signOut}</span>
          </button>
        )}
      </div>

      {!isAuthReady || !isAdminCheckComplete ? (
        <LoadingState message="Verificando sesión autenticada..." />
      ) : user && emailVerificationRequired ? (
        <section className="max-w-2xl border border-gold/50 bg-surface p-5 sm:p-8 space-y-5">
          <div className="flex items-center gap-2.5 text-ink">
            <MailCheck className="h-5 w-5 text-accent shrink-0" aria-hidden="true" />
            <h2 className="font-serif text-2xl font-semibold">
              Verificación de Correo Pendiente
            </h2>
          </div>
          <p className="text-sm text-ink-muted leading-relaxed break-words">
            Su cuenta (<span className="break-all">{user.email}</span>) requiere confirmar su dirección de correo electrónico antes de acceder a Mi Espacio o iniciar trámites oficiales.
          </p>
          {verificationMsg && (
            <div className="border border-hairline bg-surface-muted p-3 text-xs text-ink">
              {verificationMsg}
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={async () => {
                try {
                  await sendVerificationEmailToCurrentUser();
                  setVerificationMsg('Correo de verificación reenviado.');
                } catch (err) {
                  setVerificationMsg(
                    err instanceof Error ? err.message : 'Error al reenviar.',
                  );
                }
              }}
              className="px-4 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover"
            >
              Reenviar correo de verificación
            </button>
            <button
              type="button"
              onClick={() => void reloadCurrentUser()}
              className="px-4 py-2.5 text-sm font-medium border border-hairline bg-surface-muted hover:bg-canvas"
            >
              Ya verifiqué — Continuar
            </button>
          </div>
        </section>
      ) : !user || !accountRecord ? (
        <div className="space-y-6">
          {intendedProcedureLabel && (
            <div className="border border-hairline border-t-2 border-t-green bg-surface px-6 py-4 text-sm text-ink">
              Para continuar con <strong className="font-semibold">{intendedProcedureLabel}</strong>, inicie sesión o cree su cuenta de Unifexia. Al finalizar accederá directamente al trámite.
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
            <section className="lg:col-span-6 min-w-0 border border-hairline border-t-2 border-t-accent bg-surface p-4 sm:p-8 space-y-5">
              <h2 className="font-serif text-2xl font-semibold text-ink">
                {t.memberSpace.authRequiredTitle}
              </h2>
              <p className="text-sm text-ink-muted leading-relaxed">
                {t.memberSpace.authRequiredBody}
              </p>

              {authError && (
                <div className="border border-danger/30 bg-surface-muted px-4 py-3 text-sm text-danger flex flex-wrap items-center justify-between gap-3">
                  <span className="min-w-0 break-words">{authError}</span>
                  <button
                    type="button"
                    onClick={clearAuthError}
                    className="text-xs underline shrink-0"
                  >
                    Ocultar
                  </button>
                </div>
              )}

              <button
                type="button"
                disabled={isSigningIn}
                onClick={() => void signInWithGoogle()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60 transition-colors min-h-[44px] whitespace-normal text-center"
              >
                <LogIn className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  {isSigningIn
                    ? t.navigation.actions.signingIn
                    : t.navigation.actions.signInGoogle}
                </span>
              </button>

              <p className="text-xs text-ink-muted leading-relaxed pt-3 border-t border-hairline">
                {t.memberSpace.accountIsolationRule}
              </p>

              <div className="pt-2 border-t border-hairline">
                <button
                  type="button"
                  onClick={() => onNavigate('/admin')}
                  className="inline-flex items-center gap-1.5 text-xs text-ink-muted hover:text-accent underline"
                >
                  <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Acceso Administrativo Institucional</span>
                </button>
              </div>
            </section>

            <section className="lg:col-span-6 min-w-0 border border-hairline bg-surface p-4 sm:p-8 space-y-5">
              <div className="flex flex-wrap items-center gap-2 border-b border-hairline pb-3">
                <button
                  type="button"
                  onClick={() => setAuthMode('login')}
                  className={`px-3.5 py-2 text-xs font-medium border min-h-[40px] transition-colors ${
                    authMode === 'login'
                      ? 'bg-accent text-accent-ink border-accent'
                      : 'bg-surface-muted text-ink border-hairline hover:border-accent/40'
                  }`}
                >
                  Iniciar sesión con correo
                </button>
                <button
                  type="button"
                  onClick={() => setAuthMode('register')}
                  className={`px-3.5 py-2 text-xs font-medium border min-h-[40px] transition-colors ${
                    authMode === 'register'
                      ? 'bg-accent text-accent-ink border-accent'
                      : 'bg-surface-muted text-ink border-hairline hover:border-accent/40'
                  }`}
                >
                  Crear cuenta de Unifexia
                </button>
              </div>

              <form onSubmit={handleEmailAuth} className="space-y-4">
                {authMode === 'register' && (
                  <label className="block space-y-1.5 text-sm">
                    <span className="font-medium text-ink">Nombre completo *</span>
                    <input
                      type="text"
                      required
                      value={nameInput}
                      onChange={(e) => setNameInput(e.target.value)}
                      className="w-full px-3.5 py-2.5 border border-hairline bg-canvas text-ink text-sm min-h-[44px]"
                    />
                  </label>
                )}
                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium text-ink">Correo electrónico *</span>
                  <input
                    type="email"
                    required
                    value={emailInput}
                    onChange={(e) => setEmailInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-hairline bg-canvas text-ink text-sm min-h-[44px]"
                  />
                </label>
                <label className="block space-y-1.5 text-sm">
                  <span className="font-medium text-ink">Contraseña *</span>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    className="w-full px-3.5 py-2.5 border border-hairline bg-canvas text-ink text-sm min-h-[44px]"
                  />
                </label>
                <button
                  type="submit"
                  disabled={isSigningIn}
                  className="w-full px-5 py-3 text-sm font-medium border border-hairline bg-surface-muted text-ink hover:border-accent/50 hover:bg-canvas transition-colors disabled:opacity-60 min-h-[44px]"
                >
                  {authMode === 'login' ? 'Ingresar con correo' : 'Crear cuenta y continuar'}
                </button>
              </form>
            </section>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
          <aside className="lg:col-span-3 min-w-0 border border-hairline bg-surface">
            <div className="px-5 py-4 border-b border-hairline">
              <h2 className="text-xs uppercase tracking-widest text-gold font-semibold">
                {t.memberSpace.sectionsHeading}
              </h2>
            </div>
            <nav className="divide-y divide-hairline">
              {MEMBER_SECTION_IDS.map((id) => {
                const item = t.memberSpace.sections[id];
                const isActive = id === sectionId;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onNavigate(item.path)}
                    className={`w-full text-left px-5 py-3.5 transition-colors flex items-center justify-between gap-3 ${
                      isActive
                        ? 'bg-accent-soft text-accent font-semibold'
                        : 'text-ink hover:bg-surface-muted'
                    }`}
                  >
                    <span className="text-sm min-w-0 break-words">{item.title}</span>
                    <span className="font-mono text-xs text-gold tabular-nums shrink-0">
                      {item.order}
                    </span>
                  </button>
                );
              })}
            </nav>
          </aside>

          <div className="lg:col-span-9 min-w-0">
            {loadingData ? (
              <LoadingState message="Cargando información de Mi Espacio..." />
            ) : (
              <Suspense fallback={<LoadingState message="Cargando sección..." />}>
                {sectionId === 'panel-personal' && (
                  <MemberDashboardSection
                    accountRecord={accountRecord}
                    citizenRecord={citizenRecord}
                    applications={applications}
                    documents={documents}
                    citizenCommunications={citizenComms}
                    communicationAcks={communicationAcks}
                    onAcknowledgeCommunication={handleAcknowledgeCommunication}
                    unlockedSections={unlockedSections}
                    activeStatuses={activeStatuses}
                    statusAssignments={statusAssignments}
                    isAnyAdmin={hasEffectiveAdminAccess}
                    onNavigate={onNavigate}
                  />
                )}

                {sectionId === 'perfil' && (
                  <ProfileSection
                    accountRecord={accountRecord}
                    onNavigate={onNavigate}
                  />
                )}

                {sectionId === 'mis-documentos' && (
                  <MyDocumentsSection
                    documents={documents}
                    mode="personal"
                    onNavigate={onNavigate}
                  />
                )}

                {sectionId === 'mis-solicitudes' && (
                  <MyApplicationsSection
                    accountRecord={accountRecord}
                    applications={applications}
                    openCalls={openCalls}
                    allCalls={allCalls}
                    docServices={docServices}
                    activeStatusIds={activeStatusIds}
                    activeStatuses={activeStatuses}
                    initialType={
                      (queryParams.get('tipo') as ApplicationRecord['type']) || undefined
                    }
                    initialCallId={queryParams.get('callId') || undefined}
                    initialServiceId={
                      queryParams.get('docServiceId') || queryParams.get('servicio') || undefined
                    }
                    initialSubject={
                      queryParams.get('asunto')?.trim()
                        ? queryParams.get('asunto')!.trim().slice(0, 180)
                        : undefined
                    }
                    onRefresh={loadMemberData}
                  />
                )}

                {sectionId === 'documentos-reservados' && (
                  <MyDocumentsSection
                    documents={documents}
                    mode="reserved"
                    unlockedSections={unlockedSections}
                    onNavigate={onNavigate}
                  />
                )}
              </Suspense>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
