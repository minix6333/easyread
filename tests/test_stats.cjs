// 統計頁的時間軸（library/stats.js）。  node --test tests/test_stats.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = {}, ctx = { window: { PR }, Math, Date }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/library/stats.js"), "utf8"), ctx);
const D = { "2026-11-30": [["a", 600, 0]], "2026-12-01": [["a", 60, 2], ["b", 0, 1]], "2026-12-20": [["c", 7200, 9]], "2026-12-21": [] };
test("一天一欄、照日期往右；隔很久的縮短；換月標一次；空的日子不放", () => {
  const A = PR.timelineLayout(D, "2026-12-20"); assert.deepEqual(Array.from(A.cols, (c) => c.d), ["2026-11-30", "2026-12-01", "2026-12-20"]);
  for (let i = 1; i < A.cols.length; i++) assert.ok(A.cols[i].x >= A.cols[i - 1].x + A.cols[i - 1].w); assert.ok(A.cols[2].x - A.cols[1].x - A.cols[1].w <= 64); assert.deepEqual(Array.from(A.months, (m) => m.m), [11, 12]); assert.ok(A.cols[2].now);
});
test("讀得久的比較高，但有上限", () => { const A = PR.timelineLayout(D, ""); const h = Object.fromEntries(A.cols.flatMap((c) => c.items.map((x) => [c.d + x.id, x.h]))); assert.ok(h["2026-12-20c"] > h["2026-11-30a"] && h["2026-11-30a"] > h["2026-12-01b"] && h["2026-12-20c"] <= 126); });
test("水波：頭尾落到底，沒有壞掉的數字；空的就沒有線", () => { const d = PR.waveLine([[40, 60], [120, 30]], 150); assert.ok(d.startsWith("M0 150") && d.endsWith("160.0 150.0") && !/NaN/.test(d)); assert.equal(PR.waveLine([], 150), ""); });
