import type {
  AdminAccountNature,
  AdminCategory,
  AdminGranularPermissionKey,
  AdminGranularPermissions,
  AdminModuleKey,
  AdminRegistryRecord,
} from '../types/portal';

export interface AdminCategoryMetadata {
  category: AdminCategory;
  label: string;
  nature: AdminAccountNature;
  shortDescription: string;
  permissionPolicySummary: string;
}

export interface DelegatableModuleDescriptor {
  key: AdminModuleKey;
  order: string;
  label: string;
  description: string;
  granularPermissions: {
    key: AdminGranularPermissionKey;
    label: string;
    description: string;
  }[];
}

export interface AuthoritiesSecondFactorExtension {
  required: boolean;
  verified: boolean;
  reason?: string;
}

export const ADMIN_NATURE_LABELS: Record<AdminAccountNature, string> = {
  institutional: 'Cuenta institucional (sin titular personal)',
  personal_holder: 'Cuenta con titular (vinculada a cuenta personal)',
};

export const ADMIN_NATURE_ALLOWED_CATEGORIES: Record<
  AdminAccountNature,
  readonly AdminCategory[]
> = {
  institutional: ['master_admin', 'technical_admin'],
  personal_holder: ['governmental_admin', 'honorific_admin'],
};

export const ADMIN_CATEGORY_METADATA: Record<AdminCategory, AdminCategoryMetadata> = {
  master_admin: {
    category: 'master_admin',
    label: 'Administrador maestro',
    nature: 'institutional',
    shortDescription:
      'Cuenta institucional de autoridad administrativa suprema con acceso total a todos los módulos y operaciones.',
    permissionPolicySummary:
      'Única categoría autorizada para gestionar Autoridades y Configuración y Ajustes.',
  },
  technical_admin: {
    category: 'technical_admin',
    label: 'Administrador técnico',
    nature: 'institutional',
    shortDescription:
      'Cuenta institucional para operación técnica o administrativa delegada sin titular personal.',
    permissionPolicySummary:
      'Sin acceso total por defecto; requiere asignación explícita por módulo y operación. Sin acceso a Autoridades ni Configuración.',
  },
  governmental_admin: {
    category: 'governmental_admin',
    label: 'Administrador gubernamental',
    nature: 'personal_holder',
    shortDescription:
      'Cuenta vinculada a una persona titular con responsabilidades políticas o gubernamentales en el portal.',
    permissionPolicySummary:
      'El cargo político no otorga privilegios automáticos; solo habilita módulos y operaciones expresamente asignados.',
  },
  honorific_admin: {
    category: 'honorific_admin',
    label: 'Administrador honorífico',
    nature: 'personal_holder',
    shortDescription:
      'Distinción administrativa vinculada a una cuenta personal existente, sin atribuciones operativas por defecto.',
    permissionPolicySummary:
      'Cero permisos técnicos u operativos automáticos; solo recibe facultades excepcionales si se otorgan expresamente.',
  },
};

export const EXCLUSIVE_MASTER_MODULES: readonly AdminModuleKey[] = [
  'authorities',
  'settings',
];

