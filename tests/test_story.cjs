// 講到哪了（reader/story.js）：第幾頁 → 故事線的第幾段。  node --test tests/test_story.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/reader/story.js"), "utf8"), { window: { PR } });
test("讀到第幾頁就在哪一段；同一頁有兩段算後面那段；還沒開始是 -1", () => { const b = [{ p: 2 }, { p: 3 }, { p: 3 }, { p: 7 }]; assert.deepEqual([1, 2, 3, 6, 7, 99].map((n) => PR.beatAt(b, n)), [-1, 0, 2, 2, 3, 3]); assert.equal(PR.beatAt([], 3), -1); });
