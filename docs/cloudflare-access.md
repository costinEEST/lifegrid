# Cloudflare Access authentication

This document describes LifeGrid's Cloudflare Access authentication boundary, JWT validation, dashboard configuration, and every command executed while implementing it.

## Table of contents

- [Scope](#scope)
- [Current Zero Trust organization](#current-zero-trust-organization)
- [Why JWT validation is required](#why-jwt-validation-is-required)
- [Authentication flow](#authentication-flow)
- [Configuration variables](#configuration-variables)
- [Failure behavior](#failure-behavior)
- [Dashboard procedure](#dashboard-procedure)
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
| Worker Access status | Policy created; final AUD deployment pending |
| Application AUD | `c1b646bb3621f45fc2fa108ba7f51d968b07043787b3e41c2f143e85291ba1e9` |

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

## Dashboard procedure

After deploying the fail-closed Worker version:

1. Open **Compute → Workers & Pages → lifegrid → Access**.
2. Select **Protect this Worker behind Access**.
3. Choose **All traffic** so production, previews, `workers.dev`, routes, and future custom domains require sign-in.
4. Under authentication policy, choose an allow rule restricted to the owner's Cloudflare account/email.
5. Review the session duration.
6. Apply Access.
7. Open **Zero Trust → Access controls → Applications**.
8. Configure the new `lifegrid` application and copy its AUD tag.
9. Add the reviewed AUD to `wrangler.jsonc` as `POLICY_AUD`.
10. Run tests and dry-run, then deploy the final configuration.
11. Visit the production URL in a private browser window and confirm Cloudflare login appears before LifeGrid.
12. Confirm authenticated API requests succeed and unauthenticated requests cannot reach the data API.

There is a short planned maintenance interval between applying Access and deploying the AUD: static assets are protected, while data endpoints remain fail-closed with `503` unless Cloudflare supplies `ctx.access` directly.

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

## Production boundary

The initial JWT implementation did not activate Access, deploy the Worker, or change production D1 data. The operator subsequently created the Worker Access application and supplied its public AUD for the final configuration. Production D1 data was not changed while adding the AUD.

Local development continues through `ctx.access`. After the final deployment, production data routes accept only a trusted platform identity or an application JWT matching both the configured issuer and AUD.

## Official references

- [Cloudflare Access for Workers](https://developers.cloudflare.com/workers/configuration/cloudflare-access/)
- [Validate Access JWTs](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
- [Access application token](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/application-token/)
- [`jose` documentation](https://github.com/panva/jose)
