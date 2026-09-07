import type { ICalcEngine } from '@tide/calc-engine';

import { BindingService } from '../binding/binding.service';
import { PublishedWorkbookCache } from '../binding/file-store';
import type { WorkbookFileStore } from '../binding/types';
import type { JsonLogger } from '../json.logger';
import { renderedCells, renderedHash } from './approved-render';
import type {
  ApprovedRenderRecord,
  SubmissionRepositoryFactory,
  TenantSubmissionRepository,
} from './types';

/**
 * Recompute what every approved submission renders, and compare it with the
 * fingerprint recorded when it was approved.
 *
 * This is the D7-GAP detector. It enumerates nothing about *how* a figure
 * could move — no table list, no verb list, no grant list — so it is the only
 * control here that cannot be defeated by a write path nobody thought of. The
 * cost of that generality is that it says a submission drifted, not which
 * cell: the record is a hash, not the values.
 *
 * A submission whose re-render throws counts as drift, not as an error to
 * swallow. A binding deleted out from under a signed report makes the report
 * unrenderable, which is a worse outcome than a moved number, not a better one.
 */

export type RenderDriftReason = 'HASH_MISMATCH' | 'RENDER_FAILED';

export interface RenderDriftFinding {
  readonly submissionId: string;
  readonly versionNo: number;
  readonly reason: RenderDriftReason;
  readonly expectedHash: string;
  readonly expectedCellCount: number;
  /** Absent when the re-render threw. */
  readonly actualHash: string | null;
  readonly actualCellCount: number | null;
  readonly error: string | null;
}

export interface RenderDriftReport {
  readonly approvedCount: number;
  readonly verifiedCount: number;
  /**
   * Approved submissions carrying no recorded render — written before the
   * column existed, or seeded directly. Not clean, not drifted: unknown.
   */
  readonly unverifiableCount: number;
  readonly drift: readonly RenderDriftFinding[];
}

export class RenderDriftService {
  private readonly cache = new PublishedWorkbookCache();

  constructor(
    private readonly repository: TenantSubmissionRepository,
    private readonly fileStore: WorkbookFileStore,
    private readonly engineFactory: () => ICalcEngine,
  ) {}

  async verify(): Promise<RenderDriftReport> {
    const approved = await this.repository.listApprovedRenders();
    const drift: RenderDriftFinding[] = [];
    let verifiedCount = 0;
    let unverifiableCount = 0;

    for (const record of approved) {
      if (record.renderedHash === null || record.renderedCellCount === null) {
        unverifiableCount += 1;
        continue;
      }
      const finding = await this.verifyOne(record, record.renderedHash, record.renderedCellCount);
      if (finding) {
        drift.push(finding);
      } else {
        verifiedCount += 1;
      }
    }

    return {
      approvedCount: approved.length,
      verifiedCount,
      unverifiableCount,
      drift,
    };
  }

