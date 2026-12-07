import React, { useEffect, useState } from 'react';
import { AlertTriangle, Lock } from 'lucide-react';
import { RESOURCE_STATUS_LABELS } from '../../../../lib/firebase/services/centroFirmasService';
import type { IssuingActorRecord, IssuingActorType } from '../../../../types/portal';

export type ActorFormStatus = 'active' | 'disabled' | 'suspended' | 'revoked' | 'archived';

interface ActorFormModalProps {
  isOpen: boolean;
  editingActor?: IssuingActorRecord | null;
  actors: IssuingActorRecord[];
  saving: boolean;
  onClose: () => void;
  onSave: (payload: {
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
  }) => Promise<void>;
}

export function ActorFormModal({
  isOpen,
  editingActor,
  actors,
  saving,
  onClose,
  onSave,
}: ActorFormModalProps) {
  const isEditing = Boolean(editingActor);

  const [actorType, setActorType] = useState<IssuingActorType>('authority');
  const [customActorId, setCustomActorId] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [officialTitle, setOfficialTitle] = useState('');
  const [holderName, setHolderName] = useState('');
  const [parentEntityId, setParentEntityId] = useState('');
  const [description, setDescription] = useState('');
  const [complementaryInfo, setComplementaryInfo] = useState('');
  const [status, setStatus] = useState<ActorFormStatus>('active');
  const [note, setNote] = useState('');
  const [confirmRelationChange, setConfirmRelationChange] = useState(false);
  const [relationChangeReason, setRelationChangeReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLocalError(null);
    setConfirmRelationChange(false);
    setRelationChangeReason('');
    if (editingActor) {
      setActorType(editingActor.actorType);
      setCustomActorId(editingActor.actorId);
      setCode(editingActor.code);
      setName(editingActor.name);
      setOfficialTitle(editingActor.officialTitle || '');
      setHolderName(editingActor.holderName || '');
      setParentEntityId(editingActor.parentEntityId || '');
      setDescription(editingActor.description || '');
      setComplementaryInfo(editingActor.complementaryInfo || '');
      setStatus(editingActor.status);
      setNote('');
    } else {
      setActorType('authority');
      setCustomActorId('');
      setCode('');
      setName('');
      setOfficialTitle('');
      setHolderName('');
      setParentEntityId('');
      setDescription('');
      setComplementaryInfo('');
      setStatus('active');
      setNote('');
    }
  }, [isOpen, editingActor]);

  if (!isOpen) return null;

  const isRevokedLocked = Boolean(editingActor && editingActor.status === 'revoked');
  const relationChanged = Boolean(
    editingActor && parentEntityId !== (editingActor.parentEntityId || ''),
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!isEditing && customActorId.trim()) {
      if (!/^[A-Za-z0-9_-]{4,64}$/.test(customActorId.trim())) {
        setLocalError(
          'El identificador único personalizado debe tener entre 4 y 64 caracteres (solo letras, números, guion y guion bajo).',
        );
        return;
      }
    }
    if (!code.trim() || code.trim().length < 2) {
      setLocalError('Indique un código institucional de al menos 2 caracteres.');
      return;
    }
    if (!name.trim() || name.trim().length < 2) {
      setLocalError('Indique el nombre visible oficial del emisor.');
      return;
    }
    if (isRevokedLocked && status === 'active') {
      setLocalError(
        'Un emisor revocado no puede reactivarse directamente. Conserve el estado revocado o registre un nuevo emisor.',
      );
      return;
    }
    if (relationChanged) {
      if (!confirmRelationChange) {
        setLocalError(
          'Debe confirmar expresamente la modificación de relación jerárquica antes de guardar.',
        );
        return;
      }
      if (relationChangeReason.trim().length < 5) {
        setLocalError(
          'Indique la justificación administrativa del cambio de relación (mínimo 5 caracteres).',
        );
        return;
      }
    }

    await onSave({
      actorId: editingActor?.actorId,
      customActorId: !isEditing ? customActorId.trim() : undefined,
      actorType,
      code: code.trim(),
      name: name.trim(),
      officialTitle: actorType === 'authority' ? officialTitle.trim() : '',
      holderName: actorType === 'authority' ? holderName.trim() : '',
      parentEntityId,
      description: description.trim(),
      complementaryInfo: complementaryInfo.trim(),
      status,
      note: note.trim(),
      confirmRelationChange,
      relationChangeReason: relationChangeReason.trim(),
    });
  };

  return (
    <div className="fixed inset-0 z-50 bg-navy-deep/60 flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-surface border border-hairline rounded-sm max-w-2xl w-full p-5 sm:p-6 space-y-5 my-8">
        <div className="flex items-start justify-between gap-4 border-b border-hairline pb-3">
          <div>
            <div className="text-[11px] uppercase tracking-[0.12em] text-gold-dark font-semibold">
              {isEditing
                ? 'Actualización de emisor registrado'
                : 'Crear nuevo emisor · Centro de Firmas y Sellos'}
            </div>
            <h3 className="font-serif text-lg text-navy-deep">
              {isEditing ? `Configurar datos: ${editingActor?.name}` : 'Crear nuevo emisor'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-xs font-semibold text-ink-muted hover:text-navy-deep px-2 py-1 cursor-pointer"
          >
            Cerrar
          </button>
        </div>

        {localError && (
          <div className="bg-red-50 border border-red-300 text-red-900 text-xs px-3 py-2 rounded-sm flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{localError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-navy-deep block">Tipo de emisor *</span>
              <select
                value={actorType}
                onChange={(e) => setActorType(e.target.value as IssuingActorType)}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              >
                <option value="authority">Autoridad emisora (cargo / titular)</option>
                <option value="entity">Entidad emisora (órgano / dirección)</option>
                <option value="institution">Institución emisora (cuerpo / poder)</option>
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-navy-deep block">
                Código institucional único *
              </span>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder="Ej. CANCILLERIA, RECT-GRAL"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas font-mono"
              />
            </label>
          </div>

          {/* Identificador único inmutable */}
          {isEditing ? (
            <div className="bg-canvas border border-hairline rounded-sm px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="inline-flex items-center gap-1.5 text-ink-muted">
                <Lock className="w-3.5 h-3.5 text-gold-dark" />
                <span>Identificador único inmutable (actorId):</span>
              </div>
              <span className="font-mono font-semibold text-navy-deep">
                {editingActor?.actorId}
              </span>
            </div>
          ) : (
            <label className="space-y-1 text-xs block">
              <span className="font-semibold text-navy-deep block">
                Identificador único (actorId, opcional — inmutable una vez registrado)
              </span>
              <input
                type="text"
                value={customActorId}
                onChange={(e) => setCustomActorId(e.target.value)}
                placeholder="Dejar vacío para generación automática (ej. act_cancilleria_2026)"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas font-mono"
              />
            </label>
          )}

          <label className="space-y-1 text-xs block">
            <span className="font-semibold text-navy-deep block">
              {actorType === 'authority'
                ? 'Nombre visible de la autoridad *'
                : actorType === 'entity'
                  ? 'Nombre visible de la entidad *'
                  : 'Nombre visible de la institución *'}
            </span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                actorType === 'authority'
                  ? 'Ej. Canciller General / Secretaría Rectoral'
                  : 'Ej. Dirección General de Registro y Certificación'
              }
              className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
            />
          </label>

          {/* Campos adaptativos por tipo de emisor */}
          {actorType === 'authority' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-canvas/70 border border-hairline rounded-sm p-3.5">
              <label className="space-y-1 text-xs">
                <span className="font-semibold text-navy-deep block">
                  Cargo oficial / investidura
                </span>
                <input
                  type="text"
                  value={officialTitle}
                  onChange={(e) => setOfficialTitle(e.target.value)}
                  placeholder="Ej. Rector General / Canciller"
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-white"
                />
              </label>

              <label className="space-y-1 text-xs">
                <span className="font-semibold text-navy-deep block">
                  Titular visible actual (opcional)
                </span>
                <input
                  type="text"
                  value={holderName}
                  onChange={(e) => setHolderName(e.target.value)}
                  placeholder="Nombre de la persona que ejerce el cargo"
                  className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-white"
                />
              </label>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <label className="space-y-1 text-xs">
              <span className="font-semibold text-navy-deep block">
                {actorType === 'authority'
                  ? 'Entidad o institución de adscripción (opcional)'
                  : 'Institución o entidad superior (opcional)'}
              </span>
              <select
                value={parentEntityId}
                onChange={(e) => setParentEntityId(e.target.value)}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              >
                <option value="">Ninguna (emisor autónomo)</option>
                {actors
                  .filter(
                    (a) =>
                      a.actorId !== editingActor?.actorId &&
                      a.actorType !== 'authority' &&
                      a.status !== 'archived',
                  )
                  .map((a) => (
                    <option key={a.actorId} value={a.actorId}>
                      {a.name} ({a.code})
                    </option>
                  ))}
              </select>
            </label>

            <label className="space-y-1 text-xs">
              <span className="font-semibold text-navy-deep block">Estado operativo</span>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ActorFormStatus)}
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              >
                <option value="active" disabled={isRevokedLocked}>
                  Activo (habilitado para emitir)
                </option>
                <option value="disabled">Deshabilitado (no seleccionable temporalmente)</option>
                <option value="suspended">Suspendido (bloqueo operativo preventivo)</option>
                <option value="revoked">Revocado (inhabilitación definitiva)</option>
                <option value="archived">Archivado (histórico de solo consulta)</option>
              </select>
              {isRevokedLocked && (
                <span className="text-[11px] text-red-800 block pt-0.5">
                  Estado actual: {RESOURCE_STATUS_LABELS[editingActor!.status]}. La revocación es
                  definitiva.
                </span>
              )}
            </label>
          </div>

          {relationChanged && (
            <div className="bg-amber-50 border border-amber-300 rounded-sm p-3.5 space-y-2.5 text-xs">
              <div className="font-semibold text-amber-950">
                Protección ante cambio de relación institucional
              </div>
              <p className="text-[11px] text-amber-900">
                Estás modificando la entidad o institución superior asociada. Si existen servicios,
                documentos o recursos dependientes, la nueva relación se aplicará solo hacia adelante
                sin alterar documentos históricos congelados.
              </p>
              <label className="flex items-start gap-2 text-[11px] text-amber-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmRelationChange}
                  onChange={(e) => setConfirmRelationChange(e.target.checked)}
                  className="mt-0.5"
                />
                <span>Confirmo expresamente el cambio de relación jerárquica.</span>
              </label>
              <input
                type="text"
                required
                value={relationChangeReason}
                onChange={(e) => setRelationChangeReason(e.target.value)}
                placeholder="Justificación del cambio de relación (mínimo 5 caracteres)..."
                className="w-full min-h-[38px] px-3 py-1.5 text-xs border border-amber-300 rounded-sm bg-white"
              />
            </div>
          )}

          <label className="space-y-1 text-xs block">
            <span className="font-semibold text-navy-deep block">
              Descripción y competencia (opcional)
            </span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Competencias legales o alcance institucional del emisor."
              className="w-full px-3 py-2 border border-hairline rounded-sm bg-canvas"
            />
          </label>

          <label className="space-y-1 text-xs block">
            <span className="font-semibold text-navy-deep block">
              Información complementaria (opcional)
            </span>
            <input
              type="text"
              value={complementaryInfo}
              onChange={(e) => setComplementaryInfo(e.target.value)}
              placeholder="Ej. Jurisdicción territorial, decreto de designación o sede"
              className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
            />
          </label>

          {isEditing && (
            <label className="space-y-1 text-xs block">
              <span className="font-semibold text-navy-deep block">
                Nota de auditoría de esta modificación (opcional)
              </span>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Motivo breve de la actualización de datos"
                className="w-full min-h-[40px] px-3 py-2 border border-hairline rounded-sm bg-canvas"
              />
            </label>
          )}

          <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-hairline">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] px-4 py-2 text-xs font-semibold border border-hairline rounded-sm bg-canvas text-navy-deep cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[40px] px-5 py-2 text-xs font-semibold bg-sovereign-blue text-white rounded-sm hover:bg-navy-deep disabled:opacity-60 cursor-pointer"
            >
              {saving
                ? 'Validando y guardando...'
                : isEditing
                  ? 'Guardar cambios del emisor'
                  : 'Crear nuevo emisor'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
