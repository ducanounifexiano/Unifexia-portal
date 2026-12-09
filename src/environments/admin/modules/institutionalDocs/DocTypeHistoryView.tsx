import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Download,
  Eye,
  FileText,
  History,
  LayoutTemplate,
  Plus,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { DocumentSnapshotRenderer } from '../../../../components/institutional/DocumentSnapshotRenderer';
import { ConfirmDialog } from '../../../../components/ui/ConfirmDialog';
import { EmptyState } from '../../../../components/ui/EmptyState';
import {
  INSTITUTIONAL_DOC_STATUS_LABELS,
  INSTITUTIONAL_DOC_VISIBILITY_LABELS,
} from '../../../../lib/institutionalDocsLogic';
import {
  deleteDraftInstitutionalDocument,
  downloadInstitutionalDocumentPdf,
  fetchInstitutionalPdfBytes,
  transitionInstitutionalDocumentStatus,
} from '../../../../lib/firebase/services/institutionalDocsService';
import type {
  InstitutionalDocCategoryRecord,
  InstitutionalDocTypeRecord,
  InstitutionalDocumentRecord,
  InstitutionalDocumentStatus,
  InstitutionalDocumentVisibility,
} from '../../../../types/portal';

interface DocTypeHistoryViewProps {
  docType: InstitutionalDocTypeRecord;
  documents: InstitutionalDocumentRecord[];
  categories: InstitutionalDocCategoryRecord[];
  actorUid: string;
  actorEmail: string;
  actorName: string;
  onBack: () => void;
  onOpenCreate: () => void;
  onRefresh: () => Promise<void>;
}

