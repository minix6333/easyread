// 筆記 → 投影片：每頁、每個大標題、每條分隔線各一張。  node --test tests/test_slides.cjs
"use strict";
const test = require("node:test"), assert = require("node:assert"), path = require("node:path");
globalThis.PR = { t: (s, v) => s.replace(/\{(\w+)\}/g, (m, k) => (v || {})[k]) };
globalThis.window = { PR: globalThis.PR, addEventListener() {} };
for (const f of ["common/blocks.js", "common/notepages.js", "note/slides.js"]) require(path.join(__dirname, "../easyread/web/js", f));
const S = (md, t) => globalThis.PR.slidesFrom(md, t);
test("大標題、分隔線切開；標題後面緊接著副標題放同一張；目錄不放", () => {
  const s = S("[[toc]]\n\n# 甲\n\n## 小甲\n\n內文\n\n### 還是同一張\n\n## 乙\n\n一\n\n---\n\n沒標題的", "題目");
  assert.equal(s.length, 4);
  assert.ok(s[0].cover); assert.equal(s[1].md, "# 甲\n\n## 小甲\n\n內文\n\n### 還是同一張"); assert.equal(s[2].md, "## 乙\n\n一"); assert.equal(s[3].md, "沒標題的");
});
test("好幾頁的筆記：頁名是那一張的標題；空的頁不出現", () => {
  const s = S("<!-- page: 緒論 -->\n\n背景\n\n<!-- page:  -->\n\n<!-- page: 方法 -->\n\n## 架構\n\n圖", "");
  assert.deepEqual(s.map((x) => x.md), ["# 緒論\n\n背景", "# 方法\n\n## 架構\n\n圖"]);
});
test("講稿的收合框不放在投影片上，另外收著", () => {
  const s = S("<!-- page: 甲 -->\n\n- 一\n\n> [!toggle] 講稿\n> 說明第一點。\n\n<!-- page: 乙 -->\n\n二\n\n> [!toggle] 補充\n> 這個留著", "");
  assert.equal(s[0].md, "# 甲\n\n- 一"); assert.equal(s[0].say, "說明第一點。"); assert.ok(/補充/.test(s[1].md)); assert.equal(s[1].say, undefined);
});
