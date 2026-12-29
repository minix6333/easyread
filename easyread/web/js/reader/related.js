/* 相關段落（後端 atlas.py，不用 AI）：文獻庫裡別的文件，和正在看的這一頁（或選起來的字）最相關的那幾段，
   直接剪那一頁的那一塊下來，一張一張從這一頁的後面滑出來。翻頁就收回去、換下一批；點一張在旁邊打開那一頁，也可以加入筆記。
   PR.relatedCrop 是純函式（tests/test_related.cjs）：一塊要剪多大、放多大。 */
(function (PR) {
  "use strict";
  /* rect：那一段在頁面上的位置（0–1）；ratio：頁面的高／寬；width：小紙有多寬 → 圖要畫多寬多高、往左往上移多少、小紙多高 */
  PR.relatedCrop = function (rect, ratio, width) {
    const px = 0.018, py = 0.014 / Math.max(0.5, ratio); let [x0, y0, x1, y1] = rect || [0.05, 0.05, 0.95, 0.3];
    x0 = Math.max(0, x0 - px); x1 = Math.min(1, x1 + px); y0 = Math.max(0, y0 - py); y1 = Math.min(1, y1 + py);
    if (x1 - x0 < 0.34) { const c = (x0 + x1) / 2; x0 = Math.max(0, Math.min(0.66, c - 0.17)); x1 = x0 + 0.34; }  // 太窄的不要放太大
    const w = width / (x1 - x0), h = w * ratio, max = 190, tall = Math.min(max, Math.max(46, (y1 - y0) * h));
    return { w, h, x: -x0 * w, y: -y0 * h, tall, x0, y0, sx: w, sy: h };
  };
  /* 擺在哪：頁面右邊放得下就放右邊；不夠就請頁面往左讓一點；頁面已經佔滿（放得很大）才疊在上面 */
  PR.relatedPlace = function (left, right, x, w) {
    const room = right - (x + w) - 16, need = 326, shift = Math.round(Math.max(0, Math.min(need - room, x - left - 10))), now = room + (room >= need ? 0 : shift);
    if (now < 246) return { over: true, shift: 0, w: Math.round(Math.min(310, (right - left) * 0.5)), x: Math.round(right - Math.min(310, (right - left) * 0.5) - 12) };
    return { over: false, shift: room >= need ? 0 : shift, w: Math.round(Math.min(350, now - 22)), x: Math.round(x + w - (room >= need ? 0 : shift) + 13) };
  };
  if (!PR.$ || !PR.$(".pv-scroll")) return;
  const t = PR.t, esc = PR.esc, scroller = PR.$(".pv-scroll"), still = () => matchMedia("(prefers-reduced-motion: reduce)").matches, pdf = () => PR.pdfMain && PR.pdfMain();
  let box = null, at = "", seq = 0, timer = 0, sel = "";
  const img = (id, n) => "/p/" + id + "/pages/page-" + String(n).padStart(3, "0") + ".webp?v=2";
  PR.relatedOn = () => !!box;
  PR.toggleRelated = function (force) {
    const on = force == null ? !box : !!force; if (on === !!box) return;
    if (!on) { const p = box; box = null; at = ""; sel = ""; p.classList.add("bye"); document.body.classList.remove("rel-on"); setTimeout(() => p.remove(), still() ? 0 : 360); PR.emit && PR.emit("tools"); return; }
    if (!pdf()) return; const s = PR.pendingSelection && PR.pendingSelection(); sel = (s && s.quote) || String(getSelection() || "").trim().slice(0, 1200); if (sel.length < 4) sel = "";
    box = PR.el("aside", { id: "related", "aria-label": t("相關段落") }, '<header><b>' + t("相關段落") + '</b><button type="button" data-rx="close" title="' + t("關閉（Esc）") + '">' + PR.icon("x", "sm") + '</button></header><div class="rlt-l"></div>'); document.body.append(box); place(); load(); PR.emit && PR.emit("tools");
  };
  function place() {
    if (!box) return; const node = (PR.pageNodes()[PR.pdfPage() - 1] || {}).node, s = scroller.getBoundingClientRect(), bar = PR.$("#bar"), top = Math.max(s.top, bar ? bar.getBoundingClientRect().bottom : 0) + 4;
    const q = PR.relatedPlace(s.left, s.right, node ? s.left + node.offsetLeft - scroller.scrollLeft : s.left, node ? node.offsetWidth : s.width); document.body.style.setProperty("--rel-x", q.shift + "px"); document.body.classList.add("rel-on");
    box.style.setProperty("--w", q.w + "px"); box.style.left = q.x + "px"; box.style.top = Math.round(top) + "px"; box.style.height = Math.round(s.bottom - top - 14) + "px"; box.classList.toggle("over", q.over);
  }
  async function load() {
    const p = PR.pdfPage(), key = p + "|" + sel; if (!box || key === at) return; at = key; const me = ++seq, l = box.querySelector(".rlt-l"); let d;
    Array.from(l.children).forEach((x, i) => { x.classList.add("out"); x.style.setProperty("--i", i); }); box.classList.add("busy");
    try { d = await PR.api("/api/p/" + PR.pid + "/related", { method: "POST", body: { page: p, text: sel } }); } catch (e) { d = { items: [], err: e.message }; }
    if (!box || me !== seq) return; box.classList.remove("busy"); await new Promise((f) => setTimeout(f, still() ? 0 : 180)); if (!box || me !== seq) return;
    if (!d.items.length) { l.innerHTML = '<p class="rlt-0">' + (d.err ? esc(d.err) : t("沒有相關段落")) + "</p>"; return; }
    l.innerHTML = d.items.map((x, i) => '<article class="rlt-s" tabindex="0" data-id="' + esc(x.id) + '" data-p="' + x.page + '" style="--i:' + i + ";--r:" + (((i * 53 + x.page * 7) % 9) - 4) * 0.28 + 'deg"><div class="rlt-p"><i></i></div><footer><b>' + esc(x.title) + "</b><small>" + t("第 {n} 頁", { n: x.page }) + '</small><button type="button" data-rx="note" title="' + t("加入筆記") + '">' + PR.icon("notebook", "sm") + "</button></footer></article>").join("");
    const w = box.clientWidth - 4; l._items = d.items;
    Array.from(l.children).forEach((c, i) => { const x = d.items[i], im = new Image(); im.onload = () => { const q = PR.relatedCrop(x.rect, im.naturalHeight / im.naturalWidth, w), pic = c.querySelector(".rlt-p"), page = pic.querySelector("i"); pic.style.height = q.tall + "px"; page.style.cssText = "width:" + q.w.toFixed(1) + "px;height:" + q.h.toFixed(1) + "px;translate:" + q.x.toFixed(1) + "px " + q.y.toFixed(1) + "px;background-image:url('" + im.src + "')"; page.innerHTML = (x.marks || []).map((m, k) => '<u style="left:' + (m[0] * 100).toFixed(2) + "%;top:" + (m[1] * 100).toFixed(2) + "%;width:" + ((m[2] - m[0]) * 100).toFixed(2) + "%;height:" + ((m[3] - m[1]) * 100).toFixed(2) + "%;--k:" + k + '"></u>').join(""); c.classList.add("in"); }; im.onerror = () => { c.querySelector(".rlt-p").innerHTML = "<p>" + esc(x.text) + "</p>"; c.classList.add("in", "txt"); }; im.src = img(x.id, x.page); });
  }
  const later = () => { if (!box) return; clearTimeout(timer); timer = setTimeout(() => { place(); if (!sel) load(); }, 260); };
  scroller.addEventListener("scroll", later, { passive: true }); addEventListener("resize", later); PR.on && PR.on("pages-built", later);
  if (window.ResizeObserver) new ResizeObserver(later).observe(scroller);
  document.addEventListener("click", (e) => {
    if (!box || !e.target.closest || !box.contains(e.target)) return; const b = e.target.closest("[data-rx]"), s = e.target.closest(".rlt-s"), k = b && b.dataset.rx, x = s && box.querySelector(".rlt-l")._items[Array.from(s.parentNode.children).indexOf(s)];
    if (k === "close") return PR.toggleRelated(false);
    if (k === "note" && x) { e.preventDefault(); e.stopPropagation(); return PR.excerptMenu && PR.excerptMenu({ side: "pdf", page: PR.pdfPage() }, b, { md: "> " + x.text.replace(/\n+/g, " ") + "\n\n—— [" + String(x.title).replace(/[\[\]]/g, "") + t("，第 {page} 頁", { page: x.page }) + "](/read/" + x.id + "#page=" + x.page + ")" }); }  // i18n-ok 標點
    if (x && box.classList.contains("over")) setTimeout(() => PR.toggleRelated(false), 60);
    if (x && PR.xt && PR.xt.openApp) return PR.xt.openApp(x.id, x.page);
    if (x) PR.navigate ? PR.navigate("/read/" + x.id + "#page=" + x.page + "&find=" + encodeURIComponent((x.words || [])[0] || ""), { beside: true }) : window.open("/read/" + x.id + "#page=" + x.page, "_blank");
  });
  document.addEventListener("keydown", (e) => {
    if (!box) return; if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); return PR.toggleRelated(false); }
    if (e.key === "Enter" && e.target.classList && e.target.classList.contains("rlt-s")) { e.preventDefault(); e.target.click(); }
  }, true);
})(window.PR);
