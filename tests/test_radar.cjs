// 新論文雷達（library/radar.js）：放手時算往哪邊甩。  node --test tests/test_radar.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = {}; vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/library/radar.js"), "utf8"), { window: { PR }, document: {} });
test("拖得夠遠就算；拖一點點就彈回來", () => { assert.equal(PR.fling(220, 10, 0, 0), "keep"); assert.equal(PR.fling(-220, 40, 0, 0), "skip"); assert.equal(PR.fling(20, -200, 0, 0), "later"); assert.equal(PR.fling(90, -60, 0, 0), ""); });
test("拖得不遠但甩得快也算；往回甩就不算", () => { assert.equal(PR.fling(80, 0, 1.2, 0), "keep"); assert.equal(PR.fling(-60, 5, -1, 0), "skip"); assert.equal(PR.fling(200, 0, -1, 0), ""); });
test("往斜上：看哪個方向比較多", () => { assert.equal(PR.fling(260, -200, 0, 0), "keep"); assert.equal(PR.fling(120, -260, 0, 0), "later"); });
