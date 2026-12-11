import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import type { PublicDownloadableDisplayItem } from '../../components/institutional/PublicDownloadableDocsList';
import { LoadingState } from '../../components/ui/LoadingState';
import { useFirebase } from '../../lib/firebase/FirebaseProvider';
import {
  fetchPublicAuthorities,
  fetchPublicCalls,
  fetchPublicDirectory,
  fetchPublicPortalConfig,
  fetchPublishedCommunications,
  fetchPublishedLaws,
  fetchPublishedNews,
} from '../../lib/firebase/services/portalService';
import { fetchPublishedPublicDocumentServices } from '../../lib/firebase/services/documentationService';
import { fetchPublicDownloadableDocuments } from '../../lib/firebase/services/downloadableDocsService';
import {
  createDefaultInstitutionalDocTemplateConfig,
  fetchPublicInstitutionalDocuments,
} from '../../lib/firebase/services/institutionalDocsService';
import { fetchAllPublishedPortalPages } from '../../lib/firebase/services/settingsService';
import {
  fetchNewspaperCategories,
  fetchNewspaperFrontpageConfig,
  fetchNewspaperSections,
  fetchPublicArchivedNewsArticles,
} from '../../lib/firebase/services/newspaperService';
import { isInstitutionalDocPubliclyVisible } from '../../lib/institutionalDocsLogic';
import { buildPageLocationKey } from '../../lib/portalDestinations';
import type { PublicSectionId } from '../../types/navigation';
import type {
  AuthorityRecord,
  DocumentServiceRecord,
  DownloadableDocumentRecord,
  InstitutionalCallRecord,
  InstitutionalDocumentRecord,
  LawOrDecreeRecord,
  NewsArticleRecord,
  NewspaperCategoryRecord,
  NewspaperFrontpageConfig,
  NewspaperSectionRecord,
  OfficialCommunicationRecord,
  PortalConfigRecord,
  PortalPageConfigRecord,
  PublicDirectoryEntry,
} from '../../types/portal';
const CitizenshipSection = lazy(() =>
  import('./sections/CitizenshipSection').then((m) => ({
    default: m.CitizenshipSection,
  })),
);
const ClergySection = lazy(() =>
  import('./sections/ClergySection').then((m) => ({ default: m.ClergySection })),
);
const DucanesForcesSection = lazy(() =>
  import('./sections/DucanesForcesSection').then((m) => ({
    default: m.DucanesForcesSection,
  })),
);
const GovernmentSection = lazy(() =>
  import('./sections/GovernmentSection').then((m) => ({
    default: m.GovernmentSection,
  })),
);
const HomeSection = lazy(() =>
  import('./sections/HomeSection').then((m) => ({ default: m.HomeSection })),
);
const InstitutionalInfoSection = lazy(() =>
  import('./sections/InstitutionalInfoSection').then((m) => ({
    default: m.InstitutionalInfoSection,
  })),
);
const LawsDecreesSection = lazy(() =>
  import('./sections/LawsDecreesSection').then((m) => ({
    default: m.LawsDecreesSection,
  })),
);
const NewspaperSection = lazy(() =>
  import('./sections/NewspaperSection').then((m) => ({
    default: m.NewspaperSection,
  })),
);
const NobilitySection = lazy(() =>
  import('./sections/NobilitySection').then((m) => ({
    default: m.NobilitySection,
  })),
);
const PoliticalCallsSection = lazy(() =>
  import('./sections/PoliticalCallsSection').then((m) => ({
    default: m.PoliticalCallsSection,
  })),
);
const VerificationSection = lazy(() =>
  import('./sections/VerificationSection').then((m) => ({
    default: m.VerificationSection,
  })),
);

interface PublicShellProps {
  sectionId: PublicSectionId;
  queryParams: URLSearchParams;
  onNavigate: (path: string) => void;
}

