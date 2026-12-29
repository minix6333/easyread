/* 在頁面上畫：鋼筆、螢光筆、圖形（線、箭頭、方框、圓、三角）、印章、橡皮擦——像在紙本講義上直接圈、畫、打勾。
   - 開始畫：底下膠囊的筆，或按 D。輕點一下 D 是開著畫，按住 D 是畫這一下、放開就回去看（上課跟著圈最順手）。
   - 畫完不放、停半秒：歪歪的線變直、手畫的圈變成圓、方框變正（PR.inkShape 認形狀）。
   - 筆觸有粗細：真的觸控筆用它的壓力，滑鼠和觸控板照速度算（vendor/freehand.js）。
   - 接著畫的幾筆算同一張圖（隔不久、離得近），之後點一下就整張選起來：拖著走、寫一句話（變成頁邊的標籤）、問 AI、刪掉。
   存法：就是一則普通的筆記，ui.form = "ink"、ink = [{t, c, w, p}]。座標用頁寬的萬分之一（U），x、y 同一個單位，縮放、換螢幕都一樣；
   一筆的點先抽稀再用 36 進位的差值寫成一串（PR.inkPack），一張圖通常一兩 KB，跟著雲端同步不佔什麼。
   放映（present.js）也用這一套：PR.inkMount 把同一頁掛到別的元素上，在那裡畫的一樣存回這一頁。
   純函式（tests/test_ink.cjs）：inkPack／inkUnpack、inkSimplify、inkShape、inkHit、inkBox。 */
