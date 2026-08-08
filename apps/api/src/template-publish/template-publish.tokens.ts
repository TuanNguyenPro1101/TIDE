import type { BindingRepository, WorkbookFileStore } from '../binding/types';

export const TEMPLATE_BINDING_REPOSITORY_FACTORY = Symbol('TEMPLATE_BINDING_REPOSITORY_FACTORY');
export const TEMPLATE_WORKBOOK_FILE_STORE = Symbol('TEMPLATE_WORKBOOK_FILE_STORE');

export interface BindingRepositoryFactory {
  forTenant(tenantId: string): BindingRepository;
}

export interface TemplatePublishModuleOptions {
  readonly repositoryFactory: BindingRepositoryFactory;
  readonly fileStore: WorkbookFileStore;
}
