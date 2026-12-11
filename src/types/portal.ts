import type { Timestamp } from 'firebase/firestore';

export type AccountCategory =
  | 'registered_user'
  | 'citizenship_applicant'
  | 'approved_citizen'
  | 'restricted'
  | 'suspended'
  | 'institutional_member';

export type AvatarPreset =
  | 'crest-neutral'
  | 'crest-lapis'
  | 'crest-bronze'
  | 'crest-forest';

export type InstitutionalMemberSectionKey =
  | 'political'
  | 'diplomatic'
  | 'military'
  | 'noble'
  | 'religious'
  | 'royal';

export type MemberDocTier =
  | 'citizen'
  | 'political'
  | 'diplomatic'
  | 'military'
  | 'noble'
  | 'religious'
  | 'royal'
  | 'clergy';

export type AdminModuleKey =
  | 'dashboard'
  | 'applications'
  | 'documents'
  | 'laws'
  | 'calls'
  | 'newspaper'
  | 'communications'
  | 'documentary_office'
  | 'authorities'
  | 'registry'
  | 'statuses'
  | 'settings';

export type AdminGranularPermissionKey =
  | 'manageIssuersAndSeals'
  | 'createIssuingActors'
  | 'editIssuingActors'
  | 'registerGraphicSignatures'
  | 'editGraphicSignatures'
  | 'registerInstitutionalSeals'
  | 'editInstitutionalSeals'
  | 'suspendReactivateIssuingResources'
  | 'deleteIssuingResources'
  | 'viewIssuingHistory'
  | 'manageDocumentServices'
  | 'issueManualDocuments'
  | 'approveDocuments'
  | 'annulDocuments'
  | 'reissueDocuments'
  | 'manageCalls'
  | 'evaluateCalls'
  | 'publishCallResults'
  | 'editNewspaperArticles'
  | 'reviewApproveNewspaper'
  | 'publishScheduleNewspaper'
  | 'manageNewspaperCatalog'
  | 'manageNewspaperFrontpage'
  | 'editCommunications'
  | 'reviewApproveCommunications'
  | 'publishScheduleCommunications'
  | 'manageCommunicationAudiences'
  | 'manageCommunicationCatalog';

export type AdminGranularPermissions = Record<AdminGranularPermissionKey, boolean>;