export function DocTypeHistoryView({
  docType,
  documents,
  categories,
  actorUid,
  actorEmail,
  actorName,
  onBack,
  onOpenCreate,
  onRefresh,
}: DocTypeHistoryViewProps) {
  const scopedDocs = useMemo(
    () => documents.filter((d) => d.typeId === docType.typeId),
    [documents, docType.typeId],
  );

  // Filtros
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [entityFilter, setEntityFilter] = useState('all');
  const [authorityFilter, setAuthorityFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | InstitutionalDocumentStatus>('all');

  // Detalle / transición
  const [selectedDoc, setSelectedDoc] = useState<InstitutionalDocumentRecord | null>(null);
  const [detailPdfUrl, setDetailPdfUrl] = useState('');
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [nextVisibility, setNextVisibility] =
    useState<InstitutionalDocumentVisibility>('public');
  const [transitionReason, setTransitionReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<InstitutionalDocumentRecord | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const entityOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of scopedDocs) {
      if (d.issuerEntityName) {
        map.set(d.issuerEntityId || d.issuerEntityName, d.issuerEntityName);
      }
    }
    return Array.from(map.entries());
  }, [scopedDocs]);

  const authorityOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of scopedDocs) {
      if (d.issuerAuthorityName) {
        map.set(d.issuerAuthorityId || d.issuerAuthorityName, d.issuerAuthorityName);
      }
    }
    return Array.from(map.entries());
  }, [scopedDocs]);

  const filteredDocs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    const df = dateFilter.trim();
    return scopedDocs.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && !(d.categoryIds || []).includes(categoryFilter)) {
        return false;
      }
      if (
        entityFilter !== 'all' &&
        (d.issuerEntityId || d.issuerEntityName) !== entityFilter
      ) {
        return false;
      }
      if (
        authorityFilter !== 'all' &&
        (d.issuerAuthorityId || d.issuerAuthorityName) !== authorityFilter
      ) {
        return false;
      }
      if (df && !(d.issueDate || '').startsWith(df)) {
        return false;
      }
      if (!q) return true;
      return `${d.title} ${d.folio} ${d.description} ${d.issuerEntityName} ${d.issuerAuthorityName} ${(d.categoryNamesSnapshot || []).join(' ')}`
        .toLowerCase()
        .includes(q);
    });
  }, [
    scopedDocs,
    searchTerm,
    categoryFilter,
    entityFilter,
    authorityFilter,
    dateFilter,
    statusFilter,
  ]);

  // Cargar vista previa segura para PDF subido al abrir un detalle
  useEffect(() => {
    let active = true;
    let objectUrl = '';

    async function loadDetailPreview() {
      if (!selectedDoc) {
        setDetailPdfUrl('');
        return;
      }
      setNextVisibility(selectedDoc.visibility || 'public');
      setTransitionReason('');

      if (selectedDoc.creationMode !== 'upload') {
        setDetailPdfUrl('');
        return;
      }
      if (selectedDoc.fileUrl && /^https?:\/\//i.test(selectedDoc.fileUrl)) {
        const mediaIdMatch = /\/api\/media\/(pmedia_[a-zA-Z0-9_-]+)/i.exec(selectedDoc.fileUrl);
        if (mediaIdMatch && typeof window !== 'undefined' && window.location?.origin) {
          setDetailPdfUrl(`${window.location.origin}/api/media/${mediaIdMatch[1]}`);
        } else {
          setDetailPdfUrl(selectedDoc.fileUrl);
        }
        return;
      }
      setLoadingPreview(true);
      try {
        const bytes = await fetchInstitutionalPdfBytes(selectedDoc);
        if (!active) return;
        if (bytes) {
          const ab = new ArrayBuffer(bytes.byteLength);
          new Uint8Array(ab).set(bytes);
          objectUrl = URL.createObjectURL(new Blob([ab], { type: 'application/pdf' }));
          setDetailPdfUrl(objectUrl);
        } else {
          setDetailPdfUrl('');
        }
      } catch {
        if (active) setDetailPdfUrl('');
      } finally {
        if (active) setLoadingPreview(false);
      }
    }

    void loadDetailPreview();
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [selectedDoc?.docId, selectedDoc?.creationMode, selectedDoc?.fileUrl]);

  const handleTransition = async (
    targetDoc: InstitutionalDocumentRecord,
    nextStatus: InstitutionalDocumentStatus,
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      const updated = await transitionInstitutionalDocumentStatus({
        docRecord: targetDoc,
        nextStatus,
        nextVisibility,
        reason: transitionReason,
        actorUid,
        actorEmail,
        actorName,
      });
      setSelectedDoc(updated);
      setFeedback({
        type: 'ok',
        text: `Documento "${updated.title}" actualizado a ${INSTITUTIONAL_DOC_STATUS_LABELS[nextStatus]} (${INSTITUTIONAL_DOC_VISIBILITY_LABELS[updated.visibility]}).`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible actualizar el estado del documento.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = async (docItem: InstitutionalDocumentRecord) => {
    setBusy(true);
    setFeedback(null);
    try {
      await downloadInstitutionalDocumentPdf(docItem);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible descargar el PDF.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    setFeedback(null);
    try {
      await deleteDraftInstitutionalDocument({
        docRecord: deleteTarget,
        actorUid,
        actorEmail,
      });
      setFeedback({
        type: 'ok',
        text: `Borrador "${deleteTarget.title}" eliminado correctamente.`,
      });
      if (selectedDoc?.docId === deleteTarget.docId) {
        setSelectedDoc(null);
      }
      setDeleteTarget(null);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al eliminar borrador.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      <div className="bg-surface border border-hairline rounded-sm p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sovereign-blue hover:text-navy-deep mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver a Documentos Institucionales
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-serif text-xl sm:text-2xl text-navy-deep">
              Historial de la ficha: {docType.name}
            </h2>
            <span className="font-mono text-xs px-2 py-0.5 border border-hairline bg-canvas text-sovereign-blue rounded-sm">
              {docType.code}
            </span>
          </div>
          <p className="text-xs sm:text-sm text-ink-muted mt-1">
            {scopedDocs.length} documento(s) registrados exclusivamente en esta ficha.
          </p>
        </div>

        {docType.status === 'active' && (
          <button
            type="button"
            onClick={onOpenCreate}
            className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Subir nuevo
          </button>
        )}
      </div>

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

      {/* Filtros del historial */}
      <div className="bg-surface border border-hairline rounded-sm p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por título o folio..."
            className="w-full min-h-[40px] pl-9 pr-3 py-2 text-sm border border-hairline rounded-sm bg-canvas"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="min-h-[40px] px-3 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-navy-deep"
          aria-label="Filtrar por categoría"
        >
          <option value="all">Todas las categorías</option>
          {categories.map((c) => (
            <option key={c.categoryId} value={c.categoryId}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          className="min-h-[40px] px-3 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-navy-deep"
          aria-label="Filtrar por entidad emisora"
        >
          <option value="all">Todas las entidades</option>
          {entityOptions.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>

        <select
          value={authorityFilter}
          onChange={(e) => setAuthorityFilter(e.target.value)}
          className="min-h-[40px] px-3 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-navy-deep"
          aria-label="Filtrar por autoridad emisora"
        >
          <option value="all">Todas las autoridades</option>
          {authorityOptions.map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>

        <div className="grid grid-cols-2 gap-2">
          <input
            type="text"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            placeholder="AAAA-MM"
            aria-label="Filtrar por fecha"
            className="min-h-[40px] px-2.5 py-2 text-xs font-mono border border-hairline rounded-sm bg-canvas"
          />
          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'all' | InstitutionalDocumentStatus)
            }
            className="min-h-[40px] px-2 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-navy-deep"
            aria-label="Filtrar por estado"
          >
            <option value="all">Estado</option>
            {Object.entries(INSTITUTIONAL_DOC_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Grid de tarjetas compactas */}
      {filteredDocs.length === 0 ? (
        <EmptyState
          title="Sin documentos registrados para esta ficha o filtro"
          description="Incorpore un documento nuevo usando el botón «Subir nuevo» o ajuste los criterios de búsqueda."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredDocs.map((item) => {
            const statusStyle =
              item.status === 'published'
                ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                : item.status === 'pending_publication'
                  ? 'border-sky-300 bg-sky-50 text-sky-900'
                  : item.status === 'revoked'
                    ? 'border-red-300 bg-red-50 text-red-900'
                    : item.status === 'archived'
                      ? 'border-slate-300 bg-slate-100 text-slate-800'
                      : 'border-amber-300 bg-amber-50 text-amber-900';

            return (
              <article
                key={item.docId}
                className="bg-surface border border-hairline rounded-sm p-4 sm:p-5 flex flex-col justify-between gap-4 hover:border-sovereign-blue/50 transition-colors min-w-0"
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-sovereign-blue bg-canvas border border-hairline px-2 py-0.5 rounded-sm">
                      {item.folio}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2 py-0.5 text-[11px] font-medium border border-hairline bg-canvas text-ink-muted rounded-sm inline-flex items-center gap-1">
                        {item.creationMode === 'design' ? (
                          <>
                            <LayoutTemplate className="w-3 h-3" /> Diseñado
                          </>
                        ) : (
                          <>
                            <FileText className="w-3 h-3" /> PDF subido
                          </>
                        )}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold border rounded-sm ${statusStyle}`}
                      >
                        {INSTITUTIONAL_DOC_STATUS_LABELS[item.status]}
                      </span>
                    </div>
                  </div>

                  <h3 className="font-serif text-lg text-navy-deep break-words">
                    {item.title}
                  </h3>

                  <div className="text-xs text-ink-muted space-y-1">
                    <div>
                      <strong className="text-navy-deep">Categorías:</strong>{' '}
                      {(item.categoryNamesSnapshot || []).join(' · ') || 'Sin categoría'}
                    </div>
                    <div>
                      <strong className="text-navy-deep">Entidad:</strong>{' '}
                      {item.issuerEntityName || 'No especificada'}
                      {item.issuerAuthorityName
                        ? ` · Autoridad: ${item.issuerAuthorityName}`
                        : ''}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span>
                        <strong className="text-navy-deep">Fecha de emisión:</strong>{' '}
                        <span className="font-mono tabular-nums">{item.issueDate}</span>
                      </span>
                      <span>·</span>
                      <span>
                        {item.isPublic
                          ? `Público (${item.targetPageLabel || item.targetPageKey})`
                          : INSTITUTIONAL_DOC_VISIBILITY_LABELS[item.visibility]}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
                  <button
                    type="button"
                    onClick={() => setSelectedDoc(item)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Abrir vista y gestión
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDownload(item)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-sovereign-blue hover:text-navy-deep cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Descargar PDF
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Modal / Panel de detalle completo del documento */}
      {selectedDoc && (
        <div
          className="fixed inset-0 z-50 bg-ink/50 flex items-center justify-center p-3 sm:p-6 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-surface border border-hairline rounded-sm w-full max-w-5xl max-h-[92vh] overflow-y-auto p-5 sm:p-7 space-y-6">
            <div className="flex items-start justify-between gap-4 border-b border-hairline pb-4">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-sovereign-blue bg-canvas border border-hairline px-2 py-0.5 rounded-sm">
                    {selectedDoc.folio}
                  </span>
                  <span className="font-mono text-ink-muted">
                    {selectedDoc.typeNameSnapshot}
                  </span>
                  {selectedDoc.verificationCode && (
                    <span className="inline-flex items-center gap-1 font-mono text-emerald-800">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      {selectedDoc.verificationCode}
                    </span>
                  )}
                </div>
                <h3 className="font-serif text-2xl text-navy-deep break-words">
                  {selectedDoc.title}
                </h3>
              </div>

              <button
                type="button"
                onClick={() => setSelectedDoc(null)}
                className="p-2 border border-hairline bg-canvas rounded-sm text-ink-muted hover:text-navy-deep cursor-pointer"
                aria-label="Cerrar detalle"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Metadatos y transiciones explícitas */}
              <div className="lg:col-span-5 space-y-4 min-w-0">
                <div className="bg-canvas border border-hairline rounded-sm p-4 space-y-2.5 text-xs">
                  <div>
                    <span className="font-semibold text-navy-deep">Estado actual:</span>{' '}
                    {INSTITUTIONAL_DOC_STATUS_LABELS[selectedDoc.status]}
                  </div>
                  <div>
                    <span className="font-semibold text-navy-deep">Visibilidad:</span>{' '}
                    {INSTITUTIONAL_DOC_VISIBILITY_LABELS[selectedDoc.visibility]}
                  </div>
                  <div>
                    <span className="font-semibold text-navy-deep">Categorías:</span>{' '}
                    {(selectedDoc.categoryNamesSnapshot || []).join(' · ') || 'Sin categoría'}
                  </div>
                  <div>
                    <span className="font-semibold text-navy-deep">Entidad emisora:</span>{' '}
                    {selectedDoc.issuerEntityName || 'No especificada'}
                  </div>
                  <div>
                    <span className="font-semibold text-navy-deep">Autoridad emisora:</span>{' '}
                    {selectedDoc.issuerAuthorityName || 'No especificada'}
                    {selectedDoc.issuerAuthorityTitle
                      ? ` (${selectedDoc.issuerAuthorityTitle})`
                      : ''}
                  </div>
                  <div>
                    <span className="font-semibold text-navy-deep">Fecha de emisión:</span>{' '}
                    <span className="font-mono">{selectedDoc.issueDate}</span>
                    {selectedDoc.isHistoricalDate && ' · Fecha histórica'}
                  </div>
                  {selectedDoc.isPublic && (
                    <div>
                      <span className="font-semibold text-navy-deep">Destino público:</span>{' '}
                      {selectedDoc.targetPageLabel || selectedDoc.targetPageKey}
                      {selectedDoc.targetSubpageLabel
                        ? ` / ${selectedDoc.targetSubpageLabel}`
                        : ''}
                    </div>
                  )}
                  {selectedDoc.description && (
                    <div className="pt-1 border-t border-hairline">
                      <span className="font-semibold text-navy-deep block">Descripción:</span>
                      <p className="text-ink-muted whitespace-pre-line mt-0.5 break-words">
                        {selectedDoc.description}
                      </p>
                    </div>
                  )}
                  {selectedDoc.complementaryInfo && (
                    <div className="pt-1 border-t border-hairline">
                      <span className="font-semibold text-navy-deep block">
                        Información complementaria:
                      </span>
                      <p className="text-ink-muted whitespace-pre-line mt-0.5 break-words">
                        {selectedDoc.complementaryInfo}
                      </p>
                    </div>
                  )}
                </div>

                {/* Gestión explícita de estado y visibilidad */}
                <div className="bg-surface border border-hairline rounded-sm p-4 space-y-3 text-xs">
                  <div className="font-bold uppercase tracking-[0.08em] text-navy-deep border-b border-hairline pb-2">
                    Control explícito de estado y visibilidad
                  </div>

                  <label className="block space-y-1">
                    <span className="font-semibold text-navy-deep block">
                      Visibilidad a aplicar
                    </span>
                    <select
                      value={nextVisibility}
                      onChange={(e) =>
                        setNextVisibility(
                          e.target.value as InstitutionalDocumentVisibility,
                        )
                      }
                      className="w-full min-h-[38px] border border-hairline bg-canvas px-2.5 py-1.5 rounded-sm"
                    >
                      {Object.entries(INSTITUTIONAL_DOC_VISIBILITY_LABELS).map(
                        ([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ),
                      )}
                    </select>
                  </label>

                  <label className="block space-y-1">
                    <span className="font-semibold text-navy-deep block">
                      Motivo o nota de cambio
                    </span>
                    <input
                      type="text"
                      value={transitionReason}
                      onChange={(e) => setTransitionReason(e.target.value)}
                      placeholder="Ej. Aprobación editorial / Retiro por actualización..."
                      className="w-full min-h-[38px] border border-hairline bg-canvas px-2.5 py-1.5 rounded-sm"
                    />
                  </label>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {selectedDoc.status !== 'published' && selectedDoc.status !== 'revoked' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleTransition(selectedDoc, 'published')}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-sm hover:bg-emerald-900 cursor-pointer disabled:opacity-50"
                      >
                        Publicar
                      </button>
                    )}
                    {selectedDoc.status !== 'pending_publication' &&
                      selectedDoc.status !== 'revoked' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void handleTransition(selectedDoc, 'pending_publication')
                          }
                          className="min-h-[36px] px-3 py-1.5 text-xs font-semibold border border-sky-300 bg-sky-50 text-sky-900 rounded-sm hover:bg-sky-100 cursor-pointer disabled:opacity-50"
                        >
                          Pendiente de publicación
                        </button>
                      )}
                    {selectedDoc.status !== 'draft' && selectedDoc.status !== 'revoked' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleTransition(selectedDoc, 'draft')}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-900 rounded-sm hover:bg-amber-100 cursor-pointer disabled:opacity-50"
                      >
                        Pasar a borrador
                      </button>
                    )}
                    {selectedDoc.status !== 'archived' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleTransition(selectedDoc, 'archived')}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-slate-100 text-slate-800 rounded-sm hover:bg-slate-200 cursor-pointer disabled:opacity-50"
                      >
                        Archivar
                      </button>
                    )}
                    {selectedDoc.status !== 'revoked' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleTransition(selectedDoc, 'revoked')}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-semibold border border-red-300 bg-red-50 text-red-900 rounded-sm hover:bg-red-100 cursor-pointer disabled:opacity-50"
                      >
                        Revocar vigencia
                      </button>
                    )}
                    {selectedDoc.status === 'published' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleTransition(selectedDoc, 'published')}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer disabled:opacity-50"
                      >
                        Aplicar visibilidad
                      </button>
                    )}
                  </div>

                  {selectedDoc.status === 'draft' && !selectedDoc.isPublic && (
                    <div className="pt-2 border-t border-hairline">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => setDeleteTarget(selectedDoc)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-800 hover:underline cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Eliminar borrador interno
                      </button>
                    </div>
                  )}
                </div>

                {/* Historial de cambios */}
                <div className="bg-canvas border border-hairline rounded-sm p-4 space-y-2 text-xs">
                  <div className="font-semibold text-navy-deep flex items-center gap-1.5">
                    <History className="w-3.5 h-3.5" />
                    Trazabilidad de cambios ({selectedDoc.changeHistory?.length || 0})
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {[...(selectedDoc.changeHistory || [])].reverse().map((h, idx) => (
                      <div
                        key={`${h.atISO}-${idx}`}
                        className="bg-surface border border-hairline p-2 rounded-sm"
                      >
                        <div className="font-semibold text-navy-deep">{h.reason}</div>
                        <div className="text-[11px] text-ink-muted">
                          {h.actorName} · {h.atISO.slice(0, 19).replace('T', ' ')}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Previsualización y descarga */}
              <div className="lg:col-span-7 space-y-3 min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-2 bg-canvas border border-hairline p-3 rounded-sm">
                  <span className="text-xs font-semibold text-navy-deep">
                    Vista previa del documento
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleDownload(selectedDoc)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Descargar PDF (.pdf)
                  </button>
                </div>

                {selectedDoc.creationMode === 'design' && selectedDoc.renderedSnapshot ? (
                  <DocumentSnapshotRenderer
                    snapshot={selectedDoc.renderedSnapshot}
                    folio={selectedDoc.folio}
                    verificationCode={selectedDoc.verificationCode || ''}
                    title={selectedDoc.title}
                    showActionToolbar={false}
                  />
                ) : loadingPreview ? (
                  <div className="border border-hairline bg-canvas p-8 text-center text-xs text-ink-muted rounded-sm">
                    Cargando vista previa del archivo PDF...
                  </div>
                ) : detailPdfUrl ? (
                  <iframe
                    src={detailPdfUrl}
                    title={selectedDoc.title}
                    className="w-full h-[540px] border border-hairline rounded-sm bg-canvas"
                  />
                ) : (
                  <div className="border border-hairline bg-canvas p-8 text-center text-xs text-ink-muted rounded-sm">
                    Archivo PDF vinculado. Utilice «Descargar PDF» para abrir el documento completo.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        title="Eliminar borrador interno"
        description={`Se eliminará de forma permanente el borrador "${deleteTarget?.title || ''}" (${deleteTarget?.folio || ''}). Esta acción no puede deshacerse.`}
        confirmLabel="Eliminar borrador"
        isDanger
        isBusy={busy}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
