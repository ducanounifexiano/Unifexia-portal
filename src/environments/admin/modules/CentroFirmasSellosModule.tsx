import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  PenTool,
  RefreshCw,
  Search,
  Settings,
  Stamp,
  UserPlus,
} from 'lucide-react';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import {
  changeIssuingActorStatus,
  deleteGraphicSignatureSafely,
  deleteInstitutionalSealSafely,
  deleteIssuingActorSafely,
  fetchAllGraphicSignatures,
  fetchAllInstitutionalSeals,
  fetchAllIssuingActors,
  fetchIssuingCenterHistory,
  isIssuingResourceCurrentlyUsable,
  ISSUING_ACTOR_TYPE_LABELS,
  RESOURCE_STATUS_LABELS,
  saveGraphicSignature,
  saveInstitutionalSeal,
  saveIssuingActor,
  updateGraphicSignatureFull,
  updateGraphicSignatureStatus,
  updateInstitutionalSealFull,
  updateInstitutionalSealStatus,
} from '../../../lib/firebase/services/centroFirmasService';
import { ActorDetailPanel } from './centroFirmas/ActorDetailPanel';
import { ActorFormModal, type ActorFormStatus } from './centroFirmas/ActorFormModal';
import { ResourceStatusDrawerModal } from './centroFirmas/ResourceStatusDrawerModal';
import { SealModal } from './centroFirmas/SealModal';
import { SignatureModal } from './centroFirmas/SignatureModal';
import type {
  DocumentCategory,
  GraphicSignatureRecord,
  InstitutionalSealRecord,
  IssuingActorRecord,
  IssuingActorType,
  IssuingCenterDependencyReport,
  IssuingCenterHistoryEntry,
  IssuingResourceStatus,
} from '../../../types/portal';

type PendingDeleteTarget =
  | { kind: 'actor'; actor: IssuingActorRecord; report: IssuingCenterDependencyReport }
  | { kind: 'signature'; signature: GraphicSignatureRecord; report: IssuingCenterDependencyReport }
  | { kind: 'seal'; seal: InstitutionalSealRecord; report: IssuingCenterDependencyReport }
  | null;

const ACTOR_STATUS_BADGE_MAP: Record<string, string> = {
  active: 'bg-emerald-50 border-emerald-300 text-emerald-900',
  disabled: 'bg-slate-100 border-slate-300 text-slate-800',
  suspended: 'bg-amber-50 border-amber-300 text-amber-900',
  revoked: 'bg-red-50 border-red-300 text-red-900',
  archived: 'bg-slate-100 border-slate-300 text-ink-muted',
};

