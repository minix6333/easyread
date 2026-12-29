/* 目錄：左邊一條軌道，讀過的那一段是亮的，水滴停在現在這一節（跟著捲動滑）；
   游標停在一節上，那一頁從目錄欄後面滑出來給你看，標題的位置對好，移到別節就換一頁。
   PR.tocPeekTop 是純函式（tests/test_tocrail.cjs）：預覽要放多高、頁面要往上移多少。 */
(function (PR) {
  "use strict";
  /* y：那一節在頁面上的位置（0–1，不知道就是 null）；ph：頁面圖多高；h：預覽框多高；at：游標那一列的中間；vh：視窗高 */
  PR.tocPeekTop = function (y, ph, h, at, vh) {
    const up = y == null ? 0 : Math.max(0, Math.min(Math.max(0, ph - h), y * ph - h * 0.22));
    return { up: Math.round(up), top: Math.round(Math.max(10, Math.min(vh - h - 10, at - h * 0.32))), mark: y == null ? null : Math.round(y * ph - up) };
  };
  if (!PR.$ || !PR.$(".drawer-body")) return;
  const box = PR.$(".drawer-body"), still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let drop = 0;
  function sync() {
    const nav = box.querySelector("nav.toc:not(.recent-list)"); if (!nav) return; const on = nav.querySelector("a.on"); if (!nav.querySelector(":scope > .toc-r")) nav.prepend(PR.el("i", { class: "toc-r", "aria-hidden": "true" }, "<u></u><b></b>"));
    const y = on ? on.offsetTop + Math.min(15, on.offsetHeight / 2) : 0; nav.style.setProperty("--ty", y.toFixed(1) + "px"); nav.classList.toggle("has", !!on); drop = y;
  }
  const nm = PR.navMark; if (nm) PR.navMark = function () { const r = nm.apply(this, arguments); sync(); return r; };
  new MutationObserver(sync).observe(box, { childList: true }); requestAnimationFrame(sync);

  /* ---------- 那一頁滑出來 ---------- */
  let peek = null, timer = 0, key = "", W = 300, H = 236;
  const where = (a) => { if (a.dataset.pt != null) { const x = (PR.pdfToc && PR.pdfToc() || [])[+a.dataset.pt]; return x && { p: x.p, y: x.y == null ? null : x.y }; } const b = PR.blockById && PR.blockById[String(a.dataset.go || "").replace(/^b-/, "")]; return b && b.page ? { p: b.page, y: Array.isArray(b.bbox) && b.bbox[1] <= 1 ? b.bbox[1] : null } : null; };
  const hide = () => { clearTimeout(timer); key = ""; if (!peek) return; const p = peek; peek = null; p.classList.remove("open"); setTimeout(() => p.remove(), still() ? 0 : 260); };
  function show(a) {
    const w = where(a), side = PR.$("#drawer"); if (!w || !side) return hide(); const k = w.p + ":" + (w.y || 0); if (k === key) return; key = k; const im = new Image();
    im.onload = () => {
      if (key !== k || !a.isConnected) return; const r = a.getBoundingClientRect(), d = side.getBoundingClientRect(), ph = (W * im.naturalHeight) / im.naturalWidth, h = Math.min(H, Math.round(ph)), q = PR.tocPeekTop(w.y, ph, h, r.top + r.height / 2, innerHeight), fresh = !peek; if (fresh) { peek = PR.el("div", { id: "tocpeek", "aria-hidden": "true" }); document.body.append(peek); }
      peek.style.cssText = "left:" + Math.round(d.right) + "px;top:" + q.top + "px;width:" + W + "px;height:" + h + "px"; const page = PR.el("i", { style: "background-image:url('" + im.src + "');height:" + ph.toFixed(1) + "px;translate:0 " + -q.up + "px" }), old = peek.querySelector("i"); peek.append(page); if (old) setTimeout(() => old.remove(), 200); const n = peek.querySelector("em"); if (n) n.remove(); peek.append(PR.el("em", {}, String(w.p)));
      if (fresh) { void peek.offsetWidth; peek.classList.add("open"); } };
    im.src = "/p/" + PR.pid + "/pages/page-" + String(w.p).padStart(3, "0") + ".webp?w=1000&v=2";
  }
  box.addEventListener("pointerover", (e) => { if (e.pointerType === "touch") return; const a = e.target.closest && e.target.closest("nav.toc a[data-pt], nav.toc a[data-go]"); clearTimeout(timer); if (!a) return; timer = setTimeout(() => show(a), peek ? 60 : 240); }, { passive: true });
  box.addEventListener("pointerleave", hide); box.addEventListener("click", hide, true); box.addEventListener("scroll", () => { if (peek) hide(); }, { passive: true });
})(window.PR);
