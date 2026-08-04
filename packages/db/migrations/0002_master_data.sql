-- up
-- L1 MASTER DATA — the axes. ERD.md §L1.
--
-- Conventions used by every migration from here on, stated once:
--   * Surrogate UUID primary keys, `gen_random_uuid()` (core since PG13).
--   * Enumerations are TEXT + CHECK, never native ENUM types. Adding a value
--     to a native enum is fine; removing or reordering one is a migration
--     nobody wants against signed data, and a CHECK stays readable in the
--     SQL, which is the whole point of D39.
--   * `tenant_id` on every table, no exception (rule #2, D11).
--   * Dimension tables carry a redundant UNIQUE (x_id, tenant_id) so the fact
--     store can declare composite foreign keys including `tenant_id`. That
--     makes a fact pointing across tenants impossible in the database rather
--     than merely discouraged in the data-access layer.

CREATE TABLE tenant (
  tenant_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code       TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Entity has NO parent_id and never will (D2, D44). The org tree is versioned
-- and lives in hierarchy_version + entity_edge, because a report for a closed
-- period must be consolidated with the tree that was in force then.
CREATE TABLE entity (
  entity_id   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenant (tenant_id),
  code        TEXT NOT NULL,
  name        TEXT NOT NULL,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('PARENT', 'MEMBER_UNIT', 'BRANCH')),
  valid_from  DATE NOT NULL,
  valid_to    DATE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  UNIQUE (entity_id, tenant_id),
  CHECK (valid_to IS NULL OR valid_to > valid_from)
);

CREATE TABLE hierarchy_version (
  hv_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  UUID NOT NULL REFERENCES tenant (tenant_id),
  code       TEXT NOT NULL,
  status     TEXT NOT NULL CHECK (status IN ('DRAFT', 'ACTIVE', 'SUPERSEDED')),
  valid_from DATE NOT NULL,
  valid_to   DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, code),
  CHECK (valid_to IS NULL OR valid_to > valid_from)
);

CREATE TABLE entity_edge (
  hv_id            UUID NOT NULL REFERENCES hierarchy_version (hv_id) ON DELETE CASCADE,
  child_entity_id  UUID NOT NULL REFERENCES entity (entity_id),
  parent_entity_id UUID NOT NULL REFERENCES entity (entity_id),
  tenant_id        UUID NOT NULL REFERENCES tenant (tenant_id),
  ownership_pct    NUMERIC(9, 6) NOT NULL DEFAULT 100,
  method           TEXT NOT NULL DEFAULT 'FULL'
                     CHECK (method IN ('FULL', 'PROPORTIONAL', 'EQUITY')),
  PRIMARY KEY (hv_id, child_entity_id),
  CHECK (parent_entity_id <> child_entity_id),
  CHECK (ownership_pct > 0 AND ownership_pct <= 100)
);

CREATE INDEX entity_edge_parent_idx ON entity_edge (hv_id, parent_entity_id);

-- Period HAS parent_period_id, and that asymmetry with `entity` is deliberate
-- (D44). A day belongs to its month permanently; an org tree does not.
-- DAY grain is a Phase 1 requirement, not a hedge: the opening cash balance
-- comes from a per-day upstream file (D15, §3.9.3).
CREATE TABLE period (
  period_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenant (tenant_id),
  grain            TEXT NOT NULL CHECK (grain IN ('DAY', 'MONTH', 'QUARTER', 'YEAR')),
  code             TEXT NOT NULL,
  start_date       DATE NOT NULL,
  end_date         DATE NOT NULL,
  fiscal_year      INTEGER NOT NULL,
  parent_period_id UUID REFERENCES period (period_id),
  is_closed        BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (tenant_id, grain, code),
  -- fact_value is partitioned on fiscal_year, so it must carry the column;
  -- this unique lets it point back with a composite key instead of trusting
  -- the application to keep the two in step.
  UNIQUE (period_id, fiscal_year),
  UNIQUE (period_id, tenant_id),
  CHECK (end_date >= start_date),
  CHECK (grain <> 'YEAR' OR parent_period_id IS NULL)
);