(function (PR) {
  "use strict";
  const U = 10000;

  /* ---------- 純函式 ---------- */
  PR.inkPack = function (pts) {
    let px = 0, py = 0;
    const out = [];
    for (const [x, y, p] of pts) {
      const X = Math.round(x), Y = Math.round(y);
      out.push((X - px).toString(36), (Y - py).toString(36), Math.max(0, Math.min(35, Math.round((p == null ? 0.5 : p) * 35))).toString(36));
      px = X; py = Y;
    }
    return out.join(" ");
  };
  PR.inkUnpack = function (s) {
    const n = String(s || "").split(" ").map((v) => parseInt(v, 36)), out = [];
    let x = 0, y = 0;
    for (let i = 0; i + 2 < n.length && !isNaN(n[i]); i += 3) { x += n[i]; y += n[i + 1]; out.push([x, y, n[i + 2] / 35]); }
    return out;
  };
  /* 抽稀（Ramer–Douglas–Peucker，不遞迴）：離直線不到 eps 的點拿掉 */
  PR.inkSimplify = function (pts, eps) {
    if (pts.length < 3) return pts.slice();
    const keep = new Uint8Array(pts.length), stack = [[0, pts.length - 1]];
    keep[0] = keep[pts.length - 1] = 1;
    while (stack.length) {
      const [a, b] = stack.pop(), [ax, ay] = pts[a], dx = pts[b][0] - ax, dy = pts[b][1] - ay, L = Math.hypot(dx, dy);
      let far = -1, at = -1;
      for (let i = a + 1; i < b; i++) {
        const ex = pts[i][0] - ax, ey = pts[i][1] - ay, d = L ? Math.abs(ex * dy - ey * dx) / L : Math.hypot(ex, ey);
        if (d > far) { far = d; at = i; }
      }
      if (far > eps) { keep[at] = 1; stack.push([a, at], [at, b]); }
    }
    return pts.filter((_, i) => keep[i]);
  };
  const boxOf = (pts) => pts.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]);
  /* 停住不放時，這一筆像什麼：{t, p}（line／oval／rect／tri），都不像回 null。閉合的看「面積佔外框幾成」：圓約 .79、方約 1、三角約 .5 */
  PR.inkShape = function (pts) {
    if (pts.length < 6) return null;
    const a = pts[0], z = pts[pts.length - 1], [x0, y0, x1, y1] = boxOf(pts), diag = Math.hypot(x1 - x0, y1 - y0), gap = Math.hypot(z[0] - a[0], z[1] - a[1]);
    let len = 0, area = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (diag < 90) return null;
    if (gap > len * 0.9) {
      let [lx, ly] = [z[0], z[1]];
      if (Math.abs(ly - a[1]) < Math.abs(lx - a[0]) * 0.07) ly = a[1];  // 差一點點水平、垂直的，直接放正
      else if (Math.abs(lx - a[0]) < Math.abs(ly - a[1]) * 0.07) lx = a[0];
      return { t: "line", p: [[a[0], a[1]], [lx, ly]] };
    }
    if (gap > diag * 0.34) return null;
    for (let i = 0; i < pts.length; i++) { const [px, py] = pts[i], [qx, qy] = pts[(i + 1) % pts.length]; area += px * qy - qx * py; }
    const fill = Math.abs(area / 2) / Math.max(1, (x1 - x0) * (y1 - y0)), ring = PR.inkSimplify(pts.concat([a]), diag * 0.085), corners = ring.length - 1;
    if (fill > 0.86) return { t: "rect", p: [[x0, y0], [x1, y1]] };
    if (corners === 3 || (fill < 0.6 && corners <= 4)) {
      const tri = ring.slice(0, 3);
      if (tri.length === 3) return { t: "tri", p: tri.map(([x, y]) => [x, y]) };
    }
    return fill > 0.6 ? { t: "oval", p: [[x0, y0], [x1, y1]] } : null;
  };
  /* (x, y) 離這一筆有沒有在 r 以內 */
  PR.inkHit = function (pts, x, y, r) {
    if (pts.length === 1) return Math.hypot(pts[0][0] - x, pts[0][1] - y) <= r;
    for (let i = 1; i < pts.length; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy, t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
      if (Math.hypot(ax + dx * t - x, ay + dy * t - y) <= r) return true;
    }
    return false;
  };
  const cache = new Map();  // 一筆的字串 → 點（畫、選、擦都要用，別每次解一遍）
  const ptsOf = (s) => { let v = cache.get(s.p); if (!v) { v = PR.inkUnpack(s.p); if (cache.size > 4000) cache.clear(); cache.set(s.p, v); } return v; };
  /* 圖形的輪廓：選、擦的時候當成一串點 */
  const outline = (s) => {
    const p = ptsOf(s), [a, b] = p;
    if (s.t === "stamp") return [[a[0], a[1]]];
    if (!b) return p;
    if (s.t === "rect" || s.t === "tape") return [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]], [a[0], a[1]]];
    if (s.t === "tri") return p.concat([a]);
    if (s.t === "oval") { const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2, rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2; return Array.from({ length: 25 }, (_, i) => [cx + rx * Math.cos(i * Math.PI / 12), cy + ry * Math.sin(i * Math.PI / 12)]); }
    return p;
  };
  /* 幾筆合起來的外框（含筆的粗細），單位 U */
  PR.inkBox = function (list) {
    let b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of list) {
      const [x0, y0, x1, y1] = boxOf(outline(s)), r = s.w / 2;
      b = [Math.min(b[0], x0 - r), Math.min(b[1], y0 - r), Math.max(b[2], x1 + r), Math.max(b[3], y1 + r)];
    }
    return b;
  };

  /* ---------- 一筆怎麼畫 ---------- */
  /* 抽稀過的點之間補回平滑的曲線（向心 Catmull–Rom），筆觸才不會一折一折 */
  function dense(p) {
    if (p.length < 3) return p;
    const out = [p[0]];
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], d = p[i + 2] || c, L = Math.hypot(c[0] - b[0], c[1] - b[1]), n = Math.max(1, Math.min(24, Math.round(L / 26)));
      for (let k = 1; k <= n; k++) {
        const t = k / n, t2 = t * t, t3 = t2 * t, h = (i0) => 0.5 * (2 * b[i0] + (c[i0] - a[i0]) * t + (2 * a[i0] - 5 * b[i0] + 4 * c[i0] - d[i0]) * t2 + (3 * b[i0] - a[i0] - 3 * c[i0] + d[i0]) * t3);
        out.push([h(0), h(1), (b[2] == null ? 0.5 : b[2]) + ((c[2] == null ? 0.5 : c[2]) - (b[2] == null ? 0.5 : b[2])) * t]);
      }
    }
    return out;
  }
  const r1 = (v) => Math.round(v);
  function penD(pts, w) {
    if (!window.getStroke) return "";
    const o = window.getStroke(pts, { size: w * 1.7, thinning: 0.56, smoothing: 0.6, streamline: 0.12, simulatePressure: false, last: true });
    if (!o.length) return "";
    let d = "M" + r1(o[0][0]) + " " + r1(o[0][1]) + "Q";
    for (let i = 0; i < o.length; i++) { const a = o[i], b = o[(i + 1) % o.length]; d += r1(a[0]) + " " + r1(a[1]) + " " + r1((a[0] + b[0]) / 2) + " " + r1((a[1] + b[1]) / 2) + " "; }
    return d + "Z";
  }
  const lineD = (pts) => pts.map(([x, y], i) => (i ? "L" : "M") + r1(x) + " " + r1(y)).join("") + (pts.length === 1 ? "l1 0" : "");
  function shapeD(s) {
    const p = ptsOf(s), a = p[0], b = p[1] || a;
    if (s.t === "rect") { const x = Math.min(a[0], b[0]), y = Math.min(a[1], b[1]), w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]), r = Math.min(70, w / 4, h / 4); return "M" + r1(x + r) + " " + r1(y) + "h" + r1(w - 2 * r) + "q" + r1(r) + " 0 " + r1(r) + " " + r1(r) + "v" + r1(h - 2 * r) + "q0 " + r1(r) + " " + r1(-r) + " " + r1(r) + "h" + r1(2 * r - w) + "q" + r1(-r) + " 0 " + r1(-r) + " " + r1(-r) + "v" + r1(2 * r - h) + "q0 " + r1(-r) + " " + r1(r) + " " + r1(-r) + "Z"; }
    if (s.t === "oval") { const rx = Math.abs(b[0] - a[0]) / 2, ry = Math.abs(b[1] - a[1]) / 2, x = Math.min(a[0], b[0]), y = (a[1] + b[1]) / 2; return "M" + r1(x) + " " + r1(y) + "a" + r1(rx) + " " + r1(ry) + " 0 1 1 " + r1(rx * 2) + " 0a" + r1(rx) + " " + r1(ry) + " 0 1 1 " + r1(-rx * 2) + " 0Z"; }
    if (s.t === "tri") return lineD(p) + "Z";
    let d = "M" + r1(a[0]) + " " + r1(a[1]) + "L" + r1(b[0]) + " " + r1(b[1]);
    if (s.t === "arrow") {
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), h = Math.max(s.w * 3.2, Math.min(L * 0.32, s.w * 5 + 90)), g = Math.atan2(b[1] - a[1], b[0] - a[0]);
      for (const k of [2.62, -2.62]) d += "M" + r1(b[0]) + " " + r1(b[1]) + "L" + r1(b[0] + h * Math.cos(g + k)) + " " + r1(b[1] + h * Math.sin(g + k));
    }
    return d;
  }
  const STAR = "M12 1.8l3.1 6.4 7 .9-5.1 4.9 1.3 7L12 17.6 5.7 21l1.3-7L1.9 9.1l7-.9z", HEART = "M12 21.2C5.2 16.4 1.8 12.6 1.8 8.4 1.8 5.2 4.2 3 7 3c2 0 3.900 1 5 2.900C13.100 4 15 3 17 3c2.800 0 5.200 2.200 5.200 5.400 0 4.200-3.400 8-10.200 12.800z";
  const FLAG = "M4.500 22V3.200c3-1.600 6-1.200 8.500 0s5 1.400 7 .4v10.200c-2 1-4.500.800-7-.4s-5.500-1.600-7-.2V22z", BULB = "M12 1.600a7.300 7.300 0 0 0-4.300 13.200c.700.600 1.100 1.300 1.100 2.200v.300h6.400V17c0-.900.400-1.600 1.100-2.200A7.300 7.300 0 0 0 12 1.600zM9.300 19h5.400v1.200a2.700 2.700 0 0 1-5.400 0z";
  const FIRE = "M12.600 1.500c.6 3.600-1.300 5.300-2.900 7-1.600 1.800-3.900 3.800-3.900 7.300a6.300 6.300 0 0 0 12.600 0c0-2.500-1.100-4.400-2.200-5.900-.3 1.300-.9 2.100-1.900 2.600.4-4.300-.5-8.300-1.700-11z";
  const MARKS = { check: '<path d="M6.800 12.400l3.500 3.500 7-7.400"/>', cross: '<path d="M8 8l8 8M16 8l-8 8"/>', ask: '<path d="M9.100 9.300a3 3 0 1 1 4.500 2.700c-1 .6-1.600 1.200-1.600 2.300M12 17.300v.1"/>', bang: '<path d="M12 6.600v6.600M12 17.200v.1"/>' };
  const SOLID = { star: STAR, heart: HEART, flag: FLAG, bulb: BULB, fire: FIRE };
  PR.INK_STAMPS = [["star", PR.t ? PR.t("星星") : ""], ["check", PR.t ? PR.t("打勾") : ""], ["cross", PR.t ? PR.t("打叉") : ""], ["ask", PR.t ? PR.t("看不懂") : ""], ["bang", PR.t ? PR.t("注意") : ""], ["bulb", PR.t ? PR.t("想法") : ""],
    ["heart", PR.t ? PR.t("喜歡") : ""], ["fire", PR.t ? PR.t("重要") : ""], ["flag", PR.t ? PR.t("旗子") : ""], ["num", PR.t ? PR.t("編號：一直點就 1、2、3…") : ""], ["t:考", PR.t ? PR.t("會考") : ""], ["t:背", PR.t ? PR.t("要背") : ""]];  // i18n-ok 印章上的字
  /* 印章的內容：24×24 的一塊 */
  function glyph(k) {
    if (SOLID[k]) return '<path class="solid" d="' + SOLID[k] + '"/>';
    if (MARKS[k]) return '<circle class="solid" cx="12" cy="12" r="11"/><g class="cut">' + MARKS[k] + "</g>";
    const text = k.startsWith("num") ? k.slice(4) || "1" : k.slice(2), wide = [...text].length > 1 && !/^\d+$/.test(text);
    return k.startsWith("num") ? '<circle class="solid" cx="12" cy="12" r="11"/><text x="12" y="16.400" class="cut-t" font-size="13">' + PR.esc(text) + "</text>"
      : '<rect class="solid" x="' + (wide ? -6 : 0.5) + '" y="0.5" width="' + (wide ? 36 : 23) + '" height="23" rx="7.500"/><text x="12" y="17.300" class="cut-t" font-size="' + (wide ? 13 : 15) + '">' + PR.esc(text) + "</text>";
  }
  function strokeHtml(s, i) {
    const c = " c-" + (s.c || "ink"), at = i == null ? "" : ' data-i="' + i + '"';
    if (s.t === "stamp") { const [x, y] = ptsOf(s)[0] || [0, 0], k = s.w / 24; return '<g class="ik stamp' + c + '"' + at + ' transform="translate(' + r1(x - s.w / 2) + " " + r1(y - s.w / 2) + ") scale(" + k.toFixed(3) + ')">' + glyph(s.k || "star") + "</g>"; }
    if (s.t === "pen") return '<path class="ik pen' + c + '"' + at + ' d="' + penD(dense(ptsOf(s)), s.w) + '"/>';
    if (s.t === "mark") return '<path class="ik mark' + c + '"' + at + ' stroke-width="' + s.w + '" d="' + lineD(dense(ptsOf(s))) + '"/>';
    if (s.t === "tape") { const p = ptsOf(s), a = p[0], b = p[1] || a, w = Math.abs(b[0] - a[0]), h = Math.abs(b[1] - a[1]); return '<rect class="ik tape' + c + '"' + at + ' x="' + r1(Math.min(a[0], b[0])) + '" y="' + r1(Math.min(a[1], b[1])) + '" width="' + r1(w) + '" height="' + r1(h) + '" rx="' + r1(Math.min(60, w / 5, h / 5)) + '"/>'; }
    return '<path class="ik shape' + c + '"' + at + ' stroke-width="' + s.w + '" d="' + shapeD(s) + '"/>';
  }
  PR.inkSvg = (list) => (list || []).map((s, i) => strokeHtml(s, i)).join("");
  if (typeof document === "undefined" || !document.body || !PR.$ || !PR.$(".pv-scroll")) return;

  /* ---------- 哪一頁畫在哪 ---------- */
  const S = PR.state, KEY = "easyread-ink";
  const live = (id) => { const n = ((S.reader || {}).notes || {})[id]; return n && !n.deleted ? n : null; };
  const inPdf = () => !!(PR.pdfMain && PR.pdfMain());
  const extra = new Map();  // 放映時的那一張：元素 → 頁碼
  const surfaces = () => { const out = (inPdf() && PR.pageNodes ? PR.pageNodes() : []).map((e, i) => [e.node, i + 1]); extra.forEach((p, el) => out.push([el, p])); return out; };
  const ratio = (page, el) => { const p = (((S.paper || {}).meta || {}).pages || [])[page - 1]; return p && p.w && p.h ? p.h / p.w : el ? el.offsetHeight / Math.max(1, el.offsetWidth) : 1.4142; };
  const isInk = (n) => !!(n && n.ink && n.ui && n.ui.form === "ink");
  PR.isInk = isInk;
  let sel = null;

  function layer(el, page) {
    let svg = el.querySelector(":scope > .pv-ink");
    if (!svg) {
      svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.setAttribute("class", "pv-ink");
      svg.setAttribute("preserveAspectRatio", "none");
      el.append(svg);
    }
    svg.setAttribute("viewBox", "0 0 " + U + " " + r1(U * ratio(page, el)));
    return svg;
  }
  function render() {
    if (!S.reader || !S.paper) return;
    const by = {};
    for (const n of PR.myNotes()) if (isInk(n)) (by[n.page] = by[n.page] || []).push(n);
    for (const [el, page] of surfaces()) {
      const list = by[page] || [], svg = el.querySelector(":scope > .pv-ink");
      if (!list.length) { if (svg && !svg.querySelector(".live")) svg.remove(); continue; }
      const sig = page + "#" + list.map((n) => n.id + n.updated).join("|") + "#" + (sel || "");
      if (svg && svg.dataset.sig === sig) continue;
      const s = layer(el, page);
      s.dataset.sig = sig;
      PR.$$(":scope > :not(.live)", s).forEach((x) => x.remove());
      s.insertAdjacentHTML("afterbegin", list.map((n) => '<g data-note="' + PR.esc(n.id) + '"' + (n.id === sel ? ' class="on"' : "") + ">" + PR.inkSvg(n.ink) + "</g>").join(""));
    }
    if (sel && !live(sel)) deselect();
  }
  PR.renderInk = render;
  PR.inkMount = (el, page) => { extra.set(el, page); const s = el.querySelector(":scope > .pv-ink"); if (s) s.remove(); render(); };
  PR.inkUnmount = (el) => { extra.delete(el); };
  /* 筆記面板、卡片上的縮圖：那一塊頁面加上畫的東西 */
  PR.inkThumb = function (n) {
    const b = n.ui && n.ui.box;
    if (!b || !PR.clipHtml) return "";
    const pad = 0.018, k = ratio(n.page), r = [Math.max(0, b[0] - pad), Math.max(0, b[1] - pad / k), Math.min(1, b[2] + pad), Math.min(1, b[3] + pad / k)];
    return PR.clipHtml({ page: n.page, region: r }).replace('class="clip"', 'class="clip ink-thumb"').replace(/<\/div>$/, '<svg class="pv-ink" preserveAspectRatio="none" viewBox="' + [r[0] * U, r[1] * U * k, (r[2] - r[0]) * U, (r[3] - r[1]) * U * k].map(r1).join(" ") + '">' + PR.inkSvg(n.ink) + "</svg></div>");
  };

  /* ---------- 工具 ---------- */
  const COLORS = ["ink", "red", "blue", "green", "orange", "purple", "pink", "yellow"];
  const SIZE = { pen: [16, 28, 52], mark: [120, 190, 290], shape: [18, 32, 56], stamp: [260, 360, 520] };
  const SHAPES = ["line", "arrow", "rect", "oval", "tri", "tape"], SHAPE_ICON = { line: "line", arrow: "arrow2", rect: "box", oval: "circle", tri: "tri", tape: "blend" };  // tape：膠帶，蓋住一塊，背誦模式點一下掀開
  const st = Object.assign({ tool: "pen", pen: { c: "blue", w: 1 }, mark: { c: "yellow", w: 1 }, shape: { c: "red", w: 1, k: "rect" }, stamp: { c: "red", w: 1, k: "star" } }, PR.ls.get(KEY, null) || {});
  const keep = () => PR.ls.set(KEY, st);
  const cur = () => st[st.tool] || st.pen;
  const width = () => (SIZE[st.tool] || SIZE.pen)[cur().w == null ? 1 : cur().w];
  let on = false, sub = "", bar = null, draw = null, last = null, ring = null, at = null, numAt = null;

  function barHtml() {
    const b = (k, icon, title, active) => '<button data-ik="' + k + '" class="' + (active ? "on" : "") + '" title="' + PR.esc(title) + '">' + PR.icon(icon, "sm") + "</button>";
    const tool = st.tool, stampIcon = '<svg class="i sm ink-g c-' + st.stamp.c + '" viewBox="0 0 24 24">' + glyph(st.stamp.k === "num" ? "num:1" : st.stamp.k) + "</svg>";
    return (sub === "shape" ? '<div class="ib-sub">' + SHAPES.map((k) => '<button data-shape="' + k + '" class="' + (st.shape.k === k ? "on" : "") + '" title="' + PR.esc({ line: PR.t("直線"), arrow: PR.t("箭頭"), rect: PR.t("方框"), tape: PR.t("膠帶：蓋住一塊，背的時候點一下掀開"), oval: PR.t("圓"), tri: PR.t("三角形") }[k]) + '">' + PR.icon(SHAPE_ICON[k], "sm") + "</button>").join("") + "</div>"
      : sub === "stamp" ? '<div class="ib-sub stamps">' + PR.INK_STAMPS.map(([k, name]) => '<button data-stamp="' + PR.esc(k) + '" class="' + (st.stamp.k === k ? "on" : "") + '" title="' + PR.esc(name) + '"><svg class="i ink-g c-' + st.stamp.c + '" viewBox="0 0 24 24">' + glyph(k === "num" ? "num:1" : k) + "</svg></button>").join("") + "</div>" : "") +
      '<div class="ib-row"><div class="ib-tools">' + b("pen", "pen", PR.t("鋼筆（P）"), tool === "pen") + b("mark", "highlighter", PR.t("螢光筆（M）"), tool === "mark") + b("shape", SHAPE_ICON[st.shape.k] || "shapes", PR.t("圖形（S）；再按一次換一種"), tool === "shape") +
      '<button data-ik="stamp" class="' + (tool === "stamp" ? "on" : "") + '" title="' + PR.esc(PR.t("印章（T）；再按一次換一種")) + '">' + stampIcon + "</button>" + b("eraser", "eraser", PR.t("橡皮擦（E）：整筆擦掉"), tool === "eraser") + "</div><s></s>" +
      '<div class="ib-colors">' + COLORS.map((c, i) => '<button data-ink="' + c + '" class="c-' + c + (cur().c === c && tool !== "eraser" ? " on" : "") + '" title="' + PR.esc(PR.t("顏色（{n}）", { n: i + 1 })) + '"></button>').join("") + "</div><s></s>" +
      '<div class="ib-sizes">' + [0, 1, 2].map((i) => '<button data-w="' + i + '" class="' + ((cur().w == null ? 1 : cur().w) === i && tool !== "eraser" ? "on" : "") + '" title="' + PR.esc([PR.t("細"), PR.t("中"), PR.t("粗")][i]) + '"><i></i></button>').join("") + "</div><s></s>" +
      b("undo", "undo2", PR.t("復原（⌘Z）")) + b("redo", "redo2", PR.t("重做（⌘⇧Z）")) + '<button data-ik="done" class="ib-done" title="' + PR.esc(PR.t("畫好了（Esc）")) + '">' + PR.icon("check", "sm") + "</button></div>";
  }
  function paintBar() {
    if (!bar) return;
    bar.innerHTML = barHtml();
    const t = bar.querySelector(".ib-tools > .on"), k = bar.querySelector(".ib-tools");
    if (t && k) k.style.setProperty("--kx", t.offsetLeft + "px");
  }
  PR.inkMode = () => on;
  PR.toggleInk = function (want, opts) {
    const next = want != null ? !!want : !on;
    if (next === on || (next && !surfaces().length)) return;
    on = next; sub = "";
    if (on && st.tool === "eraser") st.tool = "pen";  // 上次停在橡皮擦：重新拿起來是要畫，不是要擦
    document.body.classList.toggle("ink-mode", on);
    PR.$$('[data-fab="ink"]').forEach((b) => b.classList.toggle("on", on));
    if (on) {
      if (PR.toggleRegion) PR.toggleRegion(false);
      if (PR.toggleTextMode) PR.toggleTextMode(false);
      if (PR.closeSticky) PR.closeSticky();
      deselect();
      getSelection().removeAllRanges();
      const host = (opts && opts.host) || PR.$(".ps-stage") || PR.$("#pageview");
      bar = PR.el("div", { class: "ink-bar", role: "toolbar", "aria-label": PR.t("畫筆") });
      host.append(bar);
      paintBar();
      requestAnimationFrame(() => bar && bar.classList.add("open"));
      if (!ring) { ring = PR.el("i", { class: "ink-cur" }); document.body.append(ring); }
      if (at) moveRing(at);
    } else {
      cancelDraw();
      const b = bar;
      bar = null;
      if (b) { b.classList.remove("open"); setTimeout(() => b.remove(), 260); }
      if (ring) ring.classList.remove("on");
      last = null;
    }
    PR.emit("ink-mode", on);
  };
  function pick(tool) {
    if (st.tool === tool && (tool === "shape" || tool === "stamp")) sub = sub === tool ? "" : tool;
    else sub = "";
    st.tool = tool;
    keep(); paintBar();
    if (at) moveRing(at);
  }
  const hostAt = (x, y) => { const e = document.elementFromPoint(x, y), h = e && e.closest(".pv-page, .ps-page"); return h && !e.closest(".fl, .pc, .pv-sticky, .ink-bar, .ink-pop, button") ? h : null; };
  function moveRing(e) {
    if (!ring || !on) return;
    const h = draw ? draw.el : hostAt(e.clientX, e.clientY);
    ring.classList.toggle("on", !!h);
    if (!h) return;
    const k = h.getBoundingClientRect().width / U, d = Math.max(5, st.tool === "eraser" ? 26 : st.tool === "stamp" ? width() * k : width() * k * (st.tool === "pen" ? 1.25 : 1));
    ring.className = "ink-cur on c-" + (st.tool === "eraser" ? "gray er" : cur().c) + (st.tool === "stamp" ? " st" : "");
    ring.style.width = ring.style.height = d + "px";
    ring.style.transform = "translate(" + (e.clientX - d / 2) + "px," + (e.clientY - d / 2) + "px)";
  }

  /* ---------- 畫 ---------- */
  const toU = (el, e) => { const r = el.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * U, (e.clientY - r.top) / r.width * U]; };
  function cancelDraw() {
    if (!draw) return;
    clearTimeout(draw.hold);
    if (draw.node) draw.node.remove();
    PR.$$(".pv-ink .gone").forEach((x) => x.classList.remove("gone"));
    draw = null;
  }
  function begin(e, el) {
    const page = +el.dataset.n, p = toU(el, e), tool = st.tool;
    if (tool === "stamp") return stamp(el, page, p);
    draw = { el, page, tool, pts: [[p[0], p[1], 0.5]], pen: e.pointerType === "pen", t: performance.now(), v: 0.5, x: e.clientX, y: e.clientY, shift: e.shiftKey, gone: new Map() };
    if (tool === "eraser") { wipe(e); return; }
    const svg = layer(el, page);
    draw.node = document.createElementNS("http://www.w3.org/2000/svg", "path");
    draw.node.setAttribute("class", "live ik " + (tool === "shape" ? "shape" : tool) + " c-" + cur().c);
    if (tool !== "pen") draw.node.setAttribute("stroke-width", width());
    svg.append(draw.node);
    paintDraw();
  }
  function paintDraw() {
    if (!draw || !draw.node) return;
    draw.raf = 0;
    const s = draw.shape || (draw.tool === "shape" ? { t: st.shape.k, w: width(), pts: shapePts() } : null);
    draw.node.setAttribute("d", s ? shapeD({ t: s.t, w: width(), p: PR.inkPack(s.pts || s.p) }) : draw.tool === "pen" ? penD(draw.pts, width()) : lineD(draw.pts));
    if (draw.shape && draw.tool === "pen") { draw.node.setAttribute("class", "live ik shape snap c-" + cur().c); draw.node.setAttribute("stroke-width", Math.round(width() * 1.15)); }
  }
  /* 圖形工具拖出來的：按著 ⇧ 就是正方形、正圓、45 度的線 */
  function shapePts() {
    const a = draw.pts[0], b = draw.pts[draw.pts.length - 1].slice();
    if (draw.shift) {
      const dx = b[0] - a[0], dy = b[1] - a[1];
      if (st.shape.k === "line" || st.shape.k === "arrow") { const g = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4), L = Math.hypot(dx, dy); b[0] = a[0] + L * Math.cos(g); b[1] = a[1] + L * Math.sin(g); }
      else { const m = Math.max(Math.abs(dx), Math.abs(dy)); b[0] = a[0] + Math.sign(dx || 1) * m; b[1] = a[1] + Math.sign(dy || 1) * m; }
    }
    if (st.shape.k === "tri") return [[(a[0] + b[0]) / 2, a[1]], [b[0], b[1]], [a[0], b[1]]];
    return [[a[0], a[1]], [b[0], b[1]]];
  }
  function move(e) {
    if (!draw) return;
    if (draw.tool === "eraser") return wipe(e);
    draw.shift = e.shiftKey;
    const list = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
    for (const ev of list.length ? list : [e]) {
      const p = toU(draw.el, ev), q = draw.pts[draw.pts.length - 1], d = Math.hypot(p[0] - q[0], p[1] - q[1]);
      if (d < 5) continue;
      const now = ev.timeStamp || performance.now(), dt = Math.max(1, now - draw.t), want = draw.pen ? ev.pressure : Math.max(0.16, 0.78 - d / dt / 42);  // 滑鼠：畫得快就細一點
      draw.v += (want - draw.v) * (draw.pen ? 0.6 : 0.18);
      draw.t = now;
      draw.pts.push([p[0], p[1], draw.v]);
    }
    if (Math.hypot(e.clientX - draw.x, e.clientY - draw.y) > 3) {
      draw.x = e.clientX; draw.y = e.clientY;
      clearTimeout(draw.hold);
      if (draw.shape) { draw.shape = null; draw.node.setAttribute("class", "live ik pen c-" + cur().c); draw.node.removeAttribute("stroke-width"); }
      if (draw.tool === "pen") draw.hold = setTimeout(snap, 480);
    }
    if (!draw.raf) draw.raf = requestAnimationFrame(paintDraw);
  }
  function snap() {  // 停住不放：認得出形狀就換成正的
    if (!draw || draw.tool !== "pen") return;
    const s = PR.inkShape(draw.pts);
    if (!s) return;
    draw.shape = s;
    paintDraw();
  }
  function end() {
    if (!draw) return;
    const d = draw;
    clearTimeout(d.hold);
    if (d.raf) cancelAnimationFrame(d.raf);
    if (d.tool === "eraser") { draw = null; return erased(d); }
    const w = width(), c = cur().c;
    let s = null;
    if (d.shape) s = { t: d.shape.t, c, w: Math.round(w * 1.15), p: PR.inkPack(d.shape.p) };
    else if (d.tool === "shape") { const p = shapePts(); if (Math.hypot(d.pts[d.pts.length - 1][0] - d.pts[0][0], d.pts[d.pts.length - 1][1] - d.pts[0][1]) > 60) s = { t: st.shape.k, c, w, p: PR.inkPack(p) }; }
    else s = { t: d.tool, c, w, p: PR.inkPack(PR.inkSimplify(d.pts, d.tool === "pen" ? 5 : 9)) };
    draw = null;
    if (d.node) d.node.remove();
    if (s) add(d.page, s, d.el);
  }
  const gap = (a, b) => Math.max(0, a[0] - b[2], b[0] - a[2], a[1] - b[3], b[1] - a[3]);
  function add(page, s, el) {
    const k = ratio(page, el), b = PR.inkBox([s]), old = last && last.page === page && Date.now() - last.t < 15000 ? live(last.id) : null;
    const near = isInk(old) && old.ink.some((o) => gap(PR.inkBox([o]), b) < 380) ? old : null;  // 接著畫、離其中一筆很近：同一張圖。看的是一筆一筆，不是整張的外框，不然越畫越大會把整頁吃進來
    save(near || { id: PR.uid("n"), side: "pdf", page, kind: "note", color: COLORS.indexOf(s.c) > 1 ? s.c : "gray", body: "", created: PR.nowIso(), ink: [], ui: { form: "ink" } }, (near ? near.ink : []).concat(s), k);
  }
  function save(n, ink, k) {
    const b = PR.inkBox(ink), f = (v) => +Math.max(0, Math.min(1, v)).toFixed(4), h = U * (k || ratio(n.page)), box = [f(b[0] / U), f(b[1] / h), f(b[2] / U), f(b[3] / h)];
    // 沒寫字的手繪存成「畫線」那一種：另一台還是舊版（tw.16 以前）的話，點開一則沒有字的筆記再離開會把它刪掉，畫線不會
    const kind = n.kind === "question" ? n.kind : (n.body || "").trim() ? "note" : "highlight";
    const next = Object.assign({}, n, { kind, ink, at: [box[0], box[1]], ui: Object.assign({}, n.ui, { form: "ink", box }) });
    if (!next.anchor && PR.blockAt) { const a = PR.blockAt((box[0] + box[2]) / 2, (box[1] + box[3]) / 2, n.page); if (a) next.anchor = a; }
    last = { id: n.id, page: n.page, t: Date.now() };
    PR.saveNote(next);
    render();
    if (PR.notesPanelOpen && PR.notesPanelOpen()) PR.renderNotesPanel();
    return next;
  }
  function stamp(el, page, p) {
    let k = st.stamp.k;
    if (k === "num") {  // 編號：同一頁接著數，換頁從 1 開始
      const used = PR.myNotes().filter((n) => isInk(n) && n.page === page).flatMap((n) => n.ink).filter((s) => s.t === "stamp" && /^num:/.test(s.k)).map((s) => +s.k.slice(4));
      k = "num:" + (Math.max(0, ...used) + 1);
    }
    const s = { t: "stamp", k, c: st.stamp.c, w: width(), p: PR.inkPack([[p[0], p[1], 0]]) };
    add(page, s, el);
    const g = PR.$$('.pv-ink g[data-note="' + last.id + '"] > .stamp', el).pop();
    if (g) g.classList.add("pop");
  }

  /* ---------- 橡皮擦：碰到的那一筆整筆拿掉（放開才真的存） ---------- */
  function wipe(e) {
    const [x, y] = toU(draw.el, e), r = 130;
    for (const n of PR.myNotes()) {
      if (!isInk(n) || n.page !== draw.page) continue;
      n.ink.forEach((s, i) => {
        const set = draw.gone.get(n.id) || new Set();
        if (set.has(i) || !PR.inkHit(outline(s), x, y, r * 0.6 + s.w / 2)) return;
        set.add(i); draw.gone.set(n.id, set);
        PR.$$('.pv-ink g[data-note="' + n.id + '"] > [data-i="' + i + '"]').forEach((g) => g.classList.add("gone"));
      });
    }
  }
  /* 畫的全擦掉了，但旁邊寫過字：字留下來，變成那個位置的一般標籤 */
  function keepText(n) {
    const ui = Object.assign({}, n.ui), t = Object.assign({}, n, { ui, kind: n.kind === "highlight" ? "note" : n.kind });
    delete ui.form; delete ui.box; delete t.ink;
    PR.saveNote(t);
    PR.renderFlags && PR.renderFlags();
  }
  function erased(d) {
    d.gone.forEach((set, id) => {
      const n = live(id), ink = n && n.ink.filter((_, i) => !set.has(i));
      if (!n) return;
      if (ink.length) save(n, ink); else if ((n.body || "").trim() || PR.repliesTo(id).length) keepText(n); else PR.commit({ op: "note_del", id });
    });
    render();
    if (PR.notesPanelOpen && PR.notesPanelOpen()) PR.renderNotesPanel();
  }

  document.addEventListener("pointerdown", (e) => {
    if (!on || e.button !== 0 || !e.target.closest) return;
    if (e.target.closest(".ink-bar, .pv-head, .topbar, .side-panel:not(#pageview), .menu, .popover, .fl, .pc, .pt, .pv-sticky, .ps-bar, .pv-ai, #noterail")) return;
    const el = e.target.closest(".pv-page, .ps-page");
    if (!el) return;
    e.preventDefault(); e.stopPropagation();
    if (sub) { sub = ""; paintBar(); }
    begin(e, el);
  }, true);
  window.addEventListener("pointermove", (e) => { at = e; if (draw) move(e); if (on) moveRing(e); }, true);
  window.addEventListener("pointerup", () => end(), true);
  window.addEventListener("pointercancel", () => cancelDraw(), true);
  ["mousedown", "click", "dblclick", "selectstart"].forEach((ev) => document.addEventListener(ev, (e) => { if (on && e.target.closest && e.target.closest(".pv-page, .ps-page") && !e.target.closest(".fl, .pc, .pt, .pv-sticky, button, a")) { e.preventDefault(); e.stopPropagation(); } }, true));

  document.addEventListener("click", (e) => {
    const b = bar && e.target.closest && e.target.closest(".ink-bar button");
    if (!b) return;
    e.stopPropagation();
    const d = b.dataset;
    if (d.ink) { if (st.tool === "eraser") st.tool = "pen"; cur().c = d.ink; keep(); return paintBar(); }
    if (d.w) { if (st.tool === "eraser") return; cur().w = +d.w; keep(); return paintBar(); }
    if (d.shape) { st.shape.k = d.shape; sub = ""; keep(); return paintBar(); }
    if (d.stamp) { st.stamp.k = d.stamp; sub = ""; keep(); return paintBar(); }
    if (d.ik === "undo") return PR.undo && PR.undo();
    if (d.ik === "redo") return PR.redo && PR.redo();
    if (d.ik === "done") return PR.toggleInk(false);
    pick(d.ik);
  }, true);

  /* ---------- 鍵盤：D 開關（按住＝只畫這一下）；畫的時候 P M S T E 換工具、1–8 換顏色 ---------- */
  const typing = (e) => e.target.closest && e.target.closest("textarea, input, select, [contenteditable]");
  let held = 0;
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || typing(e)) return;
    const k = e.key.toLowerCase();
    if (!on) {
      if (!e.repeat && PR.keyAction && PR.keyAction(k) === "ink" && surfaces().length) { e.preventDefault(); e.stopImmediatePropagation(); held = performance.now(); PR.toggleInk(true); }
      else if (sel && (e.key === "Delete" || e.key === "Backspace")) { e.preventDefault(); e.stopImmediatePropagation(); const id = sel; deselect(); remove(id); }
      else if (sel && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); deselect(); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); if (sub) { sub = ""; return paintBar(); } return PR.toggleInk(false); }
    const tool = { p: "pen", m: "mark", s: "shape", t: "stamp", e: "eraser" }[k];
    if (tool) { e.preventDefault(); e.stopImmediatePropagation(); return e.repeat ? null : pick(tool); }
    if (/^[1-8]$/.test(k)) { e.preventDefault(); e.stopImmediatePropagation(); if (st.tool === "eraser") st.tool = "pen"; cur().c = COLORS[+k - 1]; keep(); return paintBar(); }
    if (PR.keyAction && PR.keyAction(k) === "ink") { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat && !held) PR.toggleInk(false); }
  }, true);
  document.addEventListener("keyup", (e) => {
    if (!held || !(PR.keyAction && PR.keyAction(e.key.toLowerCase()) === "ink")) return;
    const long = performance.now() - held > 320;
    held = 0;
    if (!long) return;
    if (draw) end();
    PR.toggleInk(false);
  }, true);

  /* ---------- 不在畫的時候：點一下整張選起來 ---------- */
  let pop = null;
  function deselect() {
    if (!sel) return;
    sel = null;
    if (pop) { pop.remove(); pop = null; }
    render();
  }
  function select(id, el) {
    const n = live(id);
    if (!n) return;
    sel = id;
    render();
    if (pop) pop.remove();
    const [x0, y0, x1] = n.ui.box, act = (a, icon, title) => '<button data-ip="' + a + '" title="' + PR.esc(title) + '">' + PR.icon(icon, "sm") + "</button>";
    pop = PR.el("div", { class: "ink-pop" + (y0 < 0.09 ? " low" : "") }, act("note", "note", PR.t("寫一句話（變成頁邊的標籤）")) + (PR.canChat && PR.canChat() && PR.feature("chat") ? act("ask", "sparkle", PR.t("問 AI：我圈的這一塊")) : "") + act("draw", "pen", PR.t("接著畫")) + act("del", "trash", PR.t("删除")));
    Object.assign(pop.style, { left: Math.max(4, Math.min(82, (x0 + x1) * 50)) + "%", top: (y0 < 0.09 ? n.ui.box[3] : y0) * 100 + "%" });
    el.append(pop);
  }
  const remove = (id) => { PR.commit({ op: "note_del", id }); render(); if (PR.notesPanelOpen && PR.notesPanelOpen()) PR.renderNotesPanel(); PR.toast(PR.t("已刪除這張手繪"), { label: PR.t("撤销"), fn: () => PR.undo && PR.undo() }, 3200); };
  /* 一條線只有兩三個像素寬，要剛好點中太難：旁邊 9 px 以內也算點到它。只看「點一下」和「已經選起來的再拖」——
     沒選起來就從線旁邊拖，是在選底下的字，不能擋。膠帶有自己的點法（背誦），放映時點一下是下一頁，都不算 */
  function near(e) {
    const el = e.target.closest && e.target.closest(".pv-page");
    if (!el || e.target.closest("a, button, input, textarea, [contenteditable], .pv-mark, .fl, .pc, .pt, .pv-sticky, .ink-pop")) return null;
    const page = +el.dataset.n, [x, y] = toU(el, e), r = 9 / el.getBoundingClientRect().width * U;
    const n = PR.myNotes().find((n) => isInk(n) && n.page === page && n.ink.some((s) => s.t !== "tape" && PR.inkHit(outline(s), x, y, r + s.w / 2)));
    return n ? { id: n.id, el, g: PR.$('.pv-ink g[data-note="' + n.id + '"]', el) } : null;
  }
  document.addEventListener("click", (e) => {
    if (on || pop || e.button !== 0 || e.detail > 1 || String(getSelection()) || !e.target.closest || e.target.closest(".pv-ink g")) return;
    const hit = near(e);
    if (hit) { e.stopPropagation(); select(hit.id, hit.el); }
  }, true);
  document.addEventListener("pointerdown", (e) => {
    if (on || e.button !== 0 || !e.target.closest) return;
    if (e.target.closest(".ink-pop, #ctxmenu, #tip")) return;
    let g = e.target.closest(".pv-ink g[data-note]");
    if (!g && sel) { const hit = near(e); if (hit && hit.id === sel) g = hit.g; }
    const el = g && g.closest(".pv-page, .ps-page");
    if (!g || !el || g.closest(".ink-thumb")) { deselect(); return; }
    e.preventDefault(); e.stopPropagation();
    const id = g.dataset.note, n = live(id), x0 = e.clientX, y0 = e.clientY, w = el.getBoundingClientRect().width;
    let moved = false;
    select(id, el);
    const mv = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;
      if (pop) pop.style.visibility = "hidden";
      const t = PR.$('.pv-ink g[data-note="' + id + '"]', el);
      if (t) t.setAttribute("transform", "translate(" + dx / w * U + " " + dy / w * U + ")");
      el.classList.add("ink-moving");
    };
    const up = (ev) => {
      window.removeEventListener("pointermove", mv, true); window.removeEventListener("pointerup", up, true);
      el.classList.remove("ink-moving");
      if (!moved || !n) return;
      const dx = (ev.clientX - x0) / w * U, dy = (ev.clientY - y0) / w * U;
      save(n, n.ink.map((s) => Object.assign({}, s, { p: PR.inkPack(ptsOf(s).map(([x, y, p]) => [x + dx, y + dy, p])) })));
      select(id, el);
    };
    window.addEventListener("pointermove", mv, true); window.addEventListener("pointerup", up, true);
  }, true);
  document.addEventListener("click", (e) => {
    const b = pop && e.target.closest && e.target.closest(".ink-pop button");
    if (!b) return;
    e.stopPropagation();
    const id = sel, n = live(id), a = b.dataset.ip;
    deselect();
    if (!n) return;
    if (a === "del") return remove(id);
    if (a === "draw") { last = { id, page: n.page, t: Date.now() }; return PR.toggleInk(true); }
    if (a === "note") return PR.openSticky && PR.openSticky(id, { edit: true });
    if (a === "ask") { const x = n.ui.box, p = 0.012; PR.startNote({ side: "pdf", page: n.page, region: [Math.max(0, x[0] - p), Math.max(0, x[1] - p), Math.min(1, x[2] + p), Math.min(1, x[3] + p)].map((v) => +v.toFixed(4)), kind: "question", anchor: n.anchor || null }); }
  }, true);
  document.addEventListener("contextmenu", (e) => {
    const g = e.target.closest && e.target.closest(".pv-ink g[data-note]");
    if (!g || g.closest(".ink-thumb") || !PR.noteMenu) return;
    e.preventDefault(); e.stopPropagation();
    PR.noteMenu(g.dataset.note, { x: e.clientX, y: e.clientY });
  }, true);

  /* 早一點的版本把沒寫字的手繪存成一般筆記：打開這份文件時補成「畫線」那一種（為什麼見 save） */
  PR.on("pages-built", () => { for (const n of PR.myNotes()) if (isInk(n) && n.kind === "note" && !(n.body || "").trim() && PR.editingNote !== n.id) PR.saveNote(Object.assign({}, n, { kind: "highlight" }), { ui: true }); });
  ["pages-built", "remote", "flags", "undo"].forEach((ev) => PR.on(ev, render));
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR);
