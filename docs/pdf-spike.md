# PDF export measurement spike

Date: 2026-08-07<br>
Branch: `feature/pdf-spike`<br>
Base: `main` at `25adaa2`

This is a measurement-only spike. It adds no code under `apps/` or
`packages/`, and it does not change the Helm chart, API image, CI, queue,
endpoint, UI, or signing model. The harness and all outputs live under
`docs/pdf-spike/`.

## Recommendation

Use a direct `pdf-lib` renderer for this specific purpose: a one-page PDF that
serves as internal approval evidence. The measured direct renderer is the only
one that produced a readable one-page result from the demo data, with visible
Vietnamese text, right-aligned VND values, and a provenance block. Its image is
about 96.5 MB by Docker's exact image-size accounting, versus 207.2 MB for the
stripped LibreOffice candidate, and the generated PDF is only 12,848 bytes.

This is a recommendation for the next product decision, not a product
implementation. The direct renderer still needs a deliberate mapping from the
approved form layout to PDF drawing code. That mapping is a maintenance cost,
and it must be kept aligned with the form rather than silently becoming a
second source of truth.

The case against this recommendation is real: LibreOffice preserves the
workbook's spreadsheet rendering model and would be safer if the workbook's
print area, column widths, page orientation, and provenance layout were made
explicit. The current measurement does not show that hardening has happened:
the actual demo workbook converted to one page, but its values rendered as
`###` and several labels were truncated. LibreOffice also brings a much larger
OS package and CVE/licence surface. I would not ship the measured LibreOffice
image unchanged.

## 1. LibreOffice image

The smallest candidate measured in this spike starts from
`debian:bookworm-slim` and installs only the two explicit roots:

```text
fonts-noto-core
libreoffice-calc
```

The build uses `--no-install-recommends`. The final dpkg inventory contains 244
package records, including the Debian base packages; apt reported 156 newly
installed packages after resolving the two roots. The image was then stripped
of:

- `/var/lib/apt/lists/*`
- files under `/usr/share/doc`
- files under `/usr/share/man`
- `/usr/share/info`
- `/usr/share/locale/*`

The stripping removes documentation, package indexes, manpages, info files,
and locale data. It does not purge runtime libraries from the installed
packages. The comparison image was built with the same package set and
`STRIP=0`.

| image | exact size (`docker image inspect .Size`) | Docker Desktop display | digest |
| --- | ---: | ---: | --- |
| stripped | 207,195,253 bytes / 207.195 MB / 197.597 MiB | 739 MB | `sha256:8ed4af702fa13262647f4e93ead60022d7207f2fbd848bfed0e280b899bd3e09` |
| unstripped comparison | 223,850,020 bytes / 223.850 MB / 213.480 MiB | 785 MB | `sha256:15835330239387df004e29e312ecefb99ab1225e44c76e7f9987e62e52fc0c82` |

The exact cleanup saving was 16,654,767 bytes, or 15.883 MiB. The Docker
Desktop display is recorded for reproducibility but is not used for arithmetic;
the exact `inspect` size is the comparable number.

The base resolved during the build to:

```text
debian:bookworm-slim@sha256:abd67ffcfa541b485a3dff59865ab629aa048a6c613e639d36e7456b0b229241
```

The Dockerfile and the inventory collector are in
[`pdf-spike/Dockerfile.libreoffice`](pdf-spike/Dockerfile.libreoffice) and
[`pdf-spike/scripts/collect-image-inventory.sh`](pdf-spike/scripts/collect-image-inventory.sh).

## 2. What LibreOffice actually rendered

The demo workbook was produced from the seeded approved submission and
converted with the stripped image. The conversion exited successfully:

```text
convert /in/demo-export.xlsx -> /out/demo-export.pdf using filter : calc_pdf_Export
```

The actual output is one A4 portrait page, 9,764 bytes. Opening the rendered
page showed the important failure that an exit code cannot see:

- several labels were truncated, for example `Số dư đầu` and `Tiền thu t`;
- the numeric cells were `###`, so the currency and values were not visible;
- the page was technically one page but not recognisable or checkable as
  approval evidence;
- the PDF embedded Noto Sans Regular, so this failure was column/layout width,
  not missing font data.

![Actual LibreOffice demo output](pdf-spike/artefacts/rendered/libreoffice-demo-page-1.png)

The full text and font checks are in
[`pdf-spike/artefacts/pdf-text-check.txt`](pdf-spike/artefacts/pdf-text-check.txt)
and
[`pdf-spike/artefacts/font-embedding-check.txt`](pdf-spike/artefacts/font-embedding-check.txt).

### Three-layer PDF verification