CREATE INDEX period_parent_idx ON period (parent_period_id);
CREATE INDEX period_lookup_idx ON period (tenant_id, grain, start_date);

-- agg_method is NOT NULL on purpose (D3, rule #4). Without it every time
-- roll-up is silently wrong, which is worse than a crash. Summing an opening
-- balance across days is wrong; LAST is right.
CREATE TABLE indicator (
  indicator_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenant (tenant_id),
  code            TEXT NOT NULL,
  name            TEXT NOT NULL,
  parent_id       UUID REFERENCES indicator (indicator_id),
  agg_method      TEXT NOT NULL CHECK (agg_method IN ('SUM', 'AVG', 'LAST', 'WEIGHTED', 'NONE')),
  input_mode      TEXT NOT NULL CHECK (input_mode IN (
                    'INPUT_ONLY', 'DERIVED_ONLY', 'DERIVED_PLUS_ADJUSTMENT', 'CALCULATED')),
  value_type      TEXT NOT NULL CHECK (value_type IN ('MONEY', 'RATIO', 'QUANTITY', 'COUNT')),
  unit            TEXT,
  sign_convention TEXT NOT NULL DEFAULT 'NATURAL'
                    CHECK (sign_convention IN ('NATURAL', 'INFLOW_POSITIVE', 'OUTFLOW_POSITIVE')),
  UNIQUE (tenant_id, code),
  UNIQUE (indicator_id, tenant_id),
  CHECK (parent_id <> indicator_id)
);

CREATE INDEX indicator_parent_idx ON indicator (parent_id);

CREATE TABLE scenario (
  scenario_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenant (tenant_id),
  code        TEXT NOT NULL,
  kind        TEXT NOT NULL CHECK (kind IN ('PLAN', 'ACTUAL', 'FORECAST')),
  version_no  INTEGER NOT NULL DEFAULT 1,
  UNIQUE (tenant_id, code),
  UNIQUE (scenario_id, tenant_id)
);

-- Currency is a system dimension, not a row in dim_extra (D24). It is keyed
-- per tenant like everything else, which also makes the composite foreign key
-- from fact_value free.
CREATE TABLE currency (
  tenant_id  UUID NOT NULL REFERENCES tenant (tenant_id),
  code       TEXT NOT NULL,
  minor_unit SMALLINT NOT NULL DEFAULT 0,
  name       TEXT NOT NULL,
  PRIMARY KEY (tenant_id, code),
  CHECK (minor_unit BETWEEN 0 AND 6)
);

-- An FX rate is dimensional (D25). rate_scenario is what lets one plan be run
-- under more than one rate assumption; a single rate per period cannot.
CREATE TABLE fx_rate (
  tenant_id     UUID NOT NULL REFERENCES tenant (tenant_id),
  from_ccy      TEXT NOT NULL,
  to_ccy        TEXT NOT NULL,
  period_id     UUID NOT NULL REFERENCES period (period_id),
  rate_scenario TEXT NOT NULL,
  rate          NUMERIC(24, 12) NOT NULL,
  source        TEXT NOT NULL,
  PRIMARY KEY (tenant_id, from_ccy, to_ccy, period_id, rate_scenario),
  FOREIGN KEY (tenant_id, from_ccy) REFERENCES currency (tenant_id, code),
  FOREIGN KEY (tenant_id, to_ccy) REFERENCES currency (tenant_id, code),
  CHECK (from_ccy <> to_ccy),
  CHECK (rate > 0)
);

CREATE TABLE dimension (
  dimension_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenant (tenant_id),
  code            TEXT NOT NULL,
  name            TEXT NOT NULL,
  is_hierarchical BOOLEAN NOT NULL DEFAULT FALSE,
  UNIQUE (tenant_id, code)
);

-- `code` is what AGG filters on, never `name` (D42). A member may be renamed
-- without breaking a single form; that is the point.
CREATE TABLE dimension_member (
  member_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dimension_id     UUID NOT NULL REFERENCES dimension (dimension_id),
  tenant_id        UUID NOT NULL REFERENCES tenant (tenant_id),
  code             TEXT NOT NULL,
  name             TEXT NOT NULL,
  parent_member_id UUID REFERENCES dimension_member (member_id),
  valid_from       DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_to         DATE,
  UNIQUE (dimension_id, code),
  CHECK (parent_member_id <> member_id),
  CHECK (valid_to IS NULL OR valid_to > valid_from)
);

CREATE INDEX dimension_member_parent_idx ON dimension_member (parent_member_id);

-- D43 — the open dimensional coordinate, as an interned tuple.
--
-- Phase 1 consolidates on the entity axis only (D37), so every fact points at
-- the empty tuple (arity = 0). That is deliberate: the mechanism runs from the
-- first row of data instead of waiting for Phase 2, and adding `project` later
-- is INSERT into dimension_member, never ALTER TABLE fact_value.
--
-- `signature` is the interning key. It must be generated deterministically
-- from the sorted dimension_id:member_id pairs, or two tuples with identical
-- content get two ids and the coordinate stops being an identity.
CREATE TABLE dim_tuple (
  tuple_id  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL REFERENCES tenant (tenant_id),
  signature TEXT NOT NULL,
  arity     SMALLINT NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, signature),
  UNIQUE (tuple_id, tenant_id),
  CHECK (arity >= 0),
  CHECK ((arity = 0) = (signature = ''))
);

