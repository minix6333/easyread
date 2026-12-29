// 強調色（css/accent.css，由 scripts/gen_accent.cjs 產生）：漸層上的字、拿來寫字的顏色都要看得清楚；設定裡挑得到的每一個都有定義。  node --test tests/test_accent.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const web = path.join(__dirname, "../easyread/web"), css = fs.readFileSync(path.join(web, "css/accent.css"), "utf8");
const lin = (v) => ((v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4), rgb = (h) => { h = h.slice(1); return h.length === 3 ? [...h].map((c) => parseInt(c + c, 16)) : [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };
const lum = (h) => { const [r, g, b] = rgb(h).map(lin); return .2126 * r + .7152 * g + .0722 * b; }, ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const rules = [...css.matchAll(/^([^{}\n]+)\{([^{}]*)\}$/gm)].map((m) => ({ sel: m[1].trim(), v: Object.fromEntries([...m[2].matchAll(/--([\w-]+): (#[0-9a-fA-F]{3,6})/g)].map((x) => [x[1], x[2]])) })).filter((r) => Object.keys(r.v).length >= 5);

test("漸層上的字、寫字的顏色，對比都夠", () => {
  assert.equal(rules.length, 14 * 2 + 12 * 2);
  for (const r of rules) {
    const v = r.v, ink = v["sk-i"] || v["accent-ink"], text = v["sk-accent"] || v.accent, dark = /data-theme="dark"/.test(r.sel);
    for (const c of [v["sk-a"] || v["acc-a"], v["sk-b"] || v["acc-b"], v["sk-c"] || v["acc-c"]]) assert.ok(ratio(c, ink) >= 4.5, r.sel + " " + c + " / " + ink + " " + ratio(c, ink).toFixed(2));
    assert.ok(ratio(text, dark ? "#1b1d23" : "#e7e9ee") >= 4.2, r.sel + " 文字 " + text);
  }
});
test("設定裡挑得到的顏色、每一款底圖都有定義", () => {
  const util = fs.readFileSync(path.join(web, "js/common/util.js"), "utf8"), list = (name) => [...new RegExp("PR\\." + name + " = \\[([\\s\\S]*?)\\];").exec(util)[1].matchAll(/\["([\w-]*)"/g)].map((m) => m[1]);
  for (const id of list("ACCENTS")) if (id !== "violet") assert.equal(css.split('html[data-accent="' + id + '"]').length, 3, id);
  for (const id of list("FLUX")) assert.ok(css.includes('[data-skin="' + id + '"] { --sk-a'), id);
});
test("每一頁都載入了圖示和強調色的樣式，強調色排在風格後面", () => {
  for (const f of ["shell", "library", "reader", "note", "sheets"]) {
    const links = [...fs.readFileSync(path.join(web, f + ".html"), "utf8").matchAll(/href="\/web\/css\/([\w-]+)\.css"/g)].map((m) => m[1]);
    assert.ok(links.includes("icons"), f); assert.ok(links.indexOf("accent") > links.indexOf("looks"), f);
  }
});
