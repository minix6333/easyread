// FOLI 的標誌：三塊充了氣的鉻金屬，拼成一個 F（一根書脊、兩頁書頁）。整張是算出來的，不是貼圖：
//   1. 形狀：三個圓角矩形（每個角的圓角各自定）的有號距離場。
//   2. 充氣：在每一塊裡解 ∇²u = −1、邊界 u = 0，高度 = √(2u)（長條的截面剛好是半個橢圓，像吹飽的鋁箔氣球）；邊緣再加一圈很窄的倒角，
//      輪廓內側才會有那道俐落的反光線。
//   3. 上光：由高度得到法線 → 正面看過去的反射方向 → 去查一個攝影棚（暗的房間、上面幾片柔光箱、下面一片淺灰的地板）→ 菲涅耳、輪廓收暗。
//   4. 底：白色的方塊（macOS 的圖示格線：1024 裡放 824、連續曲率的圓角、淡淡的影子；Windows 的滿版）。
// 用法：node scripts/build_logo.cjs [--preview 資料夾]
//   不帶 --preview：寫 electron/assets/icon.png、icon.ico、easyread/web/favicon.png、web/logo-mark.webp（App 裡用的標誌，透明底）、logo-mark-dark.webp。
//   帶 --preview：只把各種大小寫到那個資料夾看。產物一起提交。
const fs = require("fs"), path = require("path"), sharp = require("sharp");
const icoMod = require("png-to-ico"), toIco = typeof icoMod === "function" ? icoMod : icoMod.default;
const ROOT = path.resolve(__dirname, "..");

/* ---------- 形狀（標誌自己的座標：寬高都是 0–1，y 往下） ---------- */
const PIECES = [  // x, y, w, h, 圓角 [左上, 右上, 右下, 左下]
  [0.03, 0.0, 0.415, 1.0, [0.115, 0.022, 0.05, 0.115]],   // 書脊
  [0.535, 0.0, 0.435, 0.445, [0.022, 0.13, 0.29, 0.022]],  // 上面那一頁
  [0.535, 0.55, 0.335, 0.335, [0.022, 0.022, 0.255, 0.022]],  // 下面那一頁
];
const sdBox = (px, py, [x, y, w, h, r]) => {
  // 落在某個角的 r×r 方格裡就量到那段圓弧，其他地方量到直邊；圓角可以大到整個短邊（一般的寫法超過一半就會裂開）
  const l = px - x, t = py - y, a = [[l, t, r[0]], [w - l, t, r[1]], [w - l, h - t, r[2]], [l, h - t, r[3]]];
  for (const [u, v, q] of a) if (u < q && v < q) return Math.hypot(q - u, q - v) - q;
  const dx = Math.max(-l, l - w), dy = Math.max(-t, t - h);
  return Math.min(Math.max(dx, dy), 0) + Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
};

/* ---------- 充氣：由粗到細解 ∇²u = −1（每一層用上一層的解當起點，SOR 收斂很快） ---------- */
function inflate(N, pad) {
  let u = null, prev = 0;
  for (let n = N >> 4; n <= N; n *= 2) {
    const h = (1 + 2 * pad) / n, mask = new Uint8Array(n * n), v = new Float64Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i + 0.5) * h - pad, y = (j + 0.5) * h - pad;
      mask[j * n + i] = PIECES.some((p) => sdBox(x, y, p) < 0) ? 1 : 0;
      if (u) { const a = Math.min(prev - 1, i >> 1), b = Math.min(prev - 1, j >> 1); v[j * n + i] = mask[j * n + i] ? u[b * prev + a] : 0; }
    }
    const w = 2 / (1 + Math.sin(Math.PI / (n * 0.42))), f = h * h, iters = n < 300 ? 420 : 420;
    for (let k = 0; k < iters; k++) for (let c = 0; c < 2; c++) for (let j = 1; j < n - 1; j++) for (let i = 1 + ((j + c) & 1); i < n - 1; i += 2) {
      const o = j * n + i;
      if (mask[o]) v[o] += w * ((v[o - 1] + v[o + 1] + v[o - n] + v[o + n] + f) / 4 - v[o]);
    }
    u = v; prev = n;
  }
  // 高度 = √(2u)，再用小的高斯磨平（只在同一塊裡面取樣，邊緣才不會塌）
  const H = Float64Array.from(u, (q) => Math.sqrt(2 * Math.max(0, q))), R = 5, w = Array.from({ length: 2 * R + 1 }, (_, k) => Math.exp(-((k - R) ** 2) / 9));
  for (const step of [1, N, 1, N]) {
    const S = Float64Array.from(H);
    for (let o = R * N; o < N * (N - R); o++) { if (!S[o]) continue; let a = 0, b = 0; for (let k = -R; k <= R; k++) { const q = S[o + k * step]; if (q > 0) { a += q * w[k + R]; b += w[k + R]; } } H[o] = a / b; }
  }
  return H;
}

