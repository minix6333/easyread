/* 筆記總覽尺：最右邊細細的一條，整份文件哪裡有筆記、是什麼顏色，一眼看完（像程式編輯器捲軸旁邊的標記）。
   一百多頁的講義翻到後面，會忘記前面在哪幾頁寫過東西——滑過一格看它寫了什麼，點了就過去；淡淡的一段是現在看到的範圍。
   - 筆記、頁面上寫的字、本頁筆記、提問：實心的一格；只有畫線的：短一點、淡一點。
   - 靠在一起的併成一格（提示裡一則一則列出來，點了到第一則）。沒有筆記的文件不出現。
   PDF 和文章優先共用；位置照捲動區的比例。PR.railTicks 是純函式（tests/test_flags.cjs）。 */
(function (PR) {
  "use strict";
  /* items：[{id, at（0–1）, c, weak, text}] → 併好的 [{at, c, weak, ids, text}]；near：差多少以內算同一格 */
  PR.railTicks = function (items, near) {
    const out = [];
    for (const it of items.slice().sort((a, b) => a.at - b.at)) {
      const last = out[out.length - 1];
      if (last && it.at - last.end <= near) {
        last.ids.push(it.id); last.end = it.at;
        if (it.text) last.text.push(it.text);
        if (last.weak && !it.weak) { last.weak = false; last.c = it.c; }  // 有寫字的蓋過只有畫線的
      } else out.push({ at: it.at, end: it.at, c: it.c, weak: !!it.weak, ids: [it.id], text: it.text ? [it.text] : [] });
    }
    return out;
  };
  if (typeof document === "undefined" || !document.body || !PR.$ || !PR.$(".pv-scroll")) return;
  const S = PR.state, sc = PR.$(".pv-scroll"), rail = PR.el("div", { id: "noterail", hidden: "" });
  rail.innerHTML = '<i class="nr-view"></i><div class="nr-in"></div>';
  document.body.append(rail);
  const view = rail.firstElementChild, inner = rail.lastElementChild;
  const inPdf = () => !!(PR.pdfMain && PR.pdfMain());
  const box = () => (inPdf() ? { top: sc.scrollTop, room: sc.clientHeight, all: sc.scrollHeight } : { top: scrollY, room: innerHeight, all: document.documentElement.scrollHeight });
  const yIn = (n) => (n.region ? n.region[1] : n.rects && n.rects[0] ? n.rects[0][1] : n.at ? n.at[1] : 0);
  const line = (p, s) => (p ? "p." + p + "　" : "") + String(s || "").replace(/\s+/g, " ").trim().slice(0, 46);

  function collect() {
    const { all } = box(), out = [], pdf = inPdf(), nodes = pdf && PR.pageNodes ? PR.pageNodes() : [];
    if (!all) return out;
    for (const n of PR.myNotes()) {
      let y = null;
      if (pdf) { const e = n.side === "pdf" && nodes[n.page - 1]; if (e) y = e.node.offsetTop + yIn(n) * e.node.offsetHeight; }
      else { const el = document.getElementById("b-" + n.anchor); if (el && el.id !== "b-head") y = el.getBoundingClientRect().top + scrollY; }
      if (y == null) continue;
      const weak = (n.kind === "highlight" || n.ink) && !(n.body || "").trim();
      out.push({ id: n.id, at: y / all, c: n.kind === "question" ? "q" : "c-" + (n.color || "yellow"), weak, text: line(n.page, n.ink && weak ? PR.t("手繪") : weak ? "" : PR.plain(n.body || n.quote || "")) || "" });
    }
    if (pdf) for (const [p, v] of Object.entries((S.reader || {}).page_notes || {})) {
      const e = nodes[p - 1];
      if (e && v && (v.body || "").trim()) out.push({ id: "page:" + p, at: e.node.offsetTop / all, c: "pn", text: line(p, PR.plain(v.body.split("\n").find((l) => l.trim()) || "").replace(/^#+\s*/, "")) });
    }
    return out;
  }
  let sig = "";
  function paint() {
    if (!S.reader || !S.paper) return;
    const items = collect(), show = items.length > 0 && box().all > box().room * 1.6;
    rail.hidden = !show;
    if (!show) return;
    place();
    const H = rail.clientHeight || 1, ticks = PR.railTicks(items, 5 / H), now = H + "#" + ticks.map((t) => t.at.toFixed(4) + t.c + t.ids.length + t.text.join()).join("|");
    if (now === sig) return;
    sig = now;
    inner.innerHTML = ticks.map((t) => '<button class="nr-t ' + t.c + (t.weak ? " weak" : "") + (t.ids.length > 1 ? " many" : "") + '" data-go="' + PR.esc(t.ids[0]) + '" data-tip-side="left" title="' +
      PR.esc(t.text.slice(0, 4).join("\n") + (t.text.length > 4 ? "\n" + PR.t("還有 {n} 則", { n: t.text.length - 4 }) : "") || PR.t("畫線")) + '" style="top:' + (t.at * 100).toFixed(3) + '%"></button>').join("");
  }
  /* 貼在那一格的右緣：右側面板開著、譯文開在旁邊時都要跟著讓 */
  function place() {
    const pdf = inPdf(), r = pdf ? sc.getBoundingClientRect() : null, side = document.body.classList.contains("side-open") ? (PR.$("#notespanel").offsetWidth || 0) : 0;
    rail.style.right = Math.round(pdf ? innerWidth - r.right + 3 : side + 9) + "px";
    scroll();
  }
  let raf = 0;
  function scroll() {
    const { top, room, all } = box();
    view.style.transform = "translateY(" + ((top / all) * rail.clientHeight).toFixed(1) + "px)";
    view.style.height = Math.max(14, (room / all) * rail.clientHeight).toFixed(1) + "px";
  }
  const onScroll = () => { if (!raf && !rail.hidden) raf = requestAnimationFrame(() => { raf = 0; scroll(); }); };
  sc.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("scroll", onScroll, { passive: true });
  rail.addEventListener("click", (e) => {
    const b = e.target.closest("[data-go]");
    if (!b) return;
    const id = b.dataset.go;
    if (id.startsWith("page:")) { PR.openPage(+id.slice(5)); return; }
    if (PR.showNote) PR.showNote(id);
  });
  /* 帶讀者去看那一則：捲過去、標籤和標記亮一下，不打開來編（只是要看） */
  PR.showNote = function (id) {
    const n = (S.reader.notes || {})[id];
    if (!n) return;
    if (inPdf() && n.page) { if (PR.rememberPdfSpot) PR.rememberPdfSpot(); PR.pdfGoto(n.page, yIn(n)); }
    else if (n.anchor) PR.goToAnchor(n.anchor);
    setTimeout(() => { for (const el of PR.$$('.fl[data-note="' + id + '"], .pc[data-note="' + id + '"], .pt[data-note="' + id + '"]')) { el.classList.remove("ping"); void el.offsetWidth; el.classList.add("ping"); setTimeout(() => el.classList.remove("ping"), 1500); } }, 420);
  };
  const soon = PR.debounce(paint, 120);
  ["flags", "pages-built", "remote", "rendered", "reader", "ui-changed"].forEach((ev) => PR.on(ev, soon));
  window.addEventListener("resize", soon);
  if (window.ResizeObserver) new ResizeObserver(soon).observe(sc);
  PR.renderRail = paint;
})(typeof window !== "undefined" ? window.PR : globalThis.PR);
