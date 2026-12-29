/* 真的紙在飛：會彎、會飄、會揉成一團（和快速記事同一套 WebGL，sheets/gl.js）。整個視窗只有一份，在最外層那一頁；
   哪一格（文獻庫、閱讀頁、筆記）都直接叫 PR.flight，座標用自己那一格的，這裡換算。沒在飛的時候畫布整個拿掉，不占顯示記憶體。
   fly({img | im | text, from, to, ratio | whole, push, swallow, hold}) 從 from 飛到 to，回 {to(rect) 半路改目的地, land 落地的 Promise, stop()}。
       whole：紙的長寬照圖自己的；swallow：飛進按鈕、資料夾（越來越小，到了就被吃掉）；hold：先飛到 to 附近等著（最多 hold 毫秒），再叫一次 to() 才落地
   crush([{img | text, from}], to) 揉成一團丟進 to（垃圾桶），沒給 to 就掉出畫面；回 Promise
   unfold({img | text, from, to}) 一團攤開、飛到 to（從垃圾桶拿回來）；回 Promise
   carry([{img | text, from}], {x, y}) 拿起一疊紙跟著游標走，回 {move(x, y), drop(to, {land})}：to 是放進去的地方（land：落在那個位置），沒給就飛回原位
   turn({bm, rect, dir}) 翻頁（放映）：dir > 0 從右下角捲起來、捲到左邊外面，< 0 從左邊攤回來；bm 是解好的圖，叫的人自己收
   做不到（沒有顯示卡、減少動態、視窗沒在前面）都回 null，叫的人用原來的簡單動畫。
   PR.flightIn(el)：另外開一份畫在 el 裡（全螢幕的時候看不到最外層的畫布），用完叫 end()。 */