export const DELEGATABLE_ADMIN_MODULES: readonly DelegatableModuleDescriptor[] = [
  {
    key: 'dashboard',
    order: '01',
    label: 'Panel General',
    description: 'Vista general operativa y consulta de actividad de los módulos autorizados.',
    granularPermissions: [],
  },
  {
    key: 'applications',
    order: '02',
    label: 'Solicitudes y Trámites',
    description: 'Revisión de expedientes, solicitud de información, aprobación ciudadana y rechazo.',
    granularPermissions: [],
  },
  {
    key: 'documents',
    order: '03',
    label: 'Oficina Documental',
    description: 'Servicios documentales para titulares, solicitudes ciudadanas, emisión manual o dirigida, anulación y reexpedición.',
    granularPermissions: [
      {
        key: 'manageDocumentServices',
        label: 'Crear y configurar servicios documentales',
        description: 'Permite crear, diseñar y configurar servicios y plantillas en Oficina Documental.',
      },
      {
        key: 'issueManualDocuments',
        label: 'Emitir documentos manualmente',
        description: 'Autoriza la emisión manual directa o dirigida a titulares desde Oficina Documental.',
      },
      {
        key: 'approveDocuments',
        label: 'Aprobar solicitudes y emitir documentos',
        description: 'Permite aprobar solicitudes documentales y generar el documento oficial.',
      },
      {
        key: 'annulDocuments',
        label: 'Anular o revocar documentos emitidos',
        description: 'Permite revocar vigencia de documentos ya emitidos con registro histórico.',
      },
      {
        key: 'reissueDocuments',
        label: 'Reexpedir documentos oficiales',
        description: 'Permite generar reexpediciones vinculadas al documento original.',
      },
    ],
  },
  {
    key: 'laws',
    order: '04',
    label: 'Documentos Institucionales',
    description: 'Fichas documentales institucionales, categorías, folios configurables, subida/diseño PDF y publicación controlada.',
    granularPermissions: [],
  },
  {
    key: 'calls',
    order: '05',
    label: 'Convocatorias',
    description: 'Administración de convocatorias institucionales, evaluación y publicación de resultados.',
    granularPermissions: [
      {
        key: 'manageCalls',
        label: 'Crear y configurar convocatorias',
        description: 'Permite crear, editar, habilitar, publicar y cerrar convocatorias.',
      },
      {
        key: 'evaluateCalls',
        label: 'Evaluar postulaciones de convocatorias',
        description: 'Permite calificar criterios y emitir dictámenes sobre postulaciones.',
      },
      {
        key: 'publishCallResults',
        label: 'Publicar resultados de convocatorias',
        description: 'Permite publicar u ocultar resultados oficiales de una convocatoria.',
      },
    ],
  },
  {
    key: 'documentary_office',
    order: '06',
    label: 'Centro de Firmas y Sellos',
    description: 'Autoridades, entidades e instituciones emisoras, firmas manuscritas digitales, sellos e historial operativo.',
    granularPermissions: [
      {
        key: 'createIssuingActors',
        label: 'Crear autoridades, entidades e instituciones emisoras',
        description: 'Permite registrar nuevas autoridades, entidades e instituciones en el Centro.',
      },
      {
        key: 'editIssuingActors',
        label: 'Modificar registros de autoridades, entidades e instituciones',
        description: 'Permite editar datos descriptivos, cargo, titular y adscripción de emisores.',
      },
      {
        key: 'registerGraphicSignatures',
        label: 'Registrar firmas manuscritas gráficas',
        description: 'Permite dibujar o cargar y limpiar nuevas firmas en PNG transparente.',
      },
      {
        key: 'editGraphicSignatures',
        label: 'Modificar firmas, archivo y transferencia de propietario',
        description: 'Permite editar nombre/descripción, recortar/sustituir imagen y transferir propietario autorizado.',
      },
      {
        key: 'registerInstitutionalSeals',
        label: 'Registrar sellos institucionales',
        description: 'Permite cargar, limpiar y registrar nuevos sellos institucionales por propósito.',
      },
      {
        key: 'editInstitutionalSeals',
        label: 'Modificar sellos, finalidad, condiciones y archivo',
        description: 'Permite editar propósito, descripción, condiciones, recortar/sustituir imagen y transferir propietario.',
      },
      {
        key: 'suspendReactivateIssuingResources',
        label: 'Suspender, reactivar, revocar o archivar recursos y vigencias',
        description: 'Autoriza cambiar estado operativo y fechas de vigencia de emisores, firmas y sellos.',
      },
      {
        key: 'deleteIssuingResources',
        label: 'Eliminar recursos sin uso histórico (verificando dependencias)',
        description: 'Autoriza eliminación física únicamente cuando el recurso no tenga dependencias ni uso en emisiones.',
      },
      {
        key: 'viewIssuingHistory',
        label: 'Consultar el historial de operaciones del Centro',
        description: 'Permite revisar la bitácora inmutable de operaciones y el libro histórico documental.',
      },
      {
        key: 'manageIssuersAndSeals',
        label: 'Permiso general heredado de Centro de Firmas y Sellos',
        description: 'Compatibilidad heredada para administración operativa (no habilita eliminación física).',
      },
    ],
  },
  {
    key: 'newspaper',
    order: '07',
    label: 'Periódico Institucional',
    description: 'Redacción editorial, revisión, portada, secciones/categorías, programación, publicación y archivo.',
    granularPermissions: [
      {
        key: 'editNewspaperArticles',
        label: 'Redactar, editar y enviar artículos a revisión',
        description: 'Permite crear borradores, editar contenido editorial y enviar publicaciones a revisión.',
      },
      {
        key: 'reviewApproveNewspaper',
        label: 'Revisar, observar y aprobar publicaciones',
        description: 'Permite revisar borradores enviados, emitir observaciones y aprobar artículos.',
      },
      {
        key: 'publishScheduleNewspaper',
        label: 'Publicar, programar, retirar y archivar artículos',
        description: 'Autoriza la publicación inmediata o programada, retiro de circulación y archivo editorial.',
      },
      {
        key: 'manageNewspaperCatalog',
        label: 'Administrar secciones y categorías del periódico',
        description: 'Permite crear, editar, activar y archivar secciones y categorías editoriales.',
      },
      {
        key: 'manageNewspaperFrontpage',
        label: 'Configurar portada del periódico',
        description: 'Permite elegir la noticia principal, publicaciones destacadas y orden de portada.',
      },
    ],
  },
  {
    key: 'communications',
    order: '08',
    label: 'Comunicados Oficiales',
    description: 'Emisión oficial vinculada a emisores registrados, destinatarios segmentados, programación y archivo.',
    granularPermissions: [
      {
        key: 'editCommunications',
        label: 'Redactar y editar comunicados oficiales',
        description: 'Permite crear borradores de comunicados y enviarlos a revisión o aprobación.',
      },
      {
        key: 'reviewApproveCommunications',
        label: 'Revisar y aprobar comunicados oficiales',
        description: 'Permite aprobar o devolver a borrador comunicados sometidos a revisión.',
      },
      {
        key: 'publishScheduleCommunications',
        label: 'Publicar, programar, retirar y archivar comunicados',
        description: 'Autoriza emitir comunicados vigentes, programar fechas y retirar o archivar registros.',
      },
      {
        key: 'manageCommunicationAudiences',
        label: 'Configurar destinatarios, alcances y lectura',
        description: 'Permite definir audiencia pública, cuentas, estados institucionales o usuarios específicos.',
      },
      {
        key: 'manageCommunicationCatalog',
        label: 'Administrar categorías y tipos de comunicados',
        description: 'Permite gestionar el catálogo independiente de tipos y categorías de comunicados.',
      },
    ],
  },
  {
    key: 'registry',
    order: '10',
    label: 'Registro y Base de Datos',
    description: 'Consulta y gestión del padrón ciudadano y verificación documental registrada.',
    granularPermissions: [],
  },
  {
    key: 'statuses',
    order: '11',
    label: 'Estados Institucionales',
    description: 'Catálogo de estatus institucionales y asignación controlada a cuentas de usuarios.',
    granularPermissions: [],
  },
];

