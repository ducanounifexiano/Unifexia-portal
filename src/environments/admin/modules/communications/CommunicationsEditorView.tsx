import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Eye,
  FileText,
  History,
  Link2,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { RichContentEditor } from '../../../../components/editorial/RichContentEditor';
import { RichContentRenderer } from '../../../../components/editorial/RichContentRenderer';
import { useFirebase } from '../../../../lib/firebase/FirebaseProvider';
import {
  saveOfficialCommunication,
  transitionCommunicationStatus,
  uploadCommunicationAsset,
} from '../../../../lib/firebase/services/communicationsService';
import {
  COMM_AUDIENCE_LABELS,
  COMM_PLACEMENT_LABELS,
  COMM_STATUS_LABELS,
  REAL_TARGET_ACCOUNT_CATEGORIES,
  resolveCommunicationAudienceType,
  resolveCommunicationPlacement,
} from '../../../../lib/communicationsLogic';
import { createRichBlockId, plainTextToRichBlocks } from '../../../../lib/richContent';
import { generateSafeId, isSafeHttpUrl } from '../../../../lib/validation/schemas';
import type {
  AccountCategory,
  CommunicationAudienceType,
  CommunicationCategoryRecord,
  CommunicationExpiryBehavior,
  CommunicationPlacement,
  CommunicationReadAckRecord,
  CommunicationStatus,
  CommunicationTypeRecord,
  EditorialAttachmentItem,
  EditorialExternalLinkItem,
  InstitutionalStatusRecord,
  IssuingActorRecord,
  OfficialCommunicationRecord,
  RichContentBlock,
  UserAccountRecord,
} from '../../../../types/portal';

interface CommunicationsEditorViewProps {
  communication: OfficialCommunicationRecord | null;
  categories: CommunicationCategoryRecord[];
  types: CommunicationTypeRecord[];
  issuingActors: IssuingActorRecord[];
  institutionalStatuses: InstitutionalStatusRecord[];
  users: UserAccountRecord[];
  readAcks: CommunicationReadAckRecord[];
  onSaved: (message: string) => Promise<void>;
  onCancel: () => void;
  onNavigateToCentroFirmas?: () => void;
}

