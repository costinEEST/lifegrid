# GitHub Actions validation and Cloudflare deployment

LifeGrid uses GitHub Actions to validate every Pull Request and to invoke Wrangler after changes reach `main`. GitHub executes the automation; Cloudflare Workers remains the deployment and hosting platform.

## Table of contents

- [Workflow behavior](#workflow-behavior)
- [Required GitHub configuration](#required-github-configuration)
- [Cloudflare API token](#cloudflare-api-token)
- [Production environment](#production-environment)
- [Inspect workflows with GitHub CLI](#inspect-workflows-with-github-cli)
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

Both build steps pass `${{ github.sha }}` as `LIFEGRID_BUILD_SHA`. The build embeds the full commit in generated metadata, displays its first seven characters in the application, and uses it to version the production service-worker cache.

The deployment job uses the official `cloudflare/wrangler-action@v4`, the `production` GitHub environment, read-only repository permissions, a 15-minute timeout, and a concurrency group that prevents overlapping production deployments.

## Required GitHub configuration

The configuration was completed on 2026-09-01. Open the GitHub repository, select **Settings → Environments → production**, and add these **environment secrets**:

| Secret | Value |
| --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Cloudflare account ID for the account containing `lifegrid` |
| `CLOUDFLARE_API_TOKEN` | Restricted API token created for Worker deployment |

Never place either value in source files, workflow YAML, commits, issue comments, or build logs.

Repository-level Actions secrets are not used for these credentials. Keeping them on the `production` environment means that only a job which explicitly declares `environment: production` can receive them.

## Cloudflare API token

In the Cloudflare dashboard:

1. Open **My Profile → API Tokens**.
2. Select **Create Token**.
3. Start with the **Edit Cloudflare Workers** template.
4. Name the token `lifegrid-github-actions`.
5. Retain only the permissions used by the reviewed configuration:
   - **Account → Workers KV Storage → Edit**;
   - **Account → Workers Scripts → Edit**;
   - **Account → Account Settings → Read**;
   - **User → User Details → Read**;
   - **User → Memberships → Read**.
6. Under **Account Resources**, include only the Cloudflare account containing LifeGrid.
7. Do not add a **Zone Resource** restriction because the Worker uses its `workers.dev` hostname and the workflow does not manage a zone route.
8. Leave **Client IP Address Filtering** empty. GitHub-hosted runner addresses are not stable enough for a fixed source-IP rule.
9. Leave **TTL** unset unless a planned expiry and token-rotation procedure are also scheduled.
10. Continue to the summary and verify the account scope and permissions before selecting **Create Token**.
11. Copy the token immediately; Cloudflare displays its value only once.
12. Store it as the `CLOUDFLARE_API_TOKEN` environment secret in GitHub. Do not record the value in this document.

Use the narrowest permissions that still allow Wrangler to upload the Worker and reference its configured bindings. Rotate or revoke the token if it is ever exposed.

## Production environment

Open **Settings → Environments** in GitHub and create an environment named exactly:

```text
production
```

The reviewed environment configuration completed on 2026-09-01 is:

| Setting | Configured value |
| --- | --- |
| Deployment branches and tags | **Selected branches and tags** |
| Allowed branch | `main` |
| Required reviewers | Disabled |
| Wait timer | Disabled |
| Administrator bypass | Enabled |
| Environment secrets | `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` |

Restricting the environment to `main` adds a dashboard-side boundary in addition to the workflow trigger. Optional protection rules can later require manual approval or a wait timer before the deploy job receives its secrets.

## Inspect workflows with GitHub CLI

On macOS, install the GitHub CLI with Homebrew, verify the executable, and authenticate through the browser:

```sh
brew install gh
gh --version
gh auth login
gh auth status
```

For this repository, select `GitHub.com`, the existing `SSH` Git protocol, and browser-based authentication when prompted by `gh auth login`. Authentication is stored by GitHub CLI outside the repository.

List the latest runs of the deployment workflow:

```sh
gh run list --workflow deploy.yml --limit 5
```

Inspect a specific run and its complete log:

```sh
gh run view 33441076345
gh run view 33441076345 --log
```

For a focused job inspection, copy its ID from `gh run view` and run:

```sh
gh run view --job 99649165547
gh run view --job 99649230004
```

Run `33441076345`, triggered by commit `a35331b` on 2026-09-01 Europe/Bucharest time, confirmed the first successful automatic production deployment through this workflow:

- `Test and build` passed all 25 tests with zero failures;
- the static build and Wrangler dry-run passed;
- `Deploy production Worker` uploaded the Worker and five changed assets;
- Cloudflare exposed the expected `DB`, `ASSETS`, `TEAM_DOMAIN`, and `POLICY_AUD` bindings;
- the deployed Worker URL was `https://lifegrid.costineest.workers.dev`;
- Cloudflare reported version ID `91347d87-d549-46b5-b092-b6bf218d2b7c`;
- GitHub masked the API token and account ID as `***` in the log.

The `UNKNOWN STEP` labels printed by `gh run view --log` are CLI formatting labels for this run, not workflow failures. The run and both jobs completed successfully.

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
9. Created the restricted `lifegrid-github-actions` Cloudflare API token.
10. Created the GitHub `production` environment, restricted it to `main`, and stored both credentials as environment secrets.
11. Reviewed the final dashboard configuration without exposing either secret value.
12. Installed and authenticated GitHub CLI, then inspected the automatic workflow run and complete deployment log.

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
rg --files -g '*.md' -g '!node_modules'
rg -n -i "github actions|cloudflare|api token|secret|environment|deploy|wrangler" --glob '*.md' --glob '!node_modules/**'
sed -n '1,180p' docs/github-actions.md
sed -n '1,280p' docs/cloudflare-setup.md
sed -n '1,120p' README.md
sed -n '1,220p' .github/workflows/deploy.yml
rg -n -i 'repository secrets|must add.*CLOUDFLARE|create the production environment|secrets and variables.*Actions|lifegrid-github-actions|environment secrets|Selected branches' --glob '*.md' --glob '!node_modules/**'
brew install gh
gh --version
gh auth login
gh auth status
gh run list --workflow deploy.yml --limit 5
gh run view 33441076345
gh run view 33441076345 --log
```

Recorded dependency result on 2026-08-31: npm installed 38 packages, audited 40 packages, and reported zero vulnerabilities.

Recorded workflow validation on 2026-08-31: `npm ci` reproduced the locked dependency tree; all 25 tests passed; the static build completed; pinned Wrangler `4.127.1` bundled 16 assets and reported the `DB`, `ASSETS`, `TEAM_DOMAIN`, and `POLICY_AUD` bindings without uploading; the workflow parsed as YAML; and the whitespace check passed. Wrangler could not write its optional debug log outside the restricted local workspace, but the dry-run itself completed successfully with exit code zero. GitHub-hosted runners do not use that restricted local filesystem.

Recorded dashboard configuration on 2026-09-01: the restricted Cloudflare token was created, both credentials were stored as secrets on the GitHub `production` environment, and that environment was limited to deployments from `main`. Secret values were not copied into the repository or command log.

Recorded documentation audit on 2026-09-01: every Markdown file retained its table of contents, the obsolete repository-secret instructions were removed, the final dashboard settings were consistent across the README and both deployment guides, and `git diff --check` reported no whitespace errors. One initial read-only search used unsafe shell quoting around Markdown backticks and attempted to execute the word `production`; the shell returned `command not found`, no file or external resource was changed, and the search was rerun with single-quoted patterns as shown above.

Recorded GitHub CLI inspection on 2026-09-01: run `33441076345` completed successfully in 36 seconds. The validation job took 11 seconds and the production deployment job took 17 seconds. Wrangler `4.127.1` deployed Cloudflare version `91347d87-d549-46b5-b092-b6bf218d2b7c`; no secret value was exposed in the captured output.

## Official references

- [Cloudflare Workers GitHub Actions](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/)
- [Cloudflare Wrangler Action](https://github.com/cloudflare/wrangler-action)
- [GitHub Actions: building and testing Node.js](https://docs.github.com/en/actions/tutorials/build-and-test-code/nodejs)
- [GitHub CLI quickstart](https://docs.github.com/en/github-cli/github-cli/quickstart)
- [GitHub encrypted secrets](https://docs.github.com/en/actions/security-guides/using-secrets-in-github-actions)
- [GitHub deployment environments](https://docs.github.com/en/actions/deployment/targeting-different-environments/using-environments-for-deployment)