The addendum's verification order was followed for every output. Poppler was
used only in an ephemeral Debian verification container; it is not in either
candidate image and does not become a product dependency.

1. **Embedded fonts:** `pdffonts` reported `emb=yes` and `uni=yes` for all
   three PDFs. LibreOffice reported `sub=yes` for both its actual and probe
   PDFs. The direct PDF reported `sub=no`; it still embeds the font, and
   pdf-lib emitted 39 Type0 resources from the one Noto source font. The full
   raw output is in [`pdffonts-check.txt`](pdf-spike/artefacts/pdffonts-check.txt).
2. **Font codepoints:** the ToUnicode CMaps were checked for U+1EBF, U+1EEF,
   U+1EE3, U+1EB1, U+1EB5, U+1ECD, and U+0111. The two-page LibreOffice probe
   and the direct PDF map all seven; the actual demo maps the characters it
   contains (`ế` and `đ`) and does not contain the other probe characters.
   This is recorded in [`font-codepoint-check.txt`](pdf-spike/artefacts/font-codepoint-check.txt).
3. **Pixels:** every page was rendered with `pdftoppm -png` and inspected.
   The screenshots above show the truncation/`###` failure, the two-page split,
   and the readable direct page. This is the evidence used for legibility.
4. **Text layer:** pypdf text extraction was checked last. It confirms labels,
   values, and provenance are present in the probe/direct outputs, but it was
   not used to claim that the glyphs are legible. The extracted text is in
   [`pdf-text-check.txt`](pdf-spike/artefacts/pdf-text-check.txt).

### Diacritic and money probe

To separate font support from the actual workbook layout defect, a
measurement-only copy of the workbook added a row containing exactly:

```text
ế ữ ợ ằ ẵ ọ đ — Dòng tiền điều chỉnh
```

It also added a formatted `1,234,567,890` value with `VND`. This row was not
written to the product workbook or database. All requested glyphs were visible
with no boxes or missing marks, and the probe values showed `VND` and the
formatted digits. However, LibreOffice split the result over two portrait pages:
the labels and values were separated, and the sheet did not fit as one readable
page.

![LibreOffice probe, page 1](pdf-spike/artefacts/rendered/libreoffice-probe-page-1.png)

![LibreOffice probe, page 2](pdf-spike/artefacts/rendered/libreoffice-probe-page-2.png)

Therefore the answer is mixed but decisive: the font can render Vietnamese and
LibreOffice can render the money format, but the actual demo export does not
preserve visible money columns, and the probe does not fit on one page.

The source output and probe are available as
[`libreoffice-demo.pdf`](pdf-spike/artefacts/libreoffice-demo.pdf) and
[`libreoffice-probe.pdf`](pdf-spike/artefacts/libreoffice-probe.pdf).

### Cold start

In a fresh `linux/amd64` container with `--network none`, the first conversion
created the user profile and took 2,131 ms. A second conversion in the same
container, retaining that profile, took 1,093 ms. The first run was 1,038 ms
slower, or 1.95x the second. Both conversions exited 0. The image emitted the
same existing `javaldx` warning on both runs; it did not prevent conversion.
The exact command result is in [`cold-start.txt`](pdf-spike/artefacts/cold-start.txt).

## 3. Licence and CVE surface

The repository `licence-check` passed after rerunning with access to the
worktree temporary directory:

```text
Licence allowlist passed: 296 production packages.
Licence allowlist fixture correctly fails the check.
SPDX expression parsing passed: 13 cases, disjunction and conjunction both.
```

That result covers npm packages. It does not inspect Debian packages in this
image, which is why this spike collected a separate inventory:

- [`os-packages.tsv`](pdf-spike/artefacts/inventory/os-packages.tsv): 244
  dpkg records;
- [`os-licenses.tsv`](pdf-spike/artefacts/inventory/os-licenses.tsv): Debian
  copyright-file `License:` labels for the same package set;
- [`image-metadata.txt`](pdf-spike/artefacts/inventory/image-metadata.txt):
  image digest, architecture, size, and creation time.

The Debian copyright labels are not normalized SPDX expressions. They include
allowlisted families such as MIT, Apache, BSD, ISC, MPL, and OFL, but also
outside the TIDE allowlist: GPL and LGPL variants, EPL/CPL, GFDL, CC licences,
BSD-4-clause variants, Artistic variants, and many package-specific or public
domain labels. In particular, the Noto package reports `GPL-3+; OFL-1.1`, and
LibreOffice brings MPL/GPL/LGPL-labelled components. These findings were
recorded, not silently added to the product allowlist. They need a licence
review before an OS image based on this package set can ship.

