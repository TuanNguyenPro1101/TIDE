-- up
-- L3 TEMPLATE + BINDING — the form, and how a cell finds its number.
-- ERD.md §L3.
--
-- The workbook JSON is LAYOUT. It lives in the file store and is never the
-- source of truth. Data anchors to an indicator, never to a cell coordinate:
-- the pilot workbook puts the opening-balance row at ten different addresses
-- across eight sheets, so binding to coordinates would break on the first form
-- change (D10).

CREATE TABLE template (
  template_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenant (tenant_id),
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  UNIQUE (tenant_id, code),
  UNIQUE (template_id, tenant_id)
);

CREATE TABLE template_version (
  tv_id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id       UUID NOT NULL,
  tenant_id         UUID NOT NULL REFERENCES tenant (tenant_id),
  version_no        INTEGER NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('DRAFT', 'PUBLISHED', 'RETIRED')),
  workbook_file_id  TEXT,
  published_at      TIMESTAMPTZ,
  published_by      TEXT,
  UNIQUE (template_id, version_no),
  UNIQUE (tv_id, tenant_id),
  FOREIGN KEY (template_id, tenant_id) REFERENCES template (template_id, tenant_id),
  -- a published version must have the workbook it was published from, or
  -- reopening an approved submission cannot reproduce what people saw
  CHECK (status <> 'PUBLISHED' OR (workbook_file_id IS NOT NULL
                                   AND published_at IS NOT NULL
                                   AND published_by IS NOT NULL))
);

-- D10 — one template serves every unit and every period. period_offset fills
-- last period's figures; entity_scope decides whose. D8's input_mode decides
-- whether a cell may be typed into, is computed, or is computed plus a visible
-- adjustment.
CREATE TABLE cell_binding (
  binding_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tv_id         UUID NOT NULL,
  tenant_id     UUID NOT NULL REFERENCES tenant (tenant_id),
  sheet_name    TEXT NOT NULL,
  cell_ref      TEXT NOT NULL,
  direction     TEXT NOT NULL CHECK (direction IN ('READ', 'WRITE')),
  indicator_id  UUID NOT NULL,
  dim_tuple_id  UUID NOT NULL,
  period_offset INTEGER NOT NULL DEFAULT 0,
  entity_scope  TEXT NOT NULL DEFAULT 'SELF'
                  CHECK (entity_scope IN ('SELF', 'PARENT', 'CHILDREN', 'SUBTREE')),
  input_mode    TEXT NOT NULL CHECK (input_mode IN (
                  'INPUT_ONLY', 'DERIVED_ONLY', 'DERIVED_PLUS_ADJUSTMENT', 'CALCULATED')),
  UNIQUE (tv_id, sheet_name, cell_ref),
  FOREIGN KEY (tv_id, tenant_id)        REFERENCES template_version (tv_id, tenant_id),
  FOREIGN KEY (indicator_id, tenant_id) REFERENCES indicator (indicator_id, tenant_id),
  FOREIGN KEY (dim_tuple_id, tenant_id) REFERENCES dim_tuple (tuple_id, tenant_id),
  -- an indicator inside the tree is computed by the system; a template may
  -- only READ it (D9). One source of truth per number.
  CHECK (direction = 'READ' OR input_mode <> 'DERIVED_ONLY')
);

CREATE INDEX cell_binding_indicator_idx ON cell_binding (indicator_id);

-- Every platform-function call in a published template, extracted at publish
-- time. This is what the resolver batch-queries before evaluation, and it is
-- where D40 is enforced: an argument must be knowable at load — a literal or a
-- static cell — never a cell produced by a formula.
--
-- It is also the table that makes the row 61/62 defect unwritable. In the
-- source workbook two rows carry byte-identical formulas both filtered to
-- PRJ_ALPHA, on rows labelled with two different projects, so one project
-- silently reports another's figure. A filter bound to the row's own static
-- cell cannot do that.
CREATE TABLE platform_call (
  call_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tv_id      UUID NOT NULL,
  tenant_id  UUID NOT NULL REFERENCES tenant (tenant_id),
  sheet_name TEXT NOT NULL,
  cell_ref   TEXT NOT NULL,
  fn_name    TEXT NOT NULL,
  args_json  JSONB NOT NULL,
  call_key   TEXT NOT NULL,
  UNIQUE (tv_id, sheet_name, cell_ref),
  FOREIGN KEY (tv_id, tenant_id) REFERENCES template_version (tv_id, tenant_id)
);

CREATE INDEX platform_call_key_idx ON platform_call (tv_id, call_key);

-- Validator output, produced at design time rather than at submit time. The
-- message is an i18n key with parameters, never a string (D29) — the author is
-- a finance department, and an error they cannot act on is a support ticket.
CREATE TABLE template_issue (
  issue_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tv_id       UUID NOT NULL,
  tenant_id   UUID NOT NULL REFERENCES tenant (tenant_id),
  severity    TEXT NOT NULL CHECK (severity IN ('ERROR', 'WARNING', 'INFO')),
  code        TEXT NOT NULL,
  sheet_name  TEXT,
  cell_ref    TEXT,
  message_key TEXT NOT NULL,
  params      JSONB NOT NULL DEFAULT '{}'::jsonb,
  detected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (tv_id, tenant_id) REFERENCES template_version (tv_id, tenant_id)
);

CREATE INDEX template_issue_tv_idx ON template_issue (tv_id, severity);

-- down
DROP TABLE IF EXISTS template_issue;
DROP TABLE IF EXISTS platform_call;
DROP TABLE IF EXISTS cell_binding;
DROP TABLE IF EXISTS template_version;
DROP TABLE IF EXISTS template;
