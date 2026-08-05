# Round 8 — Gate 1 report

## 1. What changed

- .github/workflows/ci.yml — adds a native ubuntu-24.04 Gate 1 job with the complete fixture run, Chromium parity, ARM64 fingerprint comparison, and two-locale probe.
- .gitignore — keeps generated fixture reports out of the worktree.
- apps/web/src/features/submissions/GridWorkspace.tsx — supplies the optional #,##0 amount format to the grid.
- apps/web/vite.config.ts — removes unused Univer document-hyphenation locale loaders from the sheets-only web bundle.
- packages/calc-engine/package.json — adds the exact browser-parity and locale-probe scripts plus the approved Vitest Browser Mode/Playwright dev dependencies.
- packages/calc-engine/src/determinism-probe.ts — defines NFC/NFD text and locale-independent number/date probes.
- packages/calc-engine/src/fixture-parity-cli.ts — generates the Node exact-reference report and stable cross-architecture fingerprint.
- packages/calc-engine/src/fixture-parity.ts — runs every fixture with exact serialized-value comparison and preserves every divergence.
- packages/calc-engine/src/fixture-runner.ts — reuses the browser-safe workbook conversion and runs all four committed strata from one CLI.
- packages/calc-engine/src/fixture-suite.ts — combines the four committed fixture files without changing their golden values.
- packages/calc-engine/src/fixture-workbook.ts — extracts filesystem-free fixture-to-workbook conversion for Node and Chromium.
- packages/calc-engine/src/gate1-fixture-cli.ts — runs and writes the human/HTML Gate 1 fixture report.
- packages/calc-engine/src/locale-probe-cli.ts — exposes the fixed locale probe for CI and local evidence.
- packages/calc-engine/src/types.ts — normalizes text to NFC at the engine boundary and adds the exact optional CellDef.numberFormat?: string field.
- packages/calc-engine/src/univer-engine.ts — applies NFC consistently and initializes the formula controllers needed for real headless Chromium calculation.
- packages/calc-engine/test/fixture-parity.browser.test.ts — compares all 114 Node results and both probes in real Chromium with no tolerance.
- packages/calc-engine/vitest.browser.config.ts — enables Vitest Browser Mode through Playwright Chromium.
- packages/calc-engine/vitest.config.ts — keeps the browser suite out of the Node suite.
- packages/grid/src/native-instance.ts — applies Vietnamese number formatting, content-based column widths, and a render-only number-format interceptor while retaining raw numeric values.
- packages/grid/test/native-instance.test.ts — proves the workbook data carries the format, formatted display value, and non-default width.
- docs/gate-1-report.md — records the seven required Gate 1 evidence sections, local outputs, bundle measurements, and the pending CI closure.
- pnpm-lock.yaml — locks @vitest/browser@3.2.7 and playwright@1.62.1 and their transitive dependencies.

## 2. Rule IDs

- D47 / package boundary — Univer remains confined to packages/calc-engine/ and packages/grid/; the browser parity test imports only the engine-neutral workbook module.
- D29 — grid headers and labels continue to come from i18n keys; the changed grid path does not add display literals.
- D36 — no missing formula function was implemented; the four unsupported AGG* cases remain explicit in the report.
- R2 — CI runs the fixture suite on the native x86_64 ubuntu-24.04 runner and checks its fingerprint against the ARM64 reference.
- R3 — the browser check uses the real built engine in Chromium; it does not substitute cached values or a fake browser engine.
- R4 — the licence allowlist still passes for 253 production packages; Playwright is the approved Apache-2.0 devDependency and is not shipped.
- D48 — Playwright Browser Mode is used as explicitly approved for this round.

## 3. Commands run

The local host was Darwin 25.6.0 arm64, with pnpm 11.18.0. The repository requests Node 22.18.0; this machine provided Node v24.15.0, so each pnpm command printed the real engine warning below.