export function CentroFirmasSellosModule() {
  const { user, adminRecord, hasGranularPermission } = useFirebase();

  const canCreateActors = hasGranularPermission('createIssuingActors');
  const canEditActors = hasGranularPermission('editIssuingActors');
  const canRegisterSignatures = hasGranularPermission('registerGraphicSignatures');
  const canEditSignatures = hasGranularPermission('editGraphicSignatures');
  const canRegisterSeals = hasGranularPermission('registerInstitutionalSeals');
  const canEditSeals = hasGranularPermission('editInstitutionalSeals');
  const canSuspendReactivate = hasGranularPermission('suspendReactivateIssuingResources');
  const canDeleteResources = hasGranularPermission('deleteIssuingResources');
  const canViewHistory = hasGranularPermission('viewIssuingHistory');

  const hasAnyWritePerm =
    canCreateActors ||
    canEditActors ||
    canRegisterSignatures ||
    canEditSignatures ||
    canRegisterSeals ||
    canEditSeals ||
    canSuspendReactivate ||
    canDeleteResources;

  const [actors, setActors] = useState<IssuingActorRecord[]>([]);
  const [signatures, setSignatures] = useState<GraphicSignatureRecord[]>([]);
  const [seals, setSeals] = useState<InstitutionalSealRecord[]>([]);
  const [historyEntries, setHistoryEntries] = useState<IssuingCenterHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Vista activa: null = Pantalla principal (Catálogo de emisores + Crear nuevo emisor)
  // string = Configuración individual del emisor seleccionado
  const [configuredActorId, setConfiguredActorId] = useState<string | null>(null);

  // Filtros del Catálogo de emisores
  const [actorSearch, setActorSearch] = useState('');
  const [actorTypeFilter, setActorTypeFilter] = useState<'all' | IssuingActorType>('all');
  const [actorStatusFilter, setActorStatusFilter] = useState<'all' | ActorFormStatus>('all');

  // Modales activos
  const [actorModalState, setActorModalState] = useState<{
    isOpen: boolean;
    editingActor: IssuingActorRecord | null;
  }>({ isOpen: false, editingActor: null });

  const [sigModalState, setSigModalState] = useState<{
    isOpen: boolean;
    editingSignature: GraphicSignatureRecord | null;
    preselectedActorId?: string;
  }>({ isOpen: false, editingSignature: null });

  const [sealModalState, setSealModalState] = useState<{
    isOpen: boolean;
    editingSeal: InstitutionalSealRecord | null;
    preselectedActorId?: string;
  }>({ isOpen: false, editingSeal: null });

  const [statusModalTarget, setStatusModalTarget] = useState<
    | { kind: 'signature'; record: GraphicSignatureRecord }
    | { kind: 'seal'; record: InstitutionalSealRecord }
    | null
  >(null);

  const [pendingDelete, setPendingDelete] = useState<PendingDeleteTarget>(null);
  const [savingAction, setSavingAction] = useState(false);

  const operatorName =
    adminRecord?.operatorName || user?.displayName || user?.email || 'Operador Autorizado';

  const loadData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [actorList, sigList, sealList, historyList] = await Promise.all([
        fetchAllIssuingActors(),
        fetchAllGraphicSignatures(),
        fetchAllInstitutionalSeals(),
        canViewHistory ? fetchIssuingCenterHistory().catch(() => []) : Promise.resolve([]),
      ]);
      setActors(actorList);
      setSignatures(sigList);
      setSeals(sealList);
      setHistoryEntries(historyList);
      setConfiguredActorId((prev) =>
        prev && actorList.some((a) => a.actorId === prev) ? prev : null,
      );
    } catch (error) {
      setErrorMsg(
        error instanceof Error
          ? error.message
          : 'No fue posible cargar el Centro de Firmas y Sellos.',
      );
    } finally {
      setLoading(false);
    }
  }, [canViewHistory]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  // Handlers de Autoridades / Entidades / Instituciones
  const handleSaveActor = async (payload: {
    actorId?: string;
    customActorId?: string;
    actorType: IssuingActorType;
    code: string;
    name: string;
    officialTitle: string;
    holderName: string;
    parentEntityId: string;
    description: string;
    complementaryInfo: string;
    status: ActorFormStatus;
    note: string;
    confirmRelationChange: boolean;
    relationChangeReason: string;
  }) => {
    if (!user?.email) return;
    setSavingAction(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const parentObj = actors.find((a) => a.actorId === payload.parentEntityId);
      const savedId = await saveIssuingActor({
        actorId: payload.actorId,
        customActorId: payload.customActorId,
        actorType: payload.actorType,
        code: payload.code,
        name: payload.name,
        officialTitle: payload.officialTitle,
        holderName: payload.holderName,
        parentEntityId: payload.parentEntityId,
        parentEntityName: parentObj?.name || '',
        description: payload.description,
        complementaryInfo: payload.complementaryInfo,
        status: payload.status,
        note: payload.note,
        confirmRelationChange: payload.confirmRelationChange,
        relationChangeReason: payload.relationChangeReason,
        actorUid: user.uid,
        actorEmail: user.email,
        operatorName,
      });
      setActorModalState({ isOpen: false, editingActor: null });
      setFeedbackMsg(`Emisor "${payload.name}" guardado con identificador ${savedId}.`);
      await loadData();
      if (!payload.actorId) {
        setConfiguredActorId(savedId);
      }
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No se pudo guardar el emisor.',
      );
    } finally {
      setSavingAction(false);
    }
  };

  const handleChangeActorStatus = async (
    actor: IssuingActorRecord,
    nextStatus: ActorFormStatus,
    reason: string,
  ) => {
    if (!user?.email) return;
    setSavingAction(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await changeIssuingActorStatus({
        actor,
        nextStatus,
        reason,
        actorUid: user.uid,
        actorEmail: user.email,
        operatorName,
      });
      setFeedbackMsg(
        `Estado de "${actor.name}" actualizado a ${RESOURCE_STATUS_LABELS[nextStatus]}.`,
      );
      await loadData();
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No fue posible actualizar el estado del emisor.',
      );
    } finally {
      setSavingAction(false);
    }
  };

  // Handlers de Firmas Gráficas
  const handleCreateSignature = async (payload: {
    ownerActor: IssuingActorRecord;
    label: string;
    description: string;
    captureMethod: 'drawn_canvas' | 'uploaded_cleaned';
    transparentPngBlob: Blob;
    imageDataUrl: string;
    originalFile: File | null;
    status: IssuingResourceStatus;
    validFrom: string;
    validUntil: string;
    usageConditions: string;
    allowedDocumentCategories: DocumentCategory[];
  }) => {
    if (!user?.email) return;
    setSavingAction(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await saveGraphicSignature({
        ...payload,
        actorUid: user.uid,
        actorEmail: user.email,
        operatorName,
      });
      setSigModalState({ isOpen: false, editingSignature: null });
      setFeedbackMsg(
        `Firma gráfica "${payload.label}" registrada en PNG transparente para ${payload.ownerActor.name}.`,
      );
      await loadData();
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No fue posible guardar la firma gráfica.',
      );
    } finally {
      setSavingAction(false);
    }
  };

  const handleUpdateSignature = async (payload: {
    signature: GraphicSignatureRecord;
    ownerActor: IssuingActorRecord;
    label: string;
    description: string;
    status: IssuingResourceStatus;
    validFrom: string;
    validUntil: string;
    usageConditions: string;
    allowedDocumentCategories: DocumentCategory[];
    ownerTransferReason: string;
    reason: string;
    replacementGraphic: {
      captureMethod: 'drawn_canvas' | 'uploaded_cleaned';
      transparentPngBlob: Blob;
      imageDataUrl: string;
      originalFile: File | null;
    } | null;
  }) => {
    if (!user?.email) return;
    setSavingAction(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await updateGraphicSignatureFull({
        ...payload,
        actorUid: user.uid,
        actorEmail: user.email,
        operatorName,
      });
      setSigModalState({ isOpen: false, editingSignature: null });
      setFeedbackMsg(`Firma gráfica "${payload.label}" actualizada correctamente.`);
      await loadData();
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No fue posible actualizar la firma gráfica.',
      );
    } finally {
      setSavingAction(false);
    }
  };

  // Handlers de Sellos Institucionales
  const handleCreateSeal = async (payload: {
    ownerActor: IssuingActorRecord;
    label: string;
    purpose: string;
    description: string;
    transparentPngBlob: Blob;
    imageDataUrl: string;
    originalFile: File | null;
    status: IssuingResourceStatus;
    validFrom: string;
    validUntil: string;
    usageConditions: string;
    allowedDocumentCategories: DocumentCategory[];
  }) => {
    if (!user?.email) return;
    setSavingAction(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await saveInstitutionalSeal({
        ...payload,
        actorUid: user.uid,
        actorEmail: user.email,
        operatorName,
      });
      setSealModalState({ isOpen: false, editingSeal: null });
      setFeedbackMsg(
        `Sello institucional "${payload.label}" registrado para ${payload.ownerActor.name}.`,
      );
      await loadData();
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No fue posible guardar el sello institucional.',
      );
    } finally {
      setSavingAction(false);
    }
  };

  const handleUpdateSeal = async (payload: {
    seal: InstitutionalSealRecord;
    ownerActor: IssuingActorRecord;
    label: string;
    purpose: string;
    description: string;
    status: IssuingResourceStatus;
    validFrom: string;
    validUntil: string;
    usageConditions: string;
    allowedDocumentCategories: DocumentCategory[];
    ownerTransferReason: string;
    reason: string;
    replacementGraphic: {
      transparentPngBlob: Blob;
      imageDataUrl: string;
      originalFile: File | null;
    } | null;
  }) => {
    if (!user?.email) return;
    setSavingAction(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await updateInstitutionalSealFull({
        ...payload,
        actorUid: user.uid,
        actorEmail: user.email,
        operatorName,
      });
      setSealModalState({ isOpen: false, editingSeal: null });
      setFeedbackMsg(`Sello institucional "${payload.label}" actualizado correctamente.`);
      await loadData();
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No fue posible actualizar el sello institucional.',
      );
    } finally {
      setSavingAction(false);
    }
  };

  // Handler estado/vigencia rápido
  const handleSaveResourceStatus = async (payload: {
    nextStatus: IssuingResourceStatus;
    validFrom: string;
    validUntil: string;
    usageConditions: string;
    allowedDocumentCategories: DocumentCategory[];
    note: string;
  }) => {
    if (!user?.email || !statusModalTarget) return;
    setSavingAction(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      if (statusModalTarget.kind === 'signature') {
        await updateGraphicSignatureStatus({
          signature: statusModalTarget.record,
          nextStatus: payload.nextStatus,
          validFrom: payload.validFrom,
          validUntil: payload.validUntil,
          usageConditions: payload.usageConditions,
          allowedDocumentCategories: payload.allowedDocumentCategories,
          note: payload.note,
          actorUid: user.uid,
          actorEmail: user.email,
          operatorName,
        });
      } else {
        await updateInstitutionalSealStatus({
          seal: statusModalTarget.record,
          nextStatus: payload.nextStatus,
          validFrom: payload.validFrom,
          validUntil: payload.validUntil,
          usageConditions: payload.usageConditions,
          allowedDocumentCategories: payload.allowedDocumentCategories,
          note: payload.note,
          actorUid: user.uid,
          actorEmail: user.email,
          operatorName,
        });
      }
      setStatusModalTarget(null);
      setFeedbackMsg('Estado y vigencia del recurso actualizados con trazabilidad.');
      await loadData();
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : 'Error al actualizar el recurso.');
    } finally {
      setSavingAction(false);
    }
  };

  // Eliminación definitiva confirmada tras verificación de dependencias
  const handleConfirmSafeDelete = async () => {
    if (!user?.email || !pendingDelete) return;
    setSavingAction(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      if (pendingDelete.kind === 'actor') {
        await deleteIssuingActorSafely({
          actor: pendingDelete.actor,
          reason: 'Eliminación definitiva verificada sin dependencias.',
          actorUid: user.uid,
          actorEmail: user.email,
          operatorName,
        });
        setConfiguredActorId(null);
        setFeedbackMsg(
          `Emisor "${pendingDelete.actor.name}" eliminado físicamente (asiento conservado en historial).`,
        );
      } else if (pendingDelete.kind === 'signature') {
        await deleteGraphicSignatureSafely({
          signature: pendingDelete.signature,
          reason: 'Eliminación individual de firma sin uso documental.',
          actorUid: user.uid,
          actorEmail: user.email,
          operatorName,
        });
        setStatusModalTarget(null);
        setFeedbackMsg(
          `Firma "${pendingDelete.signature.label}" eliminada individualmente (registro conservado en historial).`,
        );
      } else {
        await deleteInstitutionalSealSafely({
          seal: pendingDelete.seal,
          reason: 'Eliminación individual de sello sin uso documental.',
          actorUid: user.uid,
          actorEmail: user.email,
          operatorName,
        });
        setStatusModalTarget(null);
        setFeedbackMsg(
          `Sello "${pendingDelete.seal.label}" eliminado individualmente (registro conservado en historial).`,
        );
      }
      setPendingDelete(null);
      await loadData();
    } catch (error) {
      setErrorMsg(
        error instanceof Error ? error.message : 'No fue posible ejecutar la eliminación segura.',
      );
      setPendingDelete(null);
    } finally {
      setSavingAction(false);
    }
  };

  // Listas filtradas
  const filteredActors = useMemo(() => {
    const q = actorSearch.trim().toLowerCase();
    return actors.filter((a) => {
      if (actorTypeFilter !== 'all' && a.actorType !== actorTypeFilter) return false;
      if (actorStatusFilter !== 'all' && a.status !== actorStatusFilter) return false;
      if (!q) return true;
      return `${a.name} ${a.code} ${a.actorId} ${a.officialTitle} ${a.holderName}`
        .toLowerCase()
        .includes(q);
    });
  }, [actors, actorSearch, actorTypeFilter, actorStatusFilter]);

  const configuredActor = useMemo(
    () =>
      configuredActorId
        ? actors.find((a) => a.actorId === configuredActorId) || null
        : null,
    [actors, configuredActorId],
  );

  const configuredActorSignatures = useMemo(
    () =>
      configuredActor
        ? signatures.filter((s) => s.ownerActorId === configuredActor.actorId)
        : [],
    [signatures, configuredActor],
  );

  const configuredActorSeals = useMemo(
    () =>
      configuredActor ? seals.filter((s) => s.ownerActorId === configuredActor.actorId) : [],
    [seals, configuredActor],
  );

  const statusModalOwnerActor = useMemo(() => {
    if (!statusModalTarget) return null;
    return actors.find((a) => a.actorId === statusModalTarget.record.ownerActorId) || null;
  }, [actors, statusModalTarget]);

  const confirmDeleteTitle =
    pendingDelete?.kind === 'actor'
      ? `Eliminar emisor "${pendingDelete.actor.name}"`
      : pendingDelete?.kind === 'signature'
        ? `Eliminar firma "${pendingDelete.signature.label}"`
        : pendingDelete?.kind === 'seal'
          ? `Eliminar sello "${pendingDelete.seal.label}"`
          : '';

  const confirmDeleteDesc =
    pendingDelete?.kind === 'actor'
      ? `Confirma la eliminación definitiva del registro "${pendingDelete.actor.name}" (${pendingDelete.actor.code}). El servidor verificó 0 firmas, 0 sellos, 0 servicios y 0 documentos asociados. Esta operación no puede deshacerse y quedará registrada en la bitácora del Centro.`
      : pendingDelete?.kind === 'signature'
        ? `Confirma la eliminación definitiva de la firma "${pendingDelete.signature.label}" (${pendingDelete.signature.signatureId}). No se detectaron documentos emitidos ni servicios vinculados; los recursos hermanos del mismo titular permanecerán intactos.`
        : pendingDelete?.kind === 'seal'
          ? `Confirma la eliminación definitiva del sello "${pendingDelete.seal.label}" (${pendingDelete.seal.sealId}). No se detectaron documentos emitidos ni servicios vinculados; los demás sellos del titular permanecerán intactos.`
          : '';

  return (
    <div className="space-y-6">
      {/* Encabezado institucional con únicamente 2 accesos principales */}
      <div className="bg-surface border border-hairline rounded-sm p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-[0.14em] text-gold-dark font-semibold">
            Custodia gráfica, sellos e integridad documental institucional
          </div>
          <h2 className="font-serif text-xl sm:text-2xl text-navy-deep mt-1">
            Centro de Firmas y Sellos
          </h2>
          <p className="text-sm text-ink-muted mt-1 max-w-3xl leading-relaxed">
            Centro administrativo de autoridades, entidades e instituciones emisoras junto con
            sus firmas gráficas en PNG transparente (no criptográficas) y sellos institucionales.
            Cada documento emitido conserva su snapshot congelado e inmutable.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {configuredActor && (
            <button
              type="button"
              onClick={() => setConfiguredActorId(null)}
              className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-surface cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Catálogo de emisores
            </button>
          )}
          <button
            type="button"
            onClick={() => void loadData()}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-surface cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
          {canCreateActors && (
            <button
              type="button"
              onClick={() => setActorModalState({ isOpen: true, editingActor: null })}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep transition-colors cursor-pointer"
            >
              <UserPlus className="w-4 h-4" />
              Crear nuevo emisor
            </button>
          )}
        </div>
      </div>

      {!hasAnyWritePerm && (
        <div className="bg-amber-50 border border-amber-300 text-amber-950 text-xs px-4 py-3 rounded-sm">
          Su cuenta administrativa opera en modo de solo consulta dentro del Centro de Firmas
          y Sellos. Las acciones de alta, edición, cambio de estado o eliminación requieren los
          permisos granulares asignados en Autoridades.
        </div>
      )}

      {errorMsg && (
        <div className="bg-red-50 border border-red-300 text-red-900 text-xs px-4 py-3 rounded-sm flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}
      {feedbackMsg && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs px-4 py-3 rounded-sm flex items-start gap-2">
          <Check className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* Vista 1: Catálogo de emisores (pantalla principal limpia) */}
      {!configuredActor ? (
        <section className="bg-surface border border-hairline rounded-sm p-5 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-b border-hairline pb-4">
            <div>
              <h3 className="font-serif text-lg text-navy-deep">
                Catálogo de emisores ({actors.length})
              </h3>
              <p className="text-xs text-ink-muted">
                Seleccione un emisor para añadir firmas, registrar sellos o ingresar a su
                configuración completa, dependencias, historial y versiones gráficas.
              </p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full md:w-auto">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={actorSearch}
                  onChange={(e) => setActorSearch(e.target.value)}
                  placeholder="Buscar nombre, código, ID..."
                  className="w-full min-h-[38px] pl-8 pr-3 py-1.5 text-xs border border-hairline rounded-sm bg-canvas"
                />
              </div>
              <select
                value={actorTypeFilter}
                onChange={(e) => setActorTypeFilter(e.target.value as 'all' | IssuingActorType)}
                className="min-h-[38px] px-2.5 py-1.5 text-xs border border-hairline rounded-sm bg-canvas"
              >
                <option value="all">Todos los tipos</option>
                <option value="authority">Autoridades</option>
                <option value="entity">Entidades</option>
                <option value="institution">Instituciones</option>
              </select>
              <select
                value={actorStatusFilter}
                onChange={(e) => setActorStatusFilter(e.target.value as 'all' | ActorFormStatus)}
                className="min-h-[38px] px-2.5 py-1.5 text-xs border border-hairline rounded-sm bg-canvas"
              >
                <option value="all">Todos los estados</option>
                <option value="active">Activos</option>
                <option value="disabled">Deshabilitados</option>
                <option value="suspended">Suspendidos</option>
                <option value="revoked">Revocados</option>
                <option value="archived">Archivados</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="py-12 text-center text-xs text-ink-muted">
              Cargando catálogo de emisores, firmas y sellos...
            </div>
          ) : filteredActors.length === 0 ? (
            <div className="py-12 text-center space-y-3 border border-dashed border-hairline rounded-sm bg-canvas px-4">
              <p className="text-sm text-navy-deep font-medium">
                {actors.length === 0
                  ? 'Aún no existen autoridades, entidades ni instituciones emisoras registradas.'
                  : 'No se encontraron emisores con los filtros aplicados.'}
              </p>
              <p className="text-xs text-ink-muted max-w-md mx-auto">
                {actors.length === 0
                  ? 'Utilice «Crear nuevo emisor» para registrar una autoridad, entidad o institución oficial y comenzar a gestionar sus firmas y sellos.'
                  : 'Ajuste los criterios de búsqueda o limpie los filtros de tipo y estado.'}
              </p>
              {actors.length === 0 && canCreateActors && (
                <button
                  type="button"
                  onClick={() => setActorModalState({ isOpen: true, editingActor: null })}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  Crear nuevo emisor
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredActors.map((actor) => {
                const actorSigs = signatures.filter((s) => s.ownerActorId === actor.actorId);
                const actorSeals = seals.filter((s) => s.ownerActorId === actor.actorId);
                const usableSigs = actorSigs.filter(
                  (s) => isIssuingResourceCurrentlyUsable(s, undefined, actor).usable,
                );
                const usableSeals = actorSeals.filter(
                  (s) => isIssuingResourceCurrentlyUsable(s, undefined, actor).usable,
                );
                const canAddToActor = actor.status !== 'archived' && actor.status !== 'revoked';
                const statusBadgeCls =
                  ACTOR_STATUS_BADGE_MAP[actor.status] || ACTOR_STATUS_BADGE_MAP.archived;

                return (
                  <article
                    key={actor.actorId}
                    className="border border-hairline rounded-sm bg-canvas p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-sovereign-blue/50 transition-colors"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="font-semibold uppercase tracking-[0.08em] text-gold-dark">
                              {ISSUING_ACTOR_TYPE_LABELS[actor.actorType]}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono text-ink-muted">{actor.code}</span>
                          </div>
                          <h4 className="font-serif text-lg text-navy-deep leading-snug">
                            {actor.name}
                          </h4>
                          <div className="text-[11px] font-mono text-ink-muted">
                            ID: {actor.actorId}
                          </div>
                        </div>

                        <span
                          className={`px-2.5 py-0.5 text-[11px] font-semibold border rounded-sm shrink-0 ${statusBadgeCls}`}
                        >
                          {RESOURCE_STATUS_LABELS[actor.status] || actor.status}
                        </span>
                      </div>

                      {(actor.officialTitle || actor.holderName || actor.parentEntityName) && (
                        <div className="text-xs text-ink-secondary space-y-0.5 border-l-2 border-gold-trim/60 pl-2.5">
                          {actor.officialTitle && <div>Cargo: {actor.officialTitle}</div>}
                          {actor.holderName && <div>Titular: {actor.holderName}</div>}
                          {actor.parentEntityName && (
                            <div className="text-ink-muted">
                              Adscrito a: {actor.parentEntityName}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Contadores reales: registradas vs disponibles para nuevas emisiones */}
                      <div className="grid grid-cols-2 gap-2.5 text-xs">
                        <div className="bg-surface border border-hairline rounded-sm p-2.5">
                          <div className="text-[11px] text-ink-muted">Firmas gráficas</div>
                          <div className="font-semibold text-navy-deep mt-0.5">
                            {actorSigs.length} registradas ·{' '}
                            <span
                              className={
                                usableSigs.length > 0 ? 'text-emerald-800' : 'text-ink-muted'
                              }
                            >
                              {usableSigs.length} disponibles
                            </span>
                          </div>
                        </div>
                        <div className="bg-surface border border-hairline rounded-sm p-2.5">
                          <div className="text-[11px] text-ink-muted">Sellos institucionales</div>
                          <div className="font-semibold text-navy-deep mt-0.5">
                            {actorSeals.length} registrados ·{' '}
                            <span
                              className={
                                usableSeals.length > 0 ? 'text-emerald-800' : 'text-ink-muted'
                              }
                            >
                              {usableSeals.length} disponibles
                            </span>
                          </div>
                        </div>
                      </div>

                      {/* Vista compacta y reconocible de recursos asociados */}
                      {(actorSigs.length > 0 || actorSeals.length > 0) && (
                        <div className="space-y-1.5 pt-1">
                          {actorSigs.slice(0, 2).map((sig) => {
                            const check = isIssuingResourceCurrentlyUsable(sig, undefined, actor);
                            return (
                              <div
                                key={sig.signatureId}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-surface border border-hairline rounded-sm text-[11px]"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <div className="w-10 h-6 bg-white border border-hairline rounded-sm flex items-center justify-center shrink-0 p-0.5">
                                    <img
                                      src={
                                        sig.imageDataUrl ||
                                        sig.transparentPngUrl ||
                                        sig.originalFileUrl
                                      }
                                      alt={sig.label}
                                      className="max-h-full max-w-full object-contain"
                                    />
                                  </div>
                                  <span className="truncate font-medium text-navy-deep">
                                    Firma: {sig.label}
                                  </span>
                                </div>
                                <span
                                  className={`shrink-0 font-semibold ${
                                    check.usable ? 'text-emerald-800' : 'text-red-800'
                                  }`}
                                >
                                  {RESOURCE_STATUS_LABELS[sig.status] || sig.status}
                                </span>
                              </div>
                            );
                          })}
                          {actorSeals.slice(0, 2).map((seal) => {
                            const check = isIssuingResourceCurrentlyUsable(seal, undefined, actor);
                            return (
                              <div
                                key={seal.sealId}
                                className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-surface border border-hairline rounded-sm text-[11px]"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <div className="w-10 h-6 bg-white border border-hairline rounded-sm flex items-center justify-center shrink-0 p-0.5">
                                    <img
                                      src={
                                        seal.imageDataUrl ||
                                        seal.transparentPngUrl ||
                                        seal.originalFileUrl
                                      }
                                      alt={seal.label}
                                      className="max-h-full max-w-full object-contain"
                                    />
                                  </div>
                                  <span className="truncate font-medium text-navy-deep">
                                    Sello: {seal.label}
                                  </span>
                                </div>
                                <span
                                  className={`shrink-0 font-semibold ${
                                    check.usable ? 'text-emerald-800' : 'text-red-800'
                                  }`}
                                >
                                  {RESOURCE_STATUS_LABELS[seal.status] || seal.status}
                                </span>
                              </div>
                            );
                          })}
                          {(actorSigs.length > 2 || actorSeals.length > 2) && (
                            <div className="text-[11px] text-ink-muted pl-1">
                              Existen recursos adicionales; consulta el detalle completo en
                              «Configuración».
                            </div>
                          )}
                        </div>
                      )}
                    </div>

                    {/* 3 acciones directas de tarjeta */}
                    <div className="grid grid-cols-3 gap-2 pt-3 border-t border-hairline">
                      <button
                        type="button"
                        disabled={!canRegisterSignatures || !canAddToActor}
                        title={
                          !canRegisterSignatures
                            ? 'Requiere permiso para registrar firmas'
                            : !canAddToActor
                              ? 'Emisor revocado o archivado'
                              : 'Registrar nueva firma gráfica'
                        }
                        onClick={() =>
                          setSigModalState({
                            isOpen: true,
                            editingSignature: null,
                            preselectedActorId: actor.actorId,
                          })
                        }
                        className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <PenTool className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Añadir firma</span>
                      </button>

                      <button
                        type="button"
                        disabled={!canRegisterSeals || !canAddToActor}
                        title={
                          !canRegisterSeals
                            ? 'Requiere permiso para registrar sellos'
                            : !canAddToActor
                              ? 'Emisor revocado o archivado'
                              : 'Registrar nuevo sello institucional'
                        }
                        onClick={() =>
                          setSealModalState({
                            isOpen: true,
                            editingSeal: null,
                            preselectedActorId: actor.actorId,
                          })
                        }
                        className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold border border-hairline bg-surface text-navy-deep rounded-sm hover:bg-white disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                      >
                        <Stamp className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Añadir sello</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setConfiguredActorId(actor.actorId)}
                        className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
                      >
                        <Settings className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">Configuración</span>
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        /* Vista 2: Configuración individual del emisor (5 secciones estructuradas) */
        <ActorDetailPanel
          actor={configuredActor}
          signatures={configuredActorSignatures}
          seals={configuredActorSeals}
          historyEntries={historyEntries}
          permissions={{
            canEditActors,
            canRegisterSignatures,
            canEditSignatures,
            canRegisterSeals,
            canEditSeals,
            canSuspendReactivate,
            canDeleteResources,
            canViewHistory,
          }}
          busyStateChange={savingAction}
          onBackToCatalog={() => setConfiguredActorId(null)}
          onEditActor={(actor) =>
            setActorModalState({ isOpen: true, editingActor: actor })
          }
          onChangeActorStatus={handleChangeActorStatus}
          onDeleteActorSafe={(actor, report) =>
            setPendingDelete({ kind: 'actor', actor, report })
          }
          onCreateSignature={(actorId) =>
            setSigModalState({
              isOpen: true,
              editingSignature: null,
              preselectedActorId: actorId,
            })
          }
          onEditSignature={(sig) =>
            setSigModalState({ isOpen: true, editingSignature: sig })
          }
          onManageSignatureStatus={(sig) =>
            setStatusModalTarget({ kind: 'signature', record: sig })
          }
          onDeleteSignatureSafe={(signature, report) =>
            setPendingDelete({ kind: 'signature', signature, report })
          }
          onCreateSeal={(actorId) =>
            setSealModalState({
              isOpen: true,
              editingSeal: null,
              preselectedActorId: actorId,
            })
          }
          onEditSeal={(seal) => setSealModalState({ isOpen: true, editingSeal: seal })}
          onManageSealStatus={(seal) =>
            setStatusModalTarget({ kind: 'seal', record: seal })
          }
          onDeleteSealSafe={(seal, report) =>
            setPendingDelete({ kind: 'seal', seal, report })
          }
        />
      )}

      {/* Modales */}
      <ActorFormModal
        isOpen={actorModalState.isOpen}
        editingActor={actorModalState.editingActor}
        actors={actors}
        saving={savingAction}
        onClose={() => setActorModalState({ isOpen: false, editingActor: null })}
        onSave={handleSaveActor}
      />

      <SignatureModal
        isOpen={sigModalState.isOpen}
        editingSignature={sigModalState.editingSignature}
        preselectedActorId={sigModalState.preselectedActorId}
        actors={actors}
        saving={savingAction}
        onClose={() => setSigModalState({ isOpen: false, editingSignature: null })}
        onCreate={handleCreateSignature}
        onUpdate={handleUpdateSignature}
      />

      <SealModal
        isOpen={sealModalState.isOpen}
        editingSeal={sealModalState.editingSeal}
        preselectedActorId={sealModalState.preselectedActorId}
        actors={actors}
        saving={savingAction}
        onClose={() => setSealModalState({ isOpen: false, editingSeal: null })}
        onCreate={handleCreateSeal}
        onUpdate={handleUpdateSeal}
      />

      <ResourceStatusDrawerModal
        target={statusModalTarget}
        ownerActor={statusModalOwnerActor}
        historyEntries={historyEntries}
        canSuspendReactivate={canSuspendReactivate}
        canDeleteResources={canDeleteResources}
        canViewHistory={canViewHistory}
        saving={savingAction}
        onClose={() => setStatusModalTarget(null)}
        onSaveStatus={handleSaveResourceStatus}
        onRequestSafeDelete={(target, report) => {
          if (target.kind === 'signature') {
            setPendingDelete({ kind: 'signature', signature: target.record, report });
          } else {
            setPendingDelete({ kind: 'seal', seal: target.record, report });
          }
        }}
      />

      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        title={confirmDeleteTitle}
        description={confirmDeleteDesc}
        confirmLabel="Confirmar eliminación definitiva"
        cancelLabel="Cancelar"
        isDanger
        isBusy={savingAction}
        onConfirm={() => void handleConfirmSafeDelete()}
        onCancel={() => setPendingDelete(null)}
      />
    </div>
  );
}