export function normalizeAdminCategoryValue(
  rawCategory?: string | null,
  rawRoleLevel?: string | null,
): AdminCategory {
  const candidate = (rawCategory || rawRoleLevel || '').trim();
  if (candidate === 'master_admin' || candidate === 'super_admin') {
    return 'master_admin';
  }
  if (candidate === 'technical_admin') {
    return 'technical_admin';
  }
  if (candidate === 'honorific_admin') {
    return 'honorific_admin';
  }
  return 'governmental_admin';
}

export function inferAdminAccountNature(
  record?: Pick<AdminRegistryRecord, 'accountNature' | 'adminCategory' | 'roleLevel'> | null,
): AdminAccountNature {
  if (
    record?.accountNature === 'institutional' ||
    record?.accountNature === 'personal_holder'
  ) {
    return record.accountNature;
  }
  const cat = normalizeAdminCategoryValue(record?.adminCategory, record?.roleLevel);
  return cat === 'master_admin' || cat === 'technical_admin'
    ? 'institutional'
    : 'personal_holder';
}

export function isCategoryCompatibleWithNature(
  nature: AdminAccountNature,
  category: AdminCategory,
): boolean {
  return ADMIN_NATURE_ALLOWED_CATEGORIES[nature].includes(category);
}

export function createFullAdminModulesMap(value: boolean): Record<AdminModuleKey, boolean> {
  return {
    dashboard: value,
    applications: value,
    documents: value,
    laws: value,
    calls: value,
    newspaper: value,
    communications: value,
    documentary_office: value,
    authorities: value,
    registry: value,
    statuses: value,
    settings: value,
  };
}

