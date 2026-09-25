# REPORT-U3 — the issue dialog asks before it issues

**Written by the orchestrator from the implementing agent's handback** (Sonnet
5, branch `feature/u3-issue-confirm`, planning SHA `f94b9e0`, commit
`53fb3d1`, merged `1e97805`). Brief: `BRIEF-U3.md` v3, after two review rounds
that found fourteen faults, all mine.

## Outcome

`IssueDialog.tsx` no longer issues on one click. The period select opens on
*Chọn kỳ*; every period label states its grain from its start date (*Tháng
03/2026*, *Quý 4/2026*, *Năm 2026*, *Ngày 05/03/2026*); the unit select lists
only members of the selected hierarchy version; and **`Phát hành`** opens a
summary — *"Sẽ tạo N hồ sơ đơn vị và M hồ sơ hợp nhất."* or *"Sẽ tạo 1 hồ sơ
cho …"* — before **`Xác nhận phát hành`** posts. The counts mirror the
`unit_targets` query and are a preview; the result screen still reports the
server's numbers (R5). `apps/web/` only.

## Acceptance

Eight new fixtures in `TemplateCatalogue.issuance.confirm.test.tsx`, each
watched red by the agent. In the existing U2 file: the three allowed kinds of
edit and the one allowed assertion change (`kỳ 2026-Q1` → `kỳ Quý 1/2026`).

**Orchestrator verification:** lint, typecheck, `pnpm -F web test` (26 files,
165 tests) green; the label tests green under `TZ=America/Los_Angeles`. Three
breaks of mine, all red and restored: a quarter's year taken from
`fiscalYear`; consolidated counted as `edges.length`; and a month read through
`new Date()`. **The last is red only west of UTC** — CI runs UTC and this
laptop UTC+7, so no gate sees it. That check exists only as a review run; a
second vitest pass under a western `TZ` would make it a guard.

## Rulings

- A `useRef` guard against a double post, kept although jsdom's refusal to
  click a disabled button already blocks it — matches `loginInFlightRef`.
- `scopedNotice`'s parameter renamed `periodCode` → `periodLabel`, since it now
  carries a label.

## Not done

No delivery run in the round, by brief; the orchestrator ran it after both
rounds merged. No signed-in screen check — the agent may not sign in.
