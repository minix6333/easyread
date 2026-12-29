/* 放大鏡：按住 ⌥（Windows 是 Alt）不動，游標底下就有一片玻璃，看清楚圖裡的小字、公式的上下標；放開就收。
   - 滾輪調放大幾倍（記著）；點一下把鏡片裡看到的那一塊釘在旁邊（pins.js）；拖就變成「圈起來問」（circle.js）。
   - 鏡片裡是那一頁更大的那張圖（伺服器照要的寬度重畫），不是把畫面上的字拉大，所以放多大都清楚。
   PR.loupeView 是純函式（tests/test_circle.cjs）：游標在頁面的哪裡、放幾倍 → 圖要擺在哪。 */
(function (PR) {
  "use strict";
  /* r：頁面在畫面上的框；x, y：游標；k：倍數；d：鏡片直徑 → {w, h, left, top}（鏡片裡那張圖的大小和位置） */
  PR.loupeView = (r, x, y, k, d) => ({ w: r.width * k, h: r.height * k, left: d / 2 - (x - r.left) * k, top: d / 2 - (y - r.top) * k });
  if (!PR.$ || !PR.$(".pv-scroll")) return;
  const body = document.body, D = 236, KEY = "foli-loupe", still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  let el = null, img = null, at = null, k = PR.ls.get(KEY, 2.4), wait = 0, raf = 0, page = 0, lock = false, held = false;
  const pdf = () => PR.pdfMain && PR.pdfMain(), busy = () => (PR.inkMode && PR.inkMode()) || (PR.regionMode && PR.regionMode()) || (PR.circleNow && PR.circleNow()) || body.classList.contains("circling") || body.classList.contains("pv-picking");  // 正在選字時按 ⌥ 是「完全跟著游標」
  function build() {
    el = PR.el("div", { id: "loupe", "aria-hidden": "true" }, '<div class="lp-g"><img alt="" draggable="false"></div><i class="lp-r"></i><b class="lp-k"></b>');
    img = el.querySelector("img"); body.append(el);
  }
  const hit = () => { const p = at && document.elementsFromPoint(at.x, at.y).find((e) => e.classList && e.classList.contains("pv-page")); return p || null; };
  function draw() {
    raf = 0;
    if (!el || !at) return;
    const node = hit();
    el.classList.toggle("off", !node);
    el.style.transform = "translate(" + (at.x - D / 2) + "px," + (at.y - D / 2) + "px)";
    if (!node) return;
    const n = +node.dataset.n, r = node.getBoundingClientRect(), v = PR.loupeView(r, at.x, at.y, k, D), want = Math.min(4200, Math.ceil((v.w * Math.min(2, devicePixelRatio || 1)) / 400) * 400), key = n + ":" + want;
    if (page !== n) { page = n; const base = node.querySelector("img"); img.src = (base && (base.currentSrc || base.src)) || PR.pageImg(n, 1600); }  // 先用畫面上那張墊著，大的到了再換
    if (img.dataset.k !== key) { img.dataset.k = key; const big = new Image(); big.onload = () => { if (img && img.dataset.k === key && page === n) img.src = big.src; }; big.src = PR.pageImg(n, want); }
    img.style.cssText = "width:" + v.w + "px;height:" + v.h + "px;transform:translate(" + v.left + "px," + v.top + "px)";
    el.querySelector(".lp-k").textContent = k.toFixed(1) + "×";
  }
  const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };
  function show() {
    if (el || !pdf() || !at || busy() || !hit()) return;
    build(); page = 0; draw(); body.classList.add("loupe-on"); if (PR.hidePopover) PR.hidePopover();
    requestAnimationFrame(() => el && el.classList.add("on"));
  }
  PR.hideLoupe = function () {
    clearTimeout(wait); lock = false;
    if (!el) return;
    const e = el; el = img = null; body.classList.remove("loupe-on"); e.classList.remove("on"); setTimeout(() => e.remove(), still() ? 0 : 200);
    PR.emit && PR.emit("tools");
  };
  PR.loupeOn = () => !!el && lock;
  PR.toggleLoupe = function () { if (el) return PR.hideLoupe(); lock = true; at = at || { x: innerWidth / 2, y: innerHeight / 2 }; show(); if (!el) lock = false; };
  addEventListener("pointermove", (e) => { at = { x: e.clientX, y: e.clientY }; if (el) kick(); }, { passive: true, capture: true });
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && el) { e.preventDefault(); e.stopImmediatePropagation(); return PR.hideLoupe(); }
    if (e.key !== "Alt") { clearTimeout(wait); if (el && !lock) PR.hideLoupe(); return; }  // ⌥ 加別的鍵：是快捷鍵，不是要放大
    if (e.repeat || held || !pdf() || body.classList.contains("talk-on")) return;
    held = true; if (/Win/.test(navigator.platform)) e.preventDefault();  // 不要跳到選單列
    clearTimeout(wait); wait = setTimeout(show, 230);
  }, true);
  addEventListener("keyup", (e) => { if (e.key === "Alt") { held = false; clearTimeout(wait); if (/Win/.test(navigator.platform) && el) e.preventDefault(); if (!lock) PR.hideLoupe(); } }, true);
  addEventListener("blur", () => { held = false; PR.hideLoupe(); });
  addEventListener("wheel", (e) => {
    if (!el) return;
    e.preventDefault(); e.stopImmediatePropagation();
    k = Math.max(1.4, Math.min(7, k * Math.exp(-e.deltaY * 0.0022))); PR.ls.set(KEY, +k.toFixed(2)); kick();
  }, { passive: false, capture: true });
  document.addEventListener("click", (e) => {  // 點一下：把看到的那一塊釘在旁邊
    if (!el || !lock) return;
    const node = hit(); if (!node) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const r = node.getBoundingClientRect(), hw = D / 2 / k / r.width, hh = D / 2 / k / r.height, x = (at.x - r.left) / r.width, y = (at.y - r.top) / r.height, c = (v) => Math.max(0, Math.min(1, v));
    PR.pinRegion && PR.pinRegion(+node.dataset.n, [c(x - hw), c(y - hh), c(x + hw), c(y + hh)]); PR.hideLoupe();
  }, true);
})(window.PR);
