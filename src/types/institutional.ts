import type { AdminModuleId, MemberSectionId, PublicSectionId } from './navigation';

export interface InstitutionalSectionSpec<T extends string> {
  id: T;
  order: string;
  path: string;
  title: string;
  summary: string;
  targetStage: string;
}

export type PublicCatalog = InstitutionalSectionSpec<PublicSectionId>[];
export type MemberCatalog = InstitutionalSectionSpec<MemberSectionId>[];
export type AdminCatalog = InstitutionalSectionSpec<AdminModuleId>[];

export interface ArchitecturalPillar {
  id: string;
  title: string;
  description: string;
  ruleNote: string;
}
