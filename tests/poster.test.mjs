import test from "node:test";
import assert from "node:assert/strict";
import { buildPosterGrid, POSTER_COLUMNS } from "../js/poster.js";

function squareCount(path) {
  return (path.match(/M/g) || []).length;
}

test("builds one printable square for every day in the configured life", () => {
  const poster = buildPosterGrid("2000-01-01", 90, "2026-08-31");
  assert.equal(poster.rows, 90);
  assert.equal(poster.columns, POSTER_COLUMNS);
  assert.equal(squareCount(poster.paths.past) + squareCount(poster.paths.current) + squareCount(poster.paths.future), poster.total);
  assert.equal(squareCount(poster.paths.current), 1);
});

test("preserves leap days in their corresponding life-year rows", () => {
  const poster = buildPosterGrid("2000-01-01", 2, "2000-01-01");
  assert.equal(poster.total, 731);
  assert.equal(squareCount(poster.paths.current), 1);
  assert.equal(squareCount(poster.paths.future), 730);
});

test("does not draw a current-day marker beyond the configured lifespan", () => {
  const poster = buildPosterGrid("2000-01-01", 1, "2026-08-31");
  assert.equal(squareCount(poster.paths.past), poster.total);
  assert.equal(squareCount(poster.paths.current), 0);
  assert.equal(squareCount(poster.paths.future), 0);
});
