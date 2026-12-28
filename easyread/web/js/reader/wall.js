/* 頁面牆：整份文件一次攤開，一百多頁的講義一眼找到要的那頁。G 打開（放映時也是）。
   - 每一頁是縮小的真的頁面：自己畫的線、手繪、筆記的位置都看得到，不是只有一張白白的縮圖。
   - 上面打字就找內文；下面一排條件：有筆記、有畫線、有手繪、有提問、加了星的、AI 標的重點。
   - 從正在看的那一頁縮下去、選了一頁再從那一格放大回來，看得出自己在哪裡。
   - 按 ⇧ 點（或按空白鍵）可以挑好幾頁：問 AI 這幾頁、把這幾頁另存成 PDF。↑↓←→ 走、Enter 開、Esc 關；右上角拉大小。
   PR.wallMatch 是純函式（tests/test_wall.cjs）。 */
(function (PR) {
  "use strict";
  /* 這一頁要不要出現：info = {text, notes, marks, ink, asks, star, keys}；q 每個詞都要有 */
  PR.wallMatch = function (info, q, chip) {
    if (chip && chip !== "all" && !info[chip]) return false;
    const words = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    return words.every((w) => (info.text || "").includes(w));
  };
  if (typeof document === "undefined" || !document.body || !PR.$ || !PR.$(".pv-scroll")) return;
  const S = PR.state, KEY = "easyread-wall";
  const pages = () => ((S.paper || {}).meta || {}).pages || [];
  let box = null, q = "", chip = "all", at = 1, picked = new Set(), onPick = null, texts = null, from = 1;
  const size = () => Math.max(120, Math.min(420, +(PR.ls.get(KEY, null) || {}).size || 210));

  async function loadTexts() {  // 每一頁的字（找內文用）：第一次打開才拿，之後留著
    if (texts || PR.store.mode !== "server") return;
    try { texts = ((await PR.api("/api/p/" + PR.pid + "/pagetexts")).pages || []).map((t) => String(t).toLowerCase()); } catch (e) { texts = null; }
    if (box) filter();
  }
  function infoOf(p) {
    const i = { text: (texts && texts[p - 1]) || "", notes: 0, marks: 0, ink: 0, asks: 0, star: 0, keys: 0 }, pn = ((S.reader || {}).page_notes || {})[p] || {};
    for (const n of PR.myNotes()) {
      if (n.page !== p) continue;
      if (n.kind === "question") i.asks++; else if (n.ink) i.ink++; else if (n.rects && !(n.body || "").trim()) i.marks++; else i.notes++;
    }
    if ((pn.body || "").trim()) i.notes++;
    if (pn.star) i.star = 1;
    if (PR.keySentences) i.keys = PR.keySentences(p).length;
    if (!texts) i.text = PR.myNotes().filter((n) => n.page === p).map((n) => (n.body || "") + " " + (n.quote || "")).join(" ").toLowerCase();
    return i;
  }
  const pct = (v) => (v * 100).toFixed(2) + "%";
  function cell(p, i) {
    const m = pages()[p - 1], marks = PR.myNotes().filter((n) => n.page === p && n.side === "pdf");
    const rects = marks.filter((n) => Array.isArray(n.rects)).flatMap((n) => n.rects.slice(0, 12).map(([x0, y0, x1, y1]) => '<i class="' + (n.kind === "question" ? "q" : "c-" + (n.color || "yellow")) + '" style="left:' + pct(x0) + ";top:" + pct(y0) + ";width:" + pct(x1 - x0) + ";height:" + pct(y1 - y0) + '"></i>')).join("");
    const ink = marks.filter((n) => n.ink), svg = ink.length && PR.inkSvg ? '<svg class="pv-ink" preserveAspectRatio="none" viewBox="0 0 10000 ' + Math.round(10000 * (m.h || 792) / (m.w || 612)) + '">' + ink.map((n) => PR.inkSvg(n.ink)).join("") + "</svg>" : "";
    const badge = (k, icon, v) => (v ? '<span class="wl-b ' + k + '">' + PR.icon(icon, "sm") + (v > 1 ? v : "") + "</span>" : "");
    return '<button class="wl-p' + (p === from ? " here" : "") + '" data-wp="' + p + '" tabindex="-1"><span class="wl-pic" style="aspect-ratio:' + (m.w || 612) + "/" + (m.h || 792) + '"><img loading="lazy" decoding="async" alt="" src="' + PR.esc(PR.pageImg(p, 400)) + '">' + rects + svg + '<span class="wl-ck">' + PR.icon("check", "sm") + "</span></span>" +
      '<span class="wl-ft"><b>' + p + "</b>" + badge("star", "starfill", i.star) + badge("n", "note", i.notes) + badge("q", "l-message-circle", i.asks) + badge("k", "sparkle", i.keys) + "</span></button>";
  }
  const CHIPS = () => [["all", PR.t("全部"), ""], ["notes", PR.t("有筆記"), "note"], ["marks", PR.t("有畫線"), "highlighter"], ["ink", PR.t("有手繪"), "pen"], ["asks", PR.t("有提問"), "l-message-circle"], ["star", PR.t("加了星"), "starfill"], ["keys", PR.t("AI 重點"), "sparkle"]];
  let infos = [];
  function draw() {
    infos = pages().map((_, i) => infoOf(i + 1));
    box.querySelector(".wl-grid").innerHTML = infos.map((i, k) => cell(k + 1, i)).join("");
    filter();
  }
  function filter() {
    const vis = [];
    infos.forEach((i, k) => { if (texts) i.text = texts[k] || ""; const ok = PR.wallMatch(i, q, chip), el = box.querySelector('[data-wp="' + (k + 1) + '"]'); el.hidden = !ok; if (ok) vis.push(k + 1); });
    box.querySelector(".wl-chips").innerHTML = CHIPS().map(([k, name, icon]) => { const n = k === "all" ? infos.length : infos.filter((i) => i[k]).length; return n || k === "all" ? '<button data-wc="' + k + '" class="' + (chip === k ? "on" : "") + '">' + (icon ? PR.icon(icon, "sm") : "") + name + "<em>" + n + "</em></button>" : ""; }).join("");
    box.querySelector(".wl-none").hidden = !!vis.length;
    if (!vis.includes(at)) at = vis[0] || at;
    mark();
  }
  function mark(scroll) {
    PR.$$(".wl-p", box).forEach((b) => { const p = +b.dataset.wp; b.classList.toggle("at", p === at); b.classList.toggle("picked", picked.has(p)); });
    const b = box.querySelector('[data-wp="' + at + '"]');
    if (scroll && b) b.scrollIntoView({ block: "nearest" });
    box.classList.toggle("picking", picked.size > 0);
    const bar = box.querySelector(".wl-act");
    bar.innerHTML = picked.size ? "<b>" + PR.t("挑了 {n} 頁", { n: picked.size }) + "</b>" + (PR.canChat && PR.canChat() && PR.feature("chat") ? '<button class="btn sm accent" data-wa="ask">' + PR.icon("sparkle", "sm") + PR.t("問 AI 這幾頁") + "</button>" : "") +
      (PR.store.mode === "server" ? '<button class="btn sm" data-wa="pdf">' + PR.icon("exportfile", "sm") + PR.t("另存成 PDF") + "</button>" : "") + '<button class="btn sm" data-wa="none">' + PR.t("取消") + "</button>" : "";
  }

  /* 從正在看的那一頁縮進它那一格（選了就反過來）；其他的照離它多遠一格一格浮出來 */
  function fly(p, rect, open) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
    const pic = box.querySelector('[data-wp="' + p + '"] .wl-pic');
    if (!pic || !rect) return Promise.resolve();
    const r = pic.getBoundingClientRect();
    if (!r.width || r.bottom < 0 || r.top > innerHeight) return Promise.resolve();
    const big = "translate(" + (rect.left - r.left) + "px," + (rect.top - r.top) + "px) scale(" + rect.width / r.width + ")";
    pic.style.zIndex = "5";
    const a = pic.animate(open ? [{ transform: big }, { transform: "none" }] : [{ transform: "none" }, { transform: big }], { duration: open ? 420 : 300, easing: "cubic-bezier(.22,1,.3,1)", fill: open ? "none" : "forwards" });
    if (open) PR.$$(".wl-p:not([hidden])", box).forEach((b) => {
      const q0 = b.getBoundingClientRect();
      if (+b.dataset.wp === p || q0.bottom < -40 || q0.top > innerHeight + 40) return;
      const d = Math.hypot(q0.left - r.left, q0.top - r.top);
      b.animate([{ opacity: 0, transform: "scale(.86)" }, { opacity: 1, transform: "none" }], { duration: 320, delay: Math.min(240, d * 0.16), easing: "cubic-bezier(.22,1,.3,1)", fill: "backwards" });
    });
    return a.finished.then(() => { pic.style.zIndex = ""; }, () => {});
  }
  const pageRect = (p) => { const s = PR.$(".ps-page:not(.out)"), e = s || (PR.pdfMain && PR.pdfMain() && PR.pageNodes()[p - 1] || {}).node; return e && e.offsetWidth ? e.getBoundingClientRect() : null; };

  PR.wall = function (opts) {
    if (box) return close();
    if (!pages().length) return;
    PR.closeSticky && PR.closeSticky(); PR.hidePopover && PR.hidePopover(); PR.toggleInk && PR.toggleInk(false);
    onPick = (opts && opts.pick) || null; q = ""; chip = "all"; picked = new Set();
    const now = PR.$(".ps-page:not(.out)");
    from = at = now ? +now.dataset.n : PR.pdfPage ? PR.pdfPage() : 1;
    box = PR.el("div", { class: "wall", role: "dialog", "aria-label": PR.t("所有頁面") }, '<div class="wl-hd"><label class="wl-find">' + PR.icon("search", "sm") + '<input type="text" placeholder="' + PR.esc(PR.t("找內文、筆記…")) + '"></label><div class="wl-chips"></div><span class="grow"></span>' +
      '<label class="wl-size" title="' + PR.esc(PR.t("縮圖大小")) + '">' + PR.icon("wall", "sm") + '<input type="range" class="look-range" min="120" max="420" step="10" value="' + size() + '"></label><button class="btn icon" data-wa="close" title="' + PR.esc(PR.t("關閉（Esc）")) + '">' + PR.icon("x", "sm") + '</button></div><div class="wl-scroll"><div class="wl-grid"></div><p class="wl-none" hidden>' + PR.t("沒有符合的頁") + '</p></div><div class="wl-act"></div>');
    box.style.setProperty("--wl", size() + "px");
    document.body.append(box);
    document.body.classList.add("wall-open");
    draw();
    const r = box.querySelector(".look-range"); r.style.setProperty("--p", Math.round((size() - 120) / 3) + "%");
    const here = box.querySelector('[data-wp="' + from + '"]');
    if (here) here.scrollIntoView({ block: "center" });
    const rect = pageRect(from);
    box.classList.add("open");
    fly(from, rect, true);
    box.querySelector(".wl-find input").focus({ preventScroll: true });
    loadTexts();
  };
  PR.wallOpen = () => !!box;
  function close() {
    if (!box) return;
    const b = box;
    box = null;
    document.body.classList.remove("wall-open");
    b.classList.remove("open");
    setTimeout(() => b.remove(), 240);
  }
  async function go(p) {
    const cb = onPick;
    if (!cb && PR.pdfMain && PR.pdfMain()) { PR.jumpedAt = Date.now(); if (PR.rememberPdfSpot && Math.abs(p - from) > 1) PR.rememberPdfSpot(); PR.openPage(p, null, { instant: true }); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }
    else if (cb) cb(p);
    const flying = fly(p, pageRect(p), false);
    if (box) box.classList.add("leaving");
    await flying;
    close();
    if (!cb && !(PR.pdfMain && PR.pdfMain())) PR.goToPage(p);
  }
  const span = (s) => { const a = [...s].sort((x, y) => x - y), out = []; for (const p of a) { const l = out[out.length - 1]; if (l && p === l[1] + 1) l[1] = p; else out.push([p, p]); } return out.map(([x, y]) => (x === y ? x : x + "-" + y)).join(","); };
  PR.pageSpan = span;
  function act(a) {
    if (a === "close") return close();
    if (a === "none") { picked.clear(); return mark(); }
    const list = [...picked].sort((x, y) => x - y);
    if (a === "pdf") { location.href = "/api/p/" + PR.pid + "/pages.pdf?p=" + span(picked); return PR.toast(PR.t("正在把 {n} 頁存成 PDF…", { n: list.length }), null, 2400); }
    if (a === "ask") { close(); PR.stopPresent && PR.stopPresent(); return PR.chatPages ? PR.chatPages(list) : PR.toggleChat(true); }
  }
  document.addEventListener("click", (e) => {
    if (!box || !e.target.closest || !e.target.closest(".wall")) return;
    e.stopPropagation();
    const c = e.target.closest("[data-wc]"), a = e.target.closest("[data-wa]"), p = e.target.closest("[data-wp]");
    if (c) { chip = c.dataset.wc; return filter(); }
    if (a) return act(a.dataset.wa);
    if (!p) return;
    at = +p.dataset.wp;
    if (e.shiftKey || e.metaKey || e.ctrlKey || picked.size || e.target.closest(".wl-ck")) { picked.has(at) ? picked.delete(at) : picked.add(at); return mark(); }
    go(at);
  }, true);
  document.addEventListener("input", (e) => {
    if (!box || !box.contains(e.target)) return;
    if (e.target.type === "range") { box.style.setProperty("--wl", e.target.value + "px"); e.target.style.setProperty("--p", Math.round((e.target.value - 120) / 3) + "%"); PR.ls.set(KEY, { size: +e.target.value }); return; }
    q = e.target.value; filter();
  });
  document.addEventListener("keydown", (e) => {
    if (!box || e.isComposing) return;
    const vis = PR.$$(".wl-p:not([hidden])", box), i = vis.findIndex((b) => +b.dataset.wp === at), cols = vis.length ? Math.max(1, vis.filter((b) => b.offsetTop === vis[0].offsetTop).length) : 1, typing = e.target.tagName === "INPUT" && e.target.type === "text";
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: cols, ArrowUp: -cols }[e.key];
    if (e.key === "Escape") { if (q && typing) { q = ""; e.target.value = ""; filter(); } else if (picked.size) { picked.clear(); mark(); } else close(); }
    else if (step && !(typing && q && Math.abs(step) === 1)) { const b = vis[Math.max(0, Math.min(vis.length - 1, i + step))]; if (b) { at = +b.dataset.wp; mark(true); } }
    else if (e.key === "Enter") go(at);
    else if (e.key === " " && !(typing && q)) { picked.has(at) ? picked.delete(at) : picked.add(at); mark(); }
    else if (!typing && e.key.toLowerCase() === "g") close();
    else { if (!typing) e.stopImmediatePropagation(); return; }
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR);
