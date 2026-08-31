# Poster PDF generation

LifeGrid generates its poster as a single-page vector SVG containing one square for every day in the configured lifespan. This document describes the layout, printing workflow, original PDF defect, and implementation validation.

## Table of contents

- [Poster model](#poster-model)
- [PDF workflow](#pdf-workflow)
- [Resolved blank-PDF defect](#resolved-blank-pdf-defect)
- [Implementation steps](#implementation-steps)
- [Commands executed](#commands-executed)

## Poster model

The poster lays every real day into a continuous grid whose column count is selected to maximize square size inside the printable B0 area. For a 90-year lifespan, the resulting layout is normally 239 columns by 138 rows with squares approximately `4.7 mm` wide. This is substantially easier to mark with a pen or pencil than the original `2.8 mm` year-per-row layout.

Days remain chronological from left to right and then continue on the next row. Leap days are ordinary real cells in that sequence, so there are no protruding 366th-day cells at the right edge. A thin orange outline identifies the first day of each life year without consuming an extra cell.

The SVG groups squares into explicit vector paths:

- dark ink for elapsed days;
- orange for the current day;
- light gray for future days.
- an orange outline for the first day of a life year.

Colors are SVG fill attributes rather than CSS backgrounds, so browsers include them without enabling **Background graphics**. The SVG uses a `1414 × 1000` view box matching the B0 landscape aspect ratio and scales without rasterization.

## PDF workflow

1. Unlock LifeGrid and confirm the saved date of birth and lifespan.
2. Open **Poster**.
3. Select **Print poster**.
4. Choose **Save to PDF** in the system print dialog.
5. Select B0 paper and landscape orientation if the browser does not honor the CSS page size automatically.
6. Disable browser headers and footers.
7. Save and confirm that the preview contains the title, day grid, summary, and legend on one page.

The SVG remains visible when printed to a smaller page for testing, but B0 landscape is required for the intended physical output.

## Resolved blank-PDF defect

The original preview used a decorative `radial-gradient` background. Browsers commonly omit background graphics during printing, so the PDF contained only the small generated title. The fixed element also combined `width: 100%`, `height: 100%`, and padding, which overflowed the print box and produced a second blank page. The saved diagnostic PDF was Letter-sized portrait rather than B0 landscape.

The repair replaces the background with an explicit SVG, removes print padding and overflow, and fixes the print surface to one page. It also changes the poster from a decorative approximation into the actual configured life grid.

### Landscape alignment correction

The first vector PDF exposed a Firefox/macOS print-orientation mismatch: its page tree contained B0 landscape dimensions, while the page media box was reported in portrait order. The SVG coordinates themselves retained equal left and right margins, but the rotated print box made the right edge appear displaced and clipped.

The print stylesheet now requests the named `B0 landscape` size instead of supplying the dimensions manually. Both the preview and print surface center the SVG using `object-fit: contain`, while the SVG explicitly uses `preserveAspectRatio="xMidYMid meet"`. This keeps the complete poster visible and centered even when a print dialog substitutes another paper size or orientation.

## Implementation steps

1. Inspected the diagnostic PDF metadata and rendered its first page for visual confirmation.
2. Traced poster markup, print CSS, routing, and life-grid calculations.
3. Added a pure poster-grid model with leap-year-aware life rows.
4. Rendered the model as three compact SVG paths.
5. Replaced the CSS background preview with the vector poster.
6. Updated print rules for a zero-margin, single-page B0 landscape surface.
7. Added the poster module to the offline app shell and advanced its cache version.
8. Added automated coverage for square counts, leap days, current-day state, and completed lifespans.
9. Corrected cross-browser landscape fitting after inspecting the first vector PDF's rotated media box.
10. Reorganized the poster into an aspect-ratio-optimized continuous grid so B0 squares are large enough for practical manual marking.

## Commands executed

```sh
rg --files | rg '(^|/)(LifeGrid\.pdf|.*\.css$|.*\.html$|.*\.js$)'
file LifeGrid.pdf
pdfinfo LifeGrid.pdf
pdftotext LifeGrid.pdf -
rg -n "@media print|print|poster|canvas|display: none|visibility|beforeprint|afterprint" index.html css js sw.js
sed -n '80,140p' index.html
sed -n '70,135p' css/app.css
sed -n '1,140p' js/app.js
sips -s format png LifeGrid.pdf --out /tmp/lifegrid-pdf.png
sed -n '1,260p' js/calendar.js
sed -n '1,380p' js/app.js
sed -n '1,180p' css/app.css
cat package.json
rg -n "calendar|poster|drawLifeGrid" tests docs README.md
git status --short
npm test
npm run build
for file in js/*.js worker/*.js scripts/*.mjs tests/*.mjs sw.js; do node --check "$file" || exit 1; done
git diff --check
sed -n '1,220p' sw.js
sed -n '1,220p' scripts/build.mjs
npx --yes wrangler@latest deploy --dry-run
ps -ax -o pid=,command= | rg 'wrangler.*deploy --dry-run|npm exec wrangler'
test -x node_modules/.bin/wrangler && node_modules/.bin/wrangler deploy --dry-run
strings LifeGrid.pdf | rg -m 5 'MediaBox|CropBox|/Rotate'
node --input-type=module -e 'import {buildPosterGrid} from "./js/poster.js"; /* inspect generated path bounds */'
```

Recorded diagnosis on 2026-08-31: `LifeGrid.pdf` was a two-page PDF. Its rendered first page contained only the title; the gradient grid was absent. The source inspection confirmed that the grid was a print-optional CSS background and that the fixed print box could overflow because of padding.

Recorded implementation validation on 2026-08-31: all 25 automated tests passed, including the three new poster-model tests; the static build completed; every JavaScript file passed `node --check`; and `git diff --check` reported no whitespace errors. The final visual acceptance step is to reload the updated application, generate a new PDF, and confirm the vector grid appears on one page.

The practical-layout revision retained all 25 passing tests. Its 90-year fixture produces 239 columns, 138 rows, 90 anniversary outlines, and a calculated B0 square size of at least `4.5 mm`.

The additional Wrangler dry-run attempt produced no output before the restricted execution window ended. Process inspection was denied by the sandbox, and no project-local Wrangler executable was installed. These checks made no production change; the successful build and test results above remain the validation for this local implementation.
