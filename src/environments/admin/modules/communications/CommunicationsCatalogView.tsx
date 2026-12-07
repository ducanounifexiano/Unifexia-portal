import { useState } from 'react';
import { FolderTree, Plus, Tags } from 'lucide-react';
import { EmptyState } from '../../../../components/ui/EmptyState';
import { useFirebase } from '../../../../lib/firebase/FirebaseProvider';
import {
  saveCommunicationCategory,
  saveCommunicationType,
} from '../../../../lib/firebase/services/communicationsService';
import type {
  CommunicationCategoryRecord,
  CommunicationTypeRecord,
  OfficialCommunicationRecord,
} from '../../../../types/portal';

interface CommunicationsCatalogViewProps {
  categories: CommunicationCategoryRecord[];
  types: CommunicationTypeRecord[];
  communications: OfficialCommunicationRecord[];
  onRefresh: () => Promise<void>;
}

const CATALOG_STATUS_LABELS: Record<CommunicationCategoryRecord['status'], string> = {
  active: 'Activo',
  inactive: 'Inactivo',
  archived: 'Archivado',
};

export function CommunicationsCatalogView({
  categories,
  types,
  communications,
  onRefresh,
}: CommunicationsCatalogViewProps) {
  const { user, hasGranularPermission } = useFirebase();
  const canManage = hasGranularPermission('manageCommunicationCatalog');

  // Categorías de comunicados
  const [editingCatId, setEditingCatId] = useState<string | undefined>(undefined);
  const [catCode, setCatCode] = useState('');
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catStatus, setCatStatus] =
    useState<CommunicationCategoryRecord['status']>('active');

  // Tipos de comunicados
  const [editingTypeId, setEditingTypeId] = useState<string | undefined>(undefined);
  const [typeCode, setTypeCode] = useState('');
  const [typeName, setTypeName] = useState('');
  const [typeDesc, setTypeDesc] = useState('');
  const [typeStatus, setTypeStatus] =
    useState<CommunicationTypeRecord['status']>('active');

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const resetCat = () => {
    setEditingCatId(undefined);
    setCatCode('');
    setCatName('');
    setCatDesc('');
    setCatStatus('active');
  };

  const resetType = () => {
    setEditingTypeId(undefined);
    setTypeCode('');
    setTypeName('');
    setTypeDesc('');
    setTypeStatus('active');
  };

  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    if (catCode.trim().length < 2 || catName.trim().length < 2) {
      setFeedback({
        type: 'err',
        text: 'El código y nombre de la categoría deben tener al menos 2 caracteres.',
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await saveCommunicationCategory({
        categoryId: editingCatId,
        code: catCode,
        name: catName,
        description: catDesc,
        status: catStatus,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      setFeedback({ type: 'ok', text: `Categoría "${catName}" guardada.` });
      resetCat();
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al guardar categoría.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveType = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    if (typeCode.trim().length < 2 || typeName.trim().length < 2) {
      setFeedback({
        type: 'err',
        text: 'El código y nombre del tipo deben tener al menos 2 caracteres.',
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await saveCommunicationType({
        typeId: editingTypeId,
        code: typeCode,
        name: typeName,
        description: typeDesc,
        status: typeStatus,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      setFeedback({ type: 'ok', text: `Tipo "${typeName}" guardado.` });
      resetType();
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al guardar tipo de comunicado.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 min-w-0">
      {feedback && (
        <div
          className={`border p-4 text-sm ${
            feedback.type === 'ok'
              ? 'border-accent/30 bg-surface-muted text-ink'
              : 'border-danger/40 bg-surface-muted text-danger'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {!canManage && (
        <div className="border border-hairline bg-surface-muted p-4 text-xs text-ink-muted">
          Su cuenta posee lectura del catálogo. Para crear o modificar tipos y categorías requiere el permiso <span className="font-mono">manageCommunicationCatalog</span>.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Tipos de comunicados */}
        <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-5 min-w-0">
          <div className="flex items-center gap-2 border-b border-hairline pb-3">
            <Tags className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
            <div>
              <h4 className="font-serif text-xl font-semibold text-ink">
                Tipos de Comunicado Oficial
              </h4>
              <p className="text-xs text-ink-muted">
                Naturaleza formal del documento comunicado (ej. Circular, Aviso Oficial, Resolución).
              </p>
            </div>
          </div>

          {canManage && (
            <form
              onSubmit={handleSaveType}
              className="border border-hairline bg-surface-muted p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Código *</label>
                  <input
                    type="text"
                    required
                    value={typeCode}
                    onChange={(e) => setTypeCode(e.target.value)}
                    placeholder="CIRC"
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-ink-muted mb-1">Nombre *</label>
                  <input
                    type="text"
                    required
                    value={typeName}
                    onChange={(e) => setTypeName(e.target.value)}
                    placeholder="Circular Administrativa"
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-ink-muted mb-1">Descripción</label>
                  <input
                    type="text"
                    value={typeDesc}
                    onChange={(e) => setTypeDesc(e.target.value)}
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Estado</label>
                  <select
                    value={typeStatus}
                    onChange={(e) =>
                      setTypeStatus(e.target.value as CommunicationTypeRecord['status'])
                    }
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  >
                    <option value="active">Activo</option>
                    <option value="inactive">Inactivo</option>
                    <option value="archived">Archivado</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 justify-end">
                {editingTypeId && (
                  <button
                    type="button"
                    onClick={resetType}
                    className="px-3 py-1.5 text-xs border border-hairline bg-surface"
                  >
                    Cancelar
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{editingTypeId ? 'Actualizar tipo' : 'Crear tipo'}</span>
                </button>
              </div>
            </form>
          )}

          {types.length === 0 ? (
            <EmptyState
              title="Sin tipos de comunicado registrados"
              description="Agregue tipos formales desde el formulario superior. No se generan valores inventados."
            />
          ) : (
            <div className="border border-hairline divide-y divide-hairline">
              {types.map((tp) => {
                const count = communications.filter(
                  (c) => c.communicationTypeId === tp.typeId,
                ).length;
                return (
                  <div key={tp.typeId} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs text-ink-muted">
                          <span className="font-mono font-semibold text-gold">{tp.code}</span> ·{' '}
                          <strong className="text-ink">
                            {CATALOG_STATUS_LABELS[tp.status]}
                          </strong>
                        </p>
                        <h5 className="font-serif text-base font-semibold text-ink">
                          {tp.name}
                        </h5>
                        {tp.description && (
                          <p className="text-xs text-ink-muted">{tp.description}</p>
                        )}
                      </div>
                      <span className="text-xs font-mono text-ink-muted tabular-nums">
                        {count} usos
                      </span>
                    </div>
                    {canManage && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingTypeId(tp.typeId);
                            setTypeCode(tp.code);
                            setTypeName(tp.name);
                            setTypeDesc(tp.description);
                            setTypeStatus(tp.status);
                          }}
                          className="px-2.5 py-1 text-[11px] border border-hairline bg-surface-muted hover:bg-canvas"
                        >
                          Editar
                        </button>
                        {tp.status !== 'active' && (
                          <button
                            type="button"
                            onClick={() =>
                              void saveCommunicationType({
                                typeId: tp.typeId,
                                code: tp.code,
                                name: tp.name,
                                description: tp.description,
                                status: 'active',
                                actorUid: user!.uid,
                                actorEmail: user!.email!,
                              }).then(onRefresh)
                            }
                            className="px-2.5 py-1 text-[11px] border border-green/40 text-green hover:bg-green-soft"
                          >
                            Activar
                          </button>
                        )}
                        {tp.status === 'active' && (
                          <button
                            type="button"
                            onClick={() =>
                              void saveCommunicationType({
                                typeId: tp.typeId,
                                code: tp.code,
                                name: tp.name,
                                description: tp.description,
                                status: 'inactive',
                                actorUid: user!.uid,
                                actorEmail: user!.email!,
                              }).then(onRefresh)
                            }
                            className="px-2.5 py-1 text-[11px] border border-hairline text-ink-muted hover:bg-surface-muted"
                          >
                            Desactivar
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Categorías temáticas de comunicados */}
        <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-5 min-w-0">
          <div className="flex items-center gap-2 border-b border-hairline pb-3">
            <FolderTree className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
            <div>
              <h4 className="font-serif text-xl font-semibold text-ink">
                Categorías de Comunicados
              </h4>
              <p className="text-xs text-ink-muted">
                Clasificación temática exclusiva del módulo Comunicados Oficiales.
              </p>
            </div>
          </div>

          {canManage && (
            <form
              onSubmit={handleSaveCategory}
              className="border border-hairline bg-surface-muted p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Código *</label>
                  <input
                    type="text"
                    required
                    value={catCode}
                    onChange={(e) => setCatCode(e.target.value)}
                    placeholder="PRES"
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-ink-muted mb-1">Nombre *</label>
                  <input
                    type="text"
                    required
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="Disposiciones Generales"
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-ink-muted mb-1">Descripción</label>
                  <input
                    type="text"
                    value={catDesc}
                    onChange={(e) => setCatDesc(e.target.value)}
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Estado</label>
                  <select
                    value={catStatus}
                    onChange={(e) =>
                      setCatStatus(e.target.value as CommunicationCategoryRecord['status'])
                    }
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  >
                    <option value="active">Activo</option>
                    <option value="inactive">Inactivo</option>
                    <option value="archived">Archivado</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 justify-end">
                {editingCatId && (
                  <button
                    type="button"
                    onClick={resetCat}
                    className="px-3 py-1.5 text-xs border border-hairline bg-surface"
                  >
                    Cancelar
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium bg-accent text-accent-ink hover:bg-accent-hover disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{editingCatId ? 'Actualizar categoría' : 'Crear categoría'}</span>
                </button>
              </div>
            </form>
          )}

          {categories.length === 0 ? (
            <EmptyState
              title="Sin categorías registradas"
              description="Defina las categorías exclusivas para Comunicados Oficiales."
            />
          ) : (
            <div className="border border-hairline divide-y divide-hairline">
              {categories.map((cat) => {
                const count = communications.filter(
                  (c) => c.categoryId === cat.categoryId,
                ).length;
                return (
                  <div key={cat.categoryId} className="p-3.5 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs text-ink-muted">
                          <span className="font-mono font-semibold text-gold">{cat.code}</span> ·{' '}
                          <strong className="text-ink">
                            {CATALOG_STATUS_LABELS[cat.status]}
                          </strong>
                        </p>
                        <h5 className="font-serif text-base font-semibold text-ink">
                          {cat.name}
                        </h5>
                        {cat.description && (
                          <p className="text-xs text-ink-muted">{cat.description}</p>
                        )}
                      </div>
                      <span className="text-xs font-mono text-ink-muted tabular-nums">
                        {count} usos
                      </span>
                    </div>
                    {canManage && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingCatId(cat.categoryId);
                            setCatCode(cat.code);
                            setCatName(cat.name);
                            setCatDesc(cat.description);
                            setCatStatus(cat.status);
                          }}
                          className="px-2.5 py-1 text-[11px] border border-hairline bg-surface-muted hover:bg-canvas"
                        >
                          Editar
                        </button>
                        {cat.status !== 'active' && (
                          <button
                            type="button"
                            onClick={() =>
                              void saveCommunicationCategory({
                                categoryId: cat.categoryId,
                                code: cat.code,
                                name: cat.name,
                                description: cat.description,
                                status: 'active',
                                actorUid: user!.uid,
                                actorEmail: user!.email!,
                              }).then(onRefresh)
                            }
                            className="px-2.5 py-1 text-[11px] border border-green/40 text-green hover:bg-green-soft"
                          >
                            Activar
                          </button>
                        )}
                        {cat.status === 'active' && (
                          <button
                            type="button"
                            onClick={() =>
                              void saveCommunicationCategory({
                                categoryId: cat.categoryId,
                                code: cat.code,
                                name: cat.name,
                                description: cat.description,
                                status: 'inactive',
                                actorUid: user!.uid,
                                actorEmail: user!.email!,
                              }).then(onRefresh)
                            }
                            className="px-2.5 py-1 text-[11px] border border-hairline text-ink-muted hover:bg-surface-muted"
                          >
                            Desactivar
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
