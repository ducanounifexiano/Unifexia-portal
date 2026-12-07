import type {
  CatalogServiceSectionScope,
  InstitutionalServiceRecord,
  ServiceAvailabilityStatus,
} from '../types/portal';

export type CanonicalServiceTemplate = Omit<
  InstitutionalServiceRecord,
  'updatedByUid' | 'updatedAt'
>;

export const SERVICE_SECTION_LABELS: Record<CatalogServiceSectionScope, string> = {
  ciudadania: 'Ciudadanía y Documentación',
  nobleza: 'Nobleza',
  clero: 'Clero',
  'fuerzas-ducanes': 'Fuerzas Ducanes',
  general: 'Servicios Generales',
};

export const SERVICE_AVAILABILITY_LABELS: Record<ServiceAvailabilityStatus, string> = {
  available: 'Disponible',
  limited: 'Cupo o revisión limitada',
  suspended: 'Suspendido temporalmente',
};

export function isVerificationServiceRecord(
  svc: Pick<InstitutionalServiceRecord, 'serviceId' | 'applicationType' | 'section'>,
): boolean {
  return (
    svc.serviceId === 'svc_public_verification' ||
    svc.applicationType === 'public_verification' ||
    svc.section === 'verificar'
  );
}

/**
 * Catálogo canónico de servicios ordinarios gestionados desde el módulo Servicios.
 * La Verificación Pública de Documentos es una función institucional permanente
 * integrada con Registro y Base de Datos (/verificar) y no pertenece a este catálogo.
 */
