import { BindingService } from '../binding/binding.service';
import { PublishedWorkbookCache } from '../binding/file-store';
import type { MaterialisedWorkbook, WorkbookFileStore } from '../binding/types';
import type { SubmissionDetailRecord, SubmissionRepositoryFactory } from '../submission/types';
import { ExportError } from './export.errors';

export interface PreparedExport {
  readonly detail: SubmissionDetailRecord;
  readonly materialised: MaterialisedWorkbook;
}

/**
 * The immutable export boundary. Both renderers enter through this function,
 * so neither can accidentally read the live fact store or invent a second
 * materialisation path (D18, D19, R5).
 */
export class ExportMaterialiser {
  private readonly cache = new PublishedWorkbookCache();

  constructor(
    private readonly repositoryFactory: SubmissionRepositoryFactory,
    private readonly workbookFileStore: WorkbookFileStore,
  ) {}

  async prepare(input: { readonly tenantId: string; readonly submissionId: string }): Promise<PreparedExport> {
    const repository = this.repositoryFactory.forTenant(input.tenantId);
    const detail = await repository.getSubmissionDetail(input.submissionId);
    if (!detail) {
      throw new ExportError('NOT_FOUND', 'The submission was not found.', { submissionId: input.submissionId });
    }
    if (!detail.snapshot) {
      // A draft has no immutable derivation context. Exporting it from "now"
      // would make identical requests depend on the wall clock and would
      // violate D19; submit first so the normal snapshot is available.
      throw new ExportError(
        'SNAPSHOT_MISSING',
        'The submission has no pinned derivation snapshot.',
        { submissionId: input.submissionId },
      );
    }

    const materialised = await new BindingService(
      repository.bindingRepository,
      this.workbookFileStore,
      this.cache,
    ).materialise({
      tvId: detail.summary.tvId,
      entityId: detail.summary.entityId,
      periodId: detail.summary.periodId,
      scenarioId: detail.summary.scenarioId,
      watermark: detail.snapshot.factWatermark,
      evalContext: detail.snapshot.evalContext,
      ...(detail.summary.kind === 'CONSOLIDATED'
        ? { consolidatedSubmissionId: detail.summary.submissionId }
        : {}),
      submissionOverlay: detail.overlay,
    });

    const blockingIssues = materialised.issues.filter((issue) => issue.severity === 'ERROR');
    if (blockingIssues.length > 0) {
      throw new ExportError(
        'MATERIALISE_FAILED',
        'The submission could not be materialised for export.',
        { issueCodes: blockingIssues.map((issue) => issue.code) },
      );
    }

    return { detail, materialised };
  }
}
