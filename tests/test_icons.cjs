// 用到的圖示都要有定義：少一個，那顆按鈕就是空白的。  node --test tests/test_icons.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const root = path.join(__dirname, "../easyread/web/js"), files = fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith(".js"));
const src = Object.fromEntries(files.map((f) => [f, fs.readFileSync(path.join(root, f), "utf8")]));

test("every icon named in the code exists", () => {
  const defs = new Set(), miss = {};
  for (const s of Object.values(src)) for (const m of s.matchAll(/(?:^|[\s,{])"?([\w-]+)"?:\s*['"`]<(?:path|circle|rect|line|poly|ellipse|g)\b/g)) defs.add(m[1]);
  assert.ok(defs.size > 250, "圖示的定義沒讀到：" + defs.size);
  const key = Object.keys(src).find((f) => /sprite[\\/]icons\.js$/.test(f)), atlas = new Set(src[key].match(/const N = "([^"]+)"/)[1].split(" ")); assert.ok(atlas.size >= 40, "精靈的圖集沒讀到");  // 精靈用自己的圖集
  for (const [f, s] of Object.entries(src))
    for (const m of s.matchAll(/(?:\bPR\.icon|\bic|\bicon)\(\s*"([\w-]+)"\s*[,)]|\bicon:\s*"([\w-]+)"/g)) {
      const k = m[1] || m[2];
      if (/sprite[\\/]/.test(f) ? atlas.has(k) : false) continue;
      if (!defs.has(k) && !defs.has("l-" + k)) (miss[k] = miss[k] || new Set()).add(f);  // l-：給使用者挑的那一批（資料夾、筆記的圖示）
    }
  assert.deepEqual(Object.entries(miss).map(([k, v]) => k + " ← " + [...v].join(", ")), []);
});
