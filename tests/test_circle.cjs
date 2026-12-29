// 湊近看的純函式：圈起來的筆跡收成哪個框（circle.js）、表格貼進試算表（circle.js）、放大鏡的位置（loupe.js）、夾頁（pageclips.js）。  node --test tests/test_circle.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = {}, ctx = { window: { PR }, PR, Math }; vm.createContext(ctx);
for (const f of ["circle", "loupe", "pageclips"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/reader", f + ".js"), "utf8"), ctx);
const ring = (x0, y0, x1, y1, n = 40) => Array.from({ length: n }, (_, i) => { const a = (i / (n - 1)) * 6.2; return [(x0 + x1) / 2 + (Math.cos(a) * (x1 - x0)) / 2, (y0 + y1) / 2 + (Math.sin(a) * (y1 - y0)) / 2]; });
const LINES = Array.from({ length: 10 }, (_, i) => ({ x0: 0.15, x1: 0.85, y0: 0.5 + i * 0.02, y1: 0.514 + i * 0.02 })), near = (a, b, e) => a.every((v, i) => Math.abs(v - b[i]) <= (e || 0.012)), J = (x) => JSON.parse(JSON.stringify(x));

test("圈到圖：框整張圖；圈到好幾塊小圖：全部框起來", () => {
  const f = [0.2, 0.1, 0.8, 0.3];
  assert.deepEqual(J(PR.lassoRect(ring(0.16, 0.08, 0.83, 0.33), LINES, [f])), { rect: f, kind: "fig" });
  const two = PR.lassoRect(ring(0.1, 0.05, 0.9, 0.35), LINES, [[0.16, 0.1, 0.45, 0.3], [0.5, 0.1, 0.84, 0.3]]);
  assert.equal(two.kind, "fig"); assert.ok(near(two.rect, [0.16, 0.1, 0.84, 0.3]));
});
test("圈到字：貼著圈到的那幾行，一行只圈到一半就只算那一半", () => {
  const t = PR.lassoRect(ring(0.1, 0.535, 0.9, 0.6), LINES, []);
  assert.equal(t.kind, "text"); assert.ok(t.rect[0] > 0.13 && t.rect[2] < 0.87 && t.rect[1] >= 0.53 && t.rect[3] <= 0.61, JSON.stringify(t.rect));
  const half = PR.lassoRect(ring(0.12, 0.515, 0.4, 0.58), LINES, []);
  assert.equal(half.kind, "text"); assert.ok(half.rect[2] < 0.46, JSON.stringify(half.rect));
});
test("點一下：點到圖就整張圖，點到字就那一段，點到空的就附近一塊", () => {
  assert.equal(PR.lassoRect([[0.5, 0.2]], LINES, [[0.2, 0.1, 0.8, 0.3]]).kind, "fig");
  const para = PR.lassoRect([[0.5, 0.547]], LINES.concat({ x0: 0.15, x1: 0.85, y0: 0.8, y1: 0.814 }), []);
  assert.equal(para.kind, "text"); assert.ok(near(para.rect, [0.15, 0.5, 0.85, 0.694], 0.02), JSON.stringify(para.rect));
  const none = PR.lassoRect([[0.5, 0.05]], LINES, []); assert.equal(none.kind, "box"); assert.ok(none.rect[0] < 0.5 && none.rect[2] > 0.5 && none.rect[1] >= 0);
});
test("什麼都沒有的地方：就是圈的那個範圍，不會跑出頁面", () => assert.ok(near(PR.lassoRect(ring(0.6, 0.8, 1.2, 0.95), LINES, []).rect, [0.6, 0.8, 1, 0.95])));
test("Markdown 表格 → 貼進試算表", () => assert.equal(PR.tableTsv("| 方法 | mAP |\n|---|:--:|\n| a\\|b | **51.5** |"), "方法\tmAP\na|b\t51.5"));
test("放大鏡：游標指的那一點永遠在鏡片正中間", () => {
  const r = { left: 100, top: 50, width: 600, height: 800 }, v = PR.loupeView(r, 400, 250, 3, 200);
  assert.equal(v.left + (400 - 100) * 3, 100); assert.equal(v.top + (250 - 50) * 3, 100); assert.equal(v.w, 1800);
});
test("夾頁：再夾一次放開；滿了擠掉最舊的；來回翻", () => {
  let l = PR.clipToggle([], { p: 3, y: 0.1 }); l = PR.clipToggle(l, { p: 9, y: 0 }); assert.deepEqual(J(l.map((c) => c.p)), [3, 9]);
  assert.deepEqual(J(PR.clipToggle(l, { p: 3, y: 0.5 }).map((c) => c.p)), [9]);
  let full = []; for (let i = 1; i <= 8; i++) full = PR.clipToggle(full, { p: i, y: 0 }); assert.deepEqual(J(full.map((c) => c.p)), [3, 4, 5, 6, 7, 8]);
  assert.equal(PR.clipNext(l, 20, null).p, 9); assert.equal(PR.clipNext(l, 9, { p: 20, y: 0 }).p, 20); assert.equal(PR.clipNext(l, 9, null).p, 3); assert.equal(PR.clipNext([], 1, null), null);
});
