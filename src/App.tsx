import { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { MobileDrawer } from './components/layout/MobileDrawer';
import { PortalFooter } from './components/layout/PortalFooter';
import { PortalHeader } from './components/layout/PortalHeader';
import { LoadingState } from './components/ui/LoadingState';

const AdminShell = lazy(() =>
  import('./environments/admin/AdminShell').then((m) => ({ default: m.AdminShell })),
);
const MemberShell = lazy(() =>
  import('./environments/member/MemberShell').then((m) => ({ default: m.MemberShell })),
);
const PublicShell = lazy(() =>
  import('./environments/public/PublicShell').then((m) => ({ default: m.PublicShell })),
);
import { I18nProvider, useI18n } from './i18n';
import { FirebaseProvider, useFirebase } from './lib/firebase/FirebaseProvider';
import { fetchPublicPortalConfig } from './lib/firebase/services/portalService';
import {
  applyPortalThemeToDocument,
  resolveEffectiveDesignSettings,
} from './lib/portalTheme';
import { usePortalRouter } from './lib/router';
import type {
  AdminModuleId,
  MemberSectionId,
  PublicSectionId,
} from './types/navigation';
import type { PortalConfigRecord } from './types/portal';

function PortalApplication() {
  const { route, queryParams, navigate } = usePortalRouter();
  const { t } = useI18n();
  const { hasEffectiveAdminAccess } = useFirebase();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [portalConfig, setPortalConfig] = useState<PortalConfigRecord | null>(null);

  const loadPortalConfig = useCallback(() => {
    fetchPublicPortalConfig()
      .then((cfg) => {
        setPortalConfig(cfg);
        applyPortalThemeToDocument(cfg);
      })
      .catch(() => {
        applyPortalThemeToDocument(null);
      });
  }, []);

  useEffect(() => {
    loadPortalConfig();
    const handleUpdated = () => loadPortalConfig();
    window.addEventListener('unifexia:portal-config-updated', handleUpdated);
    return () => {
      window.removeEventListener('unifexia:portal-config-updated', handleUpdated);
    };
  }, [loadPortalConfig]);

  const designSettings = resolveEffectiveDesignSettings(portalConfig);
  const coatOfArmsUrl = portalConfig?.coatOfArmsUrl || '';
  const headerBrandImageUrl = designSettings.logoUrl || coatOfArmsUrl;

  useEffect(() => {
    const portalTitle = designSettings.portalTitle || t.meta.officialName;
    const portalSubtitle =
      designSettings.institutionalShortWordmark || t.meta.portalSubtitle;

    if (route.environment === 'public') {
      const sectionId = route.sectionId as PublicSectionId;
      const sectionTitle = t.publicPortal.sections[sectionId].title;
      document.title =
        sectionId === 'inicio'
          ? `${portalTitle} — ${portalSubtitle}`
          : `${sectionTitle} — ${portalTitle}`;
      return;
    }

    if (route.environment === 'member') {
      const sectionId = route.sectionId as MemberSectionId;
      const sectionTitle = t.memberSpace.sections[sectionId].title;
      document.title = `${sectionTitle} — ${t.navigation.environments.member} | ${portalTitle}`;
      return;
    }

    if (hasEffectiveAdminAccess) {
      const modId = route.sectionId as AdminModuleId;
      document.title = `${t.adminPanel.modules[modId].title} — ${t.navigation.environments.admin}`;
    } else {
      document.title = `Acceso Restringido — ${portalTitle}`;
    }
  }, [
    route,
    t,
    hasEffectiveAdminAccess,
    designSettings.portalTitle,
    designSettings.institutionalShortWordmark,
  ]);

  if (route.environment === 'admin') {
    return (
      <Suspense fallback={<LoadingState message="Cargando entorno administrativo..." />}>
        <AdminShell
          moduleId={route.sectionId as AdminModuleId}
          coatOfArmsUrl={coatOfArmsUrl}
          onNavigate={navigate}
        />
      </Suspense>
    );
  }

  return (
    <div className="min-h-screen w-full overflow-x-clip flex flex-col bg-canvas text-ink">
      <PortalHeader
        route={route}
        coatOfArmsUrl={headerBrandImageUrl}
        designSettings={designSettings}
        onNavigate={navigate}
        onOpenMobileMenu={() => setIsMobileMenuOpen(true)}
      />

      <MobileDrawer
        isOpen={isMobileMenuOpen}
        route={route}
        coatOfArmsUrl={headerBrandImageUrl}
        designSettings={designSettings}
        onClose={() => setIsMobileMenuOpen(false)}
        onNavigate={navigate}
      />

      <main className="flex-1 min-w-0 w-full">
        <Suspense fallback={<LoadingState message="Cargando vista institucional..." />}>
          {route.environment === 'public' && (
            <PublicShell
              sectionId={route.sectionId as PublicSectionId}
              queryParams={queryParams}
              onNavigate={navigate}
            />
          )}

          {route.environment === 'member' && (
            <MemberShell
              sectionId={route.sectionId as MemberSectionId}
              queryParams={queryParams}
              onNavigate={navigate}
            />
          )}
        </Suspense>
      </main>

      <PortalFooter
        coatOfArmsUrl={coatOfArmsUrl}
        designSettings={designSettings}
        onNavigate={navigate}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary onReset={() => window.location.assign('/')}>
      <I18nProvider>
        <FirebaseProvider>
          <PortalApplication />
        </FirebaseProvider>
      </I18nProvider>
    </ErrorBoundary>
  );
}
