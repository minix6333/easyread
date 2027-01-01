/* 圈起來問：按住 ⌥（Windows 是 Alt）在頁面上隨手一圈，或按 C 再圈——圖、表、公式、一段字，圈到哪一塊就問哪一塊。
   - 筆跡是一道會發光的液體；放開後收成一個貼著內容的框：圈到圖表就框整張圖表（後端 gallery.py 找好的），圈到字就框那幾行；沒圈、只點一下也行，框點到的那一塊。
   - 框的旁邊直接打字問；旁邊一排：解釋、翻譯、抄下來（公式變 LaTeX、表格變 Markdown／貼得進 Excel）、拆公式、釘住、寫筆記、放進筆記。
   - 問 AI 走和框選同一條路（便利貼，回答存在那一塊上）；抄下來、拆公式是 closeup.py。
   PR.lassoRect（筆跡 → 框）、PR.tableTsv（Markdown 表格 → 可以貼進試算表的字）是純函式（tests/test_circle.cjs）。 */
(function (PR) {
  "use strict";
  /* pts：[[x, y]]（頁面座標 0–1）；lines：[{x0,y0,x1,y1}]；figs：[[x0,y0,x1,y1]]；ratio：頁寬 ÷ 頁高
     回傳 {rect, kind: "fig"|"text"|"box"} */
  PR.lassoRect = function (pts, lines, figs) {
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), clamp = (v) => Math.max(0, Math.min(1, v));
    let r = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(clamp);
    const area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]), meet = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
    const tiny = r[2] - r[0] < 0.012 && r[3] - r[1] < 0.012, cx = (r[0] + r[2]) / 2, cy = (r[1] + r[3]) / 2, inside = (b, x, y, m) => x >= b[0] - (m || 0) && x <= b[2] + (m || 0) && y >= b[1] - (m || 0) && y <= b[3] + (m || 0);
    const pad = (b, k) => [clamp(b[0] - k), clamp(b[1] - k), clamp(b[2] + k), clamp(b[3] + k)], union = (xs) => [Math.min(...xs.map((l) => l.x0)), Math.min(...xs.map((l) => l.y0)), Math.max(...xs.map((l) => l.x1)), Math.max(...xs.map((l) => l.y1))];
    const whole = tiny ? [] : (figs || []).filter((f) => area(meet(f, r)) > 0.62 * area(f)), all = whole.length > 1 ? [Math.min(...whole.map((f) => f[0])), Math.min(...whole.map((f) => f[1])), Math.max(...whole.map((f) => f[2])), Math.max(...whole.map((f) => f[3]))] : null;
    if (all && area(meet(all, r)) > 0.5 * area(r)) return { rect: all, kind: "fig" };  // 一次圈了好幾塊小圖
    const fig = (figs || []).filter((f) => (tiny ? inside(f, cx, cy) : area(meet(f, r)) > 0.62 * area(f) && area(meet(f, r)) > 0.45 * area(r))).sort((a, b) => area(a) - area(b))[0];
    if (fig) return { rect: fig.slice(), kind: "fig" };
    if (tiny) {  // 點一下：那一行，連著上下靠在一起的幾行（一段）
      let k = lines.findIndex((l) => inside([l.x0, l.y0, l.x1, l.y1], cx, cy, 0.006));
      if (k < 0) return { rect: pad([cx, cy, cx, cy], 0.09), kind: "box" };
      const near = (a, b) => { const h = Math.max(a.y1 - a.y0, b.y1 - b.y0), gap = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1), over = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0); return gap < h * 0.62 && over > 0.4 * Math.min(a.x1 - a.x0, b.x1 - b.x0); };
      const got = [lines[k]];
      for (let grew = true; grew && got.length < 60;) { grew = false; for (const l of lines) if (!got.includes(l) && got.some((g) => near(g, l))) { got.push(l); grew = true; } }
      return { rect: pad(union(got), 0.006), kind: "text" };
    }
    const poly = pts.length > 5, isIn = (x, y) => { if (!inside(r, x, y)) return false; if (!poly) return true; let c = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
    const cut = [];
    for (const l of lines) {  // 圈到的字：一行裡圈到哪一段就算哪一段
      const n = 24, my = (l.y0 + l.y1) / 2; let a = -1, b = -1, k = 0;
      for (let i = 0; i <= n; i++) if (isIn(l.x0 + ((l.x1 - l.x0) * i) / n, my)) { if (a < 0) a = i; b = i; k++; }
      if (k >= 2 || (k && l.x1 - l.x0 < 0.03)) cut.push({ x0: k > n * 0.72 ? l.x0 : l.x0 + ((l.x1 - l.x0) * a) / n, x1: k > n * 0.72 ? l.x1 : l.x0 + ((l.x1 - l.x0) * b) / n, y0: l.y0, y1: l.y1 });
    }
    if (cut.length) {
      const u = union(cut), ink = cut.reduce((s, l) => s + (l.y1 - l.y0), 0);
      if (ink > (r[3] - r[1]) * 0.42) return { rect: pad(u, 0.005), kind: "text" };  // 圈起來的大半是字：貼著那幾行
      r = [Math.min(r[0], u[0]), Math.min(r[1], u[1]), Math.max(r[2], u[2]), Math.max(r[3], u[3])];
    }
    return { rect: r, kind: "box" };
  };
  PR.tableTsv = (md) => md.split("\n").filter((l) => /\|/.test(l) && !/^\s*\|?\s*:?-{2,}/.test(l)).map((l) => l.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|").replace(/\*\*/g, "").replace(/<br\s*\/?>/g, " ")).join("\t")).join("\n");
  if (!PR.$ || !PR.$(".pv-scroll")) return;

  const scroller = PR.$(".pv-scroll"), body = document.body, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches, pdf = () => PR.pdfMain && PR.pdfMain();
  let on = false, held = false, D = null, C = null, figs = null, last = 0;  // D：正在圈；C：圈好的那一塊
  const css = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim() || "#5aa9ff";
  const loadFigs = () => figs || (figs = (PR.store.mode === "server" ? PR.api("/api/p/" + PR.pid + "/gallery").then((d) => d.items || []) : Promise.resolve([])).catch(() => []));

  PR.circleMode = () => on;
  PR.toggleCircle = function (force) {
    const next = force != null ? !!force : !on;
    if (next === on || (next && !pdf())) return;
    on = next;
    body.classList.toggle("circle-mode", on);
    PR.syncFabs && PR.syncFabs();
    if (!on) return;
    if (PR.toggleRegion) PR.toggleRegion(false);
    PR.closeSticky && PR.closeSticky(); close(); loadFigs();
    const sel = getSelection(); if (sel) sel.removeAllRanges();
  };

  /* ---------- 發光的筆跡 ---------- */
  function start(e, page) {
    const cv = document.createElement("canvas"), dpr = Math.min(2, devicePixelRatio || 1);
    cv.className = "cc-ink"; cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
    body.append(cv);
    const g = cv.getContext("2d"); g.scale(dpr, dpr); g.lineCap = g.lineJoin = "round";
    D = { page, cv, g, pts: [[e.clientX, e.clientY, performance.now()]], dots: [], cols: [css("--acc-a"), css("--acc-b"), css("--acc-c")], raf: 0, id: e.pointerId };
    body.classList.add("circling");
    loadFigs(); loop();
  }
  function trail(g, pts, cols, fade) {
    const n = pts.length; if (n < 2) return;
    for (const [w, a] of [[22, 0.1], [13, 0.2], [6, 0.86], [2, 1]]) {
      for (let i = 1; i < n; i++) {
        const t = i / n, c = t < 0.5 ? cols[0] : cols[1], d = t < 0.5 ? cols[1] : cols[2], m = (t * 2) % 1;
        const p = pts[i - 1], q = pts[i], o = pts[i - 2] || p, k = 0.35 + 0.65 * Math.min(1, i / 9);
        g.strokeStyle = w === 2 ? "#fff" : "color-mix(in oklab, " + d + " " + Math.round(m * 100) + "%, " + c + ")";
        g.globalAlpha = a * (fade == null ? 1 : fade) * (w === 2 ? 0.75 : 1); g.lineWidth = w * k;
        g.beginPath(); g.moveTo((o[0] + p[0]) / 2, (o[1] + p[1]) / 2); g.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2); g.stroke();
      }
    }
    g.globalAlpha = 1;
  }
  function loop() {
    if (!D) return;
    const g = D.g, now = performance.now(), h = D.pts[D.pts.length - 1];
    g.clearRect(0, 0, innerWidth, innerHeight);
    trail(g, D.pts, D.cols);
    if (!still() && D.moved > now - 60 && D.dots.length < 46) for (let i = 0; i < 2; i++) D.dots.push({ x: h[0], y: h[1], vx: (Math.random() - 0.5) * 2.2, vy: (Math.random() - 0.5) * 2.2 - 0.4, l: 1, c: D.cols[(Math.random() * 3) | 0] });
    D.dots = D.dots.filter((d) => (d.l -= 0.03) > 0);
    for (const d of D.dots) { d.x += d.vx; d.y += d.vy; g.globalAlpha = d.l * 0.8; g.fillStyle = d.c; g.beginPath(); g.arc(d.x, d.y, 1 + d.l * 1.8, 0, 7); g.fill(); }
    g.globalAlpha = 1;
    D.raf = requestAnimationFrame(loop);
  }
  /* 筆跡收成框：沿路每一點走到框上最近的位置 */
  function settle(d, to) {
    const done = () => { cancelAnimationFrame(d.raf); d.cv.remove(); };
    if (still() || d.pts.length < 6) return done();
    const [x0, y0, x1, y1] = to, W = x1 - x0, H = y1 - y0, per = 2 * (W + H), n = d.pts.length, t0 = performance.now(), dur = 300;
    const c0 = Math.atan2(d.pts[0][1] - (y0 + y1) / 2, d.pts[0][0] - (x0 + x1) / 2), turn = d.pts.reduce((s, p, i) => { const q = d.pts[i + 1]; return q ? s + (p[0] - x0) * (q[1] - y0) - (q[0] - x0) * (p[1] - y0) : s; }, 0) < 0 ? -1 : 1;
    const at = (s) => { s = ((s % per) + per) % per; if (s < W) return [x0 + s, y0]; s -= W; if (s < H) return [x1, y0 + s]; s -= H; if (s < W) return [x1 - s, y1]; return [x0, y1 - (s - W)]; };
    let best = 0, bd = 9; for (let i = 0; i < 64; i++) { const p = at((per * i) / 64), a = Math.abs(((Math.atan2(p[1] - (y0 + y1) / 2, p[0] - (x0 + x1) / 2) - c0 + 9.4248) % 6.2832) - 3.1416); if (a < bd) { bd = a; best = (per * i) / 64; } }
    (function f(now) {
      const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
      d.g.clearRect(0, 0, innerWidth, innerHeight);
      trail(d.g, d.pts.map((q, i) => { const r = at(best + (turn * per * i) / (n - 1)); return [q[0] + (r[0] - q[0]) * e, q[1] + (r[1] - q[1]) * e]; }), d.cols, p > 0.75 ? (1 - p) * 4 : 1);
      if (p < 1) requestAnimationFrame(f); else done();
    })(t0);
  }

  const pageOf = (e) => { const p = e.target.closest && e.target.closest(".pv-page"); return p && scroller.contains(p) ? p : null; };
  document.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !pdf() || e.metaKey || e.ctrlKey || e.shiftKey || !(on || e.altKey) || (e.target.closest && e.target.closest(".cc-bar, .cc-card, .pv-sticky, .fl, button, a, input, textarea"))) return;
    if ((PR.inkMode && PR.inkMode()) || (PR.regionMode && PR.regionMode()) || (PR.textMode && PR.textMode())) return;
    const p = pageOf(e); if (!p) return;
    e.preventDefault(); e.stopImmediatePropagation();
    close(); PR.closeSticky && PR.closeSticky();
    if (PR.hideLoupe) PR.hideLoupe();
    start(e, p); try { scroller.setPointerCapture(e.pointerId); } catch (x) { /* 沒有也畫得了 */ }
  }, true);
  document.addEventListener("mousedown", (e) => { if (D) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);  // 不要開始選字
  document.addEventListener("pointermove", (e) => {
    if (!D || e.pointerId !== D.id) return;
    for (const q of e.getCoalescedEvents ? e.getCoalescedEvents() : [e]) { const l = D.pts[D.pts.length - 1]; if (Math.hypot(q.clientX - l[0], q.clientY - l[1]) > 3) D.pts.push([q.clientX, q.clientY, performance.now()]); }
    D.moved = performance.now();
  }, true);
  async function end(e) {
    if (!D || e.pointerId !== D.id) return;
    const d = D; D = null; last = Date.now();
    body.classList.remove("circling"); PR.toggleCircle(false);
    e.preventDefault(); e.stopImmediatePropagation();
    const r = d.page.getBoundingClientRect(), n = +d.page.dataset.n, pts = d.pts.map(([x, y]) => [Math.max(0, Math.min(1, (x - r.left) / r.width)), Math.max(0, Math.min(1, (y - r.top) / r.height))]);
    let lines = [], fs = [];
    try { lines = (await PR.pageLines(n)).lines; fs = (await Promise.race([loadFigs(), new Promise((k) => setTimeout(() => k([]), 250))])).filter((f) => f.page === n); } catch (x) { /* 沒有文字層：照圈的範圍 */ }
    const got = PR.lassoRect(pts, lines, fs.map((f) => f.rect)), [x0, y0, x1, y1] = got.rect;
    settle(d, [r.left + x0 * r.width, r.top + y0 * r.height, r.left + x1 * r.width, r.top + y1 * r.height]);
    const text = lines.filter((l) => { const x = (l.x0 + l.x1) / 2, y = (l.y0 + l.y1) / 2; return y > y0 && y < y1 && Math.min(l.x1, x1) - Math.max(l.x0, x0) > 0.5 * Math.min(l.x1 - l.x0, x1 - x0) && x > x0 - 0.3; }).map((l) => l.t).join("\n");
    open({ node: d.page, page: n, rect: got.rect, kind: got.kind, text, label: ((fs.find((f) => f.rect.every((v, i) => Math.abs(v - got.rect[i]) < 1e-6)) || {}).label) || "" });
  }
  document.addEventListener("pointerup", end, true); document.addEventListener("pointercancel", (e) => { if (D && e.pointerId === D.id) { cancelAnimationFrame(D.raf); D.cv.remove(); D = null; body.classList.remove("circling"); } }, true);
  document.addEventListener("click", (e) => { if (Date.now() - last < 380 && e.target.closest && e.target.closest("#pageview .pv-page") && !e.target.closest(".cc-bar, .cc-card")) { e.stopPropagation(); e.preventDefault(); } }, true);

  /* ---------- 圈好的那一塊 ---------- */
  const mathy = (t) => /[=∑∫√∂∇≤≥≈∈±×·]|\\[a-z]+|[α-ωΑ-Ω]/.test(t) && t.replace(/\s/g, "").length < 260;
  const ai = () => PR.canChat && PR.canChat() && PR.feature("chat");
  const ACTS = () => [
    ["explain", "sparkle", PR.t("解釋"), ai()], ["trans", "en", PR.t("翻譯"), ai()], ["copy", "copy", C.text && C.kind === "text" && !mathy(C.text) ? PR.t("複製文字") : PR.t("擷取文字、公式與表格"), ai() || C.text],
    ["parts", "formula", PR.t("公式解析"), ai() && (mathy(C.text) || C.kind !== "fig")], ["pin", "pin", PR.t("釘選"), PR.pinRegion], ["desk", "browser", PR.t("固定在桌面"), PR.canDeskPin && PR.canDeskPin() && PR.pageCrop], ["note", "sticky", PR.t("新增筆記"), true], ["clip", "notepen", PR.t("加入筆記"), PR.excerptMenu && PR.store.mode === "server"],
  ].filter((a) => a[3]);
  function open(c) {
    close(); C = c;
    const [x0, y0, x1, y1] = c.rect, box = PR.el("div", { class: "cc-box" + (still() ? "" : " in") });
    Object.assign(box.style, { left: x0 * 100 + "%", top: y0 * 100 + "%", width: (x1 - x0) * 100 + "%", height: (y1 - y0) * 100 + "%" });
    const bar = PR.el("div", { class: "cc-bar", role: "toolbar" }, (ai() ? '<label class="cc-q">' + PR.icon("message", "sm") + '<input type="text" placeholder="' + PR.t("輸入問題…") + '" maxlength="600"></label>' : "") +
      ACTS().map(([k, i, t]) => '<button type="button" data-cc="' + k + '" title="' + t + '">' + PR.icon(i) + "</button>").join("") + '<button type="button" data-cc="x" title="' + PR.t("关闭") + '">' + PR.icon("x") + "</button>");
    c.dim = PR.el("div", { class: "cc-dim" }, "<i></i>"); c.dim.firstChild.style.cssText = box.style.cssText; c.node.append(c.dim, box, bar); c.node.classList.add("cc-on"); c.box = box; c.bar = bar; place(bar);
    const inp = bar.querySelector("input"); if (inp && matchMedia("(pointer: fine)").matches) inp.focus({ preventScroll: true });
  }
  function place(el) {  // 框的下面；下面放不下就上面；都放不下就壓在框裡的底部
    const [x0, y0, x1, y1] = C.rect, P = C.node, W = P.offsetWidth, H = P.offsetHeight, w = el.offsetWidth, h = el.offsetHeight, view = scroller.getBoundingClientRect(), pr = P.getBoundingClientRect();
    const top = (view.top - pr.top) + 56, bottom = (view.bottom - pr.top) - 64, under = y1 * H + 12, above = y0 * H - h - 12;
    const y = under + h <= Math.min(bottom, H + 40) || under + h - bottom < top - above ? Math.min(under, bottom - h) : Math.max(above, top), lo = (view.left - pr.left) + 10, hi = (view.right - pr.left) - w - 10;
    el.style.left = Math.max(lo, Math.min(hi, ((x0 + x1) / 2) * W - w / 2)) + "px"; el.style.top = y + "px";
  }
  function close() {
    if (!C) return;
    const c = C; C = null;
    if (c.ctrl) c.ctrl.abort();
    c.node.classList.remove("cc-on");
    [c.dim, c.box, c.bar, c.card].forEach((el) => { if (el) { el.classList.add("out"); setTimeout(() => el.remove(), still() ? 0 : 170); } });
  }
  PR.closeCircle = close; PR.circleNow = () => (C ? { page: C.page, rect: C.rect, kind: C.kind, text: C.text } : null);
  const anchor = () => (PR.blockAt && PR.blockAt((C.rect[0] + C.rect[2]) / 2, (C.rect[1] + C.rect[3]) / 2, C.page)) || null;
  function ask(q) {
    const c = C, note = { side: "pdf", page: c.page, region: c.rect.map((v) => +v.toFixed(4)), kind: "question", anchor: anchor() };
    close(); PR.startNote(note); PR.stickySend(q);
  }
  const closeup = (what, extra) => { const c = C; c.ctrl = new AbortController(); return PR.aiJob("/api/p/" + PR.pid + "/closeup/" + what, Object.assign({ page: c.page, rect: c.rect, text: c.text }, extra), { signal: c.ctrl.signal }); };
  function card(cls, html) {
    if (C.card) C.card.remove();
    const el = PR.el("div", { class: "cc-card " + cls }, html); C.node.append(el); C.card = el; C.bar.classList.add("away"); place(el); return el;
  }
  const HEAD = (title, acts) => '<header><b>' + title + '</b><span class="grow"></span>' + acts.map(([k, i, t]) => '<button type="button" data-cc="' + k + '" title="' + t + '">' + PR.icon(i, "sm") + "</button>").join("") + '<button type="button" data-cc="back" title="' + PR.t("关闭") + '">' + PR.icon("x", "sm") + "</button></header>";
  const busy = (title) => card("busy", HEAD(title, []) + '<div class="cc-wait"><i class="orb busy"></i></div>');
  const say = (text, msg) => navigator.clipboard.writeText(text).then(() => PR.toast(msg), () => PR.toast(PR.t("複製失敗")));

  async function doCopy(force) {
    const c = C;
    if (c.text && c.kind === "text" && !mathy(c.text) && !force) {  // 抽得到的字：馬上就好，不用問 AI；裡面有公式、表格再請它看圖抄
      const t = PR.pdfJoinLines(c.text.split("\n")); say(t, PR.t("已複製文字")); c.got = { kind: "text", md: t };
      card("got k-text", HEAD(PR.t("文字"), (ai() ? [["g-see", "eye", PR.t("辨識公式與表格")]] : []).concat([["g-md", "copy", PR.t("复制")], ["g-note", "notepen", PR.t("加入筆記")]])) + '<pre class="cc-src only" contenteditable="plaintext-only" spellcheck="false">' + PR.esc(t) + "</pre>"); return;
    }
    if (!ai()) { say(c.text, PR.t("已複製文字")); return close(); }
    busy(PR.t("擷取內容"));
    try {
      const d = await closeup("copy"); if (C !== c) return;
      const md = d.kind === "tex" ? "$$\n" + d.md + "\n$$" : d.md; c.got = Object.assign({ out: md }, d);
      say(d.kind === "tex" ? d.md : d.kind === "table" ? PR.tableTsv(d.md) : d.md, d.kind === "tex" ? PR.t("已複製 LaTeX") : d.kind === "table" ? PR.t("已複製表格") : PR.t("已複製文字"));
      card("got k-" + d.kind, HEAD({ tex: "LaTeX", table: PR.t("表格"), text: PR.t("文字"), mixed: PR.t("文字和公式") }[d.kind], (d.kind === "table" ? [["g-tsv", "sheet", PR.t("複製為試算表格式")]] : []).concat([["g-md", d.kind === "tex" ? "sigma" : "copy", d.kind === "tex" ? PR.t("複製 LaTeX") : PR.t("複製 Markdown")]], d.kind === "tex" ? [["g-parts", "formula", PR.t("公式解析")]] : [], [["g-note", "notepen", PR.t("加入筆記")]])) +
        '<div class="cc-see">' + PR.mdBlocks(md) + '</div><pre class="cc-src" contenteditable="plaintext-only" spellcheck="false">' + PR.esc(d.md) + "</pre>");
    } catch (e) { if (e.name !== "AbortError" && C === c) { PR.toast(PR.t("無法擷取：{msg}", { msg: PR.esc(e.message) })); back(); } }
  }
  /* 拆公式：每一塊一個顏色，滑過哪一塊、哪一塊的說明就亮起來（反過來也是） */
  const HUES = [258, 190, 32, 330, 142, 285, 75, 10];
  async function doParts(tex) {
    const c = C; busy(PR.t("公式解析"));
    try {
      const d = await closeup("parts", tex ? { tex } : {}); if (C !== c) return;
      const col = (i) => "--h:" + HUES[i % HUES.length], src = d.fits ? d.parts.map((p, i) => "\\htmlClass{cp cp-" + i + "}{" + p.tex + "}").join(" ") : d.tex;
      let math = ""; try { math = katex.renderToString(src, { displayMode: true, throwOnError: true, strict: "ignore", trust: (x) => x.command === "\\htmlClass" }); } catch (e) { math = PR.mdBlocks("$$\n" + d.tex + "\n$$"); }
      const el = card("parts", HEAD(PR.t("公式解析"), [["p-ask", "message", PR.t("繼續提問")], ["p-note", "notepen", PR.t("加入筆記")]]) + '<div class="cp-m">' + math + "</div>" + (d.say ? '<p class="cp-say">' + PR.esc(d.say) + "</p>" : "") +
        '<ol class="cp-l">' + d.parts.map((p, i) => '<li data-p="' + i + '" style="' + col(i) + '"><span class="cp-t">' + PR.md("$" + p.tex + "$") + "</span><span><b>" + PR.esc(p.name) + "</b>" + PR.md(p.say) + "</span></li>").join("") + "</ol>");
      el.querySelectorAll(".cp").forEach((x) => { const k = /cp-(\d+)/.exec(x.className); if (k) x.setAttribute("style", (x.getAttribute("style") || "") + ";" + col(+k[1])); });
      const lit = (k) => el.querySelectorAll(".cp, .cp-l li").forEach((x) => { const i = x.dataset.p || (/cp-(\d+)/.exec(x.className) || [])[1]; x.classList.toggle("lit", k != null && +i === +k); x.classList.toggle("dim", k != null && +i !== +k); });
      el.addEventListener("pointerover", (e) => { const p = e.target.closest("[data-p]"), x = e.target.closest(".cp"); lit(p ? p.dataset.p : x ? /cp-(\d+)/.exec(x.className)[1] : null); }); el.addEventListener("pointerleave", () => lit(null));
      c.parts = d; place(el);
    } catch (e) { if (e.name !== "AbortError" && C === c) { PR.toast(PR.t("無法解析：{msg}", { msg: PR.esc(e.message) })); back(); } }
  }
  function back() { if (!C) return; if (C.ctrl) { C.ctrl.abort(); C.ctrl = null; } if (C.card) { C.card.remove(); C.card = null; } C.bar.classList.remove("away"); place(C.bar); }
  const toNote = (md, at, region) => { const c = C; PR.excerptMenu({ side: "pdf", page: c.page }, at, { md: md + "\n\n" + PR.sourceLine(c.page), region }); };

  document.addEventListener("click", (e) => {
    if (!C || !e.target.closest) return;
    const b = e.target.closest("[data-cc]"); if (!b || !(C.bar.contains(b) || (C.card && C.card.contains(b)))) return;
    e.stopPropagation(); e.preventDefault();
    const c = C, k = b.dataset.cc;
    if (k === "x") close(); else if (k === "back") { if (c.card && c.card.classList.contains("busy")) back(); else close(); }
    else if (k === "explain") ask(c.kind === "fig" ? PR.t("說明這張圖表的結論與判讀方式。") : PR.t("說明這個區域的內容與重點。"));
    else if (k === "trans") { if (c.text.trim().length > 1) { const s = { side: "pdf", page: c.page, rects: [c.rect], quote: PR.pdfJoinLines(c.text.split("\n")), anchor: anchor() }; close(); PR.translateSelection(s); } else ask(PR.t("將這個區域的文字翻譯成繁體中文，保留原本的排列。")); }
    else if (k === "copy") doCopy(); else if (k === "parts") doParts(); else if (k === "g-parts") doParts(c.got.md); else if (k === "g-see") doCopy(true);
    else if (k === "pin") { PR.pinRegion(c.page, c.rect); close(); }
    else if (k === "desk") { close(); PR.pageCrop(c.page, c.rect).then((x) => PR.deskPin(x, c.label || PR.t("第 {page} 頁", { page: c.page }), "/read/" + PR.pid + "#page=" + c.page)); }
    else if (k === "note") { const n = { side: "pdf", page: c.page, region: c.rect.map((v) => +v.toFixed(4)), kind: "note", anchor: anchor() }; close(); PR.startNote(n); }
    else if (k === "clip") toNote("![" + (c.label || PR.t("第 {page} 頁", { page: c.page })) + "](region:0)", b, { page: c.page, rect: c.rect });
    else if (k === "g-md") say(c.card.querySelector(".cc-src").textContent, PR.t("已复制")); else if (k === "g-tsv") say(PR.tableTsv(c.card.querySelector(".cc-src").textContent), PR.t("已复制"));
    else if (k === "g-note") toNote(c.got.kind === "tex" ? "$$\n" + c.card.querySelector(".cc-src").textContent.trim() + "\n$$" : c.card.querySelector(".cc-src").textContent.trim(), b);
    else if (k === "p-note") toNote("$$\n" + c.parts.tex + "\n$$\n\n" + (c.parts.say ? c.parts.say + "\n\n" : "") + c.parts.parts.map((p) => "- $" + p.tex + "$ **" + p.name + "**：" + p.say).join("\n"), b);  // i18n-ok 標點
    else if (k === "p-ask") ask(PR.t("說明這條公式的設計理由，以及移除各項的影響。"));
  }, true);
  document.addEventListener("input", (e) => {  // 改抄下來的原始碼：上面的樣子跟著變
    if (!C || !C.card || !e.target.classList.contains("cc-src")) return;
    const t = e.target.textContent, see = C.card.querySelector(".cc-see"); if (see) see.innerHTML = PR.mdBlocks(C.got.kind === "tex" ? "$$\n" + t + "\n$$" : t);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && (D || on || C)) { e.preventDefault(); e.stopImmediatePropagation(); if (D) { cancelAnimationFrame(D.raf); D.cv.remove(); D = null; body.classList.remove("circling"); } else if (C && C.card) back(); else if (C) close(); PR.toggleCircle(false); return; }
    if (C && e.key === "Enter" && !e.isComposing && C.bar.contains(e.target) && e.target.matches("input, textarea")) { e.preventDefault(); e.stopImmediatePropagation(); const q = e.target.value.trim(); ask(q || PR.t("說明這個區域的內容與重點。")); }
  }, true);
  document.addEventListener("mousedown", (e) => { if (C && e.target.closest && !e.target.closest(".cc-bar, .cc-card, .cc-box, #ctxmenu, .menu, #toast, #tip")) close(); }, true);
  /* 按住 ⌥ 的時候游標先變成筆（放大鏡見 loupe.js） */
  addEventListener("keydown", (e) => { if (e.key === "Alt" && !held && pdf()) { held = true; body.classList.add("alt-down"); } }); addEventListener("keyup", (e) => { if (e.key === "Alt") { held = false; body.classList.remove("alt-down"); } }); addEventListener("blur", () => { held = false; body.classList.remove("alt-down"); });
})(window.PR);
