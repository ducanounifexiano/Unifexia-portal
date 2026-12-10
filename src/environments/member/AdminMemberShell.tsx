import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRightLeft,
  Download,
  FileText,
  History,
  LogOut,
  Printer,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { DocumentSnapshotRenderer } from '../../components/institutional/DocumentSnapshotRenderer';
import { EmptyState } from '../../components/ui/EmptyState';
import { LoadingState } from '../../components/ui/LoadingState';
import { useFirebase } from '../../lib/firebase/FirebaseProvider';
import {
  ADMIN_CATEGORY_LABELS,
  createAssistedThirdPartyApplication,
  deliverThirdPartyDocumentToAccount,
  fetchAdminAssistedApplications,
  fetchAdminCustodiedDocuments,
  fetchAllUsers,
  fetchAuditLogs,
  issueManualThirdPartyDocument,
  normalizeAdminCategory,
} from '../../lib/firebase/services/adminService';
import {
  OFFICIAL_DOCUMENT_CATEGORIES,
  formatDocumentCategoryLabel,
} from '../../lib/documentLabels';
import { uploadProtectedFile } from '../../lib/firebase/storage';
import type { MemberSectionId } from '../../types/navigation';
import type {
  ApplicationRecord,
  ApplicationType,
  AuditLogRecord,
  DocumentAccessTier,
  DocumentCategory,
  DocumentRecord,
  UserAccountRecord,
} from '../../types/portal';

interface AdminMemberShellProps {
  sectionId: MemberSectionId;
  onNavigate: (path: string) => void;
}

type AdminMemberTab = 'perfil' | 'mis-documentos' | 'mis-tramites' | 'trazabilidad';

const APPLICATION_TYPE_LABELS: Record<ApplicationType, string> = {
  citizenship: 'Ciudadanía (asistida para tercero)',
  identity_correction: 'Corrección de identidad (tercero)',
  documentation: 'Documentación institucional',
  nobility: 'Trámite de Nobleza (tercero)',
  clergy: 'Trámite de Clero (tercero)',
  ducanes_forces: 'Fuerzas Ducanes (tercero)',
  call_submission: 'Postulación a convocatoria',
  general: 'Trámite general asistido',
};

function mapSectionToTab(sectionId: MemberSectionId): AdminMemberTab {
  switch (sectionId) {
    case 'mis-documentos':
    case 'documentos-reservados':
      return 'mis-documentos';
    case 'mis-solicitudes':
      return 'mis-tramites';
    case 'perfil':
    case 'panel-personal':
    default:
      return 'perfil';
  }
}

