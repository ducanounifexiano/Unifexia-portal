import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Megaphone, Plus, RefreshCw, Settings } from 'lucide-react';
import { EmptyState } from '../../../components/ui/EmptyState';
import { LoadingState } from '../../../components/ui/LoadingState';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import {
  createCallShell,
  fetchAllAdmins,
  fetchAllApplications,
  fetchAllCalls,
} from '../../../lib/firebase/services/adminService';
import type {
  AdminRegistryRecord,
  ApplicationRecord,
  InstitutionalCallRecord,
} from '../../../types/portal';
import { CallConfigPanel } from './calls/CallConfigPanel';

const CATEGORY_LABELS: Record<InstitutionalCallRecord['category'], string> = {
  citizenship: 'Ciudadanía',
  government: 'Gobierno y Política',
  nobility: 'Nobleza',
  clergy: 'Clero',
  ducanes_forces: 'Fuerzas Ducanes',
  administrative: 'Administrativa',
};

const STATUS_LABELS: Record<InstitutionalCallRecord['status'], string> = {
  created: 'Creada (sin publicar)',
  configured: 'Configurada',
  enabled: 'Habilitada',
  published: 'Publicada',
  closed: 'Cerrada',
  archived: 'Archivada',
  draft: 'Borrador',
  open: 'Publicada / Abierta',
};

