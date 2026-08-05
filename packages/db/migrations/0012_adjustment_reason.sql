-- up
-- D52 — an adjustment's reason has somewhere to live, and it belongs to the
-- number it explains.
--
-- Until now `submission_cell_value` held a value and nothing else, so approval
-- had to reuse the reason stored on the previous adjustment fact. Change the
-- number and the explanation stayed: a signed adjustment whose stated
-- justification was about a different figure. Commit refuses that
-- (ADJUSTMENT_REASON_STALE), which made the gap a working limitation — a unit
-- could not revise an adjustment and get it approved.
--
-- Two columns, because there are two kinds of reason and only one of them is
-- the user's.

-- The template's standing explanation for this adjustment row. It covers the
-- migrate-from-Excel case: an inherited coefficient nobody can source, which
-- genuinely is the same sentence for all 18 units.
--
-- TEXT and not an i18n key, unlike `template_issue.message_key`, and the
-- difference is not an inconsistency. Validator messages are OUR words and get
-- a key (D29). This is the template author's own sentence, the same kind of
-- content as `indicator.name`, and putting it behind a key would mean the
-- finance department could not write it.
ALTER TABLE cell_binding
  ADD COLUMN adjustment_reason TEXT,
  ADD CONSTRAINT cell_binding_reason_only_on_adjustment CHECK (
    adjustment_reason IS NULL OR source_type = 'ADJUSTMENT'
  );

-- The unit's own words, for this submission, this period, this cell.
--
-- The database cannot check that this is only set on a cell bound to an
-- adjustment component — `submission_cell_value` is addressed by sheet and cell
-- and knows nothing about bindings. That rule lives in the API, and saying so
-- here is better than implying a guard that does not exist.
ALTER TABLE submission_cell_value
  ADD COLUMN reason TEXT,
  ADD CONSTRAINT submission_cell_value_reason_not_blank CHECK (
    reason IS NULL OR length(btrim(reason)) > 0
  );

-- down
ALTER TABLE submission_cell_value
  DROP CONSTRAINT IF EXISTS submission_cell_value_reason_not_blank,
  DROP COLUMN IF EXISTS reason;

ALTER TABLE cell_binding
  DROP CONSTRAINT IF EXISTS cell_binding_reason_only_on_adjustment,
  DROP COLUMN IF EXISTS adjustment_reason;
