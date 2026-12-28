/* 專心讀：
   - 閱讀尺（F）：只亮正在讀的那幾行，其他壓暗。跟著游標走，會自己吸到最近的一行（雙欄的論文只亮那一欄）；
     ↑↓ 一行一行往下讀，讀到底自己翻頁。底下的小膠囊調一次亮幾行、壓多暗。
   - 沉浸（Z）：分頁列、工具列、側欄全部收起來，只剩頁面；滑鼠靠近上下緣才暫時出現。
   - 自動捲動（⇧↓）：照自己的速度慢慢往下，滑鼠一動滾輪就讓你，放開再接著走。
   - 頁面亮度、暖度：白底的投影片晚上刺眼時調（只調頁面，不動整個畫面）。
   壓暗用四片純色的板子（transform 縮放），不重畫頁面。PR.rulerBand 是純函式（tests/test_focus.cjs）。 */
(function (PR) {
  "use strict";
  /* 一頁的行（{x0,y0,x1,y1}，0–1）裡，離 (x, y) 最近的那一行開始往下 count 行；回傳 {i, box}。
     同一欄才算下一行（水平要重疊一半），距離超過三行高就停（換段、圖） */
  PR.rulerBand = function (lines, x, y, count) {
    let best = -1, dist = Infinity;
    lines.forEach((l, i) => {
      const dy = y < l.y0 ? l.y0 - y : y > l.y1 ? y - l.y1 : 0, dx = x < l.x0 ? l.x0 - x : x > l.x1 ? x - l.x1 : 0, d = dy * 3 + dx;
      if (d < dist) { dist = d; best = i; }
    });
    return best < 0 ? null : { i: best, box: PR.rulerFrom(lines, best, count) };
  };
  PR.rulerFrom = function (lines, i, count) {
    const a = lines[i], box = [a.x0, a.y0, a.x1, a.y1];
    let last = a;
    for (let k = i + 1, n = 1; k < lines.length && n < count; k++) {
      const l = lines[k], over = Math.min(l.x1, box[2]) - Math.max(l.x0, box[0]);
      if (over < 0.4 * Math.min(l.x1 - l.x0, box[2] - box[0])) continue;
      if (l.y0 < last.y0 || l.y0 - last.y1 > 3 * (last.y1 - last.y0)) break;
      if (Math.abs(l.y0 - last.y0) > 0.4 * (last.y1 - last.y0)) n++;
      if (n > count) break;
      box[0] = Math.min(box[0], l.x0); box[1] = Math.min(box[1], l.y0); box[2] = Math.max(box[2], l.x1); box[3] = Math.max(box[3], l.y1);
      last = l;
    }
    return box;
  };
  if (typeof document === "undefined" || !document.body || !PR.$ || !PR.$(".pv-scroll")) return;
  const S = PR.state, KEY = "easyread-focus", body = document.body;
  const st = Object.assign({ rows: 2, dark: 62, speed: 3, light: 100, warm: 0 }, PR.ls.get(KEY, null) || {});
  const save = () => PR.ls.set(KEY, st);
  const pdf = () => PR.pdfMain && PR.pdfMain();
  const scroller = () => PR.$(".pv-scroll");
  const typing = (e) => !!(e.target.closest && e.target.closest("textarea, input, select, [contenteditable]"));

  /* ---------- 小膠囊：閱讀尺、自動捲動共用 ---------- */
  let pill = null;
  function drawPill() {
    const want = ruler || rolling;
    if (!want) { if (pill) { const p = pill; pill = null; p.classList.remove("open"); setTimeout(() => p.remove(), 240); } return; }
    if (!pill) { pill = PR.el("div", { class: "fr-pill" }); (pdf() ? PR.$("#pageview") : body).append(pill); requestAnimationFrame(() => pill && pill.classList.add("open")); }
    const step = (k, v, title) => '<span class="fr-step" title="' + PR.esc(title) + '"><button data-fr="' + k + '-" aria-label="' + PR.esc(PR.t("少一點")) + '">−</button><b>' + v + '</b><button data-fr="' + k + '+" aria-label="' + PR.esc(PR.t("多一點")) + '">+</button></span>';
    pill.innerHTML = (ruler ? PR.icon("rulerline", "sm") + step("rows", PR.t("{n} 行", { n: st.rows }), PR.t("一次亮幾行")) + '<input type="range" class="look-range" data-fr="dark" min="20" max="92" value="' + st.dark + '" style="--p:' + Math.round((st.dark - 20) / 0.72) + '%" title="' + PR.esc(PR.t("其他地方壓多暗")) + '">' : "") +
      (ruler && rolling ? "<s></s>" : "") +
      (rolling ? '<button data-fr="pause" title="' + PR.esc(rollHold === Infinity ? PR.t("繼續") : PR.t("暫停")) + '">' + PR.icon(rollHold === Infinity ? "play" : "pause", "sm") + "</button>" + step("speed", st.speed + "×", PR.t("捲多快")) : "") +
      '<button data-fr="off" title="' + PR.esc(PR.t("關掉（Esc）")) + '">' + PR.icon("x", "sm") + "</button>";
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".fr-pill button[data-fr]");
    if (!b) return;
    e.stopPropagation();
    const k = b.dataset.fr;
    if (k === "off") { PR.toggleRuler(false); PR.toggleRoll(false); return; }
    if (k === "pause") { rollHold = rollHold === Infinity ? 0 : Infinity; return drawPill(); }
    const d = k.endsWith("+") ? 1 : -1;
    if (k.startsWith("rows")) { st.rows = Math.max(1, Math.min(9, st.rows + d)); place(true); }
    if (k.startsWith("speed")) st.speed = Math.max(1, Math.min(9, st.speed + d));
    save(); drawPill();
  }, true);
  document.addEventListener("input", (e) => {
    if (!e.target.closest || !e.target.closest(".fr-pill")) return;
    st.dark = +e.target.value; e.target.style.setProperty("--p", Math.round((st.dark - 20) / 0.72) + "%"); save();
    if (ov) ov.style.opacity = st.dark / 100;
  });

  /* ---------- 閱讀尺 ---------- */
  let ruler = false, ov = null, ring = null, at = null, mouse = null, artLines = null;  // at：{page, i, lines} 或文章的 {i, lines}
  const area = () => (pdf() ? scroller() : PR.$("#stage")).getBoundingClientRect();
  PR.rulerOn = () => ruler;
  PR.toggleRuler = function (on) {
    on = on == null ? !ruler : !!on;
    if (on === ruler) return;
    ruler = on;
    body.classList.toggle("ruler-on", on);
    if (on) {
      ov = PR.el("div", { class: "fr-shade" }, "<i></i><i></i><i></i><i></i>"); ring = PR.el("div", { class: "fr-ring" });
      ov.style.opacity = "0";
      body.append(ov, ring);
      requestAnimationFrame(() => { if (ov) ov.style.opacity = st.dark / 100; });
      at = null;
      const r = area();
      if (!mouse || mouse.y < r.top || mouse.y > r.bottom) mouse = { x: r.left + r.width / 2, y: r.top + r.height * 0.36 };
      snap();
    } else {
      const a = ov, b = ring; ov = ring = null; at = null; artLines = null;
      a.style.opacity = "0"; b.classList.remove("on"); setTimeout(() => { a.remove(); b.remove(); }, 220);
    }
    drawPill(); PR.emit("tools");
  };
  async function linesOf(n) { try { return (await PR.pageLines(n)).lines.filter((l) => l.t.trim()); } catch (e) { return []; } }
  function articleLines() {  // 文章：看得到的段落裡一行一行的框（捲動、改字級就重量）
    const out = [];
    for (const b of PR.$$("#paper > .blk, #paper > .paper-head")) {
      const r = b.getBoundingClientRect();
      if (r.bottom < -40 || r.top > innerHeight + 200) continue;
      const g = document.createRange(); g.selectNodeContents(b);
      for (const q of g.getClientRects()) {
        if (q.width < 6 || q.height < 6) continue;
        const l = out[out.length - 1];
        if (l && q.top < l.y1 - q.height * 0.35 && q.bottom > l.y0 + q.height * 0.35) { l.x0 = Math.min(l.x0, q.left); l.x1 = Math.max(l.x1, q.right); l.y0 = Math.min(l.y0, q.top); l.y1 = Math.max(l.y1, q.bottom); }
        else out.push({ x0: q.left, y0: q.top, x1: q.right, y1: q.bottom });
      }
    }
    return out;
  }
  let snapSeq = 0;
  async function snap() {  // 游標在哪一行
    if (!ruler || !mouse) return;
    const seq = ++snapSeq;
    if (!pdf()) {
      artLines = artLines || articleLines();
      const hit = PR.rulerBand(artLines, mouse.x, mouse.y, st.rows);
      if (hit) { at = { i: hit.i, lines: artLines }; place(); }
      return;
    }
    const el = document.elementsFromPoint(mouse.x, mouse.y).find((x) => x.classList && x.classList.contains("pv-page"));
    if (!el) return;
    const page = +el.dataset.n, lines = await linesOf(page);
    if (seq !== snapSeq || !ruler) return;
    const r = el.getBoundingClientRect(), hit = PR.rulerBand(lines, (mouse.x - r.left) / r.width, (mouse.y - r.top) / r.height, st.rows);
    if (hit) { at = { page, i: hit.i, lines }; place(); }
  }
  function place(still) {  // 照 at 擺板子
    if (!ruler || !at || !ov) return;
    const A = area(), b = PR.rulerFrom(at.lines, Math.min(at.i, at.lines.length - 1), st.rows);
    let x0 = b[0], y0 = b[1], x1 = b[2], y1 = b[3];
    if (at.page) {
      const p = (PR.pageNodes()[at.page - 1] || {}).node;
      if (!p) return;
      const r = p.getBoundingClientRect();
      x0 = r.left + x0 * r.width; x1 = r.left + x1 * r.width; y0 = r.top + y0 * r.height; y1 = r.top + y1 * r.height;
    }
    const px = 10, py = Math.min(9, (y1 - y0) / Math.max(1, st.rows) * 0.34);
    x0 = Math.max(A.left, x0 - px); x1 = Math.min(A.right, x1 + px); y0 = Math.max(A.top, Math.min(A.bottom, y0 - py)); y1 = Math.max(A.top, Math.min(A.bottom, y1 + py));
    const set = (el, x, y, w, h) => { el.style.transform = "translate(" + x + "px," + y + "px) scale(" + Math.max(0, w) + "," + Math.max(0, h) + ")"; };
    const [t, l, r, bt] = ov.children;
    ov.classList.toggle("glide", !still); ring.classList.toggle("glide", !still);
    set(t, A.left, A.top, A.width, y0 - A.top); set(bt, A.left, y1, A.width, A.bottom - y1);
    set(l, A.left, y0, x0 - A.left, y1 - y0); set(r, x1, y0, A.right - x1, y1 - y0);
    Object.assign(ring.style, { transform: "translate(" + x0 + "px," + y0 + "px)", width: x1 - x0 + "px", height: y1 - y0 + "px" });
    ring.classList.toggle("on", y1 - y0 > 4);
  }
  const snapSoon = PR.throttle(snap, 40);
  document.addEventListener("mousemove", (e) => { mouse = { x: e.clientX, y: e.clientY }; if (ruler && !e.target.closest(".fr-pill, .side-panel:not(#pageview), #bar")) snapSoon(); if (zen) edge(e); }, { passive: true });
  const moved = () => { if (!ruler) return; if (at && at.page) place(true); else { artLines = null; snap(); } };
  scroller().addEventListener("scroll", moved, { passive: true });
  window.addEventListener("scroll", moved, { passive: true });
  window.addEventListener("resize", () => { artLines = null; moved(); });
  async function step(d) {  // ↑↓：下一行（跳過同一行的別段；頁尾接下一頁）
    if (!at) return snap();
    const cur = PR.rulerFrom(at.lines, at.i, st.rows);
    let i = at.i + d;
    if (d > 0) while (at.lines[i] && at.lines[i].y0 < cur[3] - 0.3 * (at.lines[i].y1 - at.lines[i].y0) && at.lines[i].y0 >= at.lines[at.i].y0 && Math.min(at.lines[i].x1, cur[2]) > Math.max(at.lines[i].x0, cur[0])) i++;
    else i = Math.max(-1, at.i - st.rows);
    if (!at.page) {
      i = Math.max(0, Math.min(at.lines.length - 1, i));
      const y = at.lines[i].y0 - innerHeight * 0.36;
      at.i = i; place();
      if (Math.abs(y) > 4) { mouse = { x: (at.lines[i].x0 + at.lines[i].x1) / 2, y: innerHeight * 0.36 + 6 }; window.scrollBy({ top: y, behavior: "smooth" }); }
      return;
    }
    if (i < 0 || i >= at.lines.length) {
      const page = at.page + (d > 0 ? 1 : -1), lines = PR.pageNodes()[page - 1] ? await linesOf(page) : [];
      if (!lines.length) return;
      at = { page, lines, i: d > 0 ? 0 : Math.max(0, lines.length - st.rows) };
    } else at.i = i;
    const sc = scroller(), p = PR.pageNodes()[at.page - 1].node.getBoundingClientRect(), y = p.top + at.lines[at.i].y0 * p.height - (sc.getBoundingClientRect().top + sc.clientHeight * 0.38);
    place();
    if (Math.abs(y) > 2) sc.scrollBy({ top: y, behavior: "smooth" });
  }

  /* ---------- 自動捲動 ---------- */
  let rolling = false, rollRaf = 0, rollHold = 0, rollAcc = 0, rollT = 0;
  PR.rollOn = () => rolling;
  PR.toggleRoll = function (on) {
    on = on == null ? !rolling : !!on;
    if (on === rolling) return;
    rolling = on; rollHold = 0; rollAcc = 0; rollT = 0;
    if (on) rollRaf = requestAnimationFrame(rollStep); else cancelAnimationFrame(rollRaf);
    drawPill(); PR.emit("tools");
  };
  function rollStep(t) {
    if (!rolling) return;
    rollRaf = requestAnimationFrame(rollStep);
    const dt = rollT ? Math.min(60, t - rollT) : 16;
    rollT = t;
    if (Date.now() < rollHold || document.hidden) return;
    rollAcc += dt / 1000 * (8 + st.speed * st.speed * 3.2);
    const px = Math.floor(rollAcc);
    if (!px) return;
    rollAcc -= px;
    const sc = pdf() ? scroller() : document.scrollingElement, was = sc.scrollTop;
    sc.scrollTop = was + px;
    if (sc.scrollTop === was) PR.toggleRoll(false);  // 到底了
  }
  const yieldRoll = () => { if (rolling && rollHold !== Infinity) rollHold = Date.now() + 1400; };
  ["wheel", "pointerdown", "touchmove"].forEach((ev) => document.addEventListener(ev, (e) => { if (!(e.target.closest && e.target.closest(".fr-pill"))) yieldRoll(); }, { passive: true }));

  /* ---------- 沉浸 ---------- */
  let zen = false;
  const root = () => { try { return window.frameElement ? window.parent.document.documentElement : null; } catch (e) { return null; } };
  PR.zenOn = () => zen;
  PR.toggleZen = function (on) {
    on = on == null ? !zen : !!on;
    if (on === zen) return;
    zen = on;
    if (on) { PR.zenSide = PR.side; if (PR.side && PR.openSide) PR.openSide(null); if (PR.toggleDrawer && body.classList.contains("nav-open")) { PR.zenNav = true; PR.toggleNav(); } }
    body.classList.toggle("zen", on); body.classList.remove("zen-top", "zen-low");
    const r = root();
    if (r) r.classList.toggle("zen", on);
    if (!on) { if (PR.zenNav) { PR.zenNav = false; PR.toggleNav(); } if (PR.zenSide) PR.openSide(PR.zenSide); PR.zenSide = null; }
    if (on) PR.toast(PR.t("沉浸閱讀：按 <kbd>Z</kbd> 或 <kbd>Esc</kbd> 離開"), null, 2200);
    PR.emit("tools");
    requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
  };
  function edge(e) { body.classList.toggle("zen-top", e.clientY < 46 || (body.classList.contains("zen-top") && e.clientY < 70)); body.classList.toggle("zen-low", e.clientY > innerHeight - 90); }
  window.addEventListener("pagehide", () => { const r = root(); if (zen && r) r.classList.remove("zen"); });
  PR.on("tab-hidden", () => { const r = root(); if (r) r.classList.remove("zen"); });
  document.addEventListener("visibilitychange", () => { const r = root(); if (r && zen) r.classList.toggle("zen", !document.hidden); });

  /* ---------- 頁面亮度、暖度 ---------- */
  PR.pageLight = () => ({ light: st.light, warm: st.warm });
  PR.setPageLight = function (o) {
    if (o.light != null) st.light = Math.max(35, Math.min(100, Math.round(o.light)));
    if (o.warm != null) st.warm = Math.max(0, Math.min(100, Math.round(o.warm)));
    save(); applyLight();
  };
  function applyLight() {
    const sc = scroller(), a = (100 - st.light) / 100, w = st.warm / 100 * 0.3;
    sc.classList.toggle("tinted", a > 0 || w > 0);
    // 兩層半透明疊成一層：先暖再暗
    const A = 1 - (1 - a) * (1 - w), k = A ? (1 - a) * w / A : 0;
    sc.style.setProperty("--tint", "rgba(" + [255, 158, 64].map((c) => Math.round(c * k)).join(",") + "," + A.toFixed(3) + ")");
  }
  applyLight();

  document.addEventListener("keydown", (e) => {
    if (typing(e) || e.metaKey || e.ctrlKey || e.altKey || (PR.presenting && PR.presenting()) || (PR.wallOpen && PR.wallOpen()) || (PR.inkMode && PR.inkMode())) return;
    if (e.key === "Escape" && (ruler || rolling || zen)) { if (ruler || rolling) { PR.toggleRuler(false); PR.toggleRoll(false); } else PR.toggleZen(false); e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (e.key === "ArrowDown" && e.shiftKey) { e.preventDefault(); e.stopImmediatePropagation(); return PR.toggleRoll(); }
    if (ruler && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); e.stopImmediatePropagation(); step(e.key === "ArrowDown" ? 1 : -1); }
  }, true);
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR);
