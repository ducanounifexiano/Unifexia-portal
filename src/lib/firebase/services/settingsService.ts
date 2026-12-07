import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { buildPageLocationKey, resolveDestinationLabels } from '../../portalDestinations';
import {
  normalizePortalConfigBrand,
  normalizePortalPageConfigBrand,
  resolveEffectiveDesignSettings,
} from '../../portalTheme';
import type {
  FourPowerSlot,
  PageSectionBlock,
  PortalConfigRecord,
  PortalDesignSettings,
  PortalPageConfigRecord,
  PortalPageHeaderConfig,
} from '../../../types/portal';
import { auth, db } from '../config';
import { handleFirestoreError, OperationType } from '../errorHandler';
import { writeAuditLog } from './adminService';

function sanitizeText(value: string, maxLen: number): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, maxLen);
}

async function postSettingsValidation<T>(
  endpoint: '/api/settings/validate-design' | '/api/settings/validate-page',
  payload: Record<string, unknown>,
): Promise<T> {
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('Debe iniciar sesión administrativa para realizar esta operación.');
  }
  const token = await currentUser.getIdToken();
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(
      data.error || 'El servidor rechazó la validación de configuración institucional.',
    );
  }
  return data;
}

/**
 * Lee el borrador del Diseño Institucional (solo Administrador Maestro) y el diseño publicado.
 */
export async function fetchDesignConfigPair(): Promise<{
  published: PortalConfigRecord | null;
  draft: PortalConfigRecord | null;
}> {
  try {
    const [pubSnap, draftSnap] = await Promise.all([
      getDoc(doc(db, 'portalConfig', 'public')),
      getDoc(doc(db, 'portalConfig', 'design_draft')).catch(() => null),
    ]);
    return {
      published: pubSnap.exists()
        ? normalizePortalConfigBrand(pubSnap.data() as PortalConfigRecord)
        : null,
      draft:
        draftSnap && draftSnap.exists()
          ? normalizePortalConfigBrand(draftSnap.data() as PortalConfigRecord)
          : null,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'portalConfig/public');
  }
}

export interface SaveInstitutionalDesignInput {
  mode: 'draft' | 'publish';
  institutionalSummary: string;
  constitutionUrl: string;
  constitutionTitle: string;
  constitutionStatusNote: string;
  fourPowers: FourPowerSlot[];
  anpesjSummary: string;
  votingInfo: string;
  coatOfArmsUrl: string;
  designSettings: PortalDesignSettings;
  previousVersion?: number;
  actorUid: string;
  actorEmail: string;
}

