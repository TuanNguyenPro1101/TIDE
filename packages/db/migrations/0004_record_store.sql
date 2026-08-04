-- up
-- L2b RECORD STORE — business records with attributes, and what AGG aggregates.
-- ERD.md §L2b.
--
-- AGG("planned_disbursement", "amount", "bank", "VTB", …) maps directly onto
-- collection.code, collection_field.code and dimension filters. The resolver
-- answers every AGG call in one batch query at load and hands the engine a
-- finished dataset — it never queries inside the evaluation loop (D36), which
-- is what lets the same workbook recalculate in a browser that has no database.

-- Record structure is configuration created by an administrator, not code and
-- not a hardcoded form (D12). Phase 1 has no UI for it; that is a missing
-- screen, not a missing capability.
CREATE TABLE collection (
  collection_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     UUID NOT NULL REFERENCES tenant (tenant_id),
  code          TEXT NOT NULL,
  name          TEXT NOT NULL,
  config        JSONB NOT NULL DEFAULT '{}'::jsonb,
  UNIQUE (tenant_id, code),
  UNIQUE (collection_id, tenant_id)
);

-- AGG aggregates a field; it never computes one. The acceptance scenario's
-- `Giá trị × Xác suất` is a derived field configured here and then summed, not
-- an expression inlined into the call. Keeping computation in configuration is
-- what keeps "no form required custom code" true.
CREATE TABLE collection_field (
  field_id      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id UUID NOT NULL REFERENCES collection (collection_id) ON DELETE CASCADE,
  tenant_id     UUID NOT NULL REFERENCES tenant (tenant_id),
  code          TEXT NOT NULL,
  name          TEXT NOT NULL,
  data_type     TEXT NOT NULL CHECK (data_type IN ('MONEY', 'NUMBER', 'TEXT', 'DATE', 'MEMBER')),
  dimension_id  UUID REFERENCES dimension (dimension_id),
  is_derived    BOOLEAN NOT NULL DEFAULT FALSE,
  expression    TEXT,
  UNIQUE (collection_id, code),
  UNIQUE (field_id, tenant_id),
  CHECK (is_derived = (expression IS NOT NULL)),
  -- a MEMBER field is a pointer into the dimension registry and needs to say
  -- which dimension; anything else must not claim one
  CHECK ((data_type = 'MEMBER') = (dimension_id IS NOT NULL))
);

-- Every file and every Data Platform sync enters through here (D33, D35).
-- There is no live link to an external file, and nothing TIDE wrote out is
-- ever read back in — the survey found 20,426 external workbook links, and
-- that mechanism is precisely what the client is trying to escape.
CREATE TABLE ingest_batch (
  batch_id    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id   UUID NOT NULL REFERENCES tenant (tenant_id),
  source_kind TEXT NOT NULL CHECK (source_kind IN ('FILE', 'DP_SYNC')),
  source_ref  TEXT NOT NULL,
  file_id     TEXT,
  checksum    TEXT,
  row_count   INTEGER NOT NULL DEFAULT 0,
  loaded_by   TEXT NOT NULL,
  loaded_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (batch_id, tenant_id),
  -- an uploaded file without a checksum has no provenance worth the name
  CHECK (source_kind <> 'FILE' OR (file_id IS NOT NULL AND checksum IS NOT NULL))
);

CREATE INDEX ingest_batch_loaded_idx ON ingest_batch (tenant_id, loaded_at DESC);

CREATE TABLE record (
  record_id       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id       UUID NOT NULL REFERENCES tenant (tenant_id),
  collection_id   UUID NOT NULL,
  entity_id       UUID NOT NULL,
  period_id       UUID NOT NULL,
  dim_tuple_id    UUID NOT NULL,
  ingest_batch_id UUID,
  created_by      TEXT NOT NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (collection_id, tenant_id)   REFERENCES collection (collection_id, tenant_id),
  FOREIGN KEY (entity_id, tenant_id)       REFERENCES entity (entity_id, tenant_id),
  FOREIGN KEY (period_id, tenant_id)       REFERENCES period (period_id, tenant_id),
  FOREIGN KEY (dim_tuple_id, tenant_id)    REFERENCES dim_tuple (tuple_id, tenant_id),
  FOREIGN KEY (ingest_batch_id, tenant_id) REFERENCES ingest_batch (batch_id, tenant_id)
);

CREATE TABLE record_value (
  record_id     UUID NOT NULL REFERENCES record (record_id) ON DELETE CASCADE,
  field_id      UUID NOT NULL REFERENCES collection_field (field_id),
  tenant_id     UUID NOT NULL REFERENCES tenant (tenant_id),
  value_num     NUMERIC(38, 9),
  value_text    TEXT,
  value_date    DATE,
  value_member  UUID REFERENCES dimension_member (member_id),
  currency_code TEXT,
  PRIMARY KEY (record_id, field_id),
  FOREIGN KEY (tenant_id, currency_code) REFERENCES currency (tenant_id, code)
);

-- The scope AGG resolves against: collection + entity + period, then the
-- dimension filters. Implicit scoping is what lets one template serve all 18
-- units and every period (D10); the template designer is shown the effective
-- scope at design time so implicit does not mean invisible.
CREATE INDEX record_agg_scope_idx ON record (tenant_id, collection_id, entity_id, period_id);
CREATE INDEX record_dim_tuple_idx ON record (dim_tuple_id);
CREATE INDEX record_value_field_idx ON record_value (field_id);

-- down
DROP TABLE IF EXISTS record_value;
DROP TABLE IF EXISTS record;
DROP TABLE IF EXISTS ingest_batch;
DROP TABLE IF EXISTS collection_field;
DROP TABLE IF EXISTS collection;
