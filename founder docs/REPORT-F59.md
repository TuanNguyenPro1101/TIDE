```
F59_OUTCOME                = SETTINGS_DEPENDENT_STOP
F59_MIGRATION_ADDED        = NO
F59_PROBE_SAME_SETTINGS_OK = YES — UTC / ISO, MDY writer and a new UTC / ISO, MDY reader produced the same hashes
F59_RENDERINGS_DIFFERED    = YES — UTC / ISO, MDY: 2026-09-23 17:23:45.678901+00; Asia/Ho_Chi_Minh / SQL, DMY: 24/09/2026 00:23:45.678901 +07
F59_SESSION_COMBINATIONS   = writer UTC / ISO, MDY -> reader UTC / ISO, MDY (same); writer UTC / ISO, MDY -> reader Asia/Ho_Chi_Minh / SQL, DMY (different); writer Asia/Ho_Chi_Minh / SQL, DMY -> reader UTC / ISO, MDY (different)
F59_CROSS_SESSION_STABLE   = NO
F59_STOP_OPTIONS_PRESENTED = Containment: pin TimeZone and DateStyle for every writer and prove the settings of historical rows; cost: database.ts and the chart are not every writer, because seeds, migrations, manual psql, owner interventions and role/database defaults can still override a session. Repair: canonicalise the trigger preimage and plan the chain already written under the old rule; cost: migration and D13 audit danger-zone work requiring founder Ask-first approval. No option was chosen.
F59_RECOMPUTE_LOCATION     = NOT_RUN
F59_CLEAN_CHAIN_ROWS       = NOT_RUN
F59_FULL_REPLAY_MS         = NOT_RUN
F59_TAMPERED_PAYLOAD_RED   = NOT_RUN
F59_TAMPERED_HASH_RED      = NOT_RUN
F59_DELETED_ROW_RED        = NOT_RUN
F59_SEQ_GAP_PASSES         = NOT_RUN
F59_ANCHORS_WRITTEN        = NO
F59_COLLECTED_BY_VITEST    = NOT_RUN
F59_RUNS_AS                = NOT_RUN
F59_OWNER_REFUSAL_RED      = NOT_RUN
F59_GRANTED_REFUSAL_RED    = NOT_RUN
F59_CLAIM_WORDING          = NOT_RUN
```

## Part A measurement

The probe used the real PostgreSQL `audit_log_chain` trigger and recomputed the
trigger's SQL expression in independent reader sessions. Each writer insert
was inside an explicit `BEGIN`/`ROLLBACK`, so the trigger was exercised without
appending a persistent audit row. The transient rows received sequence values
3 and 4; after the probes the database still had `audit_log_rows=2` (the two
seed rows) and `audit_anchor_rows=0`.

The payload hash stayed stable because `payload::text` was the same in every
session. The entry hash did not, because the trigger preimage contains
`at::text` from the inserting session.

### Arm 1 — probe validation

Writer session: `TimeZone=UTC`, `DateStyle=ISO, MDY`.

- literal instant: `2026-09-23 17:23:45.678901+00`
- writer `at::text`: `2026-09-23 17:23:45.678901+00`
- reader session: new session with `TimeZone=UTC`, `DateStyle=ISO, MDY`
- reader `at::text`: `2026-09-23 17:23:45.678901+00`
- payload hash: `07d470bfaba3ad6e0c8c41649dc0dc37aeb3dbdb5ecada5446af61d3b1982e95` in both sessions
- writer entry hash: `464eebaed75f29e2afdebf7a00ded197ac489eef8bcf9018b88104f8aeaa2d51`
- reader entry hash: `464eebaed75f29e2afdebf7a00ded197ac489eef8bcf9018b88104f8aeaa2d51`

Arm 1 matched, so the probe was usable for the following arms.

### Arm 2 — rendering difference witnessed first

The same UTC/ISO-MDY writer values were recomputed in a new reader session
with `TimeZone=Asia/Ho_Chi_Minh`, `DateStyle=SQL, DMY`.

- writer `at::text`: `2026-09-23 17:23:45.678901+00`
- reader `at::text`: `24/09/2026 00:23:45.678901 +07`
- payload hash: `07d470bfaba3ad6e0c8c41649dc0dc37aeb3dbdb5ecada5446af61d3b1982e95`
- writer entry hash: `464eebaed75f29e2afdebf7a00ded197ac489eef8bcf9018b88104f8aeaa2d51`
- reader entry hash: `0f2ff750867425ee9341c1c9ea7d175b67339762cea8c4cfc15efdb0250f6e6d`

The two text renderings differ before the entry-hash comparison, so this arm
is valid and divergent.

### Arm 3 — prescribed reverse combination

Writer session: `TimeZone=Asia/Ho_Chi_Minh`, `DateStyle=SQL, DMY`. Reader
session: new session with `TimeZone=UTC`, `DateStyle=ISO, MDY`.

- literal instant: `2026-09-23 17:23:45.678901+00`
- writer `at::text`: `24/09/2026 00:23:45.678901 +07`
- reader `at::text`: `2026-09-23 17:23:45.678901+00`
- payload hash: `106c706881628e059509a8a1fd5dc5a8442bc3b99daa0eb09dc62311fc15720e` in both sessions
- writer entry hash: `728f876d83f41ddd217e5b88953797b14bc883a56479017c334b2ae590c3f028`
- reader entry hash: `779fd205ed46bdcf66afca48d7d942155536a68c9db4bac296ec672f6524e639`

Arm 3 also diverged after both the timezone and date representation changed.

## Ruling

Ruling: stop at Part A with `SETTINGS_DEPENDENT_STOP` — the same-settings
control proves the probe, while both required cross-session combinations prove
that the stored entry hash depends on the writer session's timestamp rendering
— it costs this round the verifier and its controls, but avoids shipping a
verifier whose result is not reproducible until the founder chooses containment
or repair.

## what you could not do

I could not implement or run Part B: the SQL verifier, clean full-chain replay,
tampered-payload control, valid-entry-hash control, deleted-row control,
sequence-gap control, Vitest collection, owner refusal negatives, or granted
privilege refusal negative. The brief requires stopping before those items when
Arm 2 or Arm 3 diverges. I also did not add a migration, change the trigger, or
write an `audit_anchor` row.
