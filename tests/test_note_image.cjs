// 筆記的圖片：Markdown ⇄ 設定、同一排怎麼分寬度。  node --test tests/test_note_image.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.PR = {};
require(path.join(__dirname, "../easyread/web/js/common/note-image.js"));
const I = globalThis.PR.nImg;
test("讀得懂：圖說、寬度、靠邊、裁切；以前的 ![50%] 也認得", () => {
  assert.deepEqual(I.parse("![](clips/a.png)"), [{ cap: "", src: "clips/a.png" }]);
  assert.deepEqual(I.parse("![50%](clips/a.png)"), [{ cap: "", src: "clips/a.png", w: 50 }]);
  assert.deepEqual(I.parse("![架構圖|60%|left|crop=.1,.2,.5,.6|rot=90|frame](clips/a.png) ![b](clips/b.png)"), [{ cap: "架構圖", src: "clips/a.png", w: 60, a: "left", crop: [0.1, 0.2, 0.5, 0.6], rot: 90, style: "frame" }, { cap: "b", src: "clips/b.png" }]);
  assert.equal(I.parse("![x|grid](a) ![y](b)")[0].layout, "grid");
});
test("寫回去再讀還是一樣，圖說裡的符號不會弄壞格式", () => {
  const l = [{ cap: "甲", src: "clips/a.png", w: 33.3, style: "shadow", layout: "slide", o: "clips/z.png" }, { cap: "", src: "/read/abc123#page=4", a: "right" }];
  assert.deepEqual(I.parse(I.text(l)), l);
  assert.equal(I.text([{ cap: "a|b]c", src: "clips/a.png" }]), "![a b c](clips/a.png)");
  assert.equal(I.text([{ cap: "", src: "clips/a.png" }]), "![](clips/a.png)");
});
test("同一排：沒指定就照長寬比分成一樣高；指定的照指定，加起來不超過 100", () => {
  const w = I.widths([{}, {}], [2, 1]);
  assert.ok(Math.abs(w[0] - 66.667) < 0.01 && Math.abs(w[1] - 33.333) < 0.01);
  assert.deepEqual(I.widths([{ w: 40 }], [1]), [40]);
  assert.deepEqual(I.widths([{}], [1]), [100]);
  assert.deepEqual(I.widths([{ w: 60 }, {}], [1, 1]), [60, 40]);
  assert.ok(I.widths([{ w: 90 }, { w: 90 }], [1, 1]).reduce((a, b) => a + b) <= 100.001);
});
