import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  ExternalLink,
  FileSearch,
  RefreshCw,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { EmptyState } from '../../../components/ui/EmptyState';
import { LoadingState } from '../../../components/ui/LoadingState';
import {
  DOCUMENT_STATUS_LABELS,
  formatDocumentCategoryLabel,
  VERIFICATION_STATUS_LABELS,
} from '../../../lib/documentLabels';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import {
  fetchAllCitizens,
  fetchAllDocuments,
  fetchAllUsers,
  fetchDocumentaryOfficeRecords,
  syncDocumentVerificationIndices,
  updateCitizenRegistryRecord,
} from '../../../lib/firebase/services/adminService';
import {
  verifyDocumentByIdentifier,
  type DocumentVerificationMatchResult,
} from '../../../lib/firebase/services/portalService';
import type {
  AffiliationCategory,
  CitizenRecord,
  DocumentaryOfficeRecord,
  DocumentRecord,
  UserAccountRecord,
} from '../../../types/portal';

const AFFILIATION_LABELS: Record<AffiliationCategory, string> = {
  civil: 'Civil / Ciudadanía General',
  nobility: 'Nobleza',
  clergy: 'Clero',
  government: 'Gobierno y Política',
  ducanes_forces: 'Fuerzas Ducanes',
  anpesj: 'ANPESJ',
};

type RegistryTab = 'documentary' | 'citizens' | 'accounts';

