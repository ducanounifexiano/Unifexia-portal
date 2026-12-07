import {
  buildPageLocationKey,
  getConfigurablePageByKey,
  resolveDestinationLabels,
} from './portalDestinations';
import type {
  PageSectionBlock,
  PortalConfigRecord,
  PortalPageConfigRecord,
  PortalPageHeaderConfig,
} from '../types/portal';

function defaultHeaderForLocation(
  pageKey: string,
  subpageKey: string,
): PortalPageHeaderConfig {
  const page = getConfigurablePageByKey(pageKey);
  const sub = subpageKey
    ? page?.subpages.find((s) => s.subpageKey === subpageKey)
    : undefined;

  if (sub) {
    return {
      sectionIndex: `Sección ${page?.order || '05'}`,
      sectionLabel: page?.label || 'Portal Institucional',
      title: sub.label,
      description: sub.description || page?.summary || '',
      coverImageUrl: '',
      showHeader: true,
    };
  }

  return {
    sectionIndex: page?.pageKey === 'verificar' ? 'Registro Público' : `Sección ${page?.order || '01'}`,
    sectionLabel: page?.label || 'Portal Público',
    title: page?.label || 'Página Institucional',
    description: page?.summary || '',
    coverImageUrl: '',
    showHeader: true,
  };
}

