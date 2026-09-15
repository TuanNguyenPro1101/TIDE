-- up
-- M5b/D73 corrective persistence: a generated objective-result version is
-- issued only to the entity and quarter from which its rows were generated.
-- The association is immutable for the runtime role; it is inserted together
-- with publication, not inferred from template text or workbook JSON.
CREATE TABLE template_version_issuance_scope (
  tv_id      UUID PRIMARY KEY,
  tenant_id  UUID NOT NULL REFERENCES tenant (tenant_id),
  entity_id  UUID NOT NULL,
  period_id  UUID NOT NULL,
  FOREIGN KEY (tv_id, tenant_id)
    REFERENCES template_version (tv_id, tenant_id),
  FOREIGN KEY (entity_id, tenant_id)
    REFERENCES entity (entity_id, tenant_id),
  FOREIGN KEY (period_id, tenant_id)
    REFERENCES period (period_id, tenant_id)
);

GRANT SELECT, INSERT ON template_version_issuance_scope TO tide_app;
REVOKE UPDATE, DELETE, TRUNCATE ON template_version_issuance_scope FROM tide_app;

-- down
REVOKE ALL ON template_version_issuance_scope FROM tide_app;
DROP TABLE IF EXISTS template_version_issuance_scope;
