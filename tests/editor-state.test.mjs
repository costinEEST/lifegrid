import assert from "node:assert/strict";
import test from "node:test";
import { editorRefreshAction } from "../js/editor-state.js";

test("preserves an unsaved draft when the same day is refreshed", () => {
  assert.equal(editorRefreshAction({
    editorDate: "2026-09-02",
    nextDate: "2026-09-02",
    dirty: true
  }), "preserve");
});

test("reloads saved content when the same day is refreshed", () => {
  assert.equal(editorRefreshAction({
    editorDate: "2026-09-02",
    nextDate: "2026-09-02",
    dirty: false
  }), "load");
});

test("saves a changed previous day before loading a new day", () => {
  assert.equal(editorRefreshAction({
    editorDate: "2026-09-01",
    nextDate: "2026-09-02",
    dirty: true
  }), "save-and-load");
});

test("loads a new day directly when the previous day was already saved", () => {
  assert.equal(editorRefreshAction({
    editorDate: "2026-09-01",
    nextDate: "2026-09-02",
    dirty: false
  }), "load");
});
