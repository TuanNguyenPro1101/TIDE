import { sql } from 'kysely';
import type { TideDatabase } from '@tide/db';
import type { TemplateVersionStatus } from '@tide/shared';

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
  }[];
}

export type SaveTemplateDocumentResult =
  | { readonly kind: 'SAVED'; readonly savedAt: Date }
  | { readonly kind: 'NOT_FOUND' }
  | { readonly kind: 'NOT_DRAFT'; readonly status: TemplateVersionStatus };

export interface TemplateAuthoringRepository {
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
  constructor(private readonly database: TideDatabase) {}

  async getTemplates(tenantId: string): Promise<readonly TemplateAuthoringTemplateRecord[]> {
    const [templates, versions] = await Promise.all([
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
    ]);

    const versionsByTemplate = new Map<string, TemplateAuthoringTemplateRecord['versions'][number][]>();
    for (const row of versions) {
      const templateVersions = versionsByTemplate.get(row.template_id) ?? [];
      templateVersions.push({
        tvId: row.tv_id,
        versionNo: row.version_no,
        status: status(row.status),
        publishedAt: row.published_at,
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
