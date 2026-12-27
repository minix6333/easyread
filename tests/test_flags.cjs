"use strict";
// 頁面筆記的純函式：標籤疊放、空白夠不夠寬、標籤上放幾個字（flags.js）；總覽尺把靠近的併成一格（noterail.js）
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const JS = path.join(__dirname, "..", "easyread", "web", "js", "reader");
function load() {
  const window = { PR: { state: {} } }, box = { window, console };
  for (const f of ["flags.js", "noterail.js"]) vm.runInNewContext(fs.readFileSync(path.join(JS, f), "utf8"), box);
  return window.PR;
}
const plain = (o) => JSON.parse(JSON.stringify(o));
const it = (id, y, h) => ({ id, y, h: h == null ? 40 : h });

test("標籤：不擠就在原來的高度，擠到就照順序往下讓", () => {
  const PR = load();
  assert.deepEqual(plain(PR.flagStack([it("b", 300), it("a", 100)], 1000, 6)), { a: 100, b: 300 });
  assert.deepEqual(plain(PR.flagStack([it("a", 100), it("b", 110), it("c", 112)], 1000, 6)), { a: 100, b: 146, c: 192 });
});

test("標籤：最後幾片超出頁底，整串往上推，不會疊到；整頁塞滿就照順序往下排", () => {
  const PR = load(), t = PR.flagStack([it("a", 500), it("b", 560), it("c", 580)], 600, 6);
  assert.equal(t.c + 40, 600);
  assert.ok(t.b + 40 + 6 <= t.c && t.a + 40 + 6 <= t.b, JSON.stringify(t));
  assert.equal(t.a, 468);
  const full = PR.flagStack(["a", "b", "c", "d"].map((x, i) => it(x, i * 10, 60)), 150, 6), v = Object.values(plain(full)).sort((x, y) => x - y);
  for (let i = 1; i < v.length; i++) assert.ok(v[i] - v[i - 1] >= 66, v.join());
  assert.ok(v[0] >= 0);
});

test("空白夠寬放得下字，不夠寬縮成色籤", () => {
  const PR = load();
  assert.deepEqual(plain(PR.flagFit(212)), { mode: "full", w: 184 });
  assert.deepEqual(plain(PR.flagFit(600)), { mode: "full", w: 236 });
  assert.equal(PR.flagFit(80).mode, "mini");
  assert.equal(PR.flagFit(-300).mode, "mini");
});

test("標籤上的字：短的原樣，長的在句子斷，不把公式、粗體切一半", () => {
  const PR = load();
  assert.equal(PR.flagClip("  收斂比較快 "), "收斂比較快");
  const a = PR.flagClip("第一句講完了。第二句還沒講完就太長了而且一直一直一直寫", 14);
  assert.equal(a, "第一句講完了。…");
  assert.equal((PR.flagClip("前面的字前面的字 $\\theta_{t+1} = \\theta_t$ 後面", 18).match(/\$/g) || []).length % 2, 0);
  assert.equal((PR.flagClip("重點是 **非常非常重要的一段話** 結束", 12).match(/\*\*/g) || []).length % 2, 0);
});

test("總覽尺：靠近的併成一格，有寫字的顏色蓋過只有畫線的", () => {
  const PR = load();
  const t = PR.railTicks([{ id: "h", at: 0.1, c: "c-pink", weak: true }, { id: "n", at: 0.104, c: "c-blue", text: "記一下" }, { id: "z", at: 0.5, c: "q", text: "為什麼" }], 0.01);
  assert.deepEqual(plain(t.map((x) => [x.ids, x.c, x.weak, x.text])), [[["h", "n"], "c-blue", false, ["記一下"]], [["z"], "q", false, ["為什麼"]]]);
});