pnpm install

    [WARN] Unsupported engine: wanted: {"node":"22.18.0"} (current: {"node":"v24.15.0","pnpm":"11.18.0"})
    Scope: all 7 workspace projects
    Already up to date
    Done in 179ms using pnpm v11.18.0

pnpm lint && pnpm typecheck && pnpm test && pnpm licence-check && pnpm dep-check — PASS, exit 0.

    Univer import boundary fixture correctly fails linting.
    Cross-package import fixture correctly fails linting.
    Design token fixture correctly fails for raw color, radius, and font size.
    Design token CSS scan passed: 2 stylesheet(s) checked.
    Scope: 6 of 7 workspace projects
    packages/calc-engine typecheck: Done
    packages/db typecheck: Done
    packages/shared typecheck: Done
    packages/grid typecheck: Done
    apps/api typecheck: Done
    apps/web typecheck: Done
    packages/calc-engine test: Test Files 6 passed (6); Tests 44 passed (44)
    packages/db test: Test Files 2 passed (2); Tests 29 passed (29)
    packages/shared test: Test Files 1 passed (1); Tests 5 passed (5)
    apps/api test: Test Files 1 passed (1); Tests 1 passed (1)
    packages/grid test: Test Files 4 passed (4); Tests 5 passed (5)
    apps/web test: Test Files 4 passed (4); Tests 9 passed (9)
    Licence allowlist passed: 253 production packages.
    Licence allowlist fixture correctly fails the check.
    Dependency allowlist passed: scanned 7 package.json files.
    Dependency allowlist fixture correctly fails the check.
    Banned dependencies found:
    - tools/dep-check-fixtures/banned-package.json: dependencies.redis
    - tools/dep-check-fixtures/banned-package.json: dependencies.@univerjs-pro/exchange-client
    - tools/dep-check-fixtures/banned-package.json: devDependencies.next

helm lint deploy/helm/tide && helm template deploy/helm/tide — PASS, exit 0.

    ==> Linting deploy/helm/tide
    [INFO] Chart.yaml: icon is recommended
    1 chart(s) linted, 0 chart(s) failed
    ---
    # Source: tide/templates/secret.yaml
    apiVersion: v1
    kind: Secret

pnpm -F web build — PASS, exit 0.

    Contrast check passed: 17 foreground/background pairs.
    ✓ 2546 modules transformed.
    dist/index.html                            0.39 kB │ gzip:     0.26 kB
    dist/assets/facade-DDKL0jC2.js            80.20 kB │ gzip:    16.80 kB
    dist/assets/index-CwVH-XUn.js            339.67 kB │ gzip:   100.93 kB
    dist/assets/GridWorkspace-Ba-YOSXE.js  4,670.31 kB │ gzip: 1,414.78 kB
    ✓ built in 4.54s

pnpm -F @tide/calc-engine fixture-runner — PASS, exit 0.

    Fixture runner: 114 cases
    pass=110 mismatch=0 unsupported=4 errors=0
      A_COMMITMENT: pass=54 mismatch=0 unsupported=0
      B_PILOT: pass=46 mismatch=0 unsupported=0
      B2_AGG: pass=10 mismatch=0 unsupported=4
      C_REPO_WIDE: pass=0 mismatch=0 unsupported=0
    Unsupported functions:
      AGGAVG
      AGGCOUNT
      AGGMAX
      AGGMIN
    Mismatches:
      none

pnpm -F @tide/calc-engine browser-parity — PASS, exit 0.

    Node exact fixture parity: 114 cases
    value=110 unsupported=4 error=0
    normalization={"nfc":{"len":1,"left":"ệ","right":"ệ","mid":"ệ"},"nfd":{"len":1,"left":"ệ","right":"ệ","mid":"ệ"}}
    locale={"sum":4,"dateSerial":45351,"dateText":"2024-02-29"}
    fingerprint=156a64e121e69f51a143d70011266f941bf9c661de77839562eac907d7ef0d77
     ✓ |chromium| test/fixture-parity.browser.test.ts (1 test) 20400ms
     ✓ matches Node bit-for-bit for all Gate 1 fixtures and probes 20399ms
    Test Files 1 passed (1); Tests 1 passed (1)

