import assert from "node:assert/strict";
import test from "node:test";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from "jose";
import {
  AccessAuthenticationError,
  requireAccessIdentity,
  verifyAccessJwt
} from "../worker/access.js";

const TEAM_DOMAIN = "https://lifegrid-costi.cloudflareaccess.com";
const POLICY_AUD = "lifegrid-test-audience";

async function signedToken(overrides = {}) {
  const { privateKey, publicKey } = await generateKeyPair("RS256");
  const publicJwk = await exportJWK(publicKey);
  publicJwk.kid = "test-key";
  publicJwk.alg = "RS256";
  publicJwk.use = "sig";
  const token = await new SignJWT({
    email: "owner@example.test",
    type: "app",
    ...overrides
  })
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(TEAM_DOMAIN)
    .setAudience(POLICY_AUD)
    .setSubject("test-user")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey);
  return { token, keySet: createLocalJWKSet({ keys: [publicJwk] }) };
}

test("accepts Wrangler's local ctx.access identity without production variables", async () => {
  const identity = await requireAccessIdentity(new Request("http://localhost/api/profile"), {}, {
    access: { getIdentity: async () => ({ email: "developer@lifegrid.local" }) }
  });
  assert.equal(identity.email, "developer@lifegrid.local");
});

test("validates a signed Cloudflare Access application JWT", async () => {
  const { token, keySet } = await signedToken();
  const identity = await verifyAccessJwt(token, {
    TEAM_DOMAIN,
    POLICY_AUD
  }, keySet);
  assert.deepEqual(identity, { email: "owner@example.test", subject: "test-user" });
});

test("rejects a JWT issued for another Access audience", async () => {
  const { token, keySet } = await signedToken();
  await assert.rejects(
    () => verifyAccessJwt(token, { TEAM_DOMAIN, POLICY_AUD: "wrong-audience" }, keySet),
    error => error instanceof AccessAuthenticationError
      && error.status === 401
      && error.code === "unauthorized"
  );
});

test("fails closed when the production Access audience is missing", async () => {
  const { token, keySet } = await signedToken();
  await assert.rejects(
    () => verifyAccessJwt(token, { TEAM_DOMAIN }, keySet),
    error => error instanceof AccessAuthenticationError
      && error.status === 503
      && error.code === "access_not_configured"
  );
});

test("rejects a request without ctx.access or an Access JWT header", async () => {
  await assert.rejects(
    () => requireAccessIdentity(new Request("https://example.test/api/profile"), {
      TEAM_DOMAIN,
      POLICY_AUD
    }, {}),
    error => error instanceof AccessAuthenticationError && error.status === 401
  );
});
