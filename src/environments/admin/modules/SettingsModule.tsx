import { useCallback, useEffect, useState } from 'react';
import { LoadingState } from '../../../components/ui/LoadingState';
import { useFirebase } from '../../../lib/firebase/FirebaseProvider';
import { fetchSystemAdminBootstrap } from '../../../lib/firebase/services/adminService';
import { fetchPublishedPublicDocumentServices } from '../../../lib/firebase/services/documentationService';
import { fetchPublicCalls } from '../../../lib/firebase/services/portalService';
import {
  fetchAdminPortalPageMaps,
  fetchDesignConfigPair,
} from '../../../lib/firebase/services/settingsService';
import type {
  DocumentServiceRecord,
  InstitutionalCallRecord,
  PortalConfigRecord,
  PortalPageConfigRecord,
  SystemAdminBootstrapRecord,
} from '../../../types/portal';
import { InstitutionalDesignPanel } from './settings/InstitutionalDesignPanel';
import { PageEditorMiniPanel } from './settings/PageEditorMiniPanel';
import { SettingsCatalogView } from './settings/SettingsCatalogView';

interface CapabilitiesResponse {
  tokenVerificationOnServer?: boolean;
  firestoreDatabaseId?: string;
  setupLocked?: boolean;
  bootstrapSecretConfigured?: boolean;
  emailPasswordProviderNote?: string;
  storageRulesNote?: string;
}

type SettingsViewState =
  | { kind: 'catalog' }
  | { kind: 'design' }
  | { kind: 'page'; pageKey: string; subpageKey: string };

function notifyPortalConfigUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('unifexia:portal-config-updated'));
  }
}

export function SettingsModule() {
  const { user, adminCategory, isRootAdmin } = useFirebase();
  const isMasterAdmin = isRootAdmin || adminCategory === 'master_admin';

  const [view, setView] = useState<SettingsViewState>({ kind: 'catalog' });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [publishedDesign, setPublishedDesign] = useState<PortalConfigRecord | null>(null);
  const [draftDesign, setDraftDesign] = useState<PortalConfigRecord | null>(null);
  const [publishedPages, setPublishedPages] = useState<
    Record<string, PortalPageConfigRecord>
  >({});
  const [draftPages, setDraftPages] = useState<Record<string, PortalPageConfigRecord>>({});
  const [documentServices, setDocumentServices] = useState<DocumentServiceRecord[]>([]);
  const [calls, setCalls] = useState<InstitutionalCallRecord[]>([]);
  const [bootstrapRecord, setBootstrapRecord] =
    useState<SystemAdminBootstrapRecord | null>(null);
  const [capabilities, setCapabilities] = useState<CapabilitiesResponse | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [designPair, pageMaps, docServices, publicCalls, bootstrapDoc, capRes] =
        await Promise.all([
          fetchDesignConfigPair(),
          fetchAdminPortalPageMaps(),
          fetchPublishedPublicDocumentServices().catch(() => [] as DocumentServiceRecord[]),
          fetchPublicCalls().catch(() => [] as InstitutionalCallRecord[]),
          isMasterAdmin
            ? fetchSystemAdminBootstrap().catch(() => null)
            : Promise.resolve(null),
          fetch('/api/system/capabilities')
            .then((r) => (r.ok ? (r.json() as Promise<CapabilitiesResponse>) : null))
            .catch(() => null),
        ]);

      setPublishedDesign(designPair.published);
      setDraftDesign(designPair.draft);
      setPublishedPages(pageMaps.publishedMap);
      setDraftPages(pageMaps.draftMap);
      setDocumentServices(docServices);
      setCalls(publicCalls);
      setBootstrapRecord(bootstrapDoc);
      setCapabilities(capRes);
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'No se pudo cargar el catálogo de Configuración y Ajustes.',
      );
    } finally {
      setLoading(false);
    }
  }, [isMasterAdmin]);

  useEffect(() => {
    if (isMasterAdmin) {
      void loadData();
    } else {
      setLoading(false);
    }
  }, [isMasterAdmin, loadData]);

  const handleSavedAndRefresh = async () => {
    await loadData();
    notifyPortalConfigUpdated();
  };

  if (!isMasterAdmin) {
    return (
      <div className="rounded-[4px] border border-danger/30 bg-surface-muted p-6 text-sm text-danger">
        Acceso exclusivo de Administrador Maestro para Configuración y Ajustes del Portal Institucional.
      </div>
    );
  }

  if (loading) {
    return <LoadingState message="Cargando catálogo editorial e identidad institucional..." />;
  }

  if (loadError) {
    return (
      <div className="rounded-[4px] border border-danger/40 bg-red-50/70 p-6 space-y-3 text-sm text-danger">
        <p className="font-semibold">Error al cargar Configuración y Ajustes</p>
        <p>{loadError}</p>
        <button
          type="button"
          onClick={() => void loadData()}
          className="rounded-[4px] px-4 py-2 text-xs font-semibold bg-accent text-accent-ink"
        >
          Reintentar carga
        </button>
      </div>
    );
  }

  if (view.kind === 'design') {
    return (
      <InstitutionalDesignPanel
        publishedDesign={publishedDesign}
        draftDesign={draftDesign}
        actorUid={user?.uid || ''}
        actorEmail={user?.email || ''}
        onBack={() => setView({ kind: 'catalog' })}
        onSaved={handleSavedAndRefresh}
      />
    );
  }

  if (view.kind === 'page') {
    return (
      <PageEditorMiniPanel
        initialPageKey={view.pageKey}
        initialSubpageKey={view.subpageKey}
        publishedDesign={publishedDesign}
        draftDesign={draftDesign}
        publishedPages={publishedPages}
        draftPages={draftPages}
        documentServices={documentServices}
        calls={calls}
        actorUid={user?.uid || ''}
        actorEmail={user?.email || ''}
        onBack={() => setView({ kind: 'catalog' })}
        onSaved={handleSavedAndRefresh}
      />
    );
  }

  return (
    <SettingsCatalogView
      publishedDesign={publishedDesign}
      draftDesign={draftDesign}
      publishedPages={publishedPages}
      draftPages={draftPages}
      documentServices={documentServices}
      calls={calls}
      bootstrapRecord={bootstrapRecord}
      capabilities={capabilities}
      actorUid={user?.uid || ''}
      actorEmail={user?.email || ''}
      onRefresh={loadData}
      onOpenDesign={() => setView({ kind: 'design' })}
      onOpenPage={(pageKey, subpageKey = '') =>
        setView({ kind: 'page', pageKey, subpageKey })
      }
    />
  );
}