Two scanners were run against the exact amd64 image:

| scanner | result |
| --- | --- |
| Docker Scout CLI `v1.23.1` | 158 vulnerabilities across 35 packages: 3 critical, 5 high, 12 medium, 113 low, 25 unspecified |
| Trivy `0.63.0`, complete database, no `--ignore-unfixed` | 450 findings: 8 critical, 43 high, 162 medium, 228 low, 9 unknown |
| Trivy `0.63.0`, `--ignore-unfixed` | 0 fixed/eligible findings in that policy view; this does not make the complete scan clean |

The scanners disagree because their databases, package matching, and severity
policies differ. The disagreement is not evidence that the image is safe; the
complete scan has a material CVE surface. Raw reports are retained in
[`docker-scout-1.23.1.sarif.json`](pdf-spike/artefacts/inventory/docker-scout-1.23.1.sarif.json),
[`trivy-0.63.0-all.json`](pdf-spike/artefacts/inventory/trivy-0.63.0-all.json),
and [`trivy-0.63.0-ignore-unfixed.json`](pdf-spike/artefacts/inventory/trivy-0.63.0-ignore-unfixed.json).

## 4. Direct PDF comparison

The direct renderer is a docs-only Node image using `pdf-lib@1.17.1` and
`@pdf-lib/fontkit@1.1.1`. Both package manifests declare MIT. It embeds the
same Noto Sans Regular font used in the LibreOffice candidate; the font file
and its copyright text are retained beside the artefacts:

- [`NotoSans-Regular.ttf`](pdf-spike/artefacts/NotoSans-Regular.ttf), 512,672
  bytes;
- [`NotoSans-copyright.txt`](pdf-spike/artefacts/NotoSans-copyright.txt).

The direct page uses the same approved submission figures and labels. It draws
the content in A4 landscape because the LibreOffice result demonstrated that a
portrait page did not fit the content. It produced one page with:

- complete Vietnamese labels and the exact diacritic probe;
- right-aligned money values with visible `VND`;
- a rendered provenance block;
- no `###` placeholders or missing glyphs.

![Direct renderer output](pdf-spike/artefacts/rendered/direct-demo-page-1.png)

![Side-by-side comparison](pdf-spike/artefacts/comparison.png)

The output is [`direct-demo.pdf`](pdf-spike/artefacts/direct-demo.pdf). The
direct image measurement was:

| image | exact size (`docker image inspect .Size`) |
| --- | ---: |
| `tide-pdf-spike:direct` | 96,537,823 bytes / 96.538 MB / 92.066 MiB |
| `node:22.18.0-bookworm-slim` base used by the direct image | 78,929,283 bytes / 78.929 MB / 75.273 MiB |
| direct image addition over its Node base | 17,608,540 bytes / 17.609 MB / 16.793 MiB |

Against the stripped LibreOffice image, the direct image is 110,657,430 bytes
smaller by the same exact-size measure. The generated PDF difference is also
small in absolute terms: 12,848 bytes for direct versus 9,764 bytes for the
actual LibreOffice demo PDF. The large decision variable is therefore the
runtime image and its maintenance/CVE surface, not PDF byte size.

The direct PDF's pypdf inspection found 39 embedded Type0 resources, generated
from one Noto Sans source font. Poppler's independent `pdffonts` output reports
`sub=no` for that embedded resource, so this is not claimed as a true subset.
The file is self-contained and the source font is one file, but the resource
shape is a detail to watch if the renderer becomes a product component.

## 5. Provenance

The direct renderer made provenance explicit and rendered this block on the
page:

| field | rendered value |
| --- | --- |
| submission code | `00000000-0000-4000-8000-000000000903` |
| version_no | `1` |
| snapshot_id | `00000000-0000-4000-8000-000000000910` |
| approver | `seed-approver` |
| approval timestamp | `2026-01-31T08:00:00.000Z` |

This was straightforward in the direct approach because the renderer received
the metadata as explicit input and had a dedicated provenance panel. The
actual LibreOffice workbook did not contain a provenance block in its printable
layout. Adding one would require changing the workbook/template/export path and
then remeasuring page fit; that was deliberately outside this spike. In other
words, LibreOffice has a good path only after provenance and print layout are
made first-class workbook content, while the direct path makes the requirement
visible in the page renderer immediately.

## Reproduction and evidence

The measurement harness is self-contained under
[`docs/pdf-spike/`](pdf-spike/):

- [`Dockerfile.libreoffice`](pdf-spike/Dockerfile.libreoffice) builds the
  stripped and unstripped comparison images;
- [`Dockerfile.direct`](pdf-spike/Dockerfile.direct) builds the direct
  renderer image;
