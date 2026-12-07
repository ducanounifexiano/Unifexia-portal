import React, { useState } from 'react';
import {
  Archive,
  ArrowLeft,
  CheckCircle2,
  Edit3,
  FolderKanban,
  Layers,
  Plus,
  Power,
  Settings2,
} from 'lucide-react';
import {
  INSTITUTIONAL_DOC_TYPE_STATUS_LABELS,
} from '../../../../lib/institutionalDocsLogic';
import {
  createInstitutionalDocType,
  saveInstitutionalDocCategory,
  saveInstitutionalDocTypeConfig,
  transitionInstitutionalDocTypeStatus,
} from '../../../../lib/firebase/services/institutionalDocsService';
import type {
  InstitutionalDocCategoryRecord,
  InstitutionalDocTypeRecord,
  InstitutionalDocTypeStatus,
} from '../../../../types/portal';

interface FichasAndCategoriesManagerProps {
  docTypes: InstitutionalDocTypeRecord[];
  categories: InstitutionalDocCategoryRecord[];
  docCountsByType: Record<string, number>;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  onBack: () => void;
  onRefresh: () => Promise<void>;
  onOpenConfig: (docType: InstitutionalDocTypeRecord) => void;
}

export function FichasAndCategoriesManager({
  docTypes,
  categories,
  docCountsByType,
  actorUid,
  actorEmail,
  actorName,
  onBack,
  onRefresh,
  onOpenConfig,
}: FichasAndCategoriesManagerProps) {
  const [activeTab, setActiveTab] = useState<'fichas' | 'categories'>('fichas');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  // Estado formulario Ficha
  const [editingType, setEditingType] = useState<InstitutionalDocTypeRecord | null>(null);
  const [typeName, setTypeName] = useState('');
  const [typeCode, setTypeCode] = useState('');
  const [typeDescription, setTypeDescription] = useState('');
  const [typeStatus, setTypeStatus] = useState<InstitutionalDocTypeStatus>('active');

  // Estado formulario Categoría
  const [editingCat, setEditingCat] = useState<InstitutionalDocCategoryRecord | null>(null);
  const [catName, setCatName] = useState('');
  const [catCode, setCatCode] = useState('');
  const [catDescription, setCatDescription] = useState('');
  const [catIsActive, setCatIsActive] = useState(true);

  const resetTypeForm = () => {
    setEditingType(null);
    setTypeName('');
    setTypeCode('');
    setTypeDescription('');
    setTypeStatus('active');
  };

  const resetCatForm = () => {
    setEditingCat(null);
    setCatName('');
    setCatCode('');
    setCatDescription('');
    setCatIsActive(true);
  };

  const handleSaveType = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!typeName.trim() || !typeCode.trim()) {
      setFeedback({
        type: 'err',
        text: 'El nombre y el identificador interno único de la ficha son obligatorios.',
      });
      return;
    }

    setBusy(true);
    try {
      if (editingType) {
        await saveInstitutionalDocTypeConfig({
          existing: editingType,
          code: typeCode,
          name: typeName,
          description: typeDescription,
          status: typeStatus,
          allowedCategoryIds: editingType.allowedCategoryIds || [],
          complementaryInfo: editingType.complementaryInfo || '',
          folioConfig: editingType.folioConfig,
          allowedEntityIds: editingType.allowedEntityIds || [],
          allowedAuthorityIds: editingType.allowedAuthorityIds || [],
          otherParams: editingType.otherParams,
          actorUid,
          actorEmail,
          actorName,
        });
        setFeedback({
          type: 'ok',
          text: `Ficha "${typeName.trim()}" actualizada correctamente.`,
        });
      } else {
        await createInstitutionalDocType({
          code: typeCode,
          name: typeName,
          description: typeDescription,
          status: typeStatus,
          actorUid,
          actorEmail,
          actorName,
        });
        setFeedback({
          type: 'ok',
          text: `Ficha "${typeName.trim()}" creada. Si está activa, ya aparece en la pantalla principal.`,
        });
      }
      resetTypeForm();
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible guardar la ficha.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleTransitionType = async (
    item: InstitutionalDocTypeRecord,
    nextStatus: InstitutionalDocTypeStatus,
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      await transitionInstitutionalDocTypeStatus({
        docType: item,
        nextStatus,
        actorUid,
        actorEmail,
        actorName,
      });
      setFeedback({
        type: 'ok',
        text: `Ficha "${item.name}" actualizada a ${INSTITUTIONAL_DOC_TYPE_STATUS_LABELS[nextStatus]}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al actualizar el estado de la ficha.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!catName.trim() || !catCode.trim()) {
      setFeedback({
        type: 'err',
        text: 'El nombre y el identificador interno único de la categoría son obligatorios.',
      });
      return;
    }

    setBusy(true);
    try {
      await saveInstitutionalDocCategory({
        categoryId: editingCat?.categoryId,
        code: catCode,
        name: catName,
        description: catDescription,
        isActive: catIsActive,
        actorUid,
        actorEmail,
      });
      setFeedback({
        type: 'ok',
        text: editingCat
          ? `Categoría "${catName.trim()}" actualizada.`
          : `Categoría "${catName.trim()}" registrada correctamente.`,
      });
      resetCatForm();
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible guardar la categoría.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleCategory = async (cat: InstitutionalDocCategoryRecord) => {
    setBusy(true);
    setFeedback(null);
    try {
      await saveInstitutionalDocCategory({
        categoryId: cat.categoryId,
        code: cat.code,
        name: cat.name,
        description: cat.description,
        isActive: !cat.isActive,
        actorUid,
        actorEmail,
      });
      setFeedback({
        type: 'ok',
        text: `Categoría "${cat.name}" ${!cat.isActive ? 'activada' : 'desactivada'}.`,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No se pudo cambiar el estado.',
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
          <h2 className="font-serif text-xl sm:text-2xl text-navy-deep">
            Gestión de categorías y fichas
          </h2>
          <p className="text-xs sm:text-sm text-ink-muted mt-1 max-w-3xl">
            Administre por separado los tipos de documentos (fichas independientes de la pantalla principal) y el catálogo reutilizable de categorías documentales.
          </p>
        </div>

        <div className="inline-flex border border-hairline bg-canvas p-1 rounded-sm">
          <button
            type="button"
            onClick={() => {
              setActiveTab('fichas');
              setFeedback(null);
            }}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-sm cursor-pointer transition-colors ${
              activeTab === 'fichas'
                ? 'bg-sovereign-blue text-white'
                : 'text-navy-deep hover:bg-surface'
            }`}
          >
            <FolderKanban className="w-3.5 h-3.5" />
            Tipos de documentos (fichas)
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('categories');
              setFeedback(null);
            }}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-sm cursor-pointer transition-colors ${
              activeTab === 'categories'
                ? 'bg-sovereign-blue text-white'
                : 'text-navy-deep hover:bg-surface'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Categorías documentales
          </button>
        </div>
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

      {activeTab === 'fichas' ? (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveType}
            className="bg-surface border border-hairline rounded-sm p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
              <div>
                <h3 className="font-serif text-lg text-navy-deep">
                  {editingType
                    ? `Editar ficha: ${editingType.name}`
                    : 'Crear nueva ficha (tipo de documento)'}
                </h3>
                <p className="text-xs text-ink-muted">
                  Las categorías documentales nunca crean fichas automáticamente; toda ficha se define explícitamente aquí.
                </p>
              </div>
              {editingType && (
                <button
                  type="button"
                  onClick={resetTypeForm}
                  className="text-xs font-semibold text-sovereign-blue hover:underline cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">Nombre de la ficha *</span>
                <input
                  type="text"
                  required
                  value={typeName}
                  onChange={(e) => setTypeName(e.target.value)}
                  placeholder="Ej. Decretos Soberanos"
                  className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                />
              </label>

              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Identificador interno único *
                </span>
                <input
                  type="text"
                  required
                  value={typeCode}
                  onChange={(e) => setTypeCode(e.target.value.toUpperCase())}
                  placeholder="Ej. DECRETOS-SOB"
                  className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono uppercase rounded-sm"
                />
              </label>

              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">Estado inicial / actual</span>
                <select
                  value={typeStatus}
                  onChange={(e) => setTypeStatus(e.target.value as InstitutionalDocTypeStatus)}
                  className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                >
                  <option value="active">Activa (visible en pantalla principal)</option>
                  <option value="inactive">Inactiva (oculta en pantalla principal)</option>
                  <option value="archived">Archivada (conserva historial)</option>
                </select>
              </label>

              <label className="text-xs space-y-1 sm:col-span-3">
                <span className="font-semibold text-navy-deep block">Descripción</span>
                <textarea
                  rows={2}
                  value={typeDescription}
                  onChange={(e) => setTypeDescription(e.target.value)}
                  placeholder="Describa qué documentos institucionales corresponden a esta ficha..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                />
              </label>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" />
                {busy
                  ? 'Guardando...'
                  : editingType
                    ? 'Guardar cambios de ficha'
                    : 'Crear ficha documental'}
              </button>
            </div>
          </form>

          <div className="bg-surface border border-hairline rounded-sm divide-y divide-hairline">
            <div className="p-4 bg-canvas flex items-center justify-between">
              <h4 className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep">
                Catálogo de fichas registradas ({docTypes.length})
              </h4>
            </div>
            {docTypes.length === 0 ? (
              <div className="p-6 text-xs text-ink-muted">
                No existen fichas configuradas todavía. Utilice el formulario superior para crear la primera ficha documental.
              </div>
            ) : (
              docTypes.map((item) => {
                const count = docCountsByType[item.typeId] || 0;
                return (
                  <div
                    key={item.typeId}
                    className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-sovereign-blue bg-canvas border border-hairline px-2 py-0.5 rounded-sm">
                          {item.code}
                        </span>
                        <span
                          className={`px-2 py-0.5 text-[11px] font-semibold border rounded-sm ${
                            item.status === 'active'
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                              : item.status === 'inactive'
                                ? 'border-amber-300 bg-amber-50 text-amber-900'
                                : 'border-slate-300 bg-slate-100 text-slate-700'
                          }`}
                        >
                          {INSTITUTIONAL_DOC_TYPE_STATUS_LABELS[item.status]}
                        </span>
                        <span className="text-ink-muted tabular-nums">
                          {count} documento(s)
                        </span>
                      </div>
                      <h5 className="font-serif text-lg text-navy-deep break-words">
                        {item.name}
                      </h5>
                      {item.description && (
                        <p className="text-xs text-ink-muted break-words max-w-2xl">
                          {item.description}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onOpenConfig(item)}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                        Configuración
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setEditingType(item);
                          setTypeName(item.name);
                          setTypeCode(item.code);
                          setTypeDescription(item.description || '');
                          setTypeStatus(item.status);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Editar
                      </button>

                      {item.status !== 'active' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTransitionType(item, 'active')}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-sm hover:bg-emerald-900 cursor-pointer disabled:opacity-60"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Activar
                        </button>
                      )}
                      {item.status === 'active' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTransitionType(item, 'inactive')}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-amber-300 bg-amber-50 text-amber-900 rounded-sm hover:bg-amber-100 cursor-pointer disabled:opacity-60"
                        >
                          <Power className="w-3.5 h-3.5" />
                          Desactivar
                        </button>
                      )}
                      {item.status !== 'archived' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleTransitionType(item, 'archived')}
                          className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-slate-300 bg-slate-100 text-slate-800 rounded-sm hover:bg-slate-200 cursor-pointer disabled:opacity-60"
                        >
                          <Archive className="w-3.5 h-3.5" />
                          Archivar
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-6">
          <form
            onSubmit={handleSaveCategory}
            className="bg-surface border border-hairline rounded-sm p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline pb-3">
              <div>
                <h3 className="font-serif text-lg text-navy-deep">
                  {editingCat
                    ? `Editar categoría: ${editingCat.name}`
                    : 'Registrar nueva categoría documental'}
                </h3>
                <p className="text-xs text-ink-muted">
                  Las categorías clasifican documentos dentro de las fichas y son reutilizables en todo el módulo.
                </p>
              </div>
              {editingCat && (
                <button
                  type="button"
                  onClick={resetCatForm}
                  className="text-xs font-semibold text-sovereign-blue hover:underline cursor-pointer"
                >
                  Cancelar edición
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Nombre de categoría *
                </span>
                <input
                  type="text"
                  required
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder="Ej. Ordenamiento Constitucional"
                  className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                />
              </label>

              <label className="text-xs space-y-1">
                <span className="font-semibold text-navy-deep block">
                  Identificador interno único *
                </span>
                <input
                  type="text"
                  required
                  value={catCode}
                  onChange={(e) => setCatCode(e.target.value.toUpperCase())}
                  placeholder="Ej. CONSTITUCIONAL"
                  className="w-full min-h-[40px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono uppercase rounded-sm"
                />
              </label>

              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-navy-deep cursor-pointer">
                  <input
                    type="checkbox"
                    checked={catIsActive}
                    onChange={(e) => setCatIsActive(e.target.checked)}
                    className="h-4 w-4 accent-sovereign-blue"
                  />
                  Categoría activa para selección
                </label>
              </div>

              <label className="text-xs space-y-1 sm:col-span-3">
                <span className="font-semibold text-navy-deep block">Descripción</span>
                <textarea
                  rows={2}
                  value={catDescription}
                  onChange={(e) => setCatDescription(e.target.value)}
                  placeholder="Alcance clasificatorio de esta categoría..."
                  className="w-full border border-hairline bg-canvas px-3 py-2 text-sm rounded-sm"
                />
              </label>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
              >
                <Plus className="w-3.5 h-3.5" />
                {busy
                  ? 'Guardando...'
                  : editingCat
                    ? 'Guardar cambios de categoría'
                    : 'Crear categoría'}
              </button>
            </div>
          </form>

          <div className="bg-surface border border-hairline rounded-sm divide-y divide-hairline">
            <div className="p-4 bg-canvas">
              <h4 className="text-xs font-bold uppercase tracking-[0.08em] text-navy-deep">
                Categorías documentales del portal ({categories.length})
              </h4>
            </div>
            {categories.length === 0 ? (
              <div className="p-6 text-xs text-ink-muted">
                Aún no se han definido categorías documentales.
              </div>
            ) : (
              categories.map((cat) => (
                <div
                  key={cat.categoryId}
                  className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-semibold text-sovereign-blue bg-canvas border border-hairline px-2 py-0.5 rounded-sm">
                        {cat.code}
                      </span>
                      <span
                        className={`px-2 py-0.5 text-[11px] font-semibold border rounded-sm ${
                          cat.isActive
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                            : 'border-amber-300 bg-amber-50 text-amber-900'
                        }`}
                      >
                        {cat.isActive ? 'Activa' : 'Inactiva'}
                      </span>
                    </div>
                    <h5 className="font-serif text-lg text-navy-deep break-words">
                      {cat.name}
                    </h5>
                    {cat.description && (
                      <p className="text-xs text-ink-muted break-words max-w-2xl">
                        {cat.description}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setEditingCat(cat);
                        setCatName(cat.name);
                        setCatCode(cat.code);
                        setCatDescription(cat.description || '');
                        setCatIsActive(cat.isActive);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                      className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Editar
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleCategory(cat)}
                      className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold border rounded-sm cursor-pointer disabled:opacity-60 ${
                        cat.isActive
                          ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                      }`}
                    >
                      <Power className="w-3.5 h-3.5" />
                      {cat.isActive ? 'Desactivar' : 'Activar'}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
