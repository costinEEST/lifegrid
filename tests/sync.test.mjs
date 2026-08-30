import assert from "node:assert/strict";
import test from "node:test";
import { sameEncrypted } from "../js/sync.js";

test("recognizes an already-uploaded encrypted payload", () => {
  const local = {
    ciphertext: "ciphertext",
    iv: "unique-iv",
    encryptionVersion: 1
  };
  assert.equal(sameEncrypted(local, { ...local }), true);
});

test("does not reconcile a genuinely different remote payload", () => {
  const local = {
    ciphertext: "local-ciphertext",
    iv: "unique-iv",
    encryptionVersion: 1
  };
  assert.equal(sameEncrypted(local, { ...local, ciphertext: "remote-ciphertext" }), false);
  assert.equal(sameEncrypted(local, { ...local, iv: "different-iv" }), false);
  assert.equal(sameEncrypted(local, { ...local, encryptionVersion: 2 }), false);
});
