import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, createApiClient } from "../js/api.js";

test("API client sends encrypted JSON with same-origin credentials", async () => {
  let captured;
  const client = createApiClient(async (path, options) => {
    captured = { path, options };
    return Response.json({ profile: { revision: 1 } }, { status: 201 });
  });
  const encrypted = { ciphertext: "YQ==", iv: "AAAAAAAAAAAAAAAA", encryptionVersion: 1 };
  const result = await client.putProfile({ expectedRevision: null, encrypted });
  assert.equal(captured.path, "/api/profile");
  assert.equal(captured.options.method, "PUT");
  assert.equal(captured.options.credentials, "same-origin");
  assert.equal(captured.options.headers["content-type"], "application/json");
  assert.deepEqual(JSON.parse(captured.options.body), { expectedRevision: null, encrypted });
  assert.equal(result.profile.revision, 1);
});

test("API client preserves structured revision conflicts", async () => {
  const client = createApiClient(async () => Response.json({
    error: {
      code: "revision_conflict",
      message: "Entry has changed",
      details: { currentRevision: 4 }
    }
  }, { status: 409 }));
  await assert.rejects(
    () => client.getEntry("2026-08-30"),
    error => error instanceof ApiError
      && error.status === 409
      && error.code === "revision_conflict"
      && error.details.currentRevision === 4
  );
});

test("API client converts fetch failures into retryable network errors", async () => {
  const client = createApiClient(async () => { throw new TypeError("offline"); });
  await assert.rejects(
    () => client.getChanges(0),
    error => error instanceof ApiError && error.status === 0 && error.code === "network_error"
  );
});
