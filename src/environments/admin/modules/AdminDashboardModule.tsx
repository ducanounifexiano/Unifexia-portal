import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { EmptyState } from '../../../components/ui/EmptyState';
import { LoadingState } from '../../../components/ui/LoadingState';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import {
  ADMIN_CATEGORY_LABELS,
  fetchAllApplications,
  fetchAllCalls,
  fetchAllDocuments,
  fetchAuditLogs,
  normalizeAdminCategory,
} from '../../../lib/firebase/services/adminService';
import { fetchAllNewsArticles } from '../../../lib/firebase/services/newspaperService';
import { fetchAllDocumentServices } from '../../../lib/firebase/services/documentationService';
import type {
  AdminModuleKey,
  ApplicationRecord,
  AuditLogRecord,
  DocumentRecord,
  DocumentServiceRecord,
  InstitutionalCallRecord,
  NewsArticleRecord,
} from '../../../types/portal';

interface AdminDashboardModuleProps {
  onNavigate: (path: string) => void;
}

const MODULE_LABELS: Record<AdminModuleKey, { label: string; path: string }> = {
  dashboard: { label: 'Panel General', path: '/admin' },
  applications: { label: 'Solicitudes y Trámites', path: '/admin/solicitudes' },
  documents: { label: 'Oficina Documental', path: '/admin/documentos' },
  laws: { label: 'Documentos Institucionales', path: '/admin/leyes' },
  calls: { label: 'Convocatorias', path: '/admin/convocatorias' },
  newspaper: { label: 'Periódico Institucional', path: '/admin/periodico' },
  communications: { label: 'Comunicados Oficiales', path: '/admin/comunicados' },
  documentary_office: { label: 'Centro de Firmas y Sellos', path: '/admin/centro-firmas-sellos' },
  authorities: { label: 'Autoridades', path: '/admin/autoridades' },
  registry: { label: 'Registro Ciudadano', path: '/admin/registro' },
  statuses: { label: 'Estados Institucionales', path: '/admin/estados-institucionales' },
  settings: { label: 'Configuración y RBAC', path: '/admin/configuracion' },
};

