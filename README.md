# LifeGrid

An offline-first life calendar that visualizes 90 years day by day and lets you journal only today.

## Table of contents

- [Current V1](#current-v1)
- [Run locally](#run-locally)
- [Cloudflare configuration](#cloudflare-configuration)
- [Data model](#data-model)
- [Encryption](#encryption)
- [Worker API](#worker-api)
- [Browser synchronization](#browser-synchronization)
- [Interactive life grid](#interactive-life-grid)
- [Authentication](#authentication)
- [Poster printing](#poster-printing)
- [Continuous deployment](#continuous-deployment)

## Current V1

- Vanilla HTML, CSS, and JavaScript with no runtime dependencies
- installable PWA with an offline app shell
- local journal entries and settings stored in IndexedDB
- explicit daily saves with protected in-memory drafts and automatic unlocked day rollover
- timezone-aware current-day rules using the Intl API
- responsive 90-year canvas visualization
- interactive journal-day indicators, localized date inspection, and read-only historical entries
- data-driven B0 landscape SVG poster and single-page PDF print stylesheet
- visible commit version for the loaded local or deployed build

Client-side encryption, the authenticated Worker API, offline-first browser-to-D1 synchronization, production D1 migrations, and Cloudflare Access protection are implemented. Production sign-in with an email one-time PIN has been verified in both private and normal browser sessions. GitHub Actions run `33441076345` deployed the JWT-hardened repository version successfully on 2026-09-01; post-deployment browser acceptance remains to be repeated.

## Run locally

Install Node.js, then start the Cloudflare Worker development server:

```sh
npm run dev
```

Wrangler serves the static PWA, Worker API, and a local D1 database on the URL shown in the terminal.

## Cloudflare configuration

The project deploys as a Cloudflare Worker named `lifegrid`. Static assets are built into `dist/`, API requests under `/api/*` run through `worker/index.js`, and the production D1 database is exposed to the Worker as `env.DB`.

See [Cloudflare setup](docs/cloudflare-setup.md) for the complete dashboard procedure, Wrangler commands, production warnings, and deployment checklist.

Useful commands:

```sh
npm run build
npm run db:migrate:local
npm run db:migrations:list:remote
npm run deploy
```

Applying remote migrations and deploying change Cloudflare production resources and should be done deliberately.

## Data model

See [D1 data model and migration log](docs/d1-data-model.md) for the encrypted server-side schema, synchronization rules, migration workflow, and validation commands.

## Encryption

See [Client-side encryption and key management](docs/client-side-encryption.md) for the browser cryptography design, key lifecycle, local plaintext migration, limitations, and validation log.

## Worker API

See [Worker API implementation and local validation](docs/worker-api.md) for authenticated endpoints, request validation, optimistic conflicts, local Access simulation, and the complete command log.

## Browser synchronization

See [Browser synchronization](docs/browser-sync.md) for the persistent IndexedDB queue, key bootstrap, conditional uploads, incremental downloads, conflict behavior, connectivity states, and browser acceptance checklist.

## Interactive life grid

See [Interactive life grid and build version](docs/life-grid-interactions.md) for journal-day selection, localized `Intl` tooltips, read-only historical entries, keyboard controls, commit injection, cache versioning, tests, and browser acceptance steps.

## Authentication

See [Cloudflare Access authentication](docs/cloudflare-access.md) for the Zero Trust organization, signed JWT validation, configuration variables, fail-closed behavior, dashboard procedure, and command log.

## Poster printing

See [Poster PDF generation](docs/poster-printing.md) for the vector day-grid model, B0 printing workflow, resolved blank-PDF defect, and validation log.

## Continuous deployment

See [GitHub Actions validation and Cloudflare deployment](docs/github-actions.md) for Pull Request validation, automatic `main` deployment, the configured Cloudflare token and GitHub `production` environment secrets, environment protection, and the rule that D1 migrations remain manual.
