import assert from "node:assert/strict";
import test from "node:test";
import {
  createKeyConfig,
  decryptJson,
  encryptJson,
  unlockKey
} from "../js/crypto.js";

const password = "a long and unique test passphrase";

test("encrypts and decrypts a JSON payload", async () => {
  const { key } = await createKeyConfig(password);
  const encrypted = await encryptJson(key, { text: "private journal" }, "entry:2026-08-30");
  assert.deepEqual(await decryptJson(key, encrypted, "entry:2026-08-30"), { text: "private journal" });
});

test("uses a unique IV for every encryption", async () => {
  const { key } = await createKeyConfig(password);
  const first = await encryptJson(key, { text: "same text" }, "entry:2026-08-30");
  const second = await encryptJson(key, { text: "same text" }, "entry:2026-08-30");
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext, second.ciphertext);
});

test("unlocks the same non-extractable key from its public configuration", async () => {
  const { config } = await createKeyConfig(password);
  const key = await unlockKey(password, config);
  assert.equal(key.extractable, false);
  assert.deepEqual(key.usages.sort(), ["decrypt", "encrypt"]);
});

test("rejects an incorrect password", async () => {
  const { config } = await createKeyConfig(password);
  await assert.rejects(() => unlockKey("the wrong password", config));
});

test("rejects unsafe or unsupported key configuration", async () => {
  const { config } = await createKeyConfig(password);
  await assert.rejects(() => unlockKey(password, { ...config, iterations: 99_999 }));
  await assert.rejects(() => unlockKey(password, { ...config, iterations: 10_000_001 }));
  await assert.rejects(() => unlockKey(password, { ...config, hash: "SHA-1" }));
});

test("rejects modified ciphertext", async () => {
  const { key } = await createKeyConfig(password);
  const encrypted = await encryptJson(key, { text: "unaltered" }, "entry:2026-08-30");
  encrypted.ciphertext = `${encrypted.ciphertext.slice(0, -4)}AAAA`;
  await assert.rejects(() => decryptJson(key, encrypted, "entry:2026-08-30"));
});

test("binds ciphertext to its record context", async () => {
  const { key } = await createKeyConfig(password);
  const encrypted = await encryptJson(key, { text: "private" }, "entry:2026-08-30");
  await assert.rejects(() => decryptJson(key, encrypted, "entry:2026-08-31"));
});