/* ---------- 攝影棚：反射方向 (x 右、y 上、z 朝鏡頭) → 亮度 0–1 ---------- */
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const box = (x, y, cx, cy, w, h, e) => smooth(w + e, w - e, Math.abs(x - cx)) * smooth(h + e, h - e, Math.abs(y - cy));  // 一片柔光箱，e 是邊緣有多軟
function studio(x, y, z, silver) {
  const hor = -0.17 - 0.16 * x * x + 0.1 * x, s = x - 0.16 * y;  // 地平線是彎的；柔光箱稍微斜一點，像從斜上方打進來
  if (silver) {  // 深色介面用的那一張：亮的房間、一條深的地平線——拋光的銀，黑底上才站得出來
    const sky = 0.6 + 0.4 * smooth(-0.1, 0.75, y) - 0.3 * box(s, y, -0.02, 0.36, 0.13, 0.5, 0.12) - 0.2 * smooth(0.55, 0.9, Math.abs(x));
    const floor = smooth(hor + 0.02, hor - 0.05, y), line = Math.exp(-(((y - hor) / 0.075) ** 2));
    let v = sky * (1 - floor) + floor * (0.36 + 0.42 * smooth(hor - 0.1, -0.95, y)) - 0.62 * line;
    v += 0.3 * box(s, y, 0.34, 0.5, 0.1, 0.27, 0.02) + 0.35 * smooth(0.93, 0.99, Math.abs(x));
    return Math.max(0.05, Math.min(1.03, v));
  }
  // 房間：上面很暗、正對鏡頭的地方微微亮
  let v = 0.028 + 0.05 * smooth(-0.2, 1, z) + 0.05 * smooth(0.2, -0.3, y);
  // 地板：靠近地平線最亮、往腳下變灰
  const floor = smooth(hor + 0.03, hor - 0.05, y);
  v = v * (1 - floor) + floor * (0.82 - 0.46 * smooth(hor, -0.98, y) - 0.12 * smooth(0.25, 0.95, Math.abs(x)));
  // 柔光箱：右上兩片直的（窗戶，中間一道窗框）、左上一片窄的、頭頂一片橫的；側面兩條長的在書脊上拉出整條反光；最外圈補光讓輪廓站出來
  v += 0.98 * box(s, y, 0.29, 0.5, 0.088, 0.3, 0.014) + 0.92 * box(s, y, 0.5, 0.48, 0.055, 0.28, 0.014) - 0.8 * box(x, y, 0.38, 0.43, 0.3, 0.012, 0.01) * (s > 0.18 && s < 0.57 ? 1 : 0);
  v += 0.55 * box(s, y, -0.47, 0.44, 0.04, 0.34, 0.045) + 0.42 * box(x, y, 0, 0.93, 0.46, 0.028, 0.02);
  v += (0.78 * box(x, y, 0.735, 0.1, 0.02, 0.34, 0.014) + 0.3 * box(x, y, -0.8, 0.05, 0.05, 0.4, 0.05)) * (1 - floor);
  v += 0.45 * smooth(0.92, 0.99, Math.abs(x)) * smooth(-0.5, 0.1, y);
  return Math.max(0, Math.min(1.05, v));
}

