// 兩份字差在哪裡。  node --test tests/test_textdiff.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.PR = {};
require(path.join(__dirname, "../easyread/web/js/common/textdiff.js"));
const P = globalThis.PR;
test("一項一項比：中間插一個、刪一個；拿掉加的就是舊的、拿掉刪的就是新的", () => {
  const a = ["甲", "乙", "丙", "丁"], b = ["甲", "丙", "新", "丁"], d = P.diffList(a, b);
  assert.deepEqual(d.filter((x) => x[0] !== "+").map((x) => x[1]), a);
  assert.deepEqual(d.filter((x) => x[0] !== "-").map((x) => x[1]), b);
  assert.equal(d.filter((x) => x[0] === "=").length, 3);
  assert.deepEqual(P.diffList([], ["x"]), [["+", "x"]]);
  assert.deepEqual(P.diffList(a, a).map((x) => x[0]).join(""), "====");
});
test("字的比對：中文一個字、英文一個詞；< 會跳脫", () => {
  assert.equal(P.diffWords("今天天氣好", "今天天氣很好"), "今天天氣<ins>很</ins>好");
  assert.equal(P.diffWords("use model a", "use models a"), "use <del>model</del><ins>models</ins> a");
  assert.equal(P.diffWords("<b>", "<b>"), "&lt;b&gt;");
  assert.ok(P.diffLike("今天天氣好", "今天天氣很好") > 0.7 && P.diffLike("甲乙丙", "完全不同的") < 0.2);
});
