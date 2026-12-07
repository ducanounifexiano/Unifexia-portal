import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { db } from '../config';
import { handleFirestoreError, OperationType } from '../errorHandler';
import {
  FIELD_LIMITS,
  generateSafeId,
  isSafeHttpUrl,
  isValidUsername,
  sanitizeText,
} from '../../validation/schemas';
import type {
  ApplicationHistoryEntry,
  ApplicationRecord,
  ApplicationType,
  AvatarPreset,
  CitizenRecord,
  DocumentAccessTier,
  DocumentRecord,
  InstitutionalStatusRecord,
  MemberDocTier,
  OfficialCommunicationRecord,
  UserAccountRecord,
} from '../../../types/portal';

function toMillis(ts: { toMillis?: () => number } | null | undefined): number {
  return ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0;
}

export async function updateSelfProfile(
  userRecord: UserAccountRecord,
  input: {
    username: string;
    displayName: string;
    avatarPreset: AvatarPreset;
    emailNotifications: boolean;
  },
): Promise<void> {
  const cleanUsername = input.username.trim();
  if (!isValidUsername(cleanUsername)) {
    throw new Error(
      'El nombre de usuario debe tener entre 3 y 40 caracteres (letras, números, punto, guion o guion bajo).',
    );
  }

  const cleanDisplayName = sanitizeText(input.displayName, FIELD_LIMITS.displayNameMax);
  if (!cleanDisplayName) {
    throw new Error('El nombre mostrado no puede quedar vacío.');
  }

  const nextDisplayName = userRecord.legalNameVerified
    ? userRecord.displayName
    : cleanDisplayName;

  const path = `users/${userRecord.uid}`;
  try {
    await updateDoc(doc(db, 'users', userRecord.uid), {
      username: cleanUsername,
      displayName: nextDisplayName,
      avatarPreset: input.avatarPreset,
      emailNotifications: input.emailNotifications,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchMyCitizenRecord(
  uid: string,
  citizenRecordId?: string,
): Promise<CitizenRecord | null> {
  if (citizenRecordId) {
    const path = `citizens/${citizenRecordId}`;
    try {
      const snap = await getDoc(doc(db, 'citizens', citizenRecordId));
      return snap.exists() ? (snap.data() as CitizenRecord) : null;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    }
  }
  const path = 'citizens';
  try {
    const q = query(collection(db, path), where('uid', '==', uid));
    const snap = await getDocs(q);
    return snap.empty ? null : (snap.docs[0].data() as CitizenRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMyApplications(uid: string): Promise<ApplicationRecord[]> {
  const path = 'applications';
  try {
    const q = query(collection(db, path), where('applicantUid', '==', uid));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as ApplicationRecord)
      .sort((a, b) => toMillis(b.updatedAt) - toMillis(a.updatedAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createApplication(input: {
  applicantUid: string;
  applicantName: string;
  type: ApplicationType;
  callId?: string;
  serviceId?: string;
  subject: string;
  statement: string;
  requestedLegalName?: string;
  attachmentUrls?: string[];
  formResponses?: Record<string, string | boolean>;
  asDraft?: boolean;
}): Promise<string> {
  const subject = sanitizeText(input.subject, FIELD_LIMITS.subjectMax);
  const statement = sanitizeText(input.statement, FIELD_LIMITS.statementMax);

  if (subject.length < FIELD_LIMITS.subjectMin) {
    throw new Error('El asunto debe contener al menos 3 caracteres.');
  }
  if (statement.length < FIELD_LIMITS.statementMin) {
    throw new Error('La exposición o detalle debe contener al menos 10 caracteres.');
  }

  const cleanAttachments = (input.attachmentUrls || [])
    .map((u) => u.trim())
    .filter(Boolean)
    .slice(0, 5);

  for (const url of cleanAttachments) {
    if (!isSafeHttpUrl(url)) {
      throw new Error('Todos los enlaces adjuntos deben ser URLs HTTP/HTTPS válidas.');
    }
  }

  const cleanResponses: Record<string, string | boolean> = {};
  if (input.formResponses) {
    for (const [k, v] of Object.entries(input.formResponses)) {
      const safeKey = sanitizeText(k, 80);
      if (!safeKey) continue;
      if (typeof v === 'boolean') {
        cleanResponses[safeKey] = v;
      } else {
        const rawStr = String(v ?? '');
        if (/^data:image\/(png|jpeg|webp);base64,/i.test(rawStr) && rawStr.length <= 120000) {
          cleanResponses[safeKey] = rawStr;
        } else {
          cleanResponses[safeKey] = sanitizeText(rawStr, 1500);
        }
      }
    }
  }

  const applicationId = generateSafeId('app');
  const status = input.asDraft ? 'draft' : 'submitted';
  const historyEntry: ApplicationHistoryEntry = {
    status,
    changedByUid: input.applicantUid,
    note: input.asDraft ? 'Borrador guardado por el solicitante.' : 'Solicitud enviada formalmente.',
    changedAtISO: new Date().toISOString(),
  };

  const payload = {
    applicationId,
    applicantUid: input.applicantUid,
    applicantName: sanitizeText(input.applicantName, FIELD_LIMITS.displayNameMax) || 'Solicitante',
    type: input.type,
    callId: sanitizeText(input.callId || '', FIELD_LIMITS.idMax),
    subject,
    statement,
    requestedLegalName: sanitizeText(input.requestedLegalName || '', FIELD_LIMITS.displayNameMax),
    attachmentUrls: cleanAttachments,
    status,
    adminObservations: '',
    reviewerUid: '',
    statusHistory: [historyEntry],
    ...(input.serviceId
      ? { serviceId: sanitizeText(input.serviceId, FIELD_LIMITS.idMax) }
      : {}),
    ...(Object.keys(cleanResponses).length > 0 ? { formResponses: cleanResponses } : {}),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const path = `applications/${applicationId}`;
  try {
    await setDoc(doc(db, 'applications', applicationId), payload);
    return applicationId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function resubmitOrUpdateApplication(
  existingApp: ApplicationRecord,
  input: {
    subject: string;
    statement: string;
    requestedLegalName?: string;
    attachmentUrls?: string[];
    formResponses?: Record<string, string | boolean>;
    submitNow: boolean;
  },
): Promise<void> {
  const subject = sanitizeText(input.subject, FIELD_LIMITS.subjectMax);
  const statement = sanitizeText(input.statement, FIELD_LIMITS.statementMax);
  if (subject.length < FIELD_LIMITS.subjectMin || statement.length < FIELD_LIMITS.statementMin) {
    throw new Error('Complete el asunto y el detalle con la longitud mínima requerida.');
  }

  const nextStatus = input.submitNow ? 'submitted' : 'draft';
  const nextHistory: ApplicationHistoryEntry[] = [
    ...existingApp.statusHistory.slice(-23),
    {
      status: nextStatus,
      changedByUid: existingApp.applicantUid,
      note: input.submitNow
        ? 'Solicitud reenviada / presentada por el solicitante.'
        : 'Borrador actualizado por el solicitante.',
      changedAtISO: new Date().toISOString(),
    },
  ];

  const cleanAttachments = (input.attachmentUrls || [])
    .map((u) => u.trim())
    .filter(Boolean)
    .slice(0, 5);

  const cleanResponses: Record<string, string | boolean> = {};
  if (input.formResponses) {
    for (const [k, v] of Object.entries(input.formResponses)) {
      const safeKey = sanitizeText(k, 80);
      if (!safeKey) continue;
      if (typeof v === 'boolean') {
        cleanResponses[safeKey] = v;
      } else {
        const rawStr = String(v ?? '');
        if (/^data:image\/(png|jpeg|webp);base64,/i.test(rawStr) && rawStr.length <= 120000) {
          cleanResponses[safeKey] = rawStr;
        } else {
          cleanResponses[safeKey] = sanitizeText(rawStr, 1500);
        }
      }
    }
  }

  const path = `applications/${existingApp.applicationId}`;
  try {
    await updateDoc(doc(db, 'applications', existingApp.applicationId), {
      subject,
      statement,
      requestedLegalName: sanitizeText(input.requestedLegalName || '', FIELD_LIMITS.displayNameMax),
      attachmentUrls: cleanAttachments,
      ...(input.formResponses ? { formResponses: cleanResponses } : {}),
      status: nextStatus,
      statusHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function cancelMyApplication(existingApp: ApplicationRecord): Promise<void> {
  const nextHistory: ApplicationHistoryEntry[] = [
    ...existingApp.statusHistory.slice(-23),
    {
      status: 'cancelled',
      changedByUid: existingApp.applicantUid,
      note: 'Solicitud cancelada por el usuario.',
      changedAtISO: new Date().toISOString(),
    },
  ];

  const path = `applications/${existingApp.applicationId}`;
  try {
    await updateDoc(doc(db, 'applications', existingApp.applicationId), {
      status: 'cancelled',
      statusHistory: nextHistory,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchMyDocuments(
  uid: string,
  isCitizen: boolean,
  allowedDocTiers: MemberDocTier[],
): Promise<DocumentRecord[]> {
  const results = new Map<string, DocumentRecord>();
  const path = 'documents';

  try {
    const ownedSnap = await getDocs(
      query(collection(db, path), where('ownerUid', '==', uid)),
    );
    ownedSnap.docs.forEach((d) => {
      const data = d.data() as DocumentRecord;
      results.set(data.documentId, data);
    });

    const tiersToFetch: DocumentAccessTier[] = [];
    if (isCitizen) {
      tiersToFetch.push('citizen');
    }
    for (const tier of allowedDocTiers) {
      if (tier !== 'citizen' && !tiersToFetch.includes(tier)) {
        tiersToFetch.push(tier);
      }
    }

    for (const tier of tiersToFetch) {
      const tierSnap = await getDocs(
        query(collection(db, path), where('accessTier', '==', tier)),
      );
      tierSnap.docs.forEach((d) => {
        const data = d.data() as DocumentRecord;
        results.set(data.documentId, data);
      });
    }

    return Array.from(results.values()).sort(
      (a, b) => toMillis(b.createdAt) - toMillis(a.createdAt),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchCitizenCommunications(): Promise<OfficialCommunicationRecord[]> {
  const path = 'communications';
  try {
    const q = query(
      collection(db, path),
      where('status', '==', 'published'),
      where('audience', '==', 'citizens'),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as OfficialCommunicationRecord)
      .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchActiveInstitutionalStatuses(): Promise<
  InstitutionalStatusRecord[]
> {
  const path = 'institutionalStatuses';
  try {
    const q = query(collection(db, path), where('isActive', '==', true));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as InstitutionalStatusRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

