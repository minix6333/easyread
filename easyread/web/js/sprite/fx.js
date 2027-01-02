/* 面板是一隻外星怪：從小蟲洞裡彈出來、頭上的眼睛跟著滑鼠、側邊的觸手扒著外殼，收起來時被吸回去。
     const fx = PR.Fx({ tank, back, front, head, teeth }, 素材)      back、front 在外殼的下面和上面（觸手的前後兩截），head 放眼柄，teeth 是上下兩排牙齒
     await fx.open([x, y])   await fx.shut([x, y])            x、y 是從哪裡打開的（視窗裡的座標，在視窗外面也可以）
     fx.busy(在不在等)   fx.splash(x, y, 幾顆)   fx.bite(多用力)   fx.cut()      等的時候觸手會敲、眼睛會亂看；送出問題、寫完回答時咬一下
   彈出、吸回只動 transform（交給合成器，主程式在忙也不會頓）；觸手畫在各自的小畫布上，動一陣子就停。沒有 WebGL。 */
(function (PR) {
  "use strict";
  const INK = "#2b1a4f", el = (c, p, h) => { const e = document.createElement("i"); e.className = c; if (h) e.innerHTML = h; p.append(e); return e; }, clamp = (v, a, b) => (v < a ? a : v > b ? b : v), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  /* 觸手：一個小畫布一隻，用 CSS 貼在外殼的邊上（面板變大變小自己跟著）。a 根（藏在外殼後面）、b 伸到外面、再捲回來搭在外殼上；cut：第幾點之後畫在前面 */
  const LIMB = [
    { k: "bl", w: 120, h: 120, a: [84, 50], b: [20, 86], bend: -0.3, curl: 3.8, tail: 70, r: 12, cut: 12, flip: false },
    { k: "r", w: 92, h: 132, a: [14, 98], b: [73, 66], bend: 0.3, curl: -3.8, tail: 62, r: 11, cut: 12, flip: true },
    { k: "br", w: 124, h: 100, a: [26, 36], b: [62, 80], bend: 0.3, curl: -3.9, tail: 52, r: 9.5, cut: 12, flip: true },
    { k: "l", w: 84, h: 116, a: [66, 28], b: [19, 50], bend: 0.3, curl: -3.8, tail: 54, r: 9.5, cut: 12, flip: true },
  ];
  const EYES = [{ k: "e1", h: 30, r: 13, bend: 5 }, { k: "e2", h: 20, r: 9.5, bend: -4 }, { k: "e3", h: 25, r: 10.5, bend: -6 }];
  PR.Fx = function (o) {
    const { tank, back, front, head, teeth } = o, mq = matchMedia("(prefers-reduced-motion: reduce)"), calm = () => mq.matches; let raf = 0, last = 0, t = 0, until = 0, playing = false, busy = false, seq = 0, hole = null;
    const limbs = LIMB.map((d, i) => { const mk = (host) => { const c = document.createElement("canvas"); c.className = "lb-limb " + d.k; c.style.width = d.w + "px"; c.style.height = d.h + "px"; host.append(c); return c; }; return { ...d, i, cb: mk(back), cf: mk(front), g: 0, gv: 0, to: 0, tap: 0 }; });
    const eyes = EYES.map((d) => { const e = el("lb-eye " + d.k, head, '<svg viewBox="-20 -2 40 ' + (d.h + 4) + '" width="40" height="' + (d.h + 4) + '"><path d="M0 ' + (d.h + 4) + " Q" + d.bend + " " + d.h * 0.5 + ' 0 2" fill="none" stroke="' + INK + '" stroke-width="10.4" stroke-linecap="round"/><path d="M0 ' + (d.h + 4) + " Q" + d.bend + " " + d.h * 0.5 + ' 0 2" fill="none" stroke="#2cc4b8" stroke-width="5.4" stroke-linecap="round"/></svg><b><s></s><u></u></b>'); e.style.setProperty("--r", d.r + "px"); e.style.setProperty("--h", d.h + "px"); return { ...d, e, ball: e.querySelector("b"), pu: e.querySelector("s") }; });
    /* ---------- 觸手一格 ---------- */
    function paint(l) {
      const d = devicePixelRatio || 1, g = l.g; for (const c of [l.cb, l.cf]) { const w = Math.round(l.w * d), h = Math.round(l.h * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } else c.getContext("2d").clearRect(0, 0, w, h); } if (g < 0.03) return;
      const w = Math.sin(t * 1.7 + l.i * 1.9), q = Math.sin(t * 2.6 + l.i), b = [l.a[0] + (l.b[0] - l.a[0]) * g + w * 2.6, l.a[1] + (l.b[1] - l.a[1]) * g + q * 2], P = PR.tent.curve({ a: l.a, b, bend: l.bend, wave: 0.16, t: t * 0.5, ph: l.i * 2, curl: l.curl * (0.55 + 0.45 * g) + w * 0.22 - Math.sign(l.curl) * l.tap * 1.1, tail: l.tail * g, w: l.r * Math.min(1, 0.3 + g * 0.7), n: 12, m: 20 });
      const gb = l.cb.getContext("2d"), gf = l.cf.getContext("2d"); gb.setTransform(d, 0, 0, d, 0, 0); gf.setTransform(d, 0, 0, d, 0, 0); PR.tent.paint(gb, P, PR.tent.SKIN, { flip: l.flip, line: 2.5 }); const on = clamp((g - 0.6) / 0.2, 0, 1); if (on) { gf.globalAlpha = on; PR.tent.paint(gf, P, PR.tent.SKIN, { flip: l.flip, line: 2.5, from: l.cut }); gf.globalAlpha = 1; }  // 還沒伸出外殼：尖端不能浮在內容上面
    }
    function tick(n) {
      raf = 0; const dt = clamp(last ? (n - last) / 1000 : 0.016, 0.001, 0.04); last = n; t += dt; let live = busy || n < until;
      for (const l of limbs) { [l.g, l.gv] = PR.tent.spring(l.g, l.gv, l.to, 150, 14, dt); if (Math.abs(l.gv) > 0.02 || Math.abs(l.g - l.to) > 0.004) live = true; l.tap *= Math.exp(-dt * 9); if (busy && Math.sin(t * 7.5 - l.i * 0.9) > 0.94) l.tap = 1; if (l.tap > 0.02) live = true; }
      limbs.forEach(paint); if (live && !document.hidden) raf = requestAnimationFrame(tick); else last = 0;
    }
    const wake = (ms) => { if (calm()) { limbs.forEach((l) => { l.g = l.to; paint(l); }); return; } until = Math.max(until, performance.now() + (ms || 0)); if (!raf) { last = 0; raf = requestAnimationFrame(tick); } };
    /* ---------- 眼睛：看滑鼠、偶爾眨眼 ---------- */
    const look = (x, y) => { for (const e of eyes) { const b = e.ball.getBoundingClientRect(), dx = x - b.left - b.width / 2, dy = y - b.top - b.height / 2, d = Math.hypot(dx, dy) || 1, k = Math.min(1, d / 90) * e.r * 0.36; e.pu.style.transform = "translate(" + ((dx / d) * k).toFixed(1) + "px," + ((dy / d) * k).toFixed(1) + "px)"; } };
    let lookT = 0; addEventListener("pointermove", (e) => { if (lookT) return; lookT = requestAnimationFrame(() => { lookT = 0; look(e.clientX, e.clientY); }); const r = tank.getBoundingClientRect(), near = Math.min(e.clientX - r.left, r.right - e.clientX, r.bottom - e.clientY); if (near < 26) wake(700); });
    (function blink() { setTimeout(() => { if (!document.hidden && !calm()) { const e = eyes[(Math.random() * eyes.length) | 0]; e.ball.animate([{ transform: "scaleY(1)" }, { transform: "scaleY(.08)", offset: 0.45 }, { transform: "scaleY(1)" }], { duration: 170 }); } blink(); }, 1500 + Math.random() * 2600); })();
    /* ---------- 蟲洞 ---------- */
    function portal(x, y) {
      if (hole) hole.remove(); const h = (hole = el("lb-hole", document.body)); h.style.left = x + "px"; h.style.top = y + "px"; if (o.pic) h.innerHTML = '<img src="' + o.pic + '" alt="">'; else { const c = document.createElement("canvas"); c.width = c.height = 180; PR.tent.spiral(c, o.look.c, o.look.rim); h.append(c); } h.firstElementChild.animate([{ transform: "rotate(0)" }, { transform: "rotate(-320deg)" }], { duration: 900, iterations: 2 }); return h;
    }
    const spark = (x, y, n, big) => { for (let i = 0; i < n; i++) { const e = el("lb-bit b" + (i % 4), document.body), a = (i / n) * 6.283 + Math.random() * 0.8, v = (big ? 70 : 34) + Math.random() * (big ? 70 : 30), dx = Math.cos(a) * v, dy = Math.sin(a) * v; e.style.left = x + "px"; e.style.top = y + "px"; e.animate([{ transform: "translate(-50%,-50%) scale(.2)" }, { transform: "translate(calc(-50% + " + dx * 0.75 + "px),calc(-50% + " + (dy * 0.75 - 12) + "px)) scale(1.15) rotate(120deg)", offset: 0.45, easing: "ease-in" }, { transform: "translate(calc(-50% + " + dx + "px),calc(-50% + " + (dy + 34) + "px)) scale(0) rotate(220deg)" }], { duration: 380 + Math.random() * 220, easing: "cubic-bezier(.1,.7,.4,1)" }).finished.then(() => e.remove(), () => e.remove()); } };
    const show = (on) => { document.body.classList.toggle("leave", !on); tank.style.visibility = ""; };
    /* 先在原地開一個蟲洞（面板還在排版、調視窗大小的時候就出現），open 再接手 */
    function hint(from) { cut(true); document.body.classList.add("leave"); tank.style.visibility = "hidden"; if (calm() || !from) return; const h = portal(clamp(from[0], 22, innerWidth - 22), clamp(from[1], 32, innerHeight - 24)); h.animate([{ transform: "translate(-50%,-50%) scale(0)" }, { transform: "translate(-50%,-50%) scale(1.22,.9)", offset: 0.6 }, { transform: "translate(-50%,-50%) scale(1)" }], { duration: 150, easing: "ease-out", fill: "forwards" }); spark(parseFloat(h.style.left), parseFloat(h.style.top), 9, true); }
    /* 視窗自己挪了位置（長高時放不下就往上移）：蟲洞留在螢幕上原本的地方 */
    const stay = (mx, my) => { if (hole && (mx || my)) { hole.style.left = parseFloat(hole.style.left) - mx + "px"; hole.style.top = parseFloat(hole.style.top) - my + "px"; } };
    async function open(from) {
      const me = ++seq, pre = hole; hole = null; cut(true); show(true); const b = tank.getBoundingClientRect(), x = clamp(from ? from[0] : b.left + b.width / 2, b.left - 8, b.right + 8), y = clamp(from ? from[1] : b.top + b.height / 2, b.top - 8, b.bottom + 8); limbs.forEach((l) => { l.to = 1; }); if (calm()) { eyes.forEach((e) => e.e.classList.add("up")); return wake(); }
      playing = true; const dx = x - b.left - b.width / 2, dy = y - b.top - b.height / 2, s = dx > 0 ? 1 : -1, h = pre || portal(x, y); if (!pre) spark(x, y, 9, true); h.style.left = x + "px"; h.style.top = y + "px"; h.animate([{ transform: "translate(-50%,-50%) scale(1)" }, { transform: "translate(-50%,-50%) scale(1.12)", offset: 0.45 }, { transform: "translate(-50%,-50%) scale(0)" }], { duration: 330, easing: "ease-in-out", fill: "forwards" }).finished.then(() => h.remove(), () => h.remove()); const a = tank.animate([{ transform: "translate(" + dx + "px," + dy + "px) scale(.02) rotate(" + s * 24 + "deg)", opacity: 0 }, { transform: "translate(" + dx * 0.9 + "px," + dy * 0.9 + "px) scale(.14,.2) rotate(" + s * 18 + "deg)", opacity: 1, offset: 0.14 }, { transform: "translate(" + dx * 0.12 + "px," + dy * 0.12 + "px) scale(.94,1.07) rotate(" + -s * 2.4 + "deg)", offset: 0.56, easing: "ease-out" }, { transform: "translate(0,0) scale(1.035,.965) rotate(" + s * 0.8 + "deg)", offset: 0.76, easing: "ease-in-out" }, { transform: "scale(.992,1.008)", offset: 0.9 }, { transform: "none" }], { duration: 400, easing: "cubic-bezier(.3,.1,.5,1)" });
      for (const l of limbs) { l.g = 0; l.gv = 0; l.to = 0; } wait(210).then(() => { if (me !== seq) return; limbs.forEach((l, i) => setTimeout(() => { if (me === seq) { l.to = 1; wake(1800); } }, i * 55)); eyes.forEach((e, i) => setTimeout(() => { if (me === seq) e.e.classList.add("up"); }, i * 60)); }); await a.finished.catch(() => 0); if (me === seq) playing = false;
    }
    async function shut(from) {
      const me = ++seq; if (calm()) return cut(); const b = tank.getBoundingClientRect(), x = clamp(from ? from[0] : b.left + b.width / 2, b.left - 8, b.right + 8), y = clamp(from ? from[1] : b.top + b.height / 2, b.top - 8, b.bottom + 8), dx = x - b.left - b.width / 2, dy = y - b.top - b.height / 2, s = dx > 0 ? 1 : -1; playing = true; busy = false; eyes.forEach((e) => e.e.classList.remove("up")); limbs.forEach((l) => { l.g = l.to = l.gv = 0; paint(l); }); document.body.classList.add("leave");
      const h = portal(x, y); h.animate([{ transform: "translate(-50%,-50%) scale(0)" }, { transform: "translate(-50%,-50%) scale(1.15)", offset: 0.35 }, { transform: "translate(-50%,-50%) scale(1)", offset: 0.72 }, { transform: "translate(-50%,-50%) scale(0)" }], { duration: 230, easing: "ease-out", fill: "forwards" }).finished.then(() => h.remove(), () => h.remove());
      await tank.animate([{ transform: "none" }, { transform: "scale(1.04,.94)", offset: 0.2, easing: "cubic-bezier(.6,0,.9,.5)" }, { transform: "translate(" + dx + "px," + dy + "px) scale(.02) rotate(" + s * 30 + "deg)" }], { duration: 200, fill: "forwards" }).finished.catch(() => 0); if (me !== seq) return; tank.style.visibility = "hidden"; tank.getAnimations().forEach((a) => a.cancel()); playing = false;
    }
    function cut(keep) { if (!keep) { seq++; tank.style.visibility = "hidden"; document.body.classList.add("leave"); } tank.getAnimations().forEach((a) => a.cancel()); playing = busy = false; if (hole) hole.remove(); eyes.forEach((e) => e.e.classList.remove("up")); limbs.forEach((l) => { l.g = l.gv = l.to = 0; paint(l); }); }
    /* 咬一下：兩排牙齒從邊上伸長、合一下再縮回去，觸手跟著縮緊 */
    function bite(k) { if (calm() || playing || !teeth) return; const z = 1 + 1.3 * k; for (const e of teeth) { e.getAnimations().forEach((a) => a.cancel()); e.animate([{ transform: "none" }, { transform: "scaleY(.62)", offset: 0.24, easing: "cubic-bezier(.6,0,.9,.6)" }, { transform: "scaleY(" + z + ")", offset: 0.48 }, { transform: "scaleY(" + z * 0.95 + ")", offset: 0.6, easing: "ease-in-out" }, { transform: "scaleY(.84)", offset: 0.82, easing: "ease-in-out" }, { transform: "none" }], { duration: 320 }); } limbs.forEach((l) => { l.tap = Math.max(l.tap, k); }); wake(600); }
    return { hint, stay, open, shut, cut, look, bite, splash: (x, y, n) => { if (!calm()) spark(x, y, n || 6); }, busy(on) { busy = on && !calm(); document.body.classList.toggle("wait", on); if (on) wake(); else if (!on) wake(300); }, get playing() { return playing; }, get moving() { return !!raf; }, limbs, eyes };
  };
})(window.PR = window.PR || {});
