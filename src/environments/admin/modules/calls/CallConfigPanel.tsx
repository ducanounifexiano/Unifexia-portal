import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  CalendarClock,
  Check,
  ClipboardCheck,
  FileText,
  FormInput,
  Globe,
  Inbox,
  KeyRound,
  Plus,
  Save,
  Trash2,
} from 'lucide-react';
import { DynamicFormBuilder } from '../../../../components/institutional/DynamicFormBuilder';
import { TargetLocationPicker } from '../../../../components/institutional/TargetLocationPicker';
import {
  evaluateCallApplication,
  publishCallResults,
  saveCall,
  transitionApplicationStatus,
} from '../../../../lib/firebase/services/adminService';
import { generateSafeId } from '../../../../lib/validation/schemas';
import type {
  AdminCategory,
  AdminRegistryRecord,
  ApplicationRecord,
  ApplicationStatus,
  CallEvaluationCriterion,
  CallEvaluationCriterionScore,
  CallEvaluationDecision,
  CallLifecycleStatus,
  InstitutionalCallRecord,
} from '../../../../types/portal';

type CallSectionTab =
  | 'general'
  | 'deadlines'
  | 'form'
  | 'submissions'
  | 'evaluation'
  | 'results'
  | 'publication'
  | 'permissions';

interface CallConfigPanelProps {
  call: InstitutionalCallRecord;
  applications: ApplicationRecord[];
  admins: AdminRegistryRecord[];
  actorUid: string;
  actorEmail: string;
  operatorName: string;
  canManageCalls: boolean;
  canEvaluateCalls: boolean;
  canPublishResults: boolean;
  onBack: () => void;
  onRefresh: () => Promise<void>;
}

const CALL_STATUS_LABELS: Record<CallLifecycleStatus, string> = {
  created: 'Creada (sin publicar)',
  configured: 'Configurada',
  enabled: 'Habilitada',
  published: 'Publicada',
  closed: 'Cerrada',
  archived: 'Archivada',
  draft: 'Borrador',
  open: 'Abierta y publicada',
};

const CALL_CATEGORY_LABELS: Record<InstitutionalCallRecord['category'], string> = {
  citizenship: 'Ciudadanía',
  government: 'Gobierno y Administración',
  nobility: 'Nobleza',
  clergy: 'Clero',
  ducanes_forces: 'Fuerzas Ducanes',
  administrative: 'Administrativa / General',
};

const ADMIN_CATEGORIES: { value: AdminCategory; label: string }[] = [
  { value: 'master_admin', label: 'Administrador maestro' },
  { value: 'governmental_admin', label: 'Administración gubernamental' },
  { value: 'honorific_admin', label: 'Administración honorífica' },
];

