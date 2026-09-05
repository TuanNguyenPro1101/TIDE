-- up
-- D7-GAP / F72 — the fourth surface, and the one where the damage is permanent.
--
-- `submission_cell_value` holds the figures the unit typed. `0008` grants
-- tide_app full CRUD on it, and the rule that says when those figures may
-- change lives in one place only: `isSubmissionCellEditable`, which permits
-- DRAFT and RETURNED and nothing else (`packages/shared/src/submission.ts`),
-- checked in application code at `submission.repository.ts:1796`. The database
-- has never known that rule, so four states are writable with one statement.
--
-- The resolver reads the overlay whatever the state: `binding.service.ts:875`
-- loads every overlay cell into `inputs`, and the `isSubmissionCellEditable`
-- test three lines above it only decides whether the cell is *locked on
-- screen*. So:
--
--   * changed after approval, the approved form and its exports show a figure
--     the fact store does not hold — an approved report contradicting itself,
--     which is the sentence packages/db/AGENTS.md forbids.
--   * changed while SUBMITTED, UNDER_REVIEW or PROCESSING, it is **worse**.
--     Approve materialises without a supplied overlay, so it looks the cells
--     up and calculates from them: the swapped figure becomes a signed
--     `fact_value` row carrying the snapshot id, and flows into consolidation
--     and the next period's opening. Permanent, and no control detects it —
--     the render hash in 0025 has no signed baseline to compare against until
--     the approval that is being poisoned has already happened.
--
-- This is the application's own rule, moved to where the application role
-- cannot be the thing that enforces it. It forbids nothing the product does;
-- all three writers stay inside DRAFT/RETURNED:
--
--   * patchDraftCells refuses any other state already.
--   * opening a revision copies the predecessor's cells onto the **successor**
--     (`submission.repository.ts:1451`), which the statement above it creates
--     as 'DRAFT'.
--   * the seed writes cells for units A and B and approves only unit C.
--
-- UPDATE is checked on both sides, because moving a row to another
-- submission_id is a write to that submission too.

CREATE FUNCTION refuse_cell_write_outside_draft() RETURNS TRIGGER AS $$
DECLARE
  target_submission UUID;
  target_tenant     UUID;
  target_state      TEXT;
BEGIN
  FOR target_submission, target_tenant IN
    SELECT OLD.submission_id, OLD.tenant_id WHERE TG_OP <> 'INSERT'
    UNION ALL
    SELECT NEW.submission_id, NEW.tenant_id WHERE TG_OP <> 'DELETE'
  LOOP
    SELECT state INTO target_state
      FROM submission
     WHERE submission_id = target_submission
       AND tenant_id = target_tenant;

    IF target_state IS NOT NULL AND target_state <> 'DRAFT' AND target_state <> 'RETURNED' THEN
      RAISE EXCEPTION
        '% on submission_cell_value is refused: submission % is %, and its typed figures are what approval signs',
        TG_OP, target_submission, target_state;
    END IF;
  END LOOP;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER submission_cell_value_editable_only_trg
  BEFORE INSERT OR UPDATE OR DELETE ON submission_cell_value
  FOR EACH ROW EXECUTE FUNCTION refuse_cell_write_outside_draft();

-- A row trigger does not fire for TRUNCATE, and 0008 never granted it here.
REVOKE TRUNCATE ON submission_cell_value FROM tide_app;

-- down
DROP TRIGGER IF EXISTS submission_cell_value_editable_only_trg ON submission_cell_value;
DROP FUNCTION IF EXISTS refuse_cell_write_outside_draft();
