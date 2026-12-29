// 墨水動畫（reader/inkfx.js）的純函式：一條標記好幾行，每一行什麼時候畫。  node --test tests/test_inkfx.cjs
const test = require("node:test"), assert = require("node:assert"), path = require("path");
global.window = { PR: {} };
require(path.join(__dirname, "../easyread/web/js/reader/inkfx.js"));
const { inkPlan } = global.window.PR;
test("一行接一行，不重疊也不留空", () => {
  const p = inkPlan([400, 400, 200]);
  assert.equal(p.lines.length, 3);
  assert.equal(p.lines[0][0], 0);
  for (let i = 1; i < 3; i++) assert.ok(Math.abs(p.lines[i][0] - p.lines[i - 1][1]) <= 1);
  assert.ok(Math.abs(p.lines[2][1] - p.total) <= 1);
});
test("長的行畫比較久，速度一樣", () => { const p = inkPlan([600, 200]), a = p.lines[0][1] - p.lines[0][0], b = p.lines[1][1] - p.lines[1][0]; assert.ok(Math.abs(a / b - 3) < 0.1); });
test("一個字不會一閃就過，一整頁也不用等", () => { assert.ok(inkPlan([12]).total >= 170); assert.ok(inkPlan(Array(40).fill(700)).total <= 560); });
test("寬度是 0（還沒排版）也不會除以零", () => { const p = inkPlan([0, 0]); assert.ok(p.lines.every(([a, b]) => Number.isFinite(a) && Number.isFinite(b))); });
