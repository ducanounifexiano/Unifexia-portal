import type {
  AdminModuleId,
  MemberSectionId,
  PublicSectionId,
} from '../types/navigation';
import type {
  AccountCategory,
  ApplicationStatus,
  ApplicationType,
} from '../types/portal';

export interface SpanishDictionary {
  meta: {
    officialName: string;
    shortWordmark: string;
    portalSubtitle: string;
  };
  navigation: {
    primaryLinks: { id: PublicSectionId; path: string; label: string }[];
    publicSectionsHeading: string;
    environments: {
      public: string;
      member: string;
      admin: string;
    };
    actions: {
      enterMySpace: string;
      openMenu: string;
      closeMenu: string;
      returnHome: string;
      signInGoogle: string;
      signingIn: string;
      signOut: string;
      verifyDocuments: string;
    };
  };
  coatOfArms: {
    reservedTitle: string;
    reservedCaption: string;
    altText: string;
  };
  labels: {
    accountCategories: Record<AccountCategory, string>;
    applicationStatuses: Record<ApplicationStatus, string>;
    applicationTypes: Record<ApplicationType, string>;
  };
  publicPortal: {
    heroEyebrow: string;
    heroTitle: string;
    heroDescription: string;
    heroPrimaryCta: string;
    heroSecondaryCta: string;
    sectionsDirectoryHeading: string;
    sectionsDirectoryLead: string;
    sections: Record<
      PublicSectionId,
      {
        order: string;
        path: string;
        title: string;
        summary: string;
      }
    >;
  };
  memberSpace: {
    heading: string;
    subtitle: string;
    authRequiredTitle: string;
    authRequiredBody: string;
    accountIsolationRule: string;
    sectionsHeading: string;
    sections: Record<
      MemberSectionId,
      {
        order: string;
        path: string;
        title: string;
        summary: string;
      }
    >;
  };
  adminPanel: {
    heading: string;
    subtitle: string;
    authRequiredTitle: string;
    authRequiredBody: string;
    rbacNoticeTitle: string;
    rbacNoticeBody: string;
    modulesHeading: string;
    modules: Record<
      AdminModuleId,
      {
        order: string;
        path: string;
        title: string;
        summary: string;
      }
    >;
  };
  footer: {
    institutionalNotice: string;
    environmentLinksTitle: string;
    architectureTitle: string;
    architectureLinks: { label: string; path: string }[];
    copyright: string;
  };
  errors: {
    boundaryTitle: string;
    boundaryBody: string;
    retryAction: string;
  };
}