export interface UserAccountRecord {
  uid: string;
  username: string;
  displayName: string;
  legalNameVerified: boolean;
  email: string;
  avatarPreset: AvatarPreset;
  accountCategory: AccountCategory;
  institutionalStatusId: string;
  institutionalStatusLabel: string;
  institutionalStatusIds?: string[];
  allowedDocTiers: MemberDocTier[];
  isCitizen: boolean;
  citizenRecordId: string;
  preferredLocale: 'es';
  emailNotifications: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type AdminCategory =
  | 'master_admin'
  | 'technical_admin'
  | 'governmental_admin'
  | 'honorific_admin';

export type AdminAccountNature = 'institutional' | 'personal_holder';

export type AdminLegacyRoleLevel = AdminCategory | 'administrator' | 'super_admin';

export interface AdminRegistryRecord {
  uid: string;
  email: string;
  displayName: string;
  accountType?: 'administrative_institutional';
  accountNature?: AdminAccountNature;
  adminCategory?: AdminCategory;
  roleLevel: AdminLegacyRoleLevel;
  institutionalIdentifier?: string;
  description?: string;
  administrativeRole?: string;
  associatedEntityName?: string;
  linkedUserUid?: string;
  linkedUsername?: string;
  assignmentJustification?: string;
  operatorName?: string;
  operatorEmail?: string;
  operatorRoleNote?: string;
  isActive: boolean;
  modules: Partial<Record<AdminModuleKey | 'services', boolean>>;
  granularPermissions?: Partial<AdminGranularPermissions>;
  grantedByUid: string;
  grantedAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface SystemSetupPublicStatus {
  setupId: 'publicStatus';
  setupLocked: boolean;
  updatedAt: Timestamp | null;
}

export interface SystemAdminBootstrapRecord {
  setupId: 'adminBootstrap';
  setupLocked: boolean;
  masterAdminUid: string;
  masterAdminEmail: string;
  initializedByOperatorName: string;
  initializedByOperatorEmail: string;
  initializedAtISO: string;
  recoveryEnabled: boolean;
  recoveryEmail: string;
  lastRecoveredAtISO?: string;
  updatedAt: Timestamp | null;
}

export type AffiliationCategory =
  | 'civil'
  | 'nobility'
  | 'clergy'
  | 'government'
  | 'ducanes_forces'
  | 'anpesj';

export interface CitizenRecord {
  citizenId: string;
  uid: string;
  registryNumber: string;
  verifiedFullName: string;
  institutionalStatusId: string;
  institutionalStatusLabel: string;
  affiliationCategory: AffiliationCategory;
  titlesOrRanks: string[];
  isPubliclyListed: boolean;
  approvedByUid: string;
  approvedAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type DirectorySection =
  | 'nobility'
  | 'clergy'
  | 'government'
  | 'anpesj'
  | 'ducanes_forces';

export interface PublicDirectoryEntry {
  entryId: string;
  section: DirectorySection;
  structureGroup: string;
  titleOrPosition: string;
  holderName: string;
  categoryOrRank: string;
  orderIndex: number;
  notes: string;
  isAuthorizedPublic: boolean;
  updatedByUid: string;
  updatedAt: Timestamp | null;
}

export type AuthorityBodyType =
  | 'power_1'
  | 'power_2'
  | 'power_3'
  | 'power_4'
  | 'anpesj'
  | 'ducano'
  | 'vicepresidente'
  | 'congreso_ducanes'
  | 'consejo_judicial'
  | 'consejo_samaritano'
  | 'rectoria'
  | 'rectoria_politica_registro_democracia'
  | 'noble_house'
  | 'clergy_office'
  | 'military_command'
  | 'other_authority';

export interface AuthorityRecord {
  authorityId: string;
  name: string;
  bodyType: AuthorityBodyType;
  isAdministrativeDepartment: boolean;
  holderUid: string;
  holderDisplayName: string;
  description: string;
  isActive: boolean;
  isPublic: boolean;
  updatedByUid: string;
  updatedAt: Timestamp | null;
}

export type InstitutionalStatusValidityMode = 'indefinite' | 'fixed_term';

export type InstitutionalStatusAssignmentMode = 'manual' | 'automatic' | 'both';

export type InstitutionalStatusAutoEventType =
  | 'document_issued'
  | 'application_approved'
  | 'citizenship_approved';

export type InstitutionalStatusAutoReversalRule =
  | 'keep_history_and_revoke'
  | 'flag_review'
  | 'keep_active';

export interface InstitutionalStatusAccessConditions {
  requireVerifiedAccount: boolean;
  requireApprovedCitizenship: boolean;
  allowedAccountCategories: AccountCategory[];
  requiredExistingStatusIds: string[];
  notes: string;
}

export interface InstitutionalStatusAutomaticRule {
  enabled: boolean;
  eventType: InstitutionalStatusAutoEventType;
  serviceId: string;
  serviceName: string;
  applicationType: ApplicationType | '';
  preventDuplicates: boolean;
  onEventReversed: InstitutionalStatusAutoReversalRule;
}

export interface InstitutionalStatusModificationEntry {
  changedAtISO: string;
  changedByUid: string;
  changedByName: string;
  summary: string;
}

export interface InstitutionalStatusRecord {
  statusId: string;
  code: string;
  name: string;
  category: 'citizenship' | 'nobility' | 'clergy' | 'military' | 'government' | 'sanction';
  grantsMemberDocTiers: MemberDocTier[];
  grantsInstitutionalSections?: InstitutionalMemberSectionKey[];
  description: string;
  isActive: boolean;
  validityMode?: InstitutionalStatusValidityMode;
  defaultValidityDays?: number;
  additionalConfig?: {
    displayPriority?: number;
    requiresPublicVerification?: boolean;
    technicalNotes?: string;
  };
  accessConditions?: InstitutionalStatusAccessConditions;
  assignmentMode?: InstitutionalStatusAssignmentMode;
  automaticRule?: InstitutionalStatusAutomaticRule;
  modificationHistory?: InstitutionalStatusModificationEntry[];
  createdByUid?: string;
  createdByName?: string;
  createdAtISO?: string;
  updatedAt: Timestamp | null;
}

export type StatusAssignmentLifecycle = 'active' | 'suspended' | 'expired' | 'revoked';

export interface StatusAssignmentHistoryEntry {
  action:
    | 'granted'
    | 'suspended'
    | 'reactivated'
    | 'revoked'
    | 'expired'
    | 'review_flagged';
  atISO: string;
  byUid: string;
  byName: string;
  origin: 'manual' | 'automatic';
  note: string;
}

export interface StatusAssignmentRecord {
  assignmentId: string;
  uid: string;
  username: string;
  accountDisplayName: string;
  statusId: string;
  statusCode: string;
  statusNameSnapshot: string;
  grantsSectionsSnapshot: InstitutionalMemberSectionKey[];
  grantsCitizenTierSnapshot: boolean;
  origin: 'manual' | 'automatic';
  status: StatusAssignmentLifecycle;
  grantedByUid: string;
  grantedByName: string;
  triggerEventType?: InstitutionalStatusAutoEventType;
  triggerReferenceId?: string;
  triggerDocumentFolio?: string;
  triggerServiceId?: string;
  eventDedupeKey?: string;
  reason: string;
  validFromISO: string;
  validUntilISO: string;
  revokedAtISO?: string;
  revokedByUid?: string;
  revokedByName?: string;
  revokeReason?: string;
  reviewFlagged?: boolean;
  reviewFlagNote?: string;
  history: StatusAssignmentHistoryEntry[];
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type ApplicationType =
  | 'citizenship'
  | 'identity_correction'
  | 'documentation'
  | 'nobility'
  | 'clergy'
  | 'ducanes_forces'
  | 'call_submission'
  | 'general';

export type ApplicationStatus =
  | 'draft'
  | 'submitted'
  | 'under_review'
  | 'info_requested'
  | 'approved'
  | 'rejected'
  | 'cancelled';

export interface ApplicationHistoryEntry {
  status: ApplicationStatus;
  changedByUid: string;
  note: string;
  changedAtISO: string;
}

export interface CallEvaluationCriterionScore {
  criterionId: string;
  criterionName: string;
  score: number;
  maxScore: number;
  comment?: string;
}

export type CallEvaluationDecision =
  | 'pending'
  | 'recommended'
  | 'selected'
  | 'not_selected';

export interface ApplicationRecord {
  applicationId: string;
  applicantUid: string;
  applicantName: string;
  type: ApplicationType;
  callId: string;
  subject: string;
  statement: string;
  requestedLegalName: string;
  attachmentUrls: string[];
  status: ApplicationStatus;
  adminObservations: string;
  reviewerUid: string;
  statusHistory: ApplicationHistoryEntry[];
  isAssistedThirdParty?: boolean;
  submittedByAdminUid?: string;
  submittedByOperatorName?: string;
  submittedByOperatorEmail?: string;
  beneficiaryFullName?: string;
  beneficiaryReference?: string;
  beneficiaryTargetUid?: string;
  linkedDocumentId?: string;
  serviceId?: string;
  formResponses?: Record<string, string | boolean>;
  evaluationScores?: CallEvaluationCriterionScore[];
  evaluationTotal?: number;
  evaluationNotes?: string;
  evaluationDecision?: CallEvaluationDecision;
  evaluatedByUid?: string;
  evaluatedByName?: string;
  evaluatedAtISO?: string;
  publishedResultVisible?: boolean;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

/**
 * Tipos compartidos para formularios dinámicos y ubicaciones de destino
 * (usados de manera independiente por Documentación y Convocatorias).
 */
export type DynamicFormFieldType =
  | 'short_text'
  | 'text'
  | 'long_text'
  | 'number'
  | 'date'
  | 'select'
  | 'multi_select'
  | 'radio'
  | 'checkbox'
  | 'country_list'
  | 'nationality_list'
  | 'file'
  | 'photo'
  | 'handwritten_signature'
  | 'email'
  | 'phone'
  | 'address';

export interface DynamicFormSection {
  sectionId: string;
  title: string;
  description?: string;
  orderIndex: number;
}

export interface DynamicFormFieldCondition {
  fieldKey: string;
  operator: 'equals' | 'not_equals' | 'contains' | 'not_empty';
  value?: string;
}

export interface DynamicFormField {
  fieldId: string;
  label: string;
  variableKey: string;
  type: DynamicFormFieldType;
  required: boolean;
  placeholder?: string;
  helpText?: string;
  options?: string[];
  sectionId?: string;
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  pattern?: string;
  showIf?: DynamicFormFieldCondition;
  orderIndex?: number;
}

export type TargetLocationScope =
  | 'public_page'
  | 'public_section'
  | 'member_space'
  | 'admin_private';

export interface TargetLocationEntry {
  scope: TargetLocationScope;
  routeKey: string;
  subpageKey?: string;
  label: string;
  allowedAccountCategories?: AccountCategory[];
}

/**
 * Tipos heredados de `institutionalServices` conservados únicamente como referencia
 * de lectura/migración sin pérdida de datos históricos.
 */
export type CatalogServiceSectionScope =
  | 'ciudadania'
  | 'nobleza'
  | 'clero'
  | 'fuerzas-ducanes'
  | 'general';

export type ServiceSectionScope = CatalogServiceSectionScope | 'verificar';
export type ServiceAvailabilityStatus = 'available' | 'limited' | 'suspended';

export interface InstitutionalServiceRecord {
  serviceId: string;
  code: string;
  title: string;
  section: ServiceSectionScope;
  applicationType: ApplicationType | 'public_verification';
  targetPath: string;
  ctaLabel: string;
  eyebrow: string;
  summary: string;
  requirementsNote: string;
  responsibleBody: string;
  availabilityStatus: ServiceAvailabilityStatus;
  isPubliclyVisible: boolean;
  orderIndex: number;
  updatedByUid: string;
  updatedAt: Timestamp | null;
}

/**
 * CENTRO DE FIRMAS Y SELLOS (antes Oficina Documental)
 */
export type IssuingActorType = 'authority' | 'entity' | 'institution';
export type IssuingResourceStatus =
  | 'active'
  | 'disabled'
  | 'suspended'
  | 'revoked'
  | 'expired'
  | 'archived';

export interface ResourceModificationEntry {
  action: string;
  status: IssuingResourceStatus | 'updated';
  note: string;
  changedByUid: string;
  changedByName: string;
  changedAtISO: string;
}

export interface GraphicResourceVersionEntry {
  versionId: string;
  resourceType: 'signature' | 'seal';
  resourceId: string;
  ownerActorId: string;
  versionNumber: number;
  captureMethod: 'drawn_canvas' | 'uploaded_cleaned';
  originalFileUrl: string;
  transparentPngUrl: string;
  imageDataUrl: string;
  storagePath: string;
  reason: string;
  createdByUid: string;
  createdByName: string;
  createdAtISO: string;
  createdAt?: Timestamp | null;
}

export interface IssuingActorRecord {
  actorId: string;
  actorType: IssuingActorType;
  code: string;
  name: string;
  officialTitle: string;
  holderName: string;
  parentEntityId: string;
  parentEntityName: string;
  linkedAuthorityRecordId: string;
  description: string;
  complementaryInfo?: string;
  status: 'active' | 'disabled' | 'suspended' | 'revoked' | 'archived';
  registeredAtISO?: string;
  statusReason?: string;
  statusChangedAtISO?: string;
  statusChangedByUid?: string;
  statusChangedByName?: string;
  modificationHistory: ResourceModificationEntry[];
  createdByUid: string;
  updatedByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface GraphicSignatureRecord {
  signatureId: string;
  ownerActorId: string;
  ownerActorType: IssuingActorType;
  ownerName: string;
  ownerTitle: string;
  label: string;
  description?: string;
  captureMethod: 'drawn_canvas' | 'uploaded_cleaned';
  originalFileUrl: string;
  transparentPngUrl: string;
  imageDataUrl: string;
  storagePath: string;
  isCryptographic: false;
  status: IssuingResourceStatus;
  validFrom: string;
  validUntil: string;
  usageConditions: string;
  allowedDocumentCategories: DocumentCategory[];
  registeredAtISO?: string;
  currentVersionNumber?: number;
  graphicVersionsCount?: number;
  lastGraphicReplacedAtISO?: string;
  statusReason?: string;
  statusChangedAtISO?: string;
  suspendedAtISO?: string;
  revokedAtISO?: string;
  statusChangedByUid?: string;
  statusChangedByName?: string;
  modificationHistory: ResourceModificationEntry[];
  createdByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface InstitutionalSealRecord {
  sealId: string;
  ownerActorId: string;
  ownerActorType: IssuingActorType;
  ownerName: string;
  label: string;
  purpose: string;
  description: string;
  originalFileUrl: string;
  transparentPngUrl: string;
  imageDataUrl: string;
  storagePath: string;
  status: IssuingResourceStatus;
  validFrom: string;
  validUntil: string;
  usageConditions: string;
  allowedDocumentCategories: DocumentCategory[];
  registeredAtISO?: string;
  currentVersionNumber?: number;
  graphicVersionsCount?: number;
  lastGraphicReplacedAtISO?: string;
  statusReason?: string;
  statusChangedAtISO?: string;
  suspendedAtISO?: string;
  revokedAtISO?: string;
  statusChangedByUid?: string;
  statusChangedByName?: string;
  modificationHistory: ResourceModificationEntry[];
  createdByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type IssuingCenterResourceType = 'actor' | 'signature' | 'seal';

export type IssuingCenterOperationType =
  | 'create'
  | 'update'
  | 'image_replace'
  | 'owner_change'
  | 'disable'
  | 'suspend'
  | 'reactivate'
  | 'revoke'
  | 'archive'
  | 'delete';

export interface IssuingCenterHistoryEntry {
  entryId: string;
  resourceType: IssuingCenterResourceType;
  resourceId: string;
  resourceLabel: string;
  ownerActorId: string;
  ownerActorName: string;
  operation: IssuingCenterOperationType;
  previousStatus: string;
  newStatus: string;
  reason: string;
  details: string;
  adminAccountUid: string;
  adminAccountLabel: string;
  operatorName: string;
  operatorEmail: string;
  timestampISO: string;
  createdAt: Timestamp | null;
}

export interface IssuingDependencyDetailItem {
  category:
    | 'service'
    | 'document'
    | 'institutional_doc'
    | 'downloadable_doc'
    | 'communication'
    | 'doc_type'
    | 'child_actor'
    | 'pending_operation';
  id: string;
  label: string;
  status: string;
  reference?: string;
}

export interface IssuingCenterDependencyReport {
  canDelete: boolean;
  canReassignRelation?: boolean;
  resourceType: IssuingCenterResourceType;
  resourceId: string;
  historicalUsageCount: number;
  activeServiceCount: number;
  childActorCount: number;
  signatureCount: number;
  sealCount: number;
  communicationCount: number;
  institutionalDocCount: number;
  downloadableDocCount: number;
  docTypeCount: number;
  pendingOperationCount?: number;
  resourceUsageCounts?: Record<string, number>;
  details?: IssuingDependencyDetailItem[];
  reasons: string[];
}

/**
 * MÓDULO DOCUMENTACIÓN (Servicios Documentales, Diseñador, Emisión y Trazabilidad)
 */
export type OfficialDocumentCategory =
  | 'civil'
  | 'political'
  | 'diplomatic'
  | 'military'
  | 'noble'
  | 'religious'
  | 'royal';

export type LegacyDocumentCategory =
  | 'citizen_credential'
  | 'certificate'
  | 'resolution'
  | 'clergy'
  | 'institutional';

export type DocumentCategory = OfficialDocumentCategory | LegacyDocumentCategory;

export type DocumentAccessTier = 'public' | 'private_owner' | MemberDocTier;

export type DocServiceStatus =
  | 'created'
  | 'configured'
  | 'enabled'
  | 'published'
  | 'disabled'
  | 'archived';

export type DocEmissionMode =
  | 'manual'
  | 'automatic'
  | 'immediate_after_approval'
  | 'semi_automatic';

export type DocumentTemplateElementKind =
  | 'text'
  | 'variable'
  | 'image'
  | 'signature'
  | 'seal'
  | 'qr';

export type DocumentFontFamily =
  | 'serif'
  | 'sans'
  | 'mono'
  | 'garamond'
  | 'palatino'
  | 'baskerville'
  | 'georgia'
  | 'times'
  | 'helvetica'
  | 'courier';

export type DocumentTemplatePagePreset =
  | 'A4'
  | 'Carta'
  | 'Oficio'
  | 'Certificado'
  | 'Credencial'
  | 'custom';

export interface DocumentTemplateElement {
  elementId: string;
  pageId?: string;
  kind: DocumentTemplateElementKind;
  label: string;
  content: string;
  variableToken: string;
  resourceId?: string;
  imageUrl?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize?: number;
  fontWeight?: 'normal' | 'semibold' | 'bold';
  fontStyle?: 'normal' | 'italic';
  textDecoration?: 'none' | 'underline';
  lineHeight?: number;
  letterSpacing?: number;
  zIndex?: number;
  locked?: boolean;
  fontFamily?: DocumentFontFamily;
  color?: string;
  align?: 'left' | 'center' | 'right';
}

export interface DocumentTemplatePage {
  pageId: string;
  label: string;
  preset: DocumentTemplatePagePreset;
  pageOrientation: 'portrait' | 'landscape';
  widthMm: number;
  heightMm: number;
  marginMm: number;
  backgroundColor: string;
  backgroundUrl: string;
  backgroundFit?: 'cover' | 'contain' | 'fill';
  elements: DocumentTemplateElement[];
}

export interface DocumentTemplateVersionSnapshot {
  version: number;
  savedAtISO: string;
  savedByUid: string;
  note?: string;
  pages: DocumentTemplatePage[];
}

export interface DocumentTemplateConfig {
  pageSize?: DocumentTemplatePagePreset;
  pageOrientation: 'portrait' | 'landscape';
  widthMm: number;
  heightMm: number;
  marginMm?: number;
  backgroundUrl: string;
  backgroundColor: string;
  backgroundFit?: 'cover' | 'contain' | 'fill';
  elements: DocumentTemplateElement[];
  pages?: DocumentTemplatePage[];
  templateVersion?: number;
  templateVersions?: DocumentTemplateVersionSnapshot[];
}

export type DocumentIdentificationMode =
  | 'folio_only'
  | 'document_number_only'
  | 'both';

export type DocumentNumberResetPolicy = 'never' | 'annual' | 'monthly';

export type DocumentDateFormatPreset =
  | 'iso'
  | 'mdy_slash'
  | 'dmy_slash'
  | 'spanish_long'
  | 'spanish_long_year'
  | 'custom';

export type DocumentValidityMode =
  | 'indefinite'
  | 'days'
  | 'months'
  | 'years'
  | 'specific_date';

export type IndefiniteExpirationDisplayMode =
  | 'empty'
  | 'indefinite_label'
  | 'custom_text';

export interface DocumentFolioConfig {
  prefix: string;
  additionalText?: string;
  includeYear?: boolean;
  separator?: string;
  pattern: string;
  nextConsecutive: number;
  padding: number;
  annualReset: boolean;
  lastResetYear?: number;
  allowManualOverride: boolean;
}

export interface DocumentNumberConfig {
  prefix: string;
  additionalText?: string;
  separator: string;
  digitLength: number;
  nextConsecutive: number;
  resetPolicy: DocumentNumberResetPolicy;
  pattern: string;
  allowManualOverride: boolean;
}

export interface DocumentDateConfig {
  preset: DocumentDateFormatPreset;
  customPattern?: string;
}

export interface DocumentValidityConfig {
  mode: DocumentValidityMode;
  amount?: number;
  timezone?: string;
  indefiniteDisplayMode: IndefiniteExpirationDisplayMode;
  indefiniteCustomText?: string;
  allowManualOverride?: boolean;
}

export interface DocumentEmissionRules {
  allowedModes: DocEmissionMode[];
  requiresPriorRequest: boolean;
  requiresReview: boolean;
  requiresApproval: boolean;
  allowedEmitterCategories: AdminCategory[];
  allowedApproverCategories: AdminCategory[];
  allowedAnnullerCategories: AdminCategory[];
  allowedReissuerCategories: AdminCategory[];
  defaultAccessTier: DocumentAccessTier;
  folioPrefix: string;
}

export interface DocumentServicePermissions {
  allowManualByAdminUids: string[];
  allowApproverAdminUids: string[];
  allowAnnullerAdminUids: string[];
  allowReissuerAdminUids: string[];
  allowedApplicantCategories: AccountCategory[];
  publicVisibilityNote: string;
}

export type DocumentServiceInstitutionalEffectsMode = 'none' | 'grant_statuses';
export type DocumentServiceInstitutionalTriggerEvent =
  | 'document_issued'
  | 'application_approved'
  | 'either';
export type DocumentServiceReversalPolicy =
  | 'status_default'
  | 'keep_history_and_revoke'
  | 'flag_review'
  | 'keep_active';

export interface DocumentServiceInstitutionalEffects {
  mode: DocumentServiceInstitutionalEffectsMode;
  grantStatusIds: string[];
  triggerEvent: DocumentServiceInstitutionalTriggerEvent;
  requiresPriorApproval: boolean;
  reversalPolicy: DocumentServiceReversalPolicy;
  allowOnReissue: boolean;
  allowedGrantApproverCategories: AdminCategory[];
  allowedGrantApproverAdminUids: string[];
  notes?: string;
}

export interface DocumentServiceRecord {
  serviceId: string;
  code: string;
  name: string;
  category: DocumentCategory;
  categories?: OfficialDocumentCategory[];
  needsCategoryReview?: boolean;
  shortDescription: string;
  eyebrow: string;
  ctaLabel: string;
  visibilityScope: 'public' | 'member_only' | 'admin_only';
  locations: TargetLocationEntry[];
  allowedAccountCategories: AccountCategory[];
  requiredStatusIds?: string[];
  status: DocServiceStatus;
  generalRules: string;
  issuerEntityId: string;
  issuerEntityName: string;
  issuerAuthorityId: string;
  issuerAuthorityName: string;
  issuerAuthorityTitle: string;
  requiresForm: boolean;
  formFields: DynamicFormField[];
  formSections?: DynamicFormSection[];
  identificationMode?: DocumentIdentificationMode;
  folioConfig?: DocumentFolioConfig;
  documentNumberConfig?: DocumentNumberConfig;
  dateConfig?: DocumentDateConfig;
  validityConfig?: DocumentValidityConfig;
  templateConfig: DocumentTemplateConfig;
  emissionConfig: DocumentEmissionRules;
  servicePermissions: DocumentServicePermissions;
  institutionalEffects?: DocumentServiceInstitutionalEffects;
  migratedFromLegacyServiceId?: string;
  archivedAtISO?: string;
  archivedByUid?: string;
  orderIndex: number;
  createdByUid: string;
  updatedByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface RenderedDocumentAssetSnapshot {
  resourceId: string;
  kind: 'signature' | 'seal';
  label: string;
  ownerName: string;
  ownerTitle?: string;
  imageUrl: string;
  isCryptographic?: false;
}

export interface RenderedDocumentSnapshot {
  templateConfig: DocumentTemplateConfig;
  resolvedVariables: Record<string, string>;
  assets: RenderedDocumentAssetSnapshot[];
  issuerEntityName: string;
  issuerAuthorityName: string;
  issuerAuthorityTitle: string;
  capturedAtISO: string;
  templateVersion?: number;
  isPreviewSample?: boolean;
}

export interface DocumentStatusHistoryEntry {
  status: 'active' | 'revoked' | 'draft';
  reason: string;
  changedByUid: string;
  changedByName: string;
  changedAtISO: string;
}

export interface DocumentRecord {
  documentId: string;
  folio: string;
  documentNumber?: string;
  identificationMode?: DocumentIdentificationMode;
  verificationCode: string;
  sha256Checksum: string;
  title: string;
  category: DocumentCategory;
  accessTier: DocumentAccessTier;
  ownerUid: string;
  issuingAuthority: string;
  issuedByUid: string;
  issueDate: string;
  validityStartDate?: string;
  expiresAtISO?: string;
  validityMode?: DocumentValidityMode;
  validitySummary?: string;
  dateFormatPreset?: DocumentDateFormatPreset;
  dateFormatPattern?: string;
  formattedIssueDate?: string;
  formattedExpirationDate?: string;
  fileUrl: string;
  storagePath: string;
  status: 'active' | 'revoked' | 'draft';
  officeRecordId?: string;
  serviceId?: string;
  serviceName?: string;
  originType?: 'manual_module' | 'application_approved' | 'reissued' | 'legacy_direct';
  emitterEntityId?: string;
  emitterEntityName?: string;
  emitterAuthorityId?: string;
  emitterAuthorityName?: string;
  emitterAuthorityTitle?: string;
  formValues?: Record<string, string | boolean>;
  renderedSnapshot?: RenderedDocumentSnapshot;
  templateVersionUsed?: number;
  folioOverridden?: boolean;
  documentNumberOverridden?: boolean;
  folioOverrideReason?: string;
  reissuedFromDocumentId?: string;
  reissuedToDocumentId?: string;
  annulledReason?: string;
  lastStatusReason?: string;
  lastStatusChangedAtISO?: string;
  lastStatusChangedByUid?: string;
  lastStatusChangedByName?: string;
  statusHistory?: DocumentStatusHistoryEntry[];
  issuanceMode?: 'standard' | 'manual_third_party';
  managedByAdminUid?: string;
  issuedByOperatorName?: string;
  issuedByOperatorEmail?: string;
  recipientFullName?: string;
  recipientReference?: string;
  recipientContactEmail?: string;
  linkedApplicationId?: string;
  deliveryStatus?: 'not_applicable' | 'custodied_for_delivery' | 'delivered_to_account';
  deliveredToUid?: string;
  deliveredToEmail?: string;
  deliveredAtISO?: string;
  deliveredByOperatorName?: string;
  documentContentSummary?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface DocumentVerificationRecord {
  folio: string;
  documentNumber?: string;
  identificationMode?: DocumentIdentificationMode;
  verificationCode: string;
  documentId: string;
  officeRecordId?: string;
  title: string;
  category: string;
  issuingAuthority: string;
  issueDate: string;
  expiresAtISO?: string;
  validityMode?: DocumentValidityMode;
  validitySummary?: string;
  formattedIssueDate?: string;
  formattedExpirationDate?: string;
  sha256Checksum: string;
  status: 'active' | 'revoked' | 'superseded';
  statusReason?: string;
  statusChangedAtISO?: string;
  documentKind?: 'conventional' | 'downloadable' | 'institutional';
  replacesFolio?: string;
  replacedByFolio?: string;
  replacedByDocumentId?: string;
  updatedAt: Timestamp | null;
}

export interface DocumentaryOfficeRecord {
  recordId: string;
  folio: string;
  recordType:
    | 'registration'
    | 'issuance'
    | 'certification'
    | 'custody_transfer'
    | 'verification_audit';
  linkedDocumentId: string;
  subject: string;
  issuingAuthority: string;
  status: 'registered' | 'in_process' | 'certified' | 'archived';
  notes: string;
  handledByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface LawOrDecreeRecord {
  actId: string;
  actType: 'law' | 'decree' | 'resolution' | 'official_act';
  documentNumber: string;
  title: string;
  summary: string;
  issuingAuthority: string;
  powerOrBody: string;
  publicationDate: string;
  pdfUrl: string;
  storagePath: string;
  status: 'draft' | 'published' | 'repealed';
  createdByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type RichContentBlockType =
  | 'paragraph'
  | 'heading'
  | 'quote'
  | 'list'
  | 'image'
  | 'divider';

export interface RichInlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  href?: string;
}

export interface RichContentBlock {
  id: string;
  type: RichContentBlockType;
  level?: 2 | 3;
  ordered?: boolean;
  text: string;
  items?: string[];
  caption?: string;
  imageUrl?: string;
  imageAlt?: string;
}

export interface MediaGalleryItem {
  id: string;
  url: string;
  caption: string;
  alt: string;
}

export interface VideoAttachmentItem {
  id: string;
  title: string;
  url: string;
  embedType: 'youtube' | 'vimeo' | 'direct_video' | 'external_link';
}

export interface EditorialAttachmentItem {
  id: string;
  title: string;
  url: string;
  fileName: string;
  storagePath: string;
  mimeType: string;
}

export interface EditorialExternalLinkItem {
  id: string;
  label: string;
  url: string;
}

/**
 * MÓDULO PERIÓDICO INSTITUCIONAL (INDEPENDIENTE)
 */
export type NewsArticleStatus =
  | 'draft'
  | 'in_review'
  | 'approved'
  | 'scheduled'
  | 'published'
  | 'withdrawn'
  | 'archived';

export interface NewspaperSectionRecord {
  sectionId: string;
  code: string;
  name: string;
  description: string;
  orderIndex: number;
  status: 'active' | 'inactive' | 'archived';
  createdByUid: string;
  updatedByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface NewspaperCategoryRecord {
  categoryId: string;
  code: string;
  name: string;
  description: string;
  sectionId: string;
  status: 'active' | 'inactive' | 'archived';
  createdByUid: string;
  updatedByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface NewspaperFrontpageConfig {
  configId: 'frontpage';
  leadArticleId: string;
  featuredArticleIds: string[];
  recentOrder: 'publishedAt_desc' | 'manual';
  recentLimit: number;
  visibleSectionIds: string[];
  selectedArticleIds: string[];
  showArchiveSection: boolean;
  updatedByUid: string;
  updatedByName: string;
  updatedAt: Timestamp | null;
}

export interface NewsArticleHistoryEntry {
  action:
    | 'created'
    | 'edited'
    | 'submitted_review'
    | 'approved'
    | 'returned_draft'
    | 'scheduled'
    | 'published'
    | 'withdrawn'
    | 'archived';
  fromStatus: string;
  toStatus: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  note: string;
  atISO: string;
}

export interface NewsArticleRecord {
  articleId: string;
  headline: string;
  subtitle: string;
  leadSummary?: string;
  sectionId?: string;
  sectionName?: string;
  category: string;
  categoryIds?: string[];
  categoryNames?: string[];
  content: string;
  contentBlocks?: RichContentBlock[];
  mainImageUrl: string;
  mainImageCaption?: string;
  gallery?: MediaGalleryItem[];
  videoUrl: string;
  videos?: VideoAttachmentItem[];
  externalUrl: string;
  externalLinks?: EditorialExternalLinkItem[];
  pdfUrl: string;
  pdfAttachments?: EditorialAttachmentItem[];
  authorOrDepartment: string;
  status: NewsArticleStatus;
  publishedAt: string;
  publishedAtISO?: string;
  scheduledAtISO?: string;
  scheduledAtMs?: number;
  reviewNotes?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedAtISO?: string;
  approvedByUid?: string;
  approvedByName?: string;
  approvedAtISO?: string;
  publishedByUid?: string;
  publishedByName?: string;
  withdrawnAtISO?: string;
  withdrawnByUid?: string;
  archivedAtISO?: string;
  archivedByUid?: string;
  lastEditedByUid?: string;
  lastEditedByName?: string;
  lastEditedAtISO?: string;
  history?: NewsArticleHistoryEntry[];
  createdByUid: string;
  createdByName?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

/**
 * MÓDULO COMUNICADOS OFICIALES (INDEPENDIENTE)
 */
export type CommunicationStatus =
  | 'draft'
  | 'pending_review'
  | 'approved'
  | 'scheduled'
  | 'published'
  | 'withdrawn'
  | 'archived';

export type CommunicationAudienceType =
  | 'public'
  | 'all_registered'
  | 'approved_citizens'
  | 'account_categories'
  | 'institutional_statuses'
  | 'specific_users';

export type CommunicationPlacement = 'portal_public' | 'mi_espacio' | 'both';

export type CommunicationExpiryBehavior = 'hide' | 'mark_expired';

export interface CommunicationCategoryRecord {
  categoryId: string;
  code: string;
  name: string;
  description: string;
  status: 'active' | 'inactive' | 'archived';
  createdByUid: string;
  updatedByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CommunicationTypeRecord {
  typeId: string;
  code: string;
  name: string;
  description: string;
  status: 'active' | 'inactive' | 'archived';
  createdByUid: string;
  updatedByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface CommunicationHistoryEntry {
  action:
    | 'created'
    | 'edited'
    | 'submitted_review'
    | 'approved'
    | 'returned_draft'
    | 'scheduled'
    | 'published'
    | 'withdrawn'
    | 'archived';
  fromStatus: string;
  toStatus: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  note: string;
  atISO: string;
}

export interface CommunicationReadAckRecord {
  ackId: string;
  commId: string;
  uid: string;
  displayName: string;
  username: string;
  acknowledgedAtISO: string;
  createdAt: Timestamp | null;
}

export interface OfficialCommunicationRecord {
  commId: string;
  referenceCode: string;
  title: string;
  body: string;
  contentBlocks?: RichContentBlock[];
  communicationTypeId?: string;
  communicationTypeName?: string;
  categoryId?: string;
  categoryName?: string;
  // Emisor estrictamente vinculado al Centro de Firmas y Sellos (con respaldo del campo histórico issuingAuthority)
  issuingAuthority: string;
  issuerEntityId?: string;
  issuerEntityName?: string;
  issuerAuthorityId?: string;
  issuerAuthorityName?: string;
  issuerAuthorityTitle?: string;
  letterheadImageUrl?: string;
  attachments?: EditorialAttachmentItem[];
  externalLinks?: EditorialExternalLinkItem[];
  // Campo histórico compatible en Firestore ('public' | 'citizens' | ...) + clasificación extendida
  audience: 'public' | 'citizens' | 'all_registered' | 'account_categories' | 'institutional_statuses' | 'specific_users';
  audienceType?: CommunicationAudienceType;
  placement?: CommunicationPlacement;
  targetAccountCategories?: AccountCategory[];
  targetStatusIds?: string[];
  targetUids?: string[];
  targetUserLabels?: string[];
  // Proyecciones indexadas solo cuando status === 'published' para consultas seguras por campo único
  publishedForPublic?: boolean;
  publishedForAllRegistered?: boolean;
  publishedForCitizens?: boolean;
  publishedTargetCategories?: AccountCategory[];
  publishedTargetStatuses?: string[];
  publishedTargetUids?: string[];
  status: CommunicationStatus;
  publishedAt: string;
  publishedAtISO?: string;
  scheduledAtISO?: string;
  scheduledAtMs?: number;
  validFromISO?: string;
  validUntilISO?: string;
  validUntilMs?: number;
  expiryBehavior?: CommunicationExpiryBehavior;
  requireReadAck?: boolean;
  reviewNotes?: string;
  reviewedByUid?: string;
  reviewedByName?: string;
  reviewedAtISO?: string;
  approvedByUid?: string;
  approvedByName?: string;
  approvedAtISO?: string;
  publishedByUid?: string;
  publishedByName?: string;
  withdrawnAtISO?: string;
  withdrawnByUid?: string;
  archivedAtISO?: string;
  archivedByUid?: string;
  lastEditedByUid?: string;
  lastEditedByName?: string;
  lastEditedAtISO?: string;
  history?: CommunicationHistoryEntry[];
  createdByUid: string;
  createdByName?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

/**
 * MÓDULO CONVOCATORIAS INDEPENDIENTE
 */
export type CallLifecycleStatus =
  | 'created'
  | 'configured'
  | 'enabled'
  | 'published'
  | 'closed'
  | 'archived'
  | 'draft'
  | 'open';

export interface CallEvaluationCriterion {
  criterionId: string;
  name: string;
  maxScore: number;
  weight: number;
  description: string;
}

export interface CallPermissionsConfig {
  allowEvaluatorCategories: AdminCategory[];
  allowResultPublisherCategories: AdminCategory[];
  allowEvaluatorAdminUids: string[];
  allowPublisherAdminUids: string[];
}

export interface InstitutionalCallRecord {
  callId: string;
  code?: string;
  title: string;
  category:
    | 'citizenship'
    | 'government'
    | 'nobility'
    | 'clergy'
    | 'ducanes_forces'
    | 'administrative';
  description: string;
  requirements: string;
  openDate: string;
  closeDate: string;
  evaluationDeadline?: string;
  resultsPublishDate?: string;
  status: CallLifecycleStatus;
  visibilityScope?: 'public' | 'member_only' | 'restricted_accounts' | 'admin_only';
  locations?: TargetLocationEntry[];
  allowedAccountCategories?: AccountCategory[];
  responsibleBody?: string;
  ctaLabel?: string;
  requiresForm?: boolean;
  formFields?: DynamicFormField[];
  formSections?: DynamicFormSection[];
  evaluationCriteria?: CallEvaluationCriterion[];
  resultsPublished?: boolean;
  resultsSummary?: string;
  resultsPublishedAtISO?: string;
  resultsPublishedByUid?: string;
  permissions?: CallPermissionsConfig;
  migratedFromLegacyServiceId?: string;
  createdByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface AuditLogRecord {
  logId: string;
  actorUid: string;
  actorEmail: string;
  adminAccountLabel?: string;
  adminCategory?: AdminCategory | 'system';
  operatorId?: string;
  operatorName?: string;
  operatorEmail?: string;
  action: string;
  module: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  createdAt: Timestamp | null;
}

export interface FourPowerSlot {
  id: string;
  officialName: string;
  description: string;
}

export interface PortalThemeColors {
  canvas: string;
  surface: string;
  surfaceMuted: string;
  border: string;
  ink: string;
  inkMuted: string;
  navyDeep: string;
  royal: string;
  accent: string;
  green: string;
  gold: string;
  goldTrim: string;
}

export interface PortalSharedAssetItem {
  id: string;
  label: string;
  url: string;
  category: 'emblem' | 'flag' | 'banner' | 'graphic';
}

export interface PortalDesignSettings {
  portalTitle: string;
  institutionalShortWordmark: string;
  portalSubtitle: string;
  logoUrl: string;
  flagUrl: string;
  footerNotice: string;
  themeColors: PortalThemeColors;
  sharedAssets: PortalSharedAssetItem[];
}

export interface PortalConfigRecord {
  configId: string;
  institutionalSummary: string;
  constitutionUrl: string;
  constitutionTitle: string;
  constitutionStatusNote: string;
  fourPowers: FourPowerSlot[];
  anpesjSummary: string;
  votingInfo: string;
  coatOfArmsUrl: string;
  designSettings?: PortalDesignSettings;
  status?: 'draft' | 'published';
  version?: number;
  updatedByName?: string;
  publishedAtISO?: string;
  updatedByUid: string;
  updatedAt: Timestamp | null;
}

export type PageSectionPresetType =
  | 'hero_banner'
  | 'institutional_presentation'
  | 'text_image_block'
  | 'cards_grid'
  | 'media_gallery'
  | 'directory_list'
  | 'faq_accordion'
  | 'timeline_steps'
  | 'featured_documents'
  | 'custom_blank';

export interface PageSectionItem {
  itemId: string;
  title: string;
  subtitle: string;
  badge: string;
  description: string;
  imageUrl: string;
  linkLabel: string;
  linkUrl: string;
  meta: string;
}

export interface PageSectionLink {
  linkId: string;
  label: string;
  url: string;
  variant: 'primary' | 'secondary' | 'ghost';
  openInNewTab: boolean;
}

export interface PageSectionLayout {
  variant: 'standard' | 'highlighted' | 'sovereign' | 'minimal';
  columns: 1 | 2 | 3;
  alignment: 'left' | 'center' | 'right';
  imagePosition: 'right' | 'left' | 'top' | 'background';
  spacing: 'compact' | 'normal' | 'spacious';
  maxWidth: 'full' | 'wide' | 'reading';
  surfaceTone: 'surface' | 'canvas' | 'muted' | 'sovereign';
  proportion: 'auto' | '50-50' | '60-40' | '70-30';
}

export interface PageSectionBlock {
  sectionId: string;
  presetType: PageSectionPresetType;
  eyebrow: string;
  title: string;
  subtitle: string;
  body: string;
  imageUrl: string;
  imageAlt: string;
  imageCaption: string;
  items: PageSectionItem[];
  links: PageSectionLink[];
  layout: PageSectionLayout;
  isVisible: boolean;
  isProtected?: boolean;
  dependencyNote?: string;
  orderIndex: number;
}

export interface PortalPageHeaderConfig {
  sectionIndex: string;
  sectionLabel: string;
  title: string;
  description: string;
  coverImageUrl: string;
  showHeader: boolean;
}

export interface PortalPageConfigRecord {
  locationKey: string;
  pageKey: string;
  subpageKey: string;
  pageLabel: string;
  subpageLabel: string;
  headerConfig: PortalPageHeaderConfig;
  sections: PageSectionBlock[];
  replaceDefaultContent: boolean;
  status: 'draft' | 'published';
  version: number;
  updatedByUid: string;
  updatedByName: string;
  publishedAtISO?: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

/**
 * MÓDULO DOCUMENTACIÓN — DOCUMENTOS INSTITUCIONALES DESCARGABLES
 */
export type DownloadableSourceMode = 'design' | 'upload';

export type DownloadableDocumentStatus =
  | 'draft'
  | 'active'
  | 'superseded'
  | 'revoked';

export interface UploadedPdfMetadata {
  fileName: string;
  fileSize: number;
  contentType: 'application/pdf';
  storagePath: string;
  fileUrl: string;
  sha256Checksum: string;
  uploadedAtISO: string;
  inlineBlobDocId?: string;
}

export interface DownloadableDocumentRecord {
  docId: string;
  title: string;
  description: string;
  categories: OfficialDocumentCategory[];
  category: OfficialDocumentCategory;
  publicNote: string;
  sourceMode: DownloadableSourceMode;
  status: DownloadableDocumentStatus;
  versionNumber: number;
  folio: string;
  verificationCode: string;
  sha256Checksum: string;
  targetPageKey: string;
  targetPageLabel: string;
  targetSubpageKey: string;
  targetSubpageLabel: string;
  issuerEntityId: string;
  issuerEntityName: string;
  issuerAuthorityId: string;
  issuerAuthorityName: string;
  issuerAuthorityTitle: string;
  templateConfig: DocumentTemplateConfig;
  uploadedPdfMeta: UploadedPdfMetadata | null;
  fileUrl: string;
  storagePath: string;
  inlineBlobDocId?: string;
  renderedSnapshot: RenderedDocumentSnapshot | null;
  isPublic: boolean;
  replacesDocumentId?: string;
  replacesFolio?: string;
  replacedByDocumentId?: string;
  replacedByFolio?: string;
  supersededAtISO?: string;
  supersededByUid?: string;
  issuedAtISO?: string;
  issueDate?: string;
  issuedByUid?: string;
  issuedByName?: string;
  issuedByEmail?: string;
  officeRecordId?: string;
  createdByUid: string;
  createdByEmail: string;
  updatedByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

/**
 * MÓDULO DOCUMENTOS INSTITUCIONALES (ex Leyes y Decretos + Documentos Descargables consolidados)
 */
export interface InstitutionalDocCategoryRecord {
  categoryId: string;
  code: string;
  name: string;
  description: string;
  isActive: boolean;
  createdByUid: string;
  updatedByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type InstitutionalDocTypeStatus = 'active' | 'inactive' | 'archived';

export interface InstitutionalDocFolioConfig {
  prefix: string;
  pattern: string;
  nextConsecutive: number;
  padding: number;
  annualReset: boolean;
  year: number;
  presentationNote?: string;
}

export interface InstitutionalDocTypeOtherParams {
  defaultVisibility: InstitutionalDocumentVisibility;
  requireVerificationRecord: boolean;
  defaultTargetPageKey: string;
  defaultTargetSubpageKey: string;
  allowHistoricalDates: boolean;
  notes: string;
}

export interface InstitutionalDocTypeHistoryEntry {
  action: string;
  summary: string;
  actorUid: string;
  actorName: string;
  atISO: string;
}

export interface InstitutionalDocTypeRecord {
  typeId: string;
  code: string;
  name: string;
  description: string;
  status: InstitutionalDocTypeStatus;
  allowedCategoryIds: string[];
  complementaryInfo: string;
  folioConfig: InstitutionalDocFolioConfig;
  allowedEntityIds: string[];
  allowedAuthorityIds: string[];
  otherParams: InstitutionalDocTypeOtherParams;
  migratedLegacyKind?: 'lawsAndDecrees' | 'downloadableDocuments' | '';
  modificationHistory?: InstitutionalDocTypeHistoryEntry[];
  createdByUid: string;
  updatedByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export type InstitutionalDocumentStatus =
  | 'draft'
  | 'pending_publication'
  | 'published'
  | 'archived'
  | 'revoked';

export type InstitutionalDocumentVisibility =
  | 'public'
  | 'restricted_auth'
  | 'admin_only';

export interface InstitutionalDocumentHistoryEntry {
  status: InstitutionalDocumentStatus;
  action: string;
  reason: string;
  actorUid: string;
  actorName: string;
  atISO: string;
}

export interface InstitutionalDocumentRecord {
  docId: string;
  typeId: string;
  typeCodeSnapshot: string;
  typeNameSnapshot: string;
  title: string;
  description: string;
  complementaryInfo: string;
  folio: string;
  folioIsCustom: boolean;
  verificationCode: string;
  sha256Checksum: string;
  categoryIds: string[];
  categoryNamesSnapshot: string[];
  issuerEntityId: string;
  issuerEntityName: string;
  issuerAuthorityId: string;
  issuerAuthorityName: string;
  issuerAuthorityTitle: string;
  issueDate: string;
  isHistoricalDate: boolean;
  historicalDateNote: string;
  incorporatedAtISO: string;
  creationMode: 'upload' | 'design';
  uploadedPdfMeta: UploadedPdfMetadata | null;
  fileUrl: string;
  storagePath: string;
  inlineBlobDocId: string;
  templateConfig: DocumentTemplateConfig | null;
  designVersion: number;
  renderedSnapshot: RenderedDocumentSnapshot | null;
  status: InstitutionalDocumentStatus;
  visibility: InstitutionalDocumentVisibility;
  isPublic: boolean;
  targetPageKey: string;
  targetPageLabel: string;
  targetSubpageKey: string;
  targetSubpageLabel: string;
  officeRecordId: string;
  replacesDocumentId?: string;
  replacesFolio?: string;
  replacedByDocumentId?: string;
  replacedByFolio?: string;
  legacyOrigin?: 'lawsAndDecrees' | 'downloadableDocuments' | '';
  legacyOriginId?: string;
  publishedAtISO?: string;
  publishedByUid?: string;
  publishedByName?: string;
  changeHistory: InstitutionalDocumentHistoryEntry[];
  createdByUid: string;
  createdByEmail: string;
  createdByName: string;
  updatedByUid: string;
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}


