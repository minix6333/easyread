/* 在 PDF 上選字：游標落在哪個字、點兩下是哪個詞、點三下是哪一句、拖動時頭尾怎麼對齊、框和形狀。  node --test tests/test_pdfpick.cjs */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

function load() {
  const PR = { state: { reader: {}, chars: {} }, store: { mode: "static" }, myNotes: () => [], esc: (s) => String(s), emit() {}, on() {}, throttle: (f) => f };
  const ctx = vm.createContext({ window: { PR }, document: { addEventListener() {}, createElement: () => ({ getContext: () => ({ measureText: (t) => ({ width: t.length * 5 }) }) }) }, fetch: () => Promise.resolve({ ok: false }), Intl });
  for (const f of ["pdftext", "pdfpick"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/reader/" + f + ".js"), "utf8"), ctx);
  return PR;
}
const PR = load(), P = PR.pdfPick;
/* 一行字：寬窄不一（i、l 窄，m、w 寬），空格只是距離 */
const wide = (ch) => (/[ilj.,'!|]/.test(ch) ? 0.004 : /[mwMW]/.test(ch) ? 0.013 : /[\u3400-\u9fff]/.test(ch) ? 0.018 : 0.0085);
function line(text, x, y, { h = 0.014, k = 1 } = {}) {
  const out = []; let cx = x;
  for (const ch of text) { const w = wide(ch) * k; if (ch === " ") { cx += 0.0045 * k; continue; } out.push([ch, +cx.toFixed(5), y, +(cx + w).toFixed(5), +(y + h).toFixed(5)]); cx += w; }
  return out;
}
const page = (...lines) => { const chars = lines.flat(); return Object.assign(PR.pdfData ? {} : {}, { chars, segs: PR.pdfSegs(chars), aspect: 1.294 }); };
const text = (L, r) => { const q = PR.pdfQuote(L, r[0], r[1]); return q ? q.quote : ""; };
const mid = (c, f = 0.5) => [c[1] + (c[3] - c[1]) * f, (c[2] + c[4]) / 2];
const find = (L, word, nth = 0) => { const t = L.chars.map((c) => c[0]).join(""); let i = -1; do i = t.indexOf(word, i + 1); while (nth-- > 0); assert.ok(i >= 0, word); return i; };

test("every letter of a word picks that word, whichever side of the letter the pointer is on", () => {
  const L = page(line("The policy will maximise little minimal illumination", 0.1, 0.2), line("while swimming in many worlds", 0.1, 0.22));
  const words = "Thepolicywillmaximiselittleminimalilluminationwhileswimminginmanyworlds", list = ["The", "policy", "will", "maximise", "little", "minimal", "illumination", "while", "swimming", "in", "many", "worlds"];
  let at = 0;
  for (const w of list) for (let i = 0; i < w.length; i++, at++) for (const f of [0.06, 0.5, 0.94]) {
    assert.equal(L.chars[at][0], words[at]);
    assert.equal(text(L, P.wordAt(L, P.glyphAt(L, ...mid(L.chars[at], f)))), w, w + "[" + i + "] " + f);
  }
});

test("Chinese words follow the dictionary, and the right half of a character stays on that character", () => {
  const L = page(line("我們比較取樣策略與獎勵函數的設計", 0.1, 0.2));
  for (const [ch, want] of [["樣", "取樣"], ["略", "策略"], ["數", "函數"], ["計", "設計"], ["的", "的"]]) for (const f of [0.1, 0.9]) assert.equal(text(L, P.wordAt(L, P.glyphAt(L, ...mid(L.chars[find(L, ch)], f)))), want, ch + f);
});

test("a word cut at the end of a line is one word, a compound keeps its hyphen", () => {
  const L = page(line("we describe the method for train-", 0.1, 0.2), line("ing agents with rein\u0002", 0.1, 0.22), line("forcement learning and fine-", 0.1, 0.24), line("tuning of large models today", 0.1, 0.26));
  P.setVocab(new Map([["training", 3], ["fine", 2], ["tuning", 2], ["fine-tuning", 1]]));
  assert.equal(text(L, P.wordAt(L, P.glyphAt(L, ...mid(L.chars[find(L, "train-")])))), "training");
  assert.equal(text(L, P.wordAt(L, P.glyphAt(L, ...mid(L.chars[find(L, "forcement")])))), "reinforcement");
  assert.equal(text(L, P.wordAt(L, P.glyphAt(L, ...mid(L.chars[find(L, "tuning")])))), "tuning");
  assert.equal(PR.pdfJoinLines(["for train-", "ing agents and fine-", "tuning"]), "for training agents and fine-tuning");
  P.setVocab(null);
});

test("blank space picks nothing; a point just beside a letter still counts", () => {
  const L = page(line("short line", 0.1, 0.2), line("another line of text that runs further", 0.1, 0.22));
  assert.equal(P.glyphAt(L, 0.6, 0.207), null);
  assert.equal(P.glyphAt(L, 0.3, 0.5), null);
  const last = L.chars[find(L, "eanother")];
  assert.equal(text(L, P.wordAt(L, P.glyphAt(L, last[3] + 0.003, 0.207))), "line");
});

test("three clicks take the sentence, not the lines it sits on", () => {
  const L = page(line("Rewards are sparse. We follow Smith et al. (2020) and use the", 0.1, 0.2), line("loss in Eq. 3 for all runs. The result is stable.", 0.1, 0.22));
  assert.equal(text(L, P.sentAt(L, P.glyphAt(L, ...mid(L.chars[find(L, "follow")])))), "We follow Smith et al. (2020) and use the loss in Eq. 3 for all runs.");
  assert.equal(text(L, P.sentAt(L, P.glyphAt(L, ...mid(L.chars[find(L, "stable")])))), "The result is stable.");
  assert.deepEqual(P.sents("第一句。第二句！還有 1.5 倍。").length, 3);
});

test("a paragraph stops at an indent, a gap, a bullet and the other column", () => {
  const L = page(line("first paragraph starts here and goes", 0.12, 0.2), line("on to a second line that is as long", 0.1, 0.22), line("then ends.", 0.1, 0.24), line("The next one starts with an indent so", 0.12, 0.26), line("it is not the same paragraph", 0.1, 0.28), line("• a bullet item", 0.1, 0.3), line("• another bullet item", 0.1, 0.32), line("far below", 0.1, 0.42));
  const para = (w) => P.paraAt(L, P.glyphAt(L, ...mid(L.chars[find(L, w)]))[0]).join("-");
  assert.equal(para("first"), "0-2"); assert.equal(para("indent"), "3-4"); assert.equal(para("abullet"), "5-5"); assert.equal(para("farbelow"), "7-7");
});

test("dragging from the margin or past a short line stays on that line and in that column", () => {
  const rows = [];
  for (let i = 0; i < 9; i++) rows.push(line(i === 4 ? "short" : "left column text number " + i, 0.08, 0.2 + i * 0.02), line("right column text number " + i, 0.55, 0.2 + i * 0.02));
  const L = page(...rows), y = 0.2 + 4 * 0.02 + 0.007, k = (x, home) => L.segs[P.caretAt(L, x, y, home)[0]].items.map((i) => (i < 0 ? " " : L.chars[i][0])).join("");
  assert.equal(k(0.05), "short"); assert.equal(k(0.3), "short");
  const home = L.segs.findIndex((s) => L.chars[s.items[0]][0] === "l");
  assert.equal(k(0.47, home), "short");           // 欄和欄中間：從左欄開始拖的就留在左欄
  assert.match(k(0.6, home), /^right/);
});

test("one letter short or over snaps to the word, a deliberate part of a word does not", () => {
  const L = page(line("a sampling strategy for models", 0.1, 0.2)), at = (word, n) => { const i = find(L, word) + n; return P.posOf(L, i); };
  const [a, b] = P.tidy(L, at("sampling", 1), at("models", 1));
  assert.equal(text(L, [a, b]), "sampling strategy for");
  assert.equal(text(L, P.tidy(L, at("sampling", 0), at("strategy", 7))), "sampling strategy");
  assert.equal(text(L, P.tidy(L, at("sampling", 1), at("sampling", 4))), "amp");
  assert.equal(text(L, P.tidy(L, at("sampling", 3), at("strategy", 4))), "pling stra");
});

test("boxes of neighbouring lines never overlap, and the shape is one rounded piece per block", () => {
  const L = page(line("tall boxes on tight lines", 0.1, 0.2, { h: 0.026 }), line("overlap the one below", 0.1, 0.22, { h: 0.026 }), line("and the next", 0.1, 0.24, { h: 0.026 }));
  const r = P.rectsOf(L, [0, 0], [2, L.segs[2].items.length]);
  assert.equal(r.length, 3); assert.ok(r[0][3] <= r[1][1] + 1e-9 && r[1][3] <= r[2][1] + 1e-9, JSON.stringify(r));
  assert.equal(P.pathOf(r, 1.294).split("Z").length - 1, 1);
  assert.equal(P.pathOf([[0.7, 0.2, 0.9, 0.21], [0.1, 0.212, 0.3, 0.222]], 1.294).split("Z").length - 1, 2);  // 上下沒有重疊：兩塊
  assert.ok(!/NaN/.test(P.pathOf(r, 1.294)));
});

test("spaces marked by the PDF itself are used even when the gap is narrow", () => {
  const a = line("PrateekMittal", 0.1, 0.2), i = 7, dx = 0.0012;
  a.slice(i).forEach((c) => { c[1] += dx; c[3] += dx; });
  assert.equal(PR.pdfLines(a)[0].text, "PrateekMittal");
  a.splice(i, 0, [" ", a[i - 1][3], 0.214, a[i][1], 0.214]);
  assert.equal(PR.pdfLines(a)[0].text, "Prateek Mittal");
});
