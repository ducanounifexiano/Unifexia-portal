import type {
  PageSectionBlock,
  PageSectionLayout,
  PageSectionPresetType,
} from '../types/portal';

export interface SectionLibraryPresetMeta {
  presetType: PageSectionPresetType;
  category: string;
  label: string;
  description: string;
  defaultLayout: PageSectionLayout;
}

export const SECTION_LIBRARY_PRESETS: SectionLibraryPresetMeta[] = [
  {
    presetType: 'hero_banner',
    category: 'Portadas y banners',
    label: 'Portada / Banner institucional',
    description: 'Encabezado destacado con fondo soberano o claro, texto principal, imagen opcional y botones de acción.',
    defaultLayout: {
      variant: 'sovereign',
      columns: 1,
      alignment: 'left',
      imagePosition: 'right',
      spacing: 'spacious',
      maxWidth: 'full',
      surfaceTone: 'sovereign',
      proportion: '60-40',
    },
  },
  {
    presetType: 'institutional_presentation',
    category: 'Presentación institucional',
    label: 'Presentación institucional',
    description: 'Bloque formal de exposición institucional con ante-título, cuerpo editorial y enlaces oficiales.',
    defaultLayout: {
      variant: 'highlighted',
      columns: 1,
      alignment: 'left',
      imagePosition: 'right',
      spacing: 'normal',
      maxWidth: 'wide',
      surfaceTone: 'surface',
      proportion: '70-30',
    },
  },
  {
    presetType: 'text_image_block',
    category: 'Bloques de texto e imagen',
    label: 'Bloque de texto e imagen',
    description: 'Composición equilibrada de contenido informativo acompañado de fotografía, escudo o recurso gráfico.',
    defaultLayout: {
      variant: 'standard',
      columns: 1,
      alignment: 'left',
      imagePosition: 'right',
      spacing: 'normal',
      maxWidth: 'full',
      surfaceTone: 'surface',
      proportion: '50-50',
    },
  },
  {
    presetType: 'cards_grid',
    category: 'Tarjetas',
    label: 'Cuadrícula de tarjetas informativas',
    description: 'Conjunto configurable de tarjetas en 1, 2 o 3 columnas con título, descripción e imagen o enlace opcional.',
    defaultLayout: {
      variant: 'standard',
      columns: 2,
      alignment: 'left',
      imagePosition: 'top',
      spacing: 'normal',
      maxWidth: 'full',
      surfaceTone: 'surface',
      proportion: 'auto',
    },
  },
  {
    presetType: 'media_gallery',
    category: 'Galerías',
    label: 'Galería visual institucional',
    description: 'Presentación ordenada de imágenes, símbolos, actos o registros gráficos con pie descriptivo.',
    defaultLayout: {
      variant: 'standard',
      columns: 3,
      alignment: 'left',
      imagePosition: 'top',
      spacing: 'normal',
      maxWidth: 'full',
      surfaceTone: 'canvas',
      proportion: 'auto',
    },
  },
  {
    presetType: 'directory_list',
    category: 'Directorios',
    label: 'Directorio estructurado',
    description: 'Relación ordenada de órganos, dependencias, atribuciones o puntos de contacto institucionales.',
    defaultLayout: {
      variant: 'standard',
      columns: 2,
      alignment: 'left',
      imagePosition: 'top',
      spacing: 'normal',
      maxWidth: 'full',
      surfaceTone: 'surface',
      proportion: 'auto',
    },
  },
  {
    presetType: 'faq_accordion',
    category: 'Preguntas frecuentes',
    label: 'Preguntas frecuentes y aclaraciones',
    description: 'Bloque desplegable o listado claro de dudas frecuentes y respuestas institucionales.',
    defaultLayout: {
      variant: 'standard',
      columns: 1,
      alignment: 'left',
      imagePosition: 'top',
      spacing: 'normal',
      maxWidth: 'reading',
      surfaceTone: 'surface',
      proportion: 'auto',
    },
  },
  {
    presetType: 'timeline_steps',
    category: 'Cronologías',
    label: 'Cronología o secuencia de pasos',
    description: 'Secuencia numerada para procesos institucionales, hitos históricos o etapas reglamentarias.',
    defaultLayout: {
      variant: 'standard',
      columns: 2,
      alignment: 'left',
      imagePosition: 'top',
      spacing: 'normal',
      maxWidth: 'full',
      surfaceTone: 'surface',
      proportion: 'auto',
    },
  },
  {
    presetType: 'featured_documents',
    category: 'Documentos destacados',
    label: 'Documentos o referencias destacadas',
    description: 'Vitrina informativa para resaltar textos normativos o referencias institucionales clave con enlace seguro.',
    defaultLayout: {
      variant: 'highlighted',
      columns: 2,
      alignment: 'left',
      imagePosition: 'top',
      spacing: 'normal',
      maxWidth: 'full',
      surfaceTone: 'muted',
      proportion: 'auto',
    },
  },
];

