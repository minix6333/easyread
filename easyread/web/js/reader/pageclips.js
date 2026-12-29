/* 夾頁：像看書時用手指夾住這一頁，先去翻別的地方，再一下就翻回來。, 夾住（再按一次放開）；. 在夾住的地方和剛剛看的地方之間來回翻。
   - 夾住的頁是左邊露出一角的小紙，上面有一枚迴紋針；滑過去整張抽出來，點了翻過去，往外拖就丟掉。最多六張，這份文件下次打開還在（只記在這台）。
   - 翻過去的時候，中間那幾頁真的一頁頁翻過。
   PR.clipToggle、PR.clipNext 是純函式（tests/test_circle.cjs）。 */
(function (PR) {
  "use strict";
  /* list：[{p, y}]；同一頁再夾一次＝放開；滿了擠掉最舊的 */
  PR.clipToggle = function (list, spot, max) {
    const i = list.findIndex((c) => c.p === spot.p);
    if (i >= 0) return list.filter((_, k) => k !== i);
    return list.concat(spot).slice(-(max || 6));
  };
  /* 現在在 now 那一頁，按「來回翻」要去哪：在夾住的頁上 → 剛剛離開的地方（from）；不在 → 最近夾的那一頁 */
  PR.clipNext = function (list, now, from) {
    if (!list.length) return null;
    const on = list.findIndex((c) => c.p === now);
    if (on < 0) return list[list.length - 1];
    if (from && from.p !== now) return from;
    return list.length > 1 ? list[(on + 1) % list.length] : null;
  };
  if (!PR.$ || !PR.$(".pv-scroll")) return;
  const scroller = PR.$(".pv-scroll"), KEY = "foli-clips-" + PR.pid, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches, pdf = () => PR.pdfMain && PR.pdfMain();
  let list = PR.ls.get(KEY, []), from = null, box = null;
  const PIN = '<svg class="pc-i" viewBox="0 0 20 44"><path d="M5 15v17a5 5 0 0 0 10 0V9a3.4 3.4 0 0 0-6.8 0v21.500a1.700 1.700 0 0 0 3.400 0V14"/></svg>';
  const spot = () => { const n = PR.pdfPage(), node = (PR.pageNodes()[n - 1] || {}).node; if (!node) return { p: n, y: 0 }; const r = node.getBoundingClientRect(), s = scroller.getBoundingClientRect(); return { p: n, y: +Math.max(0, Math.min(0.96, (s.top + s.height * 0.22 - r.top) / r.height)).toFixed(4) }; };
  const save = () => { PR.ls.set(KEY, list); draw(); PR.emit && PR.emit("tools"); };
  PR.clips = () => list.slice();
  PR.clipPage = function () {
    if (!pdf()) return;
    const s = spot(), had = list.some((c) => c.p === s.p);
    list = PR.clipToggle(list, s); save();
    if (had) return;
    const el = box && box.querySelector('[data-p="' + s.p + '"]'), node = PR.pageNodes()[s.p - 1].node;
    if (el && node && !still()) {  // 從頁面上抽出來、夾到左邊
      const a = node.getBoundingClientRect(), b = el.getBoundingClientRect(), k = a.width / b.width;
      el.animate([{ transform: "translate(" + (a.left - b.left) + "px," + (Math.max(a.top, 60) - b.top) + "px) scale(" + k.toFixed(3) + ")", opacity: 0.2 }, { transform: "translate(34px,-8px) scale(1.12) rotate(3deg)", opacity: 1, offset: 0.7 }, { transform: "", opacity: 1 }], { duration: 560, easing: "cubic-bezier(.3,.7,.2,1)" });
    }
  };
  /* 翻過去：中間的頁一頁頁翻（最多六張），底下同時已經換好 */
  function flip(to, y) {
    const now = PR.pdfPage(), d = to - now, host = scroller.getBoundingClientRect(), node = PR.pageNodes()[now - 1] && PR.pageNodes()[now - 1].node;
    const land = () => { PR.pdfGoto(to); const t = PR.pageNodes()[to - 1]; if (t) scroller.scrollTo({ top: Math.max(0, t.node.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop + y * t.node.offsetHeight - scroller.clientHeight * 0.22), behavior: "auto" }); };  // 馬上到，不跟著滑
    if (!d || still() || !node) return land();
    const r = node.getBoundingClientRect(), n = Math.min(6, Math.abs(d)), lay = PR.el("div", { class: "pc-flip", "aria-hidden": "true" });
    Object.assign(lay.style, { left: host.left + "px", top: host.top + "px", width: host.width + "px", height: host.height + "px" });
    for (let i = 0; i < n; i++) {
      const p = i ? now + Math.sign(d) * Math.round((Math.abs(d) * i) / n) : now, s = PR.el("i", {}); s.style.cssText = "left:" + (r.left - host.left) + "px;top:" + (r.top - host.top) + "px;width:" + r.width + "px;height:" + r.height + "px;z-index:" + (n - i) + ";background-image:url('" + (i ? PR.pageImg(p, 480) : (node.querySelector("img") || {}).currentSrc || PR.pageImg(p, 480)) + "')";
      s.style.transformOrigin = d > 0 ? "0 50%" : "100% 50%"; lay.append(s);
      s.animate([{ transform: "rotateY(0)" }, { transform: "rotateY(" + (d > 0 ? -112 : 112) + "deg)" }], { duration: 330, delay: i * 52, easing: "cubic-bezier(.45,.05,.4,1)", fill: "both" });
    }
    document.body.append(lay);
    land();
    setTimeout(() => lay.remove(), 330 + n * 52);
  }
  PR.clipGo = function (c) { const s = spot(); if (s.p !== c.p) from = s; if (PR.rememberPdfSpot) PR.rememberPdfSpot(); flip(c.p, c.y || 0); };
  PR.clipBack = function () {
    if (!pdf()) return;
    const c = PR.clipNext(list, PR.pdfPage(), from);
    if (!c) { PR.toast(list.length ? PR.t("還沒有別的地方可以翻回去") : PR.t("先按 , 夾住這一頁，再翻去別的地方")); return; }
    PR.clipGo(c);
  };
  function draw() {
    if (!list.length || !pdf()) { if (box) { box.remove(); box = null; } return; }
    if (!box) { box = PR.el("div", { class: "pclips", role: "navigation", "aria-label": PR.t("夾住的頁") }); (PR.$("#pageview") || document.body).append(box); }
    const now = PR.pdfPage(), html = list.map((c, i) => '<a href="#page=' + c.p + '" class="pc' + (c.p === now ? " on" : "") + '" data-p="' + c.p + '" style="--i:' + i + ';--r:' + ((i * 37) % 7 - 3) + 'deg" aria-label="' + PR.t("第 {page} 頁", { page: c.p }) + '">' + PIN + "<i style=\"background-image:url('" + PR.pageImg(c.p, 320) + "')\"></i><b>" + c.p + "</b></a>").join("");
    if (box._h !== html) { box._h = html; box.innerHTML = html; }
  }
  document.addEventListener("click", (e) => { const a = box && e.target.closest && e.target.closest(".pc"); if (!a || !box.contains(a)) return; e.preventDefault(); e.stopPropagation(); if (a._drag) { a._drag = false; return; } PR.clipGo(list.find((c) => c.p === +a.dataset.p)); }, true);
  document.addEventListener("pointerdown", (e) => {  // 往外拖：丟掉
    const a = box && e.button === 0 && e.target.closest && e.target.closest(".pc"); if (!a || !box.contains(a)) return;
    e.preventDefault(); a.setPointerCapture(e.pointerId); let dx = 0, dy = 0;
    const mv = (ev) => { dx = ev.clientX - e.clientX; dy = ev.clientY - e.clientY; if (Math.hypot(dx, dy) > 6) { a._drag = true; a.classList.add("drag"); a.style.translate = dx + "px " + dy + "px"; a.style.setProperty("--spin", dx / 9 + "deg"); } };
    const up = () => {
      a.removeEventListener("pointermove", mv); a.classList.remove("drag");
      if (Math.hypot(dx, dy) > 96) { const p = +a.dataset.p, end = () => { list = list.filter((c) => c.p !== p); save(); }; if (still()) end(); else a.animate([{ translate: dx + "px " + dy + "px", opacity: 1 }, { translate: dx * 2.4 + "px " + (dy * 2 + 260) + "px", rotate: dx / 3 + "deg", opacity: 0 }], { duration: 380, easing: "cubic-bezier(.3,0,.7,.6)" }).finished.then(end, end); }
      else { a.style.translate = ""; }
    };
    a.addEventListener("pointermove", mv); a.addEventListener("pointerup", up, { once: true }); a.addEventListener("pointercancel", up, { once: true });
  });
  let t = 0; scroller.addEventListener("scroll", () => { if (box && !t) t = setTimeout(() => { t = 0; draw(); }, 160); }, { passive: true });
  PR.on && ["layout", "pages-ready", "text-layer"].forEach((k) => PR.on(k, () => draw()));
  setTimeout(draw, 900);
})(window.PR);