export function RegistryModule() {
  const { user, hasModulePermission } = useFirebase();
  const canModifyDocs =
    hasModulePermission('documents') || hasModulePermission('documentary_office');

  const [activeTab, setActiveTab] = useState<RegistryTab>('documentary');
  const [loading, setLoading] = useState(true);
  const [citizens, setCitizens] = useState<CitizenRecord[]>([]);
  const [accounts, setAccounts] = useState<UserAccountRecord[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [officeRecords, setOfficeRecords] = useState<DocumentaryOfficeRecord[]>([]);

  const [search, setSearch] = useState('');
  const [docSearch, setDocSearch] = useState('');

  // Consola de verificación registral integrada
  const [verifyQuery, setVerifyQuery] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] =
    useState<DocumentVerificationMatchResult | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [syncingIndices, setSyncingIndices] = useState(false);

  // Edición de padrón ciudadano
  const [editingCitizen, setEditingCitizen] = useState<CitizenRecord | null>(null);
  const [verifiedFullName, setVerifiedFullName] = useState('');
  const [affiliationCategory, setAffiliationCategory] =
    useState<AffiliationCategory>('civil');
  const [titlesRaw, setTitlesRaw] = useState('');
  const [isPubliclyListed, setIsPubliclyListed] = useState(false);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const loadData = async () => {
    setLoading(true);
    try {
      const [citRes, userRes, docRes, officeRes] = await Promise.allSettled([
        fetchAllCitizens(),
        fetchAllUsers(),
        fetchAllDocuments(),
        fetchDocumentaryOfficeRecords(),
      ]);
      if (citRes.status === 'fulfilled') setCitizens(citRes.value);
      if (userRes.status === 'fulfilled') setAccounts(userRes.value);
      if (docRes.status === 'fulfilled') setDocuments(docRes.value);
      if (officeRes.status === 'fulfilled') setOfficeRecords(officeRes.value);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al cargar el Registro.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData();
  }, []);

  const handleRunRegistryVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = verifyQuery.trim();
    if (!clean) {
      setVerifyError('Ingrese un folio o código de verificación.');
      setVerifyResult(null);
      return;
    }
    setVerifying(true);
    setVerifyError(null);
    try {
      const res = await verifyDocumentByIdentifier({ folio: clean });
      setVerifyResult(res);
    } catch {
      setVerifyError(
        'No fue posible consultar el índice público de verificación en base de datos.',
      );
      setVerifyResult(null);
    } finally {
      setVerifying(false);
    }
  };

  const handleSyncIndices = async () => {
    if (!user?.email || !canModifyDocs) return;
    setSyncingIndices(true);
    setFeedback(null);
    try {
      const count = await syncDocumentVerificationIndices({
        docs: documents,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      setFeedback({
        type: 'ok',
        text:
          count > 0
            ? `Se sincronizaron ${count} registros documentales en los índices públicos por folio y código.`
            : 'No hay documentos emitidos pendientes de sincronización.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible sincronizar los índices de verificación.',
      });
    } finally {
      setSyncingIndices(false);
    }
  };

  const handleSelectCitizen = (cit: CitizenRecord) => {
    setEditingCitizen(cit);
    setVerifiedFullName(cit.verifiedFullName);
    setAffiliationCategory(cit.affiliationCategory);
    setTitlesRaw(cit.titlesOrRanks.join(', '));
    setIsPubliclyListed(cit.isPubliclyListed);
    setFeedback(null);
  };

  const handleConfirmUpdate = async () => {
    if (!editingCitizen || !user?.email) return;
    setSaving(true);
    try {
      const titles = titlesRaw
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await updateCitizenRegistryRecord({
        citizen: editingCitizen,
        verifiedFullName,
        affiliationCategory,
        titlesOrRanks: titles,
        isPubliclyListed,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      setConfirmSaveOpen(false);
      setEditingCitizen(null);
      setFeedback({
        type: 'ok',
        text: `Registro ${editingCitizen.registryNumber} actualizado y sincronizado.`,
      });
      await loadData();
    } catch (err) {
      setConfirmSaveOpen(false);
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al actualizar el registro.',
      });
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <LoadingState message="Cargando Registro Oficial, Base Documental y Padrón..." />;
  }

  const filteredCitizens = citizens.filter((c) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      c.verifiedFullName.toLowerCase().includes(q) ||
      c.registryNumber.toLowerCase().includes(q) ||
      c.uid.toLowerCase().includes(q)
    );
  });

  const filteredDocs = documents.filter((d) => {
    if (!docSearch.trim()) return true;
    const q = docSearch.toLowerCase();
    return (
      d.folio.toLowerCase().includes(q) ||
      d.verificationCode.toLowerCase().includes(q) ||
      d.title.toLowerCase().includes(q) ||
      d.issuingAuthority.toLowerCase().includes(q) ||
      d.documentId.toLowerCase().includes(q)
    );
  });

  const activeDocsCount = documents.filter((d) => d.status === 'active').length;
  const revokedDocsCount = documents.filter((d) => d.status === 'revoked').length;

  return (
    <div className="space-y-8 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-4">
        <div className="min-w-0">
          <h3 className="font-serif text-2xl font-semibold text-ink">
            Registro y Base de Datos Institucional
          </h3>
          <p className="mt-1 text-sm text-ink-muted">
            Integración del registro documental oficial con Verificación Pública de Documentos, Padrón de Ciudadanos aprobados y directorio de cuentas.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="rounded-[4px] inline-flex items-center gap-2 px-3 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-surface-muted"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Recargar</span>
        </button>
      </div>

      {/* Pestañas del módulo Registro */}
      <div className="flex flex-wrap gap-2 border-b border-hairline pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('documentary')}
          className={`rounded-[4px] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border transition-colors ${
            activeTab === 'documentary'
              ? 'bg-accent text-accent-ink border-accent'
              : 'bg-surface text-ink-muted border-hairline hover:text-ink'
          }`}
        >
          <Database className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Registro Documental y Verificación ({documents.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('citizens')}
          className={`rounded-[4px] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border transition-colors ${
            activeTab === 'citizens'
              ? 'bg-accent text-accent-ink border-accent'
              : 'bg-surface text-ink-muted border-hairline hover:text-ink'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Padrón Ciudadano ({citizens.length})</span>
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('accounts')}
          className={`rounded-[4px] inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border transition-colors ${
            activeTab === 'accounts'
              ? 'bg-accent text-accent-ink border-accent'
              : 'bg-surface text-ink-muted border-hairline hover:text-ink'
          }`}
        >
          <Users className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Directorio de Cuentas ({accounts.length})</span>
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-[4px] border p-4 text-sm ${
            feedback.type === 'ok'
              ? 'border-green/40 bg-green-soft/60 text-ink'
              : 'border-danger/40 bg-surface-muted text-danger'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {activeTab === 'documentary' && (
        <div className="space-y-8 min-w-0">
          {/* Aviso de arquitectura permanente */}
          <div className="rounded-[4px] border border-accent/25 bg-accent-soft/35 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1 text-xs sm:text-sm text-ink-muted min-w-0">
              <p className="font-semibold text-ink">
                Verificación Pública de Documentos integrada de forma permanente
              </p>
              <p className="leading-relaxed">
                La consulta pública en <span className="font-mono text-ink">/verificar</span> verifica directamente este registro documental por folio o código único sin exponer datos personales. La modificación de estados documentales se realiza únicamente con trazabilidad (fecha, motivo y responsable) desde Documentos y Oficina Documental.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {canModifyDocs && (
                <button
                  type="button"
                  disabled={syncingIndices || documents.length === 0}
                  onClick={() => void handleSyncIndices()}
                  className="rounded-[4px] px-3 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-surface-muted disabled:opacity-50"
                >
                  {syncingIndices
                    ? 'Sincronizando índices...'
                    : 'Sincronizar índices folio/código'}
                </button>
              )}
              <a
                href="/verificar"
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-[4px] inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover"
              >
                <span>Abrir verificador público</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>

          {/* Métricas documentales reales */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-[4px] border border-hairline bg-surface p-4 space-y-1">
              <p className="text-xs uppercase tracking-wider text-ink-muted">
                Documentos registrados
              </p>
              <p className="font-serif text-3xl font-semibold text-ink tabular-nums">
                {documents.length}
              </p>
              <p className="text-xs text-ink-muted">Archivo histórico conservado</p>
            </div>
            <div className="rounded-[4px] border border-hairline bg-surface p-4 space-y-1">
              <p className="text-xs uppercase tracking-wider text-green font-medium">
                Folios vigentes
              </p>
              <p className="font-serif text-3xl font-semibold text-ink tabular-nums">
                {activeDocsCount}
              </p>
              <p className="text-xs text-ink-muted">Confirmables en /verificar</p>
            </div>
            <div className="rounded-[4px] border border-hairline bg-surface p-4 space-y-1">
              <p className="text-xs uppercase tracking-wider text-danger font-medium">
                Anulados / revocados
              </p>
              <p className="font-serif text-3xl font-semibold text-ink tabular-nums">
                {revokedDocsCount}
              </p>
              <p className="text-xs text-ink-muted">
                Asientos en Oficina Documental: {officeRecords.length}
              </p>
            </div>
          </div>

          {/* Consola rápida de comprobación contra índices públicos */}
          <section className="rounded-[4px] border border-hairline bg-surface-muted p-4 sm:p-6 space-y-4">
            <div className="space-y-1">
              <h4 className="font-serif text-xl font-semibold text-ink">
                Comprobación directa contra índice público de verificación
              </h4>
              <p className="text-xs text-ink-muted">
                Verifica en tiempo real la respuesta pública exacta almacenada en los índices sin PII por folio o código único.
              </p>
            </div>

            <form
              onSubmit={handleRunRegistryVerify}
              className="flex flex-col sm:flex-row gap-3"
            >
              <input
                type="text"
                value={verifyQuery}
                onChange={(e) => setVerifyQuery(e.target.value)}
                placeholder="Ingrese folio (UNX-DOC-...) o código (UNF-...)"
                className="flex-1 rounded-[4px] border border-hairline bg-surface px-3.5 py-2 text-sm font-mono text-ink"
              />
              <button
                type="submit"
                disabled={verifying}
                className="rounded-[4px] inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
              >
                <FileSearch className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{verifying ? 'Consultando...' : 'Consultar índice público'}</span>
              </button>
            </form>

            {verifyError && <p className="text-xs text-danger font-medium">{verifyError}</p>}

            {verifyResult && !verifyError && (
              <div className="rounded-[4px] border border-hairline bg-surface p-4 text-xs space-y-2">
                {verifyResult.outcome !== 'matched' ? (
                  <div className="flex items-center gap-2 text-danger font-semibold">
                    <XCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>
                      Sin coincidencia en el índice público. Si el documento existe en el listado inferior, sincronice índices o verifique su estado.
                    </span>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2 font-semibold">
                      {verifyResult.record.status === 'active' ? (
                        <CheckCircle2 className="h-4 w-4 text-green shrink-0" aria-hidden="true" />
                      ) : (
                        <XCircle className="h-4 w-4 text-danger shrink-0" aria-hidden="true" />
                      )}
                      <span className="text-ink">
                        {verifyResult.record.folio} · {verifyResult.record.verificationCode}
                      </span>
                      <span
                        className={
                          verifyResult.record.status === 'active'
                            ? 'text-green'
                            : verifyResult.record.status === 'superseded'
                              ? 'text-amber-700'
                              : 'text-danger'
                        }
                      >
                        ({VERIFICATION_STATUS_LABELS[verifyResult.record.status]})
                      </span>
                    </div>
                    <p className="text-ink-muted">
                      {formatDocumentCategoryLabel(verifyResult.record.category)} —{' '}
                      <strong className="text-ink">{verifyResult.record.title}</strong> · Emisor:{' '}
                      {verifyResult.record.issuingAuthority} · Registro:{' '}
                      <span className="font-mono">{verifyResult.record.documentId}</span>
                      {verifyResult.record.officeRecordId
                        ? ` / Asiento ${verifyResult.record.officeRecordId}`
                        : ''}
                    </p>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Tabla oficial del Registro Documental */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="font-serif text-xl font-semibold text-ink">
                Registro Documental Oficial ({filteredDocs.length})
              </h4>
              <input
                type="search"
                value={docSearch}
                onChange={(e) => setDocSearch(e.target.value)}
                placeholder="Filtrar por folio, código, título o emisor..."
                className="w-full sm:w-80 rounded-[4px] border border-hairline bg-surface px-3 py-2 text-sm"
              />
            </div>

            {filteredDocs.length === 0 ? (
              <EmptyState
                title="Sin documentos registrados"
                description="Los documentos oficiales emitidos desde el módulo Documentos quedan asentados aquí con su folio, código de verificación y trazabilidad de estado."
              />
            ) : (
              <div className="w-full max-w-full rounded-[4px] border border-hairline bg-surface overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-hairline bg-surface-muted text-xs uppercase tracking-wider text-ink-muted">
                      <th className="py-3 px-4 font-medium">Folio y Código</th>
                      <th className="py-3 px-4 font-medium">Documento</th>
                      <th className="py-3 px-4 font-medium">Emisor y Fecha</th>
                      <th className="py-3 px-4 font-medium">Estado y Trazabilidad</th>
                      <th className="py-3 px-4 font-medium text-right">Verificación</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {filteredDocs.map((docItem) => (
                      <tr key={docItem.documentId} className="hover:bg-surface-muted/60 align-top">
                        <td className="py-3 px-4 font-mono text-xs whitespace-nowrap space-y-1">
                          <div className="font-semibold text-ink">{docItem.folio}</div>
                          <div className="text-accent">{docItem.verificationCode}</div>
                          <div className="text-[11px] text-ink-muted">
                            {docItem.officeRecordId || docItem.documentId}
                          </div>
                        </td>
                        <td className="py-3 px-4 min-w-[200px]">
                          <p className="font-medium text-ink">{docItem.title}</p>
                          <p className="text-xs text-ink-muted">
                            {formatDocumentCategoryLabel(docItem.category)}
                          </p>
                        </td>
                        <td className="py-3 px-4 text-xs text-ink-muted min-w-[180px]">
                          <p className="text-ink">{docItem.issuingAuthority}</p>
                          <p className="font-mono mt-0.5">{docItem.issueDate}</p>
                        </td>
                        <td className="py-3 px-4 text-xs min-w-[220px] space-y-1">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-[3px] border text-[11px] font-semibold ${
                              docItem.status === 'active'
                                ? 'bg-green-soft text-green border-green/30'
                                : 'bg-red-50 text-danger border-danger/30'
                            }`}
                          >
                            {DOCUMENT_STATUS_LABELS[docItem.status]}
                          </span>
                          {docItem.lastStatusReason && (
                            <p className="text-ink-muted break-words">
                              {docItem.lastStatusReason}
                              {docItem.lastStatusChangedByName
                                ? ` · ${docItem.lastStatusChangedByName}`
                                : ''}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <a
                            href={`/verificar?folio=${encodeURIComponent(docItem.folio)}&codigo=${encodeURIComponent(docItem.verificationCode)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
                          >
                            <span>Verificar</span>
                            <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'citizens' && (
        <div className="space-y-6">
          {editingCitizen && (
            <div className="rounded-[4px] border border-accent/30 bg-surface-muted p-4 sm:p-6 space-y-4">
              <h4 className="font-serif text-xl font-semibold text-ink">
                Editar Asiento Registral: {editingCitizen.registryNumber}
              </h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-ink-muted mb-1">
                    Nombre legal verificado *
                  </label>
                  <input
                    type="text"
                    value={verifiedFullName}
                    onChange={(e) => setVerifiedFullName(e.target.value)}
                    className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs text-ink-muted mb-1">
                    Adscripción institucional
                  </label>
                  <select
                    value={affiliationCategory}
                    onChange={(e) =>
                      setAffiliationCategory(e.target.value as AffiliationCategory)
                    }
                    className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                  >
                    {(Object.keys(AFFILIATION_LABELS) as AffiliationCategory[]).map((k) => (
                      <option key={k} value={k}>
                        {AFFILIATION_LABELS[k]}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs text-ink-muted mb-1">
                    Títulos, distinciones o rangos aprobados (separados por coma)
                  </label>
                  <input
                    type="text"
                    value={titlesRaw}
                    onChange={(e) => setTitlesRaw(e.target.value)}
                    className="w-full border border-hairline bg-surface px-3 py-2 text-sm"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-4">
                <label className="inline-flex items-center gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={isPubliclyListed}
                    onChange={(e) => setIsPubliclyListed(e.target.checked)}
                  />
                  <span>Autorizar inclusión en listados públicos autorizados</span>
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingCitizen(null)}
                    className="px-4 py-2 text-xs border border-hairline bg-surface"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmSaveOpen(true)}
                    className="px-5 py-2 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover"
                  >
                    Guardar cambios registrales
                  </button>
                </div>
              </div>
            </div>
          )}

          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h4 className="font-serif text-xl font-semibold text-ink">
                Ciudadanos Aprobados ({citizens.length})
              </h4>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filtrar por nombre, folio o UID..."
                className="w-full sm:w-72 border border-hairline bg-surface px-3 py-2 text-sm"
              />
            </div>

            {filteredCitizens.length === 0 ? (
              <EmptyState
                title="Sin ciudadanos aprobados en el padrón"
                description="Los ciudadanos ingresan al Registro únicamente al aprobar una solicitud de ciudadanía desde el módulo de Solicitudes y Trámites."
              />
            ) : (
              <div className="w-full max-w-full border border-hairline bg-surface overflow-x-auto">
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-hairline bg-surface-muted text-xs uppercase tracking-wider text-ink-muted">
                      <th className="py-3 px-4 font-medium">N.° Registro</th>
                      <th className="py-3 px-4 font-medium">Nombre verificado</th>
                      <th className="py-3 px-4 font-medium">Adscripción</th>
                      <th className="py-3 px-4 font-medium">Estado</th>
                      <th className="py-3 px-4 font-medium text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {filteredCitizens.map((cit) => (
                      <tr key={cit.citizenId} className="hover:bg-surface-muted/60">
                        <td className="py-3 px-4 font-mono text-xs text-ink whitespace-nowrap">
                          {cit.registryNumber}
                        </td>
                        <td className="py-3 px-4 font-medium text-ink">
                          {cit.verifiedFullName}
                        </td>
                        <td className="py-3 px-4 text-xs text-ink-muted">
                          {AFFILIATION_LABELS[cit.affiliationCategory]}
                        </td>
                        <td className="py-3 px-4 text-xs text-ink">
                          {cit.institutionalStatusLabel}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleSelectCitizen(cit)}
                            className="px-3 py-1 text-xs border border-hairline hover:bg-canvas"
                          >
                            Gestionar
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'accounts' && (
        <section className="space-y-3">
          <h4 className="font-serif text-xl font-semibold text-ink">
            Directorio Completo de Cuentas Registradas ({accounts.length})
          </h4>
          <p className="text-xs text-ink-muted">
            Incluye usuarios registrados sin ciudadanía aprobada. El correo se resguarda únicamente para fines de acceso administrativo autorizado.
          </p>
          {accounts.length === 0 ? (
            <EmptyState
              title="Sin cuentas registradas"
              description="Aún no se han sincronizado cuentas de usuario en el directorio."
            />
          ) : (
            <div className="w-full max-w-full border border-hairline bg-surface overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-hairline bg-surface-muted text-xs uppercase tracking-wider text-ink-muted">
                    <th className="py-3 px-4 font-medium">Usuario</th>
                    <th className="py-3 px-4 font-medium">Nombre / Verificación</th>
                    <th className="py-3 px-4 font-medium">Categoría</th>
                    <th className="py-3 px-4 font-medium">UID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {accounts.map((acc) => (
                    <tr key={acc.uid}>
                      <td className="py-3 px-4 font-mono text-xs text-ink">
                        @{acc.username}
                      </td>
                      <td className="py-3 px-4 text-ink">
                        {acc.displayName}{' '}
                        <span className="text-xs text-ink-muted">
                          ({acc.legalNameVerified ? 'Verificado' : 'Sin verificar'})
                        </span>
                      </td>
                      <td className="py-3 px-4 text-xs text-ink-muted">
                        {acc.institutionalStatusLabel} ·{' '}
                        {acc.isCitizen ? 'Ciudadano' : 'No ciudadano'}
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-ink-muted break-all">
                        {acc.uid}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <ConfirmDialog
        isOpen={confirmSaveOpen}
        title="Confirmar modificación registral"
        description={`Se actualizará el asiento oficial de ${verifiedFullName} (${editingCitizen?.registryNumber}) y su nombre verificado en el portal.`}
        isBusy={saving}
        onConfirm={() => void handleConfirmUpdate()}
        onCancel={() => setConfirmSaveOpen(false)}
      />
    </div>
  );
}