export function createEmptyAdminGranularPermissions(): AdminGranularPermissions {
  return {
    manageIssuersAndSeals: false,
    createIssuingActors: false,
    editIssuingActors: false,
    registerGraphicSignatures: false,
    editGraphicSignatures: false,
    registerInstitutionalSeals: false,
    editInstitutionalSeals: false,
    suspendReactivateIssuingResources: false,
    deleteIssuingResources: false,
    viewIssuingHistory: false,
    manageDocumentServices: false,
    issueManualDocuments: false,
    approveDocuments: false,
    annulDocuments: false,
    reissueDocuments: false,
    manageCalls: false,
    evaluateCalls: false,
    publishCallResults: false,
    editNewspaperArticles: false,
    reviewApproveNewspaper: false,
    publishScheduleNewspaper: false,
    manageNewspaperCatalog: false,
    manageNewspaperFrontpage: false,
    editCommunications: false,
    reviewApproveCommunications: false,
    publishScheduleCommunications: false,
    manageCommunicationAudiences: false,
    manageCommunicationCatalog: false,
  };
}

export function createFullAdminGranularPermissions(
  value: boolean,
): AdminGranularPermissions {
  return {
    manageIssuersAndSeals: value,
    createIssuingActors: value,
    editIssuingActors: value,
    registerGraphicSignatures: value,
    editGraphicSignatures: value,
    registerInstitutionalSeals: value,
    editInstitutionalSeals: value,
    suspendReactivateIssuingResources: value,
    deleteIssuingResources: value,
    viewIssuingHistory: value,
    manageDocumentServices: value,
    issueManualDocuments: value,
    approveDocuments: value,
    annulDocuments: value,
    reissueDocuments: value,
    manageCalls: value,
    evaluateCalls: value,
    publishCallResults: value,
    editNewspaperArticles: value,
    reviewApproveNewspaper: value,
    publishScheduleNewspaper: value,
    manageNewspaperCatalog: value,
    manageNewspaperFrontpage: value,
    editCommunications: value,
    reviewApproveCommunications: value,
    publishScheduleCommunications: value,
    manageCommunicationAudiences: value,
    manageCommunicationCatalog: value,
  };
}

export function sanitizeModulesForCategory(
  category: AdminCategory,
  rawModules?: Partial<Record<AdminModuleKey | 'services', boolean>> | null,
): Record<AdminModuleKey, boolean> {
  if (category === 'master_admin') {
    return createFullAdminModulesMap(true);
  }
  return {
    dashboard: Boolean(rawModules?.dashboard),
    applications: Boolean(rawModules?.applications),
    documents: Boolean(rawModules?.documents),
    laws: Boolean(rawModules?.laws),
    calls: Boolean(rawModules?.calls),
    newspaper: Boolean(rawModules?.newspaper),
    communications: Boolean(rawModules?.communications),
    documentary_office: Boolean(rawModules?.documentary_office),
    authorities: false,
    registry: Boolean(rawModules?.registry),
    statuses: Boolean(rawModules?.statuses),
    settings: false,
  };
}

