import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Info, Save, X } from 'lucide-react';
import { INSTITUTIONAL_MEMBER_SECTIONS } from '../../../../lib/documentLabels';
import { saveInstitutionalStatusDefinition } from '../../../../lib/firebase/services/statusesService';
import {
  ACCOUNT_CATEGORY_LABELS_ES,
  STATUS_ASSIGNMENT_MODE_LABELS,
  STATUS_AUTO_EVENT_LABELS,
  STATUS_CATEGORY_LABELS,
  STATUS_REVERSAL_RULE_LABELS,
  getDefaultAccessConditions,
  isValidStatusCode,
  normalizeStatusCode,
} from '../../../../lib/statusRules';
import type {
  AccountCategory,
  ApplicationType,
  DocumentServiceRecord,
  InstitutionalMemberSectionKey,
  InstitutionalStatusAccessConditions,
  InstitutionalStatusAssignmentMode,
  InstitutionalStatusAutoEventType,
  InstitutionalStatusAutoReversalRule,
  InstitutionalStatusAutomaticRule,
  InstitutionalStatusRecord,
  InstitutionalStatusValidityMode,
} from '../../../../types/portal';

interface CreateStatusFormProps {
  editingStatus: InstitutionalStatusRecord | null;
  allStatuses: InstitutionalStatusRecord[];
  docServices: DocumentServiceRecord[];
  actorUid: string;
  actorEmail: string;
  operatorName: string;
  onSaved: (message: string) => Promise<void>;
  onCancel?: () => void;
}

const APPLICATION_TYPE_OPTIONS: Array<{ value: ApplicationType | ''; label: string }> = [
  { value: '', label: 'Cualquier tipo de solicitud aprobada' },
  { value: 'citizenship', label: 'Ciudadanía' },
  { value: 'documentation', label: 'Documentación oficial' },
  { value: 'nobility', label: 'Nobleza' },
  { value: 'clergy', label: 'Clero y religión' },
  { value: 'ducanes_forces', label: 'Fuerzas Ducanes' },
  { value: 'call_submission', label: 'Convocatoria' },
  { value: 'identity_correction', label: 'Corrección de identidad' },
  { value: 'general', label: 'Trámite general' },
];

function createDefaultAutoRule(): InstitutionalStatusAutomaticRule {
  return {
    enabled: false,
    eventType: 'document_issued',
    serviceId: '',
    serviceName: '',
    applicationType: '',
    preventDuplicates: true,
    onEventReversed: 'keep_history_and_revoke',
  };
}

