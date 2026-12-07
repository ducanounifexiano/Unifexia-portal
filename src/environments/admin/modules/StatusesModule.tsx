import { useCallback, useEffect, useState } from 'react';
import { BookOpen, PlusSquare, RefreshCw, Users } from 'lucide-react';
import { LoadingState } from '../../../components/ui/LoadingState';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import {
  fetchAllInstitutionalStatuses,
  fetchAllUsers,
} from '../../../lib/firebase/services/adminService';
import { fetchAllDocumentServices } from '../../../lib/firebase/services/documentationService';
import { fetchAllStatusAssignments } from '../../../lib/firebase/services/statusesService';
import type {
  DocumentServiceRecord,
  InstitutionalStatusRecord,
  StatusAssignmentRecord,
  UserAccountRecord,
} from '../../../types/portal';
import { AccountRegistryView } from './statuses/AccountRegistryView';
import { CreateStatusForm } from './statuses/CreateStatusForm';
import { StatusCatalogView } from './statuses/StatusCatalogView';

type StatusesSectionTab = 'create' | 'catalog' | 'registry';

export function StatusesModule() {
  const { user, adminRecord } = useFirebase();
  const [activeTab, setActiveTab] = useState<StatusesSectionTab>('catalog');
  const [loading, setLoading] = useState(true);
  const [statuses, setStatuses] = useState<InstitutionalStatusRecord[]>([]);
  const [users, setUsers] = useState<UserAccountRecord[]>([]);
  const [assignments, setAssignments] = useState<StatusAssignmentRecord[]>([]);
  const [docServices, setDocServices] = useState<DocumentServiceRecord[]>([]);
  const [editingStatus, setEditingStatus] =
    useState<InstitutionalStatusRecord | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [statusList, userList, assignmentList, serviceList] = await Promise.all([
        fetchAllInstitutionalStatuses(),
        fetchAllUsers(),
        fetchAllStatusAssignments(),
        fetchAllDocumentServices(),
      ]);
      setStatuses(statusList);
      setUsers(userList);
      setAssignments(assignmentList);
      setDocServices(serviceList);
    } catch (err) {
      setFeedback({
        type: 'err',
        text:
          err instanceof Error
            ? err.message
            : 'Error al cargar los datos de Estados Institucionales.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const actorUid = user?.uid || '';
  const actorEmail = user?.email || '';
  const operatorName =
    adminRecord?.operatorName ||
    adminRecord?.displayName ||
    user?.displayName ||
    user?.email ||
    'Administración';

  const handleFeedback = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
  };

  const handleSelectSection = (tab: StatusesSectionTab) => {
    setFeedback(null);
    if (tab !== 'create') {
      setEditingStatus(null);
    }
    setActiveTab(tab);
  };

  if (loading) {
    return <LoadingState message="Cargando Estados Institucionales..." />;
  }

  return (
    <div className="space-y-6 min-w-0">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-hairline pb-4 min-w-0">
        <div className="min-w-0">
          <h3 className="font-serif text-2xl font-semibold text-ink break-words">
            Estados Institucionales
          </h3>
          <p className="mt-1 text-sm text-ink-muted leading-relaxed break-words">
            Administración de condiciones y estados institucionales aplicables exclusivamente a{' '}
            <strong className="font-medium text-ink">cuentas de usuarios</strong> para habilitar espacios en Mi Espacio (unión lógica OR) y requisitos documentales. No gestiona roles ni permisos internos del panel administrativo.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadData()}
          className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-[4px] border border-hairline bg-surface px-3.5 py-2 text-xs font-medium text-ink hover:bg-surface-muted shrink-0"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Recargar</span>
        </button>
      </div>

      {/* Navegación principal estricta de 3 apartados */}
      <nav
        aria-label="Secciones de Estados Institucionales"
        className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 min-w-0"
      >
        <button
          type="button"
          onClick={() => {
            setEditingStatus(null);
            handleSelectSection('create');
          }}
          className={`min-h-[44px] rounded-[4px] border px-4 py-2.5 text-xs font-semibold flex items-center justify-center gap-2 transition-colors text-center ${
            activeTab === 'create'
              ? 'border-accent bg-accent text-accent-ink'
              : 'border-hairline bg-surface-muted text-ink hover:bg-canvas'
          }`}
        >
          <PlusSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Crear condición/estado</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectSection('catalog')}
          className={`min-h-[44px] rounded-[4px] border px-4 py-2.5 text-xs font-semibold flex items-center justify-center gap-2 transition-colors text-center ${
            activeTab === 'catalog'
              ? 'border-accent bg-accent text-accent-ink'
              : 'border-hairline bg-surface-muted text-ink hover:bg-canvas'
          }`}
        >
          <BookOpen className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Catálogo y edición</span>
        </button>

        <button
          type="button"
          onClick={() => handleSelectSection('registry')}
          className={`min-h-[44px] rounded-[4px] border px-4 py-2.5 text-xs font-semibold flex items-center justify-center gap-2 transition-colors text-center ${
            activeTab === 'registry'
              ? 'border-accent bg-accent text-accent-ink'
              : 'border-hairline bg-surface-muted text-ink hover:bg-canvas'
          }`}
        >
          <Users className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>Registro de cuentas</span>
        </button>
      </nav>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`rounded-[4px] border p-4 text-sm break-words ${
            feedback.type === 'ok'
              ? 'border-accent/30 bg-surface-muted text-ink'
              : 'border-danger/40 bg-surface-muted text-danger'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {activeTab === 'create' && (
        <CreateStatusForm
          editingStatus={editingStatus}
          allStatuses={statuses}
          docServices={docServices}
          actorUid={actorUid}
          actorEmail={actorEmail}
          operatorName={operatorName}
          onSaved={async (msg) => {
            setEditingStatus(null);
            setFeedback({ type: 'ok', text: msg });
            setActiveTab('catalog');
            await loadData();
          }}
          onCancel={() => {
            setEditingStatus(null);
            setActiveTab('catalog');
          }}
        />
      )}

      {activeTab === 'catalog' && (
        <StatusCatalogView
          statuses={statuses}
          assignments={assignments}
          docServices={docServices}
          actorUid={actorUid}
          actorEmail={actorEmail}
          operatorName={operatorName}
          onSelectEdit={(st) => {
            setFeedback(null);
            setEditingStatus(st);
            setActiveTab('create');
          }}
          onRefresh={loadData}
          onFeedback={handleFeedback}
        />
      )}

      {activeTab === 'registry' && (
        <AccountRegistryView
          users={users}
          statuses={statuses}
          assignments={assignments}
          actorUid={actorUid}
          actorEmail={actorEmail}
          operatorName={operatorName}
          onRefresh={loadData}
          onFeedback={handleFeedback}
        />
      )}
    </div>
  );
}