/* ---------- 畫：回傳 size×size 的 RGBA（透明底的標誌）。bright：深色介面用的那一張亮一點 ---------- */
const GRID = 1024, PAD = 0.06;
let U = null;
function mark(size, bright) {
  U = U || inflate(GRID, PAD);
  const SS = size >= 700 ? 2 : 3, n = size * SS, buf = Buffer.alloc(n * n * 4), step = 1 / n;
  const at = (x, y) => {  // 高度：充氣（雙線性取樣）＋邊緣的窄倒角
    const gx = ((x + PAD) / (1 + 2 * PAD)) * GRID - 0.5, gy = ((y + PAD) / (1 + 2 * PAD)) * GRID - 0.5, i = Math.floor(gx), j = Math.floor(gy), fx = gx - i, fy = gy - j, o = j * GRID + i;
    const u = (U[o] * (1 - fx) + U[o + 1] * fx) * (1 - fy) + (U[o + GRID] * (1 - fx) + U[o + GRID + 1] * fx) * fy;
    let d = 9;
    for (const p of PIECES) d = Math.min(d, sdBox(x, y, p));
    const t = Math.min(1, Math.max(0, -d / 0.03));
    return 0.8 * u + 0.02 * Math.sqrt(Math.max(0, 1 - (1 - t) * (1 - t)));
  };
  const e = 1.6 / GRID;
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * step, y = (j + 0.5) * step;
    let d = 9;
    for (const p of PIECES) d = Math.min(d, sdBox(x, y, p));
    const cover = Math.min(1, Math.max(0, 0.5 - d / step));
    if (!cover) continue;
    const dx = (at(x + e, y) - at(x - e, y)) / (2 * e), dy = (at(x, y + e) - at(x, y - e)) / (2 * e), l = Math.hypot(dx, dy, 1);
    const nx = -dx / l, ny = dy / l, nz = 1 / l;  // ny 往上是正
    const v = studio(2 * nz * nx, 2 * nz * ny, 2 * nz * nz - 1, bright);
    const fres = 0.9 + 0.1 * Math.pow(1 - nz, 3), rim = 1 - 0.5 * smooth(0.006, 0, -d);  // 輪廓收暗一點，邊緣才利
    const g = Math.pow(Math.min(1, v * fres * rim), 1 / 1.12), o = (j * n + i) * 4;
    buf[o] = Math.round(255 * Math.min(1, g * 0.992)); buf[o + 1] = Math.round(255 * Math.min(1, g * 0.996)); buf[o + 2] = Math.round(255 * Math.min(1, g * 1.006 + 0.004)); buf[o + 3] = Math.round(255 * cover);
  }
  return sharp(buf, { raw: { width: n, height: n, channels: 4 } }).resize(size, size, { kernel: "lanczos3" }).png().toBuffer();
}

/* ---------- 底：白色方塊。連續曲率的圓角（超橢圓那一種），和 macOS 的圖示同一個輪廓 ---------- */
function squircle(cx, cy, half, n) {
  let d = "";
  for (let k = 0; k <= 360; k++) { const t = (k / 180) * Math.PI, c = Math.cos(t), s = Math.sin(t); d += (k ? "L" : "M") + (cx + half * Math.sign(c) * Math.pow(Math.abs(c), 2 / n)).toFixed(2) + " " + (cy + half * Math.sign(s) * Math.pow(Math.abs(s), 2 / n)).toFixed(2); }
  return d + "Z";
}
async function tile(size, tileFrac) {  // tileFrac：方塊佔畫布多少（macOS 824/1024；Windows 滿版）
  const S = Math.max(size, 512), t = S * tileFrac, half = t / 2, c = S / 2, g = Math.round(t * 0.64), shape = squircle(c, c, half, 5), full = tileFrac > 0.95;
  const base = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fbfbfc"/><stop offset="1" stop-color="#e9ebee"/></linearGradient><filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="${S * 0.012}"/></filter></defs>` +
    (full ? "" : `<path d="${shape}" transform="translate(0 ${S * 0.011})" fill="#000" fill-opacity=".3" filter="url(#s)"/>`) + `<path d="${shape}" fill="url(#g)"/><path d="${squircle(c, c, half - S * 0.0012, 5)}" fill="none" stroke="#000" stroke-opacity=".07" stroke-width="${S * 0.0024}"/></svg>`);
  const m = await mark(g, 0), shadow = await sharp(m).ensureAlpha().linear([0, 0, 0, 0.34], [0, 0, 0, 0]).extend({ top: 60, bottom: 60, left: 60, right: 60, background: { r: 0, g: 0, b: 0, alpha: 0 } }).blur(Math.max(0.6, S * 0.012)).png().toBuffer();
  const x = Math.round(c - g / 2 + g * 0.004), y = Math.round(c - g / 2);
  return sharp(await sharp(base).composite([{ input: shadow, left: x - 60, top: Math.round(y - 60 + S * 0.014) }, { input: m, left: x, top: y }]).png().toBuffer()).resize(size, size, { kernel: "lanczos3" }).png().toBuffer();
}

