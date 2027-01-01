/* 圖表集：整份的圖和表攤開來一次看（後端 gallery.py 找的，不用翻譯過、不花額度）。
   點一張放大：滾輪縮放、拖著看、←→ 換一張；下面是圖題。可以翻到那一頁、問 AI（附上那張圖）、複製成圖片、存檔。
   匯出選單也在這裡（PR.exportMenu）：帶標註的 PDF、筆記印在旁邊的 PDF、挑幾頁、筆記。 */
(function (PR) {
  "use strict";
  if (!PR.$ || !PR.$(".pv-scroll")) return;
  const S = PR.state, body = document.body;
  const pages = () => ((S.paper || {}).meta || {}).pages || [];
  let items = null, loading = null, box = null, kind = "all", q = "", big = null, at = 0;
  const outer = () => { try { return (window.parent !== window && window.parent.PR && window.parent.PR.dockAI && window.parent.PR.dockAI.target()) || null; } catch (e) { return null; } };  // 右邊開著的外部 AI
  const load = () => loading || (loading = (PR.store.mode === "server" ? PR.api("/api/p/" + PR.pid + "/gallery").then((d) => d.items || []) : Promise.resolve([])).then((x) => (items = x), () => (items = [])));
  const KINDS = () => [["all", PR.t("全部")], ["figure", PR.t("圖")], ["table", PR.t("表")], ["image", PR.t("頁面上的圖")]];
  /* 整頁圖只露出那一塊（object-view-box）：延遲載入、縮放都還是一張普通的 <img> */
  const img = (x, w, extra) => { const m = pages()[x.page - 1] || { w: 612, h: 792 }, [a, b, c, d] = x.rect; return '<img alt="" decoding="async" ' + (extra || "") + ' src="' + PR.esc(PR.pageImg(x.page, w)) + '" style="object-view-box:inset(' + [b, 1 - c, 1 - d, a].map((v) => (v * 100).toFixed(2) + "%").join(" ") + ");aspect-ratio:" + ((c - a) * m.w / ((d - b) * m.h)).toFixed(4) + '">'; };
  const vis = () => items.filter((x) => (kind === "all" || x.kind === kind) && (!q || (x.label + " " + x.text).toLowerCase().includes(q)));
  function draw() {
    const n = (k) => (k === "all" ? items.length : items.filter((x) => x.kind === k).length);
    const many = KINDS().filter(([k]) => k !== "all" && n(k)).length > 1;  // 只有一種就不用分
    box.querySelector(".wl-chips").innerHTML = (many ? KINDS() : []).filter(([k]) => n(k)).map(([k, name]) => '<button data-gk="' + k + '" class="' + (kind === k ? "on" : "") + '">' + name + "<em>" + n(k) + "</em></button>").join("");
    const xs = vis();
    box.querySelector(".gl-grid").innerHTML = xs.map((x, i) => '<button class="gl-c" data-gi="' + i + '" style="--i:' + Math.min(24, i) + '"><span class="gl-im">' + img(x, 1000, 'loading="lazy"') + '</span><span class="gl-t"><b>' + PR.esc(x.label || "p." + x.page) + "</b><span>" + PR.esc(x.text.replace(x.label, "").replace(/^[\s:.：．]+/, "")) + "</span></span></button>").join("");
    box.querySelector(".wl-none").hidden = !!xs.length;
  }
  PR.openGallery = async function () {
    if (box) return close();
    PR.closeSticky && PR.closeSticky(); PR.hidePopover && PR.hidePopover();
    kind = "all"; q = "";
    box = PR.el("div", { class: "wall gal", role: "dialog", "aria-label": PR.t("圖表") }, '<div class="wl-hd"><label class="wl-find">' + PR.icon("search", "sm") + '<input type="text" placeholder="' + PR.esc(PR.t("搜尋圖表…")) + '"></label><div class="wl-chips"></div><span class="grow"></span><button class="btn icon" data-gx title="' + PR.esc(PR.t("關閉（Esc）")) + '">' + PR.icon("x", "sm") + '</button></div><div class="wl-scroll"><p class="gl-wait"><i class="orb busy"></i>' + PR.t("搜尋圖表中…") + '</p><div class="gl-grid"></div><p class="wl-none" hidden>' + PR.t("沒有找到圖表") + "</p></div>");
    body.append(box); body.classList.add("wall-open");
    requestAnimationFrame(() => box && box.classList.add("open"));
    await load();
    if (!box) return;
    box.querySelector(".gl-wait").remove();
    draw();
    box.querySelector(".wl-find input").focus({ preventScroll: true });
  };
  function close() { if (big) return shut(); if (!box) return; const b = box; box = null; body.classList.remove("wall-open"); b.classList.remove("open"); setTimeout(() => b.remove(), 240); }

  /* ---------- 放大看 ---------- */
  let z = 1, tx = 0, ty = 0, pan = null;
  const apply = (smooth) => { const i = big && big.querySelector(".gb-im img"); if (i) { i.classList.toggle("glide", !!smooth); i.style.transform = "translate(" + tx + "px," + ty + "px) scale(" + z + ")"; } };
  function show(i, dir) {
    const xs = vis();
    at = (i + xs.length) % xs.length;
    const x = xs[at];
    if (!x) return;
    z = 1; tx = ty = 0;
    if (!big) { big = PR.el("div", { class: "gb" }); body.append(big); requestAnimationFrame(() => big && big.classList.add("open")); }
    const b = (k, icon, t) => '<button data-gb="' + k + '" title="' + PR.esc(t) + '">' + PR.icon(icon, "sm") + "</button>";
    big.innerHTML = '<div class="gb-im">' + img(x, 3200, 'draggable="false"') + '</div><button class="gb-n prev" data-gb="prev" title="' + PR.esc(PR.t("上一張（←）")) + '">' + PR.icon("back") + '</button><button class="gb-n next" data-gb="next" title="' + PR.esc(PR.t("下一張（→）")) + '">' + PR.icon("next") + '</button><div class="gb-cap"><p><b>' + PR.esc(x.label || "") + "</b>" + PR.esc(x.text.replace(x.label, "").replace(/^[\s:.：．]+/, "")) + '</p><div class="gb-do">' +
      '<button data-gb="go">' + PR.icon("page", "sm") + PR.t("第 {p} 頁", { p: x.page }) + "</button>" + (PR.canChat && PR.canChat() ? '<button data-gb="ask">' + PR.icon("sparkle", "sm") + PR.t("詢問此圖") + "</button>" : "") + (PR.canDeskPin && PR.canDeskPin() ? '<button data-gb="desk">' + PR.icon("browser", "sm") + PR.t("固定在桌面") + "</button>" : "") + (outer() ? '<button data-gb="outer">' + PR.icon("bot", "sm") + PR.t("給 {name}", { name: outer().name }) + "</button>" : "") + "<s></s>" + b("copy", "copy", PR.t("複製成圖片")) + b("save", "download", PR.t("儲存為圖片")) + b("close", "x", PR.t("關閉（Esc）")) + "</div></div>";
    const im = big.querySelector(".gb-im img");
    if (dir && im.animate) im.animate([{ opacity: 0, translate: dir * 46 + "px 0" }, { opacity: 1, translate: "0 0" }], { duration: 300, easing: "cubic-bezier(.22,1,.3,1)" });
  }
  function shut() { const b = big; big = null; b.classList.remove("open"); setTimeout(() => b.remove(), 220); }
  async function blobOf(x) {  // 從原尺寸的頁面圖裁出那一塊
    const i = new Image(); i.src = PR.pageImg(x.page, 4000); await i.decode();
    const [a, b, c, d] = x.rect, W = i.naturalWidth, H = i.naturalHeight, cv = document.createElement("canvas");
    cv.width = Math.round((c - a) * W); cv.height = Math.round((d - b) * H);
    cv.getContext("2d").drawImage(i, a * W, b * H, cv.width, cv.height, 0, 0, cv.width, cv.height);
    return new Promise((r) => cv.toBlob(r, "image/png"));
  }
  PR.pageCrop = (page, rect) => blobOf({ page, rect });  // 圈選的「固定在桌面」也用
  async function act(k) {
    const x = vis()[at];
    if (k === "prev" || k === "next") return show(at + (k === "next" ? 1 : -1), k === "next" ? 1 : -1);
    if (k === "close") return shut();
    if (k === "go") { shut(); close(); if (PR.rememberPdfSpot) PR.rememberPdfSpot(); return PR.pdfMain && PR.pdfMain() ? PR.pdfGoto(x.page, x.rect[1]) : PR.openPage(x.page); }
    if (k === "ask") { shut(); close(); return PR.chatAsk({ anchor: "", page: x.page, region: x.rect, quote: "", draft: PR.t("說明這張圖的內容與判讀方式。") }); }
    if (k === "outer") { shut(); close(); return window.parent.PR.dockAI.giveClip(x.page, x.rect, (x.label ? x.label + "：" : "") + PR.t("說明這張圖的內容，以及閱讀的順序。") + PR.t("（第 {p} 頁）", { p: x.page })); }  // i18n-ok 標點
    if (k === "desk") return PR.deskPin(await blobOf(x), [x.label, x.text.replace(x.label, "").replace(/^[\s:.：．]+/, "")].filter(Boolean).join(" · ").slice(0, 160), "/read/" + PR.pid + "#page=" + x.page);
    if (k === "copy") { try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blobOf(x) })]); PR.toast(PR.t("已複製圖片"), null, 1600); } catch (e) { PR.toast(PR.t("複製失敗：{msg}", { msg: PR.esc(e.message) })); } }
    if (k === "save") { const a = PR.el("a", { href: URL.createObjectURL(await blobOf(x)), download: ((x.label || "p" + x.page) + " " + x.text.replace(x.label, "")).replace(/[\\/:*?"<>|]/g, " ").trim().slice(0, 60) + ".png" }); body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest) return;
    if (big && e.target.closest(".gb")) { e.stopPropagation(); const b = e.target.closest("[data-gb]"); if (b) return act(b.dataset.gb); if (!e.target.closest(".gb-cap") && !(pan && pan.moved) && z === 1 && !e.target.closest("img")) shut(); return; }
    if (!box || !e.target.closest(".gal")) return;
    e.stopPropagation();
    if (e.target.closest("[data-gx]")) return close();
    const k = e.target.closest("[data-gk]"), c = e.target.closest("[data-gi]");
    if (k) { kind = k.dataset.gk; return draw(); }
    if (c) show(+c.dataset.gi);
  }, true);
  document.addEventListener("input", (e) => { if (box && e.target.closest(".gal .wl-find")) { q = e.target.value.trim().toLowerCase(); draw(); } });
  document.addEventListener("wheel", (e) => {
    if (!big || !e.target.closest(".gb")) return;
    e.preventDefault();
    const r = big.querySelector(".gb-im").getBoundingClientRect(), cx = e.clientX - r.left - r.width / 2, cy = e.clientY - r.top - r.height / 2, nz = Math.max(1, Math.min(8, z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.008)));
    tx = nz === 1 ? 0 : cx - (cx - tx) * nz / z; ty = nz === 1 ? 0 : cy - (cy - ty) * nz / z; z = nz; apply();
  }, { passive: false });
  document.addEventListener("pointerdown", (e) => { if (big && e.target.closest(".gb-im")) { pan = { x: e.clientX, y: e.clientY, tx, ty, moved: false }; } });
  document.addEventListener("pointermove", (e) => { if (!pan || !e.buttons) return; if (Math.hypot(e.clientX - pan.x, e.clientY - pan.y) > 3) pan.moved = true; if (z > 1) { tx = pan.tx + e.clientX - pan.x; ty = pan.ty + e.clientY - pan.y; apply(); } });
  document.addEventListener("pointerup", () => setTimeout(() => { pan = null; }, 0));
  document.addEventListener("dblclick", (e) => { if (!big || !e.target.closest(".gb-im")) return; const r = big.querySelector(".gb-im").getBoundingClientRect(); if (z > 1) { z = 1; tx = ty = 0; } else { z = 2.6; tx = -(e.clientX - r.left - r.width / 2) * 1.6; ty = -(e.clientY - r.top - r.height / 2) * 1.6; } apply(true); });
  document.addEventListener("keydown", (e) => {
    if ((!box && !big) || e.metaKey || e.ctrlKey || e.isComposing) return;
    const typing = e.target.tagName === "INPUT";
    if (e.key === "Escape") { if (big) shut(); else if (q) { q = ""; box.querySelector("input").value = ""; draw(); } else close(); }
    else if (big && /^Arrow(Left|Right)$/.test(e.key)) act(e.key === "ArrowRight" ? "next" : "prev");
    else if (big && e.key === "Enter") act("go");
    else { if (!typing) e.stopImmediatePropagation(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);

  /* ---------- 帶走 ---------- */
  function get(url, what) { const a = PR.el("a", { href: url, download: "" }); body.append(a); a.click(); a.remove(); PR.toast(what, null, 2600); }
  PR.exportMenu = function (at) {
    const base = "/api/p/" + PR.pid + "/", mine = PR.myNotes(), n = mine.length + Object.values((S.reader || {}).page_notes || {}).filter((x) => (x.body || "").trim()).length;
    const mark = [...new Set(mine.filter((x) => x.page).map((x) => x.page))];
    PR.menu(at, [
      { label: PR.t("帶標註的 PDF"), icon: "highlighter", count: n || "", disabled: !n, fn: () => get(base + "annotated.pdf", PR.t("匯出標註中…")) },
      { label: PR.t("筆記印在旁邊的 PDF"), icon: "cols2", disabled: !n, fn: () => get(base + "annotated.pdf?margin=1", PR.t("匯出筆記中…")) },
      { label: PR.t("僅含標註的頁面"), icon: "rows", count: mark.length || "", disabled: !mark.length || !PR.pageSpan, fn: () => get(base + "pages.pdf?p=" + PR.pageSpan(mark), PR.t("匯出 {n} 頁中…", { n: mark.length })) },
      { label: PR.t("選擇頁面…"), icon: "wall", fn: () => { PR.toggleToolkit && PR.toggleToolkit(false); PR.wall(); PR.toast(PR.t("按住 ⇧ 點選頁面後匯出"), null, 4000); } }, "-",
      { label: PR.t("筆記（Markdown）…"), icon: "notes", fn: () => { PR.toggleToolkit && PR.toggleToolkit(false); PR.openExport(); } },
      { label: PR.t("原本的 PDF"), icon: "page", fn: () => get("/p/" + PR.pid + "/source.pdf", PR.t("下載中…")) },
    ]);
  };
})(window.PR);