export function AdminMemberShell({ sectionId, onNavigate }: AdminMemberShellProps) {
  const {
    user,
    adminRecord,
    adminCategory,
    hasEffectiveAdminAccess,
    hasModulePermission,
    signOutUser,
  } = useFirebase();

  const [activeTab, setActiveTab] = useState<AdminMemberTab>(() =>
    mapSectionToTab(sectionId),
  );
  const [loading, setLoading] = useState(true);
  const [custodiedDocs, setCustodiedDocs] = useState<DocumentRecord[]>([]);
  const [assistedApps, setAssistedApps] = useState<ApplicationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [recipientUsers, setRecipientUsers] = useState<UserAccountRecord[]>([]);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  // Emisión manual de documento para tercero
  const canIssueManualDocs =
    hasModulePermission('documents') || hasModulePermission('documentary_office');
  const [docFolio, setDocFolio] = useState(
    `UNX-MAN-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
  );
  const [docTitle, setDocTitle] = useState('');
  const [docCategory, setDocCategory] = useState<DocumentCategory>('civil');
  const [docTier, setDocTier] = useState<DocumentAccessTier>('private_owner');
  const [docAuthority, setDocAuthority] = useState(
    'Centro de Firmas y Sellos — Ducanado Republicano Samaritano Soberano de Unifexia',
  );
  const [docDate, setDocDate] = useState(new Date().toISOString().slice(0, 10));
  const [docFileUrl, setDocFileUrl] = useState('');
  const [docStoragePath, setDocStoragePath] = useState('');
  const [recipientFullName, setRecipientFullName] = useState('');
  const [recipientReference, setRecipientReference] = useState('');
  const [recipientContactEmail, setRecipientContactEmail] = useState('');
  const [linkedAppId, setLinkedAppId] = useState('');
  const [docSummary, setDocSummary] = useState('');
  const [uploadingDocFile, setUploadingDocFile] = useState(false);
  const [issuingDoc, setIssuingDoc] = useState(false);

  // Entrega a cuenta Unifexiana
  const [deliveringDoc, setDeliveringDoc] = useState<DocumentRecord | null>(null);
  const [targetUserSearch, setTargetUserSearch] = useState('');
  const [selectedTargetUid, setSelectedTargetUid] = useState('');
  const [deliverBusy, setDeliverBusy] = useState(false);

  // Hoja de impresión
  const [printableDoc, setPrintableDoc] = useState<DocumentRecord | null>(null);

  // Trámite asistido administrativamente (por terceros)
  const [appType, setAppType] = useState<ApplicationType>('documentation');
  const [appSubject, setAppSubject] = useState('');
  const [appBeneficiaryName, setAppBeneficiaryName] = useState('');
  const [appBeneficiaryRef, setAppBeneficiaryRef] = useState('');
  const [appBeneficiaryTargetUid, setAppBeneficiaryTargetUid] = useState('');
  const [appStatement, setAppStatement] = useState('');
  const [creatingApp, setCreatingApp] = useState(false);

  useEffect(() => {
    setActiveTab(mapSectionToTab(sectionId));
  }, [sectionId]);

  const resolvedCategory = adminCategory || normalizeAdminCategory(adminRecord);
  const categoryLabel = ADMIN_CATEGORY_LABELS[resolvedCategory];
  const operatorName =
    adminRecord?.operatorName || user?.displayName || 'Operador Autorizado';
  const operatorEmail = adminRecord?.operatorEmail || user?.email || '';

  const loadAdminSpaceData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [docsRes, appsRes, logsRes, usersRes] = await Promise.allSettled([
        fetchAdminCustodiedDocuments(user.uid),
        fetchAdminAssistedApplications(user.uid),
        fetchAuditLogs(),
        canIssueManualDocs ? fetchAllUsers() : Promise.resolve([] as UserAccountRecord[]),
      ]);

      if (docsRes.status === 'fulfilled') setCustodiedDocs(docsRes.value);
      if (appsRes.status === 'fulfilled') setAssistedApps(appsRes.value);
      if (logsRes.status === 'fulfilled') {
        setAuditLogs(
          logsRes.value.filter(
            (l) => resolvedCategory === 'master_admin' || l.actorUid === user.uid,
          ),
        );
      }
      if (usersRes.status === 'fulfilled') {
        setRecipientUsers(usersRes.value.filter((u) => u.uid !== user.uid));
      }
    } finally {
      setLoading(false);
    }
  }, [user, canIssueManualDocs, resolvedCategory]);

  useEffect(() => {
    void loadAdminSpaceData();
  }, [loadAdminSpaceData]);

  const handleUploadDocPdf = async (file: File | null) => {
    if (!file) return;
    setUploadingDocFile(true);
    setFeedback(null);
    try {
      const uploaded = await uploadProtectedFile('documents/third-party', file);
      setDocFileUrl(uploaded.downloadUrl);
      setDocStoragePath(uploaded.storagePath);
      setFeedback({
        type: 'ok',
        text: `Archivo "${uploaded.fileName}" cargado y vinculado al expediente documental.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al subir archivo.',
      });
    } finally {
      setUploadingDocFile(false);
    }
  };

  const handleIssueManualDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setIssuingDoc(true);
    setFeedback(null);
    try {
      await issueManualThirdPartyDocument({
        folio: docFolio,
        title: docTitle,
        category: docCategory,
        accessTier: docTier,
        issuingAuthority: docAuthority,
        issueDate: docDate,
        fileUrl: docFileUrl,
        storagePath: docStoragePath,
        recipientFullName,
        recipientReference,
        recipientContactEmail,
        linkedApplicationId: linkedAppId || undefined,
        documentContentSummary: docSummary,
        actorUid: user.uid,
        actorEmail: user.email,
        operatorName,
      });
      setFeedback({
        type: 'ok',
        text: `Documento folio ${docFolio} emitido y custodiado en el Mi Espacio administrativo para ${recipientFullName}.`,
      });
      setDocFolio(
        `UNX-MAN-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      );
      setDocTitle('');
      setDocCategory('civil');
      setDocFileUrl('');
      setDocStoragePath('');
      setRecipientFullName('');
      setRecipientReference('');
      setRecipientContactEmail('');
      setLinkedAppId('');
      setDocSummary('');
      await loadAdminSpaceData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible emitir el documento.',
      });
    } finally {
      setIssuingDoc(false);
    }
  };

  const handleDeliverToAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveringDoc || !selectedTargetUid || !user?.email) return;
    const target = recipientUsers.find((u) => u.uid === selectedTargetUid);
    if (!target) {
      setFeedback({
        type: 'err',
        text: 'Seleccione una cuenta Unifexiana de destino válida.',
      });
      return;
    }
    setDeliverBusy(true);
    setFeedback(null);
    try {
      await deliverThirdPartyDocumentToAccount({
        docRecord: deliveringDoc,
        targetUser: target,
        actorUid: user.uid,
        actorEmail: user.email,
        operatorName,
      });
      setDeliveringDoc(null);
      setSelectedTargetUid('');
      setTargetUserSearch('');
      setFeedback({
        type: 'ok',
        text: `Documento folio ${deliveringDoc.folio} entregado a la cuenta ${target.email}, preservando íntegramente el registro original de emisión.`,
      });
      await loadAdminSpaceData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al entregar el documento.',
      });
    } finally {
      setDeliverBusy(false);
    }
  };

  const handleCreateAssistedApp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setCreatingApp(true);
    setFeedback(null);
    try {
      await createAssistedThirdPartyApplication({
        adminUid: user.uid,
        adminEmail: user.email,
        operatorName,
        operatorEmail,
        type: appType,
        subject: appSubject,
        statement: appStatement,
        beneficiaryFullName: appBeneficiaryName,
        beneficiaryReference: appBeneficiaryRef,
        beneficiaryTargetUid: appBeneficiaryTargetUid.trim() || undefined,
      });
      setFeedback({
        type: 'ok',
        text: `Trámite asistido administrativamente registrado para ${appBeneficiaryName}.`,
      });
      setAppSubject('');
      setAppBeneficiaryName('');
      setAppBeneficiaryRef('');
      setAppBeneficiaryTargetUid('');
      setAppStatement('');
      await loadAdminSpaceData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible registrar el trámite asistido.',
      });
    } finally {
      setCreatingApp(false);
    }
  };

  const filteredRecipientUsers = recipientUsers.filter((u) => {
    if (!targetUserSearch.trim()) return true;
    const q = targetUserSearch.toLowerCase();
    return (
      u.email.toLowerCase().includes(q) ||
      u.displayName.toLowerCase().includes(q) ||
      u.username.toLowerCase().includes(q)
    );
  });

  if (!user) return null;

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl px-3.5 sm:px-6 lg:px-8 py-6 sm:py-12 space-y-8">
      {/* Encabezado institucional */}
      <div className="no-print rounded-[4px] bg-sovereign-blue text-white border border-royal px-4 py-6 sm:px-8 sm:py-8 shadow-[0_8px_24px_rgba(9,29,58,0.10)] flex flex-col md:flex-row md:items-end md:justify-between gap-5 sm:gap-6">
        <div className="min-w-0">
          <p className="text-xs uppercase tracking-[0.16em] text-gold-trim font-semibold">
            Mi Espacio Institucional Administrativo · {categoryLabel}
          </p>
          <h1 className="mt-1.5 font-serif text-3xl sm:text-4xl font-semibold text-white">
            {adminRecord?.displayName || 'Administración'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-200 max-w-2xl break-words">
            Entorno institucional operativo para gestión documental asistida y trámites por terceros. Operador autorizado: <strong className="text-white">{operatorName}</strong> (<span className="break-all">{operatorEmail}</span>).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {hasEffectiveAdminAccess && (
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="rounded-[4px] inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-white text-navy-deep hover:bg-accent-soft transition-colors min-h-[44px]"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
              <span>Ir al Panel Administrativo</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void signOutUser()}
            className="rounded-[4px] inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium border border-white/25 bg-white/10 text-white hover:bg-white/20 transition-colors min-h-[44px]"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`no-print border p-4 text-sm ${
            feedback.type === 'ok'
              ? 'border-accent/30 bg-surface-muted text-ink'
              : 'border-danger/40 bg-surface-muted text-danger'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Modal / Hoja de impresión limpia */}
      {printableDoc && (
        <section className="print-document-sheet border-2 border-accent bg-surface p-4 sm:p-8 space-y-6">
          <div className="no-print flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
            <p className="text-xs uppercase tracking-widest text-accent font-semibold">
              Vista Oficial para Impresión / Respaldo Físico
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-accent text-accent-ink"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Imprimir / Guardar PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setPrintableDoc(null)}
                className="px-3 py-2 text-xs border border-hairline bg-surface-muted"
              >
                Cerrar vista
              </button>
            </div>
          </div>

          {printableDoc.renderedSnapshot ? (
            <DocumentSnapshotRenderer
              snapshot={printableDoc.renderedSnapshot}
              folio={printableDoc.folio}
              verificationCode={printableDoc.verificationCode}
              title={printableDoc.title}
              showActionToolbar
            />
          ) : (
            <div className="space-y-4">
              <div className="border-b border-hairline pb-4">
                <p className="text-xs uppercase tracking-widest text-gold font-semibold">
                  Ducanado Republicano Samaritano Soberano de Unifexia
                </p>
                <h2 className="mt-1 font-serif text-3xl font-semibold text-ink">
                  {printableDoc.title}
                </h2>
                <p className="mt-1 text-xs text-ink-muted">
                  {printableDoc.issuingAuthority}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs uppercase tracking-wider text-ink-muted">Folio Oficial</p>
                  <p className="font-mono font-semibold text-ink">{printableDoc.folio}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wider text-ink-muted">Código de Verificación</p>
                  <p className="font-mono font-semibold text-ink">{printableDoc.verificationCode}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wider text-ink-muted">Destinatario</p>
                  <p className="font-medium text-ink">
                    {printableDoc.recipientFullName || 'Destinatario registrado'}
                  </p>
                  {printableDoc.recipientReference && (
                    <p className="text-xs text-ink-muted">{printableDoc.recipientReference}</p>
                  )}
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wider text-ink-muted">Fecha de Emisión</p>
                  <p className="text-ink">{printableDoc.issueDate}</p>
                </div>
              </div>

              {printableDoc.documentContentSummary && (
                <div className="border border-hairline bg-surface-muted p-4 text-sm text-ink whitespace-pre-line leading-relaxed">
                  {printableDoc.documentContentSummary}
                </div>
              )}

              <div className="border-t border-hairline pt-4 text-xs text-ink-muted space-y-1">
                <p>
                  Emitido por: <strong>{adminRecord?.displayName || 'Administración'}</strong> · Operador responsable: {printableDoc.issuedByOperatorName || operatorName}
                </p>
                <p className="font-mono break-all">
                  Huella SHA-256: {printableDoc.sha256Checksum}
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      <div className="no-print grid grid-cols-1 lg:grid-cols-12 gap-6 sm:gap-8 items-start">
        {/* Navegación lateral del Mi Espacio Administrativo */}
        <aside className="lg:col-span-3 min-w-0 border border-hairline bg-surface">
          <div className="px-5 py-4 border-b border-hairline">
            <h2 className="text-xs uppercase tracking-widest text-gold font-semibold">
              Entorno Administrativo
            </h2>
          </div>
          <nav className="divide-y divide-hairline">
            {(
              [
                { id: 'perfil', label: 'A. Perfil Institucional', path: '/mi-espacio/perfil', order: '01' },
                { id: 'mis-documentos', label: 'B. Mis documentos (Terceros)', path: '/mi-espacio/mis-documentos', order: '02' },
                { id: 'mis-tramites', label: 'C. Mis trámites (Asistidos)', path: '/mi-espacio/mis-solicitudes', order: '03' },
                { id: 'trazabilidad', label: 'D. Trazabilidad', path: '/mi-espacio', order: '04' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  if (item.id !== 'trazabilidad') {
                    onNavigate(item.path);
                  }
                }}
                className={`w-full text-left px-5 py-3.5 transition-colors flex items-center justify-between gap-3 ${
                  activeTab === item.id
                    ? 'bg-accent-soft text-accent font-semibold'
                    : 'text-ink hover:bg-surface-muted'
                }`}
              >
                <span className="text-sm min-w-0 break-words">{item.label}</span>
                <span className="font-mono text-xs text-gold tabular-nums shrink-0">{item.order}</span>
              </button>
            ))}
          </nav>
        </aside>

        {/* Contenido activo */}
        <div className="lg:col-span-9 min-w-0 space-y-6">
          {loading ? (
            <LoadingState message="Cargando entorno institucional administrativo..." />
          ) : (
            <>
              {/* A. PERFIL INSTITUCIONAL */}
              {activeTab === 'perfil' && (
                <section className="border border-hairline bg-surface p-4 sm:p-8 space-y-6">
                  <div className="border-b border-hairline pb-4">
                    <h2 className="font-serif text-3xl font-semibold text-ink">
                      Perfil Institucional Administrativo
                    </h2>
                    <p className="mt-1 text-sm text-ink-muted">
                      Esta es una cuenta institucional de gestión. No representa identidad civil personal ni registra ciudadanía, fecha de nacimiento ni documentos personales.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 text-sm">
                    <div className="border border-hairline bg-surface-muted p-4 min-w-0">
                      <p className="text-xs uppercase tracking-wider text-ink-muted">Nombre</p>
                      <p className="mt-1 font-serif text-xl font-semibold text-ink">
                        {adminRecord?.displayName || 'Administración'}
                      </p>
                    </div>
                    <div className="border border-hairline bg-surface-muted p-4 min-w-0">
                      <p className="text-xs uppercase tracking-wider text-ink-muted">Tipo de cuenta</p>
                      <p className="mt-1 font-semibold text-ink">
                        Cuenta administrativa
                      </p>
                    </div>
                    <div className="border border-hairline bg-surface-muted p-4 min-w-0">
                      <p className="text-xs uppercase tracking-wider text-ink-muted">
                        Categoría administrativa
                      </p>
                      <p className="mt-1 font-semibold text-accent">{categoryLabel}</p>
                    </div>
                    <div className="border border-hairline bg-surface-muted p-4 min-w-0">
                      <p className="text-xs uppercase tracking-wider text-ink-muted">
                        Operador humano autorizado
                      </p>
                      <p className="mt-1 font-medium text-ink">{operatorName}</p>
                      <p className="text-xs font-mono text-ink-muted break-all">{operatorEmail}</p>
                    </div>
                  </div>

                  {adminRecord?.operatorRoleNote && (
                    <div className="border border-hairline p-4 text-xs text-ink-muted">
                      <strong className="text-ink">Mandato operativo:</strong>{' '}
                      {adminRecord.operatorRoleNote}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 text-sm">
                    <div className="border border-hairline p-4">
                      <p className="text-xs uppercase tracking-wider text-ink-muted">
                        Documentos custodiados
                      </p>
                      <p className="mt-1 font-serif text-2xl font-semibold text-ink tabular-nums">
                        {custodiedDocs.length}
                      </p>
                    </div>
                    <div className="border border-hairline p-4">
                      <p className="text-xs uppercase tracking-wider text-ink-muted">
                        Trámites asistidos
                      </p>
                      <p className="mt-1 font-serif text-2xl font-semibold text-ink tabular-nums">
                        {assistedApps.length}
                      </p>
                    </div>
                    <div className="border border-hairline p-4">
                      <p className="text-xs uppercase tracking-wider text-ink-muted">
                        Eventos trazados
                      </p>
                      <p className="mt-1 font-serif text-2xl font-semibold text-ink tabular-nums">
                        {auditLogs.length}
                      </p>
                    </div>
                  </div>
                </section>
              )}

              {/* B. MIS DOCUMENTOS (REPOSITORIO INSTITUCIONAL PARA TERCEROS) */}
              {activeTab === 'mis-documentos' && (
                <div className="space-y-6 min-w-0">
                  <section className="border border-hairline bg-surface p-4 sm:p-8 space-y-6">
                    <div className="border-b border-hairline pb-4">
                      <h2 className="font-serif text-3xl font-semibold text-ink">
                        Repositorio Documental Institucional para Terceros
                      </h2>
                      <p className="mt-1 text-sm text-ink-muted">
                        Almacena documentos emitidos manualmente para personas sin cuenta o dispositivo propio. Permite imprimir, descargar y entregar posteriormente a la cuenta Unifexiana del destinatario conservando intacto el registro de emisión original.
                      </p>
                    </div>

                    {canIssueManualDocs ? (
                      <form
                        onSubmit={handleIssueManualDoc}
                        className="border border-hairline bg-surface-muted p-4 sm:p-5 space-y-4"
                      >
                        <h3 className="font-serif text-xl font-semibold text-ink">
                          Emitir Documento Manual para Tercero
                        </h3>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                          <div>
                            <label className="block text-xs text-ink-muted mb-1">Folio *</label>
                            <input
                              type="text"
                              required
                              value={docFolio}
                              onChange={(e) => setDocFolio(e.target.value)}
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm font-mono"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="block text-xs text-ink-muted mb-1">
                              Título del documento *
                            </label>
                            <input
                              type="text"
                              required
                              value={docTitle}
                              onChange={(e) => setDocTitle(e.target.value)}
                              placeholder="Ej. Certificado de Ciudadanía Unifexiana"
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-ink-muted mb-1">Categoría *</label>
                            <select
                              value={docCategory}
                              onChange={(e) =>
                                setDocCategory(e.target.value as DocumentCategory)
                              }
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            >
                              {OFFICIAL_DOCUMENT_CATEGORIES.map((cat) => (
                                <option key={cat.value} value={cat.value}>
                                  {cat.label}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs text-ink-muted mb-1">
                              Nivel de acceso al entregar
                            </label>
                            <select
                              value={docTier}
                              onChange={(e) =>
                                setDocTier(e.target.value as DocumentAccessTier)
                              }
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            >
                              <option value="private_owner">Mis Documentos — Privado del titular</option>
                              <option value="citizen">Mis Documentos — Ciudadano</option>
                              <option value="political">Mi Espacio — Documentos políticos</option>
                              <option value="diplomatic">Mi Espacio — Documentos diplomáticos</option>
                              <option value="military">Mi Espacio — Documentos militares</option>
                              <option value="noble">Mi Espacio — Documentos nobiliarios</option>
                              <option value="religious">Mi Espacio — Documentos religiosos</option>
                              <option value="royal">Mi Espacio — Documentos reales</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-xs text-ink-muted mb-1">Fecha *</label>
                            <input
                              type="date"
                              required
                              value={docDate}
                              onChange={(e) => setDocDate(e.target.value)}
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-ink-muted mb-1">
                              Nombre del destinatario *
                            </label>
                            <input
                              type="text"
                              required
                              value={recipientFullName}
                              onChange={(e) => setRecipientFullName(e.target.value)}
                              placeholder="Persona beneficiaria"
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-ink-muted mb-1">
                              Referencia / Identificación del tercero
                            </label>
                            <input
                              type="text"
                              value={recipientReference}
                              onChange={(e) => setRecipientReference(e.target.value)}
                              placeholder="Acta, contacto o referencia local"
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-ink-muted mb-1">
                              Correo de contacto (opcional)
                            </label>
                            <input
                              type="email"
                              value={recipientContactEmail}
                              onChange={(e) => setRecipientContactEmail(e.target.value)}
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            />
                          </div>
                          <div className="sm:col-span-2 min-w-0">
                            <label className="block text-xs text-ink-muted mb-1">
                              Archivo PDF / URL del documento (subir o ingresar enlace HTTPS)
                            </label>
                            <div className="flex flex-col sm:flex-row gap-2 min-w-0">
                              <input
                                type="url"
                                value={docFileUrl}
                                onChange={(e) => setDocFileUrl(e.target.value)}
                                placeholder="https://..."
                                className="min-w-0 w-full flex-1 border border-hairline bg-surface px-3 py-2 text-sm"
                              />
                              <label className="inline-flex items-center justify-center gap-1 px-3 py-2 border border-hairline bg-surface text-xs cursor-pointer shrink-0">
                                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>{uploadingDocFile ? 'Subiendo...' : 'Subir'}</span>
                                <input
                                  type="file"
                                  accept=".pdf,image/*"
                                  className="sr-only"
                                  disabled={uploadingDocFile}
                                  onChange={(e) => {
                                    const file = e.target.files?.[0] ?? null;
                                    e.currentTarget.value = '';
                                    void handleUploadDocPdf(file);
                                  }}
                                />
                              </label>
                            </div>
                          </div>
                          <div>
                            <label className="block text-xs text-ink-muted mb-1">
                              Trámite asistido vinculado (opcional)
                            </label>
                            <select
                              value={linkedAppId}
                              onChange={(e) => setLinkedAppId(e.target.value)}
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            >
                              <option value="">Ninguno</option>
                              {assistedApps.map((app) => (
                                <option key={app.applicationId} value={app.applicationId}>
                                  {app.beneficiaryFullName || app.applicantName} — {app.subject}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div className="sm:col-span-3">
                            <label className="block text-xs text-ink-muted mb-1">
                              Texto o resumen certificable para impresión oficial
                            </label>
                            <textarea
                              rows={3}
                              value={docSummary}
                              onChange={(e) => setDocSummary(e.target.value)}
                              placeholder="Detalle institucional del documento emitido..."
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            />
                          </div>
                          <div className="sm:col-span-3">
                            <label className="block text-xs text-ink-muted mb-1">
                              Autoridad emisora *
                            </label>
                            <input
                              type="text"
                              required
                              value={docAuthority}
                              onChange={(e) => setDocAuthority(e.target.value)}
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            />
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={issuingDoc}
                          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                        >
                          <FileText className="h-4 w-4" aria-hidden="true" />
                          <span>
                            {issuingDoc
                              ? 'Generando código y custodiando...'
                              : 'Emitir y guardar en custodia'}
                          </span>
                        </button>
                      </form>
                    ) : (
                      <div className="border border-hairline bg-surface-muted p-4 text-xs text-ink-muted">
                        Su categoría o asignación modular actual permite consultar documentos en su custodia, pero requiere permiso en <strong>Oficina Documental</strong> o <strong>Centro de Firmas y Sellos</strong> para emitir nuevos folios manuales.
                      </div>
                    )}

                    {/* Modal de entrega a cuenta Unifexiana */}
                    {deliveringDoc && (
                      <form
                        onSubmit={handleDeliverToAccount}
                        className="border-2 border-accent bg-surface-muted p-5 space-y-4"
                      >
                        <div className="flex items-center justify-between gap-4">
                          <h3 className="font-serif text-lg font-semibold text-ink">
                            Entregar Folio {deliveringDoc.folio} a Cuenta Unifexiana
                          </h3>
                          <button
                            type="button"
                            onClick={() => setDeliveringDoc(null)}
                            className="text-xs underline text-ink-muted"
                          >
                            Cancelar
                          </button>
                        </div>
                        <p className="text-xs text-ink-muted leading-relaxed">
                          El documento quedará disponible en el Mi Espacio del destinatario, preservando íntegramente el folio ({deliveringDoc.folio}), código de verificación, huella SHA-256 y la trazabilidad de emisión original.
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block text-xs text-ink-muted mb-1">
                              Filtrar cuenta por correo o nombre
                            </label>
                            <input
                              type="search"
                              value={targetUserSearch}
                              onChange={(e) => setTargetUserSearch(e.target.value)}
                              placeholder="Buscar cuenta..."
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-ink-muted mb-1">
                              Cuenta Unifexiana destinataria *
                            </label>
                            <select
                              required
                              value={selectedTargetUid}
                              onChange={(e) => setSelectedTargetUid(e.target.value)}
                              className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                            >
                              <option value="">Seleccione una cuenta...</option>
                              {filteredRecipientUsers.map((u) => (
                                <option key={u.uid} value={u.uid}>
                                  {u.displayName} ({u.email})
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <button
                          type="submit"
                          disabled={deliverBusy}
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                        >
                          <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>
                            {deliverBusy
                              ? 'Transfiriendo acceso...'
                              : 'Confirmar entrega a cuenta'}
                          </span>
                        </button>
                      </form>
                    )}

                    {/* Listado de documentos en custodia */}
                    {custodiedDocs.length === 0 ? (
                      <EmptyState
                        title="Sin documentos de terceros en custodia"
                        description="Los documentos emitidos manualmente para destinatarios sin cuenta propia aparecerán aquí para impresión, descarga y entrega."
                      />
                    ) : (
                      <div className="divide-y divide-hairline border border-hairline">
                        {custodiedDocs.map((d) => (
                          <div
                            key={d.documentId}
                            className="p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
                          >
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <span className="font-mono font-semibold text-accent">
                                  {d.folio}
                                </span>
                                <span className="text-ink-muted">·</span>
                                <span className="font-mono text-ink-muted">
                                  {d.verificationCode}
                                </span>
                                <span className="text-ink-muted">·</span>
                                <span
                                  className={`px-2 py-0.5 text-[11px] font-medium border ${
                                    d.deliveryStatus === 'delivered_to_account'
                                      ? 'border-green/40 bg-green-soft text-green'
                                      : 'border-gold/40 bg-surface-muted text-ink'
                                  }`}
                                >
                                  {d.deliveryStatus === 'delivered_to_account'
                                    ? `Entregado a ${d.deliveredToEmail}`
                                    : 'En custodia administrativa'}
                                </span>
                              </div>
                              <p className="font-medium text-ink">
                                {d.title}{' '}
                                <span className="text-xs font-normal text-ink-muted">
                                  ({formatDocumentCategoryLabel(d.category)})
                                </span>
                              </p>
                              <p className="text-xs text-ink-muted">
                                Destinatario: <strong>{d.recipientFullName || 'No especificado'}</strong>
                                {d.recipientReference ? ` (${d.recipientReference})` : ''} · Emitido por operador {d.issuedByOperatorName || operatorName}
                              </p>
                            </div>

                            <div className="flex flex-wrap items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => setPrintableDoc(d)}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-hairline bg-surface hover:bg-surface-muted"
                              >
                                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Imprimir</span>
                              </button>
                              {d.fileUrl && (
                                <a
                                  href={d.fileUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  download
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs border border-hairline bg-surface hover:bg-surface-muted"
                                >
                                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Descargar</span>
                                </a>
                              )}
                              {canIssueManualDocs &&
                                d.deliveryStatus !== 'delivered_to_account' && (
                                  <button
                                    type="button"
                                    onClick={() => setDeliveringDoc(d)}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover"
                                  >
                                    <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                                    <span>Entregar a cuenta</span>
                                  </button>
                                )}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                </div>
              )}

              {/* C. MIS TRÁMITES (ASISTIDOS PARA TERCEROS) */}
              {activeTab === 'mis-tramites' && (
                <section className="border border-hairline bg-surface p-4 sm:p-8 space-y-6 min-w-0">
                  <div className="border-b border-hairline pb-4">
                    <h2 className="font-serif text-3xl font-semibold text-ink">
                      Trámites Asistidos Administrativamente (Por Terceros)
                    </h2>
                    <p className="mt-1 text-sm text-ink-muted">
                      Permite iniciar y dar seguimiento a solicitudes en representación de un tercero sin atribuir ciudadanía, identidad legal ni derechos personales a la cuenta administrativa.
                    </p>
                  </div>

                  <form
                    onSubmit={handleCreateAssistedApp}
                    className="border border-hairline bg-surface-muted p-4 sm:p-5 space-y-4"
                  >
                    <h3 className="font-serif text-xl font-semibold text-ink">
                      Registrar Nuevo Trámite Asistido Administrativamente
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs text-ink-muted mb-1">
                          Tipo de trámite *
                        </label>
                        <select
                          value={appType}
                          onChange={(e) => setAppType(e.target.value as ApplicationType)}
                          className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                        >
                          {(Object.keys(APPLICATION_TYPE_LABELS) as ApplicationType[]).map(
                            (tp) => (
                              <option key={tp} value={tp}>
                                {APPLICATION_TYPE_LABELS[tp]}
                              </option>
                            ),
                          )}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs text-ink-muted mb-1">
                          Nombre completo del beneficiario (tercero) *
                        </label>
                        <input
                          type="text"
                          required
                          value={appBeneficiaryName}
                          onChange={(e) => setAppBeneficiaryName(e.target.value)}
                          className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-ink-muted mb-1">
                          Asunto del trámite *
                        </label>
                        <input
                          type="text"
                          required
                          minLength={3}
                          value={appSubject}
                          onChange={(e) => setAppSubject(e.target.value)}
                          placeholder="Ej. Emisión asistida de Cédula de Unifexia"
                          className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-ink-muted mb-1">
                          Referencia del beneficiario (contacto o folio local)
                        </label>
                        <input
                          type="text"
                          value={appBeneficiaryRef}
                          onChange={(e) => setAppBeneficiaryRef(e.target.value)}
                          className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs text-ink-muted mb-1">
                          UID de cuenta Unifexiana destino (opcional si el tercero ya posee cuenta)
                        </label>
                        <input
                          type="text"
                          value={appBeneficiaryTargetUid}
                          onChange={(e) => setAppBeneficiaryTargetUid(e.target.value)}
                          placeholder="Dejar vacío si el beneficiario aún no tiene cuenta"
                          className="w-full border border-hairline bg-surface px-3 py-2 text-sm font-mono"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="block text-xs text-ink-muted mb-1">
                          Fundamentación y detalle del trámite asistido *
                        </label>
                        <textarea
                          rows={3}
                          required
                          minLength={10}
                          value={appStatement}
                          onChange={(e) => setAppStatement(e.target.value)}
                          className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                        />
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={creatingApp}
                      className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                    >
                      <Send className="h-4 w-4" aria-hidden="true" />
                      <span>
                        {creatingApp
                          ? 'Registrando...'
                          : 'Enviar como trámite asistido administrativamente'}
                      </span>
                    </button>
                  </form>

                  {assistedApps.length === 0 ? (
                    <EmptyState
                      title="Sin trámites asistidos registrados"
                      description="Los trámites iniciados en representación de terceros aparecerán aquí con su estado y vínculo documental."
                    />
                  ) : (
                    <div className="divide-y divide-hairline border border-hairline">
                      {assistedApps.map((app) => (
                        <div
                          key={app.applicationId}
                          className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-mono text-ink-muted">
                                {app.applicationId}
                              </span>
                              <span className="px-2 py-0.5 bg-accent-soft text-accent font-medium">
                                Trámite asistido administrativamente
                              </span>
                              <span className="font-mono font-semibold text-ink">
                                Estado: {app.status}
                              </span>
                            </div>
                            <p className="font-medium text-ink">{app.subject}</p>
                            <p className="text-xs text-ink-muted">
                              Beneficiario: <strong>{app.beneficiaryFullName || app.applicantName}</strong>
                              {app.beneficiaryReference ? ` · Ref: ${app.beneficiaryReference}` : ''}
                            </p>
                          </div>

                          {canIssueManualDocs && !app.linkedDocumentId && (
                            <button
                              type="button"
                              onClick={() => {
                                setLinkedAppId(app.applicationId);
                                setRecipientFullName(
                                  app.beneficiaryFullName || app.applicantName,
                                );
                                setRecipientReference(app.beneficiaryReference || '');
                                setDocTitle(app.subject);
                                setActiveTab('mis-documentos');
                              }}
                              className="px-3 py-1.5 text-xs border border-hairline bg-surface-muted hover:bg-canvas shrink-0"
                            >
                              Emitir documento resultante
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* D. TRAZABILIDAD */}
              {activeTab === 'trazabilidad' && (
                <section className="border border-hairline bg-surface p-4 sm:p-8 space-y-5 min-w-0">
                  <div className="flex items-start gap-2.5 border-b border-hairline pb-4">
                    <History className="h-5 w-5 text-accent shrink-0 mt-1" aria-hidden="true" />
                    <div className="min-w-0">
                      <h2 className="font-serif text-2xl sm:text-3xl font-semibold text-ink">
                        Trazabilidad de Operaciones Administrativas
                      </h2>
                      <p className="text-sm text-ink-muted">
                        Registro inmutable que identifica la cuenta institucional, el operador humano responsable y la referencia documental sin exponer datos personales innecesarios.
                      </p>
                    </div>
                  </div>

                  {auditLogs.length === 0 ? (
                    <EmptyState
                      title="Sin eventos registrados"
                      description="Las emisiones manuales, entregas a cuenta, trámites asistidos y resoluciones aparecerán registradas aquí."
                    />
                  ) : (
                    <div className="w-full max-w-full border border-hairline overflow-x-auto">
                      <table className="w-full text-left border-collapse text-sm">
                        <thead>
                          <tr className="border-b border-hairline bg-surface-muted text-xs uppercase tracking-wider text-ink-muted">
                            <th className="py-3 px-4 font-medium">Operación</th>
                            <th className="py-3 px-4 font-medium">Cuenta / Operador</th>
                            <th className="py-3 px-4 font-medium">Referencia</th>
                            <th className="py-3 px-4 font-medium">Detalle</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-hairline">
                          {auditLogs.slice(0, 60).map((log) => (
                            <tr key={log.logId} className="hover:bg-surface-muted/50">
                              <td className="py-3 px-4 font-mono text-xs text-ink whitespace-nowrap">
                                {log.action}
                              </td>
                              <td className="py-3 px-4 text-xs">
                                <span className="block font-medium text-ink">
                                  {log.adminAccountLabel || 'Administración'}
                                </span>
                                <span className="text-ink-muted">
                                  {log.operatorName || log.actorEmail}
                                </span>
                              </td>
                              <td className="py-3 px-4 font-mono text-xs text-ink-muted whitespace-nowrap">
                                {log.targetCollection}/{log.targetId}
                              </td>
                              <td className="py-3 px-4 text-xs text-ink">{log.summary}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