export function AdminDashboardModule({ onNavigate }: AdminDashboardModuleProps) {
  const { user, adminRecord, isRootAdmin, hasModulePermission, serverSessionVerified } =
    useFirebase();
  const [loading, setLoading] = useState(true);
  const [applications, setApplications] = useState<ApplicationRecord[] | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[] | null>(null);
  const [news, setNews] = useState<NewsArticleRecord[] | null>(null);
  const [calls, setCalls] = useState<InstitutionalCallRecord[] | null>(null);
  const [docServices, setDocServices] = useState<DocumentServiceRecord[] | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadOverview = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [appsRes, docsRes, newsRes, callsRes, svcsRes, logsRes] =
        await Promise.allSettled([
          hasModulePermission('applications') ? fetchAllApplications() : Promise.resolve(null),
          hasModulePermission('documents') ? fetchAllDocuments() : Promise.resolve(null),
          hasModulePermission('newspaper') ? fetchAllNewsArticles() : Promise.resolve(null),
          hasModulePermission('calls') ? fetchAllCalls() : Promise.resolve(null),
          hasModulePermission('documents')
            ? fetchAllDocumentServices()
            : Promise.resolve(null),
          fetchAuditLogs(),
        ]);

      setApplications(appsRes.status === 'fulfilled' ? appsRes.value : null);
      setDocuments(docsRes.status === 'fulfilled' ? docsRes.value : null);
      setNews(newsRes.status === 'fulfilled' ? newsRes.value : null);
      setCalls(callsRes.status === 'fulfilled' ? callsRes.value : null);
      setDocServices(svcsRes.status === 'fulfilled' ? svcsRes.value : null);
      setAuditLogs(logsRes.status === 'fulfilled' ? logsRes.value : []);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'No fue posible cargar el resumen administrativo.',
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadOverview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid]);

  if (loading) {
    return <LoadingState message="Consultando registros operativos en tiempo real..." />;
  }

  const pendingAppsCount =
    applications?.filter((a) =>
      ['submitted', 'under_review', 'info_requested'].includes(a.status),
    ).length ?? null;
  const activeDocsCount =
    documents?.filter((d) => d.status === 'active').length ?? null;
  const publishedNewsCount =
    news?.filter((n) => n.status === 'published').length ?? null;
  const openCallsCount =
    calls?.filter((c) => c.status === 'open' || c.status === 'published').length ?? null;

  const enabledModules = (Object.keys(MODULE_LABELS) as AdminModuleKey[]).filter((k) =>
    hasModulePermission(k),
  );

  return (
    <div className="space-y-8 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-hairline pb-5">
        <div>
          <h3 className="font-serif text-2xl font-semibold text-ink">
            Estado Operativo del Portal
          </h3>
          <p className="mt-1 text-sm text-ink-muted">
            Cifras obtenidas directamente de Firestore según sus módulos autorizados.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadOverview()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-hairline bg-surface text-ink hover:bg-surface-muted transition-colors min-h-[38px]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Actualizar datos</span>
        </button>
      </div>

      {errorMsg && (
        <div className="border border-danger/30 bg-surface-muted p-4 text-sm text-danger">
          {errorMsg}
        </div>
      )}

      {/* Métricas reales según permisos */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="border border-hairline bg-surface p-5 space-y-1.5">
          <p className="text-xs uppercase tracking-wider text-ink-muted">
            Solicitudes en curso
          </p>
          <p className="font-serif text-3xl font-semibold text-ink tabular-nums">
            {pendingAppsCount !== null ? pendingAppsCount : '—'}
          </p>
          <p className="text-xs text-ink-muted">
            {pendingAppsCount !== null
              ? `De ${applications?.length ?? 0} expedientes totales`
              : 'Sin permiso en módulo Solicitudes'}
          </p>
        </div>

        <div className="border border-hairline bg-surface p-5 space-y-1.5">
          <p className="text-xs uppercase tracking-wider text-ink-muted">
            Documentos vigentes
          </p>
          <p className="font-serif text-3xl font-semibold text-ink tabular-nums">
            {activeDocsCount !== null ? activeDocsCount : '—'}
          </p>
          <p className="text-xs text-ink-muted">
            {activeDocsCount !== null
              ? `De ${documents?.length ?? 0} emitidos`
              : 'Sin permiso en módulo Documentos'}
          </p>
        </div>

        <div className="border border-hairline bg-surface p-5 space-y-1.5">
          <p className="text-xs uppercase tracking-wider text-ink-muted">
            Artículos publicados
          </p>
          <p className="font-serif text-3xl font-semibold text-ink tabular-nums">
            {publishedNewsCount !== null ? publishedNewsCount : '—'}
          </p>
          <p className="text-xs text-ink-muted">
            {publishedNewsCount !== null
              ? `De ${news?.length ?? 0} registros editoriales`
              : 'Sin permiso en Periódico'}
          </p>
        </div>

        <div className="border border-hairline bg-surface p-5 space-y-1.5">
          <p className="text-xs uppercase tracking-wider text-ink-muted">
            Convocatorias abiertas
          </p>
          <p className="font-serif text-3xl font-semibold text-ink tabular-nums">
            {openCallsCount !== null ? openCallsCount : '—'}
          </p>
          <p className="text-xs text-ink-muted">
            {openCallsCount !== null
              ? `De ${calls?.length ?? 0} convocatorias`
              : 'Sin permiso en Convocatorias'}
          </p>
        </div>
      </div>

      {/* Sesión y alcances RBAC */}
      <section className="border border-hairline bg-surface-muted p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="font-serif text-lg font-semibold text-ink">
            Credencial Administrativa Institucional Activa
          </h4>
          <span className="font-mono text-xs text-ink-muted">
            {serverSessionVerified ? 'Sesión verificada en servidor' : 'Sesión Firebase'}
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
          <div>
            <p className="text-xs uppercase tracking-wider text-ink-muted">Cuenta institucional</p>
            <p className="mt-0.5 text-ink font-medium">
              {adminRecord?.displayName || 'Administración'}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider text-ink-muted">Categoría administrativa</p>
            <p className="mt-0.5 text-ink font-medium">
              {isRootAdmin
                ? ADMIN_CATEGORY_LABELS.master_admin
                : ADMIN_CATEGORY_LABELS[normalizeAdminCategory(adminRecord)]}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider text-ink-muted">Operador responsable</p>
            <p className="mt-0.5 text-ink font-medium break-all">
              {adminRecord?.operatorName || user?.email}
            </p>
          </div>
          <div>
            <p className="text-xs uppercase tracking-wider text-ink-muted">
              Módulos habilitados
            </p>
            <p className="mt-0.5 text-ink font-medium tabular-nums">
              {enabledModules.length} de 12
              {docServices !== null
                ? ` · ${docServices.filter((s) => s.status === 'published' || s.status === 'enabled').length} servicios documentales activos`
                : ''}
            </p>
          </div>
        </div>
        <div className="pt-2 border-t border-hairline flex flex-wrap gap-2">
          {enabledModules.map((modKey) => (
            <button
              key={modKey}
              type="button"
              onClick={() => onNavigate(MODULE_LABELS[modKey].path)}
              className="px-3 py-1.5 text-xs border border-hairline bg-surface text-ink hover:bg-canvas transition-colors"
            >
              {MODULE_LABELS[modKey].label}
            </button>
          ))}
        </div>
      </section>

      {/* Bitácora de auditoría */}
      <section className="space-y-4">
        <h4 className="font-serif text-xl font-semibold text-ink">
          Bitácora Reciente de Auditoría (Inmutable)
        </h4>
        {auditLogs.length === 0 ? (
          <EmptyState
            title="Sin movimientos registrados en bitácora"
            description="Las aprobaciones de solicitudes, emisiones documentales, publicaciones y cambios de permisos quedarán asentados automáticamente aquí."
          />
        ) : (
          <div className="w-full max-w-full border border-hairline bg-surface overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-hairline bg-surface-muted text-xs uppercase tracking-wider text-ink-muted">
                  <th className="py-3 px-4 font-medium">Módulo</th>
                  <th className="py-3 px-4 font-medium">Acción</th>
                  <th className="py-3 px-4 font-medium">Resumen</th>
                  <th className="py-3 px-4 font-medium">Cuenta / Operador</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline">
                {auditLogs.slice(0, 15).map((log) => (
                  <tr key={log.logId} className="hover:bg-surface-muted/60">
                    <td className="py-3 px-4 font-mono text-xs text-ink-muted whitespace-nowrap">
                      {log.module}
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-ink whitespace-nowrap">
                      {log.action}
                    </td>
                    <td className="py-3 px-4 text-ink min-w-[200px]">{log.summary}</td>
                    <td className="py-3 px-4 text-xs text-ink-muted">
                      <span className="block font-medium text-ink">
                        {log.adminAccountLabel || 'Administración'}
                      </span>
                      <span className="break-all">
                        {log.operatorName ? `${log.operatorName} (${log.operatorEmail || log.actorEmail})` : log.actorEmail}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
