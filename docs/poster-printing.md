# Poster PDF generation

LifeGrid generates its poster as a single-page vector SVG containing one square for every day in the configured lifespan. This document describes the layout, printing workflow, original PDF defect, and implementation validation.

## Table of contents

- [Poster model](#poster-model)
- [PDF workflow](#pdf-workflow)
- [Resolved blank-PDF defect](#resolved-blank-pdf-defect)
- [Implementation steps](#implementation-steps)
- [Commands executed](#commands-executed)

## Poster model

The poster uses 366 columns and one row for each configured life year. Each row contains 365 or 366 squares according to the exact interval between consecutive birth-date anniversaries. This preserves leap days without inventing a day for shorter years.

The SVG groups squares into explicit vector paths:

- dark ink for elapsed days;
- orange for the current day;
- light gray for future days.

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

## Implementation steps

1. Inspected the diagnostic PDF metadata and rendered its first page for visual confirmation.
2. Traced poster markup, print CSS, routing, and life-grid calculations.
3. Added a pure poster-grid model with leap-year-aware life rows.
4. Rendered the model as three compact SVG paths.
5. Replaced the CSS background preview with the vector poster.
6. Updated print rules for a zero-margin, single-page B0 landscape surface.
7. Added the poster module to the offline app shell and advanced its cache version.
8. Added automated coverage for square counts, leap days, current-day state, and completed lifespans.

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
```

Recorded diagnosis on 2026-08-31: `LifeGrid.pdf` was a two-page PDF. Its rendered first page contained only the title; the gradient grid was absent. The source inspection confirmed that the grid was a print-optional CSS background and that the fixed print box could overflow because of padding.

Recorded implementation validation on 2026-08-31: all 25 automated tests passed, including the three new poster-model tests; the static build completed; every JavaScript file passed `node --check`; and `git diff --check` reported no whitespace errors. The final visual acceptance step is to reload the updated application, generate a new PDF, and confirm the vector grid appears on one page.

The additional Wrangler dry-run attempt produced no output before the restricted execution window ended. Process inspection was denied by the sandbox, and no project-local Wrangler executable was installed. These checks made no production change; the successful build and test results above remain the validation for this local implementation.
