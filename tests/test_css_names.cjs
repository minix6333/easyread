// 類別撞名：後來加的樣式檔不能重新定義別的檔已經在用的類別（撞到的話，別的畫面會整個排壞）。  node --test tests/test_css_names.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");

const DIR = path.join(__dirname, "..", "easyread", "web", "css");
const NEW = ["atlas.css", "stats.css", "notebook.css", "closeup.css", "exam.css", "stars.css", "radar.css", "xray.css", "sheets.css", "side.css", "kelvin.css"];
const EXT = path.join(__dirname, "..", "easyread", "web", "ext", "page");
const SHARED = new Set(["bar-side", "lib", "side-grip", "srow", "list"]);  // 本來就是在改同一個元件的

// 桌面精靈的小視窗是獨立的頁面，不會和程式其他的樣式載在一起（角色本身的 kelvin.css 設定頁會載入，照樣要檢查）
const ALONE = new Set(["sprite.css", "spritepanel.css"]);

const own = (file, dir = DIR) => {
  const s = fs.readFileSync(path.join(dir, file), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""), out = new Set();
  for (const m of s.matchAll(/([^{}]+)\{([^{}]*)\}/g)) for (const sel of m[1].split(/,(?![^(]*\))/)) { const k = /^\.([\w-]+)$/.exec(sel.trim()); if (k) out.add(k[1]); }
  return out;
};

test("新的樣式檔用自己的類別名稱", () => {
  const all = Object.fromEntries(fs.readdirSync(DIR).filter((f) => f.endsWith(".css") && !ALONE.has(f)).map((f) => [f, own(f)])), bad = [];
  for (const f of NEW.filter((x) => all[x])) for (const [g, names] of Object.entries(all)) if (g !== f) for (const n of all[f]) if (names.has(n) && !SHARED.has(n)) bad.push(`.${n}：${f} 和 ${g}`);
  assert.deepEqual(bad, []);
});

test("擴充功能的閱讀頁和程式共用樣式：自己的類別也不能撞名", () => {
  const all = Object.fromEntries(fs.readdirSync(DIR).filter((f) => f.endsWith(".css") && !ALONE.has(f)).map((f) => [f, own(f)])), bad = [];
  for (const n of own("viewer.css", EXT)) for (const [g, names] of Object.entries(all)) if (names.has(n)) bad.push(`.${n}：viewer.css 和 ${g}`);
  assert.deepEqual(bad, []);
});

/* 同一個名字在一個檔裡單獨寫了外框（留白、圓角、定位、底色），在別的檔卻是另一個東西：那個外框會套到不相干的地方。
   （.kbd 是快捷鍵視窗畫的鍵盤，也是選單右邊的快捷鍵 → 每個選單的快捷鍵都被撐成一個大圓；.where 是閱讀頁上面的位置標示，也是卡片的頁碼籤 → 頁碼一直看不見。）
   下面這幾個看過了，是同一個元件在不同地方微調。新的撞名要嘛改名字，要嘛確定是同一個東西再加進來。 */
const SAME = new Set("badge bk btn card cd-row chip cv dialog dots due en field gb-cap grid2 input kv lib main nai orb pv-r row sc scn seg set-h side spin switch td td-c thumb topbar".split(" "));
test("同一個類別名稱不會在別的地方被當成另一個東西", () => {
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith(".css") && !ALONE.has(f)), WEB = path.join(DIR, ".."), BOX = /(?:^|;)\s*(padding|display|position|width|height|min-width|border-radius|background|box-shadow|margin|opacity|visibility)\s*:/;
  const rules = Object.fromEntries(files.map((f) => [f, Array.from(fs.readFileSync(path.join(DIR, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)).flatMap((m) => m[1].split(/,(?![^(]*\))/).map((x) => [x.trim().replace(/\s+/g, " "), m[2]]))]));
  const src = []; const walk = (p) => fs.readdirSync(p, { withFileTypes: true }).forEach((e) => { const q = path.join(p, e.name); if (e.isDirectory()) { if (!/^(vendor|fonts|i18n|ext)$/.test(e.name)) walk(q); } else if (/\.(js|html)$/.test(e.name)) src.push(fs.readFileSync(q, "utf8")); }); walk(WEB);
  const bare = {}, bad = [];
  for (const f of files) for (const [sel, body] of rules[f]) { const m = /^\.([\w-]+)$/.exec(sel); if (m && BOX.test(body)) (bare[m[1]] = bare[m[1]] || new Set()).add(f); }
  for (const [k, where] of Object.entries(bare)) {
    if (SAME.has(k) || k.length > 6) continue;
    const other = files.filter((f) => !where.has(f)).flatMap((f) => rules[f].filter(([sel]) => new RegExp("\\S[ >]+\\." + k + "(?![\\w-])[^ ]*$").test(sel)).map(([sel]) => f + " " + sel));
    if (other.length && src.filter((s) => new RegExp("class=\\\\?[\"'](?:[^\"']* )?" + k + "[\"' ]").test(s)).length > 1) bad.push("." + k + "：" + Array.from(where).join("、") + " 單獨定義，" + other[0].slice(0, 70) + " 另外在用");
  }
  assert.deepEqual(bad, []);
});
