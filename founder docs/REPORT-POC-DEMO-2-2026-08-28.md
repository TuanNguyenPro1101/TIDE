# PoC demo 2 acceptance — 2026-08-28

**Verdict: GO for the desktop PoC demonstration.** The frozen candidate is
`poc-demo-2` at `84caf1c5f6193b11318b71977bfb87053bbf2e17`. The tag does not
move and does not replace `poc-demo-1`.

## CI and runtime

- GitHub Actions run
  [33136668166](https://github.com/TuanNguyenPro1101/TIDE/actions/runs/33136668166)
  ran on the exact candidate and finished green: `validate` 11m31s,
  `Gate 1 fixture and browser parity` 6m32s, `images` 1m54s, and
  `Kubernetes delivery path` 13m53s.
- `./tools/demo-up.sh` produced the expected clean twenty-submission database.
  The web and API health responses both identified version `84caf1c`; all
  Compose services stayed healthy.
- Browser rehearsal used the Codex in-app browser at 1440×900 and ordinary
  mouse clicks. Screenshots are local evidence under
  `/private/tmp/tide-poc-rehearsal.ZusTOc/`; binary evidence is not committed.

## D65 consolidation completeness

- Initial parent consolidated draft showed `Tạm tính · 0/3`, named
  `UNIT_A`, `UNIT_B`, and `UNIT_C` as missing, and exposed no submit action.
- The current green delivery job independently proved the server-side negative:
  a partial `2/3` refresh followed by submit returned HTTP 409
  `CONSOLIDATION_NOT_READY`.
- `UNIT_A`, `UNIT_B`, and `UNIT_C` were each submitted and owner-approved in
  the browser. Parent then refreshed the consolidated draft, saw all three
  units pinned at version 1 with no missing unit, and completed submit, review,
  and approval.
- A direct database observation after the browser flow found exactly three
  `consolidation_input` rows for the approved consolidated submission. Each
  pinned child and the consolidated submission were `APPROVED` at version 1.

## Finance story and redesigned desktop UI

- Parent's own unit submission was completed and approved. `DEBT_PLAN` for
  `UNIT_A` then displayed linked values `B4 = 4,910,998,990`,
  `B5 = 5,000,001,013`, and `B6 = 89,002,023`.
- Provenance for the closing balance displayed `Hệ thống tính`, component
  `closing-balance`, value `4,910,998,990`, version 1. The panel did not expose
  a separate upstream submission identifier; this is not claimed.
- The liquidity report displayed `4 / 4`, no `Chờ đủ đơn vị`, and total funding
  need `1.572.002.024 VND` for March.
- The final March progress board displayed five `DRAFT`, five `APPROVED`, zero
  in every other state, and five overdue submissions. The remaining drafts are
  the five `DEBT_PLAN` submissions created by the reset contract.
- The horizontally scrolled liquidity table kept the full sticky `Đơn vị`
  header and all entity labels readable. Month cells moving behind that sticky
  overlay are expected horizontal-scroll behaviour, not clipping of the fixed
  column.
- Excel and PDF downloads completed. The files were identified as Microsoft
  Excel 2007+ (10,813 bytes) and PDF 1.7 (17,557 bytes). They were not reopened
  in WPS Office or Preview in this rehearsal; the founder had already inspected
  both formats separately.

## Boundaries and remaining work

- This acceptance changed no product code, schema, seed data, or UAT value.
- Mobile remains outside the accepted PoC surface; the desktop redesign is not
  an enterprise-mobile claim.
- Founder-owned preparation still remains: backup video, checked export copies,
  separate signed-in browser profiles, and a rehearsal on the actual laptop,
  projector, and network used in the room.
- No new performance work is required for this PoC. Pilot performance remains a
  separate gate.