export function CallConfigPanel({
  call,
  applications,
  admins,
  actorUid,
  actorEmail,
  operatorName,
  canManageCalls,
  canEvaluateCalls,
  canPublishResults,
  onBack,
  onRefresh,
}: CallConfigPanelProps) {
  const [activeTab, setActiveTab] = useState<CallSectionTab>('general');
  const [draft, setDraft] = useState<InstitutionalCallRecord>(() => ({
    ...JSON.parse(JSON.stringify(call)),
    code: call.code || `UNX-CONV-${call.callId.slice(-4).toUpperCase()}`,
    locations: call.locations || [],
    allowedAccountCategories: call.allowedAccountCategories || [],
    formFields: call.formFields || [],
    evaluationCriteria: call.evaluationCriteria || [],
    permissions: call.permissions || {
      allowEvaluatorCategories: ['master_admin', 'governmental_admin', 'honorific_admin'],
      allowResultPublisherCategories: ['master_admin', 'governmental_admin'],
      allowEvaluatorAdminUids: [],
      allowPublisherAdminUids: [],
    },
  }));

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);

  // Evaluación por postulación
  const [evaluatingAppId, setEvaluatingAppId] = useState<string>(
    applications[0]?.applicationId || '',
  );
  const evaluatingApp = useMemo(
    () => applications.find((a) => a.applicationId === evaluatingAppId) || null,
    [applications, evaluatingAppId],
  );
  const [evalScores, setEvalScores] = useState<Record<string, number>>({});
  const [evalNotes, setEvalNotes] = useState('');
  const [evalDecision, setEvalDecision] = useState<CallEvaluationDecision>('recommended');
  const [savingEval, setSavingEval] = useState(false);

  // Criterio nuevo
  const [newCritName, setNewCritName] = useState('');
  const [newCritMax, setNewCritMax] = useState(50);

  // Resultados y publicación controlada
  const [resultsSummary, setResultsSummary] = useState(call.resultsSummary || '');
  const [resultsPublished, setResultsPublished] = useState(
    Boolean(call.resultsPublished),
  );
  const [visibleAppIds, setVisibleAppIds] = useState<string[]>(() =>
    applications.filter((a) => a.publishedResultVisible).map((a) => a.applicationId),
  );
  const [publishingResults, setPublishingResults] = useState(false);

  const handleSaveConfig = async () => {
    setSaving(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await saveCall({
        callId: draft.callId,
        code: draft.code,
        title: draft.title,
        category: draft.category,
        description: draft.description,
        requirements: draft.requirements,
        openDate: draft.openDate,
        closeDate: draft.closeDate,
        evaluationDeadline: draft.evaluationDeadline,
        resultsPublishDate: draft.resultsPublishDate,
        status: draft.status,
        visibilityScope:
          (draft.locations || []).some(
            (l) => l.scope === 'public_page' || l.scope === 'public_section',
          )
            ? 'public'
            : (draft.locations || []).some((l) => l.scope === 'member_space')
              ? 'member_only'
              : draft.visibilityScope || 'admin_only',
        locations: draft.locations,
        allowedAccountCategories: draft.allowedAccountCategories,
        responsibleBody: draft.responsibleBody,
        ctaLabel: draft.ctaLabel,
        requiresForm: draft.requiresForm,
        formFields: draft.formFields,
        evaluationCriteria: draft.evaluationCriteria,
        permissions: draft.permissions,
        actorUid,
        actorEmail,
      });
      setFeedbackMsg('Configuración de la convocatoria guardada correctamente.');
      await onRefresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No fue posible guardar la convocatoria.',
      );
    } finally {
      setSaving(false);
    }
  };

  const selectAppForEvaluation = (app: ApplicationRecord) => {
    setEvaluatingAppId(app.applicationId);
    const map: Record<string, number> = {};
    for (const c of draft.evaluationCriteria || []) {
      const existing = app.evaluationScores?.find((s) => s.criterionId === c.criterionId);
      map[c.criterionId] = existing ? existing.score : 0;
    }
    setEvalScores(map);
    setEvalNotes(app.evaluationNotes || '');
    setEvalDecision(app.evaluationDecision || 'recommended');
  };

  const handleSaveEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!evaluatingApp) return;
    setSavingEval(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      const scoresPayload: CallEvaluationCriterionScore[] = (
        draft.evaluationCriteria || []
      ).map((c) => ({
        criterionId: c.criterionId,
        criterionName: c.name,
        score: evalScores[c.criterionId] ?? 0,
        maxScore: c.maxScore,
      }));
      await evaluateCallApplication({
        application: evaluatingApp,
        scores: scoresPayload,
        notes: evalNotes,
        decision: evalDecision,
        actorUid,
        actorEmail,
        operatorName,
      });
      setFeedbackMsg(
        `Evaluación guardada para ${evaluatingApp.applicantName} (${evalDecision}).`,
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'No se pudo registrar la evaluación.',
      );
    } finally {
      setSavingEval(false);
    }
  };

  const handlePublishResults = async (publishFlag: boolean) => {
    setPublishingResults(true);
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      await publishCallResults({
        call,
        resultsPublished: publishFlag,
        resultsSummary,
        visibleApplicationIds: visibleAppIds,
        allCallApplicationIds: applications.map((a) => a.applicationId),
        actorUid,
        actorEmail,
      });
      setResultsPublished(publishFlag);
      setFeedbackMsg(
        publishFlag
          ? 'Resultados publicados de forma controlada en los expedientes seleccionados.'
          : 'Resultados retirados de visibilidad pública/postulante.',
      );
      await onRefresh();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Error al publicar resultados.',
      );
    } finally {
      setPublishingResults(false);
    }
  };

  const handleQuickStatusTransition = async (
    app: ApplicationRecord,
    nextStatus: Exclude<ApplicationStatus, 'draft' | 'cancelled'>,
  ) => {
    try {
      await transitionApplicationStatus({
        application: app,
        nextStatus,
        observations: `Actualización desde gestión de convocatoria "${draft.title}".`,
        reviewerUid: actorUid,
        reviewerEmail: actorEmail,
      });
      await onRefresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Error al cambiar estado.');
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-surface border border-hairline rounded-sm p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sovereign-blue hover:text-navy-deep mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Volver al catálogo de Convocatorias
          </button>
          <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
            {draft.code} · {CALL_CATEGORY_LABELS[draft.category]} ·{' '}
            {CALL_STATUS_LABELS[draft.status]}
          </div>
          <h3 className="font-serif text-xl text-navy-deep mt-0.5">{draft.title}</h3>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {canManageCalls && (
            <button
              type="button"
              onClick={handleSaveConfig}
              disabled={saving}
              className="min-h-[42px] inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Guardando...' : 'Guardar configuración'}
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-300 text-red-900 text-xs px-4 py-3 rounded-sm">
          {errorMsg}
        </div>
      )}
      {feedbackMsg && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-950 text-xs px-4 py-3 rounded-sm flex items-start gap-2">
          <Check className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{feedbackMsg}</span>
        </div>
      )}

      {/* 8 secciones internas del mini-panel */}
      <div className="flex flex-wrap gap-1.5 border-b border-hairline pb-3">
        {(
          [
            { key: 'general', label: '1. Información general', icon: FileText },
            { key: 'deadlines', label: '2. Plazos', icon: CalendarClock },
            { key: 'form', label: '3. Formulario de postulación', icon: FormInput },
            {
              key: 'submissions',
              label: `4. Postulaciones (${applications.length})`,
              icon: Inbox,
            },
            { key: 'evaluation', label: '5. Evaluación', icon: ClipboardCheck },
            { key: 'results', label: '6. Resultados', icon: Award },
            { key: 'publication', label: '7. Publicación', icon: Globe },
            { key: 'permissions', label: '8. Permisos', icon: KeyRound },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-sm cursor-pointer ${
                activeTab === tab.key
                  ? 'bg-sovereign-blue text-white'
                  : 'bg-surface border border-hairline text-navy-deep hover:bg-canvas'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* 1. INFORMACIÓN GENERAL */}
      {activeTab === 'general' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">Código</span>
              <input
                type="text"
                value={draft.code || ''}
                onChange={(e) => setDraft({ ...draft, code: e.target.value })}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm font-mono"
              />
            </label>
            <label className="text-xs space-y-1 sm:col-span-2">
              <span className="font-semibold text-navy-deep block">
                Título de la convocatoria
              </span>
              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
              />
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">Ámbito</span>
              <select
                value={draft.category}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    category: e.target.value as InstitutionalCallRecord['category'],
                  })
                }
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
              >
                {(
                  Object.keys(CALL_CATEGORY_LABELS) as InstitutionalCallRecord['category'][]
                ).map((c) => (
                  <option key={c} value={c}>
                    {CALL_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">Órgano responsable</span>
              <input
                type="text"
                value={draft.responsibleBody || ''}
                onChange={(e) => setDraft({ ...draft, responsibleBody: e.target.value })}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">Texto del botón</span>
              <input
                type="text"
                value={draft.ctaLabel || ''}
                onChange={(e) => setDraft({ ...draft, ctaLabel: e.target.value })}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
              />
            </label>
          </div>

          <label className="text-xs space-y-1 block">
            <span className="font-semibold text-navy-deep block">Descripción</span>
            <textarea
              rows={3}
              value={draft.description}
              onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              className="w-full px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
            />
          </label>
          <label className="text-xs space-y-1 block">
            <span className="font-semibold text-navy-deep block">
              Requisitos y criterios generales
            </span>
            <textarea
              rows={3}
              value={draft.requirements}
              onChange={(e) => setDraft({ ...draft, requirements: e.target.value })}
              className="w-full px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
            />
          </label>
        </div>
      )}

      {/* 2. PLAZOS */}
      {activeTab === 'deadlines' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
          <p className="text-xs text-ink-muted">
            Las postulaciones en Mi Espacio respetarán las fechas de apertura y cierre
            definidas aquí.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">
                Fecha de apertura
              </span>
              <input
                type="date"
                value={draft.openDate}
                onChange={(e) => setDraft({ ...draft, openDate: e.target.value })}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm font-mono"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">
                Fecha de cierre de postulaciones
              </span>
              <input
                type="date"
                value={draft.closeDate}
                onChange={(e) => setDraft({ ...draft, closeDate: e.target.value })}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm font-mono"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">
                Límite de evaluación interna
              </span>
              <input
                type="date"
                value={draft.evaluationDeadline || ''}
                onChange={(e) =>
                  setDraft({ ...draft, evaluationDeadline: e.target.value })
                }
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm font-mono"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-navy-deep block">
                Fecha prevista de resultados
              </span>
              <input
                type="date"
                value={draft.resultsPublishDate || ''}
                onChange={(e) =>
                  setDraft({ ...draft, resultsPublishDate: e.target.value })
                }
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm font-mono"
              />
            </label>
          </div>
        </div>
      )}

      {/* 3. FORMULARIO DE POSTULACIÓN */}
      {activeTab === 'form' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-5">
          <label className="flex items-center gap-2 text-xs font-semibold text-navy-deep bg-canvas border border-hairline p-3 rounded-sm">
            <input
              type="checkbox"
              checked={draft.requiresForm !== false}
              onChange={(e) => setDraft({ ...draft, requiresForm: e.target.checked })}
            />
            <span>Habilitar formulario personalizado de postulación</span>
          </label>

          <DynamicFormBuilder
            fields={draft.formFields || []}
            onChange={(next) => setDraft({ ...draft, formFields: next })}
            title="Campos solicitados al postulante"
            helperText="Este constructor reutiliza únicamente la interfaz común; la estructura y datos permanecen 100% independientes dentro de Convocatorias."
            variableHintPrefix="postulacion_"
          />
        </div>
      )}

      {/* 4. POSTULACIONES RECIBIDAS */}
      {activeTab === 'submissions' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-3">
          <h4 className="font-serif text-lg text-navy-deep">
            Expedientes de postulación recibidos ({applications.length})
          </h4>
          {applications.length === 0 ? (
            <div className="py-8 text-center text-xs text-ink-muted border border-dashed border-hairline rounded-sm">
              Aún no se han recibido postulaciones para esta convocatoria.
            </div>
          ) : (
            <div className="space-y-2.5">
              {applications.map((app) => (
                <div
                  key={app.applicationId}
                  className="p-4 border border-hairline bg-canvas rounded-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="text-xs font-mono text-ink-muted">
                      {app.applicationId} · Estado: {app.status}
                      {typeof app.evaluationTotal === 'number'
                        ? ` · Puntaje: ${app.evaluationTotal}`
                        : ''}
                    </div>
                    <div className="font-semibold text-sm text-navy-deep">
                      {app.applicantName} — {app.subject}
                    </div>
                    <p className="text-xs text-ink-secondary">{app.statement}</p>
                  </div>
                  <div className="flex flex-wrap gap-2 shrink-0">
                    {canEvaluateCalls && (
                      <button
                        type="button"
                        onClick={() => {
                          selectAppForEvaluation(app);
                          setActiveTab('evaluation');
                        }}
                        className="min-h-[36px] px-3 py-1.5 text-xs font-semibold bg-sovereign-blue text-white rounded-sm cursor-pointer"
                      >
                        Evaluar
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void handleQuickStatusTransition(app, 'under_review')
                      }
                      className="min-h-[36px] px-3 py-1.5 text-xs border border-hairline bg-surface rounded-sm cursor-pointer"
                    >
                      En revisión
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 5. EVALUACIÓN */}
      {activeTab === 'evaluation' && (
        <div className="space-y-5">
          {/* Criterios configurables de evaluación */}
          <div className="bg-surface border border-hairline rounded-sm p-5 space-y-3">
            <h4 className="font-serif text-base text-navy-deep">
              Rúbrica y criterios de evaluación
            </h4>
            <div className="space-y-2">
              {(draft.evaluationCriteria || []).map((crit) => (
                <div
                  key={crit.criterionId}
                  className="flex flex-wrap items-center justify-between gap-2 p-2.5 border border-hairline bg-canvas rounded-sm text-xs"
                >
                  <div>
                    <span className="font-semibold text-navy-deep">{crit.name}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>Máx. {crit.maxScore} pts</span>
                  </div>
                  {canManageCalls && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          evaluationCriteria: (draft.evaluationCriteria || []).filter(
                            (x) => x.criterionId !== crit.criterionId,
                          ),
                        })
                      }
                      className="text-red-800 hover:underline cursor-pointer inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Quitar
                    </button>
                  )}
                </div>
              ))}
            </div>

            {canManageCalls && (
              <div className="flex flex-wrap gap-2 pt-2">
                <input
                  type="text"
                  value={newCritName}
                  onChange={(e) => setNewCritName(e.target.value)}
                  placeholder="Nuevo criterio de evaluación..."
                  className="min-h-[38px] px-3 py-1.5 text-xs border border-hairline rounded-sm bg-canvas flex-1 min-w-[200px]"
                />
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={newCritMax}
                  onChange={(e) => setNewCritMax(Number(e.target.value))}
                  className="min-h-[38px] w-24 px-3 py-1.5 text-xs border border-hairline rounded-sm bg-canvas"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!newCritName.trim()) return;
                    const entry: CallEvaluationCriterion = {
                      criterionId: generateSafeId('crit'),
                      name: newCritName.trim(),
                      maxScore: Math.max(1, newCritMax || 50),
                      weight: Math.max(1, newCritMax || 50),
                      description: '',
                    };
                    setDraft({
                      ...draft,
                      evaluationCriteria: [...(draft.evaluationCriteria || []), entry],
                    });
                    setNewCritName('');
                  }}
                  className="min-h-[38px] inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold border border-hairline bg-canvas text-navy-deep rounded-sm cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Agregar criterio (recuerde Guardar)
                </button>
              </div>
            )}
          </div>

          {/* Calificación por expediente */}
          {canEvaluateCalls && applications.length > 0 && (
            <form
              onSubmit={handleSaveEvaluation}
              className="bg-surface border border-hairline rounded-sm p-5 space-y-4"
            >
              <label className="text-xs space-y-1 block">
                <span className="font-semibold text-navy-deep block">
                  Postulación a calificar
                </span>
                <select
                  value={evaluatingApp?.applicationId || ''}
                  onChange={(e) => {
                    const matched = applications.find(
                      (a) => a.applicationId === e.target.value,
                    );
                    if (matched) selectAppForEvaluation(matched);
                  }}
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
                >
                  {applications.map((a) => (
                    <option key={a.applicationId} value={a.applicationId}>
                      {a.applicantName} ({a.status}) — {a.subject}
                    </option>
                  ))}
                </select>
              </label>

              {evaluatingApp && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {(draft.evaluationCriteria || []).map((crit) => (
                      <label key={crit.criterionId} className="text-xs space-y-1">
                        <span className="font-semibold text-navy-deep block">
                          {crit.name} (0 – {crit.maxScore})
                        </span>
                        <input
                          type="number"
                          min={0}
                          max={crit.maxScore}
                          value={evalScores[crit.criterionId] ?? 0}
                          onChange={(e) =>
                            setEvalScores((prev) => ({
                              ...prev,
                              [crit.criterionId]: Number(e.target.value),
                            }))
                          }
                          className="w-full min-h-[38px] px-3 py-1.5 border border-hairline rounded-sm bg-canvas font-mono"
                        />
                      </label>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <label className="text-xs space-y-1">
                      <span className="font-semibold text-navy-deep block">
                        Dictamen de evaluación
                      </span>
                      <select
                        value={evalDecision}
                        onChange={(e) =>
                          setEvalDecision(e.target.value as CallEvaluationDecision)
                        }
                        className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
                      >
                        <option value="pending">Pendiente</option>
                        <option value="recommended">Recomendado / Preseleccionado</option>
                        <option value="selected">Seleccionado / Aprobado</option>
                        <option value="not_selected">No seleccionado</option>
                      </select>
                    </label>
                    <label className="text-xs space-y-1">
                      <span className="font-semibold text-navy-deep block">
                        Notas y observaciones del evaluador
                      </span>
                      <input
                        type="text"
                        value={evalNotes}
                        onChange={(e) => setEvalNotes(e.target.value)}
                        className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={savingEval}
                    className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
                  >
                    {savingEval ? 'Guardando calificación...' : 'Registrar evaluación'}
                  </button>
                </>
              )}
            </form>
          )}
        </div>
      )}

      {/* 6. RESULTADOS */}
      {activeTab === 'results' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-4">
          <div>
            <h4 className="font-serif text-lg text-navy-deep">
              Consolidado de resultados y visibilidad controlada
            </h4>
            <p className="text-xs text-ink-muted mt-1">
              Aprobar o calificar a un postulante no publica automáticamente los
              resultados. Seleccione qué expedientes serán visibles y publique únicamente
              cuando corresponda.
            </p>
          </div>

          <label className="text-xs space-y-1 block">
            <span className="font-semibold text-navy-deep block">
              Resumen o resolución oficial de resultados
            </span>
            <textarea
              rows={3}
              value={resultsSummary}
              onChange={(e) => setResultsSummary(e.target.value)}
              placeholder="Acta o síntesis oficial de resultados de la convocatoria..."
              className="w-full px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
            />
          </label>

          <div className="space-y-2 text-xs">
            <div className="font-semibold text-navy-deep">
              Expedientes evaluados ({applications.length})
            </div>
            {applications.map((app) => {
              const checked = visibleAppIds.includes(app.applicationId);
              return (
                <label
                  key={app.applicationId}
                  className="flex items-center justify-between gap-3 p-3 border border-hairline bg-canvas rounded-sm"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setVisibleAppIds((prev) =>
                          checked
                            ? prev.filter((id) => id !== app.applicationId)
                            : [...prev, app.applicationId],
                        )
                      }
                    />
                    <span className="font-medium text-navy-deep">
                      {app.applicantName}
                    </span>
                    <span className="text-ink-muted">
                      · Dictamen: {app.evaluationDecision || app.status} · Puntaje:{' '}
                      {app.evaluationTotal ?? '—'}
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-ink-muted">
                    {checked ? 'Visible al publicar' : 'Oculto'}
                  </span>
                </label>
              );
            })}
          </div>

          {canPublishResults && (
            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="button"
                disabled={publishingResults}
                onClick={() => void handlePublishResults(true)}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep cursor-pointer disabled:opacity-60"
              >
                {resultsPublished
                  ? 'Actualizar publicación de resultados'
                  : 'Publicar resultados seleccionados'}
              </button>
              {resultsPublished && (
                <button
                  type="button"
                  disabled={publishingResults}
                  onClick={() => void handlePublishResults(false)}
                  className="min-h-[40px] px-4 py-2 text-xs font-semibold border border-hairline bg-canvas text-red-800 rounded-sm cursor-pointer"
                >
                  Retirar publicación de resultados
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* 7. PUBLICACIÓN */}
      {activeTab === 'publication' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-5">
          <div className="bg-canvas border border-hairline p-3.5 rounded-sm text-xs text-ink-muted">
            <strong className="text-navy-deep">Control independiente:</strong> El estado de
            publicación de la convocatoria es independiente de la aprobación individual de
            postulantes y de la publicación final de resultados.
          </div>

          <label className="text-xs space-y-1 block max-w-md">
            <span className="font-semibold text-navy-deep block">
              Estado de ciclo de vida de la convocatoria
            </span>
            <select
              value={draft.status}
              onChange={(e) =>
                setDraft({ ...draft, status: e.target.value as CallLifecycleStatus })
              }
              className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas text-sm"
            >
              <option value="created">Creada (sin publicar)</option>
              <option value="configured">Configurada (pendiente de habilitar)</option>
              <option value="enabled">Habilitada (uso restringido)</option>
              <option value="published">Publicada en secciones de destino</option>
              <option value="closed">Cerrada (recepción finalizada)</option>
              <option value="archived">Archivada</option>
            </select>
          </label>

          <TargetLocationPicker
            locations={draft.locations || []}
            allowedAccountCategories={draft.allowedAccountCategories || []}
            onChangeLocations={(next) => setDraft({ ...draft, locations: next })}
            onChangeCategories={(next) =>
              setDraft({ ...draft, allowedAccountCategories: next })
            }
          />
        </div>
      )}

      {/* 8. PERMISOS */}
      {activeTab === 'permissions' && (
        <div className="bg-surface border border-hairline rounded-sm p-5 space-y-4 text-xs">
          <p className="text-ink-muted">
            Defina qué categorías u operadores administrativos pueden evaluar postulaciones y
            publicar resultados en esta convocatoria.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="border border-hairline bg-canvas p-3.5 rounded-sm space-y-2">
              <div className="font-semibold text-navy-deep">
                Categorías autorizadas para evaluar postulaciones
              </div>
              {ADMIN_CATEGORIES.map((cat) => {
                const checked =
                  draft.permissions?.allowEvaluatorCategories?.includes(cat.value) || false;
                return (
                  <label key={cat.value} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const curr = draft.permissions?.allowEvaluatorCategories || [];
                        const next = checked
                          ? curr.filter((x) => x !== cat.value)
                          : [...curr, cat.value];
                        setDraft({
                          ...draft,
                          permissions: {
                            ...draft.permissions!,
                            allowEvaluatorCategories: next,
                          },
                        });
                      }}
                    />
                    <span>{cat.label}</span>
                  </label>
                );
              })}
            </div>

            <div className="border border-hairline bg-canvas p-3.5 rounded-sm space-y-2">
              <div className="font-semibold text-navy-deep">
                Categorías autorizadas para publicar resultados
              </div>
              {ADMIN_CATEGORIES.map((cat) => {
                const checked =
                  draft.permissions?.allowResultPublisherCategories?.includes(
                    cat.value,
                  ) || false;
                return (
                  <label key={cat.value} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => {
                        const curr =
                          draft.permissions?.allowResultPublisherCategories || [];
                        const next = checked
                          ? curr.filter((x) => x !== cat.value)
                          : [...curr, cat.value];
                        setDraft({
                          ...draft,
                          permissions: {
                            ...draft.permissions!,
                            allowResultPublisherCategories: next,
                          },
                        });
                      }}
                    />
                    <span>{cat.label}</span>
                  </label>
                );
              })}
            </div>
          </div>

          {admins.length > 0 && (
            <div className="border border-hairline bg-canvas p-3.5 rounded-sm space-y-2">
              <div className="font-semibold text-navy-deep">
                Evaluadores específicos asignados a esta convocatoria
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {admins.map((adm) => {
                  const checked =
                    draft.permissions?.allowEvaluatorAdminUids?.includes(adm.uid) ||
                    false;
                  return (
                    <label key={adm.uid} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => {
                          const curr = draft.permissions?.allowEvaluatorAdminUids || [];
                          const next = checked
                            ? curr.filter((u) => u !== adm.uid)
                            : [...curr, adm.uid];
                          setDraft({
                            ...draft,
                            permissions: {
                              ...draft.permissions!,
                              allowEvaluatorAdminUids: next,
                            },
                          });
                        }}
                      />
                      <span>
                        {adm.operatorName || adm.displayName} ({adm.email})
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
