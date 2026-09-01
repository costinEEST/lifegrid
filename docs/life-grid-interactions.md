# Interactive life grid and build version

This document describes the interactive Life view, localized calendar labels, encrypted journal-entry reading, deployed commit display, and every implementation and validation command executed for this feature.

## Table of contents

- [Behavior](#behavior)
- [Grid geometry and hit-testing](#grid-geometry-and-hit-testing)
- [Journal entry indicators](#journal-entry-indicators)
- [Localized date tooltip](#localized-date-tooltip)
- [Read-only entry dialog](#read-only-entry-dialog)
- [Keyboard and touch behavior](#keyboard-and-touch-behavior)
- [Build version](#build-version)
- [Service-worker cache version](#service-worker-cache-version)
- [Privacy boundary](#privacy-boundary)
- [Implementation steps](#implementation-steps)
- [Commands executed](#commands-executed)
- [Automated validation](#automated-validation)
- [Browser acceptance checklist](#browser-acceptance-checklist)

## Behavior

The Life view remains a single high-performance canvas containing one cell per calendar day. It now provides:

- a distinct journal color for dates with a locally available encrypted entry;
- a localized date tooltip on pointer hover, tap, or keyboard focus;
- a read-only dialog when a journal-marked day is selected;
- keyboard navigation across all cells;
- a visible short Git commit identifying the loaded application build.

Historical entries remain read-only. Selecting today can expose **Edit today**, which closes the dialog and returns to the existing Today editor.

## Grid geometry and hit-testing

[`js/calendar.js`](../js/calendar.js) separates geometry from drawing. `buildLifeGridGeometry` calculates the row and column count, cell size, gaps, centered offsets, total days, and current-day index in CSS pixels. The same geometry drives rendering and interaction, preventing a mismatch between the visible square and the selected date.

`dayIndexAtPoint` rejects coordinates outside the grid, unused cells in the final row, and the visual gaps between squares. `dateForDayIndex` adds the selected index to the stored ISO birth date using UTC calendar arithmetic.

## Journal entry indicators

The application reads only IndexedDB entry metadata to build a set of dates with non-deleted encrypted entries. It does not decrypt every journal entry while drawing the grid. The small date set is converted to numeric day indexes once per redraw, avoiding tens of thousands of date allocations inside the canvas loop. Journal dates use the `--journal` color, today keeps the existing `--accent` color, and the legend explains both states.

The date set is refreshed after unlock, remote synchronization changes, and local saves. Consequently, the Life view reflects entries restored from D1 as well as entries created on the current browser.

## Localized date tooltip

The tooltip is an HTML element positioned over the canvas. This keeps text sharp and allows the same presentation to work for pointer and keyboard interaction.

`formatCalendarDate` uses `Intl.DateTimeFormat` with `navigator.languages` by default. For a Romanian browser, `2026-09-01` is displayed as:

```text
Marți, 01 septembrie 2026
```

The stored value is already a civil `YYYY-MM-DD` date. It is formatted with `timeZone: "UTC"` so conversion to an instant cannot shift it into an adjacent day. The selected LifeGrid timezone still determines which civil date is today and which cell receives the current-day state.

## Read-only entry dialog

Selecting a journal-marked date loads and decrypts only that entry with the active non-extractable key. The plaintext is assigned with `textContent`, preserves line breaks, and is never inserted as HTML. The native `<dialog>` supplies modal focus and Escape-key behavior.

Days without an entry show their date in the tooltip but do not open an empty dialog. Locking LifeGrid closes the dialog, clears the entry-date set, removes the tooltip, and discards the in-memory encryption key.

## Keyboard and touch behavior

The canvas is focusable. Keyboard controls are:

| Key | Result |
| --- | --- |
| Left / Right | Previous or next day |
| Up / Down | Previous or next visual row |
| Home / End | First or final configured day |
| Enter / Space | Open the selected journal entry |

Focus begins on today, or on the final configured day if today is beyond the selected lifespan. Touch selection follows the same pointer hit-testing as mouse clicks.

## Build version

[`scripts/build.mjs`](../scripts/build.mjs) generates `dist/js/build-info.js`. The GitHub workflow passes the immutable full commit through:

```yaml
env:
  LIFEGRID_BUILD_SHA: ${{ github.sha }}
```

The UI shows the first seven characters, for example `Version a35331b`, and links production builds to the corresponding GitHub commit. The full hash remains in generated build metadata. A commit hash is a public identifier, not a secret.

Local builds fall back to `git rev-parse HEAD`. If the worktree has changes, the label adds `-dirty`, making it clear that the running UI does not exactly match the committed revision.

## Service-worker cache version

The source service worker contains a build placeholder. The build replaces it with the commit-derived version. Production builds of the same commit therefore use a stable cache name, while local builds receive a unique suffix so repeated development builds cannot remain stuck on stale assets.

`/js/build-info.js` is part of the app shell. The version displayed in the UI therefore describes the frontend assets that are actually loaded, including offline sessions.

## Privacy boundary

- The canvas receives only a set of dates with entries, not journal plaintext.
- Plaintext is decrypted only after the user selects an existing entry.
- No additional Worker endpoint or D1 column is required.
- Build metadata contains only a public Git commit and repository URL.
- Tooltip and dialog content are never sent to analytics or logs.

## Implementation steps

1. Inspected the existing canvas renderer, date helpers, encrypted storage, UI, service worker, build script, workflow, tests, and documentation.
2. Extracted reusable grid geometry, date/index conversion, cell hit-testing, and cell-center calculation.
3. Added efficient journal-date coloring from encrypted IndexedDB metadata.
4. Added localized HTML tooltip behavior for mouse, touch, and keyboard focus.
5. Added an on-demand decrypted read-only dialog for existing entries.
6. Added keyboard navigation and a visible selected-cell outline.
7. Added pure build-metadata generation and injected the Git commit during static builds.
8. Made the service-worker cache build-specific and precached the generated metadata module.
9. Passed `github.sha` to both GitHub Actions build steps.
10. Added unit tests for grid hit-testing, date conversion, Romanian formatting, and production/local build versions.
11. Reduced the mobile inter-cell gap so a 90-year grid retains positive, hit-testable cell dimensions at narrow viewport sizes.
12. Converted journal dates to indexes before drawing to keep canvas redraws proportional to the entry count plus the existing cell loop.
13. Updated the README, synchronization guide, and GitHub Actions guide.

## Commands executed

```sh
rg -n "canvas|Life|grid|journal|entry|timezone|Intl|tooltip|hover|version|commit|BUILD|navigation|route" js worker scripts index.html css package.json wrangler.jsonc .github/workflows/deploy.yml --glob '!dist/**'
sed -n '1,260p' js/life.js
sed -n '1,240p' scripts/build.mjs
sed -n '1,180p' package.json
sed -n '1,380p' js/app.js
sed -n '1,180p' js/secure-store.js
sed -n '1,190p' index.html
sed -n '1,180p' css/app.css
rg --files tests
sed -n '1,190p' js/calendar.js
sed -n '1,130p' js/dates.js
sed -n '1,100p' js/db.js
sed -n '1,120p' sw.js
npm test
npm run build
rg -n "BUILD_INFO|shortCommit|CACHE_NAME|build-version|life-tooltip|entry-dialog" dist/js/build-info.js dist/sw.js dist/index.html dist/css/app.css
git diff --check
rg -n "lifegrid-v[0-9]|CACHE_NAME|cache|version|commit|build" README.md docs/*.md
sed -n '20,60p' README.md
sed -n '25,55p' docs/cloudflare-access.md
sed -n '145,175p' docs/cloudflare-access.md
sed -n '288,308p' docs/cloudflare-access.md
sed -n '35,60p' docs/cloudflare-setup.md
sed -n '108,122p' docs/cloudflare-setup.md
sed -n '195,210p' docs/cloudflare-setup.md
sed -n '180,200p' docs/worker-api.md
for file in js/*.js worker/*.js scripts/*.mjs tests/*.mjs sw.js; do node --check "$file" || exit 1; done
LIFEGRID_BUILD_SHA=a35331b9fb6a52a5268fccf40b107b5d0592dbd2 npm run build
rg -n 'a35331b|lifegrid-a35331b' dist/js/build-info.js dist/sw.js
npm run deploy:dry-run
ruby -e 'require "yaml"; YAML.load_file(".github/workflows/deploy.yml"); puts "Workflow YAML parsed"'
npm run dev
curl --fail --silent http://localhost:8787/ | rg 'build-version|life-tooltip|entry-dialog'
curl --fail --silent http://localhost:8787/js/build-info.js
curl --fail --silent http://localhost:8787/sw.js | sed -n '1,18p'
```

The inspection attempted to read `js/life.js`, but that file does not exist; the command intentionally tolerated the missing optional path and continued. The Life renderer is [`js/calendar.js`](../js/calendar.js). No file or external resource was changed by the failed read.

## Automated validation

Recorded intermediate result on 2026-09-01:

- all 30 automated tests passed with zero failures;
- the Romanian formatter returned `Marți, 01 septembrie 2026`;
- hit-testing selected cell centers and rejected gaps and out-of-grid points;
- production metadata used a stable seven-character workflow commit;
- local dirty metadata used the `-dirty` suffix and a unique cache version;
- the static build generated `dist/js/build-info.js`;
- the built service worker replaced its cache placeholder;
- `git diff --check` reported no whitespace errors.

Recorded full validation on 2026-09-01: syntax checks passed, all 31 tests passed after the mobile regression was added, the SHA-injected build produced `Version a35331b` and cache `lifegrid-a35331b`, Wrangler `4.127.1` read 17 assets and reported all four expected bindings in dry-run mode, the workflow parsed as YAML, and no deployment occurred. Wrangler could not write its optional debug log outside the restricted workspace, but the dry-run itself completed and exited normally.

The first `npm run dev` attempt built the assets but the restricted sandbox denied Wrangler permission to bind `localhost:8787`; no server started and no external resource changed. After explicit local-server permission was granted, Wrangler started with local D1 and served `/`, `/js/build-info.js`, and `/sw.js` with `200 OK`. The responses contained the new UI elements, `a35331b-dirty` metadata, and a matching unique local cache. The server was then stopped normally.

## Browser acceptance checklist

Run `npm run dev`, unlock the existing local profile, and verify:

1. the top bar displays a short version ending in `-dirty` for the uncommitted local build;
2. Life view shows journal days in the journal color;
3. hovering different squares displays their localized dates;
4. `2026-09-01` appears as `Marți, 01 septembrie 2026` when Romanian is the preferred browser language;
5. hovering a journal day adds the journal-entry label;
6. clicking or tapping a journal day opens the correct decrypted text;
7. a historical entry has no edit control;
8. today's entry provides **Edit today** and returns to the Today view;
9. arrow keys move the visible selection and Enter opens a selected journal entry;
10. locking the application closes any entry dialog and removes decrypted content;
11. refreshing installs the newly generated service-worker cache without retaining the previous UI;
12. after deployment, the seven-character UI version matches the beginning of the deployed Git commit.

Browser acceptance result on 2026-09-01: passed. The user confirmed that the
implementation works correctly in the browser, covering the local interaction
checks above. The final production-only check—matching the version shown in the
UI with the commit deployed by GitHub Actions—remains to be performed after the
commit containing this feature is deployed.
