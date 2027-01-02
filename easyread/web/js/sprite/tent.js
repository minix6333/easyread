/* 觸手：一條從根到尖的曲線，會彎、會抖、尾端會捲。純函式（tests/test_sprite_stage.cjs），舞台（WebGL 的條帶）和面板（2D 畫布）共用。
     PR.tent.curve({ a, b, bend, wave, t, ph, curl, w, n })   → [{ x, y, w, s, a }]    a 根、b 尖（px），w 根部半寬，curl 尾端多捲幾弧度
     PR.tent.hold({ a, c, r, turn, side, … })                 伸到一顆球旁邊再繞著它捲 turn 弧度（拿著東西）
     PR.tent.paint(g, 點, 顏色)                                畫在 2D 畫布上：平塗、內側淺色帶吸盤、同一種粗細的深紫色外線 */
(function (PR) {
  "use strict";
  const lerp = (a, b, t) => a + (b - a) * t, ease = (x) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));
  /* 先在自己的座標裡照角度一段一段走出形狀，再整條旋轉、縮放到根和尖的位置上；捲起來的那一截接在尖的後面 */
  function curve(o) {
    const n = o.n || 20, bend = o.bend || 0, wave = o.wave || 0, t = o.t || 0, ph = o.ph || 0, P = [[0, 0]]; let x = 0, y = 0;
    for (let i = 0; i < n; i++) { const u = (i + 0.5) / n, th = bend * 2.2 * Math.cos(Math.PI * u) + wave * u * Math.sin(u * 5.2 - t * 6.4 + ph); x += Math.cos(th) / n; y += Math.sin(th) / n; P.push([x, y]); }
    const dx = o.b[0] - o.a[0], dy = o.b[1] - o.a[1], L = Math.hypot(x, y) || 1e-6, k = Math.hypot(dx, dy) / L, r = Math.atan2(dy, dx) - Math.atan2(y, x), c = Math.cos(r) * k, q = Math.sin(r) * k, out = P.map(([u, v]) => [o.a[0] + u * c - v * q, o.a[1] + u * q + v * c]);
    if (o.ring) { const { c: q, r, turn, side: d } = o.ring, m = o.m || 14, f = Math.atan2(o.b[1] - q[1], o.b[0] - q[0]); for (let i = 1; i <= m; i++) { const u = i / m, z = f + d * turn * u, R = r * (1 + 0.10 * u); out.push([q[0] + Math.cos(z) * R, q[1] + Math.sin(z) * R]); } }  // 繞著一顆球
    else if (o.curl) { const m = o.m || 11, e = out[n], f = out[n - 1]; let th = Math.atan2(e[1] - f[1], e[0] - f[0]), X = e[0], Y = e[1]; const len = o.tail || k * 0.5; for (let i = 0; i < m; i++) { const u = (i + 1) / m, d = (len / m) * (1 - u * 0.45); th += (o.curl / m) * (0.5 + u); X += Math.cos(th) * d; Y += Math.sin(th) * d; out.push([X, Y]); } }
    return shape(out, o.w || 9);
  }
  /* 每一點的寬度（根粗尖細，最後收圓）、走了多長 */
  function shape(P, w) { let s = 0; const n = P.length - 1, all = P.reduce((m, p, i) => (i ? m + Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]) : 0), 0) || 1; return P.map((p, i) => { if (i) s += Math.hypot(p[0] - P[i - 1][0], p[1] - P[i - 1][1]); const u = s / all, a = P[Math.max(0, i - 1)], b = P[Math.min(n, i + 1)]; return { x: p[0], y: p[1], s, a: Math.atan2(b[1] - a[1], b[0] - a[0]), w: w * (1 - 0.68 * u) * Math.sqrt(Math.max(0, 1 - Math.pow(Math.max(0, (u - 0.9) / 0.1), 2))) }; }); }
  function hold(o) { const side = o.side || 1, back = Math.atan2(o.a[1] - o.c[1], o.a[0] - o.c[0]), at = back + side * 1.25; return curve({ ...o, b: [o.c[0] + Math.cos(at) * o.r, o.c[1] + Math.sin(at) * o.r], bend: o.bend == null ? -side * 0.3 : o.bend, ring: { c: o.c, r: o.r, turn: o.turn || 0, side } }); }
  const side = (p, k) => [p.x - Math.sin(p.a) * p.w * k, p.y + Math.cos(p.a) * p.w * k];
  /* 2D：外形填膚色 → 背面一條陰影 → 內側淺色 → 吸盤 → 外線。flip：吸盤在另一邊；from：只畫第幾點之後（前半截藏在外殼後面），斷面不描線 */
  function paint(g, all, c, o) {
    o = o || {}; const f = o.flip ? -1 : 1, from = o.from || 0, P = from ? all.slice(from) : all, ln = (o.line || 2.4) * 2, poly = (a, b) => { g.beginPath(); P.forEach((p, i) => { const [x, y] = side(p, a); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); for (let i = P.length - 1; i >= 0; i--) { const [x, y] = side(P[i], b); g.lineTo(x, y); } g.closePath(); };
    g.lineJoin = "round"; g.strokeStyle = c.ink; g.lineWidth = ln; if (from) { g.lineCap = "butt"; g.beginPath(); P.forEach((p, i) => { const [x, y] = side(p, -1); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); for (let i = P.length - 1; i >= 0; i--) { const [x, y] = side(P[i], 1); g.lineTo(x, y); } g.stroke(); } else { g.lineCap = "round"; poly(-1, 1); g.stroke(); }
    poly(-1, 1); g.fillStyle = c.skin; g.fill(); poly(-1 * f, -0.56 * f); g.fillStyle = c.dark; g.fill(); poly(0.16 * f, 1 * f); g.fillStyle = c.belly; g.fill();
    let next = all[0].w * 0.8; g.fillStyle = c.suck; for (let i = 1; i < all.length; i++) { const p = all[i], q = all[i - 1]; while (next <= p.s) { const k = (next - q.s) / (p.s - q.s || 1), w = lerp(q.w, p.w, k); if (w > 2 && i > from) { const x = lerp(q.x, p.x, k) - Math.sin(p.a) * w * 0.58 * f, y = lerp(q.y, p.y, k) + Math.cos(p.a) * w * 0.58 * f; g.beginPath(); g.arc(x, y, w * 0.25, 0, 7); g.fill(); } next += Math.max(4.5, w * 1.12); } }
  }
  const spring = (x, v, to, k, c, dt) => { for (let n = Math.max(1, Math.ceil(dt / 0.008)), h = dt / n; n--;) { v += ((to - x) * k - v * c) * h; x += v * h; } return [x, v]; };
  /* 一個小蟲洞：和舞台的傳送門同一種螺旋，畫一次之後整張轉 */
  function spiral(cv, c, rim) {
    const n = cv.width, g = cv.getContext("2d"), im = g.createImageData(n, n), hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), C = c.map(hex), R = hex(rim), K = [43, 26, 79], W = [255, 244, 220];
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = ((x + 0.5) / n) * 2.1 - 1.05, v = ((y + 0.5) / n) * 2.1 - 1.05, a = Math.atan2(v, u), r = Math.hypot(u, v) / (1 + 0.03 * Math.sin(a * 5) + 0.02 * Math.sin(a * 3 + 1)), i = (y * n + x) * 4; if (r > 1.01) continue; let s = ((a / 6.28318) * 3 + Math.log(Math.max(r, 0.03)) * 1.5) % 1; if (s < 0) s += 1; const lip = 0.78 + 0.035 * Math.abs(Math.sin(a * 6.5)), k = r > 0.94 ? K : r > lip ? R : r > lip - 0.05 ? K : r < 0.15 ? W : r < 0.22 ? C[3] : s < 0.34 ? C[0] : s < 0.6 ? C[1] : s < 0.82 ? C[2] : C[3]; im.data[i] = k[0]; im.data[i + 1] = k[1]; im.data[i + 2] = k[2]; im.data[i + 3] = Math.round(255 * Math.min(1, (1.01 - r) * n * 0.45)); }
    g.putImageData(im, 0, 0);
  }
  PR.tent = { curve, hold, paint, ease, spring, spiral, SKIN: { ink: "#2b1a4f", skin: "#a98bff", dark: "#7a57dd", belly: "#ffc2d8", suck: "#f0679c" } };
})(window.PR = window.PR || {});
