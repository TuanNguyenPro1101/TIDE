# G1 — the two guards nobody is watching

Two gaps this repository already knows about and has written down. Both are in
`tools/` and CI. Neither touches product code, and neither is a danger zone.

1. `AGENTS.md` still carries a *(pending)* row: **a linter for `-- up`/`-- down`
   symmetry** — "migrations now roll back in CI, but nothing checks the pairing
   statically".
2. `AGENTS.md` says **the licence check does not see the container**: it reads
   `pnpm licenses list`, so it covers npm and nothing else. Anything installed
   with `apt`, and any font or asset copied into an image, is unexamined.

## Read first

`AGENTS.md`, then `packages/db/AGENTS.md`. Precedence is `AGENTS.md` >
`founder docs/ENGINEERING-DECISIONS.md` > this brief. If this brief contradicts
them, stop and say so — that stop is the protocol working.

## Measured before writing

Checked by running, on 2026-08-16, against this checkout at `4c4be0d`, the
compose PostgreSQL 17 on `127.0.0.1:5432`, and the images built from
`apps/api/Dockerfile` and `apps/web/Dockerfile` (`tide-api:latest` 572 MB,
`tide-web:latest` 83.5 MB). If any of it is wrong, say so and stop.

**On the revision, because the first reader of this brief stopped on it and was
right to check:** `main` is now `3c364f7`, one commit ahead of the measured
`4c4be0d`. That one commit is **this brief** — a single added file under
`founder docs/`, nothing else (`git diff --stat 4c4be0d 3c364f7`). A brief
citing the tree it was measured against is always one commit behind itself by
the time anyone reads it; the measurements stand. Later commits, if any, are
listed at the bottom of this section.

| Fact | How I know |
|---|---|
| All 21 migrations carry both markers, and `splitMigration` throws when either is missing, empty or out of order | `packages/db/src/migrate.ts:39–55`; `grep -c` over all 21 |
| The rollback test rolls all 21 back newest-first and re-applies them, against real PostgreSQL, in the `validate` job | `packages/db/test/schema.test.ts:845–878` |
| **That test stays green when `0021`'s `down` is replaced by a comment.** I gutted the section and ran it: passed in 470 ms. Restored afterwards | run 2026-08-16 |
| **It also stays green when `0021`'s `down` drops a table it never created** — `DROP TABLE IF EXISTS entity CASCADE` passed in 628 ms | same run |
| Why: rollback runs newest-first, so `0014`'s `down` drops `app_user` and takes the orphaned column with it; every other `down` uses `IF EXISTS`, so an over-drop is silently repaired by the re-apply | reading `0014` and `0021` after those two runs |
| The last assertion of that test is `table count > 30` | line 876 |
| **No Dockerfile runs `apt-get`, `apk add`, or any package install today** | `apps/api/Dockerfile`, `apps/web/Dockerfile` |
| The shipping API image still carries **88 Debian packages** from `node:22.18.0-bookworm-slim`; the web image **68 Alpine packages** from `nginx:1.27-alpine` | `dpkg-query -W` and `apk info` inside the two images above |
| `pnpm licence-check` sees **none** of those 156 | `tools/licence-check.mjs:1–25`, and its own comment says so |
| One non-npm asset ships by our choice: `NotoSans-Regular.ttf` with `NotoSans-copyright.txt` beside it, copied by the `build` script in `apps/api/package.json`. It is in the image **twice** — `/app/src/export/fonts/` and `/app/dist/export/fonts/` — because `pnpm deploy` copies the package directory | `docker exec` over the API image |
| The `OFL-1.1` comment in `tools/licence-check.mjs` still explains itself in terms of **LibreOffice's** fonts. D58 removed LibreOffice | same file |
| Four Dockerfiles exist: `apps/api`, `apps/web`, and two in `docs/pdf-spike/` (`Dockerfile.direct`, `Dockerfile.libreoffice`) that are a retired spike and are built by nothing | `find . -iname "*dockerfile*"` |

---

# Part A — the migration symmetry linter

## What it must catch, stated as the failure