function isoToLocalDatetimeInput(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`;
}

function localDatetimeInputToIso(localVal: string): string {
  if (!localVal.trim()) return '';
  const d = new Date(localVal);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

export function CommunicationsEditorView({
  communication,
  categories,
  types,
  issuingActors,
  institutionalStatuses,
  users,
  readAcks,
  onSaved,
  onCancel,
  onNavigateToCentroFirmas,
}: CommunicationsEditorViewProps) {
  const { user, hasGranularPermission } = useFirebase();

  const canEdit = hasGranularPermission('editCommunications');
  const canReview = hasGranularPermission('reviewApproveCommunications');
  const canPublish = hasGranularPermission('publishScheduleCommunications');
  const canManageAudience = hasGranularPermission('manageCommunicationAudiences');

  const activeEntities = useMemo(
    () =>
      issuingActors.filter(
        (a) =>
          a.status === 'active' &&
          (a.actorType === 'entity' || a.actorType === 'institution'),
      ),
    [issuingActors],
  );
  const activeAuthorities = useMemo(
    () =>
      issuingActors.filter(
        (a) => a.status === 'active' && a.actorType === 'authority',
      ),
    [issuingActors],
  );
  const activeTypes = useMemo(() => types.filter((t) => t.status === 'active'), [types]);
  const activeCategories = useMemo(
    () => categories.filter((c) => c.status === 'active'),
    [categories],
  );
  const activeStatuses = useMemo(
    () => institutionalStatuses.filter((s) => s.isActive),
    [institutionalStatuses],
  );
  const memberUsers = users;

  const [referenceCode, setReferenceCode] = useState(
    communication?.referenceCode || `COM-${new Date().getFullYear()}-`,
  );
  const [title, setTitle] = useState(communication?.title || '');
  const [communicationTypeId, setCommunicationTypeId] = useState(
    communication?.communicationTypeId || '',
  );
  const [categoryId, setCategoryId] = useState(communication?.categoryId || '');
  const [issuerEntityId, setIssuerEntityId] = useState(
    communication?.issuerEntityId || '',
  );
  const [issuerAuthorityId, setIssuerAuthorityId] = useState(
    communication?.issuerAuthorityId || '',
  );
  const [publishedAt, setPublishedAt] = useState(
    communication?.publishedAt || new Date().toISOString().slice(0, 10),
  );
  const [scheduledLocal, setScheduledLocal] = useState(
    isoToLocalDatetimeInput(communication?.scheduledAtISO),
  );
  const [validFromISO, setValidFromISO] = useState(
    communication?.validFromISO || '',
  );
  const [validUntilISO, setValidUntilISO] = useState(
    communication?.validUntilISO || '',
  );
  const [expiryBehavior, setExpiryBehavior] = useState<CommunicationExpiryBehavior>(
    communication?.expiryBehavior || 'hide',
  );

  const [audienceType, setAudienceType] = useState<CommunicationAudienceType>(
    communication ? resolveCommunicationAudienceType(communication) : 'public',
  );
  const [placement, setPlacement] = useState<CommunicationPlacement>(
    communication ? resolveCommunicationPlacement(communication) : 'portal_public',
  );
  const [targetAccountCategories, setTargetAccountCategories] = useState<
    AccountCategory[]
  >(communication?.targetAccountCategories || []);
  const [targetStatusIds, setTargetStatusIds] = useState<string[]>(
    communication?.targetStatusIds || [],
  );
  const [targetUids, setTargetUids] = useState<string[]>(
    communication?.targetUids || [],
  );
  const [requireReadAck, setRequireReadAck] = useState<boolean>(
    Boolean(communication?.requireReadAck),
  );

  const [letterheadImageUrl, setLetterheadImageUrl] = useState(
    communication?.letterheadImageUrl || '',
  );
  const [contentBlocks, setContentBlocks] = useState<RichContentBlock[]>(() => {
    if (communication?.contentBlocks && communication.contentBlocks.length > 0) {
      return communication.contentBlocks;
    }
    if (communication?.body) {
      return plainTextToRichBlocks(communication.body);
    }
    return [{ id: createRichBlockId(), type: 'paragraph', text: '' }];
  });

  const [attachments, setAttachments] = useState<EditorialAttachmentItem[]>(
    communication?.attachments || [],
  );
  const [externalLinks, setExternalLinks] = useState<EditorialExternalLinkItem[]>(
    communication?.externalLinks || [],
  );
  const [reviewNotes, setReviewNotes] = useState(communication?.reviewNotes || '');
  const [historyNote, setHistoryNote] = useState('');

  // Auxiliares
  const [userSearch, setUserSearch] = useState('');
  const [newAttTitle, setNewAttTitle] = useState('');
  const [newAttUrl, setNewAttUrl] = useState('');
  const [newLinkLabel, setNewLinkLabel] = useState('');
  const [newLinkUrl, setNewLinkUrl] = useState('');

  const [showPreview, setShowPreview] = useState(false);
  const [uploadingAsset, setUploadingAsset] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const availableAuthorities = useMemo(() => {
    if (!issuerEntityId) return activeAuthorities;
    return activeAuthorities.filter(
      (a) => !a.parentEntityId || a.parentEntityId === issuerEntityId,
    );
  }, [activeAuthorities, issuerEntityId]);

  const selectedEntity = useMemo(
    () => issuingActors.find((a) => a.actorId === issuerEntityId) || null,
    [issuingActors, issuerEntityId],
  );
  const selectedAuthority = useMemo(
    () => issuingActors.find((a) => a.actorId === issuerAuthorityId) || null,
    [issuingActors, issuerAuthorityId],
  );

  const effectiveIssuingAuthorityDisplay = useMemo(() => {
    if (selectedAuthority && selectedEntity) {
      return `${selectedEntity.name} — ${selectedAuthority.name} (${selectedAuthority.officialTitle})`;
    }
    if (selectedAuthority) {
      return `${selectedAuthority.name} (${selectedAuthority.officialTitle})`;
    }
    if (selectedEntity) {
      return selectedEntity.name;
    }
    return communication?.issuingAuthority || '';
  }, [selectedEntity, selectedAuthority, communication?.issuingAuthority]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    const pool = memberUsers;
    if (!q) return pool.slice(0, 30);
    return pool
      .filter(
        (u) =>
          u.displayName.toLowerCase().includes(q) ||
          u.username.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q),
      )
      .slice(0, 30);
  }, [memberUsers, userSearch]);

  const handleAudienceTypeChange = (nextType: CommunicationAudienceType) => {
    setAudienceType(nextType);
    if (nextType !== 'public') {
      setPlacement('mi_espacio');
    } else if (placement === 'mi_espacio') {
      setPlacement('portal_public');
    }
  };

  const handleUploadLetterhead = async (file: File | null) => {
    if (!file) return;
    setUploadingAsset(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadCommunicationAsset({
        file,
        commId: communication?.commId,
        isPublicPlacement: audienceType === 'public' && placement !== 'mi_espacio',
      });
      setLetterheadImageUrl(uploaded.downloadUrl);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al subir membrete.');
    } finally {
      setUploadingAsset(false);
    }
  };

  const handleUploadAttachment = async (file: File | null) => {
    if (!file) return;
    setUploadingAsset(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadCommunicationAsset({
        file,
        commId: communication?.commId,
        isPublicPlacement: audienceType === 'public' && placement !== 'mi_espacio',
      });
      setAttachments((prev) => [
        ...prev,
        {
          id: generateSafeId('att'),
          title: newAttTitle.trim() || uploaded.fileName,
          url: uploaded.downloadUrl,
          fileName: uploaded.fileName,
          storagePath: uploaded.storagePath,
          mimeType: uploaded.mimeType,
        },
      ]);
      setNewAttTitle('');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al subir adjunto.');
    } finally {
      setUploadingAsset(false);
    }
  };

  const handleSave = async (targetStatus: CommunicationStatus) => {
    if (!user?.email) return;
    setErrorMsg(null);

    if (referenceCode.trim().length < 2) {
      setErrorMsg('El número o código oficial de referencia es obligatorio.');
      return;
    }
    if (title.trim().length < 3) {
      setErrorMsg('El título del comunicado debe tener al menos 3 caracteres.');
      return;
    }
    if (!issuerEntityId && !issuerAuthorityId && !communication?.issuingAuthority) {
      setErrorMsg(
        'Debe seleccionar una entidad o autoridad emisora registrada en Centro de Firmas y Sellos.',
      );
      return;
    }
    if (audienceType === 'account_categories' && targetAccountCategories.length === 0) {
      setErrorMsg('Seleccione al menos una categoría de cuenta destinataria.');
      return;
    }
    if (audienceType === 'institutional_statuses' && targetStatusIds.length === 0) {
      setErrorMsg('Seleccione al menos un estado institucional destinatario.');
      return;
    }
    if (audienceType === 'specific_users' && targetUids.length === 0) {
      setErrorMsg('Seleccione al menos una cuenta de usuario destinataria.');
      return;
    }

    const scheduledISO =
      targetStatus === 'scheduled' ? localDatetimeInputToIso(scheduledLocal) : '';
    if (targetStatus === 'scheduled' && !scheduledISO) {
      setErrorMsg('Indique fecha y hora futuras válidas para programar.');
      return;
    }

    const chosenType = types.find((t) => t.typeId === communicationTypeId);
    const chosenCat = categories.find((c) => c.categoryId === categoryId);
    const targetUserLabels = targetUids.map((uid) => {
      const found = users.find((u) => u.uid === uid);
      return found ? `${found.displayName} (@${found.username})` : uid;
    });

    setSaving(true);
    try {
      await saveOfficialCommunication({
        commId: communication?.commId,
        referenceCode,
        title,
        contentBlocks,
        communicationTypeId,
        communicationTypeName: chosenType?.name || communication?.communicationTypeName || '',
        categoryId,
        categoryName: chosenCat?.name || communication?.categoryName || '',
        issuerEntityId,
        issuerAuthorityId,
        legacyIssuingAuthority: communication?.issuingAuthority,
        letterheadImageUrl,
        attachments,
        externalLinks,
        audienceType,
        placement: audienceType === 'public' ? placement : 'mi_espacio',
        targetAccountCategories,
        targetStatusIds,
        targetUids,
        targetUserLabels,
        status: targetStatus,
        publishedAt,
        scheduledAtISO: scheduledISO,
        validFromISO,
        validUntilISO,
        expiryBehavior,
        requireReadAck: audienceType === 'public' ? false : requireReadAck,
        reviewNotes,
        historyNote,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      await onSaved(
        `Comunicado ${referenceCode.trim()} guardado en estado "${COMM_STATUS_LABELS[targetStatus]}".`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No fue posible guardar el comunicado.',
      );
    } finally {
      setSaving(false);
    }
  };

  const handleQuickTransition = async (nextStatus: CommunicationStatus) => {
    if (!communication || !user?.email) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await transitionCommunicationStatus({
        communication,
        nextStatus,
        reviewNotes,
        historyNote,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      await onSaved(
        `Comunicado ${communication.referenceCode} actualizado a "${COMM_STATUS_LABELS[nextStatus]}".`,
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al actualizar el estado del comunicado.',
      );
    } finally {
      setSaving(false);
    }
  };

  const commAcks = useMemo(
    () =>
      communication
        ? readAcks.filter((a) => a.commId === communication.commId)
        : [],
    [readAcks, communication],
  );

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
        <div className="space-y-1">
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-accent hover:underline"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Volver al listado de comunicados</span>
          </button>
          <h4 className="font-serif text-2xl font-semibold text-ink">
            {communication
              ? `Editar Comunicado (${communication.referenceCode})`
              : 'Crear Comunicado Oficial'}
          </h4>
          {communication && (
            <p className="text-xs text-ink-muted">
              Estado actual:{' '}
              <strong className="text-ink">
                {COMM_STATUS_LABELS[communication.status]}
              </strong>
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowPreview((p) => !p)}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-surface-muted text-ink min-h-[40px]"
        >
          <Eye className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{showPreview ? 'Volver al editor' : 'Vista previa previa a emisión'}</span>
        </button>
      </div>

      {errorMsg && (
        <div className="border border-danger/40 bg-surface-muted p-4 text-sm text-danger">
          {errorMsg}
        </div>
      )}

      {showPreview ? (
        <article className="border border-hairline bg-surface p-6 sm:p-10 space-y-6 max-w-4xl">
          <header className="border-b border-hairline pb-5 space-y-3">
            {letterheadImageUrl && isSafeHttpUrl(letterheadImageUrl) && (
              <img
                src={letterheadImageUrl}
                alt="Membrete institucional"
                referrerPolicy="no-referrer"
                className="max-h-24 object-contain border border-hairline bg-canvas p-2"
              />
            )}
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <span className="font-mono font-semibold text-gold">{referenceCode}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{publishedAt}</span>
              {communicationTypeId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {types.find((t) => t.typeId === communicationTypeId)?.name}
                  </span>
                </>
              )}
              {categoryId && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {categories.find((c) => c.categoryId === categoryId)?.name}
                  </span>
                </>
              )}
            </div>
            <h1 className="font-serif text-3xl sm:text-4xl font-semibold text-ink">
              {title || 'Título del comunicado oficial'}
            </h1>
            <p className="text-xs text-ink-muted">
              Autoridad emisora:{' '}
              <strong className="text-ink">
                {effectiveIssuingAuthorityDisplay || 'Pendiente de selección'}
              </strong>
            </p>
            <p className="text-xs text-ink-muted">
              Ubicación:{' '}
              <strong className="text-ink">
                {COMM_PLACEMENT_LABELS[audienceType === 'public' ? placement : 'mi_espacio']}
              </strong>{' '}
              · Audiencia:{' '}
              <strong className="text-ink">{COMM_AUDIENCE_LABELS[audienceType]}</strong>
              {validUntilISO && (
                <span> · Vigente hasta {validUntilISO}</span>
              )}
            </p>
          </header>

          <RichContentRenderer blocks={contentBlocks} variant="administrative" />

          {(attachments.length > 0 || externalLinks.length > 0) && (
            <aside className="border border-hairline bg-surface-muted p-4 space-y-2 text-xs">
              <p className="font-semibold text-ink uppercase tracking-wider">
                Adjuntos y enlaces oficiales
              </p>
              <ul className="space-y-1.5">
                {attachments.map((a) => (
                  <li key={a.id} className="inline-flex items-center gap-2 text-accent mr-4">
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{a.title}</span>
                  </li>
                ))}
                {externalLinks.map((l) => (
                  <li key={l.id} className="inline-flex items-center gap-2 text-accent mr-4">
                    <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{l.label}</span>
                  </li>
                ))}
              </ul>
            </aside>
          )}
        </article>
      ) : (
        <div className="space-y-6">
          {/* 1. Identificación y Emisor Oficial */}
          <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-4">
            <h5 className="font-serif text-lg font-semibold text-ink border-b border-hairline pb-2">
              1. Identificación del Comunicado y Autoridad Emisora Oficial
            </h5>

            {activeEntities.length === 0 && activeAuthorities.length === 0 && (
              <div className="border border-bronze/50 bg-surface-muted p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-start gap-2.5 text-ink">
                  <AlertTriangle
                    className="h-4 w-4 text-gold shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>
                    No existen entidades ni autoridades emisoras activas registradas en el{' '}
                    <strong>Centro de Firmas y Sellos</strong>. Registre al menos un actor emisor allí para respaldar formalmente los comunicados.
                  </span>
                </div>
                {onNavigateToCentroFirmas && (
                  <button
                    type="button"
                    onClick={onNavigateToCentroFirmas}
                    className="px-3 py-1.5 font-semibold border border-hairline bg-surface hover:bg-canvas text-accent"
                  >
                    Ir al Centro de Firmas y Sellos
                  </button>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Código / Referencia oficial *
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={referenceCode}
                  onChange={(e) => setReferenceCode(e.target.value)}
                  placeholder="COM-2026-001"
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm font-mono"
                />
              </div>

              <div className="lg:col-span-2">
                <label className="block text-xs text-ink-muted mb-1">
                  Título o asunto formal *
                </label>
                <input
                  type="text"
                  disabled={!canEdit}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Fecha de emisión
                </label>
                <input
                  type="date"
                  disabled={!canEdit}
                  value={publishedAt}
                  onChange={(e) => setPublishedAt(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Tipo de comunicado
                </label>
                <select
                  disabled={!canEdit}
                  value={communicationTypeId}
                  onChange={(e) => setCommunicationTypeId(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                >
                  <option value="">— Seleccionar tipo —</option>
                  {activeTypes.map((tp) => (
                    <option key={tp.typeId} value={tp.typeId}>
                      {tp.name} ({tp.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">Categoría</label>
                <select
                  disabled={!canEdit}
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                >
                  <option value="">— Seleccionar categoría —</option>
                  {activeCategories.map((cat) => (
                    <option key={cat.categoryId} value={cat.categoryId}>
                      {cat.name} ({cat.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Entidad emisora (Centro de Firmas y Sellos)
                </label>
                <select
                  disabled={!canEdit}
                  value={issuerEntityId}
                  onChange={(e) => {
                    const nextEntityId = e.target.value;
                    setIssuerEntityId(nextEntityId);
                    if (issuerAuthorityId) {
                      const auth = issuingActors.find(
                        (a) => a.actorId === issuerAuthorityId,
                      );
                      if (
                        auth &&
                        auth.parentEntityId &&
                        nextEntityId &&
                        auth.parentEntityId !== nextEntityId
                      ) {
                        setIssuerAuthorityId('');
                      }
                    }
                  }}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                >
                  <option value="">— Seleccionar entidad registrada —</option>
                  {activeEntities.map((ent) => (
                    <option key={ent.actorId} value={ent.actorId}>
                      {ent.name} ({ent.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Autoridad firmante (Centro de Firmas y Sellos)
                </label>
                <select
                  disabled={!canEdit}
                  value={issuerAuthorityId}
                  onChange={(e) => setIssuerAuthorityId(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                >
                  <option value="">— Seleccionar autoridad activa —</option>
                  {availableAuthorities.map((auth) => (
                    <option key={auth.actorId} value={auth.actorId}>
                      {auth.name} — {auth.officialTitle}
                    </option>
                  ))}
                </select>
              </div>

              {communication?.issuingAuthority &&
                !issuerEntityId &&
                !issuerAuthorityId && (
                  <div className="lg:col-span-4 border border-hairline bg-surface-muted p-3 text-xs text-ink-muted">
                    Registro histórico previo: <strong>{communication.issuingAuthority}</strong>. Seleccione arriba la entidad y autoridad vigentes del Centro de Firmas y Sellos para actualizarlo.
                  </div>
                )}
            </div>
          </section>

          {/* 2. Ubicación vs. Destinatarios */}
          <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-accent" aria-hidden="true" />
                <h5 className="font-serif text-lg font-semibold text-ink">
                  2. Destinatarios y Ubicación de Publicación
                </h5>
              </div>
              {!canManageAudience && (
                <span className="text-[11px] text-ink-muted font-mono">
                  Requiere permiso manageCommunicationAudiences
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Audiencia destinataria *
                </label>
                <select
                  disabled={!canManageAudience}
                  value={audienceType}
                  onChange={(e) =>
                    handleAudienceTypeChange(
                      e.target.value as CommunicationAudienceType,
                    )
                  }
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                >
                  {(
                    Object.keys(
                      COMM_AUDIENCE_LABELS,
                    ) as CommunicationAudienceType[]
                  ).map((key) => (
                    <option key={key} value={key}>
                      {COMM_AUDIENCE_LABELS[key]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Ubicación / Canal de publicación *
                </label>
                {audienceType === 'public' ? (
                  <select
                    disabled={!canManageAudience}
                    value={placement}
                    onChange={(e) =>
                      setPlacement(e.target.value as CommunicationPlacement)
                    }
                    className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                  >
                    <option value="portal_public">Solo Portal público (Inicio)</option>
                    <option value="both">Portal público y Mi Espacio</option>
                  </select>
                ) : (
                  <div className="border border-hairline bg-surface-muted px-3 py-2 text-xs text-ink">
                    <strong>Mi Espacio (exclusivo)</strong> — Las audiencias autenticadas o segmentadas nunca se exponen en el portal público.
                  </div>
                )}
              </div>
            </div>

            {audienceType === 'account_categories' && (
              <div className="border border-hairline bg-canvas p-4 space-y-2">
                <p className="text-xs font-semibold text-ink">
                  Seleccione los tipos reales de cuenta destinatarios:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {REAL_TARGET_ACCOUNT_CATEGORIES.map((cat) => {
                    const checked = targetAccountCategories.includes(cat.value);
                    return (
                      <label
                        key={cat.value}
                        className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          disabled={!canManageAudience}
                          checked={checked}
                          onChange={() =>
                            setTargetAccountCategories((prev) =>
                              prev.includes(cat.value)
                                ? prev.filter((x) => x !== cat.value)
                                : [...prev, cat.value],
                            )
                          }
                        />
                        <span>{cat.label}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {audienceType === 'institutional_statuses' && (
              <div className="border border-hairline bg-canvas p-4 space-y-2">
                <p className="text-xs font-semibold text-ink">
                  Seleccione los estados institucionales reales destinatarios:
                </p>
                {activeStatuses.length === 0 ? (
                  <p className="text-xs text-ink-muted">
                    No hay estados institucionales activos configurados en el módulo Estados Institucionales.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {activeStatuses.map((st) => {
                      const checked = targetStatusIds.includes(st.statusId);
                      return (
                        <label
                          key={st.statusId}
                          className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            disabled={!canManageAudience}
                            checked={checked}
                            onChange={() =>
                              setTargetStatusIds((prev) =>
                                prev.includes(st.statusId)
                                  ? prev.filter((x) => x !== st.statusId)
                                  : [...prev, st.statusId],
                              )
                            }
                          />
                          <span>
                            {st.name} (<span className="font-mono">{st.code}</span>)
                          </span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {audienceType === 'specific_users' && (
              <div className="border border-hairline bg-canvas p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">
                    Cuentas específicas seleccionadas ({targetUids.length})
                  </p>
                  <div className="relative w-full sm:w-64">
                    <Search
                      className="h-3.5 w-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2"
                      aria-hidden="true"
                    />
                    <input
                      type="search"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Buscar por nombre o @usuario..."
                      className="w-full border border-hairline bg-surface pl-8 pr-2.5 py-1.5 text-xs"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
                  {filteredUsers.map((u) => {
                    const checked = targetUids.includes(u.uid);
                    return (
                      <label
                        key={u.uid}
                        className={`flex items-center gap-2 p-2 border text-xs cursor-pointer ${
                          checked
                            ? 'border-accent bg-accent-soft'
                            : 'border-hairline bg-surface'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={!canManageAudience}
                          checked={checked}
                          onChange={() =>
                            setTargetUids((prev) =>
                              prev.includes(u.uid)
                                ? prev.filter((x) => x !== u.uid)
                                : [...prev, u.uid],
                            )
                          }
                        />
                        <span className="min-w-0">
                          <strong className="block truncate">{u.displayName}</strong>
                          <span className="text-ink-muted font-mono">
                            @{u.username} · {u.accountCategory}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}

            {audienceType !== 'public' && (
              <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!canManageAudience}
                  checked={requireReadAck}
                  onChange={(e) => setRequireReadAck(e.target.checked)}
                />
                <span>
                  Solicitar confirmación explícita de lectura al destinatario dentro de Mi Espacio
                </span>
              </label>
            )}
          </section>

          {/* 3. Membrete, Cuerpo e Información Complementaria */}
          <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-5">
            <h5 className="font-serif text-lg font-semibold text-ink border-b border-hairline pb-2">
              3. Membrete, Cuerpo Formal y Documentación Adjunta
            </h5>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-end">
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Imagen de membrete o cabecera oficial (HTTPS opcional)
                </label>
                <input
                  type="url"
                  disabled={!canEdit}
                  value={letterheadImageUrl}
                  onChange={(e) => setLetterheadImageUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="inline-flex items-center gap-2 px-4 py-2 border border-hairline bg-surface-muted text-xs font-medium cursor-pointer hover:bg-canvas min-h-[38px]">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{uploadingAsset ? 'Subiendo...' : 'Subir membrete oficial'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={!canEdit || uploadingAsset}
                    className="sr-only"
                    onChange={(e) => {
                      const file = e.target.files?.[0] ?? null;
                      e.currentTarget.value = '';
                      void handleUploadLetterhead(file);
                    }}
                  />
                </label>
              </div>
            </div>

            <RichContentEditor
              blocks={contentBlocks}
              onChange={setContentBlocks}
              disabled={!canEdit}
              label="Cuerpo oficial del comunicado *"
              onUploadInlineImage={async (file) => {
                const uploaded = await uploadCommunicationAsset({
                  file,
                  commId: communication?.commId,
                  isPublicPlacement:
                    audienceType === 'public' && placement !== 'mi_espacio',
                });
                return uploaded.downloadUrl;
              }}
            />

            {/* Adjuntos PDF / Imagen */}
            <div className="border-t border-hairline pt-4 space-y-3">
              <h6 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Archivos adjuntos (PDF o imágenes) ({attachments.length})
              </h6>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-center">
                <input
                  type="text"
                  disabled={!canEdit}
                  value={newAttTitle}
                  onChange={(e) => setNewAttTitle(e.target.value)}
                  placeholder="Nombre visible del adjunto..."
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <input
                  type="url"
                  disabled={!canEdit}
                  value={newAttUrl}
                  onChange={(e) => setNewAttUrl(e.target.value)}
                  placeholder="URL HTTPS directa (opcional)"
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={!canEdit || !isSafeHttpUrl(newAttUrl)}
                    onClick={() => {
                      setAttachments((prev) => [
                        ...prev,
                        {
                          id: generateSafeId('att'),
                          title: newAttTitle.trim() || 'Documento adjunto',
                          url: newAttUrl.trim(),
                          fileName: 'adjunto',
                          storagePath: '',
                          mimeType: 'application/pdf',
                        },
                      ]);
                      setNewAttTitle('');
                      setNewAttUrl('');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 text-xs border border-hairline bg-surface-muted hover:bg-canvas disabled:opacity-40"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Agregar URL</span>
                  </button>
                  <label className="inline-flex items-center gap-1 px-3 py-2 text-xs border border-hairline bg-surface-muted hover:bg-canvas cursor-pointer">
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Subir archivo</span>
                    <input
                      type="file"
                      accept=".pdf,image/*"
                      disabled={!canEdit || uploadingAsset}
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0] ?? null;
                        e.currentTarget.value = '';
                        void handleUploadAttachment(file);
                      }}
                    />
                  </label>
                </div>
              </div>
              {attachments.length > 0 && (
                <ul className="divide-y divide-hairline border border-hairline bg-canvas">
                  {attachments.map((att) => (
                    <li
                      key={att.id}
                      className="p-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-medium text-ink truncate">{att.title}</span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            setAttachments((prev) =>
                              prev.filter((item) => item.id !== att.id),
                            )
                          }
                          className="text-danger hover:underline shrink-0"
                        >
                          Quitar
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Enlaces externos */}
            <div className="border-t border-hairline pt-4 space-y-3">
              <h6 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Enlaces oficiales relacionados ({externalLinks.length})
              </h6>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  disabled={!canEdit}
                  value={newLinkLabel}
                  onChange={(e) => setNewLinkLabel(e.target.value)}
                  placeholder="Etiqueta del enlace..."
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <input
                  type="url"
                  disabled={!canEdit}
                  value={newLinkUrl}
                  onChange={(e) => setNewLinkUrl(e.target.value)}
                  placeholder="https://..."
                  className="border border-hairline bg-canvas px-2.5 py-2 text-xs"
                />
                <button
                  type="button"
                  disabled={!canEdit || !isSafeHttpUrl(newLinkUrl)}
                  onClick={() => {
                    setExternalLinks((prev) => [
                      ...prev,
                      {
                        id: generateSafeId('lnk'),
                        label: newLinkLabel.trim() || newLinkUrl.trim(),
                        url: newLinkUrl.trim(),
                      },
                    ]);
                    setNewLinkLabel('');
                    setNewLinkUrl('');
                  }}
                  className="inline-flex items-center justify-center gap-1 px-3 py-2 text-xs border border-hairline bg-surface-muted hover:bg-canvas disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Añadir enlace</span>
                </button>
              </div>
              {externalLinks.length > 0 && (
                <ul className="divide-y divide-hairline border border-hairline bg-canvas">
                  {externalLinks.map((lnk) => (
                    <li
                      key={lnk.id}
                      className="p-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate text-ink">{lnk.label}</span>
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() =>
                            setExternalLinks((prev) =>
                              prev.filter((item) => item.id !== lnk.id),
                            )
                          }
                          className="text-danger hover:underline shrink-0"
                        >
                          Quitar
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          {/* 4. Vigencia, Programación y Aprobación */}
          <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-4">
            <h5 className="font-serif text-lg font-semibold text-ink border-b border-hairline pb-2">
              4. Vigencia Temporal, Programación y Flujo de Aprobación
            </h5>

            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Vigente desde (opcional)
                </label>
                <input
                  type="date"
                  disabled={!canEdit && !canPublish}
                  value={validFromISO}
                  onChange={(e) => setValidFromISO(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Vigente hasta (opcional)
                </label>
                <input
                  type="date"
                  disabled={!canEdit && !canPublish}
                  value={validUntilISO}
                  onChange={(e) => setValidUntilISO(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm font-mono"
                />
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Al expirar vigencia
                </label>
                <select
                  disabled={!canEdit && !canPublish}
                  value={expiryBehavior}
                  onChange={(e) =>
                    setExpiryBehavior(e.target.value as CommunicationExpiryBehavior)
                  }
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                >
                  <option value="hide">Ocultar de vistas vigentes</option>
                  <option value="mark_expired">Mostrar marcado como vencido</option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-ink-muted mb-1">
                  Programar emisión futura
                </label>
                <input
                  type="datetime-local"
                  disabled={!canPublish && !canEdit}
                  value={scheduledLocal}
                  onChange={(e) => setScheduledLocal(e.target.value)}
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm font-mono"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs text-ink-muted mb-1">
                  Observaciones de revisión (internas)
                </label>
                <input
                  type="text"
                  disabled={!canReview && !canEdit}
                  value={reviewNotes}
                  onChange={(e) => setReviewNotes(e.target.value)}
                  placeholder="Notas de revisión o motivo de devolución..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block text-xs text-ink-muted mb-1">
                  Nota en historial institucional
                </label>
                <input
                  type="text"
                  value={historyNote}
                  onChange={(e) => setHistoryNote(e.target.value)}
                  placeholder="Resumen breve de la acción realizada..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-hairline">
              <button
                type="button"
                onClick={onCancel}
                className="px-4 py-2 text-xs border border-hairline bg-surface hover:bg-surface-muted"
              >
                Cancelar
              </button>

              <div className="flex flex-wrap items-center gap-2">
                {canEdit && (
                  <>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSave('draft')}
                      className="px-4 py-2 text-xs font-medium border border-hairline bg-surface hover:bg-canvas"
                    >
                      Guardar borrador
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSave('pending_review')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-accent/40 bg-accent-soft text-accent hover:bg-accent/15"
                    >
                      <Send className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Enviar a revisión</span>
                    </button>
                  </>
                )}

                {canReview && (
                  <>
                    {communication && communication.status === 'pending_review' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleQuickTransition('draft')}
                        className="px-4 py-2 text-xs font-medium border border-bronze/50 text-ink bg-surface-muted hover:bg-canvas"
                      >
                        Devolver a borrador
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSave('approved')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-green/40 bg-green-soft text-green hover:bg-green/15"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Aprobar</span>
                    </button>
                  </>
                )}

                {canPublish && (
                  <>
                    <button
                      type="button"
                      disabled={saving || !scheduledLocal}
                      onClick={() => void handleSave('scheduled')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium border border-hairline bg-surface-muted text-ink hover:bg-canvas disabled:opacity-50"
                    >
                      <CalendarClock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Programar</span>
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleSave('published')}
                      className="px-5 py-2 text-xs font-semibold bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-60"
                    >
                      {saving ? 'Procesando...' : 'Publicar comunicado'}
                    </button>
                    {communication && communication.status === 'published' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleQuickTransition('withdrawn')}
                        className="px-3.5 py-2 text-xs border border-danger/40 text-danger hover:bg-surface-muted"
                      >
                        Retirar
                      </button>
                    )}
                    {communication && communication.status !== 'archived' && (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleQuickTransition('archived')}
                        className="px-3.5 py-2 text-xs border border-hairline bg-surface-muted text-ink-muted hover:text-ink"
                      >
                        Archivar
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </section>

          {/* 5. Historial real y confirmaciones de lectura */}
          {communication && (
            <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-2">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-accent" aria-hidden="true" />
                  <h5 className="font-serif text-lg font-semibold text-ink">
                    Historial de Aprobación y Emisión
                  </h5>
                </div>
                {communication.requireReadAck && (
                  <span className="text-xs font-mono text-ink-muted tabular-nums">
                    Confirmaciones reales de lectura: {commAcks.length}
                  </span>
                )}
              </div>

              {communication.history && communication.history.length > 0 ? (
                <div className="border border-hairline bg-canvas divide-y divide-hairline max-h-60 overflow-y-auto">
                  {[...communication.history].reverse().map((entry, idx) => (
                    <div
                      key={`${entry.atISO}_${idx}`}
                      className="p-3 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <p className="text-ink font-medium">
                          {entry.action} ({entry.fromStatus} → {entry.toStatus})
                        </p>
                        <p className="text-ink-muted">{entry.note}</p>
                      </div>
                      <div className="text-ink-muted sm:text-right shrink-0">
                        <span className="block text-ink">{entry.actorName}</span>
                        <span className="font-mono tabular-nums">
                          {entry.atISO.slice(0, 16).replace('T', ' ')} UTC
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-ink-muted">
                  Sin movimientos posteriores registrados.
                </p>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
