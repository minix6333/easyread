// 一份筆記分好幾頁：拆、合、依標題拆、頁的名字、匯出。  node --test tests/test_notepages.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.PR = {};
require(path.join(__dirname, "../easyread/web/js/common/notepages.js"));
const P = globalThis.PR;
test("以前的筆記就是一頁，拆了再合一個字都不變", () => {
  const md = "# 標題\n\n內文 --- 還有\n\n- a";
  assert.deepEqual(P.pagesSplit(md), [{ title: "", md }]);
  assert.equal(P.pagesJoin(P.pagesSplit(md)), md);
  assert.equal(P.pagesJoin(P.pagesSplit("")), "");
});
test("兩頁以上：每頁前面一行記號；名字裡有 --> 也不會壞；程式碼裡的記號不算", () => {
  const pages = [{ title: "甲 --> 乙", md: "一" }, { title: "", md: "\x60\x60\x60\n<!-- page: 假的 -->\n\x60\x60\x60" }, { title: "丙", md: "" }];
  const back = P.pagesSplit(P.pagesJoin(pages));
  assert.equal(back.length, 3); assert.equal(back[0].title, "甲 — 乙"); assert.equal(back[1].md, pages[1].md); assert.equal(back[2].title, "丙");
  assert.equal(P.pagesJoin(back), P.pagesJoin(P.pagesSplit(P.pagesJoin(back))));
  assert.equal(P.pagesSplit("\n\n<!-- page: a -->\n\nx").length, 1);
});
test("依標題拆：用最大的那一級、至少兩個；前面沒有標題的那一段自己一頁", () => {
  assert.equal(P.pagesByHeading("# 只有一個\n\n內文"), null);
  assert.deepEqual(P.pagesByHeading("前言\n\n## **甲**\n\n1\n\n### 小\n\n2\n\n## 乙\n\n3"), [{ title: "", md: "前言" }, { title: "甲", md: "1\n\n### 小\n\n2" }, { title: "乙", md: "3" }]);
});
test("頁的名字：有取就用取的，沒有就用第一行看得到的字", () => {
  assert.equal(P.pageName({ title: "", md: "[[toc]]\n\n## [研究](x) **方法**" }, 0), "研究 方法");
  assert.equal(P.pageName({ title: "", md: "" }, 1), "2");
});
test("匯出：分頁變成標題，編輯器自己的記號拿掉", () => {
  const md = P.pagesJoin([{ title: "甲", md: "[[toc]]\n\n[紅]{.red} ![圖|50%|left](clips/a.png)" }, { title: "乙", md: "<!-- table: bar -->\n| a |\n| --- |" }]);
  assert.equal(P.pagesExport(md, "總"), "# 總\n\n## 甲\n\n紅 ![圖](clips/a.png)\n\n---\n\n## 乙\n\n| a |\n| --- |\n");
});