export function sanitizeGranularForCategory(
  category: AdminCategory,
  rawGranular: Partial<Record<AdminGranularPermissionKey, boolean>> | undefined | null,
  sanitizedModules: Record<AdminModuleKey, boolean>,
): AdminGranularPermissions {
  if (category === 'master_admin') {
    return createFullAdminGranularPermissions(true);
  }
  const hasDocs = sanitizedModules.documents;
  const hasApps = sanitizedModules.applications;
  const hasOffice = sanitizedModules.documentary_office;
  const hasCalls = sanitizedModules.calls;
  const hasNews = sanitizedModules.newspaper;
  const hasComms = sanitizedModules.communications;

  return {
    manageIssuersAndSeals: hasOffice && Boolean(rawGranular?.manageIssuersAndSeals),
    createIssuingActors: hasOffice && Boolean(rawGranular?.createIssuingActors),
    editIssuingActors: hasOffice && Boolean(rawGranular?.editIssuingActors),
    registerGraphicSignatures: hasOffice && Boolean(rawGranular?.registerGraphicSignatures),
    editGraphicSignatures: hasOffice && Boolean(rawGranular?.editGraphicSignatures),
    registerInstitutionalSeals: hasOffice && Boolean(rawGranular?.registerInstitutionalSeals),
    editInstitutionalSeals: hasOffice && Boolean(rawGranular?.editInstitutionalSeals),
    suspendReactivateIssuingResources:
      hasOffice && Boolean(rawGranular?.suspendReactivateIssuingResources),
    deleteIssuingResources: hasOffice && Boolean(rawGranular?.deleteIssuingResources),
    viewIssuingHistory: hasOffice && Boolean(rawGranular?.viewIssuingHistory),
    manageDocumentServices: hasDocs && Boolean(rawGranular?.manageDocumentServices),
    issueManualDocuments: hasDocs && Boolean(rawGranular?.issueManualDocuments),
    approveDocuments: (hasDocs || hasApps) && Boolean(rawGranular?.approveDocuments),
    annulDocuments: hasDocs && Boolean(rawGranular?.annulDocuments),
    reissueDocuments: hasDocs && Boolean(rawGranular?.reissueDocuments),
    manageCalls: hasCalls && Boolean(rawGranular?.manageCalls),
    evaluateCalls: hasCalls && Boolean(rawGranular?.evaluateCalls),
    publishCallResults: hasCalls && Boolean(rawGranular?.publishCallResults),
    editNewspaperArticles: hasNews && Boolean(rawGranular?.editNewspaperArticles),
    reviewApproveNewspaper: hasNews && Boolean(rawGranular?.reviewApproveNewspaper),
    publishScheduleNewspaper: hasNews && Boolean(rawGranular?.publishScheduleNewspaper),
    manageNewspaperCatalog: hasNews && Boolean(rawGranular?.manageNewspaperCatalog),
    manageNewspaperFrontpage: hasNews && Boolean(rawGranular?.manageNewspaperFrontpage),
    editCommunications: hasComms && Boolean(rawGranular?.editCommunications),
    reviewApproveCommunications: hasComms && Boolean(rawGranular?.reviewApproveCommunications),
    publishScheduleCommunications: hasComms && Boolean(rawGranular?.publishScheduleCommunications),
    manageCommunicationAudiences: hasComms && Boolean(rawGranular?.manageCommunicationAudiences),
    manageCommunicationCatalog: hasComms && Boolean(rawGranular?.manageCommunicationCatalog),
  };
}

export function countEnabledModules(
  modules?: Partial<Record<AdminModuleKey | 'services', boolean>> | null,
  category?: AdminCategory,
): number {
  if (category === 'master_admin') {
    return 12;
  }
  if (!modules) return 0;
  const sanitized = sanitizeModulesForCategory(category || 'technical_admin', modules);
  return (Object.values(sanitized) as boolean[]).filter(Boolean).length;
}

export function countEnabledGranularPermissions(
  granular?: Partial<AdminGranularPermissions> | null,
  modules?: Partial<Record<AdminModuleKey | 'services', boolean>> | null,
  category?: AdminCategory,
): number {
  if (category === 'master_admin') {
    return Object.keys(createFullAdminGranularPermissions(true)).length;
  }
  const sanitizedModules = sanitizeModulesForCategory(
    category || 'technical_admin',
    modules,
  );
  const sanitizedGranular = sanitizeGranularForCategory(
    category || 'technical_admin',
    granular,
    sanitizedModules,
  );
  return (Object.values(sanitizedGranular) as boolean[]).filter(Boolean).length;
}
