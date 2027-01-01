/* 直接寫在頁面上的字：像在講義上用筆寫，寫在哪就留在哪，一直看得到，不用打開什麼。
   - 開始寫：在頁面空白的地方點兩下；或按底下膠囊的「T」（快捷鍵 W）再點一下要寫的地方。
   - 寫的時候上面一小排：六個顏色、字大字小、改成便利貼、刪掉。Esc、⌘↩、點別的地方就寫完；空著就什麼都不留。
   - 寫完之後：點一下再改、拖著換位置、抓右緣改寬度（字跟著重排）。字的大小跟著頁面縮放，放大看時和旁邊的內文一樣變大。
   - 支援 **粗體**、$公式$、清單，和其他筆記同一種寫法。
   存法：就是一則普通的筆記（面板、匯出、AI 都看得到），ui.form = "text"、at = [x, y]（頁內 0–1）、ui.w（寬，佔頁面幾分之幾）、ui.fs（字級第幾階）。 */
(function (PR) {
  "use strict";
  let pw = "";  // 一頁有多寬（setW）
  const newLayer = () => { const l = PR.el("div", { class: "pv-texts" }); if (pw) l.style.setProperty("--pw", pw); return l; };
  const S = PR.state, scroller = PR.$(".pv-scroll");
  const SIZES = [0.78, 1, 1.32, 1.75, 2.4], COLORS = ["blue", "pink", "gray", "green", "orange", "purple"];
  const KEY = "easyread-page-text";  // 上次用的顏色和大小
  const nodes = () => (PR.pageNodes ? PR.pageNodes() : []);
  const live = (id) => { const n = ((S.reader || {}).notes || {})[id]; return n && !n.deleted ? n : null; };
  const f4 = (v) => +Math.max(0, Math.min(1, v)).toFixed(4);
  const inPdf = () => !!(PR.pdfMain && PR.pdfMain());
  let cur = null;  // { id, page, draft, el }

  const style = (n) => {
    const u = n.ui || {}, [x, y] = n.at || [0.1, 0.1];
    return "left:" + (x * 100).toFixed(2) + "%;top:" + (y * 100).toFixed(2) + "%;--k:" + SIZES[u.fs == null ? 1 : u.fs] + (u.w ? ";width:" + (u.w * 100).toFixed(2) + "%" : ";max-width:" + Math.max(12, (1 - x) * 100 - 1.5).toFixed(2) + "%");
  };
  function render() {
    if (!S.reader) return;
    const by = {};
    if (inPdf()) for (const n of PR.myNotes()) if (n.ui && n.ui.form === "text" && n.page && Array.isArray(n.at) && (!cur || cur.id !== n.id)) (by[n.page] = by[n.page] || []).push(n);
    nodes().forEach(({ node }, i) => {
      const list = by[i + 1] || [];
      let layer = node.querySelector(":scope > .pv-texts");
      if (!list.length && !(cur && cur.page === i + 1)) { if (layer) layer.remove(); return; }
      if (!layer) { layer = newLayer(); node.append(layer); }
      const sig = list.map((n) => n.id + n.updated + n.color).join("|");
      if (layer.dataset.sig === sig) return;
      layer.dataset.sig = sig;
      PR.$$(":scope > .pt:not(.editing)", layer).forEach((e) => e.remove());
      layer.insertAdjacentHTML("afterbegin", list.map((n) => '<div class="pt c-' + (n.color || "blue") + '" data-note="' + PR.esc(n.id) + '" style="' + style(n) + '">' + PR.mdBlocks(n.body || "") + '<i class="hv"></i></div>').join(""));
    });
  }
  PR.renderPageText = render;

  /* ---------- 寫 ---------- */
  function open(page, note, draft) {
    finish();
    const node = (nodes()[page - 1] || {}).node;
    if (!node) return;
    cur = { id: note.id, page, draft: draft ? note : null };
    render();
    let layer = node.querySelector(":scope > .pv-texts");
    if (!layer) { layer = newLayer(); node.append(layer); }
    const el = PR.el("div", { class: "pt editing c-" + (note.color || "blue"), "data-note": note.id });
    el.style.cssText = style(note);
    el.innerHTML = '<div class="pt-bar">' + COLORS.map((c) => '<button class="pt-c c-' + c + ((note.color || "blue") === c ? " on" : "") + '" data-pc="' + c + '"></button>').join("") + "<s></s>" +
      '<button data-pt="less" title="' + PR.t("縮小文字") + '">A</button><button data-pt="more" class="big" title="' + PR.t("放大文字") + '">A</button><s></s>' +
      '<button data-pt="card" title="' + PR.t("改成便利貼") + '">' + PR.icon(PR.hasIcon("sticky") ? "sticky" : "note", "sm") + '</button><button data-pt="del" title="' + PR.t("删除") + '">' + PR.icon("trash", "sm") + "</button></div>" +
      '<div class="pt-in" contenteditable="plaintext-only" spellcheck="false" data-ph="' + PR.esc(PR.t("輸入文字…")) + '"></div>';
    layer.append(el);
    cur.el = el;
    const box = el.querySelector(".pt-in");
    box.textContent = note.body || "";
    const br = el.getBoundingClientRect(), sc = scroller.getBoundingClientRect();
    el.classList.toggle("low", br.top - sc.top < 108);  // 太靠上緣：那一排放到字的下面
    box.focus({ preventScroll: true });
    const r = document.createRange(), s = getSelection();
    r.selectNodeContents(box); r.collapse(false); s.removeAllRanges(); s.addRange(r);
  }
  const value = () => (cur && cur.el ? cur.el.querySelector(".pt-in").innerText.replace(/\u00a0/g, " ").replace(/\n+$/, "") : "");
  function patch(p, ui) {  // 改了顏色、大小：馬上看得到，和字一起存
    const n = cur.draft || live(cur.id);
    if (!n) return;
    const next = Object.assign({}, n, p, { body: value(), ui: Object.assign({}, n.ui, ui) });
    if (cur.draft) cur.draft = next; else PR.saveNote(next);
    cur.el.className = "pt editing c-" + (next.color || "blue") + (cur.el.classList.contains("low") ? " low" : "");
    cur.el.style.cssText = style(next);
    PR.$$("[data-pc]", cur.el).forEach((b) => b.classList.toggle("on", b.dataset.pc === (next.color || "blue")));
    PR.ls.set(KEY, { color: next.color || "blue", fs: (next.ui || {}).fs == null ? 1 : next.ui.fs });
  }
  function finish(drop) {
    if (!cur) return;
    const c = cur, body = value().trim(), n = c.draft || live(c.id);
    cur = null;
    if (c.el) c.el.remove();
    if (n && (drop || !body)) { if (!c.draft) PR.commit({ op: "note_del", id: n.id }); }
    else if (n && (c.draft || body !== (n.body || ""))) PR.saveNote(Object.assign({}, n, { body }));
    render();
    if (PR.notesPanelOpen && PR.notesPanelOpen()) PR.renderNotesPanel();
    PR.emit("flags");
  }
  PR.finishPageText = finish;
  PR.startPageText = function (page, x, y) {
    const last = PR.ls.get(KEY, null) || {};
    if (PR.closeSticky) PR.closeSticky();
    const n = { id: PR.uid("n"), side: "pdf", page, at: [f4(Math.min(x, 0.94)), f4(y)], kind: "note", color: COLORS.includes(last.color) ? last.color : "blue", body: "", created: PR.nowIso(), ui: { form: "text", fs: last.fs == null ? 1 : last.fs } };
    const near = PR.blockAt && PR.blockAt(x, y, page);
    if (near) n.anchor = near;
    open(page, n, true);
  };

  /* ---------- 工具：按 T（膠囊）或 W，再點要寫的地方 ---------- */
  let mode = false;
  PR.textMode = () => mode;
  PR.toggleTextMode = function (on) {
    const next = on != null ? !!on : !mode;
    if (next === mode || (next && !inPdf())) return;
    mode = next;
    document.body.classList.toggle("text-mode", mode);
    PR.$$('[data-fab="text"]').forEach((b) => b.classList.toggle("on", mode));
    if (mode) { if (PR.toggleRegion) PR.toggleRegion(false); finish(); PR.toast(PR.t("點選位置以輸入文字　Esc 取消"), null, 2400); }
  };
  const at = (e) => {
    const p = e.target.closest && e.target.closest(".pv-page");
    if (!p) return null;
    const r = p.getBoundingClientRect(), base = r.width * 0.0165 * SIZES[(PR.ls.get(KEY, null) || {}).fs == null ? 1 : PR.ls.get(KEY, null).fs];
    return { page: +p.dataset.n, x: (e.clientX - r.left - 3) / r.width, y: (e.clientY - r.top - base * 0.8) / r.height };  // 點的位置是第一個字的左緣、行的中間
  };
  scroller.addEventListener("mousedown", (e) => {
    if (!mode || e.button !== 0) return;
    const p = at(e);
    if (!p) return;
    e.preventDefault(); e.stopPropagation();
    PR.toggleTextMode(false);
    setTimeout(() => PR.startPageText(p.page, p.x, p.y), 0);
  }, true);
  /* 空白的地方點兩下：直接寫。點在字上（系統會選起那個詞）、標籤、便利貼上都不算 */
  scroller.addEventListener("dblclick", (e) => {
    if (!inPdf() || mode || document.body.classList.contains("region-mode") || e.target.closest(".fl, .pc, .pt, .pv-sticky, .pv-text > span, .pv-grip, button, a, .pv-margin")) return;
    if (!e.target.closest(".pv-page") || (document.elementFromPoint(e.clientX, e.clientY) || e.target).closest(".pv-text > span")) return;
    if (PR.pdfNoteAt && PR.pdfNoteAt(e)) return;
    if (PR.pdfGlyph && PR.pdfGlyph(e)) return;  // 指著字：剛選了那個詞（pdfpick.js）
    const p = at(e);
    getSelection().removeAllRanges();
    if (p) PR.startPageText(p.page, p.x, p.y);
  });

  /* ---------- 點、拖、改寬 ---------- */
  document.addEventListener("pointerdown", (e) => {
    if (!e.target.closest) return;
    if (cur && !e.target.closest(".pt.editing, #ctxmenu, #tip, #toast")) finish();
    const el = e.target.closest(".pt:not(.editing)");
    if (!el || e.button !== 0 || e.target.closest("a[href]")) return;
    e.preventDefault();
    const n = live(el.dataset.note), page = el.closest(".pv-page"), size = e.target.tagName === "I", x0 = e.clientX, y0 = e.clientY;
    if (!n) return;
    const pr = page.getBoundingClientRect(), r = el.getBoundingClientRect();
    let moved = false;
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      if (!moved) { moved = true; el.classList.add(size ? "sizing" : "moving"); document.body.classList.add("dragging-note"); }
      if (size) { el.style.maxWidth = "none"; el.style.width = Math.max(40, r.width + dx) + "px"; }
      else el.style.translate = dx + "px " + dy + "px";
    };
    const up = () => {
      window.removeEventListener("pointermove", move, true); window.removeEventListener("pointerup", up, true); window.removeEventListener("pointercancel", up, true);
      document.body.classList.remove("dragging-note");
      if (!moved) { open(n.page, n); return; }
      const q = el.getBoundingClientRect();
      if (size) PR.saveNote(Object.assign({}, n, { ui: Object.assign({}, n.ui, { w: f4(q.width / pr.width) }) }), { ui: true });
      else PR.saveNote(Object.assign({}, n, { at: [f4((q.left - pr.left) / pr.width), f4((q.top - pr.top) / pr.height)] }), { ui: true });
      render();
    };
    window.addEventListener("pointermove", move, true); window.addEventListener("pointerup", up, true); window.addEventListener("pointercancel", up, true);
  });
  document.addEventListener("mousedown", (e) => { if (e.target.closest && e.target.closest(".pt-bar")) e.preventDefault(); });  // 不搶焦點：字還選著
  document.addEventListener("click", (e) => {
    if (!cur || !e.target.closest) return;
    const c = e.target.closest("[data-pc]"), b = e.target.closest("[data-pt]");
    if (!c && !b) return;
    e.stopPropagation();
    const n = cur.draft || live(cur.id), fs = ((n || {}).ui || {}).fs == null ? 1 : n.ui.fs;
    if (c) return patch({ color: c.dataset.pc });
    if (b.dataset.pt === "less") return patch({}, { fs: Math.max(0, fs - 1) });
    if (b.dataset.pt === "more") return patch({}, { fs: Math.min(SIZES.length - 1, fs + 1) });
    if (b.dataset.pt === "del") return finish(true);
    if (b.dataset.pt === "card") {  // 字多了，改成便利貼：釘在同一個位置
      const body = value().trim();
      if (!body || !n) return finish();
      const next = Object.assign({}, n, { body, ui: { pin: true, x: n.at[0], y: n.at[1], w: 240 } });
      const el = cur.el;
      cur = null; el.remove();
      PR.saveNote(next);
      render();
      if (PR.renderFlags) PR.renderFlags();
    }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (mode && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); PR.toggleTextMode(false); return; }
    if (!cur || !e.target.closest || !e.target.closest(".pt-in") || e.isComposing) return;
    if (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))) { e.preventDefault(); e.stopImmediatePropagation(); finish(); return; }
    e.stopPropagation();  // 打字時不要觸發閱讀頁的單鍵快捷鍵
  }, true);
  document.addEventListener("contextmenu", (e) => {
    const el = e.target.closest && e.target.closest(".pt:not(.editing)");
    if (!el || !PR.noteMenu) return;
    e.preventDefault(); e.stopPropagation();
    PR.noteMenu(el.dataset.note, { x: e.clientX, y: e.clientY });
  }, true);
  window.addEventListener("pagehide", () => finish());

  /* 一頁有多寬（字的大小照它算）：只設在放字的那幾層。設在整個捲動區的話，頁面一變寬，幾千個選字用的文字框都要跟著重算樣式 */
  const setW = (w) => { if (!w) return; pw = Math.round(w) + "px"; scroller.querySelectorAll(".pv-texts").forEach((e) => e.style.setProperty("--pw", pw)); };
  PR.on("pages-built", (list) => { if (list && list[0]) { setW(list[0].node.offsetWidth); ro.observe(list[0].node); } render(); });
  const ro = new ResizeObserver((es) => { for (const e of es) setW(e.borderBoxSize && e.borderBoxSize[0] ? e.borderBoxSize[0].inlineSize : e.contentRect.width); });
  PR.on("flags", render);  // 標籤重畫時（筆記有任何增減）跟著
  PR.on("remote", () => { if (!cur) render(); });
})(window.PR);
