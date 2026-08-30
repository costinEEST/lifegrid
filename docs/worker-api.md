# Worker API implementation and local validation

This document describes the authenticated LifeGrid Worker API and records every command executed while implementing and validating it.

## Table of contents

- [Scope](#scope)
- [Security boundary](#security-boundary)
- [Local Access identity](#local-access-identity)
- [Endpoints](#endpoints)
- [Validation and conflicts](#validation-and-conflicts)
- [Implementation steps](#implementation-steps)
- [Commands executed](#commands-executed)
- [Production boundary](#production-boundary)

## Scope

The Worker exposes an authenticated API for storing the public key configuration, encrypted profile, encrypted journal entries, and incremental synchronization metadata. This stage implements and tests the server API; it does not yet connect the browser's IndexedDB records to these endpoints.

Migration [`0002_key_config.sql`](../migrations/0002_key_config.sql) adds the one-time key configuration needed by another trusted browser to derive the same key. It contains no password, raw key, or plaintext.

## Security boundary

`/api/health` is intentionally public and reveals only D1 availability. Every other `/api/*` route requires a Cloudflare Access identity through `ctx.access.getIdentity()`. A missing identity produces `401` before D1 data is read or written.

The API accepts only encrypted payloads and synchronization metadata. The encryption password and derived AES key remain in browser memory and must never be sent to the Worker.

Cloudflare Access must also be enabled for all Worker traffic before production use. Worker-level identity validation is defense in depth and fails closed while Access is not configured.

## Local Access identity

The `access.dev` section in `wrangler.jsonc` supplies a mock identity only to `wrangler dev`:

```json
{
  "aud": "lifegrid-local-development",
  "identity": {
    "email": "developer@lifegrid.local"
  }
}
```

This is not a production login and grants no access to Cloudflare resources. Production identity will come from the Access application configured in the dashboard.

## Endpoints

| Method and path | Purpose |
| --- | --- |
| `GET /api/health` | Check whether the Worker can query D1 |
| `GET /api/key-config` | Read the public KDF configuration and encrypted verifier |
| `PUT /api/key-config` | Create the singleton key configuration once |
| `GET /api/profile` | Read the encrypted profile |
| `PUT /api/profile` | Create or conditionally update the encrypted profile |
| `GET /api/entries/:date` | Read one encrypted journal record, including deletion state |
| `PUT /api/entries/:date` | Create or conditionally update one encrypted entry |
| `DELETE /api/entries/:date` | Soft-delete one entry at an expected revision |
| `GET /api/changes?cursor=0&limit=50` | Read an incremental page of synchronization changes |

Creation requests use `"expectedRevision": null`. Updates and deletions use the last server revision observed by the client. A successful create starts at revision `1`.

## Validation and conflicts

- JSON write bodies are limited to 64 KiB and require `Content-Type: application/json`.
- Dates must be real ISO calendar dates in `YYYY-MM-DD` format.
- Ciphertext, IV, crypto version, timestamps, timezone, and KDF settings are validated before queries.
- A key configuration is immutable in this stage; a second creation returns `409 key_config_exists`.
- Stale writes return `409 revision_conflict` with the current server revision.
- Change pages accept cursors at or above zero and limits from 1 through 100.
- Responses containing data use `Cache-Control: no-store`.

## Implementation steps

1. Inspect the existing Worker, D1 migration, Wrangler configuration, crypto payload, and documentation.
2. Add the singleton `key_config` table in a new migration.
3. Add Access identity enforcement and structured JSON errors.
4. Implement key configuration, profile, entry, deletion, and change-cursor routes.
5. Add body, metadata, date, pagination, and encrypted-payload validation.
6. Configure Wrangler's local mock Access identity.
7. Apply the new migration only to local D1.
8. Exercise health, create, read, update, delete, conflict, and pagination behavior locally.
9. Add automated authentication and input-boundary tests.
10. Build and validate the Worker without deployment.

## Commands executed

### 1. Inspect relevant project files

```sh
rg --files -g '!*node_modules*'
git status --short
sed -n '1,260p' worker/index.js
sed -n '1,280p' migrations/0001_initial_schema.sql
sed -n '1,240p' wrangler.jsonc
sed -n '1,240p' package.json
sed -n '1,320p' docs/d1-data-model.md
sed -n '1,360p' docs/client-side-encryption.md
sed -n '1,320p' js/secure-store.js
sed -n '1,280p' js/crypto.js
sed -n '1,260p' README.md
```

Result: confirmed the encrypted D1 shape, client payload format, revision rules, and missing remote key configuration.

### 2. Validate JavaScript syntax

```sh
node --check worker/index.js
```

Recorded result on 2026-08-30: passed.

### 3. List and apply the local migration

```sh
npm run db:migrations:list:local
npm run db:migrate:local
```

Recorded result on 2026-08-30 with Wrangler `4.127.1`: `0002_key_config.sql` was the only pending migration and both SQL commands completed successfully against the local resource. Wrangler explicitly reported that `--remote` is required to change production.

The first attempt to list migrations could not resolve `registry.npmjs.org` in the restricted environment. The same command was rerun after network permission was granted; no database operation occurred during the failed attempt.

### 4. Run the existing tests and build

```sh
npm test
npm run build
git diff --check
```

Recorded intermediate result: all seven crypto tests passed, the static build completed, and the whitespace check passed.

### 5. Start the local Worker

```sh
npm run dev
```

Recorded result: Wrangler served the Worker on `http://localhost:8787`, with `DB` explicitly marked `local` and the local Access identity enabled.

### 6. Exercise the API locally

The following request shapes were executed with `curl -sS -i`, using JSON bodies containing inert test ciphertext (the commands were repeated with a second fixture date to verify stale-revision conflicts):

```sh
curl -sS -i http://localhost:8787/api/health
curl -sS -i -X PUT http://localhost:8787/api/key-config \
  -H 'Content-Type: application/json' \
  --data '{"version":1,"kdf":"PBKDF2","hash":"SHA-256","iterations":600000,"salt":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=","verifier":{"ciphertext":"YQ==","iv":"AAAAAAAAAAAAAAAA","encryptionVersion":1},"createdAt":"2026-08-30T12:00:00.000Z"}'
curl -sS -i http://localhost:8787/api/key-config
curl -sS -i -X PUT http://localhost:8787/api/profile \
  -H 'Content-Type: application/json' \
  --data '{"expectedRevision":2,"encrypted":{"ciphertext":"Yg==","iv":"AQEBAQEBAQEBAQEB","encryptionVersion":1}}'
curl -sS -i -X PUT http://localhost:8787/api/entries/2098-12-31 \
  -H 'Content-Type: application/json' \
  --data '{"expectedRevision":null,"timezone":"Europe/Bucharest","clientUpdatedAt":"2026-08-30T12:00:00.000Z","encrypted":{"ciphertext":"YQ==","iv":"AAAAAAAAAAAAAAAA","encryptionVersion":1}}'
curl -sS -i -X PUT http://localhost:8787/api/entries/2098-12-31 \
  -H 'Content-Type: application/json' \
  --data '{"expectedRevision":1,"timezone":"Europe/Bucharest","clientUpdatedAt":"2026-08-30T12:01:00.000Z","encrypted":{"ciphertext":"Yg==","iv":"AQEBAQEBAQEBAQEB","encryptionVersion":1}}'
curl -sS -i -X DELETE http://localhost:8787/api/entries/2098-12-31 \
  -H 'Content-Type: application/json' --data '{"expectedRevision":2}'
curl -sS -i 'http://localhost:8787/api/changes?cursor=0&limit=100'
```

Recorded result: health and authenticated reads returned `200`; initial creates returned `201`; conditional updates and soft deletion advanced revisions; deliberately repeated stale requests returned `409`; and the change stream recorded `upsert`, `upsert`, then `delete` for the test entry. Test fixtures exist only in local D1.

### 7. Run the final validation suite

```sh
npm test
npm run build
npx --yes wrangler@latest deploy --dry-run
git diff --check
git status --short
```

Recorded result on 2026-08-30:

- all 12 automated tests passed with zero failures;
- the static build completed;
- Wrangler `4.127.1` read 13 assets and reported both `DB` and `ASSETS` bindings;
- dry-run exited without uploading;
- the whitespace check passed;
- Git reported only the intended API, migration, test, configuration, and documentation changes.

## Production boundary

No remote migration or deployment was performed in this stage. `lifegrid-production` remains unchanged.

After review, the next production sequence is to list and apply remote migrations, deploy the fail-closed Worker, and immediately enable Cloudflare Access for all traffic with an allow policy restricted to the owner's email address. Those state-changing commands require explicit approval and will be documented when executed.
