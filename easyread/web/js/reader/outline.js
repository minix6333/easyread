/* 現在讀到哪一節（文章優先）：捲過題頭之後，頂欄左邊出現那一節的名字和頁碼；點開是一張小目錄，選了就跳過去。
   左邊的抽屜一樣有目錄（T）；這裡是不用離開正在看的地方、眼睛一抬就知道讀到哪。
   PDF 優先有底下的頁碼膠囊和釘得住的目錄欄，不出現。 */
(function (PR) {
  "use strict";
  const S = PR.state, btn = PR.$("#where");
  if (!btn) return;
  const nameOf = (h) => PR.plain(PR.textFor(h.id) || h.zh || h.en || "");
  const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  let cur = "", at = -1;

  function paint(id) {
    if (!S.paper) return;
    const h = PR.blockById[PR.currentHeading ? PR.currentHeading() : ""], b = PR.blockById[id];
    btn.classList.toggle("on", !!h);
    if (!h) return;
    const html = '<span class="wt">' + (h.num ? "<b>" + PR.esc(h.num) + "</b>" : "") + PR.esc(nameOf(h)) + "</span>" + (b && b.page ? '<span class="wp">p.' + b.page + "</span>" : "");
    if (html === cur) return;
    const n = PR.order[h.id], moved = at >= 0 && n !== at && btn.classList.contains("on");
    cur = html;
    btn.innerHTML = html;
    btn.title = PR.t("目錄");
    const t = btn.querySelector(".wt");
    // 換了一節：往下讀從下面上來、往回讀從上面下來
    if (moved && t.animate && !still()) t.animate([{ opacity: 0, translate: "0 " + (n > at ? 7 : -7) + "px" }, { opacity: 1, translate: "0 0" }], { duration: 220, easing: "cubic-bezier(.22, 1, .36, 1)" });
    at = n;
  }
  PR.on("reading", paint);
  PR.on("rendered", () => { cur = ""; paint(PR.readingBlock ? PR.readingBlock() : ""); });

  function noteCounts() {  // 每一節有幾則筆記
    const out = {};
    let id = "head";
    for (const b of S.paper.blocks || []) {
      if (b.type === "heading" || b.type === "references") id = b.id;
      const n = ((PR.noteGroups || {})[b.id] || []).length;
      if (n) out[id] = (out[id] || 0) + n;
    }
    return out;
  }
  PR.outlineMenu = function () {
    const now = PR.currentHeading && PR.currentHeading(), counts = noteCounts(), items = [];
    let app = false;
    for (const h of PR.headings || []) {
      if (h.appendix && !app) { items.push({ head: PR.t("附录") }); app = true; }
      items.push({ label: nameOf(h), lead: h.num || "", cls: h.level === 2 ? "l2" : "l1", on: h.id === now, count: counts[h.id] || 0, kbd: h.page ? "p." + h.page : "", fn: () => PR.jumpTo("b-" + h.id) });
    }
    if (!items.length) return;
    PR.menu(btn, items, { cls: "outline", align: "left", onclose: () => btn.setAttribute("aria-expanded", "false") });
    btn.setAttribute("aria-expanded", String(PR.menuOpen()));
  };
  btn.addEventListener("click", () => PR.outlineMenu());
})(window.PR);