export async function saveInstitutionalDesignConfig(
  input: SaveInstitutionalDesignInput,
): Promise<{ version: number; publishedAtISO?: string }> {
  const normalizedDesign = resolveEffectiveDesignSettings({
    designSettings: input.designSettings,
  } as PortalConfigRecord);

  const serverCheck = await postSettingsValidation<{
    ok: boolean;
    validatedAtISO: string;
    operatorName: string;
  }>('/api/settings/validate-design', {
    constitutionUrl: input.constitutionUrl,
    coatOfArmsUrl: input.coatOfArmsUrl,
    logoUrl: normalizedDesign.logoUrl,
    flagUrl: normalizedDesign.flagUrl,
    sharedAssets: normalizedDesign.sharedAssets,
    themeColors: normalizedDesign.themeColors,
    fourPowers: input.fourPowers,
  });

  const targetId = input.mode === 'publish' ? 'public' : 'design_draft';
  const nextVersion = Math.max(1, (input.previousVersion || 0) + 1);
  const cleanFourPowers = input.fourPowers.slice(0, 4).map((p, idx) => ({
    id: sanitizeText(p.id || `power_${idx + 1}`, 32),
    officialName: sanitizeText(p.officialName, 120),
    description: sanitizeText(p.description, 800),
  }));

  const payload = {
    configId: targetId,
    institutionalSummary: sanitizeText(input.institutionalSummary, 3000),
    constitutionUrl: input.constitutionUrl.trim(),
    constitutionTitle: sanitizeText(input.constitutionTitle, 200),
    constitutionStatusNote: sanitizeText(input.constitutionStatusNote, 500),
    fourPowers: cleanFourPowers,
    anpesjSummary: sanitizeText(input.anpesjSummary, 2000),
    votingInfo: sanitizeText(input.votingInfo, 2000),
    coatOfArmsUrl: input.coatOfArmsUrl.trim(),
    designSettings: {
      portalTitle: sanitizeText(normalizedDesign.portalTitle, 140),
      institutionalShortWordmark: sanitizeText(normalizedDesign.institutionalShortWordmark, 140),
      portalSubtitle: sanitizeText(normalizedDesign.portalSubtitle, 160),
      logoUrl: normalizedDesign.logoUrl.trim(),
      flagUrl: normalizedDesign.flagUrl.trim(),
      footerNotice: sanitizeText(normalizedDesign.footerNotice, 500),
      themeColors: normalizedDesign.themeColors,
      sharedAssets: normalizedDesign.sharedAssets.slice(0, 24).map((a) => ({
        id: sanitizeText(a.id, 64),
        label: sanitizeText(a.label, 120),
        url: a.url.trim(),
        category: a.category,
      })),
    },
    status: input.mode === 'publish' ? ('published' as const) : ('draft' as const),
    version: nextVersion,
    updatedByName: sanitizeText(serverCheck.operatorName || input.actorEmail, 160),
    updatedByUid: input.actorUid,
    updatedAt: serverTimestamp(),
    ...(input.mode === 'publish' ? { publishedAtISO: serverCheck.validatedAtISO } : {}),
  };

  try {
    await setDoc(doc(db, 'portalConfig', targetId), payload);
    if (input.mode === 'publish') {
      // Sincroniza también el borrador tras publicar para reflejar la versión vigente.
      await setDoc(doc(db, 'portalConfig', 'design_draft'), {
        ...payload,
        configId: 'design_draft',
        status: 'draft',
      });
    }

    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: input.mode === 'publish' ? 'publish_institutional_design' : 'save_institutional_design_draft',
      module: 'settings',
      targetCollection: 'portalConfig',
      targetId,
      summary:
        input.mode === 'publish'
          ? `Diseño institucional publicado en el portal público (v${nextVersion}).`
          : `Borrador de Diseño Institucional guardado sin modificar el portal público (v${nextVersion}).`,
    });

    return {
      version: nextVersion,
      ...(input.mode === 'publish' ? { publishedAtISO: serverCheck.validatedAtISO } : {}),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `portalConfig/${targetId}`);
  }
}

/**
 * Obtiene todas las configuraciones publicadas para el Portal Público.
 */
export async function fetchAllPublishedPortalPages(): Promise<
  Record<string, PortalPageConfigRecord>
