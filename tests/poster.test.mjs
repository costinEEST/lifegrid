import test from "node:test";
import assert from "node:assert/strict";
import { buildPosterGrid } from "../js/poster.js";

function squareCount(path) {
  return (path.match(/M/g) || []).length;
}

test("builds a compact printable grid with a practical B0 cell size", () => {
  const poster = buildPosterGrid("2000-01-01", 90, "2026-08-31");
  assert.equal(poster.columns, 239);
  assert.equal(poster.rows, 138);
  assert.ok(poster.cell >= 4.5);
  assert.equal(squareCount(poster.paths.past) + squareCount(poster.paths.current) + squareCount(poster.paths.future), poster.total);
  assert.equal(squareCount(poster.paths.current), 1);
  assert.equal(squareCount(poster.paths.yearStart), 90);
});

test("preserves leap days in the continuous chronological grid", () => {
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
