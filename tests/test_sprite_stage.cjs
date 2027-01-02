// 精靈的舞台和面板的液體：位置、彈簧、形狀、姿勢的對應，還有圖集和後端說得一不一樣。  node --test tests/test_sprite_stage.cjs
const { test } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const WEB = path.join(__dirname, "../easyread/web"), box = { PR: {}, matchMedia: () => ({ matches: false }), Math, console }; box.window = box; vm.createContext(box); for (const f of ["icons", "tools", "stage", "puppet", "fx"]) vm.runInContext(fs.readFileSync(path.join(WEB, "js/sprite", f + ".js"), "utf8"), box); const { PR } = box, M = PR.stageMath, F = PR.fxMath, B = require("../electron/sprite-body.cjs");
const list = (x) => JSON.parse(JSON.stringify(x));

test("兩圈工具：不互相重疊、都在視窗裡、左右對稱", () => {
  const W = B.PET.w, H = B.PET.h, C = [220, 230]; for (const [n, r, step, size] of [[8, 116, 30, 24.5], [11, 178, 21, 22.5], [5, 116, 42, 24.5], [1, 116, 30, 24.5], [3, 116, 30, 24.5]]) {
    const at = Array.from({ length: n }, (_, i) => M.spot(i, n, r, step).map((v, k) => v + C[k])); for (const [x, y] of at) assert.ok(x - size >= 0 && x + size <= W && y - size >= 0 && y + size <= H, n + " 顆：" + [x, y]);
    for (let i = 1; i < n; i++) assert.ok(Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]) >= size * 2, n + " 顆太擠"); assert.ok(Math.abs(at[0][0] + at[n - 1][0] - 2 * C[0]) < 0.01);
  }
  const a = Array.from({ length: 8 }, (_, i) => M.spot(i, 8, 116, 30)), b = Array.from({ length: 11 }, (_, i) => M.spot(i, 11, 178, 21)); for (const p of a) for (const q of b) assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) > 47, "內外圈撞在一起");
});
test("玻璃球從門心出發、停在自己的位置", () => { const [x0, y0] = M.fly(80, -60, 0), [x1, y1] = M.fly(80, -60, 1); assert.ok(Math.hypot(x0, y0) < 0.01); assert.ok(Math.abs(x1 - 80) < 0.01 && Math.abs(y1 + 60) < 0.01); });
test("彈簧：會停在目標，畫面卡一下也不會爆掉", () => { let x = 0, v = 0; for (let i = 0; i < 240; i++) [x, v] = M.spring(x, v, 1, 250, 19, 1 / 60); assert.ok(Math.abs(x - 1) < 0.001 && Math.abs(v) < 0.01); [x, v] = M.spring(0, 0, 1, 330, 12, 0.05); assert.ok(Number.isFinite(x) && Math.abs(x) < 3); });
test("圖示的小動作做完一定回到原樣", () => { for (const k of ["spin", "turn", "flip", "scribble", "shout", "fling", "blink", "poke", "jump", ""]) { const [a, x, y, w, h] = M.gesture(k, 1); assert.ok(Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6 && Math.abs(Math.abs(w) - 1) < 1e-6 && Math.abs(h - 1) < 1e-6, k); assert.ok(Math.abs(a % 180) < 1e-6, k); } });

