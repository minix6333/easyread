// 類別撞名：後來加的樣式檔不能重新定義別的檔已經在用的類別（撞到的話，別的畫面會整個排壞）。  node --test tests/test_css_names.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");

const DIR = path.join(__dirname, "..", "easyread", "web", "css");
const NEW = ["atlas.css", "stats.css", "notebook.css", "closeup.css", "exam.css", "stars.css", "radar.css", "xray.css", "sheets.css", "side.css"];
const EXT = path.join(__dirname, "..", "easyread", "web", "ext", "page");
const SHARED = new Set(["bar-side", "lib", "side-grip", "srow", "list"]);  // 本來就是在改同一個元件的

const own = (file, dir = DIR) => {
  const s = fs.readFileSync(path.join(dir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), out = new Set();
  for (const m of s.matchAll(/([^{}]+)\{([^{}]*)\}/g)) for (const sel of m[1].split(/,(?![^(]*\))/)) { const k = /^\.([\w-]+)$/.exec(sel.trim()); if (k) out.add(k[1]); }
  return out;
};

test("新的樣式檔用自己的類別名稱", () => {
  const all = Object.fromEntries(fs.readdirSync(DIR).filter((f) => f.endsWith(".css")).map((f) => [f, own(f)])), bad = [];
  for (const f of NEW.filter((x) => all[x])) for (const [g, names] of Object.entries(all)) if (g !== f) for (const n of all[f]) if (names.has(n) && !SHARED.has(n)) bad.push(`.${n}：${f} 和 ${g}`);
  assert.deepEqual(bad, []);
});

test("擴充功能的閱讀頁和程式共用樣式：自己的類別也不能撞名", () => {
  const all = Object.fromEntries(fs.readdirSync(DIR).filter((f) => f.endsWith(".css")).map((f) => [f, own(f)])), bad = [];
  for (const n of own("viewer.css", EXT)) for (const [g, names] of Object.entries(all)) if (names.has(n)) bad.push(`.${n}：viewer.css 和 ${g}`);
  assert.deepEqual(bad, []);
});
