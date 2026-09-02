# Browser synchronization

This document describes the offline-first IndexedDB-to-D1 synchronization layer and records every implementation and validation command executed for it.

## Table of contents

- [Scope](#scope)
- [Data flow](#data-flow)
- [IndexedDB version 3](#indexeddb-version-3)
- [Key configuration bootstrap](#key-configuration-bootstrap)
- [Upload and download order](#upload-and-download-order)
- [Editor drafts and day rollover](#editor-drafts-and-day-rollover)
- [Conflict behavior](#conflict-behavior)
- [Connectivity and interface states](#connectivity-and-interface-states)
- [Implementation steps](#implementation-steps)
- [Commands executed](#commands-executed)
- [Browser acceptance checklist](#browser-acceptance-checklist)
- [Production boundary](#production-boundary)

## Scope

The browser now synchronizes encrypted profile and journal records with the authenticated Worker API while retaining IndexedDB as the immediate source of truth. A local save never waits for the network. Synchronization is attempted afterwards and resumes when the browser reports that connectivity has returned.

No plaintext, password, or derived AES key is sent to the Worker. The synchronization layer handles only already-encrypted payloads, public key-derivation configuration, and metadata.

## Data flow

```text
User save
   ↓
Encrypt in browser
   ↓
IndexedDB record + persistent queue item
   ↓
Worker API with expected server revision
   ↓
D1 encrypted row + monotonic change cursor
   ↓
Other browser pulls metadata, then encrypted record
```

The local record is committed before a network request starts. Closing the page or losing connectivity therefore does not discard an accepted save.

## IndexedDB version 3

IndexedDB schema version `3` adds the `sync` object store. It holds:

- one coalesced queue item for the profile;
- one coalesced queue item per journal date;
- the last processed D1 change cursor;
- key-configuration synchronization state;
- persistent conflict state and the remote revision involved.

Using one queue key per entity naturally coalesces repeated offline edits. The encrypted entity record remains in its existing store, so the queue contains no duplicate ciphertext.

Synced records retain both `revision` and `serverUpdatedAt`. The latter distinguishes a real server revision from legacy local records that used revision `1` before synchronization existed.

## Key configuration bootstrap

On a browser with no local key configuration, LifeGrid requests `GET /api/key-config` before choosing the setup or unlock screen:

- `200`: save the public configuration locally and show unlock;
- `404`: show first-use password setup;
- offline or unavailable API: preserve offline-first setup behavior and report the unavailable sync state.

After setup or unlock, the local and server configurations are compared exactly. A missing remote configuration is created once. A different existing configuration becomes a persistent conflict; it is never silently replaced.

## Upload and download order

Each synchronization pass:

1. verifies or creates the public key configuration;
2. seeds queue items for older unsynchronized encrypted records;
3. uploads pending profile and entry changes;
4. uses `expectedRevision: null` only when no server revision has ever been confirmed;
5. updates local server revision metadata after a successful write;
6. downloads `/api/changes` in pages of 50;
7. fetches the current encrypted entity for each newer change;
8. saves the cursor after each completed page;
9. refreshes decrypted UI values only while the application remains unlocked.

Concurrent synchronization calls share one active promise, preventing duplicate upload loops.

## Editor drafts and day rollover

The Today editor distinguishes an in-memory draft from a saved encrypted entry. Typing marks the editor as **Unsaved changes**, but does not write the draft to IndexedDB or enqueue it for D1. **Save today** remains the normal persistence boundary. After an explicit save, the text stays visible and can be edited again; further typing creates a new unsaved draft.

Same-day refreshes caused by tab visibility, settings refresh, or synchronization do not replace an unsaved draft with the last IndexedDB value. A saved, clean editor may still reload remote or local changes normally.

When the configured timezone advances to a new calendar day while LifeGrid is open and unlocked, a modified previous-day draft is encrypted under its original date and timezone, saved locally, and queued for synchronization before the new day is loaded. The editor is briefly disabled during that local write so no late keystroke can be lost between snapshot and rollover. The new textarea is empty unless that date already has an entry. If the automatic local write fails, LifeGrid keeps the previous text visible and retries the rollover instead of clearing it.

This rollover guarantee applies only while the application remains open and unlocked. Closing or reloading the page, or allowing the 15-minute security lock to discard the in-memory key, cannot preserve a draft that was never explicitly saved. This is intentional: ordinary drafts are not silently persisted during the day. Press **Save today** before closing the page or leaving it inactive.

## Conflict behavior

A Worker `409` marks the queue item and local entity as `conflict`, and the local encrypted record is preserved. Later synchronization passes may read the remote encrypted payload to distinguish an already-completed identical upload from a genuine conflict, but never overwrite a different payload automatically.

A remote change newer than a locally queued edit produces the same persistent conflict instead of overwriting local data. Automated conflict resolution is intentionally absent because the Worker cannot merge encrypted plaintext. A later UI can offer explicit keep-local, keep-remote, or decrypted manual merge choices.

Retries are idempotent. If a write reached D1 but the browser did not persist its successful response, the next conditional request can receive `409`. LifeGrid then reads the remote encrypted entity and compares its authenticated payload with the queued payload. Identical ciphertext, IV, encryption version, and deletion state prove that the intended write is already stored, so the local revision is repaired and the false conflict is removed. Different encrypted payloads remain unresolved conflicts.

## Connectivity and interface states

The sidebar status supports:

- `Saved offline`;
- `Syncing…`;
- `Synced`;
- conflict count;
- `Sync unavailable`.

The status dot changes color and animates during synchronization. Saving profile or journal data triggers a pass without delaying the local success message. The browser `online` event triggers another pass; the `offline` event immediately changes the status.

The service worker does not intercept or cache `/api/*` responses. Static assets include `api.js`, `sync.js`, and generated build metadata. The initial synchronization implementation used the fixed `lifegrid-v4` cache; current builds replace a service-worker placeholder with a commit-derived cache version. Local dirty builds also receive a unique suffix, preventing stale development assets.

## Implementation steps

1. Inspect the current application, IndexedDB helpers, UI, service worker, build script, package commands, and Git state.
2. Upgrade IndexedDB to version 3 and add persistent synchronization records.
3. Preserve confirmed server revisions across subsequent encrypted local saves.
4. Add a dependency-free same-origin API client with structured errors.
5. Add key bootstrap, coalesced queue, conditional uploads, cursor downloads, and persistent conflicts.
6. Connect profile and journal saves to the queue.
7. Trigger synchronization after unlock, save, and restored connectivity.
8. Add accessible interface states and prevent API caching by the service worker.
9. Add automated API-client tests.
10. Remove only the inert API fixtures created by the preceding local Worker test.
11. Run syntax, test, build, dry-run, and whitespace validation.
12. Diagnose and repair the browser-observed duplicate-request false conflict by making upload acknowledgement idempotent.
13. Track the editor date, timezone, and dirty state so same-day refreshes preserve unsaved text.
14. Save a modified previous day before loading the next calendar day.
15. Serialize concurrent day refreshes and add regression tests for all refresh decisions.

## Commands executed

### 1. Inspect the existing browser application

```sh
sed -n '1,420p' js/app.js
sed -n '1,360p' js/db.js
sed -n '1,280p' index.html
sed -n '1,360p' css/app.css
sed -n '1,240p' sw.js
sed -n '1,240p' scripts/build.mjs
sed -n '1,220p' package.json
git status --short
```

Result: confirmed IndexedDB version 2, encrypted local saves marked `pending`, no browser API client, and no persistent synchronization queue.

### 2. Run the first syntax, test, build, and whitespace pass

```sh
for file in js/*.js worker/*.js scripts/*.mjs tests/*.mjs sw.js; do
  node --check "$file" || exit 1
done
npm test
npm run build
git diff --check
```

Recorded result on 2026-08-30: JavaScript syntax passed, all 15 tests passed, the static build completed, and the whitespace check passed.

### 3. Remove earlier local API fixtures

```sh
npx --yes wrangler@latest d1 execute DB --local \
  --command="DELETE FROM sync_changes; DELETE FROM journal_entries; DELETE FROM encrypted_profile; DELETE FROM key_config;"
npx --yes wrangler@latest d1 execute DB --local \
  --command="SELECT (SELECT COUNT(*) FROM key_config) AS key_configs, (SELECT COUNT(*) FROM encrypted_profile) AS profiles, (SELECT COUNT(*) FROM journal_entries) AS entries, (SELECT COUNT(*) FROM sync_changes) AS changes;"
```

Recorded result on 2026-08-30: Wrangler `4.127.1` explicitly selected the local D1 resource, executed all four deletions, and reported zero rows in all four application tables. The schema, migration history, browser IndexedDB, and production database were not changed.

### 4. Run final automated validation

```sh
for file in js/*.js worker/*.js scripts/*.mjs tests/*.mjs sw.js; do
  node --check "$file" || exit 1
done
npm test
npm run build
npx --yes wrangler@latest deploy --dry-run
git diff --check
git status --short
```

Recorded result on 2026-08-30:

- syntax checks passed for all browser, Worker, service-worker, script, and test modules;
- all 17 automated tests passed with zero failures after the idempotency regression tests were added;
- the static build completed and included 15 assets;
- Wrangler `4.127.1` reported `DB` and `ASSETS`, then exited in dry-run mode without uploading;
- the whitespace check passed;
- Git listed only the intended synchronization, UI, service-worker, test, and documentation changes.

### 5. Validate draft preservation and day rollover

```sh
sed -n '1,180p' js/secure-store.js
sed -n '1,130p' js/db.js
sed -n '1,130p' js/dates.js
sed -n '1,280p' tests/calendar.test.mjs
sed -n '1,280p' docs/browser-sync.md
sed -n '1,240p' docs/life-grid-interactions.md
git status -sb
for file in js/*.js worker/*.js scripts/*.mjs tests/*.mjs sw.js; do
  node --check "$file" || exit 1
done
npm test
npm run build
rg -n "editor-state|save-and-load|Previous day saved automatically" dist js tests
npm run deploy:dry-run
git diff --check
git status --short
```

Recorded result on 2026-09-02: syntax validation passed, all 35 automated tests passed, the static build included `editor-state.js`, the generated service worker precached the module, and the whitespace check passed. Wrangler `4.127.1` read 18 assets, reported the expected `DB`, `ASSETS`, `TEAM_DOMAIN`, and `POLICY_AUD` bindings, and exited in dry-run mode without deploying. The restricted environment prevented Wrangler from writing its optional debug log under the macOS user preferences directory, but did not prevent the dry-run from completing. The four new regression tests cover preserving a same-day draft, reloading a clean same-day editor, saving a dirty previous day before rollover, and loading a new day without an unnecessary save.

## Browser acceptance checklist

Run `npm run dev`, then test with the existing browser profile:

1. unlock with the existing encryption password;
2. confirm the previous date of birth and today's journal remain available;
3. confirm the status moves from `Syncing…` to `Synced`;
4. save profile settings and confirm local success appears immediately;
5. save today's entry and confirm it synchronizes;
6. enable browser offline mode, edit and save again, and confirm `Saved offline`;
7. reload while offline, unlock, and confirm the local edit remains;
8. restore connectivity and confirm automatic synchronization;
9. reload online and confirm the same decrypted values remain;
10. inspect the console for uncaught errors;
11. inspect local D1 and confirm it contains ciphertext but no journal text or birth date;
12. confirm no `/api/*` response was served from the service-worker cache.
13. type without saving, switch to another browser tab and back, and confirm the draft remains unchanged;
14. save, continue editing, switch tabs, and confirm the newer unsaved edit remains visible;
15. for rollover testing, temporarily select a timezone about to cross midnight, leave LifeGrid open and unlocked, and confirm the previous draft is saved before the new editor is loaded.

This checklist requires a real browser; Node.js tests alone do not mark it complete. The recorded browser result appears below.

### 2026-08-30: idempotent upload acknowledgement regression

After clearing earlier local test metadata and unlocking, the UI reported two conflicts. Read-only inspection showed that D1 had successfully created the encrypted profile and journal entry at revision `1`, while IndexedDB retained queued local records without a confirmed server revision. A repeated create therefore received `409` even though the remote encrypted payload was identical.

The synchronization layer now reconciles both pending and conflicted queue items by fetching the remote entity after `409`. It marks the item synced only when the encrypted payload and operation are identical; otherwise it preserves the conflict. This repair requires no deletion or plaintext comparison.

An initial refresh still executed the pre-repair client from the existing `lifegrid-v3` app-shell cache: the console showed the two expected `PUT 409` responses without the subsequent reconciliation `GET` requests. The service-worker cache was therefore advanced to `lifegrid-v4`. Wrangler must be restarted after rebuilding so the browser can install the updated assets and service worker.

Validation after the repair:

```sh
for file in js/*.js worker/*.js scripts/*.mjs tests/*.mjs sw.js; do
  node --check "$file" || exit 1
done
npm test
npm run build
git diff --check
git status --short
```

Recorded result: all syntax checks and all 17 tests passed, the build completed, and the repository checks reported only the intended regression fix, tests, and documentation changes.

### 2026-08-31: local recovery and browser acceptance

Read-only D1 inspection used during conflict diagnosis:

```sh
npx --yes wrangler@latest d1 execute DB --local \
  --command="SELECT 'key_config' AS entity, COUNT(*) AS rows_count FROM key_config UNION ALL SELECT 'profile', COUNT(*) FROM encrypted_profile UNION ALL SELECT 'entries', COUNT(*) FROM journal_entries UNION ALL SELECT 'changes', COUNT(*) FROM sync_changes; SELECT id, revision, updated_at FROM encrypted_profile; SELECT entry_date, revision, updated_at, deleted_at FROM journal_entries ORDER BY entry_date;"
```

The query confirmed that encrypted profile and entry uploads had reached local D1 at revision `1`. Browser-side inspection then showed newer local encrypted payloads without confirmed server timestamps. Because this was a new local-only test database with no second device, the user explicitly approved removing the stale remote test copies:

```sh
npx --yes wrangler@latest d1 execute DB --local \
  --command="DELETE FROM sync_changes; DELETE FROM journal_entries; DELETE FROM encrypted_profile; DELETE FROM key_config;"
npx --yes wrangler@latest d1 execute DB --local \
  --command="SELECT (SELECT COUNT(*) FROM key_config) AS key_configs, (SELECT COUNT(*) FROM encrypted_profile) AS profiles, (SELECT COUNT(*) FROM journal_entries) AS entries, (SELECT COUNT(*) FROM sync_changes) AS changes;"
```

Wrangler explicitly reported the local resource and the verification query returned zero for all four tables. The user cleared only the IndexedDB `sync` object store, reloaded, unlocked, and retained the encrypted profile and journal stores. LifeGrid recreated the key configuration and uploaded the current local records. Expected idempotency `409` responses were reconciled, and the sidebar reached the green `Synced` state.

The user subsequently completed the online/offline browser flow successfully: local saves remained available offline, reload preserved IndexedDB data, restored connectivity resumed synchronization, and the interface returned to `Synced`. The manual browser acceptance checklist is therefore recorded as passed on 2026-08-31. Firefox's missing `favicon.ico` response and early-layout warning were cosmetic; no application failure was observed.

## Production boundary

No remote D1 migration or Worker deployment occurred during the initial synchronization implementation stage. The production migrations and Worker deployment were completed subsequently, and Cloudflare Access now protects production with an exact-email allow policy. The local Wrangler Access identity remains a development-only simulation.
