import { sql } from 'kysely';
import type { TideDatabase } from '@tide/db';
import {
  issuanceProgressResponseSchema,
  submissionStates,
  type IssuanceProgressRequest,
  type IssuanceProgressResponse,
  type SubmissionState,
} from '@tide/shared';

import { calculateWorkingDaysRemaining } from './working-calendar';

interface ProgressRow {
  submission_id: string;
  entity_id: string;
  entity_code: string;
  entity_name: string;
  template_code: string;
  template_name: string;
  kind: 'UNIT' | 'CONSOLIDATED';
  state: SubmissionState;
  due_at: Date | null;
  last_actor: string | null;
  last_actor_name: string | null;
  last_at: Date | null;
}

export class PostgresProgressRepository {
  constructor(private readonly database: TideDatabase) {}

  async getProgress(input: IssuanceProgressRequest & {
    readonly tenantId: string;
    readonly now: Date;
    readonly actorEntityId: string;
    readonly roleCode: string;
  }):
    Promise<IssuanceProgressResponse> {
    const entityScope = input.roleCode === 'PARENT_APPROVER'
      ? sql``
      : sql`AND s.entity_id = ${input.actorEntityId}::uuid`;
    const result = await sql<ProgressRow>`
      SELECT s.submission_id,
             s.entity_id,
             entity.code AS entity_code,
             entity.name AS entity_name,
             t.code AS template_code,
             t.name AS template_name,
             s.kind,
             s.state,
             s.due_at,
             event.actor AS last_actor,
             actor_user.display_name AS last_actor_name,
             event.at AS last_at
        FROM submission s
        JOIN entity
          ON entity.entity_id = s.entity_id
         AND entity.tenant_id = s.tenant_id
        JOIN template_version tv
          ON tv.tv_id = s.tv_id
         AND tv.tenant_id = s.tenant_id
        JOIN template t
          ON t.template_id = tv.template_id
         AND t.tenant_id = tv.tenant_id
        LEFT JOIN LATERAL (
          SELECT submission_event.actor, submission_event.at
            FROM submission_event
           WHERE submission_event.submission_id = s.submission_id
             AND submission_event.tenant_id = s.tenant_id
           ORDER BY submission_event.at DESC, submission_event.event_id DESC
           LIMIT 1
        ) event ON TRUE
        LEFT JOIN app_user actor_user
          ON actor_user.tenant_id = s.tenant_id
         AND actor_user.user_id::text = event.actor
       WHERE s.tenant_id = ${input.tenantId}::uuid
         AND s.period_id = ${input.periodId}::uuid
         AND s.scenario_id = ${input.scenarioId}::uuid
         AND s.is_current = TRUE
         ${entityScope}
       ORDER BY CASE WHEN s.kind = 'CONSOLIDATED' THEN 1 ELSE 0 END,
                entity.code,
                t.code,
                s.submission_id
    `.execute(this.database);

    const items: IssuanceProgressResponse['items'] = [];
    for (const row of result.rows) {
      let workingDaysRemaining: number | null = null;
      if (row.due_at !== null) {
        workingDaysRemaining = await calculateWorkingDaysRemaining(this.database, {
          tenantId: input.tenantId,
          dueAt: row.due_at,
          now: input.now,
        });
      }
      items.push({
        submissionId: row.submission_id,
        entityId: row.entity_id,
        entityCode: row.entity_code,
        entityName: row.entity_name,
        templateCode: row.template_code,
        templateName: row.template_name,
        kind: row.kind,
        state: row.state,
        dueAt: row.due_at?.toISOString() ?? null,
        workingDaysRemaining,
        lastEvent: row.last_actor === null || row.last_at === null
          ? null
          : {
            actor: row.last_actor,
            actorName: row.last_actor_name,
            at: row.last_at.toISOString(),
          },
      });
    }

    const counts = new Map<SubmissionState, number>(submissionStates.map((state) => [state, 0]));
    for (const item of items) counts.set(item.state, (counts.get(item.state) ?? 0) + 1);
    return issuanceProgressResponseSchema.parse({
      periodId: input.periodId,
      scenarioId: input.scenarioId,
      items,
      summary: submissionStates.map((state) => ({ state, count: counts.get(state) ?? 0 })),
    });
  }
}