  private async verifyOne(
    record: ApprovedRenderRecord,
    expectedHash: string,
    expectedCellCount: number,
  ): Promise<RenderDriftFinding | null> {
    const engine = this.engineFactory();
    let session: Parameters<ICalcEngine['getValue']>[0] | undefined;
    try {
      // The same materialisation approve performed: the pinned watermark and
      // the pinned eval context, never `now()`.
      // The overlay of *this* submission, supplied rather than looked up.
      // materialise's own lookup filters `is_current = true`, which is right
      // for opening a form and wrong here: after a revision the current
      // version is a different submission, and a superseded approved version
      // would verify against somebody else's draft cells.
      const submissionOverlay = await this.repository.bindingRepository
        .getSubmissionOverlayById(record.submissionId);
      const materialised = await new BindingService(
        this.repository.bindingRepository,
        this.fileStore,
        this.cache,
      ).materialise({
        tvId: record.tvId,
        entityId: record.entityId,
        periodId: record.periodId,
        scenarioId: record.scenarioId,
        watermark: record.snapshot.factWatermark,
        evalContext: record.snapshot.evalContext,
        submissionOverlay,
        ...(record.kind === 'CONSOLIDATED'
          ? { consolidatedSubmissionId: record.submissionId }
          : {}),
      });
      session = await engine.loadWorkbook(
        materialised.def,
        materialised.inputs,
        { platformData: materialised.platformData },
      );
      const recalculated = await engine.recalcAll(session);
      const cells = renderedCells(materialised.def, engine, session, recalculated);
      const actualHash = renderedHash(cells);
      if (actualHash === expectedHash && cells.size === expectedCellCount) {
        return null;
      }
      return {
        submissionId: record.submissionId,
        versionNo: record.versionNo,
        reason: 'HASH_MISMATCH',
        expectedHash,
        expectedCellCount,
        actualHash,
        actualCellCount: cells.size,
        error: null,
      };
    } catch (error) {
      return {
        submissionId: record.submissionId,
        versionNo: record.versionNo,
        reason: 'RENDER_FAILED',
        expectedHash,
        expectedCellCount,
        actualHash: null,
        actualCellCount: null,
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      if (session) {
        engine.dispose(session);
      }
    }
  }
}

export interface TenantRenderDriftReport extends RenderDriftReport {
  readonly tenantId: string;
}

/**
 * Every tenant's approved submissions, verified on a schedule, with the result
 * said out loud.
 *
 * A detector nobody runs is a record, not a control. This is the half that
 * makes 0025 mean something in production: it walks the tenants, verifies each
 * one, and raises the finding to `error` when a signed figure has moved.
 *
 * Drift is not a job failure. Throwing would make pg-boss retry a
 * recomputation that will reach the same answer, and would bury the finding
 * under retry noise. The job completes; the log line is the alarm.
 */
/**
 * The port the scheduled job depends on. An interface rather than the class so
 * the queue module does not take a structural dependency on submission
 * internals, and so a fixture can supply a stub.
 */
export interface RenderDriftVerification {
  verifyAllTenants(): Promise<readonly TenantRenderDriftReport[]>;
}

export class RenderDriftVerifier implements RenderDriftVerification {
  constructor(
    private readonly repositoryFactory: SubmissionRepositoryFactory,
    private readonly fileStore: WorkbookFileStore,
    private readonly engineFactory: () => ICalcEngine,
    private readonly logger: JsonLogger,
  ) {}

  async verifyAllTenants(): Promise<readonly TenantRenderDriftReport[]> {
    const tenantIds = await this.repositoryFactory.listTenantIds();
    const reports: TenantRenderDriftReport[] = [];
    const failed: string[] = [];

    for (const tenantId of tenantIds) {
      // One tenant's failure is not the others' verdict. Until 2026-09-07 this
      // loop had no per-tenant boundary, so a single throw abandoned every
      // tenant after it in iteration order — and because the summary below is
      // written *after* a successful verify, those tenants left no line at all.
      // The night's log then read as a short, clean run. A verification that
      // cannot speak for a submission says so loudly; one that never reached a
      // tenant has to say that too.
      let report: RenderDriftReport;
      try {
        report = await new RenderDriftService(
          this.repositoryFactory.forTenant(tenantId),
          this.fileStore,
          this.engineFactory,
        ).verify();
      } catch (error) {
        failed.push(tenantId);
        this.logger.error(
          {
            event: 'render_drift_tenant_failed',
            tenantId,
            error: error instanceof Error ? error.message : String(error),
          },
          'RenderDrift',
        );
        continue;
      }
      reports.push({ tenantId, ...report });

      const summary = {
        event: 'render_drift_verified',
        tenantId,
        approvedCount: report.approvedCount,
        verifiedCount: report.verifiedCount,
        unverifiableCount: report.unverifiableCount,
        driftCount: report.drift.length,
      };
      if (report.drift.length > 0) {
        this.logger.error(
          {
            ...summary,
            event: 'render_drift_detected',
            drift: report.drift.map((finding) => ({
              submissionId: finding.submissionId,
              versionNo: finding.versionNo,
              reason: finding.reason,
              expectedHash: finding.expectedHash,
              actualHash: finding.actualHash,
              expectedCellCount: finding.expectedCellCount,
              actualCellCount: finding.actualCellCount,
              error: finding.error,
            })),
          },
          'RenderDrift',
        );
      } else if (report.unverifiableCount > 0) {
        // Not clean. An approved submission with no recorded render is one
        // this control cannot speak for, and silence would read as a pass.
        this.logger.warn(summary, 'RenderDrift');
      } else {
        this.logger.log(summary, 'RenderDrift');
      }
    }

    // Drift is not a job failure — the comment above says why, and it still
    // holds. A tenant this control could not verify at all is a different
    // fact: the control did not run, and a transient database or file-store
    // error is exactly what a retry is for. Every tenant has had its turn by
    // the time this throws, so the retry is the only thing that repeats.
    if (failed.length > 0) {
      throw new Error(
        `Render drift verification failed for ${failed.length} of ${tenantIds.length} tenant(s): `
        + `${failed.join(', ')}. The tenants not named here were verified; see the log lines above.`,
      );
    }

    return reports;
  }
}
