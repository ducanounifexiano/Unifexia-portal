import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  FileCheck2,
  FilePlus2,
  Globe,
  History,
  Layers,
  PowerOff,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { EmptyState } from '../../../components/ui/EmptyState';
import { LoadingState } from '../../../components/ui/LoadingState';
import {
  formatDocumentCategoryLabel,
  normalizeServiceCategories,
  OFFICIAL_DOCUMENT_CATEGORIES,
} from '../../../lib/documentLabels';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import {
  fetchAllAdmins,
  fetchAllDocuments,
  fetchAllInstitutionalServices,
  fetchAllUsers,
} from '../../../lib/firebase/services/adminService';
import {
  fetchAllGraphicSignatures,
  fetchAllInstitutionalSeals,
  fetchAllIssuingActors,
} from '../../../lib/firebase/services/centroFirmasService';
import {
  deleteDocumentServiceSafe,
  DOC_SERVICE_STATUS_LABELS,
  fetchAllDocumentServices,
  transitionDocumentServiceStatus,
  validateServiceDeletionOnServer,
} from '../../../lib/firebase/services/documentationService';
import {
  computePendingLegacyServiceKeys,
  filterUndismissedLegacyServiceKeys,
} from '../../../lib/documentUtils/legacyConsolidationState';
import {
  dismissPendingLegacyServiceConsolidation,
  fetchDismissedLegacyServiceKeys,
  migrateLegacyServicesToNewModules,
  type MigrationExecutionReport,
} from '../../../lib/firebase/services/migrationService';
import type {
  AdminRegistryRecord,
  DocServiceStatus,
  DocumentRecord,
  DocumentServiceRecord,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  IssuingActorRecord,
  OfficialDocumentCategory,
  UserAccountRecord,
} from '../../../types/portal';
import { CreateDocServicePanel } from './documentation/CreateDocServicePanel';
import { DocServiceConfigPanel } from './documentation/DocServiceConfigPanel';
import { EmissionHistoryView } from './documentation/EmissionHistoryView';
import { ManualIssuanceWorkbench } from './documentation/ManualIssuanceWorkbench';

type DocModuleSection = 'catalog' | 'manual' | 'history' | 'create';

