// 滑鼠移入的規則不能只寫標籤名稱。瀏覽器遇到「.nsp:hover span」這種寫法，滑鼠移進任何一個大容器時，裡面所有的 span 都要重算樣式——
// 閱讀頁選字用的文字框、筆記裡的公式都是 span，一次上萬個，畫面就卡一下。會跟著外層變的那幾個元素加上類別 hv，規則寫成 span.hv。
//   node --test tests/test_css_hover.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const DIR = path.join(__dirname, "..", "easyread", "web", "css"), ALONE = new Set(["sprite.css", "spritepanel.css"]), MANY = new Set(["span", "div", "button", "svg", "i", "a", "g", "path", "*"]);  // 畫面上數量多的標籤
const split = (s, at) => { const out = []; let d = 0, cur = ""; for (const c of s) { if ("([".includes(c)) d++; if (")]".includes(c)) d--; if (d === 0 && at.includes(c)) { out.push(cur); cur = ""; } else cur += c; } return [...out, cur].map((x) => x.trim()).filter(Boolean); };
/* 一節選擇器有沒有點名（類別、編號、屬性）；:is()、:where() 裡每一個都點名也算 */
const named = (c) => { const m = c.match(/:(?:is|where)\(((?:[^()]|\([^()]*\))*)\)/); const bare = c.replace(/::?[\w-]+(\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))?/g, ""); return /[.#[]/.test(bare) || (!/^[a-z]/i.test(bare) && !!m && split(m[1], ",").every(named)); };
const tagOf = (c) => (c.match(/^[a-z][\w-]*/i) || ["*"])[0].toLowerCase();
function bad(css) {
  const out = []; for (const m of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{[^{}]*\}/g)) { if (/^\s*@/.test(m[1])) continue; for (const sel of split(m[1], ",")) { const c = split(sel, " >+~\n\t"); if (c.length < 2 || !c.slice(0, -1).some((x) => /:(hover|active|focus|focus-within|focus-visible)\b/.test(x))) continue; const last = c[c.length - 1]; if (!named(last) && MANY.has(tagOf(last))) out.push(sel.replace(/\s+/g, " ")); } } return out;
}
test("認得出哪些寫法不行", () => { assert.deepEqual(bad(".a:hover span{} .a:hover span.hv{} .a:hover > *{} .a:hover :is(svg.x, svg.y){} .a:hover svg:is(.x, .y){} .a span:hover{} .b:hover .c i::after{}"), [".a:hover span", ".a:hover > *", ".a:hover svg:is(.x, .y)", ".b:hover .c i::after"]); });
test("滑鼠移入的規則都點名到元素，不會牽動整頁", () => { const all = fs.readdirSync(DIR).filter((f) => f.endsWith(".css") && !ALONE.has(f)).flatMap((f) => bad(fs.readFileSync(path.join(DIR, f), "utf8")).map((x) => f + "：" + x)); assert.deepEqual(all, []); });
