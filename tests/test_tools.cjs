// 閱讀頁的工具：頁面牆的篩選、閱讀尺的行、朗讀的斷句。  node --test tests/test_tools.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
const dir = path.join(__dirname, "..", "easyread", "web", "js", "reader");
globalThis.PR = {};
require(path.join(dir, "wall.js")); require(path.join(dir, "focusread.js")); require(path.join(dir, "speech.js"));
const PR = globalThis.PR;

test("頁面牆：每個詞都要有、條件要符合", () => {
  const i = { text: "support vector machine 最大間隔", notes: 1, ink: 0 };
  assert.ok(PR.wallMatch(i, "vector 間隔", "all"));
  assert.ok(!PR.wallMatch(i, "vector forest", "all"));
  assert.ok(PR.wallMatch(i, "", "notes"));
  assert.ok(!PR.wallMatch(i, "", "ink"));
});

const L = (x0, y0, x1, y1) => ({ x0, y0, x1, y1 });
test("閱讀尺：吸到最近的一行，往下數幾行；雙欄只算同一欄", () => {
  const two = [L(.1, .1, .45, .12), L(.1, .13, .45, .15), L(.1, .16, .45, .18), L(.55, .1, .9, .12), L(.55, .13, .9, .15)];
  const a = PR.rulerBand(two, .2, .135, 2);
  assert.equal(a.i, 1);
  assert.deepEqual(a.box, [.1, .13, .45, .18]);
  assert.deepEqual(PR.rulerBand(two, .7, .11, 9).box, [.55, .1, .9, .15]);
  assert.equal(PR.rulerBand([], .5, .5, 1), null);
});
test("閱讀尺：同一行拆成兩段的只算一行；隔很遠的不連在一起", () => {
  const s = [L(.1, .1, .3, .12), L(.32, .1, .5, .12), L(.1, .13, .5, .15), L(.1, .4, .5, .42)];
  assert.deepEqual(PR.rulerFrom(s, 2, 3), [.1, .13, .5, .15]);
});

const mk = (rows) => {  // 一行一行的字 → 朗讀用的行和字元
  const chars = [], lines = [];
  rows.forEach(([t, y, h = .02, x = .1]) => { const items = []; [...t].forEach((c, k) => { items.push(chars.length); chars.push([c, x + k * .01, y, x + (k + 1) * .01, y + h]); }); lines.push({ items, x0: x, y0: y, x1: x + t.length * .01, y1: y + h }); });
  return [lines, chars];
};
test("朗讀：跨行的句子接起來，斷字接回去，縮寫不斷", () => {
  const s = PR.speechSentences(...mk([["We use post-", .1], ["training (Smith et al. 2020) here. The next one", .125], ["is Fig. 3 of e.g. A.", .15]]));
  assert.deepEqual(s.map((x) => x.text), ["We use posttraining (Smith et al. 2020) here.", "The next one is Fig. 3 of e.g. A."]);
  for (const x of s) assert.equal(x.map.length, x.text.length);
});
test("朗讀：標題、清單各自一句，頁碼不唸，中文照句號斷", () => {
  const s = PR.speechSentences(...mk([["Big Title", .05, .05], ["• first item", .15], ["• second item", .18], ["今天講分群。明天講分類。", .3], ["40", .95]]));
  assert.deepEqual(s.map((x) => x.text), ["Big Title", "• first item", "• second item", "今天講分群。", "明天講分類。"]);
});
test("朗讀：正在唸的那個詞", () => {
  assert.deepEqual(PR.wordAt("hello world", 6), [6, 11]);
  assert.deepEqual(PR.wordAt("分群演算法", 1), [1, 2]);
  assert.deepEqual(PR.wordAt("abc def", 0, 3), [0, 3]);
});
