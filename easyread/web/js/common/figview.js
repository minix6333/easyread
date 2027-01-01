/* 回答和筆記裡的圖共用的兩件事——
   1. 論文原圖（```fig 區塊，visuals.py）：從那一頁截出那一塊，點一下到那一頁。回答寫完時伺服器會補上「@文件 頁碼 位置」；
      還在寫的時候先用這份文件的圖表清單找，找到就先放上來。
   2. 放大看：滑到任何一張圖，右上角有一顆；打開之後滾輪放大縮小、拖著走，Esc 或點旁邊關掉。 */
(function (PR) {
  "use strict";
  const esc = (s) => PR.esc(String(s == null ? "" : s)), t = (s, v) => PR.t(s, v), still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  PR.figParse = function (src) {
    const o = { name: "", look: "", at: null };
    for (const raw of String(src || "").split("\n")) {
      const s = raw.trim(); let m; if (!s) continue;
      if ((m = /^@([0-9a-f]{6,40})\s+(\d+)\s+([\d.,]+)$/.exec(s))) { const r = m[3].split(",").map(Number); if (r.length === 4 && r.every((v) => v >= 0 && v <= 1)) o.at = { id: m[1], page: +m[2], rect: r }; }
      else if ((m = /^看\s*[:：]\s*(.*)$/.exec(s))) o.look = m[1]; else if (!o.name) o.name = s.slice(0, 60);
    }
    return o;
  };
  const RO = { i: 1, v: 5, x: 10, l: 50 }, arab = (s) => (/^[ivxl]+$/.test(s) ? String(Array.from(s).map((c) => RO[c]).reduce((a, v, i, q) => a + (v < (q[i + 1] || 0) ? -v : v), 0)) : s);
  const key = (s) => { const m = /^\s*(fig(?:ure)?s?\b\.?|[圖图]|tab(?:le)?s?\b\.?|表)\s*([a-z]?\.?\d+(?:\.\d+)*|[ivxl]+\b|[a-z]\b)/i.exec(String(s || "")); return m ? (/^[f圖图]/i.test(m[1]) ? "f" : "t") + arab(m[2].toLowerCase()) : ""; };
  let list = null, loading = null;
  const load = () => loading || (loading = (PR.pid && PR.store && PR.store.mode === "server" ? PR.api("/api/p/" + PR.pid + "/gallery").then((d) => (list = d.items || [])) : Promise.resolve((list = []))).catch(() => { loading = null; return []; }));
  const size = (id, n) => { const p = PR.pid === id && PR.state && PR.state.paper && ((PR.state.paper.meta || {}).pages || [])[n - 1]; return p && p.w ? p : null; };
  const src = (at, w) => "/p/" + at.id + "/pages/page-" + String(at.page).padStart(3, "0") + ".webp?w=" + w + "&v=2";
  function picture(at, w) {
    const [a, b, c, d] = at.rect, m = size(at.id, at.page), pc = (v) => (v * 100).toFixed(2) + "%";
    return '<a class="of-i" href="/read/' + at.id + "?page=" + at.page + '" data-of="' + at.page + "|" + at.id + "|" + b + '"><img alt="" decoding="async" draggable="false" src="' + esc(src(at, w || 1600)) + '" style="object-view-box:inset(' + [b, 1 - c, 1 - d, a].map(pc).join(" ") + ")" + (m ? ";aspect-ratio:" + (((c - a) * m.w) / ((d - b) * m.h)).toFixed(4) : "") + '"></a>';
  }
  PR.figHtml = function (text) {
    const o = PR.figParse(text); if (!o.name && !o.at) return "";
    if (!o.at && list) { const k = key(o.name), g = k && list.find((x) => key(x.label) === k), p = /^(?:p\.?|第)\s*(\d+)/i.exec(o.name); o.at = g ? { id: PR.pid, page: g.page, rect: g.rect } : p && PR.pid ? { id: PR.pid, page: +p[1], rect: [0, 0, 1, 1] } : null; }
    if (!o.at) { if (!list) load().then((x) => { if (x.length) again(); }); return '<figure class="md-orig wait" data-src="' + esc(text) + '"><figcaption><b>' + esc(o.name) + "</b>" + (o.look ? PR.md(o.look, { cite: false, xref: false }) : "") + "</figcaption></figure>"; }
    return '<figure class="md-orig">' + picture(o.at) + "<figcaption><b>" + esc(o.name) + "</b>" + (o.look ? PR.md(o.look, { cite: false, xref: false }) : "") + "</figcaption></figure>";
  };
  const again = () => document.querySelectorAll(".md-orig.wait").forEach((f) => { const h = document.createElement("div"); h.innerHTML = PR.figHtml(f.dataset.src); const n = h.firstElementChild; if (n && !n.classList.contains("wait")) { f.replaceWith(n); if (PR.emit) PR.emit("flow-drawn", [n]); } });
  if (typeof document === "undefined" || !document.addEventListener) return;
  document.addEventListener("load", (e) => { const f = e.target.tagName === "IMG" && e.target.closest(".md-orig"); if (f && PR.emit) PR.emit("flow-drawn", [f]); }, true);  // 高度變了：卡片要重新疊放

  /* ---------- 太長的公式 ----------
     側欄、卡片、窄的筆記裡，一行公式常常比欄位寬：縮到剛好放得下（最小七成），真的還是放不下才左右捲。看得到的才量，寬度變了再量一次 */
  if (typeof IntersectionObserver !== "undefined" && typeof ResizeObserver !== "undefined" && typeof MutationObserver !== "undefined") {
    const fit = (d) => { const k = d.firstElementChild, box = d.parentElement; if (!k || !box) return; k.style.fontSize = ""; const w = box.clientWidth, n = k.scrollWidth; if (!w || n <= w + 1) return; const em = parseFloat(getComputedStyle(k).fontSize); k.style.fontSize = Math.max(em * 0.7, (em * (w - 2)) / n).toFixed(2) + "px"; };
    const ro = new ResizeObserver((list) => list.forEach((x) => { const d = x.target.querySelector(":scope > .katex-display"), w = Math.round(x.contentRect.width); if (d && x.target._fw !== w) { x.target._fw = w; fit(d); } }));
    const io = new IntersectionObserver((list) => list.forEach((x) => { if (x.isIntersecting && x.target.parentElement) { io.unobserve(x.target); ro.observe(x.target.parentElement); } }), { rootMargin: "240px" }), seen = new WeakSet();
    let due = false;
    const scan = () => { due = false; document.querySelectorAll(".katex-display").forEach((d) => { if (!seen.has(d)) { seen.add(d); io.observe(d); } }); };
    new MutationObserver((list) => { if (!due && list.some((m) => m.addedNodes.length)) { due = true; requestAnimationFrame(scan); } }).observe(document.documentElement, { childList: true, subtree: true });
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", scan); else scan();
  }

  /* ---------- 放大看 ---------- */
  const FIG = ".md-flow, .md-chart, .md-orig, .md-viz"; let btn = null, Z = null;
  document.addEventListener("mouseover", (e) => {
    const f = e.target.closest && e.target.closest(FIG); if (!f || f.closest(".figz") || f.classList.contains("wait")) return;
    if (!btn) { btn = document.createElement("button"); btn.type = "button"; btn.className = "fig-zoom"; btn.contentEditable = "false"; btn.title = t("放大"); btn.setAttribute("aria-label", t("放大")); btn.innerHTML = PR.icon("expand"); }
    if (btn.parentElement !== f) f.append(btn);
  });
  const apply = (fast) => { const m = Z.in; m.style.transition = fast ? "none" : "transform .42s cubic-bezier(.22,.9,.24,1)"; m.style.transform = "translate(" + Z.x + "px," + Z.y + "px) scale(" + Z.k + ")"; };
  const zoom = (k, cx, cy, fast) => { k = Math.max(0.6, Math.min(5, k)); const r = Z.el.getBoundingClientRect(), x = cx - r.left - r.width / 2, y = cy - r.top - r.height / 2; Z.x = x - ((x - Z.x) * k) / Z.k; Z.y = y - ((y - Z.y) * k) / Z.k; Z.k = k; apply(fast); };
  function close() {
    if (!Z) return; const z = Z; Z = null; removeEventListener("keydown", keys, true);
    const r = z.from.isConnected && z.from.getBoundingClientRect(), b = z.in.getBoundingClientRect();
    if (still() || !r || !r.width) return z.el.remove();
    z.el.classList.add("bye"); const k = r.width / b.width; z.in.style.transition = "none";
    z.in.animate([{ transform: z.in.style.transform }, { transform: "translate(" + (r.left + r.width / 2 - innerWidth / 2) + "px," + (r.top + r.height / 2 - innerHeight / 2) + "px) scale(" + z.k * k + ")", opacity: 0.2 }], { duration: 300, easing: "cubic-bezier(.4,0,.2,1)", fill: "forwards" }).onfinish = () => z.el.remove();
  }
  const keys = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); } else if (/^[+=\-0]$/.test(e.key) && !e.metaKey && !e.ctrlKey) { e.preventDefault(); if (e.key === "0") { Z.x = Z.y = 0; Z.k = 1; apply(); } else zoom(Z.k * (e.key === "-" ? 0.8 : 1.25), innerWidth / 2, innerHeight / 2); } };
  /* 固定在桌面：圖變成一個永遠在最上面的小視窗（桌面版，electron/sprite.cjs），切到別的程式也看得到 */
  const desk = () => { try { const d = window.top.easyreadDesktop; return d && d.sprite ? d : null; } catch (e) { return null; } };
  PR.deskPin = (blob, title, go) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(desk().sprite("clip", { image: r.result, title, go })); r.readAsDataURL(blob); }); PR.canDeskPin = () => !!desk();
  PR.figZoom = function (f) {
    if (Z) close();
    const el = document.createElement("div"); el.className = "figz"; el.innerHTML = '<div class="figz-in"></div><button type="button" class="figz-x" title="' + esc(t("關閉")) + '" aria-label="' + esc(t("關閉")) + '">' + PR.icon("x") + "</button>";
    const box = el.firstElementChild, c = f.cloneNode(true); c.querySelectorAll(".fig-zoom").forEach((x) => x.remove()); c.setAttribute("data-still", ""); c.classList.remove("hot", "at");
    if (c.classList.contains("md-orig")) { const im = c.querySelector("img"); if (im) im.src = im.src.replace(/w=\d+/, "w=2400"); }
    box.append(c); document.body.append(el);
    if (c.classList.contains("md-flow")) { c.dataset.variant = "?"; c.style.width = Math.min(innerWidth - 120, 1500) + "px"; PR.renderFlow(c); const m = c.querySelector(".mf"); if (m) { m.style.zoom = ""; c.style.width = Math.min(innerWidth - 120, m.offsetWidth + 60) + "px"; } }
    const fitK = () => Math.min((innerWidth - 100) / box.offsetWidth, (innerHeight - 90) / box.offsetHeight, 2.4);
    Z = { el, in: box, from: f, x: 0, y: 0, k: 1 };
    const go = (k) => { Z.k = k; const r = f.getBoundingClientRect(); apply(true); if (!still()) box.animate([{ transform: "translate(" + (r.left + r.width / 2 - innerWidth / 2) + "px," + (r.top + r.height / 2 - innerHeight / 2) + "px) scale(" + r.width / box.offsetWidth + ")" }, { transform: box.style.transform }], { duration: 460, easing: "cubic-bezier(.2,.9,.22,1)" }); };
    go(Math.max(0.3, fitK())); addEventListener("keydown", keys, true); return el;
  };
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".fig-zoom"); if (b) { e.preventDefault(); e.stopPropagation(); return PR.figZoom(b.parentElement); }
    if (Z && Z.el.contains(e.target)) { if (Z.drag) { Z.drag = false; e.preventDefault(); return e.stopPropagation(); } if (!e.target.closest(".figz-in") || e.target.closest(".figz-x")) { e.preventDefault(); e.stopPropagation(); return close(); } }
    const a = e.target.closest && e.target.closest("[data-of]"); if (!a || e.metaKey || e.ctrlKey || e.shiftKey) return;
    const [page, id, y] = a.dataset.of.split("|"); e.preventDefault(); close();
    if (id === PR.pid && PR.pdfGoto) { if (PR.rememberPdfSpot) PR.rememberPdfSpot(); return PR.pdfGoto(+page, +y); }
    const o = (window.parent !== window && window.parent.easyreadOpen) || window.easyreadOpen; if (o) o("/read/" + id + "?page=" + page); else window.open("/read/" + id + "?page=" + page, "_blank");
  }, true);
  document.addEventListener("wheel", (e) => { if (!Z || !Z.el.contains(e.target)) return; e.preventDefault(); if (e.ctrlKey || e.metaKey || !e.deltaX) zoom(Z.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0022)), e.clientX, e.clientY, true); else { Z.x -= e.deltaX; Z.y -= e.deltaY; apply(true); } }, { passive: false });
  let D = null;
  document.addEventListener("pointerdown", (e) => { if (Z && e.button === 0 && e.target.closest(".figz-in")) D = { x: e.clientX, y: e.clientY, ox: Z.x, oy: Z.y, id: e.pointerId }; }, true);
  document.addEventListener("pointermove", (e) => { if (!D || !Z) return; const dx = e.clientX - D.x, dy = e.clientY - D.y; if (!Z.drag && Math.hypot(dx, dy) < 4) return; Z.drag = true; Z.x = D.ox + dx; Z.y = D.oy + dy; apply(true); }, true);
  for (const k of ["pointerup", "pointercancel"]) document.addEventListener(k, () => { D = null; }, true);
})(window.PR);
