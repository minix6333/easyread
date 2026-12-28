// 文章模式：還要讀多久、一條公式用到哪些符號。  node --test tests/test_article.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.PR = {};
require(path.join(__dirname, "../easyread/web/js/reader/article-plus.js"));
const PR = globalThis.PR;
test("還要讀多久：中文照字、英文照詞、公式另外算", () => {
  assert.ok(Math.abs(PR.minutesLeft(["字".repeat(840)]) - 2) < 0.01);
  assert.ok(Math.abs(PR.minutesLeft([Array(420).fill("word").join(" ")]) - 2) < 0.01);
  assert.ok(PR.minutesLeft(["$x$ $y$"]) > 0.1);
  assert.equal(PR.minutesLeft([]), 0);
});
test("公式裡的符號：長的先認，希臘字母不會被當成單一個字母", () => {
  const S = [{ t: "x" }, { t: "x_t" }, { t: "\\theta" }, { t: "\\mathcal{L}_{ce}" }, { t: "h" }, { t: "G" }], names = (tex) => PR.symbolsIn(tex, S).map((x) => x.t).sort();
  assert.deepEqual(names("\\mathcal{L}_{ce}(\\theta) = \\sum x_t"), ["\\mathcal{L}_{ce}", "\\theta", "x_t"].sort());
  assert.deepEqual(names("x + x_t"), ["x", "x_t"]);
  assert.deepEqual(names("\\alpha"), []);
  assert.deepEqual(names("G = \\{g_1\\}"), ["G"]);
});
