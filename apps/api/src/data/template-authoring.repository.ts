import { sql, type Transaction } from 'kysely';
import type { Database, TideDatabase } from '@tide/db';
import type { TemplateVersionIssuanceScope, TemplateVersionStatus } from '@tide/shared';

type QueryExecutor = TideDatabase | Transaction<Database>;

export interface TemplateAuthoringVersionRecord {
  readonly tvId: string;
  readonly templateId: string;
  readonly tenantId: string;
  readonly versionNo: number;
  readonly status: TemplateVersionStatus;
  readonly publishedAt: Date | null;
  readonly authoredDocumentFileId: string | null;
}

export interface TemplateAuthoringTemplateRecord {
  readonly templateId: string;
  readonly code: string;
  readonly name: string;
  readonly versions: readonly {
    readonly tvId: string;
    readonly versionNo: number;
    readonly status: TemplateVersionStatus;
    readonly publishedAt: Date | null;
    readonly issuanceScope: TemplateVersionIssuanceScope | null;
  }[];
}

export type SaveTemplateDocumentResult =
  | { readonly kind: 'SAVED'; readonly savedAt: Date }
  | { readonly kind: 'NOT_FOUND' }
  | { readonly kind: 'NOT_DRAFT'; readonly status: TemplateVersionStatus };

export type CreateTemplateResult =
  | {
      readonly kind: 'CREATED';
      readonly templateId: string;
      readonly code: string;
      readonly name: string;
      readonly version: TemplateAuthoringVersionRecord;
    }
  | { readonly kind: 'DUPLICATE_CODE'; readonly code: string };

export interface TemplateAuthoringRepository {
  withTransaction<T>(callback: (repository: TemplateAuthoringRepository) => Promise<T>): Promise<T>;
  createTemplate(input: {
    readonly tenantId: string;
    readonly code: string;
    readonly name: string;
    readonly authoredDocumentFileId: string;
  }): Promise<CreateTemplateResult>;
  getTemplates(tenantId: string): Promise<readonly TemplateAuthoringTemplateRecord[]>;
  getTemplateVersion(
    tenantId: string,
    tvId: string,
  ): Promise<TemplateAuthoringVersionRecord | undefined>;
  saveAuthoredDocumentFile(
    tenantId: string,
    tvId: string,
    fileId: string,
  ): Promise<SaveTemplateDocumentResult>;
}

function status(value: string): TemplateVersionStatus {
  if (value === 'DRAFT' || value === 'PUBLISHED' || value === 'RETIRED') return value;
  throw new Error(`Unknown template version status from database: ${value}`);
}

export class PostgresTemplateAuthoringRepository implements TemplateAuthoringRepository {
  constructor(
    private readonly database: QueryExecutor,
    private readonly root: TideDatabase | undefined = database as TideDatabase,
  ) {}

  async withTransaction<T>(callback: (repository: TemplateAuthoringRepository) => Promise<T>): Promise<T> {
    if (!this.root) {
      throw new Error('A transaction cannot be started from a transaction-bound repository.');
    }
    return this.root.transaction().execute(async (transaction) => (
      callback(new PostgresTemplateAuthoringRepository(transaction, undefined))
    ));
  }

  async createTemplate(input: {
    readonly tenantId: string;
    readonly code: string;
    readonly name: string;
    readonly authoredDocumentFileId: string;
  }): Promise<CreateTemplateResult> {
    const template = await this.database
      .insertInto('template')
      .values({
        tenant_id: input.tenantId,
        code: input.code,
        name: input.name,
      })
      .onConflict((oc) => oc.columns(['tenant_id', 'code']).doNothing())
      .returning(['template_id', 'tenant_id', 'code', 'name'])
      .executeTakeFirst();

    if (!template) {
      return { kind: 'DUPLICATE_CODE', code: input.code };
    }

    const version = await this.database
      .insertInto('template_version')
      .values({
        template_id: template.template_id,
        tenant_id: input.tenantId,
        version_no: 1,
        status: 'DRAFT',
        workbook_file_id: null,
        authored_document_file_id: input.authoredDocumentFileId,
        published_at: null,
        published_by: null,
      })
      .returning([
        'tv_id',
        'template_id',
        'tenant_id',
        'version_no',
        'status',
        'published_at',
        'authored_document_file_id',
      ])
      .executeTakeFirstOrThrow();

    return {
      kind: 'CREATED',
      templateId: template.template_id,
      code: template.code,
      name: template.name,
      version: {
        tvId: version.tv_id,
        templateId: version.template_id,
        tenantId: version.tenant_id,
        versionNo: version.version_no,
        status: status(version.status),
        publishedAt: version.published_at,
        authoredDocumentFileId: version.authored_document_file_id,
      },
    };
  }

