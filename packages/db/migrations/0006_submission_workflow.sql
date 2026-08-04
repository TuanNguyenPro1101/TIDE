-- up
-- L4 SUBMISSION / WORKFLOW — drafts, approval, SLA. ERD.md §L4.
--
-- Draft and truth are different spaces. submission_cell_value is the grid
-- someone is typing into; it never touches the fact store. On approval the
-- server recalculates from the template and writes facts (R5) — the browser's
-- numbers are never trusted into approval.
--
-- The `state` machine itself is a separate Ask-first item. The column and its
-- CHECK are the agreed shape; the transition table is not decided here, and
-- nothing may hardcode transitions until it is.

CREATE TABLE submission (
  submission_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenant (tenant_id),
  tv_id            UUID NOT NULL,
  entity_id        UUID NOT NULL,
  period_id        UUID NOT NULL,
  scenario_id      UUID NOT NULL,
  state            TEXT NOT NULL CHECK (state IN (
                     'DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'APPROVED', 'CANCELLED')),
  -- pessimistic lock per submission; no collaborative editing (D14)
  locked_by        TEXT,
  lock_expires_at  TIMESTAMPTZ,
  due_at           TIMESTAMPTZ,
  submitted_at     TIMESTAMPTZ,
  snapshot_id      UUID REFERENCES derivation_snapshot (snapshot_id),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tv_id, entity_id, period_id, scenario_id),
  UNIQUE (submission_id, tenant_id),
  FOREIGN KEY (tv_id, tenant_id)       REFERENCES template_version (tv_id, tenant_id),
  FOREIGN KEY (entity_id, tenant_id)   REFERENCES entity (entity_id, tenant_id),
  FOREIGN KEY (period_id, tenant_id)   REFERENCES period (period_id, tenant_id),
  FOREIGN KEY (scenario_id, tenant_id) REFERENCES scenario (scenario_id, tenant_id),
  CHECK ((locked_by IS NULL) = (lock_expires_at IS NULL)),
  -- D7: an approved submission must be reproducible, which means it must have
  -- pinned what it was computed from
  CHECK (state <> 'APPROVED' OR snapshot_id IS NOT NULL)
);

CREATE INDEX submission_queue_idx ON submission (tenant_id, state, due_at);

-- Autosave is batched, not per cell (D17): dirty cells stay in the client,
-- debounce 3–5s, one write keyed by submission. 300 concurrent users making a
-- few changes a second would otherwise be thousands of writes a second for
-- something nobody needs in real time.
CREATE TABLE submission_cell_value (
  submission_id UUID NOT NULL REFERENCES submission (submission_id) ON DELETE CASCADE,
  sheet_name    TEXT NOT NULL,
  cell_ref      TEXT NOT NULL,
  tenant_id     UUID NOT NULL REFERENCES tenant (tenant_id),
  raw_value     TEXT,
  value_type    TEXT NOT NULL CHECK (value_type IN ('NUMBER', 'TEXT', 'BOOLEAN', 'DATE', 'EMPTY')),
  updated_by    TEXT NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (submission_id, sheet_name, cell_ref)
);

CREATE TABLE submission_event (
  event_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES submission (submission_id) ON DELETE CASCADE,
  tenant_id     UUID NOT NULL REFERENCES tenant (tenant_id),
  from_state    TEXT,
  to_state      TEXT NOT NULL,
  actor         TEXT NOT NULL,
  comment       TEXT,
  at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX submission_event_submission_idx ON submission_event (submission_id, at);

-- SLA hours are counted against working_calendar, not wall-clock (D30). A
-- deadline that lands on the 29th of Tết without the SLA stretching is a
-- complaint in the first cycle.
CREATE TABLE workflow_route (
  route_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenant (tenant_id),
  tv_id     UUID NOT NULL,
  step_no   INTEGER NOT NULL,
  role_code TEXT NOT NULL,
  sla_hours INTEGER NOT NULL,
  is_final  BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (tv_id, step_no),
  FOREIGN KEY (tv_id, tenant_id) REFERENCES template_version (tv_id, tenant_id),
  CHECK (step_no > 0),
  CHECK (sla_hours > 0)
);

CREATE TABLE approval (
  approval_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id UUID NOT NULL REFERENCES submission (submission_id),
  tenant_id     UUID NOT NULL REFERENCES tenant (tenant_id),
  step_no       INTEGER NOT NULL,
  actor         TEXT NOT NULL,
  decision      TEXT NOT NULL CHECK (decision IN ('APPROVED', 'RETURNED')),
  comment       TEXT,
  signature_ref TEXT,
  at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (submission_id, step_no, at),
  -- returning something without saying why is how a pilot loses its users
  CHECK (decision <> 'RETURNED' OR (comment IS NOT NULL AND length(btrim(comment)) > 0))
);

CREATE INDEX approval_submission_idx ON approval (submission_id, step_no);

-- Export is asynchronous through the queue from Phase 1 (D18). A synchronous
-- export works fine at pilot size, which is exactly why it would survive
-- unchanged until it times out in Phase 3.
CREATE TABLE export_request (
  export_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id    UUID NOT NULL REFERENCES tenant (tenant_id),
  submission_id UUID NOT NULL REFERENCES submission (submission_id),
  format       TEXT NOT NULL CHECK (format IN ('XLSX', 'PDF')),
  state        TEXT NOT NULL CHECK (state IN ('QUEUED', 'RUNNING', 'DONE', 'FAILED')),
  file_id      TEXT,
  error        TEXT,
  requested_by TEXT NOT NULL,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (state <> 'DONE' OR file_id IS NOT NULL)
);

CREATE INDEX export_request_state_idx ON export_request (tenant_id, state, requested_at);

-- Deferred from 0003 because the fact store is created before the workflow it
-- records. A fact that claims a submission must claim one that exists.
ALTER TABLE fact_value
  ADD CONSTRAINT fact_value_submission_fkey
  FOREIGN KEY (submission_id) REFERENCES submission (submission_id);

ALTER TABLE fact_value
  ADD CONSTRAINT fact_value_snapshot_fkey
  FOREIGN KEY (snapshot_id) REFERENCES derivation_snapshot (snapshot_id);

ALTER TABLE derivation_snapshot
  ADD CONSTRAINT derivation_snapshot_submission_fkey
  FOREIGN KEY (submission_id) REFERENCES submission (submission_id);

ALTER TABLE derivation_snapshot
  ADD CONSTRAINT derivation_snapshot_tv_fkey
  FOREIGN KEY (tv_id, tenant_id) REFERENCES template_version (tv_id, tenant_id);

-- down
ALTER TABLE derivation_snapshot DROP CONSTRAINT IF EXISTS derivation_snapshot_tv_fkey;
ALTER TABLE derivation_snapshot DROP CONSTRAINT IF EXISTS derivation_snapshot_submission_fkey;
ALTER TABLE fact_value DROP CONSTRAINT IF EXISTS fact_value_snapshot_fkey;
ALTER TABLE fact_value DROP CONSTRAINT IF EXISTS fact_value_submission_fkey;
DROP TABLE IF EXISTS export_request;
DROP TABLE IF EXISTS approval;
DROP TABLE IF EXISTS workflow_route;
DROP TABLE IF EXISTS submission_event;
DROP TABLE IF EXISTS submission_cell_value;
DROP TABLE IF EXISTS submission;
