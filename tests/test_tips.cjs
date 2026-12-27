// 滑鼠提示的文字怎麼拆成「說明＋鍵帽」（common/tips.js 的 PR.tipParts）。  node --test tests/test_tips.cjs
const test = require("node:test"), assert = require("node:assert/strict");
global.window = global; global.PR = {};
require("../easyread/web/js/common/tips.js");
const parts = global.PR.tipParts;

test("句尾括號裡的快捷鍵拆出來，前面的字留著", () => {
  assert.deepEqual(parts("搜尋這份文件（⌘F）"), { text: "搜尋這份文件", keys: ["⌘F"] });
  assert.deepEqual(parts("所有分頁（⌘⇧A）"), { text: "所有分頁", keys: ["⌘⇧A"] });
  assert.deepEqual(parts("在頁面上寫字（W）"), { text: "在頁面上寫字", keys: ["W"] });
  assert.deepEqual(parts("收起（Esc）"), { text: "收起", keys: ["Esc"] });
  assert.deepEqual(parts("Split view (Ctrl+\\)"), { text: "Split view", keys: ["Ctrl+\\"] });
});
test("兩個鍵：各自一顆", () => {
  assert.deepEqual(parts("字級（=、-）"), { text: "字級", keys: ["=", "-"] });
});
test("括號裡是說明就不是鍵", () => {
  for (const s of ["回第 3 頁（從第 9 頁）", "導出離線 HTML（可發給別人）", "PDF 優先／文章優先", "勾選（批量操作）"]) assert.deepEqual(parts(s), { text: s, keys: [] });
});
test("空的、只有括號的不會壞", () => {
  assert.deepEqual(parts(""), { text: "", keys: [] });
  assert.deepEqual(parts(null), { text: "", keys: [] });
  assert.deepEqual(parts("（W）"), { text: "（W）", keys: [] });
});
