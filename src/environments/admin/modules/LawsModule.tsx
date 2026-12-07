import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArchiveRestore,
  FolderKanban,
  History,
  Plus,
  RefreshCw,
  Scale,
  Settings2,
} from 'lucide-react';
import { EmptyState } from '../../../components/ui/EmptyState';
import { LoadingState } from '../../../components/ui/LoadingState';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import {
  fetchAllGraphicSignatures,
  fetchAllInstitutionalSeals,
  fetchAllIssuingActors,
} from '../../../lib/firebase/services/centroFirmasService';
import {
  countPendingLegacyInstitutionalDocs,
  fetchAllInstitutionalDocCategories,
  fetchAllInstitutionalDocTypes,
  fetchAllInstitutionalDocuments,
  migrateLegacyInstitutionalDocs,
} from '../../../lib/firebase/services/institutionalDocsService';
import { CreateInstitutionalDocFlow } from './institutionalDocs/CreateInstitutionalDocFlow';
import { DocTypeConfigView } from './institutionalDocs/DocTypeConfigView';
import { DocTypeHistoryView } from './institutionalDocs/DocTypeHistoryView';
import { FichasAndCategoriesManager } from './institutionalDocs/FichasAndCategoriesManager';
import type {
  GraphicSignatureRecord,
  InstitutionalDocCategoryRecord,
  InstitutionalDocTypeRecord,
  InstitutionalDocumentRecord,
  InstitutionalSealRecord,
  IssuingActorRecord,
} from '../../../types/portal';

type ActiveModuleView =
  | { kind: 'main' }
  | { kind: 'manager' }
  | { kind: 'create'; typeId: string }
  | { kind: 'config'; typeId: string }
  | { kind: 'history'; typeId: string };

