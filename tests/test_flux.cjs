// 流體外觀：場景、配色、後備圖、字型要互相對得上；升級時的預設只補一次。  node --test tests/test_flux.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), path = require("path"), crypto = require("crypto"), vm = require("vm");
const WEB = path.join(__dirname, "..", "easyread", "web"), read = (f) => fs.readFileSync(path.join(WEB, f), "utf8");
require("../easyread/web/js/common/flux.js");
const css = read("css/flux.css"), util = read("js/common/util.js"), fonts = read("css/fonts.css");

test("六個場景：著色器、選單、配色、深淺兩張後備圖都有", () => {
  const names = globalThis.FoliFlux.names, menu = Array.from(util.matchAll(/\["flux-(\w+)", PR\.t\(/g)).map((m) => m[1]);
  assert.deepEqual(menu.sort(), names.slice().sort());
  for (const n of names) {
    assert.ok(Number.isFinite(globalThis.FoliFlux.START[n]), n + " 沒有靜止時的那一刻");
    assert.ok(css.includes(`[data-skin="flux-${n}"] {`) && css.includes(`.sk-scope[data-skin="flux-${n}"][data-mode="dark"]`), n + " 的配色");
    for (const t of ["dark", "light"]) assert.ok(fs.statSync(path.join(WEB, "flux", `${n}-${t}.webp`)).size > 2000, `${n}-${t}.webp`);
  }
});

/* 只把 util.js 裡外觀那一段拿出來跑 */
function look(saved) {
  const store = { "easyread-prefs": saved }, PR = { t: (s) => s, ls: { get: (k, d) => (k in store ? structuredClone(store[k]) : d), set: (k, v) => { store[k] = structuredClone(v); } } };
  const a = util.indexOf("  PR.ACCENTS ="), b = util.indexOf("  PR.accent = ()");
  vm.runInNewContext(util.slice(a, b), { PR, location: { protocol: "http:" }, structuredClone, Number, Math, Object });
  return { PR, store };
}
test("第一次打開新版：換成液態鉻、強調色跟著風格；拿掉的舊主題也換成液態鉻；只補一次", () => {
  const fresh = look({ theme: "dark", skin: "", accent: "blue" });
  assert.deepEqual([fresh.PR.look().skin, fresh.PR.look().accent, fresh.store["easyread-prefs"].lookV], ["flux-metal", "violet", 1]);
  const picked = look({ skin: "paper", accent: "teal" });
  assert.deepEqual([picked.PR.look().skin, picked.PR.look().accent], ["flux-metal", "teal"]);  // 紙本在 tw.19 拿掉了
  assert.equal(look({ skin: "", backdrop: "dawn" }).PR.look().backdrop, "auto");  // 舊的漸層背景也是
  const back = look({ lookV: 1, skin: "", accent: "blue" });  // 換過之後又自己選回純色
  assert.deepEqual([back.PR.look().skin, back.PR.look().accent], ["", "blue"]);
  assert.equal(look({ skin: "", backdrop: "image", backdropV: 3 }).PR.look().backdrop, "image");  // 自選的背景圖留著
});
test("亂寫的偏好會被擋下來", () => {
  const { PR } = look({ lookV: 1, skin: "flux-nope", uifont: "comic", flow: "crazy" });
  assert.deepEqual([PR.look().skin, PR.look().uifont, PR.look().flow], ["flux-metal", "tech", "react"]);
});

test("字型：樣式表指到的檔案都在；介面上會出現的字全部在常用的第一段", () => {
  for (const m of fonts.matchAll(/url\(\/web\/(fonts\/[^)]+)\)/g)) { const [file, v] = m[1].split("?v="); assert.ok(fs.existsSync(path.join(WEB, file)), file); assert.equal(v, crypto.createHash("sha256").update(fs.readFileSync(path.join(WEB, file))).digest("hex").slice(0, 8), file + " 換過了但網址沒變"); }
  const span = /plex-tc-500-a\.woff2.*?unicode-range: ([^;]+);/.exec(fonts)[1], have = new Set();
  for (const p of span.split(",")) { const [a, b] = p.trim().slice(2).split("-").map((x) => parseInt(x, 16)); for (let i = a; i <= (b || a); i++) have.add(i); }
  const tw = JSON.parse(read("i18n/zh-TW.json")), miss = new Set();
  for (const v of Object.values(tw)) for (const c of v) if (c.codePointAt(0) >= 0x2e80 && !have.has(c.codePointAt(0))) miss.add(c);
  assert.deepEqual(Array.from(miss), [], "這些字不在第一段：重跑 scripts/build_fonts.py <資料夾> a，並更新 fonts.css");
});
