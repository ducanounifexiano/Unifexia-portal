import { useState } from 'react';
import { BookOpen, FolderTree, Plus } from 'lucide-react';
import { EmptyState } from '../../../../components/ui/EmptyState';
import { useFirebase } from '../../../../lib/firebase/FirebaseProvider';
import {
  saveNewspaperCategory,
  saveNewspaperSection,
} from '../../../../lib/firebase/services/newspaperService';
import type {
  NewsArticleRecord,
  NewspaperCategoryRecord,
  NewspaperSectionRecord,
} from '../../../../types/portal';

interface NewspaperCatalogViewProps {
  sections: NewspaperSectionRecord[];
  categories: NewspaperCategoryRecord[];
  articles: NewsArticleRecord[];
  onRefresh: () => Promise<void>;
  onOpenArticle: (article: NewsArticleRecord) => void;
}

const CATALOG_STATUS_LABELS: Record<NewspaperSectionRecord['status'], string> = {
  active: 'Activa',
  inactive: 'Inactiva',
  archived: 'Archivada',
};

export function NewspaperCatalogView({
  sections,
  categories,
  articles,
  onRefresh,
  onOpenArticle,
}: NewspaperCatalogViewProps) {
  const { user, hasGranularPermission } = useFirebase();
  const canManage = hasGranularPermission('manageNewspaperCatalog');

  // Formulario de sección
  const [editingSectionId, setEditingSectionId] = useState<string | undefined>(undefined);
  const [secCode, setSecCode] = useState('');
  const [secName, setSecName] = useState('');
  const [secDesc, setSecDesc] = useState('');
  const [secOrder, setSecOrder] = useState(1);
  const [secStatus, setSecStatus] = useState<NewspaperSectionRecord['status']>('active');

  // Formulario de categoría
  const [editingCatId, setEditingCatId] = useState<string | undefined>(undefined);
  const [catCode, setCatCode] = useState('');
  const [catName, setCatName] = useState('');
  const [catDesc, setCatDesc] = useState('');
  const [catSectionId, setCatSectionId] = useState('');
  const [catStatus, setCatStatus] = useState<NewspaperCategoryRecord['status']>('active');

  const [expandedFilter, setExpandedFilter] = useState<{
    kind: 'section' | 'category';
    id: string;
    label: string;
  } | null>(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const resetSectionForm = () => {
    setEditingSectionId(undefined);
    setSecCode('');
    setSecName('');
    setSecDesc('');
    setSecOrder(sections.length + 1);
    setSecStatus('active');
  };

  const resetCategoryForm = () => {
    setEditingCatId(undefined);
    setCatCode('');
    setCatName('');
    setCatDesc('');
    setCatSectionId('');
    setCatStatus('active');
  };

  const handleSaveSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    if (secCode.trim().length < 2 || secName.trim().length < 2) {
      setFeedback({
        type: 'err',
        text: 'El código y nombre de la sección deben tener al menos 2 caracteres.',
      });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      await saveNewspaperSection({
        sectionId: editingSectionId,
        code: secCode,
        name: secName,
        description: secDesc,
        orderIndex: secOrder,
        status: secStatus,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      setFeedback({ type: 'ok', text: `Sección "${secName}" guardada correctamente.` });
      resetSectionForm();
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al guardar sección.',
      });
    } finally {
      setSaving(false);
    }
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
      await saveNewspaperCategory({
        categoryId: editingCatId,
        code: catCode,
        name: catName,
        description: catDesc,
        sectionId: catSectionId,
        status: catStatus,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      setFeedback({ type: 'ok', text: `Categoría "${catName}" guardada correctamente.` });
      resetCategoryForm();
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

  const toggleSectionStatus = async (
    sec: NewspaperSectionRecord,
    nextStatus: NewspaperSectionRecord['status'],
  ) => {
    if (!user?.email) return;
    setSaving(true);
    try {
      await saveNewspaperSection({
        sectionId: sec.sectionId,
        code: sec.code,
        name: sec.name,
        description: sec.description,
        orderIndex: sec.orderIndex,
        status: nextStatus,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al cambiar estado de sección.',
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleCategoryStatus = async (
    cat: NewspaperCategoryRecord,
    nextStatus: NewspaperCategoryRecord['status'],
  ) => {
    if (!user?.email) return;
    setSaving(true);
    try {
      await saveNewspaperCategory({
        categoryId: cat.categoryId,
        code: cat.code,
        name: cat.name,
        description: cat.description,
        sectionId: cat.sectionId,
        status: nextStatus,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al cambiar estado de categoría.',
      });
    } finally {
      setSaving(false);
    }
  };

  const linkedArticles = expandedFilter
    ? articles.filter((a) =>
        expandedFilter.kind === 'section'
          ? a.sectionId === expandedFilter.id
          : (a.categoryIds || []).includes(expandedFilter.id),
      )
    : [];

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
          Su cuenta posee lectura del catálogo editorial. Para crear o modificar secciones y categorías requiere el permiso granular <span className="font-mono">manageNewspaperCatalog</span>.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* Secciones del Periódico */}
        <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-5 min-w-0">
          <div className="flex items-center gap-2 border-b border-hairline pb-3">
            <BookOpen className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
            <div>
              <h4 className="font-serif text-xl font-semibold text-ink">
                Secciones del Periódico
              </h4>
              <p className="text-xs text-ink-muted">
                Organización estructural exclusiva del Periódico Institucional.
              </p>
            </div>
          </div>

          {canManage && (
            <form
              onSubmit={handleSaveSection}
              className="border border-hairline bg-surface-muted p-4 space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Código *</label>
                  <input
                    type="text"
                    required
                    value={secCode}
                    onChange={(e) => setSecCode(e.target.value)}
                    placeholder="NAC"
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-ink-muted mb-1">
                    Nombre de la sección *
                  </label>
                  <input
                    type="text"
                    required
                    value={secName}
                    onChange={(e) => setSecName(e.target.value)}
                    placeholder="Crónica Institucional"
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-ink-muted mb-1">Descripción</label>
                  <input
                    type="text"
                    value={secDesc}
                    onChange={(e) => setSecDesc(e.target.value)}
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Orden</label>
                  <input
                    type="number"
                    min={0}
                    max={999}
                    value={secOrder}
                    onChange={(e) => setSecOrder(Number(e.target.value))}
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Estado</label>
                  <select
                    value={secStatus}
                    onChange={(e) =>
                      setSecStatus(e.target.value as NewspaperSectionRecord['status'])
                    }
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  >
                    <option value="active">Activa</option>
                    <option value="inactive">Inactiva</option>
                    <option value="archived">Archivada</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 justify-end">
                {editingSectionId && (
                  <button
                    type="button"
                    onClick={resetSectionForm}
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
                  <span>{editingSectionId ? 'Actualizar sección' : 'Crear sección'}</span>
                </button>
              </div>
            </form>
          )}

          {sections.length === 0 ? (
            <EmptyState
              title="Sin secciones creadas"
              description="Cree las secciones editoriales del periódico desde el formulario superior. No existen secciones inventadas por defecto."
            />
          ) : (
            <div className="border border-hairline divide-y divide-hairline">
              {sections.map((sec) => {
                const count = articles.filter((a) => a.sectionId === sec.sectionId).length;
                return (
                  <div key={sec.sectionId} className="p-3.5 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs text-ink-muted">
                          <span className="font-mono font-semibold text-gold">{sec.code}</span> ·
                          Orden {sec.orderIndex} ·{' '}
                          <strong className="text-ink">
                            {CATALOG_STATUS_LABELS[sec.status]}
                          </strong>
                        </p>
                        <h5 className="font-serif text-base font-semibold text-ink">
                          {sec.name}
                        </h5>
                        {sec.description && (
                          <p className="text-xs text-ink-muted">{sec.description}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedFilter({
                            kind: 'section',
                            id: sec.sectionId,
                            label: `Sección: ${sec.name}`,
                          })
                        }
                        className="text-xs font-mono text-accent hover:underline tabular-nums"
                      >
                        {count} {count === 1 ? 'publicación' : 'publicaciones'}
                      </button>
                    </div>
                    {canManage && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() => {
                            setEditingSectionId(sec.sectionId);
                            setSecCode(sec.code);
                            setSecName(sec.name);
                            setSecDesc(sec.description);
                            setSecOrder(sec.orderIndex);
                            setSecStatus(sec.status);
                          }}
                          className="px-2.5 py-1 text-[11px] border border-hairline bg-surface-muted hover:bg-canvas"
                        >
                          Editar
                        </button>
                        {sec.status !== 'active' && (
                          <button
                            type="button"
                            onClick={() => void toggleSectionStatus(sec, 'active')}
                            className="px-2.5 py-1 text-[11px] border border-green/40 text-green hover:bg-green-soft"
                          >
                            Activar
                          </button>
                        )}
                        {sec.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => void toggleSectionStatus(sec, 'inactive')}
                            className="px-2.5 py-1 text-[11px] border border-hairline text-ink-muted hover:bg-surface-muted"
                          >
                            Desactivar
                          </button>
                        )}
                        {sec.status !== 'archived' && (
                          <button
                            type="button"
                            onClick={() => void toggleSectionStatus(sec, 'archived')}
                            className="px-2.5 py-1 text-[11px] border border-hairline text-ink-muted hover:bg-surface-muted"
                          >
                            Archivar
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

        {/* Categorías temáticas */}
        <section className="border border-hairline bg-surface p-4 sm:p-6 space-y-5 min-w-0">
          <div className="flex items-center gap-2 border-b border-hairline pb-3">
            <FolderTree className="h-4 w-4 text-accent shrink-0" aria-hidden="true" />
            <div>
              <h4 className="font-serif text-xl font-semibold text-ink">
                Categorías Temáticas
              </h4>
              <p className="text-xs text-ink-muted">
                Etiquetas clasificatorias independientes para filtrar y organizar ediciones.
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
                    placeholder="POL"
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-ink-muted mb-1">
                    Nombre de categoría *
                  </label>
                  <input
                    type="text"
                    required
                    value={catName}
                    onChange={(e) => setCatName(e.target.value)}
                    placeholder="Análisis Institucional"
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-[11px] text-ink-muted mb-1">Descripción</label>
                  <input
                    type="text"
                    value={catDesc}
                    onChange={(e) => setCatDesc(e.target.value)}
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] text-ink-muted mb-1">
                    Sección vinculada (opcional)
                  </label>
                  <select
                    value={catSectionId}
                    onChange={(e) => setCatSectionId(e.target.value)}
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  >
                    <option value="">Global (cualquier sección)</option>
                    {sections.map((sec) => (
                      <option key={sec.sectionId} value={sec.sectionId}>
                        {sec.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] text-ink-muted mb-1">Estado</label>
                  <select
                    value={catStatus}
                    onChange={(e) =>
                      setCatStatus(e.target.value as NewspaperCategoryRecord['status'])
                    }
                    className="w-full border border-hairline bg-surface px-2.5 py-1.5 text-xs"
                  >
                    <option value="active">Activa</option>
                    <option value="inactive">Inactiva</option>
                    <option value="archived">Archivada</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-2 justify-end">
                {editingCatId && (
                  <button
                    type="button"
                    onClick={resetCategoryForm}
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
              title="Sin categorías creadas"
              description="Defina las categorías temáticas reales del Periódico Institucional."
            />
          ) : (
            <div className="border border-hairline divide-y divide-hairline">
              {categories.map((cat) => {
                const linkedSec = sections.find((s) => s.sectionId === cat.sectionId);
                const count = articles.filter((a) =>
                  (a.categoryIds || []).includes(cat.categoryId),
                ).length;
                return (
                  <div key={cat.categoryId} className="p-3.5 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-xs text-ink-muted">
                          <span className="font-mono font-semibold text-gold">{cat.code}</span> ·{' '}
                          {linkedSec ? linkedSec.name : 'Transversal'} ·{' '}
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
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedFilter({
                            kind: 'category',
                            id: cat.categoryId,
                            label: `Categoría: ${cat.name}`,
                          })
                        }
                        className="text-xs font-mono text-accent hover:underline tabular-nums"
                      >
                        {count} {count === 1 ? 'publicación' : 'publicaciones'}
                      </button>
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
                            setCatSectionId(cat.sectionId);
                            setCatStatus(cat.status);
                          }}
                          className="px-2.5 py-1 text-[11px] border border-hairline bg-surface-muted hover:bg-canvas"
                        >
                          Editar
                        </button>
                        {cat.status !== 'active' && (
                          <button
                            type="button"
                            onClick={() => void toggleCategoryStatus(cat, 'active')}
                            className="px-2.5 py-1 text-[11px] border border-green/40 text-green hover:bg-green-soft"
                          >
                            Activar
                          </button>
                        )}
                        {cat.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => void toggleCategoryStatus(cat, 'inactive')}
                            className="px-2.5 py-1 text-[11px] border border-hairline text-ink-muted hover:bg-surface-muted"
                          >
                            Desactivar
                          </button>
                        )}
                        {cat.status !== 'archived' && (
                          <button
                            type="button"
                            onClick={() => void toggleCategoryStatus(cat, 'archived')}
                            className="px-2.5 py-1 text-[11px] border border-hairline text-ink-muted hover:bg-surface-muted"
                          >
                            Archivar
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

      {/* Vista de publicaciones vinculadas */}
      {expandedFilter && (
        <section className="border border-accent/40 bg-surface p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2 border-b border-hairline pb-2">
            <h5 className="font-serif text-lg font-semibold text-ink">
              Publicaciones vinculadas — {expandedFilter.label}
            </h5>
            <button
              type="button"
              onClick={() => setExpandedFilter(null)}
              className="text-xs text-ink-muted hover:text-ink underline"
            >
              Cerrar lista
            </button>
          </div>
          {linkedArticles.length === 0 ? (
            <p className="text-xs text-ink-muted">
              No hay publicaciones vinculadas a esta clasificación todavía.
            </p>
          ) : (
            <div className="divide-y divide-hairline border border-hairline bg-canvas">
              {linkedArticles.map((art) => (
                <div
                  key={art.articleId}
                  className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <p className="font-semibold text-ink">{art.headline}</p>
                    <p className="text-ink-muted">
                      {art.publishedAt || 'Sin fecha'} · {art.status} ·{' '}
                      {art.authorOrDepartment}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenArticle(art)}
                    className="px-3 py-1 border border-hairline bg-surface hover:bg-surface-muted"
                  >
                    Abrir en editor
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
