import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
} from 'firebase/firestore';
import { db } from '../config';
import { handleFirestoreError, OperationType } from '../errorHandler';
import { isCommunicationPublicPortalVisible } from '../../communicationsLogic';
import { normalizeVerificationCodeId } from '../../documentLabels';
import { buildDocumentNumberLookupKey } from '../../documentUtils/documentFormats';
import { isVerificationServiceRecord } from '../../institutionalServicesCatalog';
import {
  isNewsArticlePubliclyVisible,
  normalizeLegacyNewsArticle,
} from '../../newspaperLogic';
import {
  normalizeInstitutionalBrandName,
  normalizePortalConfigBrand,
} from '../../portalTheme';
import type {
  AuthorityRecord,
  DirectorySection,
  DocumentVerificationRecord,
  InstitutionalCallRecord,
  InstitutionalServiceRecord,
  LawOrDecreeRecord,
  NewsArticleRecord,
  OfficialCommunicationRecord,
  PortalConfigRecord,
  PublicDirectoryEntry,
} from '../../../types/portal';

function toMillis(ts: { toMillis?: () => number } | null | undefined): number {
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

function normalizeVerificationBrand(
  record: DocumentVerificationRecord,
): DocumentVerificationRecord {
  return {
    ...record,
    title: normalizeInstitutionalBrandName(record.title) || record.title,
    issuingAuthority:
      normalizeInstitutionalBrandName(record.issuingAuthority) ||
      record.issuingAuthority,
  };
}

export async function fetchPublicPortalConfig(): Promise<PortalConfigRecord | null> {
  const path = 'portalConfig/public';
  try {
    const snap = await getDoc(doc(db, 'portalConfig', 'public'));
    return snap.exists()
      ? normalizePortalConfigBrand(snap.data() as PortalConfigRecord)
      : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchPublishedNews(): Promise<NewsArticleRecord[]> {
  const path = 'newsArticles';
  try {
    const q = query(collection(db, path), where('status', '==', 'published'));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const art = normalizeLegacyNewsArticle(d.data() as NewsArticleRecord);
        return {
          ...art,
          headline: normalizeInstitutionalBrandName(art.headline) || art.headline,
          subtitle: normalizeInstitutionalBrandName(art.subtitle),
          leadSummary:
            art.leadSummary !== undefined
              ? normalizeInstitutionalBrandName(art.leadSummary)
              : undefined,
          content: normalizeInstitutionalBrandName(art.content),
          authorOrDepartment:
            normalizeInstitutionalBrandName(art.authorOrDepartment) ||
            art.authorOrDepartment,
        };
      })
      .filter((art) => isNewsArticlePubliclyVisible(art))
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublishedCommunications(): Promise<OfficialCommunicationRecord[]> {
  const path = 'communications';
  try {
    const q = query(
      collection(db, path),
      where('status', '==', 'published'),
      where('audience', '==', 'public'),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const comm = d.data() as OfficialCommunicationRecord;
        return {
          ...comm,
          title: normalizeInstitutionalBrandName(comm.title) || comm.title,
          body: normalizeInstitutionalBrandName(comm.body),
          issuingAuthority:
            normalizeInstitutionalBrandName(comm.issuingAuthority) ||
            comm.issuingAuthority,
          issuerEntityName:
            comm.issuerEntityName !== undefined
              ? normalizeInstitutionalBrandName(comm.issuerEntityName) ||
                comm.issuerEntityName
              : undefined,
        };
      })
      .filter((comm) => isCommunicationPublicPortalVisible(comm))
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublishedLaws(): Promise<LawOrDecreeRecord[]> {
  const path = 'lawsAndDecrees';
  try {
    const q = query(
      collection(db, path),
      where('status', 'in', ['published', 'repealed']),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const law = d.data() as LawOrDecreeRecord;
        return {
          ...law,
          title: normalizeInstitutionalBrandName(law.title) || law.title,
          summary: normalizeInstitutionalBrandName(law.summary),
          issuingAuthority:
            normalizeInstitutionalBrandName(law.issuingAuthority) ||
            law.issuingAuthority,
          powerOrBody:
            normalizeInstitutionalBrandName(law.powerOrBody) || law.powerOrBody,
        };
      })
      .sort((a, b) => (b.publicationDate || '').localeCompare(a.publicationDate || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublicDirectory(
  section?: DirectorySection,
): Promise<PublicDirectoryEntry[]> {
  const path = 'publicDirectory';
  try {
    const q = section
      ? query(
          collection(db, path),
          where('isAuthorizedPublic', '==', true),
          where('section', '==', section),
        )
      : query(collection(db, path), where('isAuthorizedPublic', '==', true));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const entry = d.data() as PublicDirectoryEntry;
        return {
          ...entry,
          structureGroup:
            normalizeInstitutionalBrandName(entry.structureGroup) ||
            entry.structureGroup,
          titleOrPosition:
            normalizeInstitutionalBrandName(entry.titleOrPosition) ||
            entry.titleOrPosition,
          categoryOrRank: normalizeInstitutionalBrandName(entry.categoryOrRank),
          notes: normalizeInstitutionalBrandName(entry.notes),
        };
      })
      .sort((a, b) => a.orderIndex - b.orderIndex);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublicAuthorities(): Promise<AuthorityRecord[]> {
  const path = 'authorities';
  try {
    const q = query(collection(db, path), where('isPublic', '==', true));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const authRec = d.data() as AuthorityRecord;
        return {
          ...authRec,
          name: normalizeInstitutionalBrandName(authRec.name) || authRec.name,
          description: normalizeInstitutionalBrandName(authRec.description),
        };
      })
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublicCalls(): Promise<InstitutionalCallRecord[]> {
  const path = 'calls';
  try {
    const q = query(collection(db, path), where('status', 'in', ['published', 'open', 'closed']));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const callRec = d.data() as InstitutionalCallRecord;
        return {
          ...callRec,
          title: normalizeInstitutionalBrandName(callRec.title) || callRec.title,
          description: normalizeInstitutionalBrandName(callRec.description),
          requirements: normalizeInstitutionalBrandName(callRec.requirements),
          responsibleBody:
            callRec.responsibleBody !== undefined
              ? normalizeInstitutionalBrandName(callRec.responsibleBody) ||
                callRec.responsibleBody
              : undefined,
        };
      })
      .sort((a, b) => (b.openDate || '').localeCompare(a.openDate || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchPublicInstitutionalServices(): Promise<
  InstitutionalServiceRecord[]
> {
  const path = 'institutionalServices';
  try {
    const q = query(collection(db, path), where('isPubliclyVisible', '==', true));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const svc = d.data() as InstitutionalServiceRecord;
        return {
          ...svc,
          title: normalizeInstitutionalBrandName(svc.title) || svc.title,
          eyebrow: normalizeInstitutionalBrandName(svc.eyebrow),
          summary: normalizeInstitutionalBrandName(svc.summary),
          requirementsNote: normalizeInstitutionalBrandName(svc.requirementsNote),
          responsibleBody:
            normalizeInstitutionalBrandName(svc.responsibleBody) ||
            svc.responsibleBody,
        };
      })
      .filter((svc) => !isVerificationServiceRecord(svc))
      .sort((a, b) => a.orderIndex - b.orderIndex);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export type DocumentVerificationMatchResult =
  | { outcome: 'not_found' }
  | { outcome: 'code_mismatch'; record: DocumentVerificationRecord }
  | { outcome: 'matched'; record: DocumentVerificationRecord };

const SAFE_LOOKUP_ID_PATTERN = /^[a-zA-Z0-9_-]{2,80}$/;

function recordsMatchIdentifiers(
  record: DocumentVerificationRecord,
  expected: { folio?: string; documentNumber?: string; verificationCode?: string },
): boolean {
  if (
    expected.folio &&
    record.folio.trim().toUpperCase() !== expected.folio.trim().toUpperCase()
  ) {
    return false;
  }
  if (
    expected.documentNumber &&
    (record.documentNumber || '').replace(/\s+/g, ' ').trim().toUpperCase() !==
      expected.documentNumber.replace(/\s+/g, ' ').trim().toUpperCase()
  ) {
    return false;
  }
  if (
    expected.verificationCode &&
    record.verificationCode.trim().toUpperCase() !==
      normalizeVerificationCodeId(expected.verificationCode)
  ) {
    return false;
  }
  return true;
}

export async function verifyDocumentByIdentifier(input: {
  folio?: string;
  documentNumber?: string;
  verificationCode?: string;
}): Promise<DocumentVerificationMatchResult> {
  const cleanFolio = (input.folio || '').trim();
  const cleanDocNumber = (input.documentNumber || '').replace(/\s+/g, ' ').trim();
  const cleanCode = (input.verificationCode || '').trim().toUpperCase();

  if (!cleanFolio && !cleanDocNumber && !cleanCode) {
    return { outcome: 'not_found' };
  }

  // Búsqueda con un solo identificador en folio (puede contener folio, número de documento o código)
  if (cleanFolio && !cleanDocNumber && !cleanCode) {
    if (SAFE_LOOKUP_ID_PATTERN.test(cleanFolio)) {
      const folioPath = `documentVerifications/${cleanFolio}`;
      try {
        const folioSnap = await getDoc(doc(db, 'documentVerifications', cleanFolio));
        if (folioSnap.exists()) {
          return {
            outcome: 'matched',
            record: normalizeVerificationBrand(
              folioSnap.data() as DocumentVerificationRecord,
            ),
          };
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, folioPath);
      }
    }

    const docNumKey = buildDocumentNumberLookupKey(cleanFolio);
    if (docNumKey && SAFE_LOOKUP_ID_PATTERN.test(docNumKey)) {
      const numPath = `documentVerificationNumbers/${docNumKey}`;
      try {
        const numSnap = await getDoc(doc(db, 'documentVerificationNumbers', docNumKey));
        if (numSnap.exists()) {
          return {
            outcome: 'matched',
            record: normalizeVerificationBrand(
              numSnap.data() as DocumentVerificationRecord,
            ),
          };
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, numPath);
      }
    }

    const codeKey = normalizeVerificationCodeId(cleanFolio);
    if (SAFE_LOOKUP_ID_PATTERN.test(codeKey)) {
      const codePath = `documentVerificationCodes/${codeKey}`;
      try {
        const codeSnap = await getDoc(doc(db, 'documentVerificationCodes', codeKey));
        if (codeSnap.exists()) {
          return {
            outcome: 'matched',
            record: normalizeVerificationBrand(
              codeSnap.data() as DocumentVerificationRecord,
            ),
          };
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, codePath);
      }
    }

    return { outcome: 'not_found' };
  }

  const foundRecords: DocumentVerificationRecord[] = [];

  if (cleanFolio) {
    if (SAFE_LOOKUP_ID_PATTERN.test(cleanFolio)) {
      const folioPath = `documentVerifications/${cleanFolio}`;
      try {
        const folioSnap = await getDoc(doc(db, 'documentVerifications', cleanFolio));
        if (folioSnap.exists()) {
          foundRecords.push(
            normalizeVerificationBrand(folioSnap.data() as DocumentVerificationRecord),
          );
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, folioPath);
      }
    }
  }

  if (cleanDocNumber) {
    const docNumKey = buildDocumentNumberLookupKey(cleanDocNumber);
    if (docNumKey && SAFE_LOOKUP_ID_PATTERN.test(docNumKey)) {
      const numPath = `documentVerificationNumbers/${docNumKey}`;
      try {
        const numSnap = await getDoc(doc(db, 'documentVerificationNumbers', docNumKey));
        if (numSnap.exists()) {
          foundRecords.push(
            normalizeVerificationBrand(numSnap.data() as DocumentVerificationRecord),
          );
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, numPath);
      }
    }
  }

  if (cleanCode) {
    const codeKey = normalizeVerificationCodeId(cleanCode);
    if (SAFE_LOOKUP_ID_PATTERN.test(codeKey)) {
      const codePath = `documentVerificationCodes/${codeKey}`;
      try {
        const codeSnap = await getDoc(doc(db, 'documentVerificationCodes', codeKey));
        if (codeSnap.exists()) {
          foundRecords.push(
            normalizeVerificationBrand(codeSnap.data() as DocumentVerificationRecord),
          );
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, codePath);
      }
    }
  }

  if (foundRecords.length === 0) {
    return { outcome: 'not_found' };
  }

  const primaryRecord = foundRecords[0];
  const allSameDoc = foundRecords.every(
    (rec) => rec.documentId === primaryRecord.documentId,
  );
  if (
    !allSameDoc ||
    !recordsMatchIdentifiers(primaryRecord, {
      folio: cleanFolio || undefined,
      documentNumber: cleanDocNumber || undefined,
      verificationCode: cleanCode || undefined,
    })
  ) {
    return { outcome: 'code_mismatch', record: primaryRecord };
  }

  return { outcome: 'matched', record: primaryRecord };
}

export async function verifyDocumentByFolio(
  rawFolio: string,
): Promise<DocumentVerificationRecord | null> {
  const res = await verifyDocumentByIdentifier({ folio: rawFolio });
  return res.outcome === 'matched' ? res.record : null;
}
