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
test("套用修改：換掉的第一句沿用代號、頁碼；變成好幾句時都還對著同一張圖", () => {
  const p = parts(), r = PR.talkApply(p, { op: "replace", at: "l1", lines: [{ t: "New.", z: "新" }, { t: "More." }] });
  assert.deepEqual(p[0].lines.map((x) => x.t), ["New.", "More.", "Two."]);
  assert.deepEqual([p[0].lines[0].id, p[0].lines[0].page, p[0].lines[0].fig.l, p[0].lines[1].fig.l, r.gone[0].t], ["l1", 3, "Figure 1", "Figure 1", "One."]);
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
test("三方合併：段落也能增減", () => {
  const copy = () => JSON.parse(JSON.stringify(parts())), T = (p) => p.map((x) => x.id + ":" + x.lines.map((l) => l.t).join("|")), np = (id, t) => ({ id, t: "N", lines: [{ id: id + "l", t }] });
  let b = copy(), m = copy(), t = copy(); m.splice(1, 0, np("mine", "m")); t.push(np("theirs", "t")); assert.deepEqual(T(PR.talkMerge(b, m, t)), ["p1:One.|Two.", "mine:m", "p2:Three.", "theirs:t"]);
  m = copy(); t = copy(); m.splice(1, 1); t[1].lines[0].t = "fixed there"; assert.deepEqual(T(PR.talkMerge(b, m, t)), ["p1:One.|Two."], "我刪掉的段落不會被別處的校對帶回來");
  m = copy(); t = copy(); t.splice(1, 1); assert.deepEqual(T(PR.talkMerge(b, m, t)), ["p1:One.|Two."], "別處刪掉、我沒動過的跟著刪");
  m = copy(); t = copy(); t.splice(1, 1); m[1].lines[0].t = "I edited"; assert.deepEqual(T(PR.talkMerge(b, m, t)), ["p1:One.|Two.", "p2:I edited"], "別處刪掉、我剛改過的留著");
  m = copy(); t = copy(); m[0].lines[1].t = "I edited"; t[0].lines.splice(1, 1); assert.deepEqual(T(PR.talkMerge(b, m, t)), ["p1:One.|I edited", "p2:Three."], "順序沒動過也一樣");
});
test("三方合併：隨便改兩千次，沒有重複、沒有弄丟", () => {
  let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; }; let n = 0;
  const change = (ps) => { for (let k = rnd(5); k >= 0; k--) { const p = ps[rnd(ps.length)], j = rnd(p.lines.length + 1), what = rnd(7); n++; if (what < 2 && p.lines[j]) p.lines[j].t = "edit" + n; else if (what === 2 && p.lines[j]) p.lines.splice(j, 1); else if (what < 5) p.lines.splice(j, 0, { id: "x" + n, t: "new" + n }); else if (what === 5) ps.push(ps.splice(rnd(ps.length), 1)[0]); else if (rnd(2)) ps.splice(rnd(ps.length + 1), 0, { id: "q" + n, t: "P" + n, lines: [{ id: "ql" + n, t: "new" + n }] }); else if (ps.length > 2) ps.splice(rnd(ps.length), 1); } return ps; };
  const L = (ps) => new Map(ps.flatMap((p) => p.lines.map((x) => [x.id, x.t])));
  for (let r = 0; r < 2000; r++) {
    const base = Array.from({ length: 4 }, (_, i) => ({ id: "p" + i, t: "T" + i, lines: Array.from({ length: 3 }, (_, j) => ({ id: "l" + i + j, t: "o" + i + j })) })), J = () => JSON.parse(JSON.stringify(base)), m = change(J()), t = change(J()), o = PR.talkMerge(base, m, t), B = L(base), M = L(m), O = L(o), Tt = L(t);
    assert.equal(o.flatMap((p) => p.lines).length, O.size, "句子重複"); assert.equal(new Set(o.map((p) => p.id)).size, o.length, "段落重複");
    for (const [id, x] of M) if (x !== B.get(id)) assert.equal(O.get(id), x, "自己改的、自己加的不見了");
    for (const [id, x] of Tt) if (!B.has(id) && m.some((p) => t.find((y) => y.lines.some((z) => z.id === id)).id === p.id)) assert.equal(O.get(id), x, "別處加的不見了");
    for (const id of B.keys()) if (!M.has(id)) assert.ok(!O.has(id), "自己刪掉的又回來了");
    assert.deepEqual(PR.talkMerge(base, base, t), t, "自己沒動：就是別處的"); assert.deepEqual(L(PR.talkMerge(base, m, base)), M, "別處沒動：就是自己的"); assert.deepEqual(L(PR.talkMerge(base, m, m)), M);
  }
});
test("改了幾個字：別的地方的停頓和重讀還在", () => {
  const w = "So **this part** / is where the **new thing** is. / Look at **Figure 2**.";
  assert.equal(PR.talkKeep(w, "So this part is where the new idea is. Look at Figure 2."), "So **this part** / is where the new idea is. / Look at **Figure 2**.");
  assert.equal(PR.talkKeep(w, "So this part is really where the new thing is. Look at Figure 2."), "So **this part** / is really where the **new thing** is. / Look at **Figure 2**.");
  assert.equal(PR.talkKeep(w, "So this small part is where the new thing is. Look at Figure 2."), "So **this small part** / is where the **new thing** is. / Look at **Figure 2**.");
  assert.equal(PR.talkKeep(w, PR.talkPlain(w)), w); assert.equal(PR.talkKeep(w, "All new."), "All new."); assert.equal(PR.talkKeep("", "All new."), "All new."); assert.equal(PR.talkKeep("**a** and **b**, / then", "a or b, then"), "**a** or **b**, / then");
  for (const s of PR.TALK_EN.flatMap((g) => g[1].map((x) => x[0]))) { const ws = s.split(" ").map((x, i) => (i % 5 === 2 ? "**" + x + "**" : x) + (i % 7 === 3 ? " /" : "")).join(" "), k = ws.split(" ").length >> 1; assert.equal(PR.talkPlain(PR.talkKeep(ws, s)), PR.talkPlain(s)); const cut = PR.talkPlain(ws).split(" ").filter((_, i) => i !== k).join(" "), out = PR.talkKeep(ws, cut); assert.equal(PR.talkPlain(out), PR.talkPlain(cut)); assert.equal((out.match(/\*\*/g) || []).length % 2, 0, out); }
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
const FIXED = {
  "They discuss about the results.": "They discuss the results.", "I will introduce about the method.": "I will introduce the method.", "They emphasized about the speed.": "They emphasized the speed.",
  "Although it's slow, but it works.": "Although it's slow, it works.", "Because the data is small, so they add noise.": "Because the data is small, they add noise.",
  "In the Figure 3, we see two peaks.": "In Figure 3, we see two peaks.", "The Table 2 shows the result.": "Table 2 shows the result.", "Look at the Table 2.": "Look at Table 2.",
  "This is a research on memory.": "This is a study on memory.", "Recent researches show this.": "Recent studies show this.", "Researches show that it works.": "Studies show that it works.",
  "Let me explain it in details.": "Let me explain it in detail.", "It is lack of data.": "It lacks data.", "They are lack of data.": "They lack data.", "It was lack of data.": "It lacked data.", "There is lack of data.": "There is a lack of data.",
  "The reason is because it's small.": "The reason is that it's small.", "From this figure, we can see that A is better.": "This figure shows that A is better.", "Let's see Figure 3.": "Let's look at Figure 3.", "Let me to explain this.": "Let me explain this.",
  "Compare with the baseline, it's faster.": "Compared with the baseline, it's faster.", "It is consist of three parts.": "It consists of three parts.", "They are consist of two parts.": "They consist of two parts.", "It was consisted of three parts.": "It consisted of three parts.",
  "It is depend on the size.": "It depends on the size.", "It's depend on the size.": "It depends on the size.", "The loss is base on this idea.": "The loss is based on this idea.",
  "It is divided to three parts.": "It is divided into three parts.", "They divide it to two parts.": "They divide it into two parts.", "They divided the image to 16 patches.": "They divided the image into 16 patches.",
  "It's similar with the last one.": "It's similar to the last one.", "It's different with ours.": "It's different from ours.", "It's superior than the baseline.": "It's superior to the baseline.", "It outperforms than BERT.": "It outperforms BERT.",
  "That's the reason of this drop.": "That's the reason for this drop.", "The model was trained by ImageNet.": "The model was trained on ImageNet.", "It's trained in the dataset.": "It's trained on the dataset.", "They apply it on images.": "They apply it to images.",
  "The answer is in page 6.": "The answer is on page 6.", "In page 6, they explain it.": "On page 6, they explain it.", "It's in the slide.": "It's on the slide.", "The curve is in the left.": "The curve is on the left.",
  "By this way, it's faster.": "In this way, it's faster.", "In the other hand, it's slow.": "On the other hand, it's slow.", "They run in the same time.": "They run at the same time.", "The steps are as following: first, crop.": "The steps are as follows: first, crop.", "There are a lots of images.": "There are a lot of images.",
  "At last, they test it.": "Finally, they test it.", "It can be able to run.": "It can run.", "It's more faster than BERT.": "It's faster than BERT.", "It uses less parameters.": "It uses fewer parameters.", "It uses much less parameters.": "It uses far fewer parameters.",
  "This is one of the main reason.": "This is one of the main reasons.", "One of the limitation is speed.": "One of the limitations is speed.", "The speed is faster.": "The speed is higher.", "The speed is slower.": "The speed is lower.", "The cost is cheaper.": "The cost is lower.",
  "We propose a new loss.": "They propose a new loss.", "We proposed a new loss.": "They proposed a new loss.", "Our method is simple.": "Their method is simple.",
  "The experiment proves this.": "The experiment shows this.", "The experiments prove this.": "The experiments show this.", "Experiments proved this.": "Experiments showed this.", "Why they use two networks?": "Why do they use two networks?", "Why the authors freeze it?": "Why do the authors freeze it?",
  "The model takes a image.": "The model takes an image.", "It's a in-context method.": "It's an in-context method.", "This is an new idea.": "This is a new idea.", "This is the the main idea.": "This is the main idea.",
};
const GOOD = ["It takes an hour to train an MLP.", "They use a one-shot setting and a unit test.", "This is a user study.", "They compare it with BERT.", "Because the dataset is small, they add noise.", "The panel in the left column shows this.", "They say that that part is new.",
  "What the authors mention about memory is short.", "Nothing is mentioned about the cost.", "Although it's small, it works well on photos, but not on text.", "It fails because the data is small, so they add more.", "Because it's slow, so far nobody uses it.", "The Figure 3 results are clear.", "This is a research question.", "It's a research paper.",
  "The two methods differ in details.", "They put the steps in the right order.", "You can read it in the right way.", "This is in the same time range.", "They run it on top of BERT.", "They applied the model on a GPU.", "It's similar with respect to size.", "The solution of the equation is short.", "They make it to reduce the cost.",
  "There have been many attempts.", "There has been a lot of work on this.", "They use more smaller patches to see details.", "It lacks labels.", "One of the model parameters is fixed.", "One of the reasons is speed.", "An mlp and an rnn are used.", "It's an lstm.", "In panel a is the input, and in b is the output.", "It's a European dataset.", "It's a one-time cost.",
  "It is very very small.", "They had had this problem before.", "Why is it faster?", "Why do they need two networks?", "How do they solve it?", "The next steps are as follows.", "It takes a lot of memory.", "It's less noisy.", "The more layers, the better.", "It's an honest mistake.", "She uses an SVM.", "It is an unusual case.", "This is a uniform prior.", "Let me explain.", "The results are based on this.", "This works on page 6.", "They depend on it."];
test("英文檢查：改出來的每一句都對", () => {
  for (const [s, want] of Object.entries(FIXED)) { const r = PR.talkLint(s).filter((x) => x.to); assert.equal(r.length, 1, s + " → " + JSON.stringify(PR.talkLint(s))); assert.equal(s.slice(0, r[0].at) + r[0].to + s.slice(r[0].at + r[0].len), want); assert.deepEqual(PR.talkLint(want), [], want); }
  for (const s of ["Why it works?", "Why they can do this?", "How to solve this problem?", "On the contrary, BERT is large.", "Here has a problem.", "There have three parts.", "This so-called attention is simple.", "These evidences are weak."]) { const r = PR.talkLint(s); assert.equal(r.length, 1, s + JSON.stringify(r)); assert.equal(r[0].to, "", s); }
});
test("正確的句子不會被冤枉", () => {
  const bad = PR.TALK_EN.flatMap((g) => g[1].map((x) => x[0])).concat(GOOD).map((s) => [s, PR.talkLint(s)]).filter((x) => x[1].length);
  assert.deepEqual(bad, []);
});
test("資料：分類、欄位都齊", () => {
  assert.equal(PR.TALK_EN.flatMap((g) => g[1]).length, 137);
  for (const [, rows] of PR.TALK_EN) for (const r of rows) assert.ok(r.length === 3 && r.every(Boolean), r[0]);
  for (const [, rows] of PR.TALK_ZH) for (const r of rows) assert.ok(r.length === 2 && r.every(Boolean));
  for (const w of PR.TALK_WORDS) { assert.ok(w.length === 4 && w.every(Boolean), w[0]); assert.match(w[1], /\/.+\//); }
});
