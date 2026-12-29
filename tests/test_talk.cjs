// 講稿（reader/talk-core.js）的純函式：朗讀標記、討論裡的區塊、套用修改、匯出、英文常見錯誤。  node --test tests/test_talk.cjs
const test = require("node:test"), assert = require("node:assert"), path = require("path");
global.window = { PR: {} };
require(path.join(__dirname, "../easyread/web/js/reader/talk-core.js"));
require(path.join(__dirname, "../easyread/web/js/reader/talk-data.js"));
const PR = global.window.PR;
const parts = () => [{ id: "p1", t: "A", sec: 60, lines: [{ id: "l1", t: "One.", z: "一", src: "paper", page: 3, fig: { p: 3, r: [0, 0, 1, 1], l: "Figure 1" } }, { id: "l2", t: "Two.", src: "me" }], next: { t: "Next." } }, { id: "p2", t: "B", sec: 30, lines: [{ id: "l3", t: "Three.", src: "authors" }] }];

test("朗讀標記：拿掉、畫出來，不是停頓的斜線不動", () => {
  const s = "Look at **Figure 1**. / The x-axis is **a/b**, / so <lower> is better";
  assert.equal(PR.talkPlain(s), "Look at Figure 1. The x-axis is a/b, so <lower> is better");
  assert.equal(PR.talkMarks(s), 'Look at <b>Figure 1</b>. <i class="tlk-br"></i> The x-axis is <b>a/b</b>, <i class="tlk-br"></i> so &lt;lower&gt; is better');
});
test("念起來幾秒", () => {
  assert.ok(Math.abs(PR.talkSec(Array(105).fill("word").join(" "), true) - 60) < 0.01);
  assert.ok(Math.abs(PR.talkSec("字".repeat(174), false) - 60) < 0.01);
  assert.equal(PR.talkTime(125), "2:05");
});
test("討論的回答：說明、改講稿、說法分開", () => {
  const a = "先接回例子。\n\n```script\n@replace 1-2\nLet's go back to our **example**. / It is clean.\n= 回到例子。\n= 它是乾淨的。\nAnd one more. (p.4)\n```\n然後：\n```say\nLet's look at Figure 1. | 來看圖一。 | 換圖\n- That's why. ｜ 所以。\n```\n完。";
  const b = PR.talkBlocks(a, { "1-2": "l2" });
  assert.deepEqual(b.map((x) => x.k), ["md", "op", "md", "say", "md"]);
  assert.deepEqual([b[1].op, b[1].at, b[1].lines.length, b[1].lines[0].z, b[1].lines[1].page, b[1].lines[1].t], ["replace", "l2", 2, "回到例子。 它是乾淨的。", 4, "And one more."]);
  assert.deepEqual(b[3].rows, [["Let's look at Figure 1.", "來看圖一。", "換圖"], ["That's why.", "所以。", ""]]);
});
test("還在寫的區塊先收著，寫到一半也不會壞", () => {
  assert.deepEqual(PR.talkBlocks("```script\n@after 1-1\nHalf a sen", { "1-1": "l1" }).map((x) => [x.k, x.open, x.lines[0].t]), [["op", true, "Half a sen"]]);
  assert.deepEqual(PR.talkBlocks("```scr", {}).map((x) => x.k), ["md"]);
});
test("一個區塊裡放好幾個動作；沒照格式寫的也認得", () => {
  const b = PR.talkBlocks("```script\n@delete 1-1\n@after 2-1\n新的一句。\n```\n[1-2] 這一句直接寫在外面也算換掉。\n[9-9] 沒有這一句就當成一般文字。", { "1-1": "l1", "1-2": "l2", "2-1": "l3" });
  assert.deepEqual(b.map((x) => [x.k, x.op, x.at]), [["op", "delete", "l1"], ["op", "after", "l3"], ["op", "replace", "l2"], ["md", undefined, undefined]]);
});
test("套用修改：換掉的第一句沿用代號、頁碼和圖", () => {
  const p = parts(), r = PR.talkApply(p, { op: "replace", at: "l1", lines: [{ t: "New.", z: "新" }, { t: "More." }] });
  assert.deepEqual(p[0].lines.map((x) => x.t), ["New.", "More.", "Two."]);
  assert.deepEqual([p[0].lines[0].id, p[0].lines[0].page, p[0].lines[0].fig.l, p[0].lines[1].fig, r.gone[0].t], ["l1", 3, "Figure 1", undefined, "One."]);
  PR.talkApply(p, { op: "after", at: "l2", lines: [{ t: "After." }] }); PR.talkApply(p, { op: "before", at: "l3", lines: [{ t: "Before." }] }); PR.talkApply(p, { op: "delete", at: "l3", lines: [] });
  assert.deepEqual([p[0].lines[3].t, p[0].lines[3].src, p[1].lines.map((x) => x.t)], ["After.", "me", ["Before."]]);
  assert.equal(PR.talkApply(p, { op: "delete", at: "nope", lines: [] }), null);
  assert.equal(new Set(p.flatMap((q) => q.lines.map((x) => x.id))).size, 5);
});
test("三方合併：兩邊改不同的句子都留著，同一句以自己的為準", () => {
  const copy = () => JSON.parse(JSON.stringify(parts())), T = (p) => p.map((x) => x.id + ":" + x.lines.map((l) => l.t).join("|"));
  let b = copy(), m = copy(), t = copy(); m[0].lines[0].t = "mine"; t[0].lines[1].t = "theirs"; t[0].next = { t: "their next" }; m[1].t = "my title";
  let o = PR.talkMerge(b, m, t); assert.deepEqual(T(o), ["p1:mine|theirs", "p2:Three."]); assert.deepEqual([o[0].next.t, o[1].t], ["their next", "my title"]);
  m = copy(); t = copy(); m[0].lines[0].t = "mine"; t[0].lines[0].t = "theirs"; assert.equal(PR.talkMerge(b, m, t)[0].lines[0].t, "mine");
  // 我換了順序、加了一句；別處刪掉一句（我沒動過的）、也加了一句、改了一句
  m = copy(); t = copy(); m.reverse(); m[1].lines.push({ id: "new1", t: "added by me" }); t[0].lines.splice(1, 1); t[0].lines.push({ id: "new2", t: "added there" }); t[1].lines[0].t = "changed there";
  o = PR.talkMerge(b, m, t); assert.deepEqual(T(o), ["p2:changed there", "p1:One.|added there|added by me"]);
  // 別處刪掉的那一句我剛改過：留著
  m = copy(); t = copy(); m.reverse(); m[1].lines[1].t = "I edited this"; t[0].lines.splice(1, 1); assert.deepEqual(T(PR.talkMerge(b, m, t)), ["p2:Three.", "p1:One.|I edited this"]);
  assert.deepEqual(PR.talkMerge(b, copy(), copy()), b);
});
test("存成筆記", () => {
  const md = PR.talkMd({ lang: "en", one: "一句話", parts: parts(), words: [{ w: "a|b", ipa: "/x/", say: "X", z: "甲" }] }, { id: "abc", words: "發音", head: ["字", "音標", "念法", "意思"] });
  assert.match(md, /^> 一句話\n\n## 1\. A\n\n\*1:00\*\n\nOne\. \[p\.3\]\(\/read\/abc#page=3\)\n\n> 一\n\nTwo\.\n\n→ Next\./);
  assert.match(md, /\| a\/b \| \/x\/ \| X \| 甲 \|/);
  assert.doesNotMatch(PR.talkMd({ lang: "en", parts: parts() }, { zh: false }), /一/);
});
test("英文常見錯誤抓得到，也給得出改法", () => {
  const one = (s) => { const r = PR.talkLint(s); assert.equal(r.length, 1, s + " → " + JSON.stringify(r)); return s.slice(0, r[0].at) + r[0].to + s.slice(r[0].at + r[0].len); };
  assert.equal(one("They discuss about the results."), "They discuss the results.");
  assert.equal(one("Although it's slow, but it works."), "Although it's slow, it works.");
  assert.equal(one("Let's look at the Figure 3."), "Let's look at Figure 3.");
  assert.equal(one("It is consist of three parts."), "It consists of three parts.");
  assert.equal(one("The model was trained by ImageNet."), "The model was trained on ImageNet.");
  assert.equal(one("It uses less parameters."), "It uses fewer parameters.");
  assert.equal(one("Compare with the baseline, it's faster."), "Compared with the baseline, it's faster.");
  assert.equal(one("The answer is in page 6."), "The answer is on page 6.");
  assert.equal(one("We propose a new loss."), "They propose a new loss.");
  assert.equal(one("Why they use two networks?"), "Why do they use two networks?");
  assert.equal(one("The model takes a image."), "The model takes an image.");
  assert.equal(one("This is an new idea."), "This is a new idea.");
  assert.equal(PR.talkLint("How to solve this problem?")[0].to, "");
  assert.equal(PR.talkLint(Array.from({ length: 30 }, (_, i) => "w" + i).join(" ") + ".")[0].n, 30);
});
test("正確的句子不會被冤枉", () => {
  const good = PR.TALK_EN.flatMap((g) => g[1].map((x) => x[0]));
  const bad = good.map((s) => [s, PR.talkLint(s)]).filter((x) => x[1].length);
  assert.deepEqual(bad, []);
  for (const s of ["It takes an hour to train an MLP.", "They use a one-shot setting and a unit test.", "This is a user study.", "They compare it with BERT.", "Because the dataset is small, they add noise.", "The panel in the left column shows this.", "They say that that part is new.", "The speed is higher, and it's based on a UNet."]) assert.deepEqual(PR.talkLint(s), [], s);
});
test("資料：分類、欄位都齊", () => {
  assert.equal(PR.TALK_EN.flatMap((g) => g[1]).length, 137);
  for (const [, rows] of PR.TALK_EN) for (const r of rows) assert.ok(r.length === 3 && r.every(Boolean), r[0]);
  for (const [, rows] of PR.TALK_ZH) for (const r of rows) assert.ok(r.length === 2 && r.every(Boolean));
  for (const w of PR.TALK_WORDS) { assert.ok(w.length === 4 && w.every(Boolean), w[0]); assert.match(w[1], /\/.+\//); }
});
