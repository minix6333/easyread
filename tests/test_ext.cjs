// 瀏覽器擴充功能的純函式：認網址、讀介紹頁、把字串成行、找章節和參考文獻、合併筆記。  node --test tests/test_ext.cjs
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), { test } = require("node:test"), { pathToFileURL } = require("node:url");
const EXT = path.join(__dirname, "../easyread/web/ext/lib");
/* 這幾支是給瀏覽器用的模組（.js、export）：抄成 .mjs 再載 */
const os = require("node:os"), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "foli-ext-"));
const load = (n) => { const f = path.join(tmp, n + ".mjs"); fs.writeFileSync(f, fs.readFileSync(path.join(EXT, n + ".js"), "utf8")); return import(pathToFileURL(f).href); };
test.after(() => fs.rmSync(tmp, { recursive: true, force: true }));

test("看網址就知道是不是 PDF", async () => {
  const s = await load("sites");
  for (const u of ["https://arxiv.org/pdf/2305.18290", "https://arxiv.org/pdf/2305.18290v3", "https://www.arxiv.org/pdf/cs/0112017v1", "https://openreview.net/pdf?id=abc", "https://aclanthology.org/2023.acl-long.1.pdf", "https://x.org/a.PDF?dl=1", "https://dl.acm.org/doi/pdf/10.1145/3292500.3330701",
    "https://www.biorxiv.org/content/10.1101/2020.01.01.000001v1.full.pdf", "https://link.springer.com/content/pdf/10.1007/s11263-015-0816-y.pdf", "https://hal.science/hal-01234567/document"]) assert.equal(s.isPdfUrl(u), true, u);
  for (const u of ["https://arxiv.org/abs/2305.18290", "https://x.org/pdf-guide", "file:///a.pdf", "javascript:1", "", null, "https://x.org/?f=a.pdf"]) assert.equal(s.isPdfUrl(u), false, String(u));
});

test("介紹頁換成 PDF、PDF 找得回介紹頁、同一篇認得出來", async () => {
  const s = await load("sites");
  assert.equal(s.pdfUrl("https://arxiv.org/abs/2305.18290v2"), "https://arxiv.org/pdf/2305.18290v2");
  assert.equal(s.pdfUrl("https://openreview.net/forum?id=a%2Fb"), "https://openreview.net/pdf?id=a%2Fb");
  assert.equal(s.pdfUrl("https://x.org/a.pdf"), "https://x.org/a.pdf");
  assert.equal(s.landing("https://arxiv.org/pdf/2305.18290"), "https://arxiv.org/abs/2305.18290");
  assert.equal(s.landing("https://aclanthology.org/2023.acl-long.1.pdf"), "https://aclanthology.org/2023.acl-long.1/");
  assert.equal(s.landing("https://x.org/a.pdf"), "");
  assert.equal(s.same("https://arxiv.org/pdf/2305.18290#page=3"), s.same("http://www.arxiv.org/abs/2305.18290"));
  assert.equal(s.same("https://www.x.org/a.pdf?utm_source=mail#page=2"), "x.org/a.pdf");
  assert.notEqual(s.same("https://x.org/get?id=1"), s.same("https://x.org/get?id=2"));
});

test("從網頁的標記讀出標題、作者、年份；arXiv 的回答也讀得懂", async () => {
  const s = await load("sites");
  const m = s.parseMeta('<meta name="citation_title" content="A &amp; B: Deep Things"><meta name="citation_author" content="Lovelace, Ada"><meta name="citation_author" content="Alan Turing"><meta name="citation_publication_date" content="2023/05/29"><meta name="citation_pdf_url" content="/p/1.pdf">', "https://x.org/p/1");
  assert.equal(m.title_en, "A & B: Deep Things");
  assert.match(m.authors, /Lovelace/); assert.match(m.authors, /Turing/);
  assert.equal(String(m.year), "2023");
  assert.equal(m.pdf, "https://x.org/p/1.pdf");
  const a = s.parseArxiv("<feed><title>x</title><entry><title>Direct\n  Preference</title><summary>We\nshow</summary><published>2023-05-29T17:57:46Z</published><author><name>Rafael Rafailov</name></author><author><name>Archit Sharma</name></author></entry></feed>");
  assert.equal(a.title_en, "Direct Preference"); assert.equal(a.authors, "Rafael Rafailov, Archit Sharma"); assert.equal(String(a.year), "2023"); assert.equal(a.abstract_en, "We show");
  assert.deepEqual(s.parseArxiv("<feed></feed>"), {});
});

test("成行、章節、參考文獻、附錄、圖表的連結：和 peek.py 一模一樣", async () => {
  const L = await load("lines"), d = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures/small_paper_chars.json"), "utf8")), lines = {};
  for (const [n, c] of Object.entries(d.chars)) lines[n] = L.linesOf(c);
  assert.deepEqual(Object.fromEntries(Object.entries(lines).map(([n, v]) => [n, v.map((l) => l.t)])), d.expect.text);
  const refs = L.refsStart(lines);
  assert.deepEqual(refs, d.expect.refs);
  assert.deepEqual(L.appendixStart(lines, refs), d.expect.appendix);
  assert.deepEqual(L.sections(lines, refs), d.expect.sections);
  assert.deepEqual(L.slideTitles(lines), d.expect.titles);
  assert.deepEqual(L.mentions(lines), d.expect.mentions);
});

test("行首的「Figure 1 shows」不是題注", async () => {
  const L = await load("lines"), row = (y, t) => ({ t, b: [0.1, y, 0.9, y + 0.01], i: [...t].map((c, k) => [0.1 + k * 0.01, y, 0.11 + k * 0.01, y + 0.01]) });
  const m = L.mentions({ 1: [row(0.1, "Figure 1 shows the pipeline."), row(0.2, "as in Figure 1 above")], 2: [row(0.3, "Figure 1: The pipeline.")] });
  assert.deepEqual(m[1].map((x) => [x.to, x.y]), [[2, 0.3], [2, 0.3]]);
});
