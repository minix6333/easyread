// 目錄的頁面預覽放多高、頁面往上移多少（reader/tocrail.js）。  node --test tests/test_tocrail.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = {}, ctx = { window: { PR }, Math }; vm.createContext(ctx); vm.runInContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/reader/tocrail.js"), "utf8"), ctx);
const J = (x) => JSON.parse(JSON.stringify(x));
test("標題露在預覽的上面一點；頁首、頁尾不會露出空白；不知道位置就從頭", () => {
  const a = J(PR.tocPeekTop(0.5, 400, 236, 300, 800)); assert.equal(a.up, 148); assert.equal(a.mark, 52); assert.equal(PR.tocPeekTop(0.02, 400, 236, 300, 800).up, 0); assert.equal(PR.tocPeekTop(0.98, 400, 236, 300, 800).up, 164); assert.deepEqual([PR.tocPeekTop(null, 400, 236, 300, 800).up, PR.tocPeekTop(null, 400, 236, 300, 800).mark], [0, null]);
});
test("不會超出視窗", () => { assert.equal(PR.tocPeekTop(0, 400, 236, 5, 800).top, 10); assert.equal(PR.tocPeekTop(0, 400, 236, 795, 800).top, 554); });
