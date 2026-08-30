import assert from "node:assert/strict";
import test from "node:test";
import { handleRequest } from "../worker/index.js";

const authenticatedContext = {
  access: {
    getIdentity: async () => ({ email: "developer@lifegrid.local" })
  }
};

test("allows the unauthenticated health check", async () => {
  const env = {
    DB: { prepare: () => ({ first: async () => ({ 1: 1 }) }) }
  };
  const response = await handleRequest(new Request("https://example.test/api/health"), env);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, database: "connected" });
});

test("rejects data API requests without a Cloudflare Access identity", async () => {
  const response = await handleRequest(
    new Request("https://example.test/api/profile"),
    {
      DB: {},
      TEAM_DOMAIN: "https://lifegrid-costi.cloudflareaccess.com",
      POLICY_AUD: "test-audience"
    }
  );
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error.code, "unauthorized");
});

test("rejects an invalid journal date before querying D1", async () => {
  const response = await handleRequest(
    new Request("https://example.test/api/entries/2026-02-30"),
    { DB: {} },
    authenticatedContext
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_date");
});

test("rejects invalid sync pagination before querying D1", async () => {
  const response = await handleRequest(
    new Request("https://example.test/api/changes?cursor=-1&limit=101"),
    { DB: {} },
    authenticatedContext
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_pagination");
});

test("rejects a non-ISO client timestamp before querying D1", async () => {
  const response = await handleRequest(
    new Request("https://example.test/api/entries/2026-08-30", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        expectedRevision: null,
        timezone: "Europe/Bucharest",
        clientUpdatedAt: "today",
        encrypted: {
          ciphertext: "YQ==",
          iv: "AAAAAAAAAAAAAAAA",
          encryptionVersion: 1
        }
      })
    }),
    { DB: {} },
    authenticatedContext
  );
  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, "invalid_request");
});