export function CreateStatusForm({
  editingStatus,
  allStatuses,
  docServices,
  actorUid,
  actorEmail,
  operatorName,
  onSaved,
  onCancel,
}: CreateStatusFormProps) {
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] =
    useState<InstitutionalStatusRecord['category']>('citizenship');
  const [description, setDescription] = useState('');
  const [isActive, setIsActive] = useState(true);
  const [validityMode, setValidityMode] =
    useState<InstitutionalStatusValidityMode>('indefinite');
  const [defaultValidityDays, setDefaultValidityDays] = useState(365);
  const [displayPriority, setDisplayPriority] = useState(10);
  const [requiresPublicVerification, setRequiresPublicVerification] = useState(false);
  const [technicalNotes, setTechnicalNotes] = useState('');

  // Bloque 2: Espacios Mi Espacio
  const [grantsSections, setGrantsSections] = useState<InstitutionalMemberSectionKey[]>([]);
  const [grantsCitizenTier, setGrantsCitizenTier] = useState(false);

  // Bloque 3: Condiciones de acceso
  const [accessConditions, setAccessConditions] =
    useState<InstitutionalStatusAccessConditions>(getDefaultAccessConditions());

  // Bloque 4: Modo de asignación
  const [assignmentMode, setAssignmentMode] =
    useState<InstitutionalStatusAssignmentMode>('manual');

  // Bloque 5: Reglas automáticas
  const [automaticRule, setAutomaticRule] = useState<InstitutionalStatusAutomaticRule>(
    createDefaultAutoRule(),
  );

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    setFormError(null);
    if (!editingStatus) {
      setCode('');
      setName('');
      setCategory('citizenship');
      setDescription('');
      setIsActive(true);
      setValidityMode('indefinite');
      setDefaultValidityDays(365);
      setDisplayPriority(10);
      setRequiresPublicVerification(false);
      setTechnicalNotes('');
      setGrantsSections([]);
      setGrantsCitizenTier(false);
      setAccessConditions(getDefaultAccessConditions());
      setAssignmentMode('manual');
      setAutomaticRule(createDefaultAutoRule());
      return;
    }

    setCode(editingStatus.code || '');
    setName(editingStatus.name || '');
    setCategory(editingStatus.category || 'citizenship');
    setDescription(editingStatus.description || '');
    setIsActive(editingStatus.isActive !== false);
    setValidityMode(editingStatus.validityMode || 'indefinite');
    setDefaultValidityDays(
      editingStatus.defaultValidityDays && editingStatus.defaultValidityDays > 0
        ? editingStatus.defaultValidityDays
        : 365,
    );
    setDisplayPriority(editingStatus.additionalConfig?.displayPriority ?? 10);
    setRequiresPublicVerification(
      Boolean(editingStatus.additionalConfig?.requiresPublicVerification),
    );
    setTechnicalNotes(editingStatus.additionalConfig?.technicalNotes || '');

    const derivedSections =
      Array.isArray(editingStatus.grantsInstitutionalSections) &&
      editingStatus.grantsInstitutionalSections.length > 0
        ? editingStatus.grantsInstitutionalSections
        : (editingStatus.grantsMemberDocTiers || [])
            .map((t) => (t === 'clergy' ? 'religious' : t))
            .filter(
              (t): t is InstitutionalMemberSectionKey => t !== 'citizen',
            );
    setGrantsSections(Array.from(new Set(derivedSections)));
    setGrantsCitizenTier(
      Boolean(editingStatus.grantsMemberDocTiers?.includes('citizen')),
    );

    setAccessConditions(
      editingStatus.accessConditions
        ? {
            requireVerifiedAccount:
              editingStatus.accessConditions.requireVerifiedAccount !== false,
            requireApprovedCitizenship: Boolean(
              editingStatus.accessConditions.requireApprovedCitizenship,
            ),
            allowedAccountCategories: Array.isArray(
              editingStatus.accessConditions.allowedAccountCategories,
            )
              ? editingStatus.accessConditions.allowedAccountCategories
              : [],
            requiredExistingStatusIds: Array.isArray(
              editingStatus.accessConditions.requiredExistingStatusIds,
            )
              ? editingStatus.accessConditions.requiredExistingStatusIds
              : [],
            notes: editingStatus.accessConditions.notes || '',
          }
        : getDefaultAccessConditions(),
    );

    setAssignmentMode(editingStatus.assignmentMode || 'manual');
    setAutomaticRule(
      editingStatus.automaticRule
        ? {
            enabled: Boolean(editingStatus.automaticRule.enabled),
            eventType: editingStatus.automaticRule.eventType || 'document_issued',
            serviceId: editingStatus.automaticRule.serviceId || '',
            serviceName: editingStatus.automaticRule.serviceName || '',
            applicationType: editingStatus.automaticRule.applicationType || '',
            preventDuplicates:
              editingStatus.automaticRule.preventDuplicates !== false,
            onEventReversed:
              editingStatus.automaticRule.onEventReversed ||
              'keep_history_and_revoke',
          }
        : createDefaultAutoRule(),
    );
  }, [editingStatus]);

  const normalizedPreview = normalizeStatusCode(code);
  const duplicateCodeExists = Boolean(
    normalizedPreview &&
      allStatuses.some(
        (s) =>
          s.statusId !== editingStatus?.statusId &&
          normalizeStatusCode(s.code) === normalizedPreview,
      ),
  );

  const availablePrerequisiteStatuses = allStatuses.filter(
    (s) => s.statusId !== editingStatus?.statusId,
  );
  const selectableDocServices = docServices.filter((svc) => svc.status !== 'archived');

  const toggleSection = (key: InstitutionalMemberSectionKey) => {
    setGrantsSections((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  };

  const toggleAllowedCategory = (cat: AccountCategory) => {
    setAccessConditions((prev) => ({
      ...prev,
      allowedAccountCategories: prev.allowedAccountCategories.includes(cat)
        ? prev.allowedAccountCategories.filter((c) => c !== cat)
        : [...prev.allowedAccountCategories, cat],
    }));
  };

  const toggleRequiredStatus = (statusId: string) => {
    setAccessConditions((prev) => ({
      ...prev,
      requiredExistingStatusIds: prev.requiredExistingStatusIds.includes(statusId)
        ? prev.requiredExistingStatusIds.filter((id) => id !== statusId)
        : [...prev.requiredExistingStatusIds, statusId],
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!isValidStatusCode(normalizedPreview)) {
      setFormError(
        'La clave debe contener entre 2 y 40 caracteres alfanuméricos, guiones o guiones bajos (ej. DIPLOMATICO_TITULAR).',
      );
      return;
    }
    if (duplicateCodeExists) {
      setFormError(
        `Ya existe otra condición institucional registrada con la clave "${normalizedPreview}".`,
      );
      return;
    }
    if (name.trim().length < 2) {
      setFormError('El nombre oficial de la condición debe tener al menos 2 caracteres.');
      return;
    }
    if (
      validityMode === 'fixed_term' &&
      (!Number.isFinite(defaultValidityDays) || defaultValidityDays < 1)
    ) {
      setFormError('Indique una vigencia en días válida (mínimo 1 día).');
      return;
    }
    if (
      (assignmentMode === 'automatic' || assignmentMode === 'both') &&
      automaticRule.enabled &&
      automaticRule.eventType === 'document_issued' &&
      !automaticRule.serviceId
    ) {
      setFormError(
        'Seleccione el servicio documental real que disparará la asignación automática.',
      );
      return;
    }

    setSaving(true);
    try {
      const selectedSvc = docServices.find((s) => s.serviceId === automaticRule.serviceId);
      const saved = await saveInstitutionalStatusDefinition({
        existingStatus: editingStatus,
        code: normalizedPreview,
        name: name.trim(),
        category,
        description: description.trim(),
        isActive,
        validityMode,
        defaultValidityDays:
          validityMode === 'fixed_term' ? Math.floor(defaultValidityDays) : 0,
        additionalConfig: {
          displayPriority,
          requiresPublicVerification,
          technicalNotes: technicalNotes.trim(),
        },
        grantsInstitutionalSections: grantsSections,
        grantsCitizenTier,
        accessConditions,
        assignmentMode,
        automaticRule: {
          ...automaticRule,
          serviceName: selectedSvc?.name || automaticRule.serviceName || '',
        },
        actorUid,
        actorEmail,
        operatorName,
      });

      await onSaved(
        editingStatus
          ? `Condición institucional "${saved.name}" (${saved.code}) actualizada correctamente.`
          : `Condición institucional "${saved.name}" (${saved.code}) creada en el catálogo.`,
      );
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'No fue posible guardar la condición.',
      );
    } finally {
      setSaving(false);
    }
  };

  const autoModeSelected =
    assignmentMode === 'automatic' || assignmentMode === 'both';

  return (
    <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6 min-w-0">
      <div className="rounded-[4px] border border-hairline bg-surface-muted p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 min-w-0">
        <div className="min-w-0">
          <h4 className="font-serif text-xl font-semibold text-ink break-words">
            {editingStatus
              ? `Editando condición: ${editingStatus.name}`
              : 'Nueva condición o estado institucional para cuentas de usuario'}
          </h4>
          <p className="text-xs text-ink-muted mt-1 leading-relaxed">
            Configure en un formulario directo las propiedades, espacios de Mi Espacio habilitados, requisitos previos y reglas de asignación manual o automática.
          </p>
        </div>
        {editingStatus && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center justify-center gap-1.5 rounded-[4px] border border-hairline bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-canvas shrink-0 min-h-[40px]"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Cancelar edición</span>
          </button>
        )}
      </div>

      {formError && (
        <div
          role="alert"
          className="rounded-[4px] border border-danger/40 bg-surface-muted p-4 text-sm text-danger flex items-start gap-2.5 min-w-0"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span className="min-w-0 break-words">{formError}</span>
        </div>
      )}

      {/* BLOQUE 1: INFORMACIÓN GENERAL */}
      <section className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-6 space-y-5 min-w-0">
        <div className="border-b border-hairline pb-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-accent">
            Bloque 1 · Identidad y vigencia
          </p>
          <h5 className="font-serif text-lg font-semibold text-ink mt-0.5">
            Información general y configuración institucional
          </h5>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="min-w-0">
            <label
              htmlFor="status-code-input"
              className="block text-xs font-medium text-ink mb-1.5"
            >
              Clave única *
            </label>
            <input
              id="status-code-input"
              type="text"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="Ej. DIPLOMATICO_TITULAR"
              className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono uppercase text-ink focus:border-accent focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-ink-muted font-mono break-all">
              Normalizada: {normalizedPreview || '—'}
              {duplicateCodeExists ? ' · Clave duplicada' : ''}
            </p>
          </div>

          <div className="min-w-0">
            <label
              htmlFor="status-name-input"
              className="block text-xs font-medium text-ink mb-1.5"
            >
              Nombre oficial *
            </label>
            <input
              id="status-name-input"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ej. Miembro del Cuerpo Diplomático"
              className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
            />
          </div>

          <div className="min-w-0">
            <label
              htmlFor="status-category-select"
              className="block text-xs font-medium text-ink mb-1.5"
            >
              Categoría institucional *
            </label>
            <select
              id="status-category-select"
              value={category}
              onChange={(e) =>
                setCategory(e.target.value as InstitutionalStatusRecord['category'])
              }
              className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
            >
              {(
                Object.keys(STATUS_CATEGORY_LABELS) as Array<
                  InstitutionalStatusRecord['category']
                >
              ).map((catKey) => (
                <option key={catKey} value={catKey}>
                  {STATUS_CATEGORY_LABELS[catKey]}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3 min-w-0">
            <label
              htmlFor="status-desc-input"
              className="block text-xs font-medium text-ink mb-1.5"
            >
              Descripción institucional
            </label>
            <textarea
              id="status-desc-input"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Explique qué acredita esta condición en el historial de la cuenta y bajo qué normativa aplica."
              className="w-full rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2 border-t border-hairline">
          <div className="min-w-0">
            <label
              htmlFor="status-validity-mode"
              className="block text-xs font-medium text-ink mb-1.5"
            >
              Régimen de vigencia
            </label>
            <select
              id="status-validity-mode"
              value={validityMode}
              onChange={(e) =>
                setValidityMode(e.target.value as InstitutionalStatusValidityMode)
              }
              className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm text-ink"
            >
              <option value="indefinite">Indefinida hasta retiro</option>
              <option value="fixed_term">Plazo fijo en días</option>
            </select>
          </div>

          {validityMode === 'fixed_term' && (
            <div className="min-w-0">
              <label
                htmlFor="status-validity-days"
                className="block text-xs font-medium text-ink mb-1.5"
              >
                Duración predeterminada (días) *
              </label>
              <input
                id="status-validity-days"
                type="number"
                min={1}
                max={36500}
                required
                value={defaultValidityDays}
                onChange={(e) => setDefaultValidityDays(Number(e.target.value) || 1)}
                className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono tabular-nums text-ink"
              />
            </div>
          )}

          <div className="min-w-0">
            <label
              htmlFor="status-priority-input"
              className="block text-xs font-medium text-ink mb-1.5"
            >
              Prioridad de presentación
            </label>
            <input
              id="status-priority-input"
              type="number"
              min={0}
              max={999}
              value={displayPriority}
              onChange={(e) => setDisplayPriority(Number(e.target.value) || 0)}
              className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm font-mono tabular-nums text-ink"
            />
          </div>

          <div className="flex flex-col justify-end gap-2 min-w-0">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-ink cursor-pointer min-h-[28px]">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
              />
              <span>Condición activa en catálogo</span>
            </label>
            <label className="inline-flex items-center gap-2 text-xs text-ink-muted cursor-pointer min-h-[28px]">
              <input
                type="checkbox"
                checked={requiresPublicVerification}
                onChange={(e) => setRequiresPublicVerification(e.target.checked)}
              />
              <span>Vinculable a verificación documental</span>
            </label>
          </div>

          <div className="sm:col-span-2 lg:col-span-4 min-w-0">
            <label
              htmlFor="status-tech-notes"
              className="block text-xs font-medium text-ink mb-1.5"
            >
              Notas técnicas internas (opcional)
            </label>
            <input
              id="status-tech-notes"
              type="text"
              value={technicalNotes}
              onChange={(e) => setTechnicalNotes(e.target.value)}
              placeholder="Referencia de reglamento, decreto o criterio de auditoría interna"
              className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm text-ink"
            />
          </div>
        </div>
      </section>

      {/* BLOQUE 2: ESPACIOS DE MI ESPACIO */}
      <section className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-6 space-y-4 min-w-0">
        <div className="border-b border-hairline pb-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-accent">
            Bloque 2 · Alcance en Mi Espacio
          </p>
          <h5 className="font-serif text-lg font-semibold text-ink mt-0.5">
            Espacios institucionales habilitados para la cuenta
          </h5>
          <p className="text-xs text-ink-muted mt-1">
            Si un usuario acumula varias condiciones vigentes, sus espacios disponibles en Mi Espacio se combinan mediante unión lógica (OR).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {INSTITUTIONAL_MEMBER_SECTIONS.map((sec) => {
            const checked = grantsSections.includes(sec.key);
            return (
              <label
                key={sec.key}
                className={`rounded-[4px] border p-3.5 flex items-start gap-2.5 cursor-pointer transition-colors min-w-0 ${
                  checked
                    ? 'border-accent bg-accent-soft/35 text-ink'
                    : 'border-hairline bg-canvas text-ink hover:bg-surface-muted'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleSection(sec.key)}
                  className="mt-0.5 shrink-0"
                />
                <span className="min-w-0">
                  <span className="block text-xs font-semibold">{sec.label}</span>
                  <span className="block text-[11px] text-ink-muted mt-0.5 leading-snug break-words">
                    {sec.description}
                  </span>
                </span>
              </label>
            );
          })}
        </div>

        <div className="pt-2 border-t border-hairline">
          <label className="inline-flex items-start gap-2.5 text-xs text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={grantsCitizenTier}
              onChange={(e) => setGrantsCitizenTier(e.target.checked)}
              className="mt-0.5 shrink-0"
            />
            <span>
              <strong className="font-medium">
                Habilitar nivel documental ciudadano en Mis Documentos
              </strong>
              <span className="block text-[11px] text-ink-muted mt-0.5">
                Permite al titular acceder a servicios y documentos clasificados en el nivel ciudadano dentro de Mis Documentos.
              </span>
            </span>
          </label>
        </div>
      </section>

      {/* BLOQUE 3: CONDICIONES DE ACCESO Y REQUISITOS */}
      <section className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-6 space-y-4 min-w-0">
        <div className="border-b border-hairline pb-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-accent">
            Bloque 3 · Elegibilidad previa
          </p>
          <h5 className="font-serif text-lg font-semibold text-ink mt-0.5">
            Condiciones de acceso y requisitos previos de la cuenta
          </h5>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="rounded-[4px] border border-hairline bg-canvas p-3.5 flex items-start gap-2.5 cursor-pointer text-xs">
            <input
              type="checkbox"
              checked={accessConditions.requireVerifiedAccount}
              onChange={(e) =>
                setAccessConditions((prev) => ({
                  ...prev,
                  requireVerifiedAccount: e.target.checked,
                }))
              }
              className="mt-0.5 shrink-0"
            />
            <span>
              <strong className="block text-ink">Requiere cuenta verificada</strong>
              <span className="block text-ink-muted mt-0.5">
                Exige cuenta de usuario con registro válido (no cuentas suspendidas o sin validar).
              </span>
            </span>
          </label>

          <label className="rounded-[4px] border border-hairline bg-canvas p-3.5 flex items-start gap-2.5 cursor-pointer text-xs">
            <input
              type="checkbox"
              checked={accessConditions.requireApprovedCitizenship}
              onChange={(e) =>
                setAccessConditions((prev) => ({
                  ...prev,
                  requireApprovedCitizenship: e.target.checked,
                }))
              }
              className="mt-0.5 shrink-0"
            />
            <span>
              <strong className="block text-ink">
                Requiere ciudadanía aprobada vigente
              </strong>
              <span className="block text-ink-muted mt-0.5">
                Solo podrá otorgarse a cuentas que ya cuenten con ciudadanía aprobada en el Registro.
              </span>
            </span>
          </label>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-ink">
            Categorías de cuenta permitidas (deje sin marcar para admitir cualquier categoría):
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {(Object.keys(ACCOUNT_CATEGORY_LABELS_ES) as AccountCategory[]).map(
              (cat) => (
                <label
                  key={cat}
                  className="inline-flex items-center gap-2 rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-xs text-ink cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={accessConditions.allowedAccountCategories.includes(cat)}
                    onChange={() => toggleAllowedCategory(cat)}
                  />
                  <span className="truncate">{ACCOUNT_CATEGORY_LABELS_ES[cat]}</span>
                </label>
              ),
            )}
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-ink">
            Condiciones institucionales previas requeridas (opcional):
          </p>
          {availablePrerequisiteStatuses.length === 0 ? (
            <p className="text-xs text-ink-muted">
              No hay otras condiciones en el catálogo para seleccionar como requisito previo.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {availablePrerequisiteStatuses.map((st) => (
                <label
                  key={st.statusId}
                  className="inline-flex items-center gap-2 rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-xs text-ink cursor-pointer min-w-0"
                >
                  <input
                    type="checkbox"
                    checked={accessConditions.requiredExistingStatusIds.includes(
                      st.statusId,
                    )}
                    onChange={() => toggleRequiredStatus(st.statusId)}
                  />
                  <span className="min-w-0 truncate">
                    {st.name}{' '}
                    <span className="font-mono text-[10px] text-ink-muted">
                      ({st.code})
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>

        <div>
          <label
            htmlFor="status-access-notes"
            className="block text-xs font-medium text-ink mb-1.5"
          >
            Observaciones sobre condiciones de acceso
          </label>
          <input
            id="status-access-notes"
            type="text"
            value={accessConditions.notes}
            onChange={(e) =>
              setAccessConditions((prev) => ({ ...prev, notes: e.target.value }))
            }
            placeholder="Aclaraciones para operadores que evalúan el otorgamiento"
            className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm text-ink"
          />
        </div>
      </section>

      {/* BLOQUE 4: MODO DE ASIGNACIÓN */}
      <section className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-6 space-y-4 min-w-0">
        <div className="border-b border-hairline pb-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-accent">
            Bloque 4 · Vía de otorgamiento
          </p>
          <h5 className="font-serif text-lg font-semibold text-ink mt-0.5">
            Modo de asignación permitido
          </h5>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {(['manual', 'automatic', 'both'] as InstitutionalStatusAssignmentMode[]).map(
            (mode) => {
              const active = assignmentMode === mode;
              return (
                <label
                  key={mode}
                  className={`rounded-[4px] border p-3.5 flex items-start gap-2.5 cursor-pointer min-w-0 ${
                    active
                      ? 'border-accent bg-accent-soft/35 text-ink'
                      : 'border-hairline bg-canvas text-ink hover:bg-surface-muted'
                  }`}
                >
                  <input
                    type="radio"
                    name="assignmentMode"
                    value={mode}
                    checked={active}
                    onChange={() => setAssignmentMode(mode)}
                    className="mt-0.5 shrink-0"
                  />
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold">
                      {STATUS_ASSIGNMENT_MODE_LABELS[mode]}
                    </span>
                    <span className="block text-[11px] text-ink-muted mt-0.5">
                      {mode === 'manual' &&
                        'Solo mediante otorgamiento explícito en Registro de cuentas.'}
                      {mode === 'automatic' &&
                        'Solo por eventos oficiales completados (documentos o resoluciones).'}
                      {mode === 'both' &&
                        'Admite disparo automático por eventos y otorgamiento manual administrativo.'}
                    </span>
                  </span>
                </label>
              );
            },
          )}
        </div>
      </section>

      {/* BLOQUE 5: REGLAS AUTOMÁTICAS */}
      <section className="rounded-[4px] border border-hairline bg-surface p-4 sm:p-6 space-y-4 min-w-0">
        <div className="border-b border-hairline pb-3">
          <p className="font-mono text-[11px] uppercase tracking-wider text-accent">
            Bloque 5 · Integración con documentos y resoluciones
          </p>
          <h5 className="font-serif text-lg font-semibold text-ink mt-0.5">
            Reglas de asignación automática
          </h5>
        </div>

        {!autoModeSelected ? (
          <div className="rounded-[4px] border border-hairline bg-surface-muted p-4 text-xs text-ink-muted flex items-start gap-2.5">
            <Info className="h-4 w-4 shrink-0 mt-0.5 text-accent" aria-hidden="true" />
            <span>
              El modo seleccionado es <strong>Manual</strong>. Seleccione{' '}
              <strong>Automática</strong> o <strong>Manual y automática</strong> en el Bloque 4 para vincular esta condición a emisiones documentales concluidas o aprobaciones de trámites.
            </span>
          </div>
        ) : (
          <div className="space-y-4">
            <label className="inline-flex items-center gap-2.5 text-xs font-semibold text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={automaticRule.enabled}
                onChange={(e) =>
                  setAutomaticRule((prev) => ({ ...prev, enabled: e.target.checked }))
                }
              />
              <span>Habilitar evaluación y disparo automático ante eventos oficiales</span>
            </label>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="min-w-0">
                <label
                  htmlFor="auto-event-type"
                  className="block text-xs font-medium text-ink mb-1.5"
                >
                  Evento disparador oficial
                </label>
                <select
                  id="auto-event-type"
                  value={automaticRule.eventType}
                  onChange={(e) =>
                    setAutomaticRule((prev) => ({
                      ...prev,
                      eventType: e.target.value as InstitutionalStatusAutoEventType,
                    }))
                  }
                  className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm text-ink"
                >
                  {(
                    Object.keys(STATUS_AUTO_EVENT_LABELS) as InstitutionalStatusAutoEventType[]
                  ).map((evKey) => (
                    <option key={evKey} value={evKey}>
                      {STATUS_AUTO_EVENT_LABELS[evKey]}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-ink-muted">
                  Nunca se dispara por borradores internos ni por visualización de páginas.
                </p>
              </div>

              {automaticRule.eventType === 'document_issued' && (
                <div className="min-w-0">
                  <label
                    htmlFor="auto-service-select"
                    className="block text-xs font-medium text-ink mb-1.5"
                  >
                    Servicio documental oficial vinculado *
                  </label>
                  <select
                    id="auto-service-select"
                    value={automaticRule.serviceId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      const found = docServices.find((s) => s.serviceId === nextId);
                      setAutomaticRule((prev) => ({
                        ...prev,
                        serviceId: nextId,
                        serviceName: found?.name || '',
                      }));
                    }}
                    className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm text-ink"
                  >
                    <option value="">-- Seleccione servicio de Documentación --</option>
                    {selectableDocServices.map((svc) => (
                      <option key={svc.serviceId} value={svc.serviceId}>
                        {svc.name} ({svc.code}) · {svc.status}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {automaticRule.eventType === 'application_approved' && (
                <div className="min-w-0">
                  <label
                    htmlFor="auto-app-type"
                    className="block text-xs font-medium text-ink mb-1.5"
                  >
                    Filtro por tipo de solicitud aprobada
                  </label>
                  <select
                    id="auto-app-type"
                    value={automaticRule.applicationType}
                    onChange={(e) =>
                      setAutomaticRule((prev) => ({
                        ...prev,
                        applicationType: e.target.value as ApplicationType | '',
                      }))
                    }
                    className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm text-ink"
                  >
                    {APPLICATION_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value || 'all'} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="md:col-span-2 min-w-0">
                <label
                  htmlFor="auto-reversal-rule"
                  className="block text-xs font-medium text-ink mb-1.5"
                >
                  Comportamiento si el documento origen es anulado o revocado
                </label>
                <select
                  id="auto-reversal-rule"
                  value={automaticRule.onEventReversed}
                  onChange={(e) =>
                    setAutomaticRule((prev) => ({
                      ...prev,
                      onEventReversed: e.target
                        .value as InstitutionalStatusAutoReversalRule,
                    }))
                  }
                  className="w-full min-h-[42px] rounded-[4px] border border-hairline bg-canvas px-3 py-2 text-sm text-ink"
                >
                  {(
                    Object.keys(
                      STATUS_REVERSAL_RULE_LABELS,
                    ) as InstitutionalStatusAutoReversalRule[]
                  ).map((revKey) => (
                    <option key={revKey} value={revKey}>
                      {STATUS_REVERSAL_RULE_LABELS[revKey]}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={automaticRule.preventDuplicates}
                onChange={(e) =>
                  setAutomaticRule((prev) => ({
                    ...prev,
                    preventDuplicates: e.target.checked,
                  }))
                }
              />
              <span>
                Evitar duplicados automáticos si la cuenta ya mantiene vigente esta condición o proviene del mismo documento/solicitud
              </span>
            </label>
          </div>
        )}
      </section>

      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-hairline">
        <p className="text-xs text-ink-muted flex items-center gap-1.5">
          <CheckCircle2 className="h-3.5 w-3.5 text-green shrink-0" aria-hidden="true" />
          <span>
            Todas las modificaciones quedan asentadas en el historial de definición y bitácora.
          </span>
        </p>
        <div className="flex flex-wrap items-center justify-end gap-2">
          {editingStatus && onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[42px] rounded-[4px] border border-hairline bg-surface px-4 py-2 text-xs font-medium text-ink hover:bg-surface-muted"
            >
              Cancelar
            </button>
          )}
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center justify-center gap-2 min-h-[42px] rounded-[4px] bg-accent px-5 py-2 text-xs font-medium text-accent-ink hover:bg-accent-hover disabled:opacity-60"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {saving
                ? 'Validando y guardando...'
                : editingStatus
                  ? 'Guardar cambios de condición'
                  : 'Crear condición/estado'}
            </span>
          </button>
        </div>
      </div>
    </form>
  );
}
