// 精靈的舞台和面板的液體：位置、彈簧、形狀、姿勢的對應，還有圖集和後端說得一不一樣。  node --test tests/test_sprite_stage.cjs
const { test } = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const WEB = path.join(__dirname, "../easyread/web"), box = { PR: {}, matchMedia: () => ({ matches: false }), Math, console }; box.window = box; vm.createContext(box); for (const f of ["icons", "tools", "tent", "stage", "puppet", "fx"]) vm.runInContext(fs.readFileSync(path.join(WEB, "js/sprite", f + ".js"), "utf8"), box); const { PR } = box, M = PR.stageMath, TT = PR.tent, B = require("../electron/sprite-body.cjs");
const list = (x) => JSON.parse(JSON.stringify(x));

test("兩圈工具：不互相重疊、都在視窗裡、左右對稱", () => {
  const W = B.PET.w, H = B.PET.h, C = [220, B.PET.h - 100]; for (const [n, r, step, size] of [[8, 116, 30, 25.5], [11, 178, 21, 23.5], [5, 116, 42, 25.5], [1, 116, 30, 25.5], [3, 116, 30, 25.5]]) {
    const at = Array.from({ length: n }, (_, i) => M.spot(i, n, r, step).map((v, k) => v + C[k])); for (const [x, y] of at) assert.ok(x - size >= 0 && x + size <= W && y - size >= 0 && y + size <= H, n + " 顆：" + [x, y]);
    for (let i = 1; i < n; i++) assert.ok(Math.hypot(at[i][0] - at[i - 1][0], at[i][1] - at[i - 1][1]) >= size * 2, n + " 顆太擠"); assert.ok(Math.abs(at[0][0] + at[n - 1][0] - 2 * C[0]) < 0.01);
  }
  const a = Array.from({ length: 8 }, (_, i) => M.spot(i, 8, 116, 30)), b = Array.from({ length: 11 }, (_, i) => M.spot(i, 11, 178, 21)); for (const p of a) for (const q of b) assert.ok(Math.hypot(p[0] - q[0], p[1] - q[1]) > 49, "內外圈撞在一起");
});
test("玻璃球從門心出發、停在自己的位置", () => { const [x0, y0] = M.fly(80, -60, 0), [x1, y1] = M.fly(80, -60, 1); assert.ok(Math.hypot(x0, y0) < 0.01); assert.ok(Math.abs(x1 - 80) < 0.01 && Math.abs(y1 + 60) < 0.01); });
test("彈簧：會停在目標，畫面卡一下也不會爆掉", () => { let x = 0, v = 0; for (let i = 0; i < 240; i++) [x, v] = M.spring(x, v, 1, 250, 19, 1 / 60); assert.ok(Math.abs(x - 1) < 0.001 && Math.abs(v) < 0.01); [x, v] = M.spring(0, 0, 1, 330, 12, 0.05); assert.ok(Number.isFinite(x) && Math.abs(x) < 3); });
test("圖示的小動作做完一定回到原樣", () => { for (const k of ["spin", "turn", "flip", "scribble", "shout", "fling", "blink", "poke", "jump", ""]) { const [a, x, y, w, h] = M.gesture(k, 1); assert.ok(Math.abs(x) < 1e-6 && Math.abs(y) < 1e-6 && Math.abs(Math.abs(w) - 1) < 1e-6 && Math.abs(h - 1) < 1e-6, k); assert.ok(Math.abs(a % 180) < 1e-6, k); } });

test("觸手：從根開始、剛好伸到尖、根粗尖細，怎麼彎怎麼捲都不會出現壞掉的數字", () => {
  for (const o of [{}, { bend: 0.5 }, { bend: -0.6, wave: 1.2, t: 3.3, ph: 2 }, { wave: 2, t: 99 }]) { const P = TT.curve({ a: [10, 200], b: [90, 40], w: 12, n: 18, ...o }); assert.equal(P.length, 19); assert.ok(Math.hypot(P[0].x - 10, P[0].y - 200) < 1e-6 && Math.hypot(P[18].x - 90, P[18].y - 40) < 1e-6, "兩端要對上"); assert.ok(P[0].w > P[9].w && P[9].w > P[16].w && P[18].w < 0.5, "根粗尖細"); for (const p of P) assert.ok([p.x, p.y, p.w, p.s, p.a].every(Number.isFinite)); }
  const C = TT.curve({ a: [0, 0], b: [0, -60], w: 10, curl: 4, tail: 50, n: 12, m: 16 }); assert.equal(C.length, 29); assert.ok(C[28].s > 90, "捲起來的那一截接在後面"); const Z = TT.curve({ a: [5, 5], b: [5, 5], w: 8, curl: 3 }); for (const p of Z) assert.ok([p.x, p.y, p.w].every(Number.isFinite), "根和尖在同一點也不能壞");
});
test("觸手拿著一顆球：繞著它捲、不穿過去", () => { for (const side of [1, -1]) for (const c of [[100, 20], [-80, 60], [10, 130]]) { const r = 28, P = TT.hold({ a: [0, 0], c, r, turn: 3, side, w: 8, n: 16, m: 14 }), tail = P.slice(16); for (const p of tail) { const d = Math.hypot(p.x - c[0], p.y - c[1]); assert.ok(d > r * 0.5 && d < r * 1.9, side + " " + c + "：離球 " + d.toFixed(1)); } } });
test("打開選單：底下不夠就往上提，左右或上面不夠才換地方；換過去之後整圈都在畫面裡", () => {
  const A = { x: 0, y: 25, width: 1440, height: 815 }; for (const k of [0.76, 1, 1.3]) { const ok = (p) => p.x - 212 * k >= A.x - 1 && p.x + 212 * k <= A.x + A.width + 1 && p.y - p.lift * k + 56 * k <= A.y + A.height + 1 && p.y - p.lift * k - 252 * k >= A.y - 1; for (const at of [{ x: 700, y: 840 }, { x: 1430, y: 840 }, { x: 10, y: 400 }, { x: 700, y: 90 }, { x: 20, y: 60 }, { x: 800, y: 600 }]) { const p = B.plan(A, at, k); assert.ok(ok(p), JSON.stringify([k, at, p])); if (!p.warp) assert.ok(p.x === at.x && p.y === at.y, "沒有換地方就不能動"); } }
  assert.deepEqual(B.plan(A, { x: 700, y: 840 }, 1), { warp: false, x: 700, y: 840, lift: 56 }); assert.equal(B.plan(A, { x: 700, y: 600 }, 1).lift, 0); assert.ok(B.plan(A, { x: 1430, y: 840 }, 1).warp);
});

