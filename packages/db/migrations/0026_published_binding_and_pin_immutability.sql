-- up
-- D7-GAP — the two write paths that move an approved figure without touching
-- approved data.
--
-- 0024 revoked UPDATE/DELETE on approval, submission_event and
-- derivation_snapshot, and its header called those three "the same kind of
-- record". There were more, and the ones it missed are not closable the same
-- way:
--
--   * cell_binding and platform_call say *what a cell means* under a given
--     template version. One UPDATE repoints a cell for every approved
--     submission on that version at once. The publisher writes both, but only
--     ever while the version is DRAFT — binding.service.ts:314 refuses to
--     publish anything else, and publishTemplateVersion takes FOR UPDATE and
--     writes only where status = 'DRAFT'. So a rule keyed on the version's
--     status forbids nothing the product does.
--
--   * consolidation_input is the D6 pin: the record of exactly which child
--     versions a signed consolidated report was built from. Here a blanket
--     REVOKE would be wrong — refreshConsolidationInputs legitimately DELETEs
--     and re-INSERTs the whole set, and it is the only way the set is ever
--     built. It already refuses once the parent is APPROVED
--     (submission.repository.ts:1513), in application code. This moves that
--     same rule into the database, where the application role cannot be the
--     thing that enforces it.
--
-- Triggers rather than grants, because both rules are conditional on another
-- table's row and a GRANT cannot say "while DRAFT". They refuse the owner too:
-- the owner's route to a deliberate correction is to disable the trigger
-- explicitly, which is DDL the application role cannot perform, and which
-- leaves a decision in the transcript rather than a silent UPDATE.
--
-- Detection is the other half of this and does not live here: 0025 records
-- what an approved submission rendered so a path nobody enumerated is still
-- caught. These two triggers close the two paths we can name.

CREATE FUNCTION refuse_write_to_published_template() RETURNS TRIGGER AS $$
DECLARE
  target_tv     UUID;
  target_tenant UUID;
  version_status TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_tv := OLD.tv_id;
    target_tenant := OLD.tenant_id;
  ELSE
    target_tv := NEW.tv_id;
    target_tenant := NEW.tenant_id;
  END IF;

  SELECT status INTO version_status
    FROM template_version
   WHERE tv_id = target_tv
     AND tenant_id = target_tenant;

  IF version_status IS NOT NULL AND version_status <> 'DRAFT' THEN
    RAISE EXCEPTION
      '% on % is refused: template version % is %, and its rows are what an approved submission renders',
      TG_OP, TG_TABLE_NAME, target_tv, version_status;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER cell_binding_published_immutable_trg
  BEFORE INSERT OR UPDATE OR DELETE ON cell_binding
  FOR EACH ROW EXECUTE FUNCTION refuse_write_to_published_template();

CREATE TRIGGER platform_call_published_immutable_trg
  BEFORE INSERT OR UPDATE OR DELETE ON platform_call
  FOR EACH ROW EXECUTE FUNCTION refuse_write_to_published_template();

CREATE FUNCTION refuse_write_to_approved_consolidation() RETURNS TRIGGER AS $$
DECLARE
  parent_id     UUID;
  parent_tenant UUID;
  parent_state  TEXT;
BEGIN
  IF TG_OP = 'DELETE' THEN
    parent_id := OLD.consolidated_submission_id;
    parent_tenant := OLD.tenant_id;
  ELSE
    parent_id := NEW.consolidated_submission_id;
    parent_tenant := NEW.tenant_id;
  END IF;

  SELECT state INTO parent_state
    FROM submission
   WHERE submission_id = parent_id
     AND tenant_id = parent_tenant;

  IF parent_state = 'APPROVED' THEN
    RAISE EXCEPTION
      '% on consolidation_input is refused: submission % is APPROVED, and its pins are what its signed figures were built from',
      TG_OP, parent_id;
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER consolidation_input_approved_immutable_trg
  BEFORE INSERT OR UPDATE OR DELETE ON consolidation_input
  FOR EACH ROW EXECUTE FUNCTION refuse_write_to_approved_consolidation();

-- A row trigger does not fire for TRUNCATE. 0008 never granted it on these
-- three tables, so this revokes nothing that was held — it is written down for
-- the same reason 0024 wrote it down: the next person to read the grant list
-- should not have to derive the absence.
REVOKE TRUNCATE ON cell_binding, platform_call, consolidation_input FROM tide_app;

-- down
DROP TRIGGER IF EXISTS consolidation_input_approved_immutable_trg ON consolidation_input;
DROP FUNCTION IF EXISTS refuse_write_to_approved_consolidation();
DROP TRIGGER IF EXISTS platform_call_published_immutable_trg ON platform_call;
DROP TRIGGER IF EXISTS cell_binding_published_immutable_trg ON cell_binding;
DROP FUNCTION IF EXISTS refuse_write_to_published_template();
