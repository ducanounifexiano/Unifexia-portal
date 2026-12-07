export type PortalEnvironment = 'public' | 'member' | 'admin';

export type PublicSectionId =
  | 'inicio'
  | 'ciudadania'
  | 'nobleza'
  | 'clero'
  | 'gobierno'
  | 'convocatorias-politicas'
  | 'leyes'
  | 'fuerzas-ducanes'
  | 'periodico'
  | 'informacion-institucional'
  | 'verificar';

export type MemberSectionId =
  | 'panel-personal'
  | 'perfil'
  | 'mis-documentos'
  | 'mis-solicitudes'
  | 'documentos-reservados';

export type AdminModuleId =
  | 'panel'
  | 'solicitudes'
  | 'documentos'
  | 'leyes'
  | 'convocatorias'
  | 'periodico-admin'
  | 'comunicados'
  | 'centro-firmas-sellos'
  | 'autoridades'
  | 'registro'
  | 'estados-institucionales'
  | 'configuracion';

export interface PortalRouteMatch {
  environment: PortalEnvironment;
  sectionId: PublicSectionId | MemberSectionId | AdminModuleId;
  path: string;
}
