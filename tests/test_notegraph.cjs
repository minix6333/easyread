// 關聯圖的資料：筆記、文件、標籤的點和線；只看附近。  node --test tests/test_notegraph.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.PR = {};
require(path.join(__dirname, "../easyread/web/js/common/notegraph.js"));
const D = globalThis.PR.noteGraphData;
const notes = [{ id: "a", title: "甲", links: ["n:b", "p:x", "n:gone"], papers: ["x"], tags: ["AI"] }, { id: "b", title: "乙", links: ["n:a"], tags: ["ai"] }, { id: "c", title: "丙", links: [] }], papers = [{ id: "x", label: "論文" }, { id: "y", label: "沒人連" }];
test("連到的文件才出現；同一對只有一條線；不存在的筆記不算", () => {
  const g = D(notes, papers, {});
  assert.deepEqual(g.nodes.map((n) => n.id), ["n:a", "n:b", "n:c", "p:x"]);
  assert.equal(g.edges.length, 2);
  assert.equal(g.nodes[0].deg, 2); assert.equal(g.nodes[2].deg, 0);
});
test("標籤不分大小寫是同一個點；可以不看文件", () => {
  const g = D(notes, papers, { tags: true, papers: false });
  assert.deepEqual(g.nodes.map((n) => n.id), ["n:a", "n:b", "n:c", "t:ai"]);
  assert.equal(g.nodes[3].deg, 2);
});
test("只看附近：兩步以內，孤島拿掉", () => {
  const g = D(notes, papers, { near: "n:b" });
  assert.deepEqual(g.nodes.map((n) => n.id).sort(), ["n:a", "n:b", "p:x"]);
  assert.ok(g.edges.every(([a, b]) => a < g.nodes.length && b < g.nodes.length));
});
