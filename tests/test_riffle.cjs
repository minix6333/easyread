// 卡片上翻頁（library/riffle.js）：移了多少是第幾頁。  node --test tests/test_riffle.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = {}, ctx = { window: { PR }, Math }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/library/riffle.js"), "utf8"), ctx);
test("手抖一下不翻；一頁的不翻；往左不翻", () => { assert.equal(PR.riffleAt(6, 200, 20), 1); assert.equal(PR.riffleAt(150, 200, 1), 1); assert.equal(PR.riffleAt(-30, 200, 20), 1); });
test("移到右邊就是最後一頁，不管幾頁；中間一路往前", () => { for (const n of [2, 9, 21, 110]) { assert.equal(PR.riffleAt(200, 200, n), n, String(n)); let last = 1; for (let x = 0; x <= 200; x += 2) { const p = PR.riffleAt(x, 200, n); assert.ok(p >= last); last = p; } } });
test("短的文件不用移到底：一頁最多 34 格", () => { assert.equal(PR.riffleAt(12 + 34, 400, 3), 3); });