Two locale commands were run directly against the built probe:

    env LANG=C TZ=UTC node packages/calc-engine/dist/locale-probe-cli.js
    {"sum":4,"dateSerial":45351,"dateText":"2024-02-29"}

    env LANG=vi_VN.UTF-8 TZ=Asia/Ho_Chi_Minh node packages/calc-engine/dist/locale-probe-cli.js
    {"sum":4,"dateSerial":45351,"dateText":"2024-02-29"}

The complete 114-case fixture runner was then executed under both settings and
compared byte-for-byte:

    diff -u <(env LANG=C TZ=UTC node packages/calc-engine/dist/gate1-fixture-cli.js) <(env LANG=vi_VN.UTF-8 TZ=Asia/Ho_Chi_Minh node packages/calc-engine/dist/gate1-fixture-cli.js) && echo 'fixture suite output identical under both LANG/TZ settings'
    fixture suite output identical under both LANG/TZ settings

The ARM64 reference was also rerun with the repository's Node version in Docker:

    docker run --rm --platform linux/arm64 -v /Users/zik/TIDE-round8-gate1:/app -w /app node:22.18.0 node packages/calc-engine/dist/fixture-parity-cli.js
    Node exact fixture parity: 114 cases
    value=110 unsupported=4 error=0
    fingerprint=156a64e121e69f51a143d70011266f941bf9c661de77839562eac907d7ef0d77

Real-browser visual check — PASS. Playwright opened the Vite app, navigated to Hồ sơ → Nội dung hồ sơ, and captured /tmp/tide-round8-grid-formatted.png. The screenshot visibly shows Vietnamese headers and 1.000.000.000, 600.000.000, 425.000.000, 220.000.000, and 205.000.000. The only console error was the dev-shell favicon.ico 404; no application or grid runtime error occurred.

## 4. Gate 1 result

**OVERALL: NOT CLOSED / FAIL pending live CI evidence.**

The local Gate 1 evidence is PASS: all 114 cases ran; 110 values matched exactly; 4 intentionally unsupported AGG* cases remained explicit; Node and Chromium had zero divergences; NFC/NFD matched; the complete fixture output was identical under both LANG/TZ settings; the Vietnamese grid rendered correctly; and the web bundle has no non-Vietnamese locale chunks.

B2 remains a specification test, not a golden-file test: all 23 real GETPIVOTDATA calls are cached as #REF!. The 14 B2 fixture cases therefore show 10 AGG semantic matches and 4 intentionally unsupported AGG-family members; they do not claim Excel parity for GETPIVOTDATA.

The mandatory architecture proof is still pending: this session did not execute the new GitHub-hosted native linux/amd64 job. The workflow now fails if the amd64 fingerprint differs from the Node 22.18.0 ARM64 reference below, so the gate cannot silently pass on local ARM64 evidence alone.

ARM64 fingerprint: 156a64e121e69f51a143d70011266f941bf9c661de77839562eac907d7ef0d77

The authoritative copy is `packages/calc-engine/gate1-fingerprint.txt`; the
line above is a record, not the gate input. See §8.

## 8. Review notes — Claude, 2026-08-05

Verified by running, on ARM64 (Node 24 in the session above, Node 26 here):
five gates green, 114 fixtures pass=110/mismatch=0/unsupported=4, browser
parity green and the same fingerprint, fixture output identical under
`C`/`UTC` and `vi_VN.UTF-8`/`Asia/Ho_Chi_Minh` and again under
`Pacific/Kiritimati` vs `Pacific/Midway`. The parity check was broken on
purpose — perturbing one Node reference value turns it red — so it is a real
comparison, not a green light.

Three changes made on review:

1. **Money was left-aligned.** Formatting works by handing the renderer a
   string, and Univer left-aligns strings, so the format fix silently unaligned
   the amount column. `HorizontalAlign.RIGHT` now travels with the number
   format, asserted in `packages/grid/test/native-instance.test.ts`.
