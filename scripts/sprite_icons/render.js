/* 圖示渲染器：每個零件是一段 SVG 路徑。先算每一點離邊多遠，吹成有厚度的形狀，再用卡通分層的方式打光。
   零件：{ d, c 顏色, r 圓角半徑（吹多鼓）, dome 整體多凸, mat 材質, w 線寬（當成一條管子）, at [x, y, 角度, 縮放], lift 離下面多高（影子） }
   ink：墨線細節    glow：發光的部分（不打光，外面暈開） */
(function (root) {
  "use strict";
  const U = 72, S = 576, K = S / U, hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255), mix = (a, b, t) => a + (b - a) * t, sat = (v) => (v < 0 ? 0 : v > 1 ? 1 : v), ss = (a, b, v) => { const t = sat((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  // 每個顏色四階：亮、本色、影、深影。影子往冷、往紫走，亮面往暖走，才有光的感覺
  const C = {
    lime: ["#e6ff7a", "#93e52f", "#2f9b3c", "#0f5548"], mint: ["#d4fff6", "#55e0d3", "#1e8fa3", "#1c4c86"], gold: ["#fff3a8", "#ffc941", "#e57f2c", "#a03f45"], coral: ["#ffd0ae", "#ff7563", "#c83a63", "#70266a"],
    violet: ["#e6d2ff", "#a47bff", "#603bd0", "#2c207c"], bone: ["#ffffff", "#fff2d6", "#dcb58f", "#8d6a80"], steel: ["#eefaf5", "#9cb5b2", "#526d78", "#27394f"], night: ["#5f8a8c", "#2b4a4f", "#17303a", "#0c1a2a"], sky: ["#e2f6ff", "#8fd0ff", "#3f7fdc", "#27408f"], pink: ["#ffe0f2", "#ff9ad5", "#cf4fa8", "#6b2b86"],
  };
  for (const k in C) C[k] = C[k].map(hex);
  const INK = hex("#07120f");
  const cv = () => { const c = document.createElement("canvas"); c.width = c.height = S; return c; };
  function mask(p) {
    const c = cv(), g = c.getContext("2d", { willReadFrequently: true }); g.scale(K, K); g.translate(4, 4); const [x, y, a, s] = p.at || [0, 0, 0, 1]; if (p.at) { g.translate(x, y); g.rotate(((a || 0) * Math.PI) / 180); g.scale(s || 1, s || 1); }
    g.fillStyle = g.strokeStyle = "#fff"; g.lineCap = p.cap || "round"; g.lineJoin = "round"; for (const d of [].concat(p.d)) { const q = new Path2D(d); if (p.w) { g.lineWidth = p.w; g.stroke(q); if (p.fill) g.fill(q); } else g.fill(q, p.rule || "nonzero"); }
    if (p.cut) { g.globalCompositeOperation = "destination-out"; for (const d of [].concat(p.cut)) { const q = new Path2D(d); if (p.cutw) { g.lineWidth = p.cutw; g.stroke(q); } else g.fill(q); } }
    const a8 = g.getImageData(0, 0, S, S).data, m = new Float32Array(S * S); for (let i = 0; i < m.length; i++) m[i] = a8[i * 4 + 3] / 255; return m;
  }
  /* 距離場（Felzenszwalb）：每一點到最近的「0」有多遠 */
  function edt(on) {
    const INF = 1e9, f = new Float32Array(S), out = new Float32Array(S * S), v = new Int32Array(S), z = new Float32Array(S + 1); for (let i = 0; i < out.length; i++) out[i] = on(i) ? INF : 0;
    const pass = (get, set) => { let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF; for (let q = 0; q < S; q++) f[q] = get(q); for (let q = 1; q < S; q++) { let s; do { const r = v[k]; s = (f[q] + q * q - (f[r] + r * r)) / (2 * q - 2 * r); } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = INF; } k = 0; for (let q = 0; q < S; q++) { while (z[k + 1] < q) k++; const r = v[k]; set(q, (q - r) * (q - r) + f[r]); } };
    for (let x = 0; x < S; x++) pass((q) => out[q * S + x], (q, d) => { out[q * S + x] = d; }); for (let y = 0; y < S; y++) pass((q) => out[y * S + q], (q, d) => { out[y * S + q] = d; }); for (let i = 0; i < out.length; i++) out[i] = Math.sqrt(out[i]); return out;
  }
  function blur(a, r) {  // 三次方框模糊，接近高斯
    r = Math.max(1, Math.round(r)); let s = a, t = new Float32Array(S * S); const n = 2 * r + 1;
    for (let k = 0; k < 3; k++) {
      for (let y = 0; y < S; y++) { let sum = 0; const o = y * S; for (let i = -r; i <= r; i++) sum += s[o + Math.min(S - 1, Math.max(0, i))]; for (let x = 0; x < S; x++) { t[o + x] = sum / n; sum += s[o + Math.min(S - 1, x + r + 1)] - s[o + Math.max(0, x - r)]; } }
      const u = new Float32Array(S * S); for (let x = 0; x < S; x++) { let sum = 0; for (let i = -r; i <= r; i++) sum += t[Math.min(S - 1, Math.max(0, i)) * S + x]; for (let y = 0; y < S; y++) { u[y * S + x] = sum / n; sum += t[Math.min(S - 1, y + r + 1) * S + x] - t[Math.max(0, y - r) * S + x]; } } s = u;
    } return s;
  }
  const norm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); }, L1 = norm([-0.5, -0.72, 0.62]), H1 = norm([-0.3, -0.5, 1.15]), L2 = norm([0.72, 0.6, 0.18]);
  /* out：rgba（預乘）。em：發光的量（之後暈開、也給程式拿來讓它呼吸） */
  function render(parts, o) {
    o = o || {}; const R = new Float32Array(S * S * 4), E = new Float32Array(S * S * 3), put = (i, c, a) => { const j = i * 4, k = 1 - a; R[j] = c[0] * a + R[j] * k; R[j + 1] = c[1] * a + R[j + 1] * k; R[j + 2] = c[2] * a + R[j + 2] * k; R[j + 3] = a + R[j + 3] * k; }; const rim = hex(o.rim || "#a7f52b"), W0 = (o.ink || 1.75) * K;
    for (const p of parts) {
      const m = mask(p), N = S * S;
      if (p.ink) { const col = p.c ? C[p.c][3] : INK, a = p.a == null ? 1 : p.a; for (let i = 0; i < N; i++) if (m[i]) put(i, col, m[i] * a); continue; }
      if (p.hl) { for (let i = 0; i < N; i++) if (m[i]) put(i, [1, 1, 1], m[i] * p.hl); continue; }
      if (p.glow) {  // 發光：中間接近白、往外變成本色；底下先墊一圈暗的，才不會糊在一起
        const c = C[p.c || "lime"], din = edt((i) => m[i] > 0.5), mx = (p.w || 4) * K * 0.5; if (!p.bare) { const b = blur(m, 1.1 * K); for (let i = 0; i < N; i++) if (b[i] > 0.01) put(i, INK, sat(b[i] * 1.5) * 0.55); }
        for (let i = 0; i < N; i++) if (m[i]) { const t = ss(0.12, 0.8, din[i] / mx), q = [0, 1, 2].map((k) => mix(mix(c[1][k], c[0][k], sat(t * 1.5)), 1, t * 0.9)); put(i, q, m[i]); for (let k = 0; k < 3; k++) E[i * 3 + k] = Math.max(E[i * 3 + k], mix(c[1][k], c[0][k], 0.35) * m[i] * (p.e || 1)); } continue;
      }
      const din = edt((i) => m[i] > 0.5), dout = edt((i) => m[i] <= 0.5), r = (p.r || 4) * K, c = typeof p.c === "string" ? C[p.c] : p.c.map(hex);
      // 影子落在下面的零件上
      if (p.lift !== 0) { const b = blur(m, (p.lift || 1.6) * K * 0.8), dx = Math.round((p.lift || 1.6) * K * 0.55), dy = Math.round((p.lift || 1.6) * K * 1.1); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x, a = b[Math.max(0, y - dy) * S + Math.max(0, x - dx)]; if (a > 0.01 && R[i * 4 + 3] > 0.01) { const k = 1 - a * 0.62 * R[i * 4 + 3]; R[i * 4] *= k * 0.96; R[i * 4 + 1] *= k; R[i * 4 + 2] *= k * 1.02; } } }
      // 墨線：右下粗、左上細
      if (!p.noink) { const w = (p.ink2 ? p.ink2 * K : W0); for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) { const i = y * S + x, d = dout[i]; if (d > w * 1.7 || m[i] > 0.99) continue; const gx = dout[i + 1] - dout[i - 1], gy = dout[i + S] - dout[i - S], gl = Math.hypot(gx, gy) || 1, ww = w * (1 + 0.5 * ((gx / gl) * 0.5 + (gy / gl) * 0.86)), a = sat(ww - d + 0.5); if (a > 0) put(i, p.inkc ? C[p.inkc][3] : INK, a); } }
      // 高度
      const H = new Float32Array(N); for (let i = 0; i < N; i++) if (m[i] > 0.02) { const t = sat(din[i] / r), e = 1 - t; H[i] = Math.sqrt(Math.max(0, 1 - e * e)) * r * (p.k || 1); } const H2 = blur(H, Math.max(1.5, r * (p.gem ? 0.05 : p.soft == null ? 0.2 : p.soft))); if (p.dome) { const b = blur(m, p.dome * K); for (let i = 0; i < N; i++) H2[i] += b[i] * p.dome * K * 0.9; }
      const gl = p.mat === "glass", me = p.mat === "metal", lq = p.mat === "liquid", mt = p.mat === "matte", fl = p.n ? norm(p.n) : null;
      let x0 = S, x1 = 0, y0 = S, y1 = 0; for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (m[y * S + x] > 0.5) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      for (let y = 1; y < S - 1; y++) for (let x = 1; x < S - 1; x++) {
        const i = y * S + x, a = m[i]; if (a < 0.004) continue; let nx = -(H2[i + 1] - H2[i - 1]) * 0.5, ny = -(H2[i + S] - H2[i - S]) * 0.5, nz = 1, l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l; if (fl) { nx = mix(nx, fl[0], 0.85); ny = mix(ny, fl[1], 0.85); nz = mix(nz, fl[2], 0.85); l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l; }
        const v = (y - y0) / (y1 - y0 || 1), u = (x - x0) / (x1 - x0 || 1), df = nx * L1[0] + ny * L1[1] + nz * L1[2], tone = df * 0.86 + 0.14 - v * 0.13 - u * 0.05 + (p.b || 0); let q;
        if (me) { const e = ny * 0.9 + nx * 0.4, t1 = ss(-0.18, -0.42, e), t2 = ss(0.06, 0.3, e), t3 = ss(0.52, 0.72, e), top = [0.93, 1, 0.97], low = [0.3, 0.33, 0.55]; q = [0, 1, 2].map((k) => { let b = mix(c[1][k], c[2][k], ss(0.1, 0.95, v) * 0.75); b = mix(b, top[k], t1 * 0.86); b = mix(b, mix(c[3][k], low[k], 0.4), t2 * 0.8); return mix(b, mix(c[1][k], 1, 0.25), t3 * 0.6); }); }
        else { const t3 = ss(0.3, 0.36, tone), t2 = ss(0.52, 0.58, tone), t1 = ss(0.83, 0.88, tone); q = [0, 1, 2].map((k) => mix(mix(mix(c[3][k], c[2][k], t3), c[1][k], t2), c[0][k], t1 * 0.85)); const gr = mix(1.07, 0.9, v); q = q.map((b) => b * gr); }
        const fr = Math.pow(1 - nz, 1.5), back = Math.max(0, nx * L2[0] + ny * L2[1] + nz * L2[2]), rr = ss(0.34, 0.5, back * (0.35 + fr)) * (p.rim == null ? 0.85 : p.rim); q = q.map((b, k) => mix(b, rim[k] * 1.02, rr * 0.8));
        if (lq) { const sw = Math.sin(u * 7 + Math.sin(v * 9 + u * 4) * 1.6 + v * 5), g2 = ss(0.35, 0.95, sw); q = [0, 1, 2].map((k) => mix(mix(c[2][k], c[1][k], ss(1.05, 0.25, v)), c[0][k], g2 * 0.55 + ss(0.3, 0, v) * 0.5)); for (let k = 0; k < 3; k++) E[i * 3 + k] = Math.max(E[i * 3 + k], c[1][k] * a * (p.e || 0.7)); }
        const sp = nx * H1[0] + ny * H1[1] + nz * H1[2]; let alpha = a; if (!mt) { const s1 = ss(0.965, 0.983, sp) * (me ? 0.45 : 0.95) * (fr > 0.02 || p.dome ? 1 : 0); q = q.map((b) => mix(b, 1, s1)); }
        if (gl) { const edge = ss(0.12, 0.62, fr); q = q.map((b, k) => mix(mix(b, c[0][k], 0.5), rim[k], ss(0.2, 0.9, v) * edge * 0.5)); alpha = a * mix(p.clear == null ? 0.08 : p.clear, 0.8, edge); const s1 = ss(0.955, 0.975, sp) * (fr > 0.02 || p.dome ? 1 : 0); alpha = Math.max(alpha, s1 * a); }
        put(i, q.map((b) => sat(b)), alpha);
      }
    }
    // 暈光
    const out = new Uint8ClampedArray(S * S * 4), ch = [0, 1, 2].map((k) => { const a = new Float32Array(S * S); for (let i = 0; i < a.length; i++) a[i] = E[i * 3 + k]; return a; }), b1 = ch.map((a) => blur(a, 1.3 * K)), b2 = ch.map((a) => blur(a, 4 * K)), g = o.bloom == null ? 1 : o.bloom;
    for (let i = 0; i < S * S; i++) { const a = R[i * 4 + 3]; let al = a; const e = [0, 1, 2].map((k) => (b1[k][i] * 0.5 + b2[k][i] * 0.5) * g), em = Math.max(...e); al = Math.max(a, sat(a + em * 0.55 * (1 - a))); for (let k = 0; k < 3; k++) { const v = 1 - (1 - sat(R[i * 4 + k])) * (1 - sat(e[k] * (a > 0.5 ? 0.42 : 0.9))); out[i * 4 + k] = al > 0.001 ? (Math.min(v, al) / al) * 255 : 0; } out[i * 4 + 3] = al * 255; }
    o.glow = new Uint8ClampedArray(S * S * 4); for (let i = 0; i < S * S; i++) { const m = Math.max(E[i * 3], E[i * 3 + 1], E[i * 3 + 2]), al = sat(m); for (let k = 0; k < 3; k++) o.glow[i * 4 + k] = m > 0.001 ? sat(E[i * 3 + k] / Math.max(m, 0.001)) * 255 : 0; o.glow[i * 4 + 3] = al * 255; }
    return out;
  }
  root.ICR = { render, S, U };
})(window);
