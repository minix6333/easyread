// 看了不忘（js/common/memo.js）：忘記的曲線要和 memo.py 一樣，封面照它褪色。  node --test tests/test_memo.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/common/memo.js"), "utf8"), { window: { PR }, document: {}, Math, Date, Number });
const day = 864e5, now = Date.parse("2026-12-29T12:00:00Z"), ago = (d) => new Date(now - d * day).toISOString();
test("剛想過是 1；過了 S 天剩九成；沒想過是 0", () => { assert.equal(PR.memoLeft(5, ago(0), now), 1); assert.ok(Math.abs(PR.memoLeft(5, ago(5), now) - 0.9) < 1e-9); assert.equal(PR.memoLeft(0, ago(1), now), 0); assert.equal(PR.memoLeft(5, "壞掉", now), 0); });
test("越牢的掉得越慢；時鐘倒退不會超過 1", () => { assert.ok(PR.memoLeft(30, ago(20), now) > PR.memoLeft(3, ago(20), now)); assert.equal(PR.memoLeft(5, ago(-3), now), 1); });
test("封面：還記得九成六以上是全彩，忘到六成六就褪光", () => { assert.equal(PR.memoVivid(1), 1); assert.equal(PR.memoVivid(0.97), 1); assert.ok(PR.memoVivid(0.84) > 0.5 && PR.memoVivid(0.84) < 0.7); assert.equal(PR.memoVivid(0.5), 0); });