export function createSectionId(prefix = 'sec'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function createItemId(prefix = 'item'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createLinkId(): string {
  return `lnk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createSectionFromPreset(
  presetType: PageSectionPresetType,
  orderIndex: number,
): PageSectionBlock {
  const sectionId = createSectionId();
  const meta = SECTION_LIBRARY_PRESETS.find((p) => p.presetType === presetType);
  const defaultLayout: PageSectionLayout = meta
    ? { ...meta.defaultLayout }
    : {
        variant: 'standard',
        columns: 1,
        alignment: 'left',
        imagePosition: 'right',
        spacing: 'normal',
        maxWidth: 'full',
        surfaceTone: 'surface',
        proportion: 'auto',
      };

  switch (presetType) {
    case 'hero_banner':
      return {
        sectionId,
        presetType,
        eyebrow: 'Portal Institucional Oficial de Unifexia',
        title: 'Encabezado Institucional Configurable',
        subtitle: 'Subtítulo de presentación para esta sección pública',
        body: 'Redacte aquí el mensaje principal o aviso institucional de apertura para los visitantes del portal.',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: [
          {
            linkId: createLinkId(),
            label: 'Consultar información',
            url: '/informacion-institucional',
            variant: 'primary',
            openInNewTab: false,
          },
        ],
        layout: defaultLayout,
        isVisible: true,
        orderIndex,
      };

    case 'institutional_presentation':
      return {
        sectionId,
        presetType,
        eyebrow: 'Presentación Institucional',
        title: 'Título de presentación',
        subtitle: '',
        body: 'Describa aquí las funciones, objetivos o disposiciones generales correspondientes a esta sección del portal.',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: [],
        layout: defaultLayout,
        isVisible: true,
        orderIndex,
      };

    case 'text_image_block':
      return {
        sectionId,
        presetType,
        eyebrow: 'Información Destacada',
        title: 'Bloque informativo con recurso gráfico',
        subtitle: '',
        body: 'Desarrolle aquí el texto informativo. Puede cargar o enlazar una imagen institucional y ajustar su posición y proporción desde el panel lateral.',
        imageUrl: '',
        imageAlt: 'Imagen institucional',
        imageCaption: '',
        items: [],
        links: [],
        layout: defaultLayout,
        isVisible: true,
        orderIndex,
      };

    case 'cards_grid':
      return {
        sectionId,
        presetType,
        eyebrow: 'Bloques Temáticos',
        title: 'Tarjetas de información',
        subtitle: 'Organice ejes, principios o áreas informativas en tarjetas configurables.',
        body: '',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [
          {
            itemId: createItemId(),
            title: 'Primer elemento informativo',
            subtitle: '',
            badge: 'Eje 01',
            description: 'Descripción concisa del primer apartado informativo.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: createItemId(),
            title: 'Segundo elemento informativo',
            subtitle: '',
            badge: 'Eje 02',
            description: 'Descripción concisa del segundo apartado informativo.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
        ],
        links: [],
        layout: defaultLayout,
        isVisible: true,
        orderIndex,
      };

    case 'media_gallery':
      return {
        sectionId,
        presetType,
        eyebrow: 'Archivo Gráfico',
        title: 'Galería institucional',
        subtitle: 'Selección visual de recursos oficiales aprobados.',
        body: '',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [
          {
            itemId: createItemId(),
            title: 'Recurso gráfico 01',
            subtitle: '',
            badge: 'Archivo',
            description: 'Pie descriptivo de la imagen o lámina institucional.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
        ],
        links: [],
        layout: defaultLayout,
        isVisible: true,
        orderIndex,
      };

    case 'directory_list':
      return {
        sectionId,
        presetType,
        eyebrow: 'Organización',
        title: 'Directorio de dependencias y áreas',
        subtitle: '',
        body: '',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [
          {
            itemId: createItemId(),
            title: 'Órgano o dependencia',
            subtitle: 'Ámbito de competencia',
            badge: '01',
            description: 'Descripción de atribuciones o alcance informativo.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
        ],
        links: [],
        layout: defaultLayout,
        isVisible: true,
        orderIndex,
      };

    case 'faq_accordion':
      return {
        sectionId,
        presetType,
        eyebrow: 'Orientación al Ciudadano',
        title: 'Preguntas frecuentes',
        subtitle: 'Aclaraciones generales sobre esta sección.',
        body: '',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [
          {
            itemId: createItemId(),
            title: '¿Cómo se consultan o tramitan los asuntos de esta sección?',
            subtitle: '',
            badge: '01',
            description:
              'La consulta informativa pública está abierta a todo visitante. Los trámites formales se canalizan mediante su Cuenta de Unifexia en Mi Espacio.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
        ],
        links: [],
        layout: defaultLayout,
        isVisible: true,
        orderIndex,
      };

    case 'timeline_steps':
      return {
        sectionId,
        presetType,
        eyebrow: 'Procedimiento o Cronología',
        title: 'Secuencia de pasos / hitos',
        subtitle: '',
        body: '',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [
          {
            itemId: createItemId(),
            title: 'Etapa 01',
            subtitle: '',
            badge: '01',
            description: 'Descripción de la primera etapa o hito.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
          {
            itemId: createItemId(),
            title: 'Etapa 02',
            subtitle: '',
            badge: '02',
            description: 'Descripción de la segunda etapa o hito.',
            imageUrl: '',
            linkLabel: '',
            linkUrl: '',
            meta: '',
          },
        ],
        links: [],
        layout: defaultLayout,
        isVisible: true,
        orderIndex,
      };

    case 'featured_documents':
      return {
        sectionId,
        presetType,
        eyebrow: 'Referencias Oficiales',
        title: 'Documentos o enlaces destacados',
        subtitle:
          'Nota: los documentos vinculados a titulares se gestionan en Oficina Documental y los documentos generales en Documentos Institucionales.',
        body: '',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [
          {
            itemId: createItemId(),
            title: 'Documento o referencia institucional',
            subtitle: 'Referencia normativa',
            badge: 'Vigente',
            description: 'Resumen informativo del texto de referencia.',
            imageUrl: '',
            linkLabel: 'Consultar sección',
            linkUrl: '/leyes',
            meta: '',
          },
        ],
        links: [],
        layout: defaultLayout,
        isVisible: true,
        orderIndex,
      };

    case 'custom_blank':
    default:
      return {
        sectionId,
        presetType: 'custom_blank',
        eyebrow: '',
        title: 'Nueva sección personalizada',
        subtitle: '',
        body: '',
        imageUrl: '',
        imageAlt: '',
        imageCaption: '',
        items: [],
        links: [],
        layout: defaultLayout,
        isVisible: true,
        orderIndex,
      };
  }
}
