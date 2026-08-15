-- up
-- An approval has to name a person, not an id.
--
-- `approval.actor` and `submission_event.actor` store `app_user.user_id`, and
-- the PDF has been printing that UUID in the `người phê duyệt` line since the
-- provenance block shipped. A director reading a signed report sees
-- 00000000-0000-4000-8000-000000000952 where a name belongs.
--
-- Nullable on purpose. Identity comes from `app_user` and nowhere else (#11,
-- D62), so this column is the only place a name may live — but a tenant that
-- has not filled it in must keep working, and every reader falls back to the
-- id rather than rendering an empty string. A blank name is worse than a UUID:
-- the UUID at least says who, illegibly.
--
-- Not a Keycloak claim. `preferred_name` in a token is outside our control and
-- changes without a migration; TIDE decides who its users are.
ALTER TABLE app_user
  ADD COLUMN display_name TEXT,
  ADD CONSTRAINT app_user_display_name_not_blank CHECK (
    display_name IS NULL OR length(btrim(display_name)) > 0
  );

-- down
ALTER TABLE app_user
  DROP CONSTRAINT IF EXISTS app_user_display_name_not_blank,
  DROP COLUMN IF EXISTS display_name;
