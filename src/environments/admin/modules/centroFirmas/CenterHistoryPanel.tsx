import React, { useMemo, useState } from 'react';
import { BookOpen, History } from 'lucide-react';
import {
  ISSUING_CENTER_OPERATION_LABELS,
  ISSUING_CENTER_RESOURCE_LABELS,
} from '../../../../lib/firebase/services/centroFirmasService';
import type {
  DocumentaryOfficeRecord,
  IssuingActorRecord,
  IssuingCenterHistoryEntry,
  IssuingCenterOperationType,
  IssuingCenterResourceType,
} from '../../../../types/portal';

interface CenterHistoryPanelProps {
  historyEntries: IssuingCenterHistoryEntry[];
  ledger: DocumentaryOfficeRecord[];
  actors: IssuingActorRecord[];
  canViewHistory: boolean;
}

export function CenterHistoryPanel({
  historyEntries,
  ledger,
  actors,
  canViewHistory,
}: CenterHistoryPanelProps) {
  const [subView, setSubView] = useState<'center_history' | 'office_ledger'>(
    canViewHistory ? 'center_history' : 'office_ledger',
  );
  const [search, setSearch] = useState('');
  const [resourceFilter, setResourceFilter] = useState<'all' | IssuingCenterResourceType>('all');
  const [operationFilter, setOperationFilter] = useState<'all' | IssuingCenterOperationType>('all');
  const [ownerFilter, setOwnerFilter] = useState('');

  const filteredHistory = useMemo(() => {
    const q = search.trim().toLowerCase();
    return historyEntries.filter((entry) => {
      if (resourceFilter !== 'all' && entry.resourceType !== resourceFilter) return false;
      if (operationFilter !== 'all' && entry.operation !== operationFilter) return false;
      if (ownerFilter && entry.ownerActorId !== ownerFilter) return false;
      if (!q) return true;
      return `${entry.resourceLabel} ${entry.resourceId} ${entry.ownerActorName} ${entry.operatorName} ${entry.operatorEmail} ${entry.reason} ${entry.details}`
        .toLowerCase()
        .includes(q);
    });
  }, [historyEntries, search, resourceFilter, operationFilter, ownerFilter]);

  return (
    <div className="bg-surface border border-hairline rounded-sm p-5 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
        <div>
          <h3 className="font-serif text-lg text-navy-deep">
            Historial de Operaciones y Libro de Asientos
          </h3>
          <p className="text-xs text-ink-muted">
            Trazabilidad inmutable de altas, modificaciones, cambios de estado, reasignaciones
            de titularidad, bajas físicas y asientos documentales emitidos.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canViewHistory && (
            <button
              type="button"
              onClick={() => setSubView('center_history')}
              className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-sm cursor-pointer ${
                subView === 'center_history'
                  ? 'bg-sovereign-blue text-white'
                  : 'bg-canvas border border-hairline text-navy-deep'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Bitácora del Centro ({historyEntries.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => setSubView('office_ledger')}
            className={`min-h-[38px] inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-sm cursor-pointer ${
              subView === 'office_ledger'
                ? 'bg-sovereign-blue text-white'
                : 'bg-canvas border border-hairline text-navy-deep'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5" />
            Libro histórico de asientos ({ledger.length})
          </button>
        </div>
      </div>

      {subView === 'center_history' && !canViewHistory && (
        <div className="bg-amber-50 border border-amber-300 text-amber-950 text-xs px-4 py-3 rounded-sm">
          Su cuenta administrativa no tiene asignado el permiso granular «Ver historial de
          operaciones del Centro».
        </div>
      )}

      {subView === 'center_history' && canViewHistory && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar recurso, ID, operador o motivo..."
              className="min-h-[38px] px-3 py-1.5 text-xs border border-hairline rounded-sm bg-canvas"
            />
            <select
              value={resourceFilter}
              onChange={(e) =>
                setResourceFilter(e.target.value as 'all' | IssuingCenterResourceType)
              }
              className="min-h-[38px] px-3 py-1.5 text-xs border border-hairline rounded-sm bg-canvas"
            >
              <option value="all">Todos los recursos</option>
              <option value="actor">Autoridades / Entidades</option>
              <option value="signature">Firmas gráficas</option>
              <option value="seal">Sellos institucionales</option>
            </select>
            <select
              value={operationFilter}
              onChange={(e) =>
                setOperationFilter(e.target.value as 'all' | IssuingCenterOperationType)
              }
              className="min-h-[38px] px-3 py-1.5 text-xs border border-hairline rounded-sm bg-canvas"
            >
              <option value="all">Todas las operaciones</option>
              {(Object.keys(ISSUING_CENTER_OPERATION_LABELS) as IssuingCenterOperationType[]).map(
                (op) => (
                  <option key={op} value={op}>
                    {ISSUING_CENTER_OPERATION_LABELS[op]}
                  </option>
                ),
              )}
            </select>
            <select
              value={ownerFilter}
              onChange={(e) => setOwnerFilter(e.target.value)}
              className="min-h-[38px] px-3 py-1.5 text-xs border border-hairline rounded-sm bg-canvas"
            >
              <option value="">Todos los emisores titulares</option>
              {actors.map((a) => (
                <option key={a.actorId} value={a.actorId}>
                  {a.name} ({a.code})
                </option>
              ))}
            </select>
          </div>

          {filteredHistory.length === 0 ? (
            <div className="py-10 text-center text-xs text-ink-muted border border-dashed border-hairline rounded-sm">
              No se localizaron asientos de operaciones para los filtros seleccionados.
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredHistory.map((item) => (
                <div
                  key={item.entryId}
                  className="p-3.5 border border-hairline rounded-sm bg-canvas space-y-1 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-navy-deep">
                      {ISSUING_CENTER_OPERATION_LABELS[item.operation] || item.operation} ·{' '}
                      {item.resourceLabel}
                    </div>
                    <span className="text-[11px] font-mono text-ink-muted">
                      {item.timestampISO.slice(0, 19).replace('T', ' ')}
                    </span>
                  </div>
                  <div className="text-[11px] text-gold-dark font-medium">
                    {ISSUING_CENTER_RESOURCE_LABELS[item.resourceType] || item.resourceType} · ID{' '}
                    <span className="font-mono">{item.resourceId}</span> · Titular:{' '}
                    {item.ownerActorName || 'N/D'}
                  </div>
                  <div className="text-ink-secondary">
                    Motivo: {item.reason} · Estado: {item.previousStatus} → {item.newStatus}
                  </div>
                  {item.details && <div className="text-[11px] text-ink-muted">{item.details}</div>}
                  <div className="text-[11px] text-ink-muted">
                    Operador: {item.operatorName || item.operatorEmail} ({item.operatorEmail}) ·
                    Cuenta admin: {item.adminAccountLabel}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subView === 'office_ledger' && (
        <div className="space-y-3">
          {ledger.length === 0 ? (
            <div className="py-8 text-center text-xs text-ink-muted border border-dashed border-hairline rounded-sm">
              Aún no se registran asientos documentales emitidos en el libro histórico.
            </div>
          ) : (
            <div className="space-y-2">
              {ledger.map((item) => (
                <div
                  key={item.recordId}
                  className="p-3.5 border border-hairline rounded-sm bg-canvas flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-xs"
                >
                  <div>
                    <div className="font-semibold text-navy-deep">
                      {item.folio} · {item.subject}
                    </div>
                    <div className="text-ink-muted mt-0.5">
                      Emisor: {item.issuingAuthority} · Tipo: {item.recordType} · Estado:{' '}
                      {item.status}
                    </div>
                    {item.notes && <div className="text-ink-muted mt-0.5">{item.notes}</div>}
                  </div>
                  <span className="text-[11px] font-mono text-ink-muted shrink-0">
                    {item.recordId}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
