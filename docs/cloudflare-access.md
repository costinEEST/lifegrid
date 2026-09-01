# Cloudflare Access authentication

This document describes LifeGrid's Cloudflare Access authentication boundary, JWT validation, dashboard configuration, and every command executed while implementing it.

## Table of contents

- [Scope](#scope)
- [Current Zero Trust organization](#current-zero-trust-organization)
- [Why JWT validation is required](#why-jwt-validation-is-required)
- [Authentication flow](#authentication-flow)
- [Configuration variables](#configuration-variables)
- [Failure behavior](#failure-behavior)
- [Completed dashboard configuration](#completed-dashboard-configuration)
- [Production verification](#production-verification)
- [OTP and session troubleshooting](#otp-and-session-troubleshooting)
- [Implementation steps](#implementation-steps)
- [Commands executed](#commands-executed)
- [Production boundary](#production-boundary)
- [Official references](#official-references)

## Scope

Every LifeGrid data endpoint except `GET /api/health` requires a cryptographically verified Cloudflare Access application identity. Access first decides whether a visitor may reach the Worker, and the Worker independently validates the signed application token before reading or writing D1.

This authentication layer is separate from LifeGrid's encryption password. Cloudflare authenticates the account email; the browser password derives the local AES key and is never sent to Cloudflare.

## Current Zero Trust organization

| Setting | Value |
| --- | --- |
| Plan | Zero Trust Free (`$0/month`) |
| Team name | `lifegrid-costi` |
| Team domain | `lifegrid-costi.cloudflareaccess.com` |
| JWT issuer | `https://lifegrid-costi.cloudflareaccess.com` |
| Default identity provider | Cloudflare |
| Application name | `lifegrid - Cloudflare Workers` |
| Protected destination | Worker `lifegrid`, production and preview URLs |
| Worker Access status | Active and verified |
| Login method | Cloudflare one-time PIN |
| Allow selector | `Emails` |
| Allowed identity | `mail.la.costi@gmail.com` |
| Application AUD | `c1b646bb3621f45fc2fa108ba7f51d968b07043787b3e41c2f143e85291ba1e9` |
| JWT-hardened repository deployment | Deployed by GitHub Actions run `33441076345`; browser revalidation pending |

Device enrollment, WARP, tunnels, DNS filtering, Browser Isolation, and paid add-ons are not required for LifeGrid.

## Why JWT validation is required

Wrangler's local Access simulation and some direct Worker invocations expose a trusted `ctx.access` object. Workers with Static Assets execute behind an internal router, however, and Cloudflare documents that this router may not pass `ctx.access` to the user Worker.

For production, Access adds the signed application JWT to the `Cf-Access-Jwt-Assertion` request header. LifeGrid validates this token using the official `jose` library and Cloudflare's remote JSON Web Key Set (JWKS).

The verifier checks:

- RS256 signature against the current or previous Cloudflare signing key;
- issuer equal to the configured team domain;
- audience equal to this Access application's AUD tag;
- token lifetime claims handled by `jose`;
- application token type equal to `app`;
- presence of the verified email claim.

The remote JWKS endpoint is:

```text
https://lifegrid-costi.cloudflareaccess.com/cdn-cgi/access/certs
```

The JWKS resolver is cached in the Worker isolate and refreshes keys when required. No private key or Access token is stored in the repository.

## Authentication flow

1. In local `wrangler dev`, accept the mock identity from `ctx.access.getIdentity()`.
2. In production, use a platform-provided `ctx.access` identity when available.
3. Otherwise, read `Cf-Access-Jwt-Assertion`.
4. Load the signing keys from the configured team-domain JWKS endpoint.
5. Verify signature, algorithm, issuer, audience, lifetime, type, and email.
6. Only then route the request to key configuration, profile, journal, or change-stream handlers.

The JWT is never trusted merely because the header exists. An attacker-supplied unsigned, expired, wrong-issuer, or wrong-audience token is rejected.

## Configuration variables

`wrangler.jsonc` contains the public, stable team domain:

```jsonc
{
  "vars": {
    "TEAM_DOMAIN": "https://lifegrid-costi.cloudflareaccess.com"
  }
}
```

`POLICY_AUD` became available after the Access application was created. It was copied from:

```text
Zero Trust → Access controls → Applications → lifegrid → Configure
→ Additional settings → Application Audience (AUD) Tag
```

The AUD is an identifier, not a secret. The reviewed production configuration is:

```jsonc
{
  "vars": {
    "TEAM_DOMAIN": "https://lifegrid-costi.cloudflareaccess.com",
    "POLICY_AUD": "c1b646bb3621f45fc2fa108ba7f51d968b07043787b3e41c2f143e85291ba1e9"
  }
}
```

Do not use the local value `lifegrid-local-development` in production.

## Failure behavior

| Condition | Result |
| --- | --- |
| Valid local `ctx.access` identity | Request continues |
| Valid signed production JWT | Request continues |
| Missing JWT | `401 unauthorized` |
| Invalid signature, issuer, audience, type, or email | `401 unauthorized` |
| Missing or invalid production team domain/AUD | `503 access_not_configured` |

Missing configuration fails closed before D1 is queried. Error responses never return JWT contents or cryptographic verification details.

## Completed dashboard configuration

The following production procedure was completed on 2026-08-31:

1. Opened **Compute → Workers & Pages → lifegrid → Access**.
2. Selected **Protect this Worker behind Access** for the Worker's production and preview URLs.
3. Created the Zero Trust Free organization with team name `lifegrid-costi`.
4. Created the self-hosted application `lifegrid - Cloudflare Workers`.
5. Selected Cloudflare one-time PIN as the login method.
6. Created an `Allow` policy restricted to the exact owner address.
7. Corrected the rule selector from **Emails ending in** to **Emails**. The final rule value is `mail.la.costi@gmail.com`.
8. Copied the application AUD into `wrangler.jsonc` as `POLICY_AUD`.
9. Enabled Access protection for the existing production Worker.

The exact-address selector is important. **Emails ending in** expects a domain suffix, not a complete mailbox. Using `gmail.com` there would grant access to every matching Gmail identity and is not appropriate for this single-user application.

## Production verification

The production URL is:

```text
https://lifegrid.costineest.workers.dev
```

Verification completed on 2026-08-31:

1. An unauthenticated private session was redirected to the Cloudflare Access login page before LifeGrid loaded.
2. Access accepted `mail.la.costi@gmail.com` and delivered a fresh one-time PIN immediately.
3. The PIN completed authentication and allowed the protected application to open.
4. A normal browser session was also verified successfully after its stale Access state cleared.

This confirms the destination, identity provider, exact-email allow policy, OTP delivery, and Access session flow. At that time, a read-only deployment-history check found that production deployments ended on 2026-08-30, before the independent JWT verifier was implemented. GitHub Actions run `33441076345` subsequently deployed commit `a35331b` and Cloudflare version `91347d87-d549-46b5-b092-b6bf218d2b7c` successfully on 2026-09-01. The authenticated browser checklist still needs to be repeated against that deployed version.

## OTP and session troubleshooting

If Access displays **Enter your code** but no email arrives:

1. Confirm the application still has an active `Allow` policy using **Emails** with the exact address `mail.la.costi@gmail.com`.
2. Do not use **Emails ending in** with a complete address and do not substitute the broad `gmail.com` domain.
3. Close old Access tabs, wait briefly for policy propagation, and request one fresh code from a private browser session.
4. Search the mailbox, Spam, and All Mail for messages from `noreply@notify.cloudflare.com`.
5. Remember that requesting another PIN invalidates the previous PIN and each code expires after ten minutes.
6. Check [Cloudflare Status](https://www.cloudflarestatus.com/) if the dashboard reports an Access degradation.
7. If one address consistently fails while another allowed address succeeds, contact Cloudflare Support to check whether the failing recipient is on an email suppression list.

Cloudflare intentionally shows a generic message saying that a code was sent even when an identity does not match an allow policy. Merely requesting a PIN without submitting it also does not create a completed Access authentication event.

A service worker registered for `lifegrid.costineest.workers.dev` cannot control the separate `lifegrid-costi.cloudflareaccess.com` login origin. If private browsing works but a normal window does not, stale Access cookies or an old login session are more likely than the LifeGrid service worker. Clear only the Access-domain cookies first. Clearing all LifeGrid site data can also delete unsynchronized IndexedDB data, so confirm the sidebar reports `Synced` before broader storage cleanup.

## Implementation steps

1. Inspect the current Worker, Wrangler configuration, package metadata, tests, and Cloudflare documentation.
2. Install the `jose` dependency recommended by Cloudflare's Worker example.
3. Add a dedicated Access authentication module.
4. Preserve trusted local `ctx.access` behavior for `wrangler dev`.
5. Add production JWT verification through remote JWKS.
6. Add the stable team domain to Wrangler configuration while leaving AUD unset.
7. Integrate structured authentication errors into the API response boundary.
8. Generate temporary RS256 keys and signed tokens only inside automated tests.
9. Test valid identity, wrong audience, missing configuration, and missing token behavior.
10. Build and validate without deployment.

## Commands executed

### 1. Inspect the authentication implementation and documentation

```sh
git status --short
sed -n '1,420p' worker/index.js
sed -n '1,240p' wrangler.jsonc
sed -n '1,260p' package.json
rg --files -g '.gitignore' -g 'package-lock.json' -g 'AGENTS.md'
sed -n '1,320p' docs/cloudflare-setup.md
sed -n '1,280p' docs/worker-api.md
```

Result: confirmed that data routes relied exclusively on `ctx.access`, the team domain and production AUD were absent, and the project had no runtime dependency for JWT verification.

### 2. Install the JWT verification dependency

```sh
npm install jose
```

Recorded result on 2026-08-31: installed `jose@6.2.10`, created the npm lockfile, audited two packages, and reported zero vulnerabilities.

Package metadata was then inspected with:

```sh
sed -n '1,120p' package.json
sed -n '1,80p' package-lock.json
sed -n '1,160p' tests/worker-api.test.mjs
cat .gitignore
```

### 3. Run the first implementation validation

```sh
for file in js/*.js worker/*.js scripts/*.mjs tests/*.mjs sw.js; do
  node --check "$file" || exit 1
done
npm test
npm run build
git diff --check
```

Recorded result on 2026-08-31: syntax checks passed, all 22 automated tests passed with zero failures, the static build completed, and the whitespace check passed.

### 4. Run final validation

```sh
npm test
npm run build
npx --yes wrangler@latest deploy --dry-run
git diff --check
git status --short
```

Recorded result on 2026-08-31:

- all 22 automated tests passed with zero failures;
- the static build completed;
- Wrangler `4.127.1` bundled the Worker with `jose`, read 15 static assets, and reported `DB`, `ASSETS`, and `TEAM_DOMAIN`;
- `POLICY_AUD` was intentionally absent from the dry-run bindings;
- dry-run exited without uploading;
- the whitespace check passed;
- Git listed only the intended authentication code, dependency metadata, tests, configuration, and documentation changes.

### 5. Verify Wrangler's local Access simulation

```sh
npm run dev
curl -sS -o /dev/null -w 'health=%{http_code}\n' http://localhost:8787/api/health
curl -sS -o /dev/null -w 'key_config=%{http_code}\n' http://localhost:8787/api/key-config
curl -sS -o /dev/null -w 'profile=%{http_code}\n' http://localhost:8787/api/profile
```

Recorded result on 2026-08-31: Wrangler explicitly used local D1 and loaded `TEAM_DOMAIN`; the public health route, authenticated key-configuration route, and authenticated profile route each returned `200`. The server was then stopped normally. These were read-only requests.

### 6. Add and validate the production application audience

The operator created the Worker Access application and supplied its generated AUD. It was added to `wrangler.jsonc`, then validated with:

```sh
npm test
npm run build
npx --yes wrangler@latest deploy --dry-run
git diff --check
git status --short
```

Recorded result on 2026-08-31: all 22 tests passed, the static build completed, and Wrangler `4.127.1` reported `DB`, `ASSETS`, `TEAM_DOMAIN`, and `POLICY_AUD`. Dry-run exited without uploading, the whitespace check passed, and Git listed only the AUD configuration and documentation updates.

### 7. Reconcile documentation with production verification

After the operator corrected the exact-email policy and verified OTP login in private and normal browser sessions, the repository documentation was inspected with:

```sh
git status --short
rg -n "Access|OTP|one-time|Email domain|Emails|cookie|private|incognito|suppression|white-unit|lifegrid-costi" README.md docs wrangler.jsonc
rg -n "pending|remain|unchanged|not configured|not activate|not deploy|After the final deployment|production migration|Access activation|final deployment|planned maintenance" README.md docs/*.md
sed -n '1,280p' docs/cloudflare-access.md
sed -n '1,250p' docs/cloudflare-setup.md
sed -n '1,120p' README.md
sed -n '205,255p' docs/d1-data-model.md
sed -n '175,215p' docs/worker-api.md
sed -n '230,265p' docs/browser-sync.md
cat wrangler.jsonc
npx --yes wrangler@latest deployments list
```

Result: the review found stale pre-production boundary statements in the README and four implementation documents. The deployment-history command reported four production deployments on 2026-08-30, with the latest at `2026-08-30T21:57:28.104Z` using version `0a5aeb64-399b-4db1-aa61-50a70b79bf75`. No deployment dated after the 2026-08-31 JWT implementation was present. Documentation was updated to preserve the historical stage results, record the completed Access edge verification, and keep deployment of the JWT-hardened repository version explicitly pending.

Later verification on 2026-09-01 used `gh run view 33441076345 --log`. It confirmed that Wrangler `4.127.1` deployed commit `a35331b`, both Access variables, the D1 and Assets bindings, and Cloudflare version `91347d87-d549-46b5-b092-b6bf218d2b7c`. The workflow exposed no credential value.

## Production boundary

The initial JWT implementation stage did not activate Access, deploy the Worker, or change production D1 data. The operator subsequently created the Worker Access application, supplied its public AUD, activated the exact-email allow policy, and verified OTP authentication in front of the existing production deployment.

Local development continues through `ctx.access`. The JWT-hardened repository version is now deployed, so production data routes independently accept only a trusted platform identity or an application JWT matching both the configured issuer and AUD. The deployment log confirms the code and variables reached Cloudflare; a fresh authenticated browser test remains required to mark runtime acceptance complete.

## Official references

- [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
- [Validate Access JWTs](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
- [Access application token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/)
- [One-time PIN login](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)
- [Access troubleshooting](https://developers.cloudflare.com/cloudflare-one/troubleshooting/access/)
- [`jose` documentation](https://github.com/panva/jose)