function buildAuthenticDefaultSections(
  pageKey: string,
  subpageKey: string,
  portalConfig?: PortalConfigRecord | null,
): PageSectionBlock[] {
  const key = buildPageLocationKey(pageKey, subpageKey);

  if (key === 'inicio') {
    return [
      {
        sectionId: 'inicio_hero',
        presetType: 'hero_banner',
        eyebrow: 'Ducanado Republicano Samaritano Soberano de Unifexia',
        title: 'Portal Institucional Oficial de Unifexia',
        subtitle: '',
        body:
          portalConfig?.institutionalSummary?.trim() ||
          'Plataforma digital oficial de servicios ciudadanos, trámites documentales, normativa vigente y transparencia institucional del Ducanado Republicano Samaritano Soberano de Unifexia.',
        imageUrl: portalConfig?.coatOfArmsUrl || '',
        imageAlt: 'Escudo Oficial del Ducanado Republicano Samaritano Soberano de Unifexia',
        imageCaption: 'Escudo Oficial de Unifexia',
        items: [],
        links: [
          {
            linkId: 'inicio_cta_1',
            label: 'Ciudadanía y Documentación',
            url: '/ciudadania',
            variant: 'primary',
            openInNewTab: false,
          },
          {
            linkId: 'inicio_cta_2',
            label: 'Convocatorias Políticas',
            url: '/convocatorias-politicas',
            variant: 'secondary',
            openInNewTab: false,
          },
        ],
        layout: {
          variant: 'sovereign',
          columns: 1,
          alignment: 'left',
          imagePosition: 'right',
          spacing: 'spacious',
          maxWidth: 'full',
          surfaceTone: 'sovereign',
          proportion: '60-40',
        },
        isVisible: true,
        isProtected: true,
        dependencyNote: 'Portada principal vinculada con el módulo de Verificación e Identidad Institucional.',
        orderIndex: 0,
      },
      {
        sectionId: 'inicio_orientacion',
        presetType: 'institutional_presentation',
        eyebrow: 'Transparencia y Consulta Normativa',
        title: 'Leyes, Decretos y Marco Constitucional',
        subtitle: 'Constitución vigente de 53 artículos (7 de noviembre de 2026)',
        body: 'Consulte la organización constitucional de los Cuatro Poderes, el archivo normativo promulgado y el mecanismo permanente de Verificación Pública de Documentos mediante folio o código único.',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: [
          {
            linkId: 'inicio_leyes_lnk',
            label: 'Leyes y Decretos',
            url: '/leyes',
            variant: 'secondary',
            openInNewTab: false,
          },
          {
            linkId: 'inicio_verif_lnk',
            label: 'Verificación Documental',
            url: '/verificar',
            variant: 'ghost',
            openInNewTab: false,
          },
        ],
        layout: {
          variant: 'highlighted',
          columns: 1,
          alignment: 'left',
          imagePosition: 'right',
          spacing: 'normal',
          maxWidth: 'full',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        orderIndex: 1,
      },
    ];
  }

  if (key === 'ciudadania') {
    return [
      {
        sectionId: 'ciudadania_pasos',
        presetType: 'timeline_steps',
        eyebrow: 'Guía de Tramitación',
        title: 'Cómo funcionan las solicitudes',
        subtitle: '',
        body: '',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [
          {
            itemId: 'paso_01',
            title: 'Selección del trámite o servicio',
            subtitle: '',
            badge: '01',
            description:
              'Pulse el trámite o servicio documental que desea solicitar; si aún no ha iniciado sesión, el portal le llevará al acceso o creación de su Cuenta de Unifexia y le devolverá al formulario.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'paso_02',
            title: 'Registro de antecedentes',
            subtitle: '',
            badge: '02',
            description:
              'Complete los datos requeridos para su solicitud de ciudadanía, credencial ciudadana, corrección registral o certificado oficial y adjunte respaldo si aplica.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'paso_03',
            title: 'Seguimiento en Mi Espacio',
            subtitle: '',
            badge: '03',
            description:
              'Siga el estado de revisión y eventuales requerimientos directamente desde su historial en Mi Espacio.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'paso_04',
            title: 'Emisión con folio verificable',
            subtitle: '',
            badge: '04',
            description:
              'Una vez aprobada la solicitud, la resolución y los documentos emitidos quedan registrados con folio verificable.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
        ],
        links: [],
        layout: {
          variant: 'standard',
          columns: 2,
          alignment: 'left',
          imagePosition: 'top',
          spacing: 'normal',
          maxWidth: 'full',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        orderIndex: 0,
      },
    ];
  }

  if (key === 'nobleza') {
    return [
      {
        sectionId: 'nobleza_marco',
        presetType: 'institutional_presentation',
        eyebrow: 'Ámbito Nobiliario',
        title: 'Régimen y acreditación nobiliaria',
        subtitle: '',
        body: 'Ninguna condición nobiliaria se adquiere automáticamente al crear una cuenta en el portal. Toda acreditación o gestión formal ante el ámbito de Nobleza requiere Cuenta de Unifexia verificada y resolución expresa de la autoridad competente.',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: [],
        layout: {
          variant: 'standard',
          columns: 1,
          alignment: 'left',
          imagePosition: 'right',
          spacing: 'normal',
          maxWidth: 'wide',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        orderIndex: 0,
      },
    ];
  }

  if (key === 'clero') {
    return [
      {
        sectionId: 'clero_marco',
        presetType: 'institutional_presentation',
        eyebrow: 'Ámbito Eclesiástico',
        title: 'Organización y gestiones del Clero',
        subtitle: '',
        body: 'El Clero del Ducanado Republicano Samaritano Soberano de Unifexia mantiene su ámbito propio y diferenciado. Toda solicitud, convocatoria o acreditación eclesiástica se tramita mediante expediente verificado y evaluación de la autoridad eclesiástica competente.',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: [],
        layout: {
          variant: 'standard',
          columns: 1,
          alignment: 'left',
          imagePosition: 'right',
          spacing: 'normal',
          maxWidth: 'wide',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        orderIndex: 0,
      },
    ];
  }

  if (key === 'gobierno') {
    return [
      {
        sectionId: 'gob_intro',
        presetType: 'institutional_presentation',
        eyebrow: 'Constitución de 53 artículos · 7 de noviembre de 2026',
        title: 'Arquitectura Constitucional de Unifexia',
        subtitle: 'Consulta por áreas: Estructura, Directorio Político e Información Política',
        body: 'La sección Gobierno y Política organiza en tres subpáginas especializadas la composición de ANPESJ, los Cuatro Poderes Constitucionales, las Diez Rectorías del Poder Ejecutivo, el Directorio Político oficial y los criterios de vida pública.',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: [
          {
            linkId: 'gob_sub_1',
            label: 'Estructura de Gobierno',
            url: '/gobierno?vista=estructura',
            variant: 'primary',
            openInNewTab: false,
          },
          {
            linkId: 'gob_sub_2',
            label: 'Directorio Político',
            url: '/gobierno?vista=directorio',
            variant: 'secondary',
            openInNewTab: false,
          },
        ],
        layout: {
          variant: 'highlighted',
          columns: 1,
          alignment: 'left',
          imagePosition: 'right',
          spacing: 'normal',
          maxWidth: 'full',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        isProtected: true,
        dependencyNote: 'Articula la navegación de las subpáginas constitucionales.',
        orderIndex: 0,
      },
    ];
  }

  if (key === 'gobierno__estructura') {
    return [
      {
        sectionId: 'gob_est_anpesj',
        presetType: 'institutional_presentation',
        eyebrow: 'Órgano Superior Constitucional · Por encima y fuera de los cuatro poderes',
        title: 'ANPESJ — Asamblea Nacional de Política, Economía, Samaritación y Justicia',
        subtitle: 'No es un quinto poder',
        body:
          portalConfig?.anpesjSummary?.trim() ||
          'Órgano rector superior situado por encima y fuera de los cuatro poderes constitucionales, sin constituir un quinto poder. Cuenta con 9 votos totales y ejerce autoridad constitucional respecto a la remoción de Rectores.',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: [],
        layout: {
          variant: 'highlighted',
          columns: 1,
          alignment: 'left',
          imagePosition: 'right',
          spacing: 'normal',
          maxWidth: 'full',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        isProtected: true,
        dependencyNote: 'Disposición orgánica constitucional vinculada a portalConfig.',
        orderIndex: 0,
      },
      {
        sectionId: 'gob_est_poderes',
        presetType: 'cards_grid',
        eyebrow: 'División Orgánica',
        title: 'Los Cuatro Poderes Constitucionales',
        subtitle: 'Órganos superiores bajo el marco de ANPESJ.',
        body: '',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [
          {
            itemId: 'p_1',
            title: 'Poder Ejecutivo',
            subtitle: 'Órgano superior: Rectoría Superior Ducanes',
            badge: 'Poder 01',
            description:
              'Comprende al Ducano como Monarca y Jefe de Estado, al Vicepresidente como Jefe de Gobierno y coordinador ejecutivo, y diez Rectorías especializadas.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'p_2',
            title: 'Poder Legislativo',
            subtitle: 'Órgano superior: Congreso Ducanes',
            badge: 'Poder 02',
            description: 'Poder constitucional cuyo órgano superior es el Congreso Ducanes.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'p_3',
            title: 'Poder Judicial',
            subtitle: 'Órgano superior: Consejo Nacional Judicial',
            badge: 'Poder 03',
            description:
              'Poder constitucional cuyo órgano superior es el Consejo Nacional Judicial.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'p_4',
            title: 'Poder Samaritano',
            subtitle: 'Órgano superior: Consejo Nacional Superior Samaritano',
            badge: 'Poder 04',
            description:
              'Poder constitucional cuyo órgano superior es el Consejo Nacional Superior Samaritano.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
        ],
        links: [],
        layout: {
          variant: 'standard',
          columns: 2,
          alignment: 'left',
          imagePosition: 'top',
          spacing: 'normal',
          maxWidth: 'full',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        isProtected: true,
        dependencyNote: 'Refleja la estructura de los Cuatro Poderes constitucionales.',
        orderIndex: 1,
      },
    ];
  }

  if (key === 'gobierno__directorio') {
    return [
      {
        sectionId: 'gob_dir_nota',
        presetType: 'institutional_presentation',
        eyebrow: 'Titulares Vigentes',
        title: 'Directorio Político Público',
        subtitle: '',
        body: 'Relación oficial de titulares, autoridades políticas y representantes institucionales habilitados para consulta ciudadana. Los nombramientos nominales se alimentan exclusivamente desde el módulo Autoridades y el Directorio autorizado.',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: [],
        layout: {
          variant: 'standard',
          columns: 1,
          alignment: 'left',
          imagePosition: 'right',
          spacing: 'compact',
          maxWidth: 'full',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        isProtected: true,
        dependencyNote: 'Encabezado informativo sobre la tabla dinámica de Autoridades.',
        orderIndex: 0,
      },
    ];
  }

  if (key === 'gobierno__informacion') {
    return [
      {
        sectionId: 'gob_info_grid',
        presetType: 'cards_grid',
        eyebrow: 'Marco Político y Vida Pública',
        title: 'Principios e Información Política',
        subtitle: '',
        body: '',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [
          {
            itemId: 'info_1',
            title: 'Autonomía Electoral, Registral y Política',
            subtitle: '',
            badge: 'Artículos 46–53',
            description:
              'La Constitución protege de manera especial la autonomía funcional en materia de registro, procesos electorales y vida política mediante los órganos bajo la Rectoría de Política, Registro y Democracia.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'info_2',
            title: 'Separación de Funciones y Supervisión Civil',
            subtitle: '',
            badge: 'Equilibrio Orgánico',
            description:
              'El Poder Ejecutivo actúa en separación orgánica respecto del Poder Legislativo, Judicial y Samaritano bajo supervisión de ANPESJ. Las Fuerzas Ducanes permanecen subordinadas a la autoridad civil.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'info_3',
            title: 'Soberanía y Aspiración al Reconocimiento',
            subtitle: '',
            badge: 'Relaciones Exteriores',
            description:
              'Orientadas por la Rectoría de Soberanía, Diplomacia y Relaciones. El Ducanado Republicano Samaritano Soberano de Unifexia aspira formalmente al reconocimiento internacional conforme a la práctica diplomática.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'info_4',
            title: 'Procesos Públicos y Convocatorias',
            subtitle: '',
            badge: 'Participación',
            description:
              portalConfig?.votingInfo?.trim() ||
              'Los procesos políticos, convocatorias de participación y disposiciones normativas se publican únicamente a través de las secciones oficiales del portal.',
            imageUrl: '',
            linkLabel: 'Ver Convocatorias Políticas',
            linkUrl: '/convocatorias-politicas',
            meta: '',
          },
        ],
        links: [],
        layout: {
          variant: 'standard',
          columns: 2,
          alignment: 'left',
          imagePosition: 'top',
          spacing: 'normal',
          maxWidth: 'full',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        orderIndex: 0,
      },
    ];
  }

  if (key === 'fuerzas-ducanes') {
    return [
      {
        sectionId: 'fuerzas_marco',
        presetType: 'institutional_presentation',
        eyebrow: 'Subordinación Civil Constitucional',
        title: 'Misión de Socorro y Protección',
        subtitle: 'Rectoría de Defensa y Seguridad',
        body: 'Las Fuerzas Ducanes cumplen funciones de socorro, auxilio y protección civil del Ducanado Republicano Samaritano Soberano de Unifexia, actuando en estricta subordinación a la autoridad civil bajo la Rectoría de Defensa y Seguridad.',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: [],
        layout: {
          variant: 'standard',
          columns: 1,
          alignment: 'left',
          imagePosition: 'right',
          spacing: 'normal',
          maxWidth: 'wide',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        orderIndex: 0,
      },
    ];
  }

  if (key === 'informacion-institucional') {
    return [
      {
        sectionId: 'info_identidad',
        presetType: 'institutional_presentation',
        eyebrow: 'Identidad Oficial',
        title: 'Denominación Constitucional y Sede Digital',
        subtitle: 'Ducanado Republicano Samaritano Soberano de Unifexia',
        body:
          portalConfig?.institutionalSummary?.trim() ||
          'La denominación constitucional exacta de la institución es Ducanado Republicano Samaritano Soberano de Unifexia. Este sitio digital recibe el nombre oficial de Portal Institucional Oficial de Unifexia.',
        imageUrl: portalConfig?.coatOfArmsUrl || '',
        imageAlt: 'Escudo Oficial de Unifexia',
        imageCaption: 'Escudo Oficial del Ducanado Republicano Samaritano Soberano de Unifexia',
        items: [],
        links: [],
        layout: {
          variant: 'standard',
          columns: 1,
          alignment: 'left',
          imagePosition: 'right',
          spacing: 'normal',
          maxWidth: 'full',
          surfaceTone: 'surface',
          proportion: '70-30',
        },
        isVisible: true,
        isProtected: true,
        dependencyNote: 'Identidad constitucional básica del portal.',
        orderIndex: 0,
      },
      {
        sectionId: 'info_colores',
        presetType: 'cards_grid',
        eyebrow: 'Simbología Nacional',
        title: 'Significado institucional de los colores nacionales',
        subtitle: '',
        body: '',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [
          {
            itemId: 'col_azul',
            title: 'Azul',
            subtitle: '',
            badge: 'Color Principal',
            description: 'Justicia, ayuda humanitaria y derechos.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'col_verde',
            title: 'Verde',
            subtitle: '',
            badge: 'Color Complementario',
            description: 'Proyección y protección ambiental.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'col_blanco',
            title: 'Blanco',
            subtitle: '',
            badge: 'Superficies',
            description: 'Paz.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: 'col_oro',
            title: 'Oro',
            subtitle: '',
            badge: 'Distinción',
            description: 'Monarquía y riqueza de corazón.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
        ],
        links: [],
        layout: {
          variant: 'standard',
          columns: 2,
          alignment: 'left',
          imagePosition: 'top',
          spacing: 'normal',
          maxWidth: 'full',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        orderIndex: 1,
      },
      {
        sectionId: 'info_constitucion',
        presetType: 'featured_documents',
        eyebrow: 'Edición Vigente · 53 Artículos · 7 de noviembre de 2026',
        title:
          portalConfig?.constitutionTitle?.trim() ||
          'Constitución del Ducanado Republicano Samaritano Soberano de Unifexia',
        subtitle: '',
        body:
          portalConfig?.constitutionStatusNote?.trim() ||
          'El texto constitucional se difunde exclusivamente mediante su documento original íntegro. El portal no reescribe, resume ni altera disposición constitucional alguna.',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: portalConfig?.constitutionUrl
          ? [
              {
                linkId: 'const_pdf',
                label: 'Descargar documento constitucional original (PDF)',
                url: portalConfig.constitutionUrl,
                variant: 'primary',
                openInNewTab: true,
              },
            ]
          : [],
        layout: {
          variant: 'highlighted',
          columns: 1,
          alignment: 'left',
          imagePosition: 'top',
          spacing: 'normal',
          maxWidth: 'full',
          surfaceTone: 'surface',
          proportion: 'auto',
        },
        isVisible: true,
        isProtected: true,
        dependencyNote: 'Enlace al documento constitucional original íntegro.',
        orderIndex: 2,
      },
    ];
  }

  if (key === 'verificar') {
    return [
      {
        sectionId: 'verif_integridad',
        presetType: 'institutional_presentation',
        eyebrow: 'Registro y Base de Datos',
        title: 'Alcance de la Verificación Pública de Documentos',
        subtitle: 'Función institucional permanente',
        body: 'La Verificación Pública de Documentos consulta en tiempo real los índices oficiales de folios y códigos únicos del Registro y Base de Datos. Nunca expone expedientes privados, direcciones ni datos personales de los titulares.',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: [],
        layout: {
          variant: 'standard',
          columns: 1,
          alignment: 'left',
          imagePosition: 'top',
          spacing: 'compact',
          maxWidth: 'reading',
          surfaceTone: 'muted',
          proportion: 'auto',
        },
        isVisible: true,
        isProtected: true,
        dependencyNote: 'Vinculada al motor permanente de verificación documental.',
        orderIndex: 0,
      },
    ];
  }

  const labels = resolveDestinationLabels(pageKey, subpageKey);
  const page = getConfigurablePageByKey(pageKey);
  return [
    {
      sectionId: `${key}_intro`,
      presetType: 'institutional_presentation',
      eyebrow: labels.pageLabel,
      title: labels.subpageLabel || labels.pageLabel,
      subtitle: '',
      body:
        page?.summary ||
        'Información institucional oficial correspondiente a esta sección del Portal Institucional Oficial de Unifexia.',
      imageUrl: '',
      imageAlt: '',
      imageCaption: '',
      items: [],
      links: [],
      layout: {
        variant: 'standard',
        columns: 1,
        alignment: 'left',
        imagePosition: 'right',
        spacing: 'normal',
        maxWidth: 'full',
        surfaceTone: 'surface',
        proportion: 'auto',
      },
      isVisible: true,
      orderIndex: 0,
    },
  ];
}

export function buildDefaultPageConfig(
  pageKey: string,
  subpageKey = '',
  portalConfig?: PortalConfigRecord | null,
): PortalPageConfigRecord {
  const locationKey = buildPageLocationKey(pageKey, subpageKey);
  const { pageLabel, subpageLabel } = resolveDestinationLabels(pageKey, subpageKey);

  return {
    locationKey,
    pageKey,
    subpageKey,
    pageLabel,
    subpageLabel,
    headerConfig: defaultHeaderForLocation(pageKey, subpageKey),
    sections: buildAuthenticDefaultSections(pageKey, subpageKey, portalConfig),
    replaceDefaultContent: false,
    status: 'draft',
    version: 1,
    updatedByUid: '',
    updatedByName: '',
    createdAt: null,
    updatedAt: null,
  };
}
