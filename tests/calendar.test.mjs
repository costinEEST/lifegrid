import assert from "node:assert/strict";
import test from "node:test";
import {
  buildLifeGridGeometry,
  dateForDayIndex,
  dayIndexAtPoint,
  pointForDayIndex
} from "../js/calendar.js";
import { formatCalendarDate } from "../js/dates.js";

const geometry = buildLifeGridGeometry({
  birthDate: "2026-08-30",
  lifespan: 1,
  today: "2026-09-01",
  width: 900,
  height: 300,
  mobile: false
});

test("maps life-grid cells to stable calendar dates", () => {
  assert.equal(dateForDayIndex(geometry, 0), "2026-08-30");
  assert.equal(dateForDayIndex(geometry, 2), "2026-09-01");
  assert.equal(dateForDayIndex(geometry, geometry.total), null);
});

test("hit-tests cell centers and rejects the gaps between cells", () => {
  const point = pointForDayIndex(geometry, 2);
  assert.equal(dayIndexAtPoint(geometry, point.x, point.y), 2);
  assert.equal(dayIndexAtPoint(geometry, geometry.offsetX + geometry.cell + geometry.gap / 2, geometry.offsetY + geometry.cell / 2), -1);
  assert.equal(dayIndexAtPoint(geometry, -1, -1), -1);
});

test("formats civil dates in Romanian without timezone drift", () => {
  assert.equal(formatCalendarDate("2026-09-01", "ro-RO"), "Marți, 01 septembrie 2026");
});

test("keeps mobile cells measurable across a 90-year grid", () => {
  const mobile = buildLifeGridGeometry({
    birthDate: "2000-01-01",
    lifespan: 90,
    today: "2026-09-01",
    width: 320,
    height: 368,
    mobile: true
  });
  assert.ok(mobile.cell > 0);
  assert.ok(mobile.gridHeight <= mobile.height);
  assert.equal(dayIndexAtPoint(mobile, pointForDayIndex(mobile, mobile.total - 1).x, pointForDayIndex(mobile, mobile.total - 1).y), mobile.total - 1);
});
