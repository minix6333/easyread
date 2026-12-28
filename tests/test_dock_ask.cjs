"use strict";
// 外部 AI 底下的快速提問（dock-ask.js）：提示詞換成真的要送的話
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
function load() {
  const window = { PR: { t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v && k in v ? v[k] : m)) } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "easyread", "web", "js", "dock-ask.js"), "utf8"), { window, console });
  return window.PR.askText;
}
const doc = { title: "DRNet", page: 7, sel: "" };

test("沒選字：問正在讀的這一頁", () => {
  const ask = load();
  assert.equal(ask("解釋{what}在講什麼", doc), "解釋第 7 頁在講什麼");
  assert.equal(ask("《{標題}》第 {頁} 頁的重點", doc), "《DRNet》第 7 頁的重點");
});
test("選了字：問的是那段字，附上頁碼；自己寫的提示詞沒提到它就接在後面", () => {
  const ask = load(), d = Object.assign({}, doc, { sel: " gradient \n descent " });
  assert.equal(ask("解釋{what}", d), "解釋「gradient descent」（第 7 頁）");
  assert.equal(ask("{選取} 是什麼", d), "「gradient descent」 是什麼");
  assert.equal(ask("講白話一點", d), "講白話一點\n\n「gradient descent」（第 7 頁）");
  assert.equal(ask("講白話一點", doc), "講白話一點");
});
test("選太長的字截短", () => {
  const s = load()("解釋{what}", Object.assign({}, doc, { sel: "a".repeat(3000) }));
  assert.ok(s.length < 1300 && s.includes("…」"));
});

test("外部 AI 答完了沒：新的一則、字數四次沒變才算", () => {
  const window = { PR: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "easyread", "web", "js", "dock-watch.js"), "utf8"), { window, console });
  const done = window.PR.answerDone, S = (...l) => l.map(([count, len]) => ({ count, len })), base = { count: 2, len: 300 };
  assert.equal(done({ base, seen: S([3, 40], [3, 90], [3, 90], [3, 90]) }), false);   // 還沒滿四次
  assert.equal(done({ base, seen: S([3, 90], [3, 90], [3, 90], [3, 90]) }), true);
  assert.equal(done({ base, seen: S([2, 300], [2, 300], [2, 300], [2, 300]) }), false); // 還是上一則
  assert.equal(done({ base, seen: S([3, 5], [3, 5], [3, 5], [3, 5]) }), false);         // 「思考中」這種短短的
  assert.equal(done({ base, seen: [] }), false);
});
