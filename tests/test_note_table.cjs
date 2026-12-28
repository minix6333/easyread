// 筆記的表格：算式、換成圖表要的資料、刻度、排序。  node --test tests/test_note_table.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.PR = {};
require(path.join(__dirname, "../easyread/web/js/common/note-table.js"));
const T = globalThis.PR.nTable;
test("算式：=sum 加總上面那一欄；A1 的寫法、範圍、四則、中文的合計", () => {
  const rows = [["", "a", "b"], ["x", "1,200", "2"], ["y", "300", "3"], ["", "=sum", "=B2*C2+1"], ["", "=AVG(B2:B3)", "=合計(C2:C3)"], ["", "=(B2+B3)/C3^2", "=max"]];
  const v = T.calc(rows);
  assert.equal(v[3][1], 1500); assert.equal(v[3][2], 2401); assert.equal(v[4][1], 750); assert.equal(v[4][2], 5);
  assert.ok(Math.abs(v[5][1] - 1500 / 9) < 1e-9); assert.equal(v[1][1], null);
});
test("算式：互相繞圈、看不懂的不會卡住，算成 NaN", () => {
  const v = T.calc([["a", "b"], ["=B2", "=A2"], ["=1+", "=foo(3)"]]);
  assert.ok(Number.isNaN(v[1][0]) && Number.isNaN(v[1][1]) && Number.isNaN(v[2][1]));
});
test("圖表的資料：第一欄是類別，數字那幾欄各一組；不是數字的欄不算；空格是 null", () => {
  const d = T.series([["季", "營收", "備註", "成本"], ["Q1", "12", "好", "8"], ["Q2", "", "", "9%"]]);
  assert.deepEqual(d.cats, ["Q1", "Q2"]);
  assert.deepEqual(d.series, [{ name: "營收", data: [12, null] }, { name: "成本", data: [8, 9] }]);
  assert.deepEqual(T.series([["x", "v"], ["a", "1"], ["b", "=B2*3"], ["合計", "=sum"]]), { cats: ["a", "b"], series: [{ name: "v", data: [1, 3] }] });  // 合計那列不畫
});
test("刻度：從 0 開始、整齊的數字、蓋得住最大最小", () => {
  assert.deepEqual(T.ticks(0, 21), [0, 10, 20, 30]);
  const k = T.ticks(-3, 7); assert.ok(k[0] <= -3 && k[k.length - 1] >= 7 && k.includes(0));
  assert.deepEqual(T.ticks(0, 0), [0, 0.25, 0.5, 0.75, 1]);
});
test("排序：數字照大小、字照字；合計那一列留在最後", () => {
  const r = [["n", "v"], ["b", "10"], ["a", "9"], ["合計", "=sum"]];
  assert.deepEqual(T.sort(r, 1).map((x) => x[0]), ["n", "a", "b", "合計"]);
  assert.deepEqual(T.sort(r, 1, true).map((x) => x[0]), ["n", "b", "a", "合計"]);
  assert.deepEqual(T.sort(r, 0).map((x) => x[0]), ["n", "a", "b", "合計"]);
});
