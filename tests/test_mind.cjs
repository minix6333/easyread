// 心智圖：排位置、變大綱、從筆記變成樹；AI 重點：一句話在頁面上的哪裡。  node --test tests/test_mind.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.PR = {};
require(path.join(__dirname, "../easyread/web/js/common/mind.js")); require(path.join(__dirname, "../easyread/web/js/reader/insight.js"));
const PR = globalThis.PR;
const T = (t, ...c) => (c.length ? { t, c } : { t });
const big = T("中心", T("A", T("a1"), T("a2"), T("a3")), T("B", T("b1", T("b11"), T("b12"))), T("C"), T("D", T("d1"), T("d2")));
const size = (n, d) => (d ? [100, 30] : [160, 50]);

test("排位置：誰都不重疊，子節點在外側，中心在正中間", () => {
  const L = PR.mindLayout(big, size);
  assert.equal(L.nodes.length, 13); assert.equal(L.edges.length, 12);
  for (const a of L.nodes) for (const b of L.nodes) if (a !== b) assert.ok(a.x + a.w <= b.x + 0.01 || b.x + b.w <= a.x + 0.01 || a.y + a.h <= b.y + 0.01 || b.y + b.h <= a.y + 0.01, a.node.t + " 疊到 " + b.node.t);
  for (const [a, b] of L.edges) assert.ok(b.side > 0 ? b.x >= a.x + a.w * 0.5 : b.x + b.w <= a.x + a.w * 0.5);
  assert.deepEqual([...new Set(L.nodes.filter((n) => n.depth === 1).map((n) => n.side))].sort(), [-1, 1]);
  const c = L.nodes[0]; assert.equal(c.x + c.w / 2, 0);
});
test("收起來：底下的不見了，記著藏了幾個", () => {
  const L = PR.mindLayout(big, size, new Set(["0.1"]));
  assert.equal(L.nodes.length, 10);
  assert.equal(L.nodes.find((n) => n.id === "0.1").hidden, 3);
});
test("大綱 ↔ 樹", () => {
  const md = PR.mindMarkdown({ t: "題", s: "說明", c: [{ t: "甲", s: "是", p: 3, c: [{ t: "乙" }] }] }, (p) => "[p." + p + "](x)");
  assert.equal(md, "# 題\n\n說明\n\n- **甲**：是 [p.3](x)\n  - 乙");
  const r = PR.mindFromMarkdown("# 標題\n\n開頭\n\n## 一\n第一段。\n- 甲\n  - 甲一\n- **乙** [連結](http://x)\n\n## 二\n```\n- 不算\n```\n### 二之一\n1. 丙");
  assert.equal(r.t, "標題"); assert.equal(r.s, "開頭");
  assert.deepEqual(r.c.map((x) => x.t), ["一", "二"]);
  assert.equal(r.c[0].s, "第一段。");
  assert.deepEqual(r.c[0].c.map((x) => x.t), ["甲", "乙 連結"]);
  assert.equal(r.c[0].c[0].c[0].t, "甲一");
  assert.equal(r.c[1].c[0].c[0].t, "丙");
});
test("一句原文在頁面的哪些字：斷字、連字、大小寫、空白都不管", () => {
  const chars = [..."We pro-", ..."pose Aﬁne"].map((c, i) => [c, i * 0.05 % 0.4, i < 7 ? 0.1 : 0.13, i * 0.05 % 0.4 + 0.04, i < 7 ? 0.12 : 0.15]);
  const idx = PR.quoteAt(chars, "we propose a fine");
  assert.equal(idx[0], 0); assert.equal(idx[idx.length - 1], chars.length - 1);
  assert.equal(PR.quoteAt(chars, "nothing here"), null);
  assert.equal(PR.lineBoxes(chars, PR.quoteAt(chars, "We pro")).length, 1);
});
