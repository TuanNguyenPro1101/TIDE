import type { ICalcEngine } from '@tide/calc-engine';

import { BindingService } from '../binding/binding.service';
import { PublishedWorkbookCache } from '../binding/file-store';
import type { WorkbookFileStore } from '../binding/types';
import { renderedCells, renderedHash } from './approved-render';
import type { ApprovedRenderRecord, TenantSubmissionRepository } from './types';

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