(async () => {
  const k = process.argv.indexOf("--preview");
  if (k > 0) {
    const out = process.argv[k + 1]; fs.mkdirSync(out, { recursive: true });
    fs.writeFileSync(path.join(out, "tile.png"), await tile(1024, 824 / 1024));
    const m = await mark(360, 0), md = await mark(360, 1), sm = [128, 64, 32, 16], big = await tile(256, 1);
    const strip = await Promise.all(sm.map((s) => sharp(big).resize(s, s, { kernel: "lanczos3" }).png().toBuffer()));
    await sharp({ create: { width: 1240, height: 460, channels: 4, background: "#f3f4f6" } }).composite([{ input: Buffer.from('<svg width="430" height="460"><rect width="430" height="460" fill="#141518"/></svg>'), left: 430, top: 0 }, { input: m, left: 35, top: 50 }, { input: md, left: 465, top: 50 }, ...strip.map((b, i) => ({ input: b, left: 900 + [0, 140, 215, 260][i], top: 60 }))]).png().toFile(path.join(out, "marks.png"));
    return console.log("preview →", out);
  }
  const A = path.join(ROOT, "electron", "assets"), W = path.join(ROOT, "easyread", "web");
  fs.writeFileSync(path.join(A, "icon.png"), await tile(1024, 824 / 1024));
  const big = await tile(512, 1), at = (s) => sharp(big).resize(s, s, { kernel: "lanczos3" }).png().toBuffer();
  const ico = await toIco(await Promise.all([16, 24, 32, 48, 64, 128, 256].map(at)));
  fs.writeFileSync(path.join(A, "icon.ico"), ico); fs.writeFileSync(path.join(W, "icon.ico"), ico); fs.writeFileSync(path.join(W, "favicon.png"), await at(64));
  fs.writeFileSync(path.join(W, "logo-mark.webp"), await sharp(await mark(320, 0)).webp({ quality: 92 }).toBuffer());
  fs.writeFileSync(path.join(W, "logo-mark-dark.webp"), await sharp(await mark(320, 1)).webp({ quality: 92 }).toBuffer());
  // 平面版：同樣三塊的外框，給很小的地方當遮罩（css/foli.css 的 .foli-mark.flat）
  const path1 = ([x, y, w, h, r]) => { const [a, b, c, d] = r, k = (n) => +(n * 100).toFixed(2); return `M${k(x + a)} ${k(y)}H${k(x + w - b)}A${k(b)} ${k(b)} 0 0 1 ${k(x + w)} ${k(y + b)}V${k(y + h - c)}A${k(c)} ${k(c)} 0 0 1 ${k(x + w - c)} ${k(y + h)}H${k(x + d)}A${k(d)} ${k(d)} 0 0 1 ${k(x)} ${k(y + h - d)}V${k(y + a)}A${k(a)} ${k(a)} 0 0 1 ${k(x + a)} ${k(y)}Z`; };
  fs.writeFileSync(path.join(W, "logo-glyph.svg"), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="${PIECES.map(path1).join("")}"/></svg>\n`);
  // 向量的：同一個形狀、一道金屬漸層，放在白色方塊上（說明文件、只收 SVG 的地方）
  const flat = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160"><defs><linearGradient id="t" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#e9ebee"/></linearGradient><linearGradient id="m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b7079"/><stop offset=".4" stop-color="#26282d"/><stop offset=".5" stop-color="#0c0d10"/><stop offset=".78" stop-color="#1c1e22"/><stop offset="1" stop-color="#3b3f47"/></linearGradient></defs><rect width="160" height="160" rx="36" fill="url(#t)"/><rect x=".5" y=".5" width="159" height="159" rx="35.5" fill="none" stroke="#000" stroke-opacity=".08"/><path transform="translate(30 30)" fill="url(#m)" d="${PIECES.map(path1).join("")}"/></svg>\n`;
  fs.writeFileSync(path.join(W, "logo.svg"), flat); fs.writeFileSync(path.join(A, "icon.svg"), flat);
  // 啟動畫面用的（electron/startup-feedback.cjs 直接塞進頁面裡，所以小一點）
  fs.writeFileSync(path.join(A, "mark.webp"), await sharp(await mark(224, 0)).webp({ quality: 88 }).toBuffer());
  fs.writeFileSync(path.join(A, "mark-dark.webp"), await sharp(await mark(224, 1)).webp({ quality: 88 }).toBuffer());
  console.log("logo: icon.png, icon.ico, icon.svg, mark.webp, mark-dark.webp（electron/assets）；favicon.png, icon.ico, logo.svg, logo-glyph.svg, logo-mark.webp, logo-mark-dark.webp（web）");
})().catch((e) => { console.error(e); process.exit(1); });
