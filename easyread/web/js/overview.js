/* 所有分頁（⌘⇧A、分頁列右邊那顆）：開著的每一份排成封面、別台電腦上開著的、最近關掉的，一眼找到、點了過去。
   - 別台電腦開著的：每台把自己開著哪些寫進文獻庫（opentabs.py），點了在這台打開，從那台停下來的那一頁接著讀。
   - 打字就篩選（標題、作者）；↑↓←→ 走、Enter 開、Esc 關；滑過封面右上角可以關掉那一份。
   資料都在 shell.js（PR.shell.tabs／far／meta／recent），這裡只管畫。 */
(function (PR) {
  "use strict";
  let box = null, q = "", at = 0;
  const open = () => !!(box && !box.hidden);
  const S = () => PR.shell;
  const ago = (iso) => PR.relTime(iso);

  function card(o) {  // o：{ id, kind, page, title, on, tab, pin }
    const d = S().meta(o.id), name = d ? S().titleOf(d, true) : o.title || o.id, pages = d && d.pages;
    const sub = d && d.kind === "note" ? PR.t("筆記") : [pages ? PR.t("第 {p} / {n} 頁", { p: o.page || 1, n: pages }) : "", d && d.notes ? PR.t("{n} 則筆記", { n: d.notes }) : ""].filter(Boolean).join(" · ");
    const hay = (name + " " + ((d && [d.title_zh, d.short_zh, d.authors, d.year].join(" ")) || "")).toLowerCase();
    if (q && !q.toLowerCase().split(/\s+/).every((w) => hay.includes(w))) return "";
    return '<div class="ov-card' + (o.on ? " on" : "") + '" role="button" tabindex="-1" data-id="' + PR.esc(o.id) + '" data-kind="' + o.kind + '"' + (o.tab ? ' data-tab="' + PR.esc(o.tab) + '"' : "") + (o.page && !o.tab ? ' data-page="' + o.page + '"' : "") + ">" +
      '<span class="ov-pic"' + (d && d.cover ? ' style="background-image:url(' + PR.esc(d.cover) + ')"' : "") + ">" + (d && d.cover ? "" : PR.icon(o.kind === "note" ? "notebook" : "book")) + "</span>" +
      "<b>" + PR.esc(name) + "</b><em>" + PR.esc(sub) + "</em>" + (o.tab ? '<button class="ov-x" data-close="' + PR.esc(o.tab) + '" title="' + PR.t("关闭") + '">' + PR.icon("x", "sm") + "</button>" : "") + "</div>";
  }
  const sec = (title, note, cards) => { const h = cards.filter(Boolean); return h.length ? '<section class="ov-sec"><h3>' + PR.esc(title) + (note ? "<em>" + PR.esc(note) + "</em>" : "") + '</h3><div class="ov-grid">' + h.join("") + "</div></section>" : ""; };

  function paint() {
    const tabs = S().tabs().filter((t) => t.kind !== "library"), here = new Set(tabs.map((t) => t.doc));
    let h = sec(PR.t("已開啟的分頁"), String(tabs.length || ""), tabs.map((t) => card({ id: t.doc, kind: t.kind, page: S().pageOf(t.doc), title: t.title, on: t.on, tab: t.id })));
    for (const d of S().far()) h += sec(PR.t("已在「{name}」開啟", { name: d.name }), ago(d.at), d.tabs.map((t) => card({ id: t.id, kind: t.kind, page: t.page, title: t.title })));
    const seen = new Set(here), gone = S().recent().map((t) => ({ m: /^\/(read|note)\/([^/?#]+)/.exec(t.url || ""), title: t.title })).filter((t) => t.m && !seen.has(t.m[2]) && seen.add(t.m[2]));
    h += sec(PR.t("最近關閉"), "", gone.slice(0, 8).map((t) => card({ id: t.m[2], kind: t.m[1] === "note" ? "note" : "paper", title: t.title, page: S().pageOf(t.m[2]) })));
    PR.$(".ov-body", box).innerHTML = h || '<div class="ov-none">' + (q ? PR.t("沒有符合的分頁") : PR.t("沒有開啟的分頁")) + "</div>";
    mark(Math.min(at, Math.max(0, cards().length - 1)));
  }
  const cards = () => PR.$$(".ov-card", box);
  function mark(i, scroll) {
    at = i;
    cards().forEach((c, k) => c.classList.toggle("kb", k === i && moved));
    if (scroll && cards()[i]) cards()[i].scrollIntoView({ block: "nearest" });
  }
  let moved = false;
  function go(el, beside) {
    if (!el) return;
    close(true);
    if (el.dataset.tab) return S().show(el.dataset.tab);
    if (beside) return S().open((el.dataset.kind === "note" ? "/note/" : "/read/") + el.dataset.id, "", true);
    S().openAt(el.dataset.id, +el.dataset.page || 0, el.dataset.kind);
  }
  function show() {
    if (!box) {
      box = PR.el("div", { id: "ov", hidden: "", role: "dialog", "aria-label": PR.t("所有分頁") });
      box.innerHTML = '<label class="ov-find">' + PR.icon("search", "sm") + '<input type="text" spellcheck="false" autocomplete="off" placeholder="' + PR.t("搜尋分頁") + '"></label><div class="ov-body"></div>';
      document.body.append(box);
      PR.$("input", box).addEventListener("input", (e) => { q = e.target.value.trim(); at = 0; moved = !!q; paint(); });
      box.addEventListener("click", (e) => {
        const x = e.target.closest("[data-close]");
        if (x) { e.stopPropagation(); S().close(x.dataset.close); paint(); PR.$("input", box).focus(); return; }
        const c = e.target.closest(".ov-card");
        if (c) go(c, e.metaKey || e.ctrlKey); else if (!e.target.closest(".ov-find")) close();
      });
      box.addEventListener("keydown", (e) => {
        const list = cards(), col = list.length ? Math.max(1, Math.round(list[0].parentElement.offsetWidth / (list[0].offsetWidth + 14))) : 1;
        const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: col, ArrowUp: -col }[e.key];
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); close(); }
        else if (step && (!q || !/Left|Right/.test(e.key))) { e.preventDefault(); const first = !moved; moved = true; mark(first ? at : Math.max(0, Math.min(list.length - 1, at + step)), true); }
        else if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); go(list[at], e.metaKey || e.ctrlKey); }
      });
      PR.on("tabs-meta", () => { if (open()) paint(); });
    }
    q = ""; moved = false;
    PR.$("input", box).value = "";
    at = Math.max(0, S().tabs().filter((t) => t.kind !== "library").findIndex((t) => t.on));
    box.hidden = false;
    paint();
    box.scrollTop = 0;
    PR.$("input", box).focus();
    S().sync();
  }
  function close(quiet) {
    if (!open()) return;
    box.hidden = true;
    if (!quiet) S().refocus();
  }
  PR.overview = { toggle: () => (open() ? close() : show()), open: show, close, isOpen: open };
})(window.PR);
