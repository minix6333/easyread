/* 快速記事的紙：每一種長什麼樣子。畫在 canvas 上——桌面上的（DOM 底下墊一張）、飛的時候的（貼在 3D 的紙上，gl.js）、
   主頁那一疊（library/stack.js）用的是同一個畫法，所以換來換去看不出接縫。
   PR.paper.look(style, dark) → 這種紙的顏色（字、淡的字、線、強調）；PR.paper.vars(look) → 給 CSS 的變數；
   PR.paper.paint(canvas, style, 寬, 高, 倍率, dark) 畫底；LINE 是一行多高、TOP 是第一行從哪裡開始（sheets.css 的 .sh-t 一樣）。 */
(function (PR) {
  "use strict";
  const LINE = 30, TOP = 58, t = PR.t;
  const WHITE = { bg: ["#fffefb", "#f7f4ec"], ink: "#24232b", soft: "#66636f", faint: "#a39fab", rule: "#d9d5c9", acc: "#4b4fe2", back: "#eeebe1", fiber: 0.5, glow: 1 };
  const NIGHT = { bg: ["#2d2e38", "#22232b"], ink: "#f0f0f6", soft: "#b0b2c2", faint: "#777a90", rule: "#41434f", acc: "#aab3ff", back: "#1b1c23", fiber: 0.5, dark: 1 };
  const P = {
    plain: WHITE,
    night: NIGHT,  // 自動：深色的時候
    ruled: Object.assign({}, WHITE, { bg: ["#fffffd", "#f8f8f4"], lines: "#bccae8", margin: "#ef9d9d", holes: 1 }),
    grid: Object.assign({}, WHITE, { bg: ["#fdfefe", "#f5f8f8"], grid: "#cfdbe3" }),
    dots: Object.assign({}, WHITE, { dots: "#c6c2d2" }),
    legal: { bg: ["#fff3a8", "#f8e88c"], ink: "#2c2716", soft: "#77692c", faint: "#b1a050", rule: "#dfcd70", acc: "#b4492a", back: "#ecdc84", lines: "#a9c7d8", margin: "#e08a7b", margin2: 1, band: ["#8a3040", "#661f2e"], fiber: 0.6 },
    kraft: { bg: ["#d4b78e", "#c2a173"], ink: "#2b1f14", soft: "#664d31", faint: "#8f7048", rule: "#ab8b5f", acc: "#7d3314", back: "#b59263", fiber: 2.6 },
    slate: { bg: ["#202127", "#131418"], ink: "#f5f5f8", soft: "#b1b3bf", faint: "#74767f", rule: "#34363e", acc: "#cfd5ff", back: "#0c0d10", fiber: 0.7, dark: 1, sheen: 1 },
    blueprint: { bg: ["#2a5fc6", "#1a459b"], ink: "#f4f8ff", soft: "#c0d3f7", faint: "#86a7e2", rule: "#4a78d2", acc: "#ffd675", back: "#163b85", grid: "rgba(255,255,255,.16)", big: 1, fiber: 0.5, dark: 1 },
    foil: { bg: ["#fbfbff", "#dde2ee", "#fdfdff", "#ccd4e5", "#f3f0fb"], ink: "#1b1c26", soft: "#565a70", faint: "#8d92a8", rule: "#c3cadb", acc: "#5a3fe6", back: "#c7cede", fiber: 0.15, sheen: 2, rim: 1 },
    vellum: { bg: ["rgba(255,255,255,.80)", "rgba(246,247,252,.70)"], ink: "#22232d", soft: "#5c5f70", faint: "#8f93a5", rule: "rgba(90,96,120,.24)", acc: "#4b4fe2", back: "#e9ebf2", fiber: 0.35, clear: 1 },
    receipt: Object.assign({}, WHITE, { bg: ["#ffffff", "#f6f6f4"], zig: 1, mono: 1, fiber: 0.3 }),
  };
  const NAMES = { "": t("跟著深淺色"), plain: t("白紙"), ruled: t("橫線"), grid: t("方格"), dots: t("點陣"), legal: t("黃色便箋"), kraft: t("牛皮紙"), slate: t("黑卡"), blueprint: t("藍圖"), foil: t("鉻箔"), vellum: t("描圖紙"), receipt: t("收據") };
  const look = (style, dark) => P[style || (dark ? "night" : "plain")] || P.plain;
  const vars = (k) => "--ink:" + k.ink + ";--ink-2:" + k.soft + ";--ink-3:" + k.faint + ";--rule:" + k.rule + ";--rule-2:" + k.rule + ";--accent:" + k.acc + ";--accent-ink:" + (k.dark ? "#17181d" : "#fff") + ";--surface:transparent;--surface-2:color-mix(in srgb," + k.ink + " 6%,transparent);--card:transparent;" +
    "--accent-soft:color-mix(in srgb," + k.acc + " 15%,transparent);--accent-soft-2:color-mix(in srgb," + k.acc + " 24%,transparent);--row-hover:color-mix(in srgb," + k.ink + " 7%,transparent);--fill:color-mix(in srgb," + k.ink + " 6%,transparent);--select:color-mix(in srgb," + k.acc + " 18%,transparent)";

  /* 紙的纖維：一小塊雜訊，鋪滿整張 */
  let fibre = null;
  function fibres() {
    if (fibre) return fibre;
    const c = document.createElement("canvas"), n = 240, x = c.getContext("2d");
    c.width = c.height = n;
    let s = 7;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }, im = x.createImageData(n, n);
    for (let i = 0; i < im.data.length; i += 4) { const v = 118 + rnd() * 20; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 255; }
    x.putImageData(im, 0, 0);
    for (let i = 0; i < 170; i++) {  // 一根一根短短的
      const a = rnd() * Math.PI, l = 5 + rnd() * 13, px = rnd() * n, py = rnd() * n;
      x.strokeStyle = rnd() > 0.5 ? "rgba(255,255,255,.16)" : "rgba(0,0,0,.14)"; x.lineWidth = 0.5 + rnd() * 0.5;
      x.beginPath(); x.moveTo(px, py); x.quadraticCurveTo(px + Math.cos(a) * l * 0.5 + rnd() * 4, py + Math.sin(a) * l * 0.5, px + Math.cos(a) * l, py + Math.sin(a) * l); x.stroke();
    }
    return (fibre = c);
  }
  function shape(x, k, w, h) {
    x.beginPath();
    if (k.zig) {  // 收據：撕下來的鋸齒邊
      const n = Math.round(w / 13), d = w / n;
      x.moveTo(0, 5);
      for (let i = 0; i < n; i++) { x.lineTo((i + 0.5) * d, 0); x.lineTo((i + 1) * d, 5); }
      x.lineTo(w, h - 6);
      for (let i = n; i > 0; i--) { x.lineTo((i - 0.5) * d, h); x.lineTo((i - 1) * d, h - 6); }
      x.closePath();
    } else x.roundRect(0, 0, w, h, k.rim ? 7 : 3.5);
  }
  function paint(cv, style, w, h, scale, dark) {
    const k = look(style, dark), W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(h * scale));
    if (cv.width !== W) cv.width = W;
    if (cv.height !== H) cv.height = H;
    const x = cv.getContext("2d");
    x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, W, H); x.setTransform(W / w, 0, 0, H / h, 0, 0);
    x.save();
    shape(x, k, w, h); x.clip();
    const g = x.createLinearGradient(0, 0, w * 0.45, h);
    k.bg.forEach((c, i) => g.addColorStop(i / (k.bg.length - 1), c));
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    if (dark && !k.dark) { x.fillStyle = "rgba(26,24,52,.11)"; x.fillRect(0, 0, w, h); }  // 深色的房間裡，白紙沒那麼亮
    // 線
    const top = TOP + LINE - 7.5;
    if (k.lines) { x.fillStyle = k.lines; for (let y = top; y < h - 14; y += LINE) x.fillRect(0, Math.round(y), w, 1); }
    if (k.margin) { x.fillStyle = k.margin; x.fillRect(46, 0, 1, h); if (k.margin2) x.fillRect(49, 0, 1, h); }
    if (k.grid) {
      const d = LINE / 2; x.fillStyle = k.grid;
      for (let y = top % d, i = 0; y < h; y += d, i++) { x.globalAlpha = k.big && i % 4 ? 0.5 : 1; x.fillRect(0, Math.round(y), w, 1); }
      for (let q = d, i = 1; q < w; q += d, i++) { x.globalAlpha = k.big && i % 4 ? 0.5 : 1; x.fillRect(Math.round(q), 0, 1, h); }
      x.globalAlpha = 1;
    }
    if (k.dots) { x.fillStyle = k.dots; for (let y = top; y < h - 8; y += LINE / 2) for (let q = 15; q < w - 6; q += 15) { x.beginPath(); x.arc(q, y, 0.95, 0, 7); x.fill(); } }
    // 纖維、光
    if (k.fiber) { x.save(); x.globalCompositeOperation = k.clear ? "soft-light" : "overlay"; x.globalAlpha = Math.min(1, 0.26 * k.fiber); x.fillStyle = x.createPattern(fibres(), "repeat"); x.fillRect(0, 0, w, h); x.restore(); }
    if (k.sheen) {
      const s = x.createLinearGradient(0, h * 0.1, w, h * 0.72);
      const a = k.sheen > 1 ? 0.55 : 0.085;
      s.addColorStop(0.18, "rgba(255,255,255,0)"); s.addColorStop(0.42, "rgba(255,255,255," + a + ")"); s.addColorStop(0.5, "rgba(255,255,255," + a * 0.3 + ")"); s.addColorStop(0.72, "rgba(255,255,255,0)");
      x.fillStyle = s; x.fillRect(0, 0, w, h);
    }
    const e = x.createRadialGradient(w, h, 0, w, h, Math.max(w, h) * 0.55);  // 右下角微微翹起來的暗
    e.addColorStop(0, "rgba(20,16,30," + (k.dark ? 0.22 : 0.075) + ")"); e.addColorStop(1, "rgba(20,16,30,0)");
    x.fillStyle = e; x.fillRect(0, 0, w, h);
    if (k.band) {  // 便箋本子頂上那條
      const b = x.createLinearGradient(0, 0, 0, 24); b.addColorStop(0, k.band[0]); b.addColorStop(1, k.band[1]);
      x.fillStyle = b; x.fillRect(0, 0, w, 22);
      x.fillStyle = "rgba(255,255,255,.14)"; x.fillRect(0, 0, w, 1);
      x.fillStyle = "rgba(60,20,20,.16)"; x.fillRect(0, 22, w, 3);
      x.strokeStyle = "rgba(0,0,0,.14)"; x.setLineDash([3, 4]); x.beginPath(); x.moveTo(0, 27.5); x.lineTo(w, 27.5); x.stroke(); x.setLineDash([]);
    }
    if (k.rim) {  // 鉻箔：邊緣把光拆成虹彩
      const r = x.createLinearGradient(0, 0, w, h);
      ["#8fd8ff", "#b79bff", "#ffb3d9", "#ffe2a8", "#a8ffdc", "#9ab6ff"].forEach((c, i, a) => r.addColorStop(i / (a.length - 1), c));
      x.strokeStyle = r; x.lineWidth = 3; x.globalAlpha = 0.85; shape(x, k, w, h); x.stroke(); x.globalAlpha = 1;
    }
    x.restore();
    // 紙的厚度：上面一道亮邊、下面一道暗邊
    x.save(); shape(x, k, w, h); x.clip();
    x.lineWidth = 1.4; x.strokeStyle = k.dark ? "rgba(255,255,255,.13)" : "rgba(255,255,255,.9)"; x.beginPath(); x.moveTo(0, 0.4); x.lineTo(w, 0.4); x.stroke();
    x.strokeStyle = k.dark ? "rgba(0,0,0,.4)" : "rgba(60,50,40,.13)"; x.beginPath(); x.moveTo(0, h - 0.4); x.lineTo(w, h - 0.4); x.moveTo(w - 0.4, 0); x.lineTo(w - 0.4, h); x.stroke();
    x.restore();
    if (k.holes) {  // 活頁紙的洞：真的是洞，看得到後面
      for (const y of h > 380 ? [h * 0.12, h * 0.5, h * 0.88] : [h * 0.5]) {
        x.save(); x.globalCompositeOperation = "destination-out"; x.beginPath(); x.arc(20, y, 7.5, 0, 7); x.fill(); x.restore(); x.fillStyle = "rgba(9,10,23,.2)"; x.beginPath(); x.arc(20, y, 7.5, 0, 7); x.fill();
        x.strokeStyle = "rgba(40,40,60,.2)"; x.lineWidth = 1; x.beginPath(); x.arc(20, y, 7.7, Math.PI * 1.05, Math.PI * 1.95); x.stroke();
        x.strokeStyle = "rgba(255,255,255,.9)"; x.beginPath(); x.arc(20, y, 7.7, Math.PI * 0.1, Math.PI * 0.9); x.stroke();
      }
    }
    return k;
  }
  PR.paper = { LINE, TOP, NAMES, IDS: Object.keys(NAMES), look, vars, paint };
})(window.PR);