export const es: SpanishDictionary = {
  meta: {
    officialName: 'Portal Institucional Oficial de Unifexia',
    shortWordmark: 'Ducanado Republicano Samaritano Soberano de Unifexia',
    portalSubtitle: 'Ducanado Republicano Samaritano Soberano de Unifexia',
  },
  navigation: {
    primaryLinks: [
      { id: 'inicio', path: '/', label: 'Inicio' },
      { id: 'ciudadania', path: '/ciudadania', label: 'Ciudadanía y Documentación' },
      { id: 'nobleza', path: '/nobleza', label: 'Nobleza' },
      { id: 'clero', path: '/clero', label: 'Clero' },
      { id: 'gobierno', path: '/gobierno', label: 'Gobierno y Política' },
      {
        id: 'convocatorias-politicas',
        path: '/convocatorias-politicas',
        label: 'Convocatorias Políticas',
      },
      { id: 'leyes', path: '/leyes', label: 'Leyes y Decretos' },
      { id: 'fuerzas-ducanes', path: '/fuerzas-ducanes', label: 'Fuerzas Ducanes' },
      { id: 'periodico', path: '/periodico', label: 'Periódico Institucional' },
      {
        id: 'informacion-institucional',
        path: '/informacion-institucional',
        label: 'Información Institucional',
      },
      { id: 'verificar', path: '/verificar', label: 'Verificación Documental' },
    ],
    publicSectionsHeading: 'Secciones del Portal Público',
    environments: {
      public: 'Portal Público',
      member: 'Mi Espacio',
      admin: 'Panel Administrativo',
    },
    actions: {
      enterMySpace: 'Mi Espacio',
      openMenu: 'Abrir navegación',
      closeMenu: 'Cerrar navegación',
      returnHome: 'Volver al Inicio',
      signInGoogle: 'Acceder con cuenta de Google',
      signingIn: 'Verificando acceso...',
      signOut: 'Cerrar sesión',
      verifyDocuments: 'Verificación Documental',
    },
  },
  coatOfArms: {
    reservedTitle: 'Escudo Oficial de Unifexia',
    reservedCaption:
      'Símbolo institucional oficial del Ducanado Republicano Samaritano Soberano de Unifexia.',
    altText: 'Escudo oficial del Ducanado Republicano Samaritano Soberano de Unifexia',
  },
  labels: {
    accountCategories: {
      registered_user: 'Usuario registrado (sin ciudadanía)',
      citizenship_applicant: 'Solicitante de ciudadanía',
      approved_citizen: 'Ciudadano aprobado',
      restricted: 'Cuenta restringida',
      suspended: 'Cuenta suspendida',
      institutional_member: 'Miembro institucional',
    },
    applicationStatuses: {
      draft: 'Borrador',
      submitted: 'Enviada',
      under_review: 'En revisión',
      info_requested: 'Información adicional requerida',
      approved: 'Aprobada',
      rejected: 'Rechazada',
      cancelled: 'Cancelada',
    },
    applicationTypes: {
      citizenship: 'Solicitud de Ciudadanía',
      identity_correction: 'Corrección de Nombre Legal / Identidad',
      documentation: 'Solicitud Documental',
      nobility: 'Trámite de Nobleza',
      clergy: 'Trámite de Clero',
      ducanes_forces: 'Postulación a Fuerzas Ducanes',
      call_submission: 'Postulación a Convocatoria',
      general: 'Solicitud Institucional General',
    },
  },
  publicPortal: {
    heroEyebrow: 'Ducanado Republicano Samaritano Soberano de Unifexia',
    heroTitle: 'Portal Institucional Oficial de Unifexia',
    heroDescription:
      'Plataforma digital oficial de servicios ciudadanos, trámites documentales, normativa vigente y transparencia institucional del Ducanado Republicano Samaritano Soberano de Unifexia.',
    heroPrimaryCta: 'Ciudadanía y Documentación',
    heroSecondaryCta: 'Información Institucional',
    sectionsDirectoryHeading: 'Secciones del Portal Público',
    sectionsDirectoryLead:
      'Acceso estructurado a las once áreas oficiales de servicio, normativa y transparencia del portal.',
    sections: {
      inicio: {
        order: '01',
        path: '/',
        title: 'Inicio',
        summary: 'Servicios prioritarios, convocatorias vigentes, comunicados oficiales y publicaciones recientes.',
      },
      ciudadania: {
        order: '02',
        path: '/ciudadania',
        title: 'Ciudadanía y Documentación',
        summary: 'Solicitud de ciudadanía, credencial ciudadana, certificados oficiales y convocatorias vigentes.',
      },
      nobleza: {
        order: '03',
        path: '/nobleza',
        title: 'Nobleza',
        summary: 'Servicios y solicitudes formales vinculadas a la Nobleza del Ducanado y convocatorias vigentes.',
      },
      clero: {
        order: '04',
        path: '/clero',
        title: 'Clero',
        summary: 'Servicios y solicitudes formales del Clero del Ducanado y convocatorias vigentes.',
      },
      gobierno: {
        order: '05',
        path: '/gobierno',
        title: 'Gobierno y Política',
        summary: 'Estructura de Gobierno, Directorio Político autorizado e Información Política constitucional.',
      },
      'convocatorias-politicas': {
        order: '06',
        path: '/convocatorias-politicas',
        title: 'Convocatorias Políticas',
        summary: 'Convocatorias oficiales de participación política y pública publicadas por la autoridad competente.',
      },
      leyes: {
        order: '07',
        path: '/leyes',
        title: 'Leyes y Decretos',
        summary: 'Leyes, decretos, resoluciones y actos oficiales con archivo PDF y búsqueda.',
      },
      'fuerzas-ducanes': {
        order: '08',
        path: '/fuerzas-ducanes',
        title: 'Fuerzas Ducanes',
        summary: 'Fuerzas de socorro y protección subordinadas a la autoridad civil bajo la Rectoría de Defensa y Seguridad.',
      },
      periodico: {
        order: '09',
        path: '/periodico',
        title: 'Periódico Institucional',
        summary: 'Publicaciones oficiales abiertas al público general sin requerir cuenta.',
      },
      'informacion-institucional': {
        order: '10',
        path: '/informacion-institucional',
        title: 'Información Institucional',
        summary: 'Identidad oficial, organización constitucional vigente y descarga íntegra de la Constitución.',
      },
      verificar: {
        order: '11',
        path: '/verificar',
        title: 'Verificación Documental',
        summary: 'Validación pública de autenticidad por folio y código de verificación o QR.',
      },
    },
  },
  memberSpace: {
    heading: 'Mi Espacio',
    subtitle: 'Entorno privado autenticado para solicitantes, ciudadanos aprobados y miembros institucionales',
    authRequiredTitle: 'Acceso a Mi Espacio',
    authRequiredBody:
      'Inicie sesión o cree una cuenta base para acceder a su panel personal, consultar sus documentos y gestionar sus solicitudes institucionales.',
    accountIsolationRule:
      'Regla institucional: registrar una cuenta otorga únicamente acceso de usuario registrado y nunca concede ciudadanía, rangos ni privilegios de forma automática.',
    sectionsHeading: 'Secciones de Mi Espacio',
    sections: {
      'panel-personal': {
        order: '01',
        path: '/mi-espacio',
        title: 'Panel Personal',
        summary: 'Resumen de categoría de cuenta, estatus institucional, servicios y notificaciones.',
      },
      perfil: {
        order: '02',
        path: '/mi-espacio/perfil',
        title: 'Perfil de Usuario',
        summary: 'Gestión de nombre de usuario, contraseña, representación institucional y solicitud de corrección de nombre.',
      },
      'mis-documentos': {
        order: '03',
        path: '/mi-espacio/mis-documentos',
        title: 'Mis Documentos',
        summary: 'Biblioteca personal de documentos emitidos, folios, estado de verificación y descargas.',
      },
      'mis-solicitudes': {
        order: '04',
        path: '/mi-espacio/mis-solicitudes',
        title: 'Mis Solicitudes',
        summary: 'Presentación de solicitudes, borradores, seguimiento e historial completo de cambios de estado.',
      },
      'documentos-reservados': {
        order: '05',
        path: '/mi-espacio/documentos-institucionales',
        title: 'Documentos Institucionales',
        summary:
          'Secciones documentales especializadas habilitadas dinámicamente según sus estados institucionales activos.',
      },
    },
  },
  adminPanel: {
    heading: 'Panel Administrativo',
    subtitle: 'Entorno protegido con control granular de permisos por módulo',
    authRequiredTitle: 'Acceso Restringido al Panel Administrativo',
    authRequiredBody:
      'Inicie sesión con una cuenta autorizada por la administración institucional. El sistema verifica los permisos en base de datos y servidor.',
    rbacNoticeTitle: 'Control de acceso basado en roles (RBAC)',
    rbacNoticeBody:
      'Cada administrador visualiza y ejecuta únicamente los módulos habilitados explícitamente en su registro de permisos.',
    modulesHeading: 'Módulos Administrativos',
    modules: {
      panel: {
        order: '01',
        path: '/admin',
        title: 'Panel General',
        summary: 'Resumen operativo en tiempo real de solicitudes, emisiones, convocatorias y bitácora.',
      },
      solicitudes: {
        order: '02',
        path: '/admin/solicitudes',
        title: 'Solicitudes y Trámites',
        summary: 'Revisión, solicitud de información adicional, aprobación ciudadana y rechazo fundamentado.',
      },
      documentos: {
        order: '03',
        path: '/admin/documentos',
        title: 'Oficina Documental',
        summary:
          'Servicios documentales para ciudadanos y miembros, emisión manual o dirigida a titulares, reexpedición y anulación.',
      },
      leyes: {
        order: '04',
        path: '/admin/leyes',
        title: 'Documentos Institucionales',
        summary:
          'Gestión integral por fichas documentales, categorías, folios configurables, diseño o carga PDF y publicación controlada.',
      },
      convocatorias: {
        order: '05',
        path: '/admin/convocatorias',
        title: 'Convocatorias',
        summary: 'Gestión autónoma de convocatorias, plazos, postulaciones, evaluación, resultados y publicación.',
      },
      'centro-firmas-sellos': {
        order: '06',
        path: '/admin/centro-firmas-sellos',
        title: 'Centro de Firmas y Sellos',
        summary: 'Repositorio oficial de autoridades, entidades, firmas manuscritas digitales, sellos, vigencias e historial documental.',
      },
      'periodico-admin': {
        order: '07',
        path: '/admin/periodico',
        title: 'Periódico Institucional',
        summary: 'Creación, borrador, vista previa, publicación y archivo de artículos.',
      },
      comunicados: {
        order: '08',
        path: '/admin/comunicados',
        title: 'Comunicados Oficiales',
        summary: 'Emisión y publicación de comunicados públicos o dirigidos a ciudadanos.',
      },
      autoridades: {
        order: '09',
        path: '/admin/autoridades',
        title: 'Autoridades',
        summary: 'Gestión exclusiva de cuentas administrativas institucionales y con titular, categorías oficiales, permisos granulares y auditoría.',
      },
      registro: {
        order: '10',
        path: '/admin/registro',
        title: 'Registro y Base de Datos',
        summary: 'Padrón oficial de ciudadanos aprobados, registro documental verificable e índice público de verificación.',
      },
      'estados-institucionales': {
        order: '11',
        path: '/admin/estados-institucionales',
        title: 'Estados Institucionales',
        summary: 'Catálogo de estatus institucionales y asignación controlada a cuentas.',
      },
      configuracion: {
        order: '12',
        path: '/admin/configuracion',
        title: 'Configuración y Ajustes',
        summary: 'Configuración institucional pública, enlace de Constitución y gestión de permisos administrativos.',
      },
    },
  },
  footer: {
    institutionalNotice:
      'Portal Institucional Oficial de Unifexia — Ducanado Republicano Samaritano Soberano de Unifexia.',
    environmentLinksTitle: 'Entornos del portal',
    architectureTitle: 'Secciones principales',
    architectureLinks: [
      { label: 'Ciudadanía y Documentación', path: '/ciudadania' },
      { label: 'Gobierno y Política', path: '/gobierno' },
      { label: 'Convocatorias Políticas', path: '/convocatorias-politicas' },
      { label: 'Leyes y Decretos', path: '/leyes' },
      { label: 'Información Institucional', path: '/informacion-institucional' },
    ],
    copyright: 'Ducanado Republicano Samaritano Soberano de Unifexia',
  },
  errors: {
    boundaryTitle: 'Se produjo una interrupción controlada en la interfaz',
    boundaryBody:
      'El sistema ha contenido un error inesperado para proteger la integridad de la sesión. Puede restablecer la vista actual.',
    retryAction: 'Restablecer vista',
  },
};