CREATE TABLE dim_tuple_member (
  tuple_id     UUID NOT NULL REFERENCES dim_tuple (tuple_id) ON DELETE CASCADE,
  dimension_id UUID NOT NULL REFERENCES dimension (dimension_id),
  member_id    UUID NOT NULL REFERENCES dimension_member (member_id),
  tenant_id    UUID NOT NULL REFERENCES tenant (tenant_id),
  PRIMARY KEY (tuple_id, dimension_id)
);

CREATE INDEX dim_tuple_member_lookup_idx ON dim_tuple_member (dimension_id, member_id);

-- Holidays and office hours are rows, never constants in code (D30). Tết moves
-- every year and SLA arithmetic depends on it.
CREATE TABLE working_calendar (
  tenant_id      UUID NOT NULL REFERENCES tenant (tenant_id),
  cal_date       DATE NOT NULL,
  is_working_day BOOLEAN NOT NULL,
  day_type       TEXT NOT NULL CHECK (day_type IN ('WORKING', 'WEEKEND', 'PUBLIC_HOLIDAY', 'TET')),
  office_open    TIME,
  office_close   TIME,
  PRIMARY KEY (tenant_id, cal_date),
  CHECK (office_close IS NULL OR office_open IS NULL OR office_close > office_open)
);

-- A Data Platform code is a mapping attribute, never a foreign key (D34).
-- When they merge two units or renumber a catalogue, every historical fact
-- keyed on their code would lose its reference. This table absorbs that.
CREATE TABLE external_ref (
  ref_id        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant (tenant_id),
  object_type   TEXT NOT NULL CHECK (object_type IN ('ENTITY', 'INDICATOR', 'DIMENSION_MEMBER')),
  object_id     UUID NOT NULL,
  system        TEXT NOT NULL,
  external_code TEXT NOT NULL,
  valid_from    DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_to      DATE,
  UNIQUE (tenant_id, system, object_type, external_code, valid_from),
  CHECK (valid_to IS NULL OR valid_to > valid_from)
);

CREATE INDEX external_ref_object_idx ON external_ref (object_type, object_id);

-- down
DROP TABLE IF EXISTS external_ref;
DROP TABLE IF EXISTS working_calendar;
DROP TABLE IF EXISTS dim_tuple_member;
DROP TABLE IF EXISTS dim_tuple;
DROP TABLE IF EXISTS dimension_member;
DROP TABLE IF EXISTS dimension;
DROP TABLE IF EXISTS fx_rate;
DROP TABLE IF EXISTS currency;
DROP TABLE IF EXISTS scenario;
DROP TABLE IF EXISTS indicator;
DROP TABLE IF EXISTS period;
DROP TABLE IF EXISTS entity_edge;
DROP TABLE IF EXISTS hierarchy_version;
DROP TABLE IF EXISTS entity;
DROP TABLE IF EXISTS tenant;