test("姿勢：素材有就用、沒有就用最接近的，一定找得到一張", () => {
  const all = ["armor", "done", "fold", "idle", "idle_drag", "idle_lens", "love", "oops", "sleep", "talk_horn", "think_pen", "wow"]; for (const [m, want] of [["idle", "idle"], ["think", "think_pen"], ["talk", "talk_horn"], ["held", "idle_drag"], ["lens", "idle_lens"], ["dizzy", "oops"], ["不認得的", "idle"]]) assert.equal(PR.puppetPose(all, m), want); assert.equal(PR.puppetPose(["idle"], "armor"), "idle"); assert.equal(PR.puppetPose(["hero"], "sleep"), "hero");
});
test("圖集：每一種工具都有圖示和顏色，圖檔的格子數對", () => {
  for (const k of Object.keys(PR.SP)) { assert.ok(PR.spIcons.includes(PR.spIcons2[k] || k), k + " 沒有圖示"); for (const c of PR.spDisc(k)) assert.match(c, /^#[0-9a-f]{6}$/); } const [c, r] = PR.spGrid, f = fs.readFileSync(path.join(WEB, "img/sprite-icons.webp")), at = f.indexOf("VP8"), ext = f.toString("latin1", 12, 16) === "VP8X" ? [1 + f.readUIntLE(24, 3), 1 + f.readUIntLE(27, 3)] : null; assert.ok(at > 0); if (ext) assert.equal(ext[0] / c, ext[1] / r, "格子要是正方形"); assert.ok(f.length < 400000);
});
test("傳送門的配色：匯入的角色用素材的顏色，沒寫就是預設的螺旋", () => { const a = list(PR.spLook({ color: { portal: "#a7f52b" } })), b = list(PR.spLook(null)); assert.equal(a.c.length, 4); assert.equal(a.c[1], "#a7f52b"); assert.equal(b.c.length, 4); for (const c of [...a.c, a.rim, a.drop, ...b.c, b.rim, b.drop]) assert.match(c, /^#[0-9a-f]{6}$/); assert.deepEqual(list(PR.spLook({ color: {} })), b, "素材沒寫顏色：用預設的"); });
test("排在一起的工具，星球的顏色不一樣", () => { for (const kind of ["en", "word", "zh", "code", "none", "image"]) { const m = PR.spTools(kind).main.slice(0, 7); for (let i = 1; i < m.length; i++) assert.notEqual(PR.spDisc(m[i])[0], PR.spDisc(m[i - 1])[0], kind + "：" + m[i - 1] + "、" + m[i]); } });
test("公開的程式裡只有原創的角色：素材包、角色圖都不在版本控制裡", () => { const { execFileSync } = require("node:child_process"); let out = ""; try { out = execFileSync("git", ["ls-files", "easyread", "scripts", "electron", "tests"], { cwd: path.join(__dirname, ".."), encoding: "utf8" }); } catch (_) { return; } assert.ok(!/characters\/|motion\/|props\/portal|garage\.png|\.zip$/m.test(out)); });
test("設定頁也會載入 lab.css、kelvin.css：變數和類別不能和主程式撞名", () => {
  const css = (f) => fs.readFileSync(path.join(WEB, "css", f), "utf8").replace(/\/\*[\s\S]*?\*\//g, ""); for (const m of (css("lab.css") + css("kelvin.css")).matchAll(/(?:^|[{;\s])(--[\w-]+)\s*:/g)) assert.match(m[1], /^--(lb-|lq|k)/, m[1]);
  for (const f of ["lab.css", "kelvin.css"]) for (const m of css(f).matchAll(/\.([a-z][\w-]*)/g)) assert.match(m[1], /^(si|hv|lb-|kv-|kelvin|popped|waving|fizzy|webp)/, f + " ." + m[1]);
});
