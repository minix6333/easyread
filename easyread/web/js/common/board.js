/* 白板：筆記裡的一塊畫布（區塊選單「白板」），也用來在貼進來的圖上面畫（note-image.js）。
   工具：選取、筆、螢光筆、橡皮擦、方框、圓、菱形、線、箭頭（可以黏在圖形上，圖形搬走線會跟著）、字、便利貼、圖片；
   兩指捲動移動、⌘ 滾輪或捏合縮放；搬的時候會對齊旁邊的東西；圖形上點兩下就能寫字。
   存成一張 SVG（clips/…svg，內容的 JSON 放在 <desc> 裡），所以在筆記裡它就是一張圖：可以改大小、和別的圖並排；點兩下回來繼續畫。
   PR.openBoard({ src, bg, title, upload(file)→src, onDone(src), onSave(data, toBlob) })：src 是之前存的 SVG；bg 是要在上面畫的圖（這時存成 PNG）。
   純函式（tests/test_board.cjs）：PR.board.svg(data)、PR.board.read(svg 文字)、PR.board.box(el)、PR.board.ends(el, map)、PR.board.snap(…)。 */
(function (PR) {
  "use strict";
  const B = (PR.board = {});
  const HUE = { ink: ["#23252b", "#eceef4"], gray: ["#80868f", "#9aa0aa"], red: ["#d9483f", "#f0776e"], orange: ["#db7f22", "#f2a251"], yellow: ["#c99b12", "#e8c653"], green: ["#3f9b58", "#74c88a"], teal: ["#1d958d", "#58c9bf"], blue: ["#3b7ddd", "#7db0fb"], purple: ["#7d5cd6", "#ab96f6"], pink: ["#d0508f", "#f08abb"] };
  const PAPER = { white: "#ffffff", dark: "#17181c" };
  const FONT = '"Geist","IBM Plex Sans TC","PingFang TC","Microsoft JhengHei",system-ui,sans-serif';
  const hue = (c, dark) => (HUE[c] || HUE.ink)[dark ? 1 : 0];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const r1 = (v) => Math.round(v * 10) / 10;
  /* 一個東西佔的範圍 */
  B.box = function (e) {
    if (e.t === "pen") { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const p of e.p) { a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]); } return { x: a, y: b, w: c - a, h: d - b }; }
    if (e.t === "line" || e.t === "arrow") return { x: Math.min(e.x, e.x2), y: Math.min(e.y, e.y2), w: Math.abs(e.x2 - e.x), h: Math.abs(e.y2 - e.y) };
    return { x: e.x, y: e.y, w: e.w, h: e.h };
  };
  /* 箭頭、線黏在圖形上：兩頭算到圖形的邊上 */
  const edge = (s, tx, ty) => {
    const b = B.box(s), cx = b.x + b.w / 2, cy = b.y + b.h / 2, dx = tx - cx, dy = ty - cy;
    if (!dx && !dy) return [cx, cy];
    const g = 5, hw = b.w / 2 + g, hh = b.h / 2 + g;
    const k = s.t === "oval" ? 1 / Math.sqrt((dx / hw) ** 2 + (dy / hh) ** 2) : s.t === "diamond" ? 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh) : Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
    return [cx + dx * k, cy + dy * k];
  };
  B.ends = function (e, map) {
    const A = e.a && map[e.a], Z = e.b && map[e.b], mid = (s) => { const b = B.box(s); return [b.x + b.w / 2, b.y + b.h / 2]; };
    let p = [e.x, e.y], q = [e.x2, e.y2];
    const pt = A ? mid(A) : p, qt = Z ? mid(Z) : q;
    if (A) p = edge(A, qt[0], qt[1]);
    if (Z) q = edge(Z, pt[0], pt[1]);
    return [p[0], p[1], q[0], q[1]].map(r1);
  };
  const path = (p) => { if (p.length < 2) return "M" + p[0][0] + "," + p[0][1] + "l0.01,0"; let d = "M" + p[0][0] + "," + p[0][1]; for (let i = 1; i < p.length - 1; i++) d += "Q" + p[i][0] + "," + p[i][1] + " " + r1((p[i][0] + p[i + 1][0]) / 2) + "," + r1((p[i][1] + p[i + 1][1]) / 2); const l = p[p.length - 1]; return d + "L" + l[0] + "," + l[1]; };
  let mctx = null;
  const measure = (s, size) => { if (typeof document === "undefined") return Array.from(s).reduce((n, c) => n + (c.charCodeAt(0) > 255 ? size : size * 0.55), 0); if (!mctx) mctx = document.createElement("canvas").getContext("2d"); mctx.font = "500 " + size + "px " + FONT; return mctx.measureText(s).width; };
  /* 斷行：英文照單字、中文照字 */
  B.wrap = function (txt, size, w) {
    const out = [];
    for (const line of String(txt || "").split("\n")) {
      if (!w) { out.push(line); continue; }
      let cur = "";
      for (const tk of line.match(/[A-Za-z0-9_'’.,:;!?()\-/%]+|\s+|[^\s]/g) || [""]) { if (cur && measure(cur + tk, size) > w) { out.push(cur.trimEnd()); cur = tk.trim() ? tk : ""; } else cur += tk; }
      out.push(cur);
    }
    return out;
  };
  const txt = (e, x, y, w, h, size, color, mid) => { const ls = B.wrap(e.txt, size, w), lh = size * 1.35, y0 = mid ? y + h / 2 - ls.length * lh / 2 + size * 1.02 : y + size * 1.02; return e.txt ? '<text font-family=\'' + FONT + "' font-size=\"" + size + '" font-weight="500" fill="' + color + '"' + (mid ? ' text-anchor="middle"' : "") + ">" + ls.map((l, i) => '<tspan x="' + r1(mid ? x + w / 2 : x) + '" y="' + r1(y0 + i * lh) + '">' + esc(l) + "</tspan>").join("") + "</text>" : ""; };
  /* 一個東西 → SVG */
  B.draw = function (e, dark, map) {
    const c = hue(e.c, dark), sw = e.sw || 2.5, fill = e.f === "solid" ? c : e.f === "soft" ? c : "none", fo = e.f === "soft" ? ' fill-opacity=".16"' : "", st = ' stroke="' + c + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"' + (e.dash ? ' stroke-dasharray="' + sw * 3 + " " + sw * 2.6 + '"' : ""), on = e.f === "solid" ? (dark ? "#14151a" : "#fff") : hue("ink", dark);
    switch (e.t) {
      case "pen": return '<path fill="none" d="' + path(e.p) + '"' + st + (e.hl ? ' stroke-opacity=".34"' : "") + "/>";
      case "rect": return '<rect x="' + e.x + '" y="' + e.y + '" width="' + e.w + '" height="' + e.h + '" rx="' + Math.min(12, e.w / 4, e.h / 4) + '" fill="' + fill + '"' + fo + st + "/>" + txt(e, e.x + 10, e.y, e.w - 20, e.h, e.s || 17, on, true);
      case "oval": return '<ellipse cx="' + (e.x + e.w / 2) + '" cy="' + (e.y + e.h / 2) + '" rx="' + e.w / 2 + '" ry="' + e.h / 2 + '" fill="' + fill + '"' + fo + st + "/>" + txt(e, e.x + e.w * 0.15, e.y, e.w * 0.7, e.h, e.s || 17, on, true);
      case "diamond": return '<path d="M' + (e.x + e.w / 2) + "," + e.y + "L" + (e.x + e.w) + "," + (e.y + e.h / 2) + "L" + (e.x + e.w / 2) + "," + (e.y + e.h) + "L" + e.x + "," + (e.y + e.h / 2) + 'Z" fill="' + fill + '"' + fo + st + "/>" + txt(e, e.x + e.w * 0.22, e.y, e.w * 0.56, e.h, e.s || 17, on, true);
      case "line": case "arrow": {
        const [x, y, x2, y2] = B.ends(e, map || {}), a = Math.atan2(y2 - y, x2 - x), k = 7 + sw * 2.2;
        const head = e.t === "arrow" ? '<path fill="none" d="M' + r1(x2 - k * Math.cos(a - 0.48)) + "," + r1(y2 - k * Math.sin(a - 0.48)) + "L" + x2 + "," + y2 + "L" + r1(x2 - k * Math.cos(a + 0.48)) + "," + r1(y2 - k * Math.sin(a + 0.48)) + '" stroke="' + c + '" stroke-width="' + sw + '" stroke-linecap="round" stroke-linejoin="round"/>' : "";
        const lb = e.txt ? (() => { const w = measure(e.txt, 14) + 12, mx = (x + x2) / 2, my = (y + y2) / 2; return '<rect x="' + r1(mx - w / 2) + '" y="' + r1(my - 11) + '" width="' + r1(w) + '" height="22" rx="6" fill="' + PAPER[dark ? "dark" : "white"] + '"/><text font-family=\'' + FONT + "' font-size=\"14\" font-weight=\"500\" text-anchor=\"middle\" fill=\"" + hue("ink", dark) + '" x="' + r1(mx) + '" y="' + r1(my + 5) + '">' + esc(e.txt) + "</text>"; })() : "";
        return '<path fill="none" d="M' + x + "," + y + "L" + x2 + "," + y2 + '"' + st + "/>" + head + lb;
      }
      case "text": return txt(e, e.x, e.y, e.w, e.h, e.s || 20, c, false);
      case "note": return '<rect x="' + e.x + '" y="' + e.y + '" width="' + e.w + '" height="' + e.h + '" rx="7" fill="' + c + '" fill-opacity="' + (dark ? 0.26 : 0.2) + '"/><rect x="' + e.x + '" y="' + e.y + '" width="' + e.w + '" height="5" rx="2.5" fill="' + c + '"/>' + txt(e, e.x + 13, e.y + 16, e.w - 26, e.h, e.s || 16, hue("ink", dark), false);
      case "img": return '<image x="' + e.x + '" y="' + e.y + '" width="' + e.w + '" height="' + e.h + '" href="' + esc(e.href) + '" preserveAspectRatio="none"/>';
    }
    return "";
  };
  const mapOf = (els) => Object.fromEntries(els.map((e) => [e.id, e]));
  B.bounds = function (els) { const m = mapOf(els); let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const e of els) { let q = B.box(e); if (e.t === "arrow" || e.t === "line") { const z = B.ends(e, m); q = { x: Math.min(z[0], z[2]), y: Math.min(z[1], z[3]), w: Math.abs(z[2] - z[0]), h: Math.abs(z[3] - z[1]) }; } const p = (e.sw || 2.5) / 2; a = Math.min(a, q.x - p); b = Math.min(b, q.y - p); c = Math.max(c, q.x + q.w + p); d = Math.max(d, q.y + q.h + p); } return a === Infinity ? { x: 0, y: 0, w: 640, h: 360 } : { x: a, y: b, w: c - a, h: d - b }; };
  /* 整張 → 可以存的 SVG（內容放在 desc 裡，之後讀得回來） */
  B.svg = function (d) {
    const dark = d.paper === "dark", b = B.bounds(d.els), pad = 26, m = mapOf(d.els), x = r1(b.x - pad), y = r1(b.y - pad), w = r1(b.w + pad * 2), h = r1(b.h + pad * 2);
    return '<svg xmlns="http://www.w3.org/2000/svg" data-foli-board="1" width="' + w + '" height="' + h + '" viewBox="' + [x, y, w, h].join(" ") + '"><desc>' + esc(JSON.stringify({ v: 1, paper: d.paper, els: d.els })) + '</desc><rect x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="14" fill="' + PAPER[dark ? "dark" : "white"] + '"/>' + d.els.map((e) => "<g>" + B.draw(e, dark, m) + "</g>").join("") + "</svg>";
  };
  B.read = function (s) {
    const m = /<desc>([\s\S]*?)<\/desc>/.exec(String(s || ""));
    if (!m) return null;
    try { const d = JSON.parse(m[1].replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")); return Array.isArray(d.els) ? d : null; } catch (e) { return null; }
  };
  /* 對齊：搬動中的範圍和別的東西的左中右、上中下，差不到 tol 就吸過去。回 {dx, dy, gx, gy} */
  B.snap = function (b, others, tol) {
    const xs = [b.x, b.x + b.w / 2, b.x + b.w], ys = [b.y, b.y + b.h / 2, b.y + b.h], out = { dx: 0, dy: 0, gx: null, gy: null };
    let bx = tol, by = tol;
    for (const o of others) {
      for (const X of [o.x, o.x + o.w / 2, o.x + o.w]) for (const v of xs) { const k = Math.abs(X - v); if (k < bx) { bx = k; out.dx = X - v; out.gx = X; } }
      for (const Y of [o.y, o.y + o.h / 2, o.y + o.h]) for (const v of ys) { const k = Math.abs(Y - v); if (k < by) { by = k; out.dy = Y - v; out.gy = Y; } }
    }
    return out;
  };
  const near = (px, py, x, y, x2, y2) => { const L = (x2 - x) ** 2 + (y2 - y) ** 2, k = L ? Math.max(0, Math.min(1, ((px - x) * (x2 - x) + (py - y) * (y2 - y)) / L)) : 0; return Math.hypot(px - x - k * (x2 - x), py - y - k * (y2 - y)); };
  B.hit = function (e, x, y, tol, map) {
    if (e.t === "pen") { const w = tol + (e.sw || 2.5) / 2; if (e.p.length === 1) return Math.hypot(e.p[0][0] - x, e.p[0][1] - y) < w; for (let i = 1; i < e.p.length; i++) if (near(x, y, e.p[i - 1][0], e.p[i - 1][1], e.p[i][0], e.p[i][1]) < w) return true; return false; }
    if (e.t === "line" || e.t === "arrow") return near(x, y, ...B.ends(e, map || {})) < tol + 3;
    const b = B.box(e), inn = x >= b.x - tol && x <= b.x + b.w + tol && y >= b.y - tol && y <= b.y + b.h + tol;
    if (!inn || e.f || e.txt || !/^(rect|oval|diamond)$/.test(e.t)) return inn;
    return x < b.x + tol + 7 || x > b.x + b.w - tol - 7 || y < b.y + tol + 7 || y > b.y + b.h - tol - 7;  // 空心的：要點在邊上
  };
  if (typeof document === "undefined" || !document.body || !PR.el) return;

  const ic = (n) => PR.icon(n, "sm");
  const TOOLS = () => [["select", "pointer", PR.t("選取"), "v"], ["hand", "hand", PR.t("平移（按住空白鍵）"), "h"], "-", ["pen", "pen", PR.t("筆"), "p"], ["mark", "highlighter", PR.t("螢光筆"), "m"], ["erase", "eraser", PR.t("橡皮擦"), "e"], "-", ["rect", "box", PR.t("方框"), "r"], ["oval", "oval", PR.t("圓形"), "o"], ["diamond", "diamond", PR.t("菱形"), "d"], ["arrow", "arrow2", PR.t("箭頭（自動連接圖形）"), "a"], ["line", "line", PR.t("線"), "l"], "-", ["text", "type", PR.t("字"), "t"], ["note", "sticky", PR.t("便利貼"), "n"], ["img", "image", PR.t("插入圖片"), "i"]];
  const pref = Object.assign({ c: "ink", sw: 2.5, f: "", tool: "pen", nc: "yellow" }, PR.ls.get("foli-board", {}) || {});
  const keepPref = () => PR.ls.set("foli-board", pref);
  let seq = 0;
  const nid = () => "b" + (++seq).toString(36) + Date.now().toString(36).slice(-4);

  /* 空白時的幾個起手式 */
  const TPL = () => {
    const R = (x, y, w, h, s, c, f) => ({ t: "rect", x, y, w, h, txt: s, c: c || "ink", f: f == null ? "soft" : f, sw: 2 }), A = (a, b) => ({ t: "arrow", a, b, x: 0, y: 0, x2: 0, y2: 0, c: "gray", sw: 2.5 });
    const flow = [R(0, 0, 170, 64, PR.t("開始"), "blue"), R(250, 0, 170, 64, PR.t("步驟"), "teal"), Object.assign(R(500, -18, 170, 100, PR.t("判斷"), "orange"), { t: "diamond" }), R(750, 0, 170, 64, PR.t("結束"), "purple")].map((e, i) => Object.assign(e, { id: "f" + i }));
    const quad = [["blue", PR.t("重要且緊急")], ["teal", PR.t("重要不緊急")], ["orange", PR.t("緊急不重要")], ["gray", PR.t("不重要不緊急")]].map(([c, s], i) => ({ t: "note", x: (i % 2) * 330, y: Math.floor(i / 2) * 230, w: 310, h: 210, c, txt: s, s: 18 }));
    const swot = [["green", PR.t("優勢")], ["red", PR.t("劣勢")], ["blue", PR.t("機會")], ["orange", PR.t("威脅")]].map(([c, s], i) => ({ t: "note", x: (i % 2) * 330, y: Math.floor(i / 2) * 230, w: 310, h: 210, c, txt: s, s: 18 }));
    const tl = [{ t: "arrow", x: 0, y: 90, x2: 860, y2: 90, c: "gray", sw: 3 }].concat([0, 1, 2, 3].flatMap((i) => [{ t: "oval", x: 70 + i * 210, y: 80, w: 20, h: 20, c: ["blue", "teal", "orange", "purple"][i], f: "solid", sw: 2 }, { t: "text", x: 20 + i * 210, y: i % 2 ? 122 : 24, w: 130, h: 30, txt: PR.t("第 {n} 步", { n: i + 1 }), s: 18, c: "ink" }]));
    return [["flow", PR.t("流程"), flow.concat([A("f0", "f1"), A("f1", "f2"), A("f2", "f3")])], ["grid", PR.t("四象限"), quad], ["target", "SWOT", swot], ["timeline", PR.t("時間線"), tl]];
  };

  PR.openBoard = async function (o) {
    let data = { v: 1, paper: document.documentElement.dataset.theme === "dark" ? "dark" : "white", els: [] };
    if (o.restore) data = { v: 1, paper: o.restore.paper || data.paper, els: o.restore.els || [] };  // 上次畫到一半的（drafts.js）
    else if (o.src) { try { const got = B.read(await (await fetch(o.src)).text()); if (got) data = got; } catch (e) { /* 讀不到就從空白開始 */ } }
    let bgSize = null;
    if (o.bg) { const im = new Image(); im.src = o.bg; try { await im.decode(); } catch (e) { return o.quiet ? null : PR.toast(PR.t("無法開啟圖片")); } bgSize = [im.naturalWidth, im.naturalHeight]; }
    let els = data.els.map((e) => Object.assign({ id: nid() }, e)), tool = o.bg ? "pen" : els.length ? "select" : pref.tool, sel = new Set(), undo = [], redo = [], view = { x: 0, y: 0, z: 1 }, space = false, act = null, clipb = null, dirty = !!o.restore, field = null;
    const dark = () => data.paper === "dark";
    const box = PR.el("div", { class: "bd bk-keep", role: "dialog", "aria-label": o.title || PR.t("白板") });
    box.innerHTML = '<div class="bd-top"><button type="button" data-b="more" title="' + PR.t("更多") + '">' + ic("more") + '</button><b>' + PR.esc(o.title || PR.t("白板")) + '</b><span class="grow"></span><button type="button" data-b="undo" title="' + PR.kbd(PR.t("復原（⌘Z）")) + '">' + ic("undo2") + '</button><button type="button" data-b="redo" title="' + PR.kbd(PR.t("重做（⇧⌘Z）")) + '">' + ic("redo2") + '</button><s></s><button type="button" data-b="zo">' + ic("minus") + '</button><button type="button" class="z" data-b="fit" title="' + PR.t("顯示全部") + '">100%</button><button type="button" data-b="zi">' + ic("plus") + '</button><s></s><button type="button" class="ok" data-b="done">' + PR.t("完成") + "</button></div>" +
      '<svg class="bd-c" tabindex="-1"><g class="bd-v"><g class="bd-bg"></g><g class="bd-e"></g><g class="bd-g"></g><g class="bd-s"></g></g></svg><div class="bd-tools">' + TOOLS().map((x) => (x === "-" ? "<s></s>" : '<button type="button" data-tool="' + x[0] + '" title="' + PR.esc(x[2]) + " · " + x[3].toUpperCase() + '">' + ic(x[1]) + "</button>")).join("") + '</div><div class="bd-opt"></div><div class="bd-tpl"></div>';
    document.body.append(box);
    const svg = box.querySelector(".bd-c"), V = box.querySelector(".bd-v"), E = box.querySelector(".bd-e"), S = box.querySelector(".bd-s"), G = box.querySelector(".bd-g"), opt = box.querySelector(".bd-opt");
    if (o.bg) { box.querySelector(".bd-bg").innerHTML = '<image href="' + PR.esc(o.bg) + '" width="' + bgSize[0] + '" height="' + bgSize[1] + '"/>'; box.classList.add("on-img"); }
    const map = () => mapOf(els), byId = (id) => els.find((e) => e.id === id), chosen = () => els.filter((e) => sel.has(e.id));
    const P = (e) => { const r = svg.getBoundingClientRect(); return [r1((e.clientX - r.left - view.x) / view.z), r1((e.clientY - r.top - view.y) / view.z)]; };
    const snap = () => { undo.push(JSON.stringify(els)); if (undo.length > 90) undo.shift(); redo = []; dirty = true; };
    const put = (g, e, m) => { g.innerHTML = B.draw(e, dark(), m || map()); };
    function paint() {
      const m = map(), have = new Map(Array.from(E.children).map((g) => [g.dataset.id, g])), k = JSON.stringify;
      let ref = E.firstChild;
      els.forEach((e) => { let g = have.get(e.id); const key = data.paper + k(e) + ((e.t === "arrow" || e.t === "line") && (e.a || e.b) ? B.ends(e, m).join() : ""); if (!g) { g = document.createElementNS("http://www.w3.org/2000/svg", "g"); g.dataset.id = e.id; } if (g._k !== key) { g._k = key; put(g, e, m); } have.delete(e.id); if (g === ref) ref = ref.nextSibling; else E.insertBefore(g, ref); });
      have.forEach((g) => g.remove());
      box.dataset.paper = data.paper;
      paintSel(); paintOpt();
      box.querySelector('[data-b="undo"]').disabled = !undo.length; box.querySelector('[data-b="redo"]').disabled = !redo.length;
      const tp = box.querySelector(".bd-tpl"); tp.hidden = !!(els.length || o.bg || act);
      if (!tp.hidden && !tp.firstChild) tp.innerHTML = TPL().map((t, i) => '<button type="button" data-tpl="' + i + '">' + ic(t[0]) + PR.esc(t[1]) + "</button>").join("");
    }
    function paintView() { V.setAttribute("transform", "translate(" + view.x + " " + view.y + ") scale(" + view.z + ")"); svg.style.setProperty("--g", 26 * view.z * (view.z < 0.5 ? 2 : 1) + "px"); svg.style.setProperty("--gx", view.x + "px"); svg.style.setProperty("--gy", view.y + "px"); box.querySelector(".z").textContent = Math.round(view.z * 100) + "%"; paintSel(); if (field) field.place(); }
    const HANDLES = [["nw", 0, 0], ["n", 0.5, 0], ["ne", 1, 0], ["e", 1, 0.5], ["se", 1, 1], ["s", 0.5, 1], ["sw", 0, 1], ["w", 0, 0.5]];
    const selBox = () => B.bounds(chosen().map((e) => Object.assign({}, e, { sw: 0, a: null, b: null, ...((e.a || e.b) ? (() => { const z = B.ends(e, map()); return { x: z[0], y: z[1], x2: z[2], y2: z[3] }; })() : {}) })));
    function paintSel() {
      const cs = chosen(); if (!cs.length) { S.innerHTML = ""; return; }
      const k = 1 / view.z, one = cs.length === 1 && cs[0], H = (x, y, d) => '<circle class="h" data-h="' + d + '" cx="' + x + '" cy="' + y + '" r="' + 5 * k + '" stroke-width="' + 1.5 * k + '"/>';
      if (one && (one.t === "line" || one.t === "arrow")) { const z = B.ends(one, map()); S.innerHTML = H(z[0], z[1], "a") + H(z[2], z[3], "b"); return; }
      const b = selBox(), p = 6 * k;
      S.innerHTML = '<rect class="b" x="' + (b.x - p) + '" y="' + (b.y - p) + '" width="' + (b.w + p * 2) + '" height="' + (b.h + p * 2) + '" rx="' + 5 * k + '" stroke-width="' + 1.5 * k + '"/>' + HANDLES.filter((h) => !one || one.t !== "text" || /^[ew]$/.test(h[0])).map(([d, x, y]) => H(b.x - p + (b.w + p * 2) * x, b.y - p + (b.h + p * 2) * y, d)).join("");
    }
    /* 上面那排：顏色、粗細、填色、字級……照現在的工具或選起來的東西給 */
    function paintOpt() {
      const cs = chosen(), kinds = new Set(cs.length ? cs.map((e) => e.t) : [{ mark: "pen", select: "", hand: "", erase: "", img: "" }[tool] === undefined ? tool : { mark: "pen" }[tool] || ""]);
      kinds.delete(""); kinds.delete("img");
      const key = [...kinds].join() + "|" + (cs[0] ? [cs[0].c, cs[0].sw, cs[0].f, cs[0].s, cs[0].dash].join() + cs.length : [pref.c, pref.nc, pref.sw, pref.f].join()) + "|" + tool + data.paper;
      if (opt.dataset.k === key) return;
      opt.dataset.k = key; opt.classList.toggle("open", kinds.size > 0 || cs.length > 0);
      const cur = cs[0] || { c: tool === "note" ? pref.nc : pref.c, sw: tool === "mark" ? 16 : pref.sw, f: pref.f }, has = (...a) => a.some((x) => kinds.has(x));
      const dot = Object.keys(HUE).map((c) => '<button type="button" class="d' + (cur.c === c ? " on" : "") + '" data-c="' + c + '" style="--d:' + hue(c, dark()) + '"></button>').join("");
      opt.innerHTML = (kinds.size ? dot : "") + (has("pen", "rect", "oval", "diamond", "line", "arrow") && tool !== "mark" ? "<s></s>" + [2.5, 5, 9].map((w) => '<button type="button" data-w="' + w + '" class="' + (cur.sw === w ? "on" : "") + '"><i class="w" style="height:' + Math.min(9, w) + 'px"></i></button>').join("") : "") +
        (has("rect", "oval", "diamond") ? "<s></s>" + [["", "box"], ["soft", "blend"], ["solid", "stopc"]].map(([f, n]) => '<button type="button" data-f="' + f + '" class="f-' + (f || "none") + ((cur.f || "") === f ? " on" : "") + '" title="' + { "": PR.t("空心"), soft: PR.t("淡色"), solid: PR.t("實心") }[f] + '"><i class="bd-fill"></i></button>').join("") : "") +
        (has("line", "arrow", "rect", "oval", "diamond") && cs.length ? '<button type="button" data-o="dash" class="' + (cur.dash ? "on" : "") + '" title="' + PR.t("虛線") + '"><i class="da"></i></button>' : "") +
        (has("text", "note", "rect", "oval", "diamond") && cs.length ? "<s></s>" + '<button type="button" data-s="-1">A−</button><button type="button" data-s="1">A+</button>' : "") +
        (cs.length ? '<s></s><button type="button" data-o="front" title="' + PR.t("移到最前面") + ' · ]">' + ic("front") + '</button><button type="button" data-o="back" title="' + PR.t("移到最後面") + ' · [">' + ic("backz") + '</button><button type="button" data-o="dup" title="' + PR.kbd(PR.t("複製一份（⌘D）")) + '">' + ic("duplicate") + '</button><button type="button" data-o="del" title="' + PR.t("刪除") + ' · ⌫">' + ic("trash") + "</button>" : "");
    }
    function setTool(t) { if (field) field.end(); tool = t; if (t !== "select") sel.clear(); if (!/^(hand|img|select|erase)$/.test(t)) { pref.tool = t; keepPref(); } box.dataset.tool = t; box.querySelectorAll("[data-tool]").forEach((b) => b.classList.toggle("on", b.dataset.tool === t)); paint(); }
    const zoomAt = (z, cx, cy) => { z = Math.max(0.1, Math.min(6, z)); const r = svg.getBoundingClientRect(); if (cx == null) { cx = r.width / 2; cy = r.height / 2; } view.x = cx - (cx - view.x) * z / view.z; view.y = cy - (cy - view.y) * z / view.z; view.z = z; paintView(); };
    function fit() { const r = svg.getBoundingClientRect(), b = o.bg ? { x: 0, y: 0, w: bgSize[0], h: bgSize[1] } : els.length ? B.bounds(els) : { x: -r.width / 2, y: -r.height / 2, w: r.width, h: r.height }, z = els.length || o.bg ? Math.min(1.4, (r.width - 170) / Math.max(1, b.w), (r.height - 170) / Math.max(1, b.h)) : 1; view = { z, x: r.width / 2 - (b.x + b.w / 2) * z, y: r.height / 2 - (b.y + b.h / 2) * z }; paintView(); }

    /* 寫字：直接在東西上面開一個輸入框 */
    function write(e, fresh) {
      if (field) field.end();
      const line = e.t === "arrow" || e.t === "line", ta = PR.el("textarea", { class: "bd-ta" + (e.t === "text" || e.t === "note" ? "" : " mid"), spellcheck: "false" }), old = e.txt || "", before = JSON.stringify(els);
      ta.value = old; box.append(ta);
      const g = E.querySelector('[data-id="' + e.id + '"] text'); if (g) g.style.opacity = 0;
      const place = () => {
        const r = svg.getBoundingClientRect(), z = view.z, s = (e.s || (e.t === "text" ? 20 : e.t === "note" ? 16 : line ? 14 : 17)) * z; let b = B.box(e);
        if (line) { const q = B.ends(e, map()); b = { x: (q[0] + q[2]) / 2 - 90, y: (q[1] + q[3]) / 2 - 12, w: 180, h: 24 }; }
        const inX = e.t === "note" ? 13 : e.t === "text" || line ? 0 : 10, n = B.wrap(ta.value || " ", s / z, e.t === "text" && e.auto !== false ? 0 : b.w - inX * 2).length, th = n * s * 1.35;
        Object.assign(ta.style, { left: r.left + view.x + (b.x + inX) * z + "px", top: r.top + view.y + (e.t === "note" ? b.y + 16 : e.t === "text" || line ? b.y : b.y) * z + (e.t === "text" || e.t === "note" || line ? 0 : (b.h * z - th) / 2) + "px", width: (e.t === "text" && e.auto !== false ? Math.max(40, Math.max(...ta.value.split("\n").map((l) => measure(l || " ", s))) + s) : (b.w - inX * 2) * z) + "px", height: th + 4 + "px", fontSize: s + "px", color: e.t === "text" ? hue(e.c, dark()) : e.f === "solid" ? (dark() ? "#14151a" : "#fff") : hue("ink", dark()) });
      };
      const end = () => {
        if (!field) return; field = null;
        const v = ta.value.replace(/\s+$/, ""); ta.remove();
        if (e.t === "text" && !v) { els = els.filter((x) => x !== e); if (!fresh) { undo.push(before); redo = []; dirty = true; } }
        else if (v !== old || fresh) { if (!fresh) { undo.push(before); redo = []; } dirty = true; e.txt = v; if (e.t === "text") { const s = e.s || 20; if (e.auto !== false) e.w = Math.ceil(Math.max(...v.split("\n").map((l) => measure(l, s))) + 4); e.h = Math.ceil(B.wrap(v, s, e.auto !== false ? 0 : e.w).length * s * 1.35); } if (e.t === "note") { const h = B.wrap(v, e.s || 16, e.w - 26).length * (e.s || 16) * 1.35 + 34; if (h > e.h) e.h = Math.ceil(h); } }
        const gg = E.querySelector('[data-id="' + e.id + '"]'); if (gg) gg._k = "";
        paint();
      };
      field = { end, place };
      ta.addEventListener("input", place);
      ta.addEventListener("keydown", (ev) => { ev.stopPropagation(); if (ev.key === "Escape" || (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey || (line && !ev.isComposing)))) { ev.preventDefault(); end(); svg.focus(); } });
      ta.addEventListener("blur", () => setTimeout(end, 0));
      place(); ta.focus(); ta.select();
    }
    const topAt = (x, y, only) => { const m = map(), tol = 7 / view.z; for (let i = els.length - 1; i >= 0; i--) if ((!only || only(els[i])) && B.hit(els[i], x, y, tol, m)) return els[i]; return null; };
    const holder = (x, y) => { for (let i = els.length - 1; i >= 0; i--) { const e = els[i]; if (/^(rect|oval|diamond|note|text|img)$/.test(e.t)) { const b = B.box(e); if (x >= b.x - 8 && x <= b.x + b.w + 8 && y >= b.y - 8 && y <= b.y + b.h + 8) return e; } } return null; };
    const glue = (e, on) => { E.querySelectorAll(".glue").forEach((g) => g.classList.remove("glue")); if (on && e) { const g = E.querySelector('[data-id="' + e.id + '"]'); if (g) g.classList.add("glue"); } };

    /* 範本那一排是給人點的；想直接下筆、從它上面開始拖的話就讓開，從按下去的地方接著畫 */
    const tplRow = box.querySelector(".bd-tpl");
    tplRow.addEventListener("pointerdown", (ev) => {
      if (ev.button) return;
      const move = (e) => {
        if (Math.hypot(e.clientX - ev.clientX, e.clientY - ev.clientY) < 5) return;
        off(); tplRow.hidden = true;
        svg.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, cancelable: true, pointerId: ev.pointerId, pointerType: ev.pointerType, clientX: ev.clientX, clientY: ev.clientY, button: 0, buttons: 1, pressure: ev.pressure }));
      };
      const off = () => { window.removeEventListener("pointermove", move, true); window.removeEventListener("pointerup", off, true); };
      window.addEventListener("pointermove", move, true); window.addEventListener("pointerup", off, true);
    });
    svg.addEventListener("pointerdown", (ev) => {
      if (field) { field.end(); if (tool === "text") return; }
      if (ev.button === 2) return;
      ev.preventDefault(); svg.focus();
      try { svg.setPointerCapture(ev.pointerId); } catch (e) { /* 合成的事件沒有 pointer 可抓 */ }
      const [x, y] = P(ev), m = ev.target.dataset && ev.target.dataset.h, base = { x, y, sx: ev.clientX, sy: ev.clientY };
      if (space || tool === "hand" || ev.button === 1) { act = Object.assign(base, { k: "pan", vx: view.x, vy: view.y }); box.classList.add("panning"); return; }
      if (tool === "select") {
        if (m) { const b = selBox(); act = Object.assign(base, { k: "size", d: m, b, was: JSON.stringify(chosen()), els: JSON.stringify(els) }); return; }
        const t = topAt(x, y) || (chosen().length && (() => { const b = selBox(); return x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h; })() ? chosen()[0] : null);
        if (t) { if (ev.shiftKey) { if (sel.has(t.id)) sel.delete(t.id); else sel.add(t.id); } else if (!sel.has(t.id)) { sel.clear(); sel.add(t.id); } paint(); act = Object.assign(base, { k: "move", was: JSON.stringify(els), alt: ev.altKey }); }
        else { if (!ev.shiftKey) sel.clear(); paint(); act = Object.assign(base, { k: "lasso", keep: new Set(sel) }); }
        return;
      }
      if (tool === "erase") { act = Object.assign(base, { k: "erase", was: JSON.stringify(els), n: 0 }); wipe(x, y); return; }
      if (tool === "pen" || tool === "mark") { const e = { id: nid(), t: "pen", c: tool === "mark" && pref.c === "ink" ? "yellow" : pref.c, sw: tool === "mark" ? 16 / Math.min(1.6, Math.max(0.6, view.z)) : pref.sw * (o.bg ? Math.max(1, bgSize[0] / 1100) : 1), p: [[x, y]] }; if (tool === "mark") e.hl = 1; snap(); els.push(e); act = Object.assign(base, { k: "draw", e }); paint(); return; }
      if (tool === "text") { const e = { id: nid(), t: "text", x, y: y - 12, w: 40, h: 28, s: 20 * (o.bg ? Math.max(1, bgSize[0] / 1100) : 1), c: pref.c, txt: "" }; snap(); els.push(e); setTool("select"); sel = new Set([e.id]); paint(); setTimeout(() => write(e, true), 0); return; }
      if (tool === "img") return pickImg([x, y]);
      const e = { id: nid(), t: tool, x, y, w: 0, h: 0, c: tool === "note" ? pref.nc : pref.c, sw: pref.sw * (o.bg ? Math.max(1, bgSize[0] / 1100) : 1), txt: "" };
      if (tool === "rect" || tool === "oval" || tool === "diamond") e.f = pref.f;
      if (tool === "arrow" || tool === "line") { e.x2 = x; e.y2 = y; const h = holder(x, y); if (h && tool === "arrow") e.a = h.id; }
      snap(); els.push(e); act = Object.assign(base, { k: "make", e }); paint();
    });
    const wipe = (x, y) => { const t = topAt(x, y); if (t) { els = els.filter((e) => e !== t); els.forEach((e) => { if (e.a === t.id || e.b === t.id) { const z = B.ends(e, { [t.id]: t }); e.x = z[0]; e.y = z[1]; e.x2 = z[2]; e.y2 = z[3]; if (e.a === t.id) delete e.a; if (e.b === t.id) delete e.b; } }); act.n++; paint(); } };
    svg.addEventListener("pointermove", (ev) => {
      if (!act) return;
      const [x, y] = P(ev), dx = x - act.x, dy = y - act.y;
      if (act.k === "pan") { view.x = act.vx + ev.clientX - act.sx; view.y = act.vy + ev.clientY - act.sy; return paintView(); }
      if (act.k === "erase") return wipe(x, y);
      if (act.k === "draw") {
        const p = act.e.p; for (const q of ev.getCoalescedEvents && ev.getCoalescedEvents().length ? ev.getCoalescedEvents() : [ev]) { const [a, b] = P(q), l = p[p.length - 1]; if (Math.hypot(a - l[0], b - l[1]) > 1.1 / view.z) p.push([a, b]); }
        if (ev.shiftKey) act.e.p = [p[0], [x, y]];
        const g = E.lastElementChild; put(g, act.e); return;
      }
      if (act.k === "make") {
        const e = act.e;
        if (e.t === "arrow" || e.t === "line") { e.x2 = x; e.y2 = y; if (ev.shiftKey) { const a = Math.round(Math.atan2(dy, dx) / (Math.PI / 12)) * (Math.PI / 12), l = Math.hypot(dx, dy); e.x2 = r1(act.x + l * Math.cos(a)); e.y2 = r1(act.y + l * Math.sin(a)); } const h = e.t === "arrow" ? holder(x, y) : null; if (h && h.id !== e.a) e.b = h.id; else delete e.b; glue(h, h && h.id !== e.a); }
        else { let w = dx, h = dy; if (ev.shiftKey) { const s = Math.max(Math.abs(w), Math.abs(h)); w = s * Math.sign(w || 1); h = s * Math.sign(h || 1); } e.x = r1(Math.min(act.x, act.x + w)); e.y = r1(Math.min(act.y, act.y + h)); e.w = r1(Math.abs(w)); e.h = r1(Math.abs(h)); }
        put(E.querySelector('[data-id="' + e.id + '"]'), e); return;
      }
      if (act.k === "lasso") { const b = { x: Math.min(x, act.x), y: Math.min(y, act.y), w: Math.abs(dx), h: Math.abs(dy) }; G.innerHTML = '<rect class="ls" x="' + b.x + '" y="' + b.y + '" width="' + b.w + '" height="' + b.h + '" stroke-width="' + 1 / view.z + '"/>'; sel = new Set(act.keep); els.forEach((e) => { const q = B.box(e); if (q.x < b.x + b.w && q.x + q.w > b.x && q.y < b.y + b.h && q.y + q.h > b.y) sel.add(e.id); }); paintSel(); return; }
      if (act.k === "move") {
        if (!act.on) { if (Math.hypot(ev.clientX - act.sx, ev.clientY - act.sy) < 4) return; act.on = true; undo.push(act.was); redo = []; dirty = true; if (act.alt) { const cp = chosen().map((e) => Object.assign(JSON.parse(JSON.stringify(e)), { id: nid() })); els.push(...cp); sel = new Set(cp.map((e) => e.id)); act.was = JSON.stringify(els); } act.o = mapOf(JSON.parse(act.was)); const rest = els.filter((e) => !sel.has(e.id) && !/^(arrow|line)$/.test(e.t)).map(B.box); act.rest = rest; act.b0 = B.bounds(chosen().map((e) => Object.assign({}, act.o[e.id], { sw: 0 }))); }
        let mx = dx, my = dy; const s = ev.metaKey || ev.ctrlKey ? { dx: 0, dy: 0 } : B.snap({ x: act.b0.x + dx, y: act.b0.y + dy, w: act.b0.w, h: act.b0.h }, act.rest, 6 / view.z);
        mx += s.dx; my += s.dy;
        const far = 4000; G.innerHTML = (s.gx != null ? '<line class="gd" x1="' + s.gx + '" x2="' + s.gx + '" y1="' + (act.b0.y + my - far) + '" y2="' + (act.b0.y + my + far) + '" stroke-width="' + 1 / view.z + '"/>' : "") + (s.gy != null ? '<line class="gd" y1="' + s.gy + '" y2="' + s.gy + '" x1="' + (act.b0.x + mx - far) + '" x2="' + (act.b0.x + mx + far) + '" stroke-width="' + 1 / view.z + '"/>' : "");
        chosen().forEach((e) => { const w = act.o[e.id]; if (!w) return; if (e.t === "pen") e.p = w.p.map((q) => [r1(q[0] + mx), r1(q[1] + my)]); else { e.x = r1(w.x + mx); e.y = r1(w.y + my); if (w.x2 != null) { e.x2 = r1(w.x2 + mx); e.y2 = r1(w.y2 + my); if (e.a && !sel.has(e.a)) delete e.a; if (e.b && !sel.has(e.b)) delete e.b; } } });
        paint(); return;
      }
      if (act.k === "size") {
        if (!act.on) { act.on = true; undo.push(act.els); redo = []; dirty = true; }
        const was = mapOf(JSON.parse(act.was)), one = chosen().length === 1 && chosen()[0];
        if (act.d === "a" || act.d === "b") { const h = one.t === "arrow" ? holder(x, y) : null; if (act.d === "a") { one.x = x; one.y = y; if (h) one.a = h.id; else delete one.a; } else { one.x2 = x; one.y2 = y; if (h) one.b = h.id; else delete one.b; } glue(h, !!h); paint(); return; }
        const b = act.b, d = act.d; let nx = b.x, ny = b.y, nw = b.w, nh = b.h;
        if (d.includes("e")) nw = Math.max(8, b.w + dx); if (d.includes("s")) nh = Math.max(8, b.h + dy); if (d.includes("w")) { nw = Math.max(8, b.w - dx); nx = b.x + b.w - nw; } if (d.includes("n")) { nh = Math.max(8, b.h - dy); ny = b.y + b.h - nh; }
        if (d.length === 2 && (ev.shiftKey || (one && one.t === "img") || !one)) { const k = Math.max(nw / b.w, nh / b.h); nw = b.w * k; nh = b.h * k; if (d.includes("w")) nx = b.x + b.w - nw; if (d.includes("n")) ny = b.y + b.h - nh; }
        const fx = b.w ? nw / b.w : 1, fy = b.h ? nh / b.h : 1, X = (v) => r1(nx + (v - b.x) * fx), Y = (v) => r1(ny + (v - b.y) * fy);
        chosen().forEach((e) => { const w = was[e.id]; if (e.t === "pen") e.p = w.p.map((q) => [X(q[0]), Y(q[1])]); else if (w.x2 != null) { e.x = X(w.x); e.y = Y(w.y); e.x2 = X(w.x2); e.y2 = Y(w.y2); } else { e.x = X(w.x); e.y = Y(w.y); e.w = r1(w.w * fx); e.h = r1(w.h * fy); if (e.t === "text") { e.auto = false; if (one) { e.h = Math.ceil(B.wrap(e.txt, e.s || 20, e.w).length * (e.s || 20) * 1.35); e.y = w.y; } else e.s = r1((w.s || 20) * fx); } } });
        paint();
      }
    });
    const endAct = () => {
      if (!act) return;
      const a = act; act = null; box.classList.remove("panning"); G.innerHTML = ""; glue(null);
      if (a.k === "draw") { a.e.p = thin(a.e.p, 0.55 / view.z); }
      if (a.k === "erase" && a.n) { undo.push(a.was); redo = []; dirty = true; }
      if (a.k === "make") {
        const e = a.e, tiny = e.t === "arrow" || e.t === "line" ? Math.hypot(e.x2 - e.x, e.y2 - e.y) < 6 / view.z : e.w < 6 / view.z && e.h < 6 / view.z;
        if (tiny && (e.t === "arrow" || e.t === "line")) { els = els.filter((q) => q !== e); undo.pop(); return paint(); }
        if (tiny) { const S0 = { note: [190, 150], rect: [170, 90], oval: [160, 100], diamond: [170, 110] }[e.t]; e.w = S0[0]; e.h = S0[1]; e.x = r1(e.x - e.w / 2); e.y = r1(e.y - e.h / 2); }  // 只點一下：放一個一般大小的
        setTool("select"); sel = new Set([e.id]); paint();
        if (e.t === "note" || (tiny && e.t !== "arrow")) setTimeout(() => write(e, true), 0);
        return;
      }
      paint();
    };
    svg.addEventListener("pointerup", endAct); svg.addEventListener("pointercancel", endAct);
    const thin = (p, eps) => { if (p.length < 3) return p; let mx = 0, at = 0; const a = p[0], z = p[p.length - 1]; for (let i = 1; i < p.length - 1; i++) { const d = near(p[i][0], p[i][1], a[0], a[1], z[0], z[1]); if (d > mx) { mx = d; at = i; } } return mx > eps ? thin(p.slice(0, at + 1), eps).slice(0, -1).concat(thin(p.slice(at), eps)) : [a, z]; };
    svg.addEventListener("dblclick", (ev) => { if (tool !== "select") return; const [x, y] = P(ev), t = topAt(x, y) || holder(x, y); if (t && t.t !== "pen" && t.t !== "img") return write(t); if (!t) { const e = { id: nid(), t: "text", x, y: y - 12, w: 40, h: 28, s: 20, c: "ink", txt: "" }; snap(); els.push(e); sel = new Set([e.id]); paint(); write(e, true); } });
    svg.addEventListener("wheel", (ev) => { ev.preventDefault(); const r = svg.getBoundingClientRect(); if (ev.ctrlKey || ev.metaKey) return zoomAt(view.z * Math.exp(-Math.max(-60, Math.min(60, ev.deltaY)) * 0.01), ev.clientX - r.left, ev.clientY - r.top); view.x -= ev.shiftKey && !ev.deltaX ? ev.deltaY : ev.deltaX; view.y -= ev.shiftKey && !ev.deltaX ? 0 : ev.deltaY; paintView(); }, { passive: false });
    svg.addEventListener("contextmenu", (ev) => { ev.preventDefault(); });

    async function addImg(file, at) {
      const bm = await createImageBitmap(file), k = Math.min(1, 1500 / Math.max(bm.width, bm.height)), cv = document.createElement("canvas"); cv.width = Math.round(bm.width * k); cv.height = Math.round(bm.height * k); cv.getContext("2d").drawImage(bm, 0, 0, cv.width, cv.height);
      const r = svg.getBoundingClientRect(), s = Math.min(1, 420 / cv.width, 360 / cv.height), w = r1(cv.width * s), h = r1(cv.height * s), c = at || [(r.width / 2 - view.x) / view.z, (r.height / 2 - view.y) / view.z];
      const e = { id: nid(), t: "img", x: r1(c[0] - w / 2), y: r1(c[1] - h / 2), w, h, href: cv.toDataURL(file.type === "image/jpeg" ? "image/jpeg" : "image/webp", 0.9) };
      snap(); els.push(e); setTool("select"); sel = new Set([e.id]); paint();
    }
    const pickImg = (at) => { const f = document.createElement("input"); f.type = "file"; f.accept = "image/*"; f.multiple = true; f.onchange = async () => { for (const [i, x] of Array.from(f.files || []).entries()) await addImg(x, at && [at[0] + i * 30, at[1] + i * 30]); }; f.click(); };
    const del = () => { const ids = new Set(sel); if (!ids.size) return; snap(); const m = map(); els.forEach((e) => { if (ids.has(e.id) || !(ids.has(e.a) || ids.has(e.b))) return; const z = B.ends(e, m); Object.assign(e, { x: z[0], y: z[1], x2: z[2], y2: z[3] }); if (ids.has(e.a)) delete e.a; if (ids.has(e.b)) delete e.b; }); els = els.filter((e) => !ids.has(e.id)); sel.clear(); paint(); };
    const dup = (list, d) => { const ids = {}, cp = JSON.parse(JSON.stringify(list)); cp.forEach((e) => { ids[e.id] = nid(); }); cp.forEach((e) => { e.id = ids[e.id]; if (e.a) e.a = ids[e.a] || e.a; if (e.b) e.b = ids[e.b] || e.b; if (e.t === "pen") e.p = e.p.map((q) => [r1(q[0] + d), r1(q[1] + d)]); else { e.x += d; e.y += d; if (e.x2 != null) { e.x2 += d; e.y2 += d; } } }); snap(); els.push(...cp); sel = new Set(cp.map((e) => e.id)); setTool("select"); sel = new Set(cp.map((e) => e.id)); paint(); };
    const order = (front) => { const cs = chosen(); if (!cs.length) return; snap(); const rest = els.filter((e) => !sel.has(e.id)); els = front ? rest.concat(cs) : cs.concat(rest); paint(); };
    const back = (from, to) => { if (!from.length) return; to.push(JSON.stringify(els)); els = JSON.parse(from.pop()); sel = new Set([...sel].filter((id) => byId(id))); dirty = true; paint(); };
    const style = (o2) => { const cs = chosen(); if (cs.length) { snap(); cs.forEach((e) => { for (const k in o2) if (k !== "f" || /^(rect|oval|diamond)$/.test(e.t)) e[k] = o2[k]; }); } if (o2.c) { if (tool === "note" || (cs[0] && cs[0].t === "note")) pref.nc = o2.c; else pref.c = o2.c; } if (o2.sw) pref.sw = o2.sw; if ("f" in o2) pref.f = o2.f; keepPref(); paint(); };

    async function toPng(scale) {
      const d = { paper: data.paper, els };
      let w, h, src;
      if (o.bg) { w = bgSize[0]; h = bgSize[1]; src = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="0 0 ' + w + " " + h + '">' + els.map((e) => B.draw(e, dark(), map())).join("") + "</svg>"; } else { src = B.svg(d); const b = B.bounds(els); w = b.w + 52; h = b.h + 52; }
      const k = o.bg ? 1 : scale || 2, cv = document.createElement("canvas"); cv.width = Math.round(w * k); cv.height = Math.round(h * k);
      const c = cv.getContext("2d");
      if (o.bg) { const im = new Image(); im.src = o.bg; await im.decode(); c.drawImage(im, 0, 0, w, h); }
      const im2 = new Image(); im2.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(src); await im2.decode(); c.drawImage(im2, 0, 0, cv.width, cv.height);
      return new Promise((res) => cv.toBlob(res, "image/png"));
    }
    const save = (blob, name) => { const l = PR.el("a", { href: URL.createObjectURL(blob), download: name }); document.body.append(l); l.click(); l.remove(); setTimeout(() => URL.revokeObjectURL(l.href), 4000); };
    let leaving = false;
    /* 每一秒看一下有沒有動過，有就在這台留一份：按完成（或「不存，離開」）才清掉。正在畫的這一筆放開了再留 */
    const draft = PR.drafts ? PR.drafts.start("board") : null;
    let sig = "", last;
    const beat = draft && !o.quiet ? setInterval(() => {
      if (!dirty || act || leaving) return;
      const top = undo[undo.length - 1], now = undo.length + "|" + redo.length + "|" + els.length + "|" + data.paper;
      if (now === sig && top === last) return;
      sig = now; last = top;
      draft.keep({ ref: o.ref || "", bg: o.bg || "", paper: data.paper, els });
    }, 1000) : 0;
    async function close(keep) {
      if (leaving) return;
      if (field) field.end();
      leaving = true;
      try {
        if (keep && dirty && (els.length || o.src)) {
          if (o.onSave) await o.onSave({ paper: data.paper, els }, toPng);
          else if (o.upload && els.length) { const src = await o.upload(new File([B.svg({ paper: data.paper, els })], "board.svg", { type: "image/svg+xml" })); if (src && o.onDone) o.onDone(src); }
        }
      } catch (e) {
        if (o.quiet) { if (draft) draft.stop(); return leave(); }  // 放不回去（伺服器連不上）：草稿留著，下次再放
        leaving = false;
        return PR.toast(PR.t("儲存失敗：{msg}", { msg: PR.esc(e.message) }));
      }
      if (draft) draft.done();
      leave();
    }
    function leave() {
      clearInterval(beat);
      document.removeEventListener("keydown", key, true); document.removeEventListener("keyup", keyup, true); document.removeEventListener("paste", paste, true);
      if (o.quiet) return box.remove();
      document.documentElement.classList.remove("board-on");
      box.classList.remove("open"); setTimeout(() => box.remove(), 260);
    }
    const KEYS = Object.fromEntries(TOOLS().filter((x) => x !== "-").map((x) => [x[3], x[0]]));
    function key(ev) {
      if (field || ev.isComposing || (PR.menuOpen && PR.menuOpen())) return;
      if (ev.target.closest && ev.target.closest("input, textarea")) return;
      const mod = ev.metaKey || ev.ctrlKey, k = ev.key.toLowerCase(), stop = () => { ev.preventDefault(); ev.stopImmediatePropagation(); };
      if (mod && k === "z") { stop(); return ev.shiftKey ? back(redo, undo) : back(undo, redo); }
      if (mod && k === "y") { stop(); return back(redo, undo); }
      if (mod && k === "a") { stop(); setTool("select"); sel = new Set(els.map((e) => e.id)); return paint(); }
      if (mod && k === "d") { stop(); return sel.size && dup(chosen(), 18); }
      if (mod && (k === "c" || k === "x")) { if (sel.size) { stop(); clipb = JSON.stringify(chosen()); if (k === "x") del(); } return; }
      if (mod && k === "v") { if (clipb) { stop(); dup(JSON.parse(clipb), 24); } return; }
      if (mod && k === "enter") { stop(); return close(true); }
      if (mod && (k === "=" || k === "+")) { stop(); return zoomAt(view.z * 1.25); }
      if (mod && k === "-") { stop(); return zoomAt(view.z / 1.25); }
      if (mod && k === "0") { stop(); return fit(); }
      if (mod) return;
      if (k === "escape") { stop(); if (sel.size) { sel.clear(); return paint(); } return close(true); }
      if (k === " ") { stop(); if (!space) { space = true; box.classList.add("space"); } return; }
      if (k === "backspace" || k === "delete") { stop(); return del(); }
      if (k === "]") { stop(); return order(true); } if (k === "[") { stop(); return order(false); }
      if (k === "enter" && sel.size === 1) { stop(); const e = chosen()[0]; if (e.t !== "pen" && e.t !== "img") write(e); return; }
      if (/^arrow/.test(k) && sel.size) { stop(); const d = ev.shiftKey ? 12 : 2, dx = k === "arrowleft" ? -d : k === "arrowright" ? d : 0, dy = k === "arrowup" ? -d : k === "arrowdown" ? d : 0; snap(); chosen().forEach((e) => { if (e.t === "pen") e.p = e.p.map((q) => [r1(q[0] + dx), r1(q[1] + dy)]); else { e.x += dx; e.y += dy; if (e.x2 != null) { e.x2 += dx; e.y2 += dy; } } }); return paint(); }
      if (KEYS[k] && !ev.altKey && !ev.shiftKey) { stop(); if (KEYS[k] === "img") return pickImg(); return setTool(KEYS[k]); }
      ev.stopImmediatePropagation();
    }
    const keyup = (ev) => { if (ev.key === " ") { space = false; box.classList.remove("space"); } };
    const paste = async (ev) => { if (field) return; const f = Array.from((ev.clipboardData || {}).items || []).filter((i) => i.kind === "file" && /^image\//.test(i.type)).map((i) => i.getAsFile()).filter(Boolean); if (f.length) { ev.preventDefault(); ev.stopImmediatePropagation(); for (const x of f) await addImg(x); return; } const s = (ev.clipboardData || { getData: () => "" }).getData("text/plain"); if (s.trim()) { ev.preventDefault(); ev.stopImmediatePropagation(); const r = svg.getBoundingClientRect(), e = { id: nid(), t: "text", x: r1((r.width / 2 - view.x) / view.z - 120), y: r1((r.height / 2 - view.y) / view.z), s: 20, c: "ink", txt: s.trim().slice(0, 2000), auto: false, w: 360 }; e.h = Math.ceil(B.wrap(e.txt, 20, e.w).length * 27); snap(); els.push(e); setTool("select"); sel = new Set([e.id]); paint(); } };
    box.addEventListener("dragover", (ev) => ev.preventDefault());
    box.addEventListener("drop", async (ev) => { ev.preventDefault(); ev.stopPropagation(); const at = P(ev); for (const f of Array.from(ev.dataTransfer.files || [])) if (/^image\//.test(f.type)) await addImg(f, at); });
    box.addEventListener("click", (ev) => {
      const b = ev.target.closest("button"); if (!b) return;
      if (b.dataset.tool) return b.dataset.tool === "img" ? pickImg() : setTool(b.dataset.tool);
      if (b.dataset.tpl != null) { snap(); els = TPL()[+b.dataset.tpl][2].map((e) => Object.assign({ id: nid() }, e)); setTool("select"); fit(); return; }
      if (b.dataset.c) return style({ c: b.dataset.c }); if (b.dataset.w) return style({ sw: +b.dataset.w }); if (b.dataset.f != null) return style({ f: b.dataset.f });
      if (b.dataset.s) { snap(); chosen().forEach((e) => { e.s = Math.max(9, Math.min(160, Math.round((e.s || { text: 20, note: 16 }[e.t] || 17) * (b.dataset.s > 0 ? 1.18 : 0.85)))); if (e.t === "text") { if (e.auto !== false) e.w = Math.ceil(Math.max(...e.txt.split("\n").map((l) => measure(l, e.s))) + 4); e.h = Math.ceil(B.wrap(e.txt, e.s, e.auto !== false ? 0 : e.w).length * e.s * 1.35); } }); return paint(); }
      const k = b.dataset.o || b.dataset.b;
      if (k === "front") order(true); else if (k === "back") order(false); else if (k === "dup") dup(chosen(), 18); else if (k === "del") del(); else if (k === "dash") style({ dash: chosen()[0].dash ? 0 : 1 });
      else if (k === "undo") back(undo, redo); else if (k === "redo") back(redo, undo); else if (k === "zi") zoomAt(view.z * 1.25); else if (k === "zo") zoomAt(view.z / 1.25); else if (k === "fit") fit(); else if (k === "done") close(true);
      else if (k === "more") PR.menu(b, [
        o.bg ? null : { label: dark() ? PR.t("白色背景") : PR.t("黑色背景"), icon: dark() ? "sun" : "moon", fn: () => { data.paper = dark() ? "white" : "dark"; dirty = true; opt.dataset.k = ""; paint(); } },
        { label: PR.t("儲存為圖片"), icon: "image", disabled: !els.length, fn: async () => save(await toPng(2), "board.png") },
        o.bg ? null : { label: PR.t("儲存為 SVG"), icon: "download", disabled: !els.length, fn: () => save(new Blob([B.svg({ paper: data.paper, els })], { type: "image/svg+xml" }), "board.svg") }, "-",
        { label: PR.t("全部清除"), icon: "eraser", disabled: !els.length, fn: () => { snap(); els = []; sel.clear(); paint(); } },
        { label: PR.t("不儲存"), icon: "x", danger: true, fn: () => close(false) }].filter(Boolean), { align: "left" });
    });
    box._board = { get els() { return els; }, close, setTool, fit, view };  // 測試、放回草稿用
    if (o.quiet) return box;  // 只是要把草稿收好：不出現在畫面上
    document.addEventListener("keydown", key, true); document.addEventListener("keyup", keyup, true); document.addEventListener("paste", paste, true);
    document.documentElement.classList.add("board-on");
    setTool(tool); fit();
    requestAnimationFrame(() => box.classList.add("open"));
    svg.focus();
    return box;
  };
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR || (globalThis.PR = {}));