export function DocumentsModule() {
  const { user, adminRecord, adminCategory, hasGranularPermission } = useFirebase();
  const operatorName =
    adminRecord?.operatorName || user?.displayName || user?.email || 'Operador Autorizado';

  const canManageServices = hasGranularPermission('manageDocumentServices');
  const canIssueManual = hasGranularPermission('issueManualDocuments');
  const canAnnul = hasGranularPermission('annulDocuments');
  const canReissue = hasGranularPermission('reissueDocuments');

  const [section, setSection] = useState<DocModuleSection>('catalog');
  const [selectedServiceForConfig, setSelectedServiceForConfig] =
    useState<DocumentServiceRecord | null>(null);

  const [loading, setLoading] = useState(true);
  const [services, setServices] = useState<DocumentServiceRecord[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [actors, setActors] = useState<IssuingActorRecord[]>([]);
  const [signatures, setSignatures] = useState<GraphicSignatureRecord[]>([]);
  const [seals, setSeals] = useState<InstitutionalSealRecord[]>([]);
  const [admins, setAdmins] = useState<AdminRegistryRecord[]>([]);
  const [users, setUsers] = useState<UserAccountRecord[]>([]);
  const [pendingLegacyKeys, setPendingLegacyKeys] = useState<string[]>([]);
  const [migrating, setMigrating] = useState(false);
  const [dismissingMigration, setDismissingMigration] = useState(false);
  const [migrationReport, setMigrationReport] = useState<MigrationExecutionReport | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  // Filtros del catálogo de servicios documentales
  const [catalogSearch, setCatalogSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | DocServiceStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | OfficialDocumentCategory>(
    'all',
  );

  // Operaciones de ciclo de vida / archivo / eliminación
  const [transitionBusyId, setTransitionBusyId] = useState('');
  const [deleteDialog, setDeleteDialog] = useState<{
    service: DocumentServiceRecord;
    canDelete: boolean;
    reason: string;
  } | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [
        svcList,
        docList,
        actorList,
        sigList,
        sealList,
        legacyList,
        adminList,
        userList,
        dismissedKeys,
      ] = await Promise.all([
        fetchAllDocumentServices(),
        fetchAllDocuments(),
        fetchAllIssuingActors(),
        fetchAllGraphicSignatures(),
        fetchAllInstitutionalSeals(),
        fetchAllInstitutionalServices().catch(() => []),
        fetchAllAdmins().catch(() => [] as AdminRegistryRecord[]),
        fetchAllUsers().catch(() => [] as UserAccountRecord[]),
        fetchDismissedLegacyServiceKeys().catch(() => new Set<string>()),
      ]);

      setServices(svcList);
      setDocuments(docList);
      setActors(actorList);
      setSignatures(sigList);
      setSeals(sealList);
      setAdmins(adminList);
      setUsers(userList);

      const allPendingKeys = computePendingLegacyServiceKeys(legacyList, svcList);
      setPendingLegacyKeys(
        filterUndismissedLegacyServiceKeys(allPendingKeys, dismissedKeys),
      );

      if (selectedServiceForConfig) {
        const refreshed = svcList.find(
          (s) => s.serviceId === selectedServiceForConfig.serviceId,
        );
        if (refreshed) setSelectedServiceForConfig(refreshed);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al cargar Oficina Documental.',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedServiceForConfig]);

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleRunMigration = async () => {
    if (!user?.email) return;
    setMigrating(true);
    setFeedback(null);
    try {
      const rep = await migrateLegacyServicesToNewModules({
        actorUid: user.uid,
        actorEmail: user.email,
        operatorName,
      });
      setMigrationReport(rep);
      setFeedback({
        type: 'ok',
        text: `Consolidación completada sin pérdida de datos: ${rep.migratedToDocumentationCount} a Oficina Documental, ${rep.migratedToCallsCount} a Convocatorias y ${rep.seededIssuingActorsCount} emisores base en Centro de Firmas y Sellos.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error en consolidación de servicios.',
      });
    } finally {
      setMigrating(false);
    }
  };

  const handleDismissMigration = async () => {
    if (!user?.email || pendingLegacyKeys.length === 0) return;
    setDismissingMigration(true);
    setFeedback(null);
    try {
      await dismissPendingLegacyServiceConsolidation({
        actorUid: user.uid,
        actorEmail: user.email,
        operatorName,
        dismissedKeys: pendingLegacyKeys,
      });
      setPendingLegacyKeys([]);
      setFeedback({
        type: 'ok',
        text: 'Aviso ocultado: se respetó la eliminación voluntaria y no se recrearon los servicios.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible registrar la omisión de consolidación.',
      });
    } finally {
      setDismissingMigration(false);
    }
  };

  const handleLifecycleChange = async (
    svc: DocumentServiceRecord,
    nextStatus: DocServiceStatus,
  ) => {
    if (!user?.email) return;
    setTransitionBusyId(svc.serviceId);
    setFeedback(null);
    try {
      await transitionDocumentServiceStatus(svc, nextStatus, user.uid, user.email);
      setFeedback({
        type: 'ok',
        text: `Servicio "${svc.name}" actualizado a "${DOC_SERVICE_STATUS_LABELS[nextStatus]}".`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible cambiar el estado del servicio.',
      });
    } finally {
      setTransitionBusyId('');
    }
  };

  const handleRequestDeleteService = async (svc: DocumentServiceRecord) => {
    setFeedback(null);
    if (svc.status === 'published') {
      setDeleteDialog({
        service: svc,
        canDelete: false,
        reason:
          'Este servicio se encuentra publicado. Debe retirar su publicación antes de archivar o solicitar su eliminación.',
      });
      return;
    }

    setTransitionBusyId(svc.serviceId);
    try {
      const check = await validateServiceDeletionOnServer(svc.serviceId);
      setDeleteDialog({
        service: svc,
        canDelete: check.canDelete,
        reason: check.canDelete
          ? `¿Desea eliminar permanentemente "${svc.name}" (${svc.code})? No existen documentos emitidos, solicitudes ni folios consumidos vinculados.`
          : `${check.reason} Recomendación institucional: utilice «Archivar» para conservar íntegro todo el historial.`,
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible validar la eliminación en el servidor.',
      });
    } finally {
      setTransitionBusyId('');
    }
  };

  const handleConfirmDeleteOrArchive = async () => {
    if (!deleteDialog || !user?.email) return;
    setDeletingBusy(true);
    try {
      if (deleteDialog.canDelete) {
        await deleteDocumentServiceSafe(deleteDialog.service, user.uid, user.email);
        setFeedback({
          type: 'ok',
          text: `Servicio "${deleteDialog.service.name}" eliminado correctamente.`,
        });
      } else {
        await transitionDocumentServiceStatus(
          deleteDialog.service,
          'archived',
          user.uid,
          user.email,
        );
        setFeedback({
          type: 'ok',
          text: `Servicio "${deleteDialog.service.name}" archivado conservando sus emisiones e historial.`,
        });
      }
      setDeleteDialog(null);
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al procesar el servicio.',
      });
      setDeleteDialog(null);
    } finally {
      setDeletingBusy(false);
    }
  };

  const filteredServices = useMemo(() => {
    const q = catalogSearch.trim().toLowerCase();
    return services.filter((svc) => {
      if (statusFilter !== 'all' && svc.status !== statusFilter) return false;
      if (categoryFilter !== 'all') {
        const cats = normalizeServiceCategories(svc);
        if (!cats.includes(categoryFilter)) return false;
      }
      if (!q) return true;
      return `${svc.code} ${svc.name} ${svc.shortDescription} ${svc.issuerAuthorityName} ${svc.issuerEntityName}`
        .toLowerCase()
        .includes(q);
    });
  }, [services, statusFilter, categoryFilter, catalogSearch]);

  if (loading && services.length === 0) {
    return <LoadingState message="Cargando módulo de Oficina Documental..." />;
  }

  // Mini-panel de configuración de servicio convencional (5 pestañas)
  if (selectedServiceForConfig && user?.email) {
    const canConfigureInstitutionalEffects =
      adminCategory === 'master_admin' || Boolean(adminRecord?.modules?.statuses);
    return (
      <DocServiceConfigPanel
        service={selectedServiceForConfig}
        actors={actors}
        signatures={signatures}
        seals={seals}
        admins={admins}
        actorUid={user.uid}
        actorEmail={user.email}
        canManageService={canManageServices}
        canConfigureInstitutionalEffects={canConfigureInstitutionalEffects}
        onBack={() => setSelectedServiceForConfig(null)}
        onSaved={loadAll}
      />
    );
  }

  return (
    <div className="space-y-6 min-w-0">
      {/* Cabecera institucional + estrictamente 4 botones principales */}
      <div className="bg-surface border border-hairline rounded-sm p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <div className="text-[11px] uppercase tracking-[0.14em] text-gold-dark font-semibold">
              Trámites documentales para titulares, emisión oficial y trazabilidad
            </div>
            <h2 className="font-serif text-xl sm:text-2xl text-navy-deep mt-1">
              Módulo de Oficina Documental
            </h2>
            <p className="text-sm text-ink-muted mt-1 max-w-3xl">
              Gestione los servicios documentales para usuarios y titulares, formularios
              dinámicos, diseñador visual multi-página, emisión manual o dirigida y el
              historial oficial con snapshots inmutables, sustitución y anulación. Los
              documentos institucionales generales se administran ahora en Documentos
              Institucionales.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>

        {/* 4 accesos principales de Oficina Documental */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 pt-2 border-t border-hairline">
          <button
            type="button"
            disabled={!canManageServices}
            onClick={() => setSection('create')}
            className={`min-h-[48px] px-4 py-2.5 text-left rounded-sm border transition-colors cursor-pointer flex items-center gap-2.5 disabled:opacity-50 ${
              section === 'create'
                ? 'bg-sovereign-blue text-white border-sovereign-blue'
                : 'bg-canvas border-hairline text-navy-deep hover:border-sovereign-blue'
            }`}
          >
            <FilePlus2 className="w-4 h-4 shrink-0" />
            <div>
              <div className="text-xs font-semibold">1. Crear servicio</div>
              <div className="text-[10px] opacity-80">Trámite vinculado a titular</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSection('manual')}
            className={`min-h-[48px] px-4 py-2.5 text-left rounded-sm border transition-colors cursor-pointer flex items-center gap-2.5 ${
              section === 'manual'
                ? 'bg-sovereign-blue text-white border-sovereign-blue'
                : 'bg-canvas border-hairline text-navy-deep hover:border-sovereign-blue'
            }`}
          >
            <FileCheck2 className="w-4 h-4 shrink-0" />
            <div>
              <div className="text-xs font-semibold">2. Emisión manual</div>
              <div className="text-[10px] opacity-80">Bandeja directa autorizada</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSection('catalog')}
            className={`min-h-[48px] px-4 py-2.5 text-left rounded-sm border transition-colors cursor-pointer flex items-center gap-2.5 ${
              section === 'catalog'
                ? 'bg-sovereign-blue text-white border-sovereign-blue'
                : 'bg-canvas border-hairline text-navy-deep hover:border-sovereign-blue'
            }`}
          >
            <Layers className="w-4 h-4 shrink-0" />
            <div>
              <div className="text-xs font-semibold">
                3. Catálogo de servicios ({services.length})
              </div>
              <div className="text-[10px] opacity-80">Servicios para titulares</div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSection('history')}
            className={`min-h-[48px] px-4 py-2.5 text-left rounded-sm border transition-colors cursor-pointer flex items-center gap-2.5 ${
              section === 'history'
                ? 'bg-sovereign-blue text-white border-sovereign-blue'
                : 'bg-canvas border-hairline text-navy-deep hover:border-sovereign-blue'
            }`}
          >
            <History className="w-4 h-4 shrink-0" />
            <div>
              <div className="text-xs font-semibold">
                4. Historial de emisiones ({documents.length})
              </div>
              <div className="text-[10px] opacity-80">Reexpedir y anular</div>
            </div>
          </button>
        </div>
      </div>

      {/* Aviso idempotente de consolidación cuando falta un servicio heredado o el catálogo está vacío */}
      {pendingLegacyKeys.length > 0 && canManageServices && (
        <div className="bg-amber-50 border border-amber-300 rounded-sm p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="text-xs text-amber-950 space-y-1">
            <div>
              <strong>Reorganización desde antiguo módulo Servicios:</strong> Existen
              servicios heredados pendientes de consolidar hacia Oficina Documental,
              Convocatorias y Centro de Firmas y Sellos sin pérdida de datos históricos.
            </div>
            <div className="text-[11px] text-amber-900">
              Si eliminó un servicio de forma involuntaria, elija <strong>Consolidar</strong>{' '}
              para restaurarlo; si lo eliminó de manera voluntaria, elija{' '}
              <strong>No consolidar</strong> para ocultar este mensaje.
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleRunMigration}
              disabled={migrating || dismissingMigration}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-900 text-white rounded-sm hover:bg-amber-950 cursor-pointer disabled:opacity-60"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              {migrating ? 'Consolidando...' : 'Consolidar'}
            </button>
            <button
              type="button"
              onClick={handleDismissMigration}
              disabled={migrating || dismissingMigration}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold border border-amber-400 bg-white text-amber-950 rounded-sm hover:bg-amber-100 cursor-pointer disabled:opacity-60"
            >
              <X className="w-3.5 h-3.5" />
              {dismissingMigration ? 'Ocultando...' : 'No consolidar'}
            </button>
          </div>
        </div>
      )}

      {migrationReport && migrationReport.details.length > 0 && (
        <div className="bg-surface border border-hairline rounded-sm p-4 text-xs space-y-1">
          <div className="font-semibold text-navy-deep">Detalle de migración ejecutada:</div>
          <ul className="list-disc pl-5 text-ink-muted space-y-0.5">
            {migrationReport.details.map((d, i) => (
              <li key={i}>{d}</li>
            ))}
          </ul>
        </div>
      )}

      {feedback && (
        <div
          className={`border px-4 py-3 rounded-sm text-xs ${
            feedback.type === 'ok'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
              : 'border-red-300 bg-red-50 text-red-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* SECCIÓN 1: Crear servicio documental para titulares */}
      {section === 'create' && user?.email && (
        <CreateDocServicePanel
          actorUid={user.uid}
          actorEmail={user.email}
          onCancel={() => setSection('catalog')}
          onCreated={(created) => {
            setServices((prev) => [created, ...prev]);
            setSection('catalog');
            setSelectedServiceForConfig(created);
          }}
        />
      )}

      {/* SECCIÓN 2: Emisión manual directa */}
      {section === 'manual' && user?.email && (
        <ManualIssuanceWorkbench
          services={services}
          signatures={signatures}
          seals={seals}
          users={users}
          actorUid={user.uid}
          actorEmail={user.email}
          operatorName={operatorName}
          adminCategory={adminCategory}
          hasManualPermission={canIssueManual}
          onIssuedSuccess={() => void loadAll()}
        />
      )}

      {/* SECCIÓN 3: Catálogo de servicios documentales vinculados a titulares */}
      {section === 'catalog' && (
        <div className="space-y-6">
          <div className="bg-surface border border-hairline rounded-sm p-4 grid grid-cols-1 md:grid-cols-4 gap-3">
            <div className="relative md:col-span-2">
              <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Buscar por código, nombre o emisor..."
                className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-hairline rounded-sm bg-canvas"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) =>
                setCategoryFilter(e.target.value as 'all' | OfficialDocumentCategory)
              }
              className="min-h-[40px] px-3 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-navy-deep"
            >
              <option value="all">Todas las categorías (7)</option>
              {OFFICIAL_DOCUMENT_CATEGORIES.map((cat) => (
                <option key={cat.value} value={cat.value}>
                  {cat.label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'all' | DocServiceStatus)
              }
              className="min-h-[40px] px-3 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-navy-deep"
            >
              <option value="all">Todos los estados ({services.length})</option>
              {(Object.keys(DOC_SERVICE_STATUS_LABELS) as DocServiceStatus[]).map((st) => (
                <option key={st} value={st}>
                  {DOC_SERVICE_STATUS_LABELS[st]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-3">
            <div className="border-b border-hairline pb-2">
              <h3 className="font-serif text-lg text-navy-deep">
                Servicios documentales convencionales ({filteredServices.length})
              </h3>
              <p className="text-xs text-ink-muted">
                Servicios orientados a solicitudes de titulares y emisión manual dirigida.
              </p>
            </div>
              {filteredServices.length === 0 ? (
            <EmptyState
              title="Sin servicios documentales que coincidan con el filtro"
              description="Utilice «1. Crear servicio» para dar de alta un nuevo documento oficial o ajuste los filtros del catálogo."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredServices.map((svc) => {
                const busy = transitionBusyId === svc.serviceId;
                const categoryLabel = formatDocumentCategoryLabel(
                  svc.category,
                  svc.categories,
                );
                return (
                  <div
                    key={svc.serviceId}
                    className="bg-surface border border-hairline rounded-sm p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-ink-muted">
                        <span>{svc.code}</span>
                        <span
                          className={
                            svc.status === 'published' || svc.status === 'enabled'
                              ? 'text-emerald-800 font-semibold'
                              : svc.status === 'archived'
                                ? 'text-slate-600 font-semibold'
                                : 'text-amber-800 font-semibold'
                          }
                        >
                          {DOC_SERVICE_STATUS_LABELS[svc.status]}
                        </span>
                      </div>

                      <h3 className="font-serif text-lg text-navy-deep break-words">
                        {svc.name}
                      </h3>

                      <div className="text-xs text-ink-muted">
                        <span className="font-medium text-ink">{categoryLabel}</span>
                        <span className="mx-1.5 text-slate-300">·</span>
                        <span>
                          {svc.issuerAuthorityName || svc.issuerEntityName || 'Sin emisor'}
                        </span>
                      </div>

                      {svc.needsCategoryReview && (
                        <div className="inline-flex items-center gap-1 rounded-sm border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-900">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>Categoría pendiente de revisión</span>
                        </div>
                      )}

                      {svc.shortDescription && (
                        <p className="text-xs text-ink-secondary line-clamp-2 pt-1">
                          {svc.shortDescription}
                        </p>
                      )}
                    </div>

                    <div className="pt-3 border-t border-hairline space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                        <span>{svc.locations.length} ubicación(es)</span>
                        <span>
                          Plantilla v{svc.templateConfig?.templateVersion || 1} (
                          {svc.templateConfig?.pages?.length || 1} pág.)
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setSelectedServiceForConfig(svc)}
                          className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
                        >
                          <Settings className="w-3.5 h-3.5" />
                          Configurar
                        </button>

                        {canManageServices && svc.status !== 'archived' && (
                          <>
                            {(svc.status === 'created' ||
                              svc.status === 'configured' ||
                              svc.status === 'disabled') && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleLifecycleChange(svc, 'enabled')}
                                className="min-h-[40px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                                Habilitar
                              </button>
                            )}

                            {svc.status === 'enabled' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleLifecycleChange(svc, 'published')
                                }
                                className="min-h-[40px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-sm hover:bg-emerald-900 cursor-pointer disabled:opacity-50"
                              >
                                <Globe className="w-3.5 h-3.5" />
                                Publicar
                              </button>
                            )}

                            {svc.status === 'published' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void handleLifecycleChange(svc, 'disabled')
                                }
                                className="min-h-[40px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-amber-300 bg-amber-50 text-amber-950 rounded-sm hover:bg-amber-100 cursor-pointer disabled:opacity-50"
                              >
                                <PowerOff className="w-3.5 h-3.5" />
                                Deshabilitar
                              </button>
                            )}

                            {svc.status !== 'published' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleLifecycleChange(svc, 'archived')}
                                className="min-h-[40px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-hairline bg-canvas text-ink-muted rounded-sm hover:text-ink cursor-pointer disabled:opacity-50"
                                title="Archivar conservando historial"
                              >
                                <Archive className="w-3.5 h-3.5" />
                                Archivar
                              </button>
                            )}
                          </>
                        )}

                        {canManageServices && svc.status === 'archived' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleLifecycleChange(svc, 'configured')}
                            className="min-h-[40px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer disabled:opacity-50"
                          >
                            Restaurar
                          </button>
                        )}

                        {canManageServices && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleRequestDeleteService(svc)}
                            className="min-h-[40px] inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-red-200 bg-red-50 text-red-900 rounded-sm hover:bg-red-100 cursor-pointer disabled:opacity-50"
                            title="Validar eliminación segura en servidor"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Eliminar
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          </div>
        </div>
      )}

      {/* SECCIÓN 4: Historial completo de emisiones */}
      {section === 'history' && user?.email && (
        <EmissionHistoryView
          documents={documents}
          services={services}
          signatures={signatures}
          seals={seals}
          actorUid={user.uid}
          actorEmail={user.email}
          operatorName={operatorName}
          canAnnul={canAnnul}
          canReissue={canReissue}
          onRefresh={loadAll}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(deleteDialog)}
        title={
          deleteDialog?.canDelete
            ? 'Confirmar eliminación permanente del servicio'
            : 'Servicio protegido por historial institucional'
        }
        description={deleteDialog?.reason || ''}
        confirmLabel={
          deleteDialog?.canDelete ? 'Eliminar definitivamente' : 'Archivar servicio'
        }
        isDanger={Boolean(deleteDialog?.canDelete)}
        isBusy={deletingBusy}
        onConfirm={() => void handleConfirmDeleteOrArchive()}
        onCancel={() => setDeleteDialog(null)}
      />
    </div>
  );
}
