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
- [GitHub Actions deployment](#github-actions-deployment)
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
| CI/CD credential | Restricted `lifegrid-github-actions` API token |
| GitHub deployment environment | `production`, restricted to `main` |
| Latest verified workflow deployment | Run `33441076345`; commit `a35331b`; Cloudflare version `91347d87-d549-46b5-b092-b6bf218d2b7c` |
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

Production one-time PIN authentication was verified on 2026-08-31 in a private browser session and then in a normal session. An initially stale normal-browser Access session was resolved by starting a fresh session; it was not caused by the LifeGrid service worker. GitHub Actions subsequently deployed the repository version containing independent JWT validation in successful run `33441076345` on 2026-09-01. Repeat the authenticated browser flow after that deployment to complete runtime acceptance of the defense-in-depth verifier. See [Cloudflare Access authentication](cloudflare-access.md) for the security model, variables, completed dashboard procedure, OTP troubleshooting, and implementation log.

## Wrangler commands

Wrangler is installed as the exact development dependency `wrangler@4.127.1`. npm scripts resolve this project-local executable, so a global installation is not required and local/CI builds use the same version.

### Check the installed/resolved version

```sh
npx wrangler --version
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
npm run deploy:dry-run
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

The first GitHub Actions production deployment completed on 2026-09-01. For normal `main` changes, rely on the validated automatic workflow instead of running this manual command a second time. Keep the command for deliberate recovery or operator-controlled deployment after reviewing the current changes.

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

## GitHub Actions deployment

The repository contains a GitHub Actions workflow that validates Pull Requests and deploys successful pushes to `main` by invoking Wrangler. Hosting and runtime deployment remain in Cloudflare Workers; GitHub only runs the automation.

The CI/CD dashboard setup was completed on 2026-09-01. A restricted Cloudflare token named `lifegrid-github-actions` was created for the deployment workflow. GitHub stores `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN` as **environment secrets** under the `production` environment, not as values in the repository. The environment accepts deployments only from `main`; required reviewers and the wait timer are currently disabled.

Do not also enable Cloudflare Workers Builds Git integration, because that would create a second deployment path for the same push. Do not copy the API token into this document, `wrangler.jsonc`, workflow YAML, shell history, or application variables.

See [GitHub Actions validation and Cloudflare deployment](github-actions.md) for the complete behavior, dashboard setup, security boundary, and implementation log.

## Safety checklist

Before a production migration or deployment:

- confirm `git status` contains only intended changes;
- run `npm run build`;
- run JavaScript syntax checks or the project test suite;
- run `npm run deploy:dry-run`;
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