The runtime rollback test proves a `down` **runs**. It does not prove a `down`
**undoes**. The two runs above are the proof: a `down` that does nothing, and a
`down` that destroys an unrelated table, both pass CI today.

This linter checks each migration **in isolation, statically** — the one thing
the runtime test structurally cannot do, because it always rolls back the whole
stack and lets lower migrations cover for higher ones.

## The rules

For each file in `packages/db/migrations/`, split on `-- up` / `-- down` and:

- **A1 — every object the `up` creates is dropped by its own `down`.** Tables,
  columns, indexes, constraints, types, views, functions, triggers.
- **A2 — every object the `down` drops was created by its own `up`.** This is
  the over-drop rule, and it is the half that would have caught the second
  measurement above.
- **A3 — an `up` may not use `CREATE`/`ADD ... IF NOT EXISTS`.** An `up` that
  cannot conflict on re-apply blinds the runtime rollback test, which is the
  guard standing behind this one.

Comments are stripped before matching, or every prose paragraph naming a table
becomes a finding. The migrations in this repository carry long comments.

## The three shapes the corpus actually has — do not rediscover these

I ran a throwaway probe over all 21 migrations. A naive version of A1/A2
produced **eleven** findings, of which zero were real. Three shapes explain all
of them:

1. **Ownership.** `0002`–`0009` and `0014` create indexes on tables the `down`
   drops outright. Dropping a table drops its indexes and constraints. An
   index, column or constraint is accounted for when the table it is `ON` is
   dropped by the same `down`. `0003` needs the same for partitions —
   `CREATE TABLE fact_value_2026 PARTITION OF fact_value`.
2. **Replace and restore.** `0017` does `CREATE OR REPLACE VIEW fact_current`
   in the `up` and `CREATE OR REPLACE VIEW fact_current` again in the `down`,
   restoring the previous definition. A replaceable object is accounted for by
   a matching replace, not only by a drop.
3. **`IF NOT EXISTS` is not always a create clause.** `0008` contains
   `IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'tide_app')` — a
   PL/pgSQL conditional. A3 must match `CREATE`/`ADD ... IF NOT EXISTS`, not
   the bare phrase, or `0008` is a false positive.

**With those three, all 21 migrations produce exactly one finding:** `0001`'s
`CREATE TABLE IF NOT EXISTS schema_migrations`, which is legitimate — that is
the runner's own bookkeeping table and it has to be idempotent. It gets the one
exemption entry.

My probe is evidence about the corpus, not a design. Its regexes are
approximate and I am not asking you to reproduce them. What I am telling you is
the **expected result**: 21 files, one named exemption, and if you get a
different answer, that difference is the finding — report it.

## The exemption file

`tools/migration-symmetry-exemptions.json`, committed, one entry:

```json
[
  {
    "migration": "0001_init",
    "rule": "A3",
    "reason": "schema_migrations is the migration runner's own bookkeeping table; runMigrations creates it before any migration has been applied, so it must be idempotent.",
    "added": "2026-08-16"
  }
]
```

Two constraints on it, and they are the point of the file existing:

- An exemption names a **migration and a rule**, never a whole file blanket.
- **An exemption is not a way to make the check pass.** If the linter finds a
  real asymmetry in an existing migration, that is a finding in
  `packages/db/`, which is a **danger zone**: report it with the SQL, do not
  edit the migration and do not exempt it. Editing a migration that has been
  applied is a separate decision and it is mine.

## Shape and wiring

Copy the shape of `tools/dep-check.mjs` — it is the closest neighbour: a `.mjs`
that exits 1 and names every offender on stderr, a `tools/<name>-fixtures/`
directory, and a `tools/<name>-tests/check-*.mjs` that runs the checker against
the fixture and fails if it does **not** fail. Both halves run under one script
name, as `dep-check` does.

Add to the root `package.json`:

```
"migration-check": "node tools/migration-symmetry.mjs && node tools/migration-symmetry-tests/check-asymmetric-migration.mjs"
```

and a step in the `validate` job, beside `Check dependency allowlist`.