  async getTemplates(tenantId: string): Promise<readonly TemplateAuthoringTemplateRecord[]> {
    const [templates, versions, scopeRows] = await Promise.all([
      this.database
        .selectFrom('template')
        .select(['template_id', 'code', 'name'])
        .where('tenant_id', '=', tenantId)
        .orderBy('code')
        .orderBy('template_id')
        .execute(),
      this.database
        .selectFrom('template_version')
        .select(['tv_id', 'template_id', 'version_no', 'status', 'published_at'])
        .where('tenant_id', '=', tenantId)
        .orderBy('template_id')
        .orderBy('version_no')
        .execute(),
      // A generated result template is pinned to exactly one unit and one
      // quarter (migration 0033); read-only join, tenant-scoped like every
      // neighbour query in this file (BRIEF-U2).
      this.database
        .selectFrom('template_version_issuance_scope as scope')
        .innerJoin('entity as scope_entity', (join) => join
          .onRef('scope_entity.entity_id', '=', 'scope.entity_id')
          .onRef('scope_entity.tenant_id', '=', 'scope.tenant_id'))
        .innerJoin('period as scope_period', (join) => join
          .onRef('scope_period.period_id', '=', 'scope.period_id')
          .onRef('scope_period.tenant_id', '=', 'scope.tenant_id'))
        .select([
          'scope.tv_id',
          'scope.entity_id',
          'scope_entity.code as entity_code',
          'scope_entity.name as entity_name',
          'scope.period_id',
          'scope_period.code as period_code',
        ])
        .where('scope.tenant_id', '=', tenantId)
        .execute(),
    ]);

    const scopeByVersion = new Map<string, TemplateVersionIssuanceScope>();
    for (const row of scopeRows) {
      scopeByVersion.set(row.tv_id, {
        entityId: row.entity_id,
        entityCode: row.entity_code,
        entityName: row.entity_name,
        periodId: row.period_id,
        periodCode: row.period_code,
      });
    }

    const versionsByTemplate = new Map<string, TemplateAuthoringTemplateRecord['versions'][number][]>();
    for (const row of versions) {
      const templateVersions = versionsByTemplate.get(row.template_id) ?? [];
      templateVersions.push({
        tvId: row.tv_id,
        versionNo: row.version_no,
        status: status(row.status),
        publishedAt: row.published_at,
        issuanceScope: scopeByVersion.get(row.tv_id) ?? null,
      });
      versionsByTemplate.set(row.template_id, templateVersions);
    }

    return templates.map((row) => ({
      templateId: row.template_id,
      code: row.code,
      name: row.name,
      versions: versionsByTemplate.get(row.template_id) ?? [],
    }));
  }

  async getTemplateVersion(
    tenantId: string,
    tvId: string,
  ): Promise<TemplateAuthoringVersionRecord | undefined> {
    const row = await this.database
      .selectFrom('template_version')
      .select([
        'tv_id',
        'template_id',
        'tenant_id',
        'version_no',
        'status',
        'published_at',
        'authored_document_file_id',
      ])
      .where('tenant_id', '=', tenantId)
      .where('tv_id', '=', tvId)
      .executeTakeFirst();

    if (!row) return undefined;
    return {
      tvId: row.tv_id,
      templateId: row.template_id,
      tenantId: row.tenant_id,
      versionNo: row.version_no,
      status: status(row.status),
      publishedAt: row.published_at,
      authoredDocumentFileId: row.authored_document_file_id,
    };
  }

  async saveAuthoredDocumentFile(
    tenantId: string,
    tvId: string,
    fileId: string,
  ): Promise<SaveTemplateDocumentResult> {
    const updated = await this.database
      .updateTable('template_version')
      .set({ authored_document_file_id: fileId })
      .where('tenant_id', '=', tenantId)
      .where('tv_id', '=', tvId)
      .where('status', '=', 'DRAFT')
      .returning(sql<Date>`CURRENT_TIMESTAMP`.as('saved_at'))
      .executeTakeFirst();

    if (updated) {
      return { kind: 'SAVED', savedAt: new Date(updated.saved_at) };
    }

    const existing = await this.database
      .selectFrom('template_version')
      .select('status')
      .where('tenant_id', '=', tenantId)
      .where('tv_id', '=', tvId)
      .executeTakeFirst();
    if (!existing) return { kind: 'NOT_FOUND' };
    return { kind: 'NOT_DRAFT', status: status(existing.status) };
  }
}
