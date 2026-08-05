-- up
-- D53 — an opening balance rolls up to its FIRST child period, not its last.
--
-- D44 reasoned from "you do not sum a balance" straight to `LAST`, and that
-- step does not follow. January's *opening* balance is the balance on
-- 1 January — the first child day. `LAST` over a full month returns 31
-- January's opening balance, which is roughly January's *closing* balance:
-- wrong by an entire period, in the direction nobody checks.
--
-- This is the failure D3 exists to prevent, and D44 walked into it anyway. The
-- column was mandatory; the value in it was wrong.

ALTER TABLE indicator DROP CONSTRAINT indicator_agg_method_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_agg_method_check
  CHECK (agg_method IN ('SUM', 'AVG', 'FIRST', 'LAST', 'WEIGHTED', 'NONE'));

-- Existing opening-balance indicators carry the wrong method. There is one, in
-- demo data, and correcting it here means a database restored from before this
-- migration cannot silently keep the old semantics.
UPDATE indicator SET agg_method = 'FIRST' WHERE code = 'CASH_OPENING';

-- down
-- FIRST has no equivalent in the old set, so anything using it must go back to
-- something. LAST is what it was before, and it is wrong; the point of saying
-- so here is that rolling this migration back reintroduces a known defect
-- rather than restoring a neutral state.
UPDATE indicator SET agg_method = 'LAST' WHERE agg_method = 'FIRST';
ALTER TABLE indicator DROP CONSTRAINT indicator_agg_method_check;
ALTER TABLE indicator ADD CONSTRAINT indicator_agg_method_check
  CHECK (agg_method IN ('SUM', 'AVG', 'LAST', 'WEIGHTED', 'NONE'));