Accept a `--directory` argument so the fixtures can point it at a fixture
directory, the way `dep-check` accepts `--file`.

## Negative fixtures — three, each watched red

In `tools/migration-symmetry-fixtures/`, a fixture migration directory holding
three files, each breaking exactly one rule:

- a `down` that is a comment only, over an `up` that creates a table (A1);
- a `down` that drops a table its `up` never created (A2);
- an `up` using `CREATE TABLE IF NOT EXISTS` (A3).

The test asserts exit code 1 **and** that stderr names all three by object
name — the `dep-check` test's `expected` array is the precedent. A guard that
fails for the wrong reason is not a guard.

---

# Part B — the container licence inventory

## What this closes, and what it does not

It closes **silent change**. Today 156 OS packages and one redistributed font
enter the client's on-premise data centre and no check has ever looked at them;
an `apt-get install` added tomorrow would ship with nothing going red.

It does **not** classify licences automatically. Debian records them in
`/usr/share/doc/<pkg>/copyright` as free text and machine-reading that is
unreliable. Say so in the tool's own comment. The honest claim is: *the surface
is inventoried, and it cannot change without a human seeing the diff.* Do not
write a tool that claims more than that.

## Two halves, one tool

`tools/container-licences.mjs`, run two ways:

**B1 — static, no Docker, in `validate`.** Enumerate every Dockerfile **found on
disk** — not a hand-written list, or the first one nobody remembers to add
passes in silence. For each, extract every `FROM` base image and every package
install (`apt-get install`, `apt install`, `apk add`, `yum`, `dnf`,
`npm i -g`, and a piped `curl … | sh`). Fail unless each base image is declared
in the inventory, and fail on any install command that is not declared.

The two `docs/pdf-spike/` Dockerfiles get an **explicit exclusion with a
reason** — a retired D58 spike, built by no compose file and no CI job. Not a
silent skip: an entry, named, like the grant guard's exclusions. A new
Dockerfile appearing anywhere must fail until it is declared.

**B2 — over the built images, in the `images` job**, after both builds. For an
image, assert:

- the sorted OS package list equals the committed baseline for that image;
- every font or binary asset outside `node_modules` is declared in the
  inventory and has a licence or copyright file beside it.

## The inventory

`deploy/container-licences.md` for the human-readable record (base images, what
licence position each carries, the font and its OFL-1.1 obligations, the two
exclusions and why), plus package baselines the tool compares against.

**Decision I am making so you do not have to: commit the full package list, not
a count.** 88 and 68 names. A count would still accept one package swapped for
another, which is exactly the change we care about. A base-image bump then
arrives as a reviewable diff in a committed file, and someone looks — that is
the whole mechanism.

`AGENTS.md`: *a guard's expected value belongs in a committed file, and the
comparison in the tool.* Both halves of that apply here.

### The baselines are already committed — do not regenerate them

`deploy/container-packages/tide-api.txt` (88 lines) and `tide-web.txt` (68
lines) are in the tree. I measured them, because you cannot: they need Docker,
and the first reader of this brief had no socket. **Your job is the tool that
reads them, not the data.**

Four controls behind those two files, all run on 2026-08-16:

| Control | Result |
|---|---|
| Built API image vs its base `node:22.18.0-bookworm-slim` | package sets **identical** — our layers add no OS package |
| Built web image vs its base `nginx:1.27-alpine` | **identical** |
| API base on linux/amd64 vs arm64 | **identical**, 88 both |
| Web base on linux/amd64 vs arm64 | **identical**, 68 both |

The committed baselines are the **linux/amd64** lists, which is what CI builds.
The first control is the load-bearing one: it says the OS surface of a shipped
image is a property of the pinned base image and nothing else. Put that
sentence in the tool's comment — it is why a baseline this stable is honest
rather than lucky, and it is the thing that stops being true the day someone
adds an `apt-get install`.

## Running it against the images

The `images` job already builds `tide-api:ci` and `tide-web:ci`. Add a step
after the smoke test.

