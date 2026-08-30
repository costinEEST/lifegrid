# Browser synchronization

This document describes the offline-first IndexedDB-to-D1 synchronization layer and records every implementation and validation command executed for it.

## Table of contents

- [Scope](#scope)
- [Data flow](#data-flow)
- [IndexedDB version 3](#indexeddb-version-3)
- [Key configuration bootstrap](#key-configuration-bootstrap)
- [Upload and download order](#upload-and-download-order)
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

## Conflict behavior

A Worker `409` marks the queue item and local entity as `conflict`. The item is excluded from automatic retries, and the local encrypted record is preserved.

A remote change newer than a locally queued edit produces the same persistent conflict instead of overwriting local data. Automated conflict resolution is intentionally absent because the Worker cannot merge encrypted plaintext. A later UI can offer explicit keep-local, keep-remote, or decrypted manual merge choices.

## Connectivity and interface states

The sidebar status supports:

- `Saved offline`;
- `Syncing…`;
- `Synced`;
- conflict count;
- `Sync unavailable`.

The status dot changes color and animates during synchronization. Saving profile or journal data triggers a pass without delaying the local success message. The browser `online` event triggers another pass; the `offline` event immediately changes the status.

The service worker does not intercept or cache `/api/*` responses. Static assets use the new `lifegrid-v3` cache and include `api.js` and `sync.js`.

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
- all 15 automated tests passed with zero failures;
- the static build completed and included 15 assets;
- Wrangler `4.127.1` reported `DB` and `ASSETS`, then exited in dry-run mode without uploading;
- the whitespace check passed;
- Git listed only the intended synchronization, UI, service-worker, test, and documentation changes.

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

This checklist requires a real browser and is not marked complete by Node.js tests.

## Production boundary

No remote D1 migration and no Worker deployment is performed by this implementation. The local Wrangler Access identity is only a development simulation. Production remains unchanged until remote migration, deployment, and the Cloudflare Access allow policy are explicitly approved.
