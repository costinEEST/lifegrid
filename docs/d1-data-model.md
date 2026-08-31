# D1 data model and migration log

This document describes the LifeGrid D1 schema, its privacy and synchronization rules, and every command used while creating and validating the migration.

## Table of contents

- [Scope](#scope)
- [Privacy boundary](#privacy-boundary)
- [Tables](#tables)
  - [encrypted_profile](#encrypted_profile)
  - [journal_entries](#journal_entries)
  - [sync_changes](#sync_changes)
  - [key_config](#key_config)
- [Revision and conflict rules](#revision-and-conflict-rules)
- [Deletion model](#deletion-model)
- [Migration workflow](#migration-workflow)
- [Commands executed](#commands-executed)
- [Production procedure](#production-procedure)

## Scope

Migration [`0001_initial_schema.sql`](../migrations/0001_initial_schema.sql) creates the initial server-side model needed for encrypted profile and journal synchronization.

The migration is developed and tested against Wrangler's local D1 database first. Creating this file does not alter `lifegrid-production`. Production changes happen only when an operator explicitly runs the remote migration command.

## Privacy boundary

Journal text, date of birth, lifespan preferences, and other profile values must be encrypted in the browser before upload. D1 stores opaque `ciphertext` and the non-secret initialization vector (`iv`).

The following metadata remains visible to the Worker and D1:

- journal entry date;
- IANA timezone used for that entry;
- encryption format version;
- revision numbers;
- client and server update timestamps;
- deletion and synchronization metadata.

The encryption key and plaintext must never be sent to the Worker or stored in D1. Client-side cryptography is implemented in a later stage; until then, the synchronization API must not accept journal content.

## Tables

### encrypted_profile

Stores one encrypted profile row. The fixed primary key constraint `id = 1` enforces the single-user V1 model.

The encrypted payload will eventually contain values such as date of birth and lifespan. `revision` provides optimistic concurrency control, while `encryption_version` permits future cryptographic migrations.

### journal_entries

Stores at most one encrypted entry per ISO calendar date.

Important fields:

| Field | Purpose |
| --- | --- |
| `entry_date` | ISO date (`YYYY-MM-DD`) and immutable primary key |
| `timezone` | IANA timezone that defined the journal day |
| `ciphertext` | Browser-encrypted journal payload |
| `iv` | Unique AES-GCM initialization vector, Base64 encoded by the client |
| `encryption_version` | Payload format and encryption version |
| `revision` | Monotonically increasing conflict-control value |
| `client_updated_at` | Timestamp reported by the client |
| `updated_at` | Timestamp assigned by the Worker for synchronization |
| `deleted_at` | Soft-deletion marker |

The database validates the ISO date shape and prevents the primary date of an existing entry from being changed.

### sync_changes

Provides a monotonic cursor for incremental synchronization. SQLite assigns each change a new `change_id`. Database triggers append a change whenever the encrypted profile or an entry is inserted or updated.

A client can request changes after its last cursor instead of downloading the entire journal. Change records contain metadata only; encrypted payloads are read from their source tables.

### key_config

Migration [`0002_key_config.sql`](../migrations/0002_key_config.sql) adds a singleton row containing the public PBKDF2 parameters, salt, and encrypted verifier. It allows another authenticated browser to derive and verify the same encryption key without sending the password or derived key to Cloudflare. The configuration is immutable until a complete password-rotation flow is implemented.

## Revision and conflict rules

Both synchronized entities begin with revision `1`. Every update must increment the previous revision by exactly one. Database triggers reject skipped or repeated revisions.

The Worker API will perform conditional updates using the revision last observed by the client. If another client has already updated the entity, the API returns a conflict rather than silently overwriting encrypted data.

## Deletion model

Journal entries use soft deletion: the encrypted row remains present and receives a `deleted_at` timestamp and a new revision. Its change-log operation becomes `delete`.

This ensures a second offline device can learn about deletions. Physical cleanup can be added later after all clients have acknowledged a sufficiently old synchronization cursor.

## Migration workflow

The configured migration directory is `migrations/`. Wrangler records applied migration filenames in its D1 migration tracking table.

The safe workflow is:

1. create or review the SQL migration;
2. build and validate Wrangler configuration;
3. list local pending migrations;
4. apply migrations locally;
5. inspect the local schema;
6. execute local behavioral checks;
7. review the production target;
8. apply remotely only with explicit approval.

## Commands executed

The following commands are the implementation log for migration `0001_initial_schema.sql`.

### 1. Build the static asset bundle

```sh
npm run build
```

Expected result: `dist/` is recreated successfully. This does not access Cloudflare.

Recorded result on 2026-08-30: passed.

### 2. Validate JavaScript and repository whitespace

```sh
for file in js/*.js worker/*.js scripts/*.mjs sw.js; do
  node --check "$file" || exit 1
done
git diff --check
```

Expected result: all syntax and whitespace checks pass.

Recorded result on 2026-08-30: passed with no errors.

### 3. Validate Wrangler without deployment

```sh
npx --yes wrangler@latest deploy --dry-run
```

Expected result: Wrangler bundles the project, reports the `DB` and `ASSETS` bindings, and exits without uploading.

Recorded result on 2026-08-30 with Wrangler `4.127.1`: passed. Wrangler found 11 static assets and both bindings, then exited in dry-run mode.

### 4. List pending local migrations

```sh
npm run db:migrations:list:local
```

Expected result before the first application: `0001_initial_schema.sql` is pending.

Recorded result on 2026-08-30: `0001_initial_schema.sql` was the only pending local migration.

### 5. Apply the migration locally

```sh
npm run db:migrate:local
```

Expected result: Wrangler applies `0001_initial_schema.sql` to its local D1 database.

Recorded result on 2026-08-30: passed. Wrangler executed 12 migration commands successfully. The output explicitly identified the resource location as local and stated that `--remote` would be required for production.

### 6. Inspect local tables

```sh
npx --yes wrangler@latest d1 execute DB --local \
  --command="SELECT name, type FROM sqlite_schema WHERE type IN ('table', 'index', 'trigger') AND name NOT LIKE 'sqlite_%' ORDER BY type, name;"
```

Expected result: the three application tables, their indexes, revision guards, immutable-date guard, synchronization triggers, and Wrangler migration table are present.

Recorded result on 2026-08-30: passed. The local schema contained `encrypted_profile`, `journal_entries`, `sync_changes`, `d1_migrations`, three application indexes, and seven application triggers.

### 7. Test change logging and revision enforcement

```sh
npx --yes wrangler@latest d1 execute DB --local \
  --file=./scripts/test-d1-schema.sql
```

The test resets only its local fixture rows and then verifies profile insertion/update, entry insertion/update, soft deletion, and change logging.

Recorded result on 2026-08-30: passed. The resulting change stream was:

```text
profile  1           upsert  revision 1
profile  1           upsert  revision 2
entry    2026-08-30  upsert  revision 1
entry    2026-08-30  upsert  revision 2
entry    2026-08-30  delete  revision 3
```

### 8. Verify that an invalid revision is rejected

```sh
npx --yes wrangler@latest d1 execute DB --local \
  --command="UPDATE journal_entries SET revision = 5 WHERE entry_date = '2026-08-30';"
```

This command is expected to exit with an error because revision `3` may only advance to `4`.

Recorded result on 2026-08-30: passed. SQLite rejected the update with `entry revision must increase by exactly one` and `SQLITE_CONSTRAINT_TRIGGER`.

### 9. Confirm final local state

```sh
npm run db:migrations:list:local
npx --yes wrangler@latest d1 execute DB --local \
  --command="SELECT entry_date, revision, deleted_at IS NOT NULL AS is_deleted FROM journal_entries; SELECT COUNT(*) AS change_count FROM sync_changes;"
```

Recorded result on 2026-08-30:

- Wrangler reported no pending local migrations;
- the fixture entry remained at revision `3` and was soft-deleted;
- `sync_changes` contained exactly five records;
- the intentionally rejected revision did not modify data or append a change.

## Production procedure

No production migration was run during the initial model implementation. After the Worker API, browser encryption, and synchronization tests passed, the production migrations were reviewed and applied on 2026-08-30.

The migration state was checked with:

```sh
npm run db:migrations:list:remote
```

The approved production application used:

```sh
npm run db:migrate:remote
```

Wrangler executed `0001_initial_schema.sql` and `0002_key_config.sql` against `lifegrid-production`. A subsequent remote migration listing reported `No migrations to apply`. Remote schema inspection confirmed the expected tables, indexes, triggers, and the following D1 migration records:

| ID | Migration | Applied at |
| --- | --- | --- |
| 1 | `0001_initial_schema.sql` | `2026-08-30 21:22:44` |
| 2 | `0002_key_config.sql` | `2026-08-30 21:22:44` |