**If you have no Docker socket, this is the one step you cannot run — say so
and hand back without it.** It is my debt, not yours: I run it at review and
CI's `images` job runs it on the founder's push, and I will say in the merge
that it first ran there. Everything else in Part B is writable and testable
without Docker, which is why the comparison must be a pure function over a
package list (see the fixtures below). Do not skip it silently, and do not
weaken B2 into something that passes without an image.

Two things that have bitten this repository before, both in the job you are
editing:

- **The web image has an `ENTRYPOINT`.** `docker run tide-web:ci sh -c '…'`
  starts nginx and ignores you. Use `--entrypoint sh`. Round 20 lost
  twenty-five minutes to exactly this and it looked like slowness.
- **Give every docker step a timeout.** The existing steps use `timeout 60`
  and `timeout-minutes`. A guard that hangs is not reporting.

## Negative fixtures — watched red

Keep the comparison a pure function over a package list so it can be tested
without an image, the way `parseLicenceReport` is testable in
`tools/licence-check.mjs`. Then:

- a fixture Dockerfile with `RUN apt-get install -y libreoffice` → exit 1,
  naming the install and the file;
- a fixture package list differing from its baseline by one added and one
  removed package → exit 1, naming **both** directions;
- a fixture asset directory holding a `.ttf` with no licence file beside it →
  exit 1.

## The stale comment

The `OFL-1.1` entry in `tools/licence-check.mjs` explains itself in terms of
fonts arriving with LibreOffice. D58 removed LibreOffice; the font is now a
file we commit ourselves. Correct that paragraph and point it at the new
inventory. This is in scope because the round makes it false — not as tidying.

---

## Documentation this round owes

- `AGENTS.md`, machine-enforced table: replace the *(pending)* migration row
  with what now exists, and add a row for the container inventory.
- `AGENTS.md`, the paragraph beginning "**The licence check does not see the
  container.**": say what is now checked and what remains open — the licences
  themselves are still classified by a human, once.

Describing the new guards is in scope. **Changing any rule is Ask first**, even
one that looks wrong.

## Out of scope — name it, do not build it

A new dependency of any kind, including an SBOM tool (`syft`, `trivy`,
`cyclonedx`) — that is Ask first and this round does not need one · editing any
migration · changing a base image or pinning a new one · touching
`packages/db/src/migrate.ts`, whose behaviour is already correct and tested ·
removing the duplicated font copy from the image, which is a build-layout
question, not a licence one · product code of any kind.

## Acceptance

- `pnpm lint && pnpm typecheck && pnpm test && pnpm licence-check &&
  pnpm dep-check && pnpm migration-check` green.
- `pnpm migration-check` over the real `packages/db/migrations/` reports
  **clean, with the single `0001` exemption**. If it reports anything else,
  that is the round's finding — report it, do not silence it.
- Every negative fixture **watched red before its fix**, with the red output
  pasted in the report. Six fixtures, six red outputs.
- B2 run against the two built images **if you have a Docker socket**; paste
  the counts and say whether they match the committed 88 and 68. **If they
  differ, that is information, not a failure** — report it, never adjust the
  baseline to fit. Without a socket, say so and hand back; that leg is mine.
- No new dependency. No migration touched. No product code touched.
- Say what you could not do.

## Machine

**No port conflict this round** — it reads files and runs a linter, and needs
none of `8080`, `8081`, `5432` or `9000`. The founder's demo stack is up and
holding all four; leave it alone.

**Docker is not required.** The first reader of this brief had no socket and
stopped, which was correct and which is why the baselines are now committed
data rather than something you must measure. Part A needs no Docker at all. In
Part B, only the run against the two built images does, and that leg is mine.

Work in your own worktree (`tools/agent/worktree.sh new g1`), commit on your own
branch, never on `main`, and never merge.

Before handing back:

```bash
tools/agent/dispose.sh
ps aux | grep -E "tsx.*src/main.ts|node.*apps/api" | grep -v grep
```

A forgotten dev server becomes a second `pg-boss` worker and eats export jobs.
That has cost this project three rounds.