export function CallsModule() {
  const { user, adminRecord, hasGranularPermission } = useFirebase();
  const operatorName =
    adminRecord?.operatorName || user?.displayName || user?.email || 'Operador Autorizado';

  const canManageCalls = hasGranularPermission('manageCalls');
  const canEvaluateCalls = hasGranularPermission('evaluateCalls');
  const canPublishResults = hasGranularPermission('publishCallResults');

  const [loading, setLoading] = useState(true);
  const [calls, setCalls] = useState<InstitutionalCallRecord[]>([]);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [admins, setAdmins] = useState<AdminRegistryRecord[]>([]);
  const [selectedCall, setSelectedCall] = useState<InstitutionalCallRecord | null>(null);

  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCode, setNewCode] = useState('');
  const [newCategory, setNewCategory] =
    useState<InstitutionalCallRecord['category']>('administrative');
  const [newDesc, setNewDesc] = useState('');
  const [creating, setCreating] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [callList, appList, adminList] = await Promise.all([
        fetchAllCalls(),
        fetchAllApplications().catch(() => [] as ApplicationRecord[]),
        fetchAllAdmins().catch(() => [] as AdminRegistryRecord[]),
      ]);
      setCalls(callList);
      setApplications(appList);
      setAdmins(adminList);
      if (selectedCall) {
        const refreshed = callList.find((c) => c.callId === selectedCall.callId);
        if (refreshed) setSelectedCall(refreshed);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'No fue posible cargar convocatorias.',
      });
    } finally {
      setLoading(false);
    }
  }, [selectedCall]);

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const appsByCallId = useMemo(() => {
    const map = new Map<string, ApplicationRecord[]>();
    for (const app of applications) {
      if (!app.callId) continue;
      const arr = map.get(app.callId) || [];
      arr.push(app);
      map.set(app.callId, arr);
    }
    return map;
  }, [applications]);

  const handleCreateShell = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user?.email) return;
    setCreating(true);
    setFeedback(null);
    try {
      const created = await createCallShell({
        title: newTitle,
        code: newCode,
        category: newCategory,
        description: newDesc,
        actorUid: user.uid,
        actorEmail: user.email,
      });
      setShowCreateForm(false);
      setNewTitle('');
      setNewCode('');
      setNewDesc('');
      setCalls((prev) => [created, ...prev]);
      setSelectedCall(created);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Error al crear convocatoria.',
      });
    } finally {
      setCreating(false);
    }
  };

  if (loading && calls.length === 0) {
    return <LoadingState message="Cargando módulo independiente de Convocatorias..." />;
  }

  if (selectedCall && user?.email) {
    return (
      <CallConfigPanel
        call={selectedCall}
        applications={appsByCallId.get(selectedCall.callId) || []}
        admins={admins}
        actorUid={user.uid}
        actorEmail={user.email}
        operatorName={operatorName}
        canManageCalls={canManageCalls}
        canEvaluateCalls={canEvaluateCalls}
        canPublishResults={canPublishResults}
        onBack={() => setSelectedCall(null)}
        onRefresh={loadAll}
      />
    );
  }

  return (
    <div className="space-y-6 min-w-0">
      <div className="bg-surface border border-hairline rounded-sm p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="min-w-0">
          <div className="text-[11px] uppercase tracking-[0.14em] text-gold-dark font-semibold">
            Gestión independiente de postulaciones y concursos institucionales
          </div>
          <h2 className="font-serif text-xl sm:text-2xl text-navy-deep mt-1">
            Módulo de Convocatorias
          </h2>
          <p className="text-sm text-ink-muted mt-1 max-w-3xl">
            Cada convocatoria administra de manera autónoma sus plazos, formulario propio,
            postulaciones recibidas, rúbrica de evaluación, publicación controlada de
            resultados y visibilidad en el portal.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadAll()}
            className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm hover:bg-white cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
          {canManageCalls && (
            <button
              type="button"
              onClick={() => setShowCreateForm((v) => !v)}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Crear convocatoria
            </button>
          )}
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

      {showCreateForm && (
        <form
          onSubmit={handleCreateShell}
          className="bg-surface border border-hairline rounded-sm p-5 space-y-4"
        >
          <div className="flex items-center gap-2 text-navy-deep">
            <Megaphone className="w-5 h-5 text-sovereign-blue" />
            <h3 className="font-serif text-lg">
              Crear nueva convocatoria (estado inicial «creada»)
            </h3>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">Código (opcional)</span>
              <input
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="Ej. UNX-CONV-01"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm font-mono"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">Ámbito</span>
              <select
                value={newCategory}
                onChange={(e) =>
                  setNewCategory(e.target.value as InstitutionalCallRecord['category'])
                }
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
              >
                {(
                  Object.keys(CATEGORY_LABELS) as InstitutionalCallRecord['category'][]
                ).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">Título *</span>
              <input
                type="text"
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Nombre oficial de la convocatoria"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
              />
            </label>
          </div>
          <label className="text-xs space-y-1 block">
            <span className="font-semibold text-navy-deep block">Descripción breve</span>
            <textarea
              rows={2}
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              className="w-full px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowCreateForm(false)}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={creating}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
            >
              {creating ? 'Creando...' : 'Crear convocatoria y configurar'}
            </button>
          </div>
        </form>
      )}

      {calls.length === 0 ? (
        <EmptyState
          title="Sin convocatorias registradas"
          description="Utilice «Crear convocatoria» para iniciar una nueva convocatoria en estado inicial sin publicar."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {calls.map((c) => {
            const subCount = (appsByCallId.get(c.callId) || []).length;
            return (
              <div
                key={c.callId}
                className="bg-surface border border-hairline rounded-sm p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-mono text-ink-muted">
                    <span>{c.code || c.callId}</span>
                    <span
                      className={
                        c.status === 'published' || c.status === 'open'
                          ? 'text-emerald-800 font-semibold'
                          : 'text-amber-800 font-semibold'
                      }
                    >
                      {STATUS_LABELS[c.status] || c.status}
                    </span>
                  </div>
                  <h3 className="font-serif text-lg text-navy-deep">{c.title}</h3>
                  <div className="text-xs text-ink-muted">
                    {CATEGORY_LABELS[c.category]} · {subCount} postulación(es)
                    {c.resultsPublished ? ' · Resultados publicados' : ''}
                  </div>
                  {c.description && (
                    <p className="text-xs text-ink-secondary line-clamp-2 pt-1">
                      {c.description}
                    </p>
                  )}
                </div>

                <div className="pt-3 border-t border-hairline flex items-center justify-between gap-2">
                  <span className="text-[11px] text-ink-muted font-mono">
                    {c.openDate || 'Sin fechas'}
                    {c.closeDate ? ` → ${c.closeDate}` : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedCall(c)}
                    className="min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    Configurar / Evaluar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
