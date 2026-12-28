// 白板：存成 SVG 再讀回來、箭頭黏在圖形上、對齊、點到誰、斷行。  node --test tests/test_board.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.PR = {};
require(path.join(__dirname, "../easyread/web/js/common/board.js"));
const B = globalThis.PR.board;
const R = (id, x, y, w, h, o) => Object.assign({ id, t: "rect", x, y, w, h, c: "blue" }, o);
test("存成 SVG 再讀回來一模一樣；字裡有 < & 引號也不會壞", () => {
  const d = { v: 1, paper: "dark", els: [R("a", 0, 0, 100, 50, { txt: 'x < y & "z"' }), { id: "p", t: "pen", p: [[0, 0], [5, 5], [9, 2]], c: "red", sw: 5 }] };
  const s = B.svg(d);
  assert.ok(s.includes('data-foli-board="1"') && !/<script/i.test(s));
  assert.deepEqual(B.read(s), d);
  assert.equal(B.read("<svg></svg>"), null);
});
test("箭頭黏在兩個圖形上：兩頭落在邊上（往外 5），圖形搬走就跟著", () => {
  const a = R("a", 0, 0, 100, 100), b = R("b", 300, 0, 100, 100), e = { t: "arrow", a: "a", b: "b", x: 0, y: 0, x2: 0, y2: 0 };
  assert.deepEqual(B.ends(e, { a, b }), [105, 50, 295, 50]);
  b.x = 500; assert.deepEqual(B.ends(e, { a, b }), [105, 50, 495, 50]);
  assert.deepEqual(B.ends({ t: "line", x: 1, y: 2, x2: 3, y2: 4 }, {}), [1, 2, 3, 4]);
});
test("對齊：差一點點就吸過去，太遠不動", () => {
  const s = B.snap({ x: 103, y: 40, w: 50, h: 50 }, [{ x: 100, y: 200, w: 80, h: 20 }], 6);
  assert.equal(s.dx, -3); assert.equal(s.gx, 100); assert.equal(s.dy, 0); assert.equal(s.gy, null);
});
test("點到誰：空心的方框要點在邊上，有底色的裡面也算；筆跡照距離", () => {
  assert.equal(B.hit(R("a", 0, 0, 100, 100), 50, 50, 5), false);
  assert.equal(B.hit(R("a", 0, 0, 100, 100), 2, 50, 5), true);
  assert.equal(B.hit(R("a", 0, 0, 100, 100, { f: "soft" }), 50, 50, 5), true);
  assert.equal(B.hit({ t: "pen", p: [[0, 0], [100, 0]], sw: 2 }, 50, 4, 5), true);
  assert.equal(B.hit({ t: "pen", p: [[0, 0], [100, 0]], sw: 2 }, 50, 14, 5), false);
});
test("斷行：英文不從單字中間斷，中文照字斷，自己的換行留著", () => {
  assert.deepEqual(B.wrap("hello world", 10, 40), ["hello", "world"]);
  assert.deepEqual(B.wrap("一二三四五", 10, 30), ["一二三", "四五"]);
  assert.deepEqual(B.wrap("a\nb", 10, 100), ["a", "b"]);
});