(function (PR) {
  "use strict";
  let top = window;
  try { while (top.parent !== top && top.parent.document && top.parent.PR) top = top.parent; } catch (e) { /* 再上去是別的網站 */ }
  const box = (r) => { if (!r) return null; const q = r.getBoundingClientRect ? r.getBoundingClientRect() : r; return q.width ? { left: q.left, top: q.top, width: q.width, height: q.height } : null; };
  const PI = Math.PI, KEYS = ["x", "y", "z", "rx", "ry", "rz", "s", "bend", "cr", "a"];
  const K = { x: [118, 18.6], y: [118, 18.6], z: [92, 14.5], rx: [66, 9.5], ry: [66, 9.5], rz: [84, 11.5], s: [132, 21], bend: [92, 8.8], cr: [150, 24], a: [190, 28] };
  const EPS = { x: 0.3, y: 0.3, z: 0.5, rx: 0.003, ry: 0.003, rz: 0.001, s: 0.0012, bend: 0.01, cr: 0.004, a: 0.02 };
  const calm = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: true };
  const seedOf = (() => { let n = 0; return () => ((n = (n + 137) % 628) / 100); })();
  const clampRatio = (r) => Math.max(0.5, Math.min(1.5, r.height / r.width));
  const lim = (v, m) => Math.max(-m, Math.min(m, v));
  const bump = (el) => { if (el && el.animate) el.animate([{ scale: 1 }, { scale: 1.16, offset: 0.35 }, { scale: 0.96, offset: 0.7 }, { scale: 1 }], { duration: 400, easing: "ease-out" }); };

  /* 貼圖。圖在別的執行緒解開、縮到要用的大小（從檔案解；拿 <img> 去解會卡住主執行緒一兩百毫秒）。圖都在快取裡，幾毫秒就好；太久就照字畫一張 */
  async function skin(o, w) {
    const src = o.img || (o.im && (o.im.currentSrc || o.im.src));
    if (!src) return null;
    const job = fetch(src).then((r) => (r.ok ? r.blob() : null)).then((bl) => bl && createImageBitmap(bl, { resizeWidth: Math.round(Math.min(900, w * (w < 260 ? 2 : 1))), resizeQuality: "medium" })).catch(() => null);
    let late = false;
    const bm = await Promise.race([job, new Promise((r) => setTimeout(() => { late = true; r(null); }, 320))]);
    if (late) job.then((x) => x && x.close());
    return bm;
  }
  const tmp = document.createElement("canvas");
  function draw(o, w, h, k) {  // 沒有圖的：照著標題、幾行字畫一張小紙
    tmp.width = Math.max(2, Math.round(w * k)); tmp.height = Math.max(2, Math.round(h * k));
    const x = tmp.getContext("2d");
    x.setTransform(k, 0, 0, k, 0, 0);
    x.fillStyle = o.color || "#fffdf8"; x.fillRect(0, 0, w, h);
    const text = String(o.text || "").trim(), pad = Math.max(10, w * 0.09), fs = Math.max(11, Math.min(22, w * 0.085)), font = getComputedStyle(document.body).fontFamily;
    x.fillStyle = "#22242c"; x.font = "600 " + fs + "px " + font; x.textBaseline = "top";
    let y = pad, line = "", n = 0;
    for (const ch of text.slice(0, 220)) {
      if (ch !== "\n" && x.measureText(line + ch).width <= w - pad * 2) { line += ch; continue; }
      x.fillText(line, pad, y); y += fs * 1.5; line = ch === "\n" ? "" : ch;
      if (++n === 1 && o.title) { x.font = "450 " + fs * 0.86 + "px " + font; x.globalAlpha = 0.72; }
      if (y > h - pad) { line = ""; break; }
    }
    if (line) { x.fillText(line, pad, y); y += fs * 1.6; }
    x.globalAlpha = 0.16;
    for (; y < h - pad; y += fs * 1.35) x.fillRect(pad, y, (w - pad * 2) * (0.62 + ((n++ * 37) % 36) / 100), Math.max(2, fs * 0.22));
  }

  /* ---------- 一份引擎：畫布、彈簧、紙 ---------- */
  function engine(host, z) {
    let cv = null, G, loading = null, raf = 0, last = 0, W = 0, H = 0, hold = 0;
    const live = new Set();
    function load() {
      if (G !== undefined) return Promise.resolve(G);
      return (loading = loading || new Promise((ok) => {
        const go = () => {
          cv = document.createElement("canvas"); cv.className = "paper3d"; cv.setAttribute("aria-hidden", "true"); cv.width = cv.height = 1;
          cv.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:" + z;
          try {
            G = PR.sheetGL(cv, { lean: true });
            if (G) {  // 先畫一張：第一次用到的時候不用等顯示卡準備
              G.size(48, 48, 1); draw({ text: "·" }, 30, 40, 1);
              const t = G.tex(tmp), one = { tex: t, w: 30, h: 40, x: 24, y: 24, z: 6, s: 1, seed: 1, a: 1 };
              G.clear(); G.draw(Object.assign({ bend: 1, dir: 1 }, one)); G.draw(Object.assign({ cr: 0.5 }, one)); G.free(t); G.rest();
            }
          } catch (e) { G = null; }
          ok(G);
        };
        if (PR.sheetGL) return go();
        const s = document.createElement("script"); s.src = "/web/js/sheets/gl.js"; s.onload = go; s.onerror = () => { G = null; ok(null); }; document.head.append(s);
      }));
    }
    const able = () => !!G && !G.lost && !calm.matches && document.visibilityState !== "hidden";

    function step(b, dt) {
      if (b.wait > 0) { b.wait -= dt; return true; }
      let busy = false;
      for (const w of b.tw) { w.at += dt * 1000; const p = Math.min(1, w.at / w.ms); w.set(w.ease(p), p); if (p >= 1) { w.done = true; w.ok(); } busy = true; }
      if (busy) b.tw = b.tw.filter((w) => !w.done);
      if (b.held) {  // 拿在手上：走得越快越歪、越彎
        const vx = b.u.x, vy = b.u.y, v = Math.hypot(vx, vy);
        b.to.rz = b.rz0 + lim(vx * 0.00026, 0.42); b.to.rx = lim(-vy * 0.00022, 0.4); b.to.ry = lim(vx * 0.0002, 0.4); b.to.bend = Math.min(2.1, v * 0.0014);
        if (v > 60) { const a = Math.atan2(vy, vx); b.dir += Math.atan2(Math.sin(a - b.dir), Math.cos(a - b.dir)) * Math.min(1, dt * 12); }
      }
      const n = Math.max(1, Math.ceil(dt / 0.0042)), h = dt / n;
      for (const k of KEYS) {
        const [st, da] = (b.K && b.K[k]) || K[k], to = b.to[k]; let v = b.v[k], u = b.u[k];
        if (Math.abs(to - v) < EPS[k] && Math.abs(u) < EPS[k] * 9) { b.v[k] = to; b.u[k] = 0; continue; }
        for (let i = 0; i < n; i++) { u += (st * (to - v) - da * u) * h; v += u * h; }
        b.v[k] = v; b.u[k] = u; busy = true;
      }
      if (b.v.z < 0) { b.v.z = 0; b.u.z *= -0.1; }
      const sp = Math.hypot(b.u.x, b.u.y);
      b.ph += dt * (5 + sp * 0.004); b.flut += (Math.min(13, sp * 0.0095) * b.v.s - b.flut) * Math.min(1, dt * 9);
      b.age += dt;
      return busy;
    }
    function tick(now) {
      raf = 0;
      const dt = Math.min(0.034, Math.max(0.001, (now - last) / 1000)) * (api.rate || 1); last = now;
      for (const b of live) { const busy = step(b, dt); if (b.rest && (!busy || b.age > b.max)) b.rest(); }
      paint();
      if (live.size || hold) raf = requestAnimationFrame(tick); else sleep();
    }
    function paint() {
      if (!G) return;
      G.clear();
      const deep = document.documentElement.dataset.theme === "dark" ? 1.5 : 1;
      for (const b of Array.from(live).sort((p, q) => p.ord - q.ord)) {
        const v = b.v, a = Math.min(1, v.a);
        if (b.tex && a >= 0.01) G.draw({ tex: b.tex, w: b.w, h: b.h, x: v.x, y: v.y, z: v.z, rx: v.rx, ry: v.ry, rz: v.rz, s: v.s, bend: v.bend, dir: b.dir, flut: b.flut, ph: b.ph, cr: Math.max(0, v.cr), roll: b.roll, seed: b.seed, a, clip: b.clip, back: b.back, gloss: 0.16, deep, shade: a });
      }
    }
    /* 一叫就先把畫布配好：等圖解開再配的話，那時顯示行程正忙著畫新的那一頁，主執行緒會陪著等一百多毫秒 */
    function ready() { hold++; wake(); }
    function wake() {
      if (!cv.isConnected) host().append(cv);
      if (W !== innerWidth || H !== innerHeight || cv.width < 2) { W = innerWidth; H = innerHeight; G.size(W, H, Math.min(1.25, devicePixelRatio || 1)); }  // 在動的東西不用畫到兩倍細；整張畫布就小了六成
      if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); }
    }
    function sleep() { G.clear(); cv.remove(); G.rest(); W = H = 0; }
    const tween = (b, set, ms, ease) => new Promise((ok) => b.tw.push({ set, ms, at: 0, ease: ease || ((p) => p * p * (3 - 2 * p)), ok }));

    /* 一張紙放上來。base：一倍大小時多寬；bm：解好的圖（沒有就照字畫一張）；keep：圖還要用，不要收掉 */
    function add(o, base, ratio, bm, keep) {
      const real = bm ? bm.height / bm.width : 0;
      if (real && (o.whole || ratio > real)) ratio = real;
      const w = base, h = base * ratio;
      if (!bm) draw(o, w, h, Math.max(0.5, Math.min(2, Math.min(1100, w * 1.5) / w)));
      const v = Object.fromEntries(KEYS.map((x) => [x, 0])); v.s = 1; v.a = 1;
      const b = { w, h, tex: G.tex(bm || tmp), v, to: Object.assign({}, v), u: Object.fromEntries(KEYS.map((x) => [x, 0])), tw: [], wait: 0, dir: 0, flut: 0, ph: Math.random() * 6, seed: seedOf(), age: 0, max: 1.6, back: [0.95, 0.945, 0.92], clip: real ? Math.min(1, ratio / real) : 1, ord: 0 };
      if (bm && !keep) bm.close();
      live.add(b);
      return b;
    }
    const drop = (b) => { if (live.delete(b)) G.free(b.tex); };
    /* 從 r 的位置開始：卡片常常只露出頁面的上半截，紙的寬對齊、上緣對齊 */
    const at = (b, r) => { const s = r.width / b.w; Object.assign(b.v, { x: r.left + r.width / 2, y: r.top + Math.max(r.height, Math.min(b.h * s, r.height * 1.25)) / 2, s }); Object.assign(b.to, b.v); };
    const aim = (b, r) => { const s = r.width / b.w; Object.assign(b.to, { x: r.left + r.width / 2, y: r.top + (b.h * s) / 2, s, z: 0, rx: 0, ry: 0, rz: 0, bend: 0 }); };
    const into = (b, r) => { const c = Math.max(16, Math.min(r.width, r.height, 40)); Object.assign(b.to, { x: r.left + Math.min(r.width / 2, 30), y: r.top + r.height / 2, s: c / b.w, z: 0, rz: 0.5, rx: 0, ry: 0, bend: 1.6 }); };
    const fade = (b, max) => { b.to.a = 0; b.age = 0; b.max = max; b.rest = () => drop(b); };
    function push(b, p) {
      const dx = b.to.x - b.v.x, dy = b.to.y - b.v.y, d = Math.hypot(dx, dy);
      b.dir = Math.atan2(dy, dx) + (b.seed / 6.28 - 0.5) * 0.7;
      b.u.z += (300 + Math.min(700, d * 0.7)) * p; b.u.bend += (2.6 + Math.min(7, d * 0.006)) * p;
      b.u.ry += lim(dx * 0.005, 3.4) * p; b.u.rx += lim(-dy * 0.005, 3.4) * p; b.u.rz += (b.seed / 6.28 - 0.5) * 3.4 * p;
    }

    const api = {
      rate: 1, warm: load,
      get ok() { return able(); },
      clear() { for (const b of Array.from(live)) { drop(b); b.tw.forEach((w) => w.ok()); } },  // 手上這些全部收掉（連續翻頁：不等上一張）
      end() { live.clear(); hold = 0; cancelAnimationFrame(raf); raf = 0; if (cv) { cv.remove(); const gl = G && cv.getContext("webgl2"), x = gl && gl.getExtension("WEBGL_lose_context"); if (x) x.loseContext(); } G = null; },
      fly(o) {
        if (!able() || !o || !box(o.from) || (!box(o.to) && !o.hold)) { if (G === undefined) load(); return null; }  // 沒有要去的地方（那張卡剛好不在畫面上）：不飛
        const from = box(o.from), ratio = o.ratio || clampRatio(from);
        let b = null, goal = box(o.to), dead = false, told = false, landed;
        const land = new Promise((r) => (landed = r));
        const finish = () => { b.rest = null; landed(true); if (o.swallow) return drop(b); fade(b, 0.5); };
        const head = (r, p) => {
          if (!b || !r) return;
          if (o.swallow) { into(b, r); b.max = 0.62; } else aim(b, r);
          if (p) push(b, p);
          if (o.hold && !told) { b.rest = null; b.to.z = 46; b.to.rz = 0.012; return; }
          b.rest = finish; b.age = 0;
        };
        const big = goal || o.guess || from, base = Math.max(from.width, o.swallow ? Math.min(from.width, 220) : big.width);
        ready();
        const begin = (bm) => {
          hold--;
          if (dead || !able()) { if (bm) bm.close(); landed(false); return; }
          b = add(o, base, ratio, bm);
          at(b, from); b.max = o.max || 1.5;
          if (goal) head(goal, o.push == null ? 0.8 : o.push); else { b.to.z = 70; b.to.y -= 18; b.u.bend += 2; b.rest = null; }
          if (o.hold) setTimeout(() => { if (!told && b && live.has(b)) { told = true; b.rest = finish; b.age = b.max; } }, o.hold);
          wake();
        };
        if (o.im || o.img) skin(o, base).then(begin); else begin(null);
        /* 換目的地；im：到了那裡真正要看的那張圖（打開文件：卡片上是封面，落下去是上次讀到的那一頁），在半空中就換好 */
        return { to(r, im) { goal = box(r); told = true; if (b) head(goal, 0); if (im) skin({ im }, 900).then((bm) => { if (bm && b && live.has(b) && able()) { G.tex(bm, b.tex); b.h = b.w * bm.height / bm.width; if (goal) head(goal, 0); wake(); } if (bm) bm.close(); }); }, land, stop() { dead = true; if (b) fade(b, 0.3); landed(false); } };
      },
      crush(list, to) {
        if (!able() || !list || !list.length) { if (G === undefined) load(); return null; }
        const p = box(to), items = list.filter((x) => box(x.from)).slice(0, 10);
        ready(); setTimeout(() => hold--, 420);
        return Promise.all(items.map(async (o, i) => {
          const from = box(o.from), base = Math.min(260, from.width), bm = await skin(o, base);
          if (!able()) { if (bm) bm.close(); return; }
          const b = add(o, base, clampRatio(from), bm);
          at(b, from); b.wait = i * 0.045; b.max = 9; wake();
          const tx = p ? p.left + p.width / 2 : b.v.x + (b.seed - 3.1) * 40, ty = p ? p.top + p.height / 2 : innerHeight + 90;
          Object.assign(b.to, { z: 110, x: b.v.x + (tx - b.v.x) * 0.1, y: b.v.y - 20, rz: 0.6 });
          await tween(b, (e) => { b.v.cr = b.to.cr = e; b.v.rx = b.to.rx = e * 1.1; b.v.ry = b.to.ry = e * -1.4; }, 330);
          const x0 = b.v.x, y0 = b.v.y, r0 = b.v.rz, s0 = b.v.s, s1 = p ? Math.min(s0, 0.42) : s0 * 0.8;
          await tween(b, (e, k) => {
            b.v.x = b.to.x = x0 + (tx - x0) * k; b.v.y = b.to.y = y0 + (ty - y0) * k * k - Math.sin(k * PI) * (p ? 96 : 30);
            b.v.rz = b.to.rz = r0 + k * 6.4; b.v.s = b.to.s = s0 + (s1 - s0) * k;
            if (p && k > 0.86) b.v.a = b.to.a = 1 - (k - 0.86) / 0.14;
          }, p ? 400 : 460, (x) => x);
          drop(b);
        })).then(() => { if (to && to.animate) bump(to); });
      },
      unfold(o) {
        if (!able() || !box(o.from) || !box(o.to)) { if (G === undefined) load(); return null; }
        const from = box(o.from), to = box(o.to);
        ready();
        return skin(o, to.width).then((bm) => new Promise((ok) => {
          hold--;
          if (!able()) { if (bm) bm.close(); return ok(); }
          const b = add(o, to.width, clampRatio(to), bm);
          Object.assign(b.v, { x: from.left + from.width / 2, y: from.top + from.height / 2, s: 0.36, cr: 1, rz: 3, z: 60 }); Object.assign(b.to, b.v);
          aim(b, to); b.to.cr = 0; push(b, 0.6); b.rest = () => { fade(b, 0.4); ok(); }; wake();
        }));
      },
      carry(list, p) {
        if (!able() || !list || !list.length) { if (G === undefined) load(); return null; }
        const items = list.slice(0, 5), pack = [], P = { x: p.x, y: p.y };
        let done = false;
        ready();
        const follow = (b, i) => Object.assign(b.to, { x: P.x + 22 + i * 5, y: P.y + 38 + i * 4, z: 92 - i * 15, s: 1 });
        items.forEach(async (o, i) => {
          const from = box(o.from) || { left: P.x - 50, top: P.y - 60, width: 100, height: 124 }, base = Math.max(92, Math.min(126, from.width * 0.62)), bm = await skin(o, base * 1.4);
          if (done || !able()) { if (bm) bm.close(); return; }
          const b = add(o, base, clampRatio(from), bm), stiff = [520, 370, 270, 200, 150][i], damp = 2 * Math.sqrt(stiff) * 0.82;
          at(b, from); b.home = from; b.ord = 10 - i; b.max = 1e9; b.held = true; b.rz0 = [-0.05, 0.045, -0.12, 0.11, -0.17][i]; b.K = { x: [stiff, damp], y: [stiff, damp] };
          b.u.z = 420; pack.push([b, i]); follow(b, i); wake();
        });
        return {
          n: list.length,
          move(x, y) { P.x = x; P.y = y; if (!done) { for (const [b, i] of pack) follow(b, i); wake(); } },
          drop(to, o) {  // o.land：落在 to 那個位置（看板換欄），不是被吃進去
            if (done) return Promise.resolve();
            done = true; hold--;
            const r = box(to), land = !!(o && o.land && r);
            return Promise.all(pack.map(([b, i]) => new Promise((ok) => {
              b.held = false; b.K = null; b.age = 0;
              setTimeout(() => {
                if (r && !land) { into(b, r); b.u.z += 260; b.age = 0; b.max = 0.6; b.rest = () => { drop(b); ok(); }; } else { aim(b, land ? r : b.home); b.age = 0; b.max = 0.85; b.rest = () => { fade(b, 0.3); ok(); }; }
                wake();
              }, i * 55);
            }))).then(() => { if (r && !land && to.animate) bump(to); });
          },
        };
      },
      turn(o) {
        const r = box(o.rect);
        if (!able() || !o.bm || !r) { if (G === undefined) load(); return null; }
        const b = add({}, r.width, r.height / r.width, o.bm, true), w = r.width, h = r.height, out = o.dir > 0;
        Object.assign(b.v, { x: r.left + w / 2, y: r.top + h / 2 }); Object.assign(b.to, b.v); b.max = 9;
        const pose = (e) => {  // 0：平放；1：整張捲到左邊外面。摺線從右下角斜斜地開始，越走越正
          const dir = 0.42 * Math.pow(1 - e, 1.6) + 0.03, reach = (w / 2) * Math.cos(dir) + (h / 2) * Math.sin(dir), rr = w * (0.045 + 0.06 * e);
          b.roll = { x: reach - (reach + w / 2 + rr * 2.4) * e, r: rr, dir }; b.v.a = b.to.a = 1 - Math.max(0, (e - 0.86) / 0.14);
        };
        pose(out ? 0 : 1); wake();
        return tween(b, (e) => pose(out ? e : 1 - e), out ? 560 : 500, out ? (p) => 1 - Math.pow(1 - p, 1.9) : (p) => 1 - Math.pow(1 - p, 2.4)).then(() => { drop(b); });
      },
    };
    return api;
  }
  PR.flightIn = (el, z) => engine(() => el, z || 5);

  if (top === window) {
    PR.flight = engine(() => document.body, 2147482000);
    if (!calm.matches) setTimeout(() => (window.requestIdleCallback || ((f) => setTimeout(f, 80)))(() => PR.flight.warm(), { timeout: 6000 }), 3200);  // 閒著的時候先把著色器編好
    return;
  }
  /* 不是最外層：換算座標，交給最外層那一份 */
  const off = PR.flightOff = () => { let x = 0, y = 0, w = window; try { while (w !== top && w.frameElement) { const r = w.frameElement.getBoundingClientRect(); x += r.left; y += r.top; w = w.parent; } } catch (e) { /* 剛好在換頁 */ } return { x, y }; };
  const conv = (r) => { const q = box(r), o = q && off(); return q && { left: q.left + o.x, top: q.top + o.y, width: q.width, height: q.height }; };
  const P = () => { try { return top.PR.flight || null; } catch (e) { return null; } };
  const each = (list) => list.map((x) => Object.assign({}, x, { from: conv(x.from) }));
  PR.flight = {
    get ok() { const p = P(); return !!(p && p.ok); },
    fly(o) { const p = P(), h = p && p.fly(Object.assign({}, o, { from: conv(o.from), to: conv(o.to) })); return h ? { to: (r, im) => h.to(conv(r), im), land: h.land, stop: h.stop } : null; },
    crush(list, to) { const p = P(); return p ? p.crush(each(list), conv(to)) : null; },
    unfold(o) { const p = P(); return p ? p.unfold(Object.assign({}, o, { from: conv(o.from), to: conv(o.to) })) : null; },
    carry(list, at) {
      const p = P(), o = off(), h = p && p.carry(each(list), { x: at.x + o.x, y: at.y + o.y });
      return h ? { n: h.n, move: (x, y) => h.move(x + o.x, y + o.y), drop: (to, o) => h.drop(conv(to), o).then(() => { if (to && to.animate && !(o && o.land)) bump(to); }) } : null;
    },
  };
})(window.PR);
