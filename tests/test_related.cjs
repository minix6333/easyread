// 相關段落：一塊要剪多大（reader/related.js）。  node --test tests/test_related.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = {}, ctx = { window: { PR }, Math }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/reader/related.js"), "utf8"), ctx);
test("雙欄的一段：放大到剛好滿寬，左右各留一點", () => {
  const c = PR.relatedCrop([0.52, 0.3, 0.9, 0.36], 1.29, 320); assert.ok(Math.abs(c.w * (0.38 + 0.036) - 320) < 0.5); assert.ok(c.x < 0 && c.y < 0); assert.ok(c.tall >= 46 && c.tall <= 190);
});
test("很窄的字不會放得太大；很高的只剪上面那一截；沒有位置就剪上面", () => {
  assert.ok(PR.relatedCrop([0.4, 0.5, 0.45, 0.52], 1.29, 320).w <= 320 / 0.34 + 1); assert.equal(PR.relatedCrop([0.1, 0.1, 0.9, 0.9], 1.29, 320).tall, 190);
  const c = PR.relatedCrop(null, 0.75, 300); assert.ok(Number.isFinite(c.w) && Number.isFinite(c.tall)); const e = PR.relatedCrop([0, 0, 1, 0.05], 1.4, 300); assert.equal(e.x + 0, 0); assert.ok(e.w >= 299);
});
test("擺的位置：放得下就不動；差一點就請頁面往左讓；滿版才疊在上面", () => {
  const a = PR.relatedPlace(0, 1700, 300, 900); assert.deepEqual([a.over, a.shift], [false, 0]); assert.ok(a.x >= 1200 && a.x + a.w <= 1700);
  const b = PR.relatedPlace(0, 1470, 225, 1030); assert.equal(b.over, false); assert.ok(b.shift > 0 && b.shift <= 215 && b.x + b.w <= 1470 && b.x > 225 + 1030 - b.shift);
  const c = PR.relatedPlace(0, 1000, 12, 976); assert.deepEqual([c.over, c.shift], [true, 0]); assert.ok(c.x + c.w <= 1000);
});
