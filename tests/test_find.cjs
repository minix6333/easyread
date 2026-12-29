// 在文件裡找字（reader/pdffind.js）的純函式：跨粗體和連結也找得到、不會把兩段接成一個詞。  node --test tests/test_find.cjs
const test = require("node:test"), assert = require("node:assert"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const PR = { state: { paper: {} }, t: (s) => s, on() {}, debounce: (f) => f, $: () => null, $$: () => [] };
const win = { PR };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/reader/pdffind.js"), "utf8"), { window: win, document: { addEventListener() {} }, requestAnimationFrame() {}, setTimeout, clearTimeout });
const cut = (parts, hit) => { const [a, i, b, j] = hit; return a === b ? parts[a][1].slice(i, j) : parts[a][1].slice(i) + parts.slice(a + 1, b).map((p) => p[1]).join("") + parts[b][1].slice(0, j); };

test("同一段裡跨了粗體、連結的字也找得到", () => {
  const parts = [["p1", "Active Pro"], ["p1", "mpt Lear"], ["p1", "ning is a method"]];
  const hits = PR.findText(parts, "prompt learning");
  assert.equal(hits.length, 1); assert.equal(cut(parts, hits[0]), "Prompt Learning");
});
test("不同的段落不會接成一個詞", () => {
  assert.equal(PR.findText([["a", "sam"], ["b", "pling"]], "sampling").length, 0);
  assert.equal(PR.findText([["a", "取樣"], ["b", "策略"]], "取樣策略").length, 0);
});
test("一段裡好幾處、剛好在節點的頭尾", () => {
  const parts = [["p", "取樣"], ["p", "策略取樣"], ["p", "取樣"]], hits = PR.findText(parts, "取樣");
  assert.deepEqual(hits.map((h) => cut(parts, h)), ["取樣", "取樣", "取樣"]);
  assert.deepEqual(Array.from(hits[0]), [0, 0, 0, 2]); assert.deepEqual(Array.from(hits[2]), [2, 0, 2, 2]);
});
test("變小寫後長度不一樣的字（İ）不會算錯位置", () => {
  const parts = [["p", "İstanbul data"]], hits = PR.findText(parts, "data"); assert.equal(hits.length, 1); assert.equal(cut(parts, hits[0]), "data");
});
test("很多處時有上限", () => { assert.equal(PR.findText([["p", "aa".repeat(4000)]], "a").length, 2000); });