> {
  const path = 'portalPages';
  try {
    const q = query(collection(db, path), where('status', '==', 'published'));
    const snap = await getDocs(q);
    const map: Record<string, PortalPageConfigRecord> = {};
    snap.docs.forEach((docSnap) => {
      const data = normalizePortalPageConfigBrand(docSnap.data() as PortalPageConfigRecord);
      map[data.locationKey] = data;
    });
    return map;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

/**
 * Obtiene todas las páginas publicadas y borradores para el Catálogo en Configuración y Ajustes.
 */
export async function fetchAdminPortalPageMaps(): Promise<{
  publishedMap: Record<string, PortalPageConfigRecord>;
  draftMap: Record<string, PortalPageConfigRecord>;
}> {
  try {
    const [pubSnap, draftSnap] = await Promise.all([
      getDocs(collection(db, 'portalPages')),
      getDocs(collection(db, 'portalPageDrafts')),
    ]);
    const publishedMap: Record<string, PortalPageConfigRecord> = {};
    const draftMap: Record<string, PortalPageConfigRecord> = {};
    pubSnap.docs.forEach((d) => {
      const rec = normalizePortalPageConfigBrand(d.data() as PortalPageConfigRecord);
      publishedMap[rec.locationKey] = rec;
    });
    draftSnap.docs.forEach((d) => {
      const rec = normalizePortalPageConfigBrand(d.data() as PortalPageConfigRecord);
      draftMap[rec.locationKey] = rec;
    });
    return { publishedMap, draftMap };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'portalPageDrafts');
  }
}

export async function validateSectionDeletionOnServer(input: {
  pageKey: string;
  subpageKey: string;
  section: PageSectionBlock;
}): Promise<void> {
  await postSettingsValidation('/api/settings/validate-page', {
    action: 'delete_section',
    pageKey: input.pageKey,
    subpageKey: input.subpageKey,
    section: input.section,
  });
}

function sanitizeHeaderConfig(header: PortalPageHeaderConfig): PortalPageHeaderConfig {
  return {
    sectionIndex: sanitizeText(header.sectionIndex, 60),
    sectionLabel: sanitizeText(header.sectionLabel, 120),
    title: sanitizeText(header.title, 180),
    description: sanitizeText(header.description, 1200),
    coverImageUrl: (header.coverImageUrl || '').trim().slice(0, 2048),
    showHeader: Boolean(header.showHeader),
  };
}

function sanitizeSections(sections: PageSectionBlock[]): PageSectionBlock[] {
  return sections.slice(0, 40).map((sec, idx) => ({
    sectionId: sanitizeText(sec.sectionId, 80),
    presetType: sec.presetType,
    eyebrow: sanitizeText(sec.eyebrow || '', 160),
    title: sanitizeText(sec.title || '', 220),
    subtitle: sanitizeText(sec.subtitle || '', 260),
    body: sanitizeText(sec.body || '', 6000),
    imageUrl: (sec.imageUrl || '').trim().slice(0, 2048),
    imageAlt: sanitizeText(sec.imageAlt || '', 200),
    imageCaption: sanitizeText(sec.imageCaption || '', 260),
    items: (sec.items || []).slice(0, 30).map((it) => ({
      itemId: sanitizeText(it.itemId, 80),
      title: sanitizeText(it.title || '', 200),
      subtitle: sanitizeText(it.subtitle || '', 200),
      badge: sanitizeText(it.badge || '', 80),
      description: sanitizeText(it.description || '', 1500),
      imageUrl: (it.imageUrl || '').trim().slice(0, 2048),
      linkLabel: sanitizeText(it.linkLabel || '', 100),
      linkUrl: (it.linkUrl || '').trim().slice(0, 2048),
      meta: sanitizeText(it.meta || '', 160),
    })),
    links: (sec.links || []).slice(0, 8).map((lnk) => ({
      linkId: sanitizeText(lnk.linkId, 80),
      label: sanitizeText(lnk.label || '', 100),
      url: (lnk.url || '').trim().slice(0, 2048),
      variant: lnk.variant || 'secondary',
      openInNewTab: Boolean(lnk.openInNewTab),
    })),
    layout: sec.layout,
    isVisible: Boolean(sec.isVisible),
    ...(sec.isProtected ? { isProtected: true } : {}),
    ...(sec.dependencyNote ? { dependencyNote: sanitizeText(sec.dependencyNote, 240) } : {}),
    orderIndex: idx,
  }));
}

export async function savePageConfigDraftOrPublish(input: {
  mode: 'draft' | 'publish';
  pageKey: string;
  subpageKey: string;
  headerConfig: PortalPageHeaderConfig;
  sections: PageSectionBlock[];
  replaceDefaultContent: boolean;
  existingDraft?: PortalPageConfigRecord | null;
  existingPublished?: PortalPageConfigRecord | null;
  actorUid: string;
  actorEmail: string;
}): Promise<PortalPageConfigRecord> {
  const locationKey = buildPageLocationKey(input.pageKey, input.subpageKey);
  const { pageLabel, subpageLabel } = resolveDestinationLabels(
    input.pageKey,
    input.subpageKey,
  );
  const cleanHeader = sanitizeHeaderConfig(input.headerConfig);
  const cleanSections = sanitizeSections(input.sections);

  const serverRes = await postSettingsValidation<{
    ok: boolean;
    validatedAtISO: string;
    operatorName: string;
  }>('/api/settings/validate-page', {
    action: input.mode === 'publish' ? 'publish' : 'save_draft',
    pageKey: input.pageKey,
    subpageKey: input.subpageKey,
    headerConfig: cleanHeader,
    sections: cleanSections,
  });

  const operatorName = sanitizeText(serverRes.operatorName || input.actorEmail, 160);
  const prevVersion = Math.max(
    input.existingDraft?.version || 0,
    input.existingPublished?.version || 0,
  );
  const nextVersion = prevVersion + 1;

  const baseFields = {
    locationKey,
    pageKey: input.pageKey,
    subpageKey: input.subpageKey,
    pageLabel,
    subpageLabel,
    headerConfig: cleanHeader,
    sections: cleanSections,
    replaceDefaultContent: Boolean(input.replaceDefaultContent),
    version: nextVersion,
    updatedByUid: input.actorUid,
    updatedByName: operatorName,
    updatedAt: serverTimestamp(),
  };

  if (input.mode === 'draft') {
    const draftRef = doc(db, 'portalPageDrafts', locationKey);
    const existingSnap = await getDoc(draftRef).catch(() => null);
    const createdAtValue =
      existingSnap && existingSnap.exists() && existingSnap.data().createdAt
        ? existingSnap.data().createdAt
        : serverTimestamp();

    try {
      await setDoc(draftRef, {
        ...baseFields,
        status: 'draft',
        createdAt: createdAtValue,
      });
      await writeAuditLog({
        actorUid: input.actorUid,
        actorEmail: input.actorEmail,
        action: 'save_page_config_draft',
        module: 'settings',
        targetCollection: 'portalPageDrafts',
        targetId: locationKey,
        summary: `Borrador guardado para "${subpageLabel ? `${pageLabel} · ${subpageLabel}` : pageLabel}" (v${nextVersion}).`,
      });
      const fresh = await getDoc(draftRef);
      return fresh.data() as PortalPageConfigRecord;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `portalPageDrafts/${locationKey}`);
    }
  }

  // Modo Publicar: actualiza únicamente la página/subpágina publicada y sincroniza el borrador
  const pubRef = doc(db, 'portalPages', locationKey);
  const draftRef = doc(db, 'portalPageDrafts', locationKey);
  const [existingPubSnap, existingDraftSnap] = await Promise.all([
    getDoc(pubRef).catch(() => null),
    getDoc(draftRef).catch(() => null),
  ]);

  const pubCreatedAt =
    existingPubSnap && existingPubSnap.exists() && existingPubSnap.data().createdAt
      ? existingPubSnap.data().createdAt
      : serverTimestamp();
  const draftCreatedAt =
    existingDraftSnap && existingDraftSnap.exists() && existingDraftSnap.data().createdAt
      ? existingDraftSnap.data().createdAt
      : serverTimestamp();

  try {
    await setDoc(pubRef, {
      ...baseFields,
      status: 'published',
      publishedAtISO: serverRes.validatedAtISO,
      createdAt: pubCreatedAt,
    });
    await setDoc(draftRef, {
      ...baseFields,
      status: 'draft',
      publishedAtISO: serverRes.validatedAtISO,
      createdAt: draftCreatedAt,
    });
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'publish_page_config',
      module: 'settings',
      targetCollection: 'portalPages',
      targetId: locationKey,
      summary: `Publicada configuración visual de "${subpageLabel ? `${pageLabel} · ${subpageLabel}` : pageLabel}" (v${nextVersion}).`,
    });
    const fresh = await getDoc(pubRef);
    return fresh.data() as PortalPageConfigRecord;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `portalPages/${locationKey}`);
  }
}

export async function resetPublishedPageToDefault(input: {
  pageKey: string;
  subpageKey: string;
  actorUid: string;
  actorEmail: string;
}): Promise<void> {
  const locationKey = buildPageLocationKey(input.pageKey, input.subpageKey);
  const { pageLabel, subpageLabel } = resolveDestinationLabels(
    input.pageKey,
    input.subpageKey,
  );
  try {
    await Promise.all([
      deleteDoc(doc(db, 'portalPages', locationKey)).catch(() => undefined),
      deleteDoc(doc(db, 'portalPageDrafts', locationKey)).catch(() => undefined),
    ]);
    await writeAuditLog({
      actorUid: input.actorUid,
      actorEmail: input.actorEmail,
      action: 'reset_page_config',
      module: 'settings',
      targetCollection: 'portalPages',
      targetId: locationKey,
      summary: `Restablecida configuración predeterminada para "${subpageLabel ? `${pageLabel} · ${subpageLabel}` : pageLabel}".`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `portalPages/${locationKey}`);
  }
}