- [`scripts/generate-demo-xlsx.ts`](pdf-spike/scripts/generate-demo-xlsx.ts)
  creates the measurement input from the demo data;
- [`scripts/prepare-measurement-probe.mjs`](pdf-spike/scripts/prepare-measurement-probe.mjs)
  adds the font/currency probe to a copy only;
- [`scripts/generate-direct-pdf.mjs`](pdf-spike/scripts/generate-direct-pdf.mjs)
  creates the direct comparison page;
- [`scripts/extract-demo-metadata.mjs`](pdf-spike/scripts/extract-demo-metadata.mjs)
  records the source workbook values and approval metadata.

The main commands and observed outcomes were:

```text
pnpm install --frozen-lockfile                         PASS (Node 24 engine warning; repo asks for Node 22.18.0)
pnpm -F @tide/db migrate                               PASS (migrations 0001 through 0015)
pnpm -F @tide/db seed                                  PASS (seed_complete, tenant DEMO)
pnpm -F api publish:demo                               PASS after supplying the required development env
pnpm licence-check                                     PASS (296 production packages; negative fixture red-tested)
docker build ... Dockerfile.libreoffice STRIP=1        PASS
docker build ... Dockerfile.libreoffice STRIP=0        PASS
docker build ... Dockerfile.direct                     PASS
docker Scout cves ... tide-pdf-spike:libreoffice     PASS; report contains 158 findings
docker run ... soffice --convert-to pdf                PASS; actual page inspected and found unreadable
direct renderer container run                          PASS; emitted 12,848-byte PDF and no runtime network use
```

The first bare `publish:demo` attempt failed because the API command requires
`NODE_ENV`, `PORT`, `DATABASE_URL`, Keycloak settings, and storage directories;
the same command was rerun with those values and passed. This is recorded as a
measurement setup correction, not a product change.

Product lint, typecheck, and test suites were not run: the brief explicitly
prohibits product changes and this branch contains only documentation and a
docs-only measurement harness. The repository's `licence-check` was run because
licence evidence is part of the measurement; it passed as shown above.

## Measurements not taken and deviations

- No client-DC image copy or production-like registry measurement was possible
  or required by this spike; the images were measured locally on amd64 Docker.
- No product PDF job, endpoint, dependency, Helm value, API image, UI change,
  or signing implementation was added.
- The direct page is landscape while the actual LibreOffice export is portrait.
  That is an observed layout decision, not a hidden normalization: the
  LibreOffice result did not fit the content on one readable page.
- The LibreOffice candidate is the smallest measured install in this spike,
  not a proof that every Debian package-level reduction has been exhausted.
- OS licence labels are Debian copyright metadata rather than normalized SPDX;
  they are retained for human review and are not asserted as an allowlist pass.

---

## Reviewer's note — the recommendation stands, the main reason does not

*Claude, 2026-08-07, after opening all three PDFs.*

**The `###` and the truncated labels are not LibreOffice's fault, and must not
be recorded as evidence against it.** `libreoffice-probe.pdf`, in this same
directory, renders `Số dư đầu kỳ · số liệu nguồn` and every other label in full,
with every diacritic correct. Given room, the converter is faithful.

The demo failed because **our own xlsx carries no column widths**. Confirmed
against a real exported file:

    !cols: undefined

Column A holds a 28-character Vietnamese label and column B a
`[$VND]#,##0` figure, both in a default-width column. `###` is precisely what a
spreadsheet shows when a number does not fit. The report already says this
("column/layout width, not missing font data") and says it honestly; the
conclusion just has to follow it.

**Which leaves a better reason for the same recommendation.** LibreOffice's
entire value proposition is inheriting the workbook's layout for free — and
there is no layout to inherit. Our workbook has no column widths, no print
area, no page setup. To get a good PDF through the converter we would first
have to build presentation into a format we do not control, and then ship a
207.2 MB image with 450 Trivy findings to render it. Direct rendering at
96.5 MB, laying out what it prints, is the shorter path to the same page.

The measurements that do carry the decision are the ones untouched by the
workbook defect: **96.5 MB vs 207.2 MB**, and **450 findings vs the direct
image's**. Those stand.

**And the workbook defect is a live one, not a spike artefact.** The xlsx export
merged in round 21 sets no column widths, so a unit opening it in Excel sees
`###` where every figure should be, and truncated labels. Nothing catches it:
the delivery test asserts `PK` magic and a byte count, and the integration
fixtures read cell *values* through SheetJS, which returns the underlying number
no matter how narrow the column is. Both assert something weaker than the
property that matters — the fifth time this project has made that mistake.
That fix comes before any PDF work.
