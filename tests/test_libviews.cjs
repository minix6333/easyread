// 主頁清單：篩選、分組。  node --test tests/test_libviews.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.PR = {};
require(path.join(__dirname, "../easyread/web/js/library/views.js"));
const V = globalThis.PR.libViews;
const I = (id, o) => Object.assign({ id, status: "unread", kind: "paper", year: "2026", notes: 0, highlights: 0, tags: [], done_pages: 0 }, o);
const list = [I("a", { status: "reading", tags: ["X", "Y"], notes: 2 }), I("b", { kind: "slides", year: "", starred: true }), I("c", { status: "done", tags: ["Y"], year: "2025", last_opened: "2026-12-01T00:00" })];
const ids = (f) => list.filter((i) => V.match(i, f)).map((i) => i.id).join("");
test("篩選：同一類是「或」、不同類是「且」；空的就是全部", () => {
  assert.equal(ids({}), "abc"); assert.equal(ids({ status: ["reading", "done"] }), "ac"); assert.equal(ids({ status: ["reading", "done"], year: ["2025"] }), "c");
  assert.equal(ids({ has: ["notes"] }), "a"); assert.equal(ids({ has: ["nonotes", "star"] }), "b"); assert.equal(ids({ has: ["nocat"] }), "b"); assert.equal(ids({ kind: ["slides"] }), "b");
});
test("分組：分類照側欄的順序、沒放分類的最後；一份在兩個分類就出現兩次；狀態照在讀、未讀、已讀", () => {
  assert.deepEqual(V.groups(list, "cat", ["Y", "X"]).map((g) => [g.key, g.items.map((i) => i.id).join("")]), [["Y", "ac"], ["X", "a"], ["", "b"]]);
  assert.deepEqual(V.groups(list, "status").map((g) => g.key), ["reading", "unread", "done"]);
  assert.deepEqual(V.groups(list, "year").map((g) => g.key), ["2026", "2025", ""]);
  assert.equal(V.groups(list, "").length, 1);
});