test("面板的外框：點都在邊上、數量對、圓角夠密", () => {
  const n = 72, P = F.frame(14, 12, 440, 300, 20, n); assert.equal(P.length, n); for (const [x, y] of P) assert.ok(x >= 13.99 && x <= 454.01 && y >= 11.99 && y <= 312.01); for (const [x, y] of P) { const ix = Math.min(x - 14, 454 - x), iy = Math.min(y - 12, 312 - y); if (ix < 20 && iy < 20) assert.ok(Math.abs(Math.hypot(20 - ix, 20 - iy) - 20) < 0.01, "圓角不圓"); else assert.ok(Math.min(ix, iy) < 0.01, "不在邊上"); }
  assert.ok(P.filter(([x, y]) => x < 34 && y < 32).length >= 4, "圓角的點太少會被切平"); assert.equal(F.smooth(P, 3).length, n * 3);
});
test("液體：從零開始、越來越大、最後剛好貼滿；收起來反過來", () => {
  for (const d of [30, 200, 500]) { let was = -1; for (let p = 0; p <= 1.0001; p += 0.05) { const k = F.reach(Math.min(1, p), d, 500); assert.ok(k >= was - 1e-6 && k <= 1.0001, d + "@" + p); was = k; } assert.equal(F.reach(1, d, 500), 1); assert.ok(F.reach(0, d, 500) < 0.02); assert.ok(F.drain(0, d, 500) < 1e-6 && F.drain(1, d, 500) > 0.98); } assert.equal(F.hole(0), 0); assert.equal(F.hole(1), 1); assert.equal(F.hole(0.2), 0);
});

test("姿勢：素材有就用、沒有就用最接近的，一定找得到一張", () => {
  const all = ["armor", "done", "fold", "idle", "idle_drag", "idle_lens", "love", "oops", "sleep", "talk_horn", "think_pen", "wow"]; for (const [m, want] of [["idle", "idle"], ["think", "think_pen"], ["talk", "talk_horn"], ["held", "idle_drag"], ["lens", "idle_lens"], ["dizzy", "oops"], ["不認得的", "idle"]]) assert.equal(PR.puppetPose(all, m), want); assert.equal(PR.puppetPose(["idle"], "armor"), "idle"); assert.equal(PR.puppetPose(["hero"], "sleep"), "hero");
});
test("圖集：每一種工具都有圖示和顏色，圖檔的格子數對", () => {
  for (const k of Object.keys(PR.SP)) { assert.ok(PR.spIcons.includes(PR.spIcons2[k] || k), k + " 沒有圖示"); assert.match(PR.spTone(k), /^#[0-9a-f]{6}$/); } const [c, r] = PR.spGrid, f = fs.readFileSync(path.join(WEB, "img/sprite-icons.webp")), at = f.indexOf("VP8"), ext = f.toString("latin1", 12, 16) === "VP8X" ? [1 + f.readUIntLE(24, 3), 1 + f.readUIntLE(27, 3)] : null; assert.ok(at > 0); if (ext) assert.equal(ext[0] / c, ext[1] / r, "格子要是正方形"); assert.ok(f.length < 400000);
});
test("配色：匯入的角色用素材的顏色，沒有就是 Kelvin 的", () => { const a = list(PR.spLook({ color: { portal: "#a7f52b", night: "#18302e" } })), b = list(PR.spLook(null)); assert.equal(a.a, "#a7f52b"); assert.equal(a.deep, "#18302e"); assert.match(a.b, /^#[0-9a-f]{6}$/); assert.notEqual(a.b, a.a); assert.equal(b.a, "#7df2d2"); assert.deepEqual(list(PR.spLook({ color: {} })), b, "素材沒寫顏色：用預設的"); });
test("公開的程式裡只有原創的角色：素材包、角色圖都不在版本控制裡", () => { const { execFileSync } = require("node:child_process"); let out = ""; try { out = execFileSync("git", ["ls-files", "easyread", "scripts", "electron", "tests"], { cwd: path.join(__dirname, ".."), encoding: "utf8" }); } catch (_) { return; } assert.ok(!/characters\/|motion\/|props\/portal|garage\.png|\.zip$/m.test(out)); });
test("設定頁也會載入 lab.css、kelvin.css：變數和類別不能和主程式撞名", () => {
  const css = (f) => fs.readFileSync(path.join(WEB, "css", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""); for (const m of (css("lab.css") + css("kelvin.css")).matchAll(/(?:^|[{;\s])(--[\w-]+)\s*:/g)) assert.match(m[1], /^--(lb-|lq|k)/, m[1]);
  for (const f of ["lab.css", "kelvin.css"]) for (const m of css(f).matchAll(/\.([a-z][\w-]*)/g)) assert.match(m[1], /^(si|hv|lb-|kv-|kelvin|popped|waving|fizzy|webp)/, f + " ." + m[1]);
});