export function PublicShell({ sectionId, queryParams, onNavigate }: PublicShellProps) {
  const { user } = useFirebase();
  const [isLoading, setIsLoading] = useState(true);
  const [portalConfig, setPortalConfig] = useState<PortalConfigRecord | null>(null);
  const [pageConfigs, setPageConfigs] = useState<Record<string, PortalPageConfigRecord>>({});
  const [news, setNews] = useState<NewsArticleRecord[]>([]);
  const [archivedNews, setArchivedNews] = useState<NewsArticleRecord[]>([]);
  const [newspaperSections, setNewspaperSections] = useState<NewspaperSectionRecord[]>([]);
  const [newspaperCategories, setNewspaperCategories] = useState<NewspaperCategoryRecord[]>([]);
  const [newspaperFrontpage, setNewspaperFrontpage] =
    useState<NewspaperFrontpageConfig | null>(null);
  const [communications, setCommunications] = useState<OfficialCommunicationRecord[]>([]);
  const [laws, setLaws] = useState<LawOrDecreeRecord[]>([]);
  const [directory, setDirectory] = useState<PublicDirectoryEntry[]>([]);
  const [authorities, setAuthorities] = useState<AuthorityRecord[]>([]);
  const [calls, setCalls] = useState<InstitutionalCallRecord[]>([]);
  const [documentServices, setDocumentServices] = useState<DocumentServiceRecord[]>([]);
  const [downloadableDocs, setDownloadableDocs] = useState<DownloadableDocumentRecord[]>([]);
  const [institutionalDocs, setInstitutionalDocs] = useState<
    InstitutionalDocumentRecord[]
  >([]);

  const handleAccessProcedure = (targetPath: string) => {
    if (!user && targetPath.startsWith('/mi-espacio')) {
      onNavigate(`/mi-espacio?redirect=${encodeURIComponent(targetPath)}`);
      return;
    }
    onNavigate(targetPath);
  };

  const loadPublicData = useCallback(async (showSpinner = true) => {
    if (showSpinner) setIsLoading(true);
    const results = await Promise.allSettled([
      fetchPublicPortalConfig(),
      fetchAllPublishedPortalPages(),
      fetchPublishedNews(),
      fetchPublishedCommunications(),
      fetchPublishedLaws(),
      fetchPublicDirectory(),
      fetchPublicAuthorities(),
      fetchPublicCalls(),
      fetchPublishedPublicDocumentServices(),
      fetchPublicDownloadableDocuments(),
      fetchPublicInstitutionalDocuments(),
      fetchPublicArchivedNewsArticles(),
      fetchNewspaperSections(true),
      fetchNewspaperCategories(true),
      fetchNewspaperFrontpageConfig(),
    ]);

    if (results[0].status === 'fulfilled') setPortalConfig(results[0].value);
    if (results[1].status === 'fulfilled') setPageConfigs(results[1].value);
    if (results[2].status === 'fulfilled') setNews(results[2].value);
    if (results[3].status === 'fulfilled') setCommunications(results[3].value);
    if (results[4].status === 'fulfilled') setLaws(results[4].value);
    if (results[5].status === 'fulfilled') setDirectory(results[5].value);
    if (results[6].status === 'fulfilled') setAuthorities(results[6].value);
    if (results[7].status === 'fulfilled') setCalls(results[7].value);
    if (results[8].status === 'fulfilled') setDocumentServices(results[8].value);
    if (results[9].status === 'fulfilled') setDownloadableDocs(results[9].value);
    if (results[10].status === 'fulfilled') setInstitutionalDocs(results[10].value);
    if (results[11].status === 'fulfilled') setArchivedNews(results[11].value);
    if (results[12].status === 'fulfilled') setNewspaperSections(results[12].value);
    if (results[13].status === 'fulfilled') setNewspaperCategories(results[13].value);
    if (results[14].status === 'fulfilled') setNewspaperFrontpage(results[14].value);
    setIsLoading(false);
  }, []);

  useEffect(() => {
    let active = true;
    if (active) {
      void loadPublicData(true);
    }
    const handleUpdated = () => void loadPublicData(false);
    window.addEventListener('unifexia:portal-config-updated', handleUpdated);
    return () => {
      active = false;
      window.removeEventListener('unifexia:portal-config-updated', handleUpdated);
    };
  }, [sectionId, loadPublicData]);

  const combinedDownloadableDocs = useMemo<PublicDownloadableDisplayItem[]>(() => {
    const migratedIds = new Set(
      institutionalDocs.map((d) => d.legacyOriginId).filter(Boolean),
    );
    const legacyRemaining = downloadableDocs.filter(
      (d) => !migratedIds.has(d.docId),
    );
    const projectedInstitutional: PublicDownloadableDisplayItem[] = institutionalDocs
      .filter((d) => isInstitutionalDocPubliclyVisible(d))
      .map((d) => ({
        docId: d.docId,
        folio: d.folio,
        verificationCode: d.verificationCode,
        title: d.title,
        description: d.description,
        publicNote: d.complementaryInfo,
        category: 'civil',
        categories: [],
        sourceMode: d.creationMode,
        templateConfig:
          d.templateConfig || createDefaultInstitutionalDocTemplateConfig(d.title),
        renderedSnapshot: d.renderedSnapshot,
        uploadedPdfMeta: d.uploadedPdfMeta,
        fileUrl: d.fileUrl,
        storagePath: d.storagePath,
        inlineBlobDocId: d.inlineBlobDocId,
        sha256Checksum: d.sha256Checksum,
        targetPageKey: d.targetPageKey || 'leyes',
        targetPageLabel: d.targetPageLabel || '',
        targetSubpageKey: d.targetSubpageKey || '',
        targetSubpageLabel: d.targetSubpageLabel || '',
        issuerEntityId: d.issuerEntityId,
        issuerEntityName: d.issuerEntityName,
        issuerAuthorityId: d.issuerAuthorityId,
        issuerAuthorityName: d.issuerAuthorityName,
        issuerAuthorityTitle: d.issuerAuthorityTitle,
        issueDate: d.issueDate,
        issuedAtISO: d.publishedAtISO || d.incorporatedAtISO,
        issuedByUid: d.publishedByUid || d.createdByUid,
        issuedByName: d.publishedByName || d.createdByName,
        versionNumber: d.designVersion || 1,
        officeRecordId: d.officeRecordId,
        status: 'active',
        isPublic: true,
        createdByUid: d.createdByUid,
        createdByEmail: d.createdByEmail,
        updatedByUid: d.updatedByUid || d.createdByUid,
        createdAt: d.createdAt,
        updatedAt: d.updatedAt,
        _institutionalDoc: d,
        _displayTypeLabel: d.typeNameSnapshot,
        _displayCategoryLabel:
          (d.categoryNamesSnapshot || []).join(' · ') || 'Institucional',
      }));

    return [...projectedInstitutional, ...legacyRemaining];
  }, [institutionalDocs, downloadableDocs]);

  const govVista = queryParams.get('vista');
  const initialGovTab =
    govVista === 'directorio' || govVista === 'informacion' ? govVista : 'estructura';

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl px-3.5 sm:px-6 lg:px-8 py-6 sm:py-12">
      {isLoading ? (
        <LoadingState />
      ) : (
        <Suspense fallback={<LoadingState />}>
          {sectionId === 'inicio' && (
            <HomeSection
              portalConfig={portalConfig}
              pageConfig={pageConfigs[buildPageLocationKey('inicio', '')] || null}
              recentNews={news}
              newspaperFrontpage={newspaperFrontpage}
              recentCommunications={communications}
              calls={calls}
              documentServices={documentServices}
              downloadableDocs={combinedDownloadableDocs}
              onNavigate={onNavigate}
              onAccessProcedure={handleAccessProcedure}
            />
          )}

          {sectionId === 'ciudadania' && (
            <CitizenshipSection
              pageConfig={pageConfigs[buildPageLocationKey('ciudadania', '')] || null}
              calls={calls}
              documentServices={documentServices}
              downloadableDocs={combinedDownloadableDocs}
              onAccessProcedure={handleAccessProcedure}
              onNavigate={onNavigate}
            />
          )}

          {sectionId === 'nobleza' && (
            <NobilitySection
              pageConfig={pageConfigs[buildPageLocationKey('nobleza', '')] || null}
              entries={directory.filter((d) => d.section === 'nobility')}
              calls={calls}
              documentServices={documentServices}
              downloadableDocs={combinedDownloadableDocs}
              onAccessProcedure={handleAccessProcedure}
              onNavigate={onNavigate}
            />
          )}

          {sectionId === 'clero' && (
            <ClergySection
              pageConfig={pageConfigs[buildPageLocationKey('clero', '')] || null}
              entries={directory.filter((d) => d.section === 'clergy')}
              calls={calls}
              documentServices={documentServices}
              downloadableDocs={combinedDownloadableDocs}
              onAccessProcedure={handleAccessProcedure}
              onNavigate={onNavigate}
            />
          )}

          {sectionId === 'gobierno' && (
            <GovernmentSection
              portalConfig={portalConfig}
              pageConfigs={pageConfigs}
              authorities={authorities}
              governmentDirectory={directory.filter((d) => d.section === 'government')}
              anpesjDirectory={directory.filter((d) => d.section === 'anpesj')}
              calls={calls}
              documentServices={documentServices}
              downloadableDocs={combinedDownloadableDocs}
              initialTab={initialGovTab}
              onAccessProcedure={handleAccessProcedure}
              onNavigate={onNavigate}
            />
          )}

          {sectionId === 'convocatorias-politicas' && (
            <PoliticalCallsSection
              pageConfig={
                pageConfigs[buildPageLocationKey('convocatorias-politicas', '')] || null
              }
              calls={calls}
              documentServices={documentServices}
              downloadableDocs={combinedDownloadableDocs}
              onAccessProcedure={handleAccessProcedure}
              onNavigate={onNavigate}
            />
          )}

          {sectionId === 'leyes' && (
            <LawsDecreesSection
              pageConfig={pageConfigs[buildPageLocationKey('leyes', '')] || null}
              laws={laws}
              institutionalDocs={institutionalDocs}
              calls={calls}
              documentServices={documentServices}
              downloadableDocs={combinedDownloadableDocs}
              onAccessProcedure={handleAccessProcedure}
              onNavigate={onNavigate}
            />
          )}

          {sectionId === 'fuerzas-ducanes' && (
            <DucanesForcesSection
              pageConfig={pageConfigs[buildPageLocationKey('fuerzas-ducanes', '')] || null}
              entries={directory.filter((d) => d.section === 'ducanes_forces')}
              calls={calls}
              documentServices={documentServices}
              downloadableDocs={combinedDownloadableDocs}
              onAccessProcedure={handleAccessProcedure}
              onNavigate={onNavigate}
            />
          )}

          {sectionId === 'periodico' && (
            <NewspaperSection
              pageConfig={pageConfigs[buildPageLocationKey('periodico', '')] || null}
              articles={news}
              archivedArticles={archivedNews}
              sections={newspaperSections}
              categories={newspaperCategories}
              frontpageConfig={newspaperFrontpage}
              initialArticleId={queryParams.get('articulo')}
              calls={calls}
              documentServices={documentServices}
              downloadableDocs={combinedDownloadableDocs}
              onAccessProcedure={handleAccessProcedure}
              onNavigate={onNavigate}
            />
          )}

          {sectionId === 'informacion-institucional' && (
            <InstitutionalInfoSection
              portalConfig={portalConfig}
              pageConfig={
                pageConfigs[buildPageLocationKey('informacion-institucional', '')] || null
              }
              calls={calls}
              documentServices={documentServices}
              downloadableDocs={combinedDownloadableDocs}
              onAccessProcedure={handleAccessProcedure}
              onNavigate={onNavigate}
            />
          )}

          {sectionId === 'verificar' && (
            <VerificationSection
              pageConfig={pageConfigs[buildPageLocationKey('verificar', '')] || null}
              initialFolio={queryParams.get('folio') || ''}
              initialDocumentNumber={queryParams.get('numero') || ''}
              initialCode={queryParams.get('codigo') || ''}
              onNavigate={onNavigate}
            />
          )}
        </Suspense>
      )}
    </div>
  );
}
