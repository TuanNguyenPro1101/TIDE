import type { BindingRepository, WorkbookFileStore } from '../binding/types';
import type { TideDatabase } from '@tide/db';
import type { TemplateAuthoringRepository } from '../data/template-authoring.repository';

export const TEMPLATE_BINDING_REPOSITORY_FACTORY = Symbol('TEMPLATE_BINDING_REPOSITORY_FACTORY');
export const TEMPLATE_WORKBOOK_FILE_STORE = Symbol('TEMPLATE_WORKBOOK_FILE_STORE');
export const TEMPLATE_AUTHORING_REPOSITORY = Symbol('TEMPLATE_AUTHORING_REPOSITORY');

export interface BindingRepositoryFactory {
  forTenant(tenantId: string): BindingRepository;
}

export interface TemplatePublishModuleOptions {
  readonly database: TideDatabase;
  readonly repositoryFactory: BindingRepositoryFactory;
  readonly fileStore: WorkbookFileStore;
}

export type { TemplateAuthoringRepository };
