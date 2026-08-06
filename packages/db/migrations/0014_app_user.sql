-- up
-- Keycloak answers who the caller is; TIDE owns the tenant, entity and role
-- mapping. The external subject is globally unique so one Keycloak subject
-- cannot be attached to two tenants by accident.
CREATE TABLE app_user (
  user_id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        UUID NOT NULL REFERENCES tenant (tenant_id),
  external_subject TEXT NOT NULL UNIQUE,
  entity_id        UUID NOT NULL,
  role_code        TEXT NOT NULL,
  is_active        BOOLEAN NOT NULL DEFAULT TRUE,
  UNIQUE (user_id, tenant_id),
  FOREIGN KEY (entity_id, tenant_id) REFERENCES entity (entity_id, tenant_id)
);

CREATE INDEX app_user_tenant_entity_idx ON app_user (tenant_id, entity_id);
CREATE INDEX app_user_active_subject_idx ON app_user (external_subject) WHERE is_active;

GRANT SELECT ON app_user TO tide_app;

-- down
DROP TABLE IF EXISTS app_user;
