# GitHub Actions validation and Cloudflare deployment

LifeGrid uses GitHub Actions to validate every Pull Request and to invoke Wrangler after changes reach `main`. GitHub executes the automation; Cloudflare Workers remains the deployment and hosting platform.

## Table of contents

- [Workflow behavior](#workflow-behavior)
- [Required GitHub configuration](#required-github-configuration)
- [Cloudflare API token](#cloudflare-api-token)
- [Production environment](#production-environment)
- [Deployment safety](#deployment-safety)
- [Implementation steps](#implementation-steps)
- [Commands executed](#commands-executed)
- [Official references](#official-references)

## Workflow behavior

The workflow is stored in [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml).

| Trigger | Validation | Production deployment |
| --- | --- | --- |
| Pull Request | Yes | No |
| Push to `main` | Yes | Yes, after validation |
| Manual `workflow_dispatch` | Yes | Yes, after validation |

Validation installs the exact lockfile with `npm ci`, runs all automated tests, builds static assets, and asks the pinned Wrangler version to bundle the Worker with `--dry-run`. The production job runs only after validation succeeds.

The deployment job uses the official `cloudflare/wrangler-action@v4`, the `production` GitHub environment, read-only repository permissions, a 15-minute timeout, and a concurrency group that prevents overlapping production deployments.

## Required GitHub configuration

Open the GitHub repository and select **Settings → Secrets and variables → Actions**. Add these repository secrets:

| Secret | Value |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID for the account containing `lifegrid` |
| `CLOUDFLARE_API_TOKEN` | Restricted API token created for Worker deployment |

Never place either value in source files, workflow YAML, commits, issue comments, or build logs.

## Cloudflare API token

In the Cloudflare dashboard:

1. Open **My Profile → API Tokens**.
2. Select **Create Token**.
3. Start with the **Edit Cloudflare Workers** template.
4. Restrict account resources to the account containing LifeGrid.
5. Name the token so its GitHub Actions purpose is clear.
6. Create and copy it once into the `CLOUDFLARE_API_TOKEN` GitHub secret.

Use the narrowest permissions that still allow Wrangler to upload the Worker and reference its configured bindings. Rotate or revoke the token if it is ever exposed.

## Production environment

Open **Settings → Environments** in GitHub and create an environment named exactly:

```text
production
```

Optional protection rules can require manual approval before the deploy job receives its secrets. The workflow can run without an approval rule, but the environment still separates the production deployment from validation.

## Deployment safety

- D1 migration commands are deliberately absent from the workflow. Production schema changes remain manual, reviewed operations.
- Do not enable Cloudflare Workers Builds Git integration at the same time. Two independent integrations would deploy the same push twice.
- Pull Requests never deploy production.
- `wrangler.jsonc` remains the source of truth for Worker bindings and public configuration.
- Wrangler is pinned to `4.127.1` in `devDependencies`, the npm lockfile, and the deployment action.
- A failed test, build, or dry-run prevents the production job from starting.

## Implementation steps

1. Inspected the existing scripts, lockfile, Cloudflare documentation, and repository remote.
2. Installed exact development dependency `wrangler@4.127.1`.
3. Replaced floating `wrangler@latest` npm scripts with the project-local pinned executable.
4. Added a reusable `deploy:dry-run` npm script.
5. Added validation for Pull Requests, `main`, and manual workflow runs.
6. Added a gated production job using Cloudflare's official Wrangler action.
7. Kept production migrations outside CI/CD.
8. Documented secrets, environment setup, concurrency, and duplicate-deployment prevention.

## Commands executed

```sh
rg --files -g '.github/**' -g 'package.json' -g 'wrangler.jsonc' -g 'package-lock.json'
git status --short
sed -n '1,180p' package.json
sed -n '1,290p' docs/cloudflare-setup.md
sed -n '1,120p' .gitignore
git remote -v
npm install --save-dev --save-exact wrangler@4.127.1
cat package.json
npm ci
npm test
npm run build
npm run deploy:dry-run
ruby -e 'require "yaml"; YAML.load_file(".github/workflows/deploy.yml"); puts "Workflow YAML parsed"'
git diff --check
```

Recorded dependency result on 2026-08-31: npm installed 38 packages, audited 40 packages, and reported zero vulnerabilities.

Recorded workflow validation on 2026-08-31: `npm ci` reproduced the locked dependency tree; all 25 tests passed; the static build completed; pinned Wrangler `4.127.1` bundled 16 assets and reported the `DB`, `ASSETS`, `TEAM_DOMAIN`, and `POLICY_AUD` bindings without uploading; the workflow parsed as YAML; and the whitespace check passed. Wrangler could not write its optional debug log outside the restricted local workspace, but the dry-run itself completed successfully with exit code zero. GitHub-hosted runners do not use that restricted local filesystem.

## Official references

- [Cloudflare Workers GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
- [Cloudflare Wrangler Action](https://github.com/cloudflare/wrangler-action)
- [GitHub Actions: building and testing Node.js](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs)
- [GitHub encrypted secrets](https://docs.github.com/en/actions/security-guides/using-secrets-in-github-actions)
- [GitHub deployment environments](https://docs.github.com/en/actions/deployment/targeting-different-environments/using-environments-for-deployment)
