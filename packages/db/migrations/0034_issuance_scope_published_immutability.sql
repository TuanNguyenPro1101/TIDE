-- up
-- M5b/D73: the runtime role must be able to attach the generated entity and
-- quarter while the existing publisher still holds the template version in
-- DRAFT. That INSERT permission must not become a route for attaching a first
-- scope after publication, when it would silently change who may receive an
-- already-published workbook.
--
-- Reuse the D7 trigger function from 0026. It tenant-scopes the referenced
-- template version and refuses every write once that version leaves DRAFT.
CREATE TRIGGER template_version_issuance_scope_published_immutable_trg
  BEFORE INSERT OR UPDATE OR DELETE ON template_version_issuance_scope
  FOR EACH ROW EXECUTE FUNCTION refuse_write_to_published_template();

-- Row triggers do not fire for TRUNCATE. 0033 already revoked it; repeat the
-- control beside the immutability trigger so the complete rule is readable.
REVOKE TRUNCATE ON template_version_issuance_scope FROM tide_app;

-- down
DROP TRIGGER IF EXISTS template_version_issuance_scope_published_immutable_trg
  ON template_version_issuance_scope;