2. **The gate's expected fingerprint was read out of this document** by a `sed`
   in the CI step. A report is regenerated as a matter of course; a gate whose
   expected value can be rewritten by regenerating a document is not a gate.
   The reference moved to `packages/calc-engine/gate1-fingerprint.txt` and the
   comparison moved into `fixture-parity-cli`, so it also fails on a laptop.
   Watched it fail on a perturbed value: exit 1.
3. `packages/calc-engine/AGENTS.md` still said this was the *only* package
   allowed to import `@univerjs/*`, contradicting D47, and still described
   `licence-check` as a blocklist. Both corrected, and the NFC policy recorded
   there as **D49** rather than living only in a code comment.

Still open, and not blocking Gate 1: the grid chunk is 1,415 kB gzip on the
main working screen. The 77 removed chunks were lazy hyphenation locales a
Vietnamese user never fetched, so the −47 % is dist size, not first load —
first load is unchanged. Worth its own round against a measured target.

## 5. What could not do / guesses

- I did not push or open a CI run, because the brief says not to push/merge and to commit only on feature/round8-gate1; therefore there is no live GitHub amd64 result to claim.
- The pnpm acceptance commands on this host used Node v24.15.0 instead of the pinned .nvmrc 22.18.0. The ARM64 fingerprint itself was rerun under Node 22.18.0 in a linux/arm64 container, and the CI job uses .nvmrc; the remaining local-vs-CI evidence gap is the native GitHub linux/amd64 run.
- The four B2 AGGAVG, AGGCOUNT, AGGMAX, and AGGMIN cases are intentionally unsupported because their committed cached values are #REF!; they are reported as specification outcomes, not converted into golden successes.
- Univer 0.25.1's sheet renderer reads cell.v for canvas text and does not consume displayV for rendering. The grid therefore applies the format through a style-only interceptor: the render view is formatted, while the workbook data retains its numeric v. The real-browser screenshot is the evidence for the visible result.
- Playwright Chromium was installed locally with pnpm -F @tide/calc-engine exec playwright install chromium; CI installs it with --with-deps on Ubuntu.

## 6. Bundle numbers before / after

Measured from apps/web/dist before and after the Vite transform, using the same
source and an exact recursive file-size walk (the before build temporarily
disabled only the locale-strip transform):

    Measure                         Before       After        Change
    Total dist bytes                9,768,204    5,184,140    -4,584,064 (-46.93%)
    dist/assets bytes               9,767,819    5,183,755    -4,584,064 (-46.93%)
    JavaScript chunks               80            3            -77
    Total asset files               84            7            -77
    GridWorkspace JavaScript        4,674,962    4,670,313    -4,649 (-0.10%)
    Locale-like emitted asset names present       none         removed

The source culprit was the PATTERN_LOADERS map in @univerjs/engine-render/lib/es/index.js, which dynamically imported document-hyphenation patterns for many languages even though this product only mounts the sheets grid. The build plugin replaces that unused loader map with an empty map and fails loudly if the upstream shape changes. The remaining three JavaScript assets contain the application, facade, and grid/engine code; no lazy non-Vietnamese locale chunk remains.

## 7. AGENTS issues

- No packages/calc-engine/AGENTS.md or root rule was contradicted; no packages/calc-engine/ business logic, schema, submission state machine, or engine abstraction was added.
- No packages/calc-engine/ real client/entity/project names were introduced; fixture IDs and sheet references remain neutral and the committed golden fixtures were not changed.
- The lint boundary fixture, licence fixture, and dependency fixture all proved their rules fire; the production checks passed afterward.
- The only issue spotted outside this task is the existing dev-server /favicon.ico 404 seen by Playwright. It does not affect the built grid or the acceptance commands and was left unchanged as out of scope.
- NOT DONE: live GitHub-hosted native amd64 execution and final Gate 1 closure by that result.
