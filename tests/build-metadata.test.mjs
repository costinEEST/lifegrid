import assert from "node:assert/strict";
import test from "node:test";
import { createBuildMetadata } from "../scripts/build-metadata.mjs";

test("uses the workflow commit as the stable production version", () => {
  const metadata = createBuildMetadata({
    suppliedCommit: "a35331b9fb6a52a5268fccf40b107b5d0592dbd2",
    gitCommit: "ignored",
    dirty: true,
    now: 123
  });
  assert.equal(metadata.commit, "a35331b9fb6a52a5268fccf40b107b5d0592dbd2");
  assert.equal(metadata.shortCommit, "a35331b");
  assert.equal(metadata.cacheVersion, "a35331b");
});

test("marks local dirty builds and gives each cache a fresh version", () => {
  const metadata = createBuildMetadata({
    gitCommit: "1234567890abcdef",
    dirty: true,
    now: 456
  });
  assert.equal(metadata.shortCommit, "1234567-dirty");
  assert.equal(metadata.cacheVersion, "1234567-dirty-456");
});