export function LawsModule() {
  const { user, accountRecord } = useFirebase();

  const [docTypes, setDocTypes] = useState<InstitutionalDocTypeRecord[]>([]);
  const [categories, setCategories] = useState<InstitutionalDocCategoryRecord[]>([]);
  const [documents, setDocuments] = useState<InstitutionalDocumentRecord[]>([]);
  const [actors, setActors] = useState<IssuingActorRecord[]>([]);
  const [signatures, setSignatures] = useState<GraphicSignatureRecord[]>([]);
  const [seals, setSeals] = useState<InstitutionalSealRecord[]>([]);
  const [pendingLegacy, setPendingLegacy] = useState({
    pendingLawsCount: 0,
    pendingDownloadablesCount: 0,
    totalPending: 0,
  });

  const [view, setView] = useState<ActiveModuleView>({ kind: 'main' });
  const [loading, setLoading] = useState(true);
  const [migrating, setMigrating] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [typesList, catsList, docsList, actorsList, sigList, sealList, pending] =
        await Promise.all([
          fetchAllInstitutionalDocTypes(),
          fetchAllInstitutionalDocCategories(),
          fetchAllInstitutionalDocuments(),
          fetchAllIssuingActors(),
          fetchAllGraphicSignatures(),
          fetchAllInstitutionalSeals(),
          countPendingLegacyInstitutionalDocs(),
        ]);
      setDocTypes(typesList);
      setCategories(catsList);
      setDocuments(docsList);
      setActors(actorsList);
      setSignatures(sigList);
      setSeals(sealList);
      setPendingLegacy(pending);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible cargar el módulo de Documentos Institucionales.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const docStatsByType = useMemo(() => {
    const counts: Record<string, { total: number; published: number }> = {};
    for (const d of documents) {
      if (!counts[d.typeId]) counts[d.typeId] = { total: 0, published: 0 };
      counts[d.typeId].total += 1;
      if (d.status === 'published' && d.isPublic) {
        counts[d.typeId].published += 1;
      }
    }
    return counts;
  }, [documents]);

  const docCountsSimple = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(docStatsByType)) {
      out[k] = v.total;
    }
    return out;
  }, [docStatsByType]);

  const activeFichas = useMemo(
    () => docTypes.filter((t) => t.status === 'active'),
    [docTypes],
  );

  const inactiveCount = useMemo(
    () => docTypes.filter((t) => t.status !== 'active').length,
    [docTypes],
  );

  const handleRunMigration = async () => {
    if (!user?.email) return;
    setMigrating(true);
    setFeedback(null);
    try {
      const res = await migrateLegacyInstitutionalDocs({
        actorUid: user.uid,
        actorEmail: user.email,
        actorName: accountRecord?.displayName || user.email,
      });
      setFeedback({
        type: 'ok',
        text: `Consolidación completada sin pérdida de datos: ${res.migratedCount} documento(s) trasladado(s).`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'No fue posible consolidar los registros anteriores.',
      });
    } finally {
      setMigrating(false);
    }
  };

  if (loading && docTypes.length === 0 && documents.length === 0) {
    return <LoadingState message="Cargando módulo de Documentos Institucionales..." />;
  }

  const actorUid = user?.uid || '';
  const actorEmail = user?.email || '';
  const actorName = accountRecord?.displayName || actorEmail;

  if (view.kind === 'manager') {
    return (
      <FichasAndCategoriesManager
        docTypes={docTypes}
        categories={categories}
        docCountsByType={docCountsSimple}
        actorUid={actorUid}
        actorEmail={actorEmail}
        actorName={actorName}
        onBack={() => setView({ kind: 'main' })}
        onRefresh={loadAll}
        onOpenConfig={(t) => setView({ kind: 'config', typeId: t.typeId })}
      />
    );
  }

  if (view.kind === 'config') {
    const targetType = docTypes.find((t) => t.typeId === view.typeId);
    if (!targetType) {
      return (
        <EmptyState
          title="Ficha documental no encontrada"
          description="La ficha seleccionada ya no se encuentra disponible."
        />
      );
    }
    return (
      <DocTypeConfigView
        docType={targetType}
        categories={categories}
        actors={actors}
        actorUid={actorUid}
        actorEmail={actorEmail}
        actorName={actorName}
        onBack={() => setView({ kind: 'main' })}
        onSaved={async () => {
          await loadAll();
        }}
      />
    );
  }

  if (view.kind === 'history') {
    const targetType = docTypes.find((t) => t.typeId === view.typeId);
    if (!targetType) {
      return (
        <EmptyState
          title="Ficha documental no encontrada"
          description="La ficha seleccionada ya no se encuentra disponible."
        />
      );
    }
    return (
      <DocTypeHistoryView
        docType={targetType}
        documents={documents}
        categories={categories}
        actorUid={actorUid}
        actorEmail={actorEmail}
        actorName={actorName}
        onBack={() => setView({ kind: 'main' })}
        onOpenCreate={() => setView({ kind: 'create', typeId: targetType.typeId })}
        onRefresh={loadAll}
      />
    );
  }

  if (view.kind === 'create') {
    const targetType = docTypes.find((t) => t.typeId === view.typeId);
    if (!targetType) {
      return (
        <EmptyState
          title="Ficha documental no encontrada"
          description="La ficha seleccionada ya no se encuentra disponible."
        />
      );
    }
    return (
      <CreateInstitutionalDocFlow
        docType={targetType}
        categories={categories}
        actors={actors}
        signatures={signatures}
        seals={seals}
        actorUid={actorUid}
        actorEmail={actorEmail}
        actorName={actorName}
        onCancel={() => setView({ kind: 'main' })}
        onIncorporated={async (created) => {
          setFeedback({
            type: 'ok',
            text: `Documento "${created.title}" (${created.folio}) incorporado en "${targetType.name}".`,
          });
          await loadAll();
          setView({ kind: 'history', typeId: targetType.typeId });
        }}
      />
    );
  }

  return (
    <div className="space-y-6 min-w-0">
      {/* Cabecera limpia con botón superior derecho pequeño */}
      <div className="bg-surface border border-hairline rounded-sm p-5 sm:p-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-[0.14em] text-gold-dark font-semibold flex items-center gap-1.5">
            <Scale className="w-3.5 h-3.5" />
            Acervo Normativo y Documentos Generales
          </div>
          <h2 className="font-serif text-xl sm:text-2xl text-navy-deep mt-1">
            Documentos Institucionales
          </h2>
          <p className="text-sm text-ink-muted mt-1 max-w-3xl">
            Seleccione una ficha documental para incorporar nuevos documentos, ajustar su configuración o consultar su historial.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadAll()}
            title="Actualizar listado"
            aria-label="Actualizar listado"
            className="min-h-[38px] inline-flex items-center justify-center px-2.5 py-1.5 text-xs border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setView({ kind: 'manager' })}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
          >
            <FolderKanban className="w-3.5 h-3.5" />
            Gestión de categorías y fichas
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

      {/* Aviso condicional únicamente si existen registros previos sin consolidar */}
      {pendingLegacy.totalPending > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-sm p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-2.5 text-xs text-amber-950 min-w-0">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-semibold">
                Existen {pendingLegacy.totalPending} documento(s) previos pendientes de consolidación
              </div>
              <p className="text-amber-900">
                {pendingLegacy.pendingLawsCount} de Leyes y Decretos y{' '}
                {pendingLegacy.pendingDownloadablesCount} documentos descargables previos. Puede consolidarlos preservando folios, archivos PDF y códigos de verificación.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={migrating}
            onClick={() => void handleRunMigration()}
            className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-amber-800 text-white rounded-sm hover:bg-amber-900 cursor-pointer disabled:opacity-60 shrink-0"
          >
            <ArchiveRestore className="w-3.5 h-3.5" />
            {migrating ? 'Consolidando...' : 'Consolidar registros previos'}
          </button>
        </div>
      )}

      {/* Listado limpio de fichas activas (estrictamente 3 acciones por ficha) */}
      {activeFichas.length === 0 ? (
        <EmptyState
          title="No hay fichas documentales activas"
          description="Utilice «Gestión de categorías y fichas» en la esquina superior derecha para crear o activar las fichas de documentos institucionales."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {activeFichas.map((ficha) => {
            const stats = docStatsByType[ficha.typeId] || { total: 0, published: 0 };
            return (
              <article
                key={ficha.typeId}
                className="bg-surface border border-hairline rounded-sm p-5 flex flex-col justify-between gap-5 min-w-0"
              >
                <div className="space-y-2 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                    <span className="font-mono font-semibold text-sovereign-blue">
                      {ficha.code}
                    </span>
                    <span className="tabular-nums">
                      {stats.total} doc. · {stats.published} pub.
                    </span>
                  </div>
                  <h3 className="font-serif text-xl text-navy-deep break-words">
                    {ficha.name}
                  </h3>
                  <p className="text-xs sm:text-sm text-ink-muted leading-relaxed break-words">
                    {ficha.description || 'Ficha documental institucional configurada.'}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-2 border-t border-hairline pt-4">
                  <button
                    type="button"
                    onClick={() => setView({ kind: 'create', typeId: ficha.typeId })}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Subir nuevo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setView({ kind: 'config', typeId: ficha.typeId })}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
                  >
                    <Settings2 className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Configuración</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setView({ kind: 'history', typeId: ficha.typeId })}
                    className="min-h-[40px] inline-flex items-center justify-center gap-1 px-2.5 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
                  >
                    <History className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Historial</span>
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {inactiveCount > 0 && (
        <div className="text-xs text-ink-muted">
          Existen {inactiveCount} ficha(s) inactiva(s) o archivada(s) accesibles desde{' '}
          <button
            type="button"
            onClick={() => setView({ kind: 'manager' })}
            className="font-semibold text-sovereign-blue hover:underline cursor-pointer"
          >
            Gestión de categorías y fichas
          </button>
          .
        </div>
      )}
    </div>
  );
}
