# Cloudflare setup

This document records the Cloudflare configuration used by LifeGrid and the equivalent Wrangler CLI workflow. It distinguishes safe local commands from commands that change production resources.

## Table of contents

- [Current resources](#current-resources)
- [Dashboard setup completed](#dashboard-setup-completed)
- [Equivalent CLI database creation](#equivalent-cli-database-creation)
- [Repository configuration](#repository-configuration)
- [D1 data model](#d1-data-model)
- [Client-side encryption](#client-side-encryption)
- [Cloudflare Access](#cloudflare-access)
- [Wrangler commands](#wrangler-commands)
  - [Check the installed/resolved version](#check-the-installedresolved-version)
  - [Build static assets](#build-static-assets)
  - [Validate deployment without uploading](#validate-deployment-without-uploading)
  - [Run locally](#run-locally)
  - [List migrations](#list-migrations)
  - [Apply migrations locally](#apply-migrations-locally)
  - [Apply migrations to production](#apply-migrations-to-production)
  - [Deploy production](#deploy-production)
- [API checks](#api-checks)
- [Optional Git-triggered Cloudflare deployment](#optional-git-triggered-cloudflare-deployment)
- [Safety checklist](#safety-checklist)
- [Official documentation](#official-documentation)

## Current resources

| Resource | Value |
| --- | --- |
| Worker name | `lifegrid` |
| Production D1 database | `lifegrid-production` |
| D1 database ID | `5301e274-282e-4403-9936-1c11db66eacd` |
| Worker binding | `DB` |
| Static assets binding | `ASSETS` |
| D1 jurisdiction | European Union (`eu`) |
| Read replication | Disabled |
| Zero Trust plan | Free |
| Access team name | `lifegrid-costi` |
| Access team domain | `lifegrid-costi.cloudflareaccess.com` |
| Production Worker URL | `https://lifegrid.costineest.workers.dev` |
| Worker Access policy | Active; exact-email allow rule verified with OTP |
| Allowed identity | `mail.la.costi@gmail.com` |
| Access application AUD | `c1b646bb3621f45fc2fa108ba7f51d968b07043787b3e41c2f143e85291ba1e9` |
| Latest repository deployment | Pending; production deployments currently end on 2026-08-30 |
| Production migrations | `0001_initial_schema.sql` and `0002_key_config.sql` applied |

The D1 database ID is a resource identifier, not an authentication secret. API tokens, `.dev.vars`, and `.env` files must never be committed.

## Dashboard setup completed

The production database was created from the Cloudflare dashboard as follows:

1. Open **Storage & databases → D1 SQLite Database**.
2. Select **Create database**.
3. Enter `lifegrid-production` as the database name.
4. Under **Data location**, select **Specify jurisdiction**.
5. Select **European Union**.
6. Select **Create**.
7. Open the database's **Settings** tab and verify:
   - **Jurisdiction: The European Union**;
   - **Read replication: Disabled**.

The jurisdiction is permanent for a D1 database and cannot be added or changed after creation. A jurisdiction constrains where the database runs and stores its data. A location hint only influences placement and does not provide the same residency guarantee.

Do not create application tables manually in **Console** or **Explore Data**. LifeGrid manages schema changes through versioned SQL files in `migrations/`.

## Equivalent CLI database creation

The database already exists, so do not run this command for the current production environment. It documents how the same resource could be created from a terminal:

```sh
npx wrangler@latest d1 create lifegrid-production \
  --jurisdiction=eu \
  --binding=DB \
  --update-config
```

Running it now would create another database rather than connect to the existing one.

## Repository configuration

[`wrangler.jsonc`](../wrangler.jsonc) is the source of truth for the Worker configuration. Its D1 binding is:

```jsonc
{
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "lifegrid-production",
      "database_id": "5301e274-282e-4403-9936-1c11db66eacd",
      "migrations_dir": "./migrations"
    }
  ]
}
```

At runtime, the Worker accesses the database through `env.DB`.

Static files are built into `dist/` and exposed through `env.ASSETS`. Requests matching `/api/*` run through [`worker/index.js`](../worker/index.js) before static asset handling. All other known files are served from the PWA assets; unknown paths return `404` because the hash-based frontend router does not need an SPA fallback.

## D1 data model

The versioned schema, privacy boundary, synchronization design, and command-by-command migration log are documented in [D1 data model and migration log](d1-data-model.md).

## Client-side encryption

The password-derived key lifecycle, AES-GCM payload format, IndexedDB upgrade, plaintext migration, limitations, and validation commands are documented in [Client-side encryption and key management](client-side-encryption.md).

## Cloudflare Access

The Zero Trust Free organization uses team name `lifegrid-costi` and team domain `lifegrid-costi.cloudflareaccess.com`. The `lifegrid - Cloudflare Workers` application protects the Worker's production and preview URLs. Its active `Allow` policy uses the exact-address selector **Emails** with `mail.la.costi@gmail.com`; do not use **Emails ending in** with a complete address and do not allow the broad `gmail.com` domain.

Production one-time PIN authentication was verified on 2026-08-31 in a private browser session and then in a normal session. An initially stale normal-browser Access session was resolved by starting a fresh session; it was not caused by the LifeGrid service worker. This verifies the Cloudflare Access edge configuration, but the deployment history shows that the latest repository version containing independent JWT validation has not yet been deployed. See [Cloudflare Access authentication](cloudflare-access.md) for the security model, variables, completed dashboard procedure, OTP troubleshooting, and implementation log.

## Wrangler commands

Wrangler is run through `npx`, so a global installation is not required. The project currently uses `wrangler@latest`; for reproducible production builds, a pinned development dependency and lockfile can be added later.

### Check the installed/resolved version

```sh
npx --yes wrangler@latest --version
```

The configuration was initially validated with Wrangler `4.127.1`.

### Build static assets

```sh
npm run build
```

This recreates the ignored `dist/` directory from the frontend source files.

### Validate deployment without uploading

```sh
npm run build
npx --yes wrangler@latest deploy --dry-run
```

The dry-run must list both bindings:

```text
env.DB (lifegrid-production)   D1 Database
env.ASSETS                    Assets
```

This command bundles and validates the Worker but does not deploy it.

### Run locally

```sh
npm run dev
```

Wrangler starts the Worker, static assets, and a local D1 database. Local D1 data is separate from production data.

### List migrations

Local database:

```sh
npm run db:migrations:list:local
```

Production database, read-only operation:

```sh
npm run db:migrations:list:remote
```

### Apply migrations locally

```sh
npm run db:migrate:local
```

Local migrations should always be applied and tested before production.

### Apply migrations to production

```sh
npm run db:migrate:remote
```

> **Production change:** this command executes pending SQL migrations against `lifegrid-production`. Review the migration files and ensure a recovery plan exists before running it.

Wrangler records applied migrations in D1's migration tracking table, so already-applied files are not executed again.

### Deploy production

```sh
npm run deploy
```

> **Production change:** this builds the frontend and uploads the Worker and static assets to Cloudflare.

The first deployment may open a browser and ask you to authenticate with Cloudflare. Do not store Cloudflare credentials in this repository.

As of the read-only deployment check on 2026-08-31, the newest production deployment is from 2026-08-30. Run this command only after reviewing the current changes to deploy the repository version containing independent Access JWT validation.

## API checks

The Worker exposes one public diagnostic endpoint:

```text
GET /api/health
```

`/api/health` checks that the `DB` binding can execute `SELECT 1` and does not write data. Every other API route requires a verified Cloudflare Access identity.

After local startup, test them using the URL printed by Wrangler, typically:

```sh
curl http://localhost:8787/api/health
```

## Optional Git-triggered Cloudflare deployment

Deployment and hosting are performed by Cloudflare, not GitHub. GitHub only stores the source code and can notify Cloudflare when a new commit should trigger a build. This optional integration has not been configured yet.

When the Worker is ready for continuous deployment in Cloudflare:

1. Open **Workers & Pages → Create application**.
2. Select **Import a repository**.
3. Connect the GitHub account and select `costinEEST/lifegrid`.
4. Use `main` as the production branch.
5. Ensure the Cloudflare Worker name is `lifegrid`, matching `wrangler.jsonc`.
6. Set the build command to `npm run build`.
7. Keep the production deploy command as `npx wrangler deploy`.
8. Save and deploy.

Cloudflare Workers Builds then checks out the source from GitHub, executes the configured commands, and deploys the resulting Worker and assets to Cloudflare. GitHub does not host or deploy the application.

LifeGrid currently targets Cloudflare Workers with Static Assets rather than Cloudflare Pages. If Pages were used instead, the deployment target and hosting platform would still be Cloudflare Pages; GitHub could only provide the repository and deployment trigger.

Because `wrangler.jsonc` already contains the production D1 binding, it should remain the source of truth. Avoid maintaining a conflicting binding manually in the Cloudflare dashboard.

## Safety checklist

Before a production migration or deployment:

- confirm `git status` contains only intended changes;
- run `npm run build`;
- run JavaScript syntax checks or the project test suite;
- run `npx --yes wrangler@latest deploy --dry-run`;
- apply and test migrations locally;
- review which D1 database is selected in `wrangler.jsonc`;
- never commit tokens, passwords, encryption keys, `.dev.vars`, or `.env` files.

## Official documentation

- [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [Workers Static Assets](https://developers.cloudflare.com/workers/static-assets/get-started/)
- [Static Assets bindings and routing](https://developers.cloudflare.com/workers/static-assets/binding/)
- [D1 data location and jurisdictions](https://developers.cloudflare.com/d1/configuration/data-location/)
- [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/)
- [Workers Builds Git integration](https://developers.cloudflare.com/workers/ci-cd/builds/)
