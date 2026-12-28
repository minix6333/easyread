// 上課錄音：哪一段時間停在哪一頁、某個時刻錄到第幾秒。  node --test tests/test_record.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.PR = {};
require(path.join(__dirname, "../easyread/web/js/reader/record.js"));
const PR = globalThis.PR;
test("停在哪一頁：同一頁併起來，匆匆翻過的不算", () => {
  assert.deepEqual(PR.recSpans([[0, 3], [10, 4], [10.5, 5], [11, 6], [30, 6], [40, 3]], 60), [{ a: 0, b: 11, p: 3 }, { a: 11, b: 40, p: 6 }, { a: 40, b: 60, p: 3 }]);
  assert.deepEqual(PR.recSpans([[0, 1], [0.4, 7]], 9), [{ a: 0, b: 9, p: 7 }]);
  assert.deepEqual(PR.recSpans([], 9), []);
});
test("幾點幾分寫的筆記，對到錄音的第幾秒（中間暫停過也對）", () => {
  const r = { dur: 100, clock: [[1000000, 0], [1200000, 60]] };
  assert.equal(PR.recAt(r, 1030000), 30);
  assert.equal(PR.recAt(r, 1150000), null);   // 暫停的時候寫的
  assert.equal(PR.recAt(r, 1210000), 70);
  assert.equal(PR.recAt(r, 900000), null);
  assert.equal(PR.recAt(r, 1300000), null);
});