export const CANONICAL_INSTITUTIONAL_SERVICES: CanonicalServiceTemplate[] = [
  {
    serviceId: 'svc_citizenship',
    code: 'UNX-SVC-01',
    title: 'Ciudadanía de Unifexia',
    section: 'ciudadania',
    applicationType: 'citizenship',
    targetPath: '/mi-espacio/mis-solicitudes?tipo=citizenship&servicio=svc_citizenship',
    ctaLabel: 'Solicitar ciudadanía',
    eyebrow: 'Incorporación al padrón',
    summary:
      'Solicitud formal para incorporarse al Padrón Oficial de Ciudadanos del Ducanado Republicano Samaritano Soberano de Unifexia mediante revisión administrativa.',
    requirementsNote:
      'Requiere Cuenta de Unifexia verificada, nombre legal completo solicitado y exposición fundamentada.',
    responsibleBody: 'Rectoría de Política, Registro y Democracia',
    availabilityStatus: 'available',
    isPubliclyVisible: true,
    orderIndex: 1,
  },
  {
    serviceId: 'svc_citizen_credential',
    code: 'UNX-SVC-02',
    title: 'Credencial Ciudadana',
    section: 'ciudadania',
    applicationType: 'documentation',
    targetPath:
      '/mi-espacio/mis-solicitudes?tipo=documentation&asunto=Solicitud%20de%20Credencial%20Ciudadana&servicio=svc_citizen_credential',
    ctaLabel: 'Solicitar credencial ciudadana',
    eyebrow: 'Acreditación ciudadana',
    summary:
      'Solicitud de emisión o renovación de credencial ciudadana oficial vinculada a su registro y verificable mediante folio y código QR.',
    requirementsNote:
      'Requiere Cuenta de Unifexia verificada y comprobación de estatus ciudadano o expediente activo.',
    responsibleBody: 'Oficina Documental',
    availabilityStatus: 'available',
    isPubliclyVisible: true,
    orderIndex: 2,
  },
  {
    serviceId: 'svc_official_certificate',
    code: 'UNX-SVC-03',
    title: 'Certificado o Documento Oficial',
    section: 'ciudadania',
    applicationType: 'documentation',
    targetPath:
      '/mi-espacio/mis-solicitudes?tipo=documentation&asunto=Solicitud%20de%20Certificado%20Oficial&servicio=svc_official_certificate',
    ctaLabel: 'Solicitar certificado oficial',
    eyebrow: 'Emisión documental',
    summary:
      'Solicitud ante la Oficina Documental de certificados oficiales, constancias de estatus o documentación institucional autorizada para su cuenta.',
    requirementsNote:
      'Requiere Cuenta de Unifexia verificada y especificación del documento o constancia requerida.',
    responsibleBody: 'Oficina Documental',
    availabilityStatus: 'available',
    isPubliclyVisible: true,
    orderIndex: 3,
  },
  {
    serviceId: 'svc_identity_correction',
    code: 'UNX-SVC-04',
    title: 'Corrección de Nombre Legal / Identidad',
    section: 'ciudadania',
    applicationType: 'identity_correction',
    targetPath:
      '/mi-espacio/mis-solicitudes?tipo=identity_correction&servicio=svc_identity_correction',
    ctaLabel: 'Solicitar corrección de identidad',
    eyebrow: 'Rectificación registral',
    summary:
      'Solicitud administrativa controlada para rectificar un nombre legal verificado en su cuenta o en el Padrón Oficial de Ciudadanos.',
    requirementsNote:
      'Requiere Cuenta de Unifexia verificada, nombre legal corregido y documentación de respaldo si corresponde.',
    responsibleBody: 'Secretaría de Registro y Documentación',
    availabilityStatus: 'available',
    isPubliclyVisible: true,
    orderIndex: 4,
  },
  {
    serviceId: 'svc_nobility',
    code: 'UNX-SVC-05',
    title: 'Solicitud ante el Ámbito de Nobleza',
    section: 'nobleza',
    applicationType: 'nobility',
    targetPath: '/mi-espacio/mis-solicitudes?tipo=nobility&servicio=svc_nobility',
    ctaLabel: 'Solicitar gestión ante la Nobleza',
    eyebrow: 'Solicitud oficial',
    summary:
      'Presentación formal de solicitudes, acreditaciones o gestiones correspondientes a la Nobleza del Ducanado ante la autoridad competente para su valoración y seguimiento en su expediente.',
    requirementsNote:
      'Requiere Cuenta de Unifexia verificada y valoración expresa de la autoridad competente.',
    responsibleBody: 'Ámbito Nobiliario del Ducanado',
    availabilityStatus: 'available',
    isPubliclyVisible: true,
    orderIndex: 5,
  },
  {
    serviceId: 'svc_clergy',
    code: 'UNX-SVC-06',
    title: 'Solicitud ante el Clero',
    section: 'clero',
    applicationType: 'clergy',
    targetPath: '/mi-espacio/mis-solicitudes?tipo=clergy&servicio=svc_clergy',
    ctaLabel: 'Solicitar gestión ante el Clero',
    eyebrow: 'Solicitud oficial',
    summary:
      'Presentación formal de solicitudes, acreditaciones o gestiones vinculadas al ámbito eclesiástico del Ducanado para revisión y seguimiento en su expediente.',
    requirementsNote:
      'Requiere Cuenta de Unifexia verificada y evaluación expresa de la autoridad eclesiástica competente.',
    responsibleBody: 'Autoridad Eclesiástica del Ducanado',
    availabilityStatus: 'available',
    isPubliclyVisible: true,
    orderIndex: 6,
  },
  {
    serviceId: 'svc_ducanes_forces',
    code: 'UNX-SVC-07',
    title: 'Postulación a las Fuerzas Ducanes',
    section: 'fuerzas-ducanes',
    applicationType: 'ducanes_forces',
    targetPath:
      '/mi-espacio/mis-solicitudes?tipo=ducanes_forces&servicio=svc_ducanes_forces',
    ctaLabel: 'Postular a Fuerzas Ducanes',
    eyebrow: 'Postulación oficial',
    summary:
      'Presentación de solicitud formal de ingreso o vinculación a las fuerzas de socorro y protección subordinadas a la autoridad civil bajo la Rectoría de Defensa y Seguridad.',
    requirementsNote:
      'Requiere Cuenta de Unifexia verificada, elegibilidad y autorización de la autoridad civil competente.',
    responsibleBody: 'Rectoría de Defensa y Seguridad',
    availabilityStatus: 'available',
    isPubliclyVisible: true,
    orderIndex: 7,
  },
];

export function mergeWithCanonicalServices(
  persisted: InstitutionalServiceRecord[],
): InstitutionalServiceRecord[] {
  const byId = new Map<string, InstitutionalServiceRecord>();
  for (const svc of persisted) {
    if (!isVerificationServiceRecord(svc)) {
      byId.set(svc.serviceId, svc);
    }
  }
  const merged: InstitutionalServiceRecord[] = [];
  for (const fallback of CANONICAL_INSTITUTIONAL_SERVICES) {
    const existing = byId.get(fallback.serviceId);
    if (existing) {
      merged.push(existing);
      byId.delete(fallback.serviceId);
    } else {
      merged.push({
        ...fallback,
        updatedByUid: 'canonical_default',
        updatedAt: null,
      });
    }
  }
  for (const extra of byId.values()) {
    merged.push(extra);
  }
  return merged.sort((a, b) => a.orderIndex - b.orderIndex);
}
