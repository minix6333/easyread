/* 點兩下選詞、點三下選句子的判斷（common/textpick.js 的純函式）。  node --test tests/test_textpick.cjs */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const PR = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/common/textpick.js"), "utf8"), { window: { PR }, Intl });
const word = (t, at) => { const i = t.indexOf(at); assert.ok(i >= 0); const [a, b] = PR.textPick.word(t, i); return t.slice(a, b); };
const sent = (t, at) => { const [a, b] = PR.textPick.sentence(t, t.indexOf(at)); return t.slice(a, b); };

test("words: Chinese by dictionary, Latin whole, no trailing space or punctuation", () => {
  const t = "這篇論文提出一種 Data Shapley 的估計方法，don't use 3.5% of x_1.";
  assert.equal(word(t, "論文"), "論文"); assert.equal(word(t, "計方"), "估計"); assert.equal(word(t, "Shapley"), "Shapley"); assert.equal(word(t, "apley"), "Shapley");
  assert.equal(word(t, "don"), "don't"); assert.equal(word(t, "3.5"), "3.5"); assert.equal(word(t, "x_1"), "x_1"); assert.equal(word(t, "，"), "，");
});
test("an object in the text separates the words around it", () => assert.equal(word("值\uFFFC函數", "函數"), "函數"));
test("sentences: abbreviations, initials and decimals do not end one", () => {
  const t = "Rewards are sparse. J. Smith et al. (2020) use Fig. 3 and a rate of 0.5 here. Next one.";
  assert.equal(sent(t, "sparse"), "Rewards are sparse."); assert.equal(sent(t, "rate"), "J. Smith et al. (2020) use Fig. 3 and a rate of 0.5 here."); assert.equal(sent(t, "Next"), "Next one.");
  assert.equal(sent("第一句。「第二句！」第三句還有 1.5 倍", "二"), "「第二句！」"); assert.equal(sent("第一句。「第二句！」第三句還有 1.5 倍", "倍"), "第三句還有 1.5 倍");
  assert.equal(sent("標題\n內文第一句。", "內"), "內文第一句。");
});
