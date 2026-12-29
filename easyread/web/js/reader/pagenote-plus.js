/* 頁面筆記的進階用法：
   - 分類：重點、看不懂、待辦、注意、想法——標籤前面一個小圖示，右邊的筆記欄可以只看某一種；待辦直接在標籤上打勾。
     寫筆記時色點旁邊那一排，或右鍵選單。存在筆記自己的 ui.tag（待辦做完了：ui.done）。
   - 貼圖：在頁面上直接 ⌘V（或把圖檔拖進來），圖就貼在滑鼠指的地方；抓右下角改大小、拖著換位置。
   - 背誦模式（B 旁邊的 J）：畫過線的字全部蓋起來，看著空格想，點一下掀開一格、再點蓋回去；空白鍵照順序掀下一格。
     底下數著掀了幾格、還剩幾格。PDF、文章都行；手繪的「膠帶」（ink.js 的方塊蓋住一塊圖、公式）也算一格。
   - 書籤：按 B 在頁角掛一條緞帶（頁面牆、筆記欄的「重點頁」同一個記號），⇧B 跳到下一個書籤。
   - 標籤攤開全文：膠囊的標籤選單裡切換。 */
(function (PR) {
  "use strict";
  if (!PR.$ || !PR.$(".pv-scroll")) return;
  const S = PR.state, body = document.body, scroller = PR.$(".pv-scroll");
  const pdf = () => !!(PR.pdfMain && PR.pdfMain());
  const live = (id) => { const n = ((S.reader || {}).notes || {})[id]; return n && !n.deleted ? n : null; };
  const nodes = () => (PR.pageNodes ? PR.pageNodes() : []);
  PR.NOTE_TAGS = [["key", "starfill", PR.t("重點")], ["doubt", "qmark", PR.t("看不懂")], ["todo", "todo", PR.t("待辦")], ["warn", "alertc", PR.t("注意")], ["idea", "bulb", PR.t("想法")]];
  const ICON = Object.fromEntries(PR.NOTE_TAGS.map(([k, i]) => [k, i]));
  PR.noteTag = (n) => ((n || {}).ui || {}).tag || "";
  function repaint() { PR.renderPdfMarks && PR.renderPdfMarks(); PR.renderFlags && PR.renderFlags(); PR.renderMargin && PR.renderMargin(); if (PR.notesPanelOpen && PR.notesPanelOpen()) PR.renderNotesPanel(); }
  PR.setNoteTag = function (id, tag) {
    const n = live(id);
    if (!n) return;
    const ui = Object.assign({}, n.ui), off = !tag || ui.tag === tag;
    if (off) { delete ui.tag; delete ui.done; } else { ui.tag = tag; delete ui.done; }
    PR.saveNote(Object.assign({}, n, { ui }), { ui: true });
    repaint();
  };
  PR.toggleDone = function (id) { const n = live(id); if (!n) return; const ui = Object.assign({}, n.ui); if (ui.done) delete ui.done; else ui.done = true; PR.saveNote(Object.assign({}, n, { ui }), { ui: true }); repaint(); };
  /* 標籤、卡片最前面那個小圖示；待辦是打得了勾的方框 */
  PR.tagMark = function (n) {
    const t = PR.noteTag(n);
    if (!ICON[t]) return "";
    if (t === "todo") return '<button class="nt nt-todo' + (n.ui.done ? " done" : "") + '" data-nt-done title="' + PR.esc(n.ui.done ? PR.t("還沒做完") : PR.t("做完了")) + '">' + PR.icon("check", "sm") + "</button>";
    return '<i class="nt nt-' + t + '" title="' + PR.esc(PR.NOTE_TAGS.find((x) => x[0] === t)[2]) + '">' + PR.icon(ICON[t], "sm") + "</i>";
  };
  PR.tagRow = (n) => '<span class="nt-row">' + PR.NOTE_TAGS.map(([k, icon, name]) => '<button data-nt="' + k + '" class="nt-' + k + (PR.noteTag(n) === k ? " on" : "") + '" title="' + PR.esc(name) + '">' + PR.icon(icon, "sm") + "</button>").join("") + "</span>";
  document.addEventListener("click", (e) => {
    const d = e.target.closest && e.target.closest("[data-nt-done]"), t = e.target.closest && e.target.closest("[data-nt]");
    if (!d && !t) return;
    const el = e.target.closest("[data-note]");
    if (!el) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (d) return PR.toggleDone(el.dataset.note);
    const draft = PR.stickyDraft && PR.stickyDraft();
    if (draft && draft.id === el.dataset.note && !live(draft.id)) {  // 還沒存的草稿：先記在草稿上，存的時候跟著走
      draft.ui = Object.assign({}, draft.ui); if (draft.ui.tag === t.dataset.nt) delete draft.ui.tag; else draft.ui.tag = t.dataset.nt;
    } else PR.setNoteTag(el.dataset.note, t.dataset.nt);
    PR.$$("[data-nt]", t.parentElement).forEach((b) => b.classList.toggle("on", b === t && !t.classList.contains("on")));
  }, true);

  /* ---------- 貼圖 ---------- */
  let mouse = null;
  document.addEventListener("mousemove", (e) => { mouse = { x: e.clientX, y: e.clientY }; }, { passive: true, capture: true });
  function under(p) {  // 滑鼠（或畫面中間）在哪一頁的哪裡
    const v = scroller.getBoundingClientRect(), x = p && p.x > v.left && p.x < v.right ? p.x : v.left + v.width / 2, y = p && p.y > v.top + 40 && p.y < v.bottom ? p.y : v.top + v.height * 0.4;
    for (const { node } of nodes()) { const r = node.getBoundingClientRect(); if (y <= r.bottom) return { page: +node.dataset.n, x: Math.max(0, Math.min(0.85, (x - r.left) / r.width)), y: Math.max(0, Math.min(0.92, (y - r.top) / r.height)), W: r.width }; }
    return null;
  }
  async function putImages(files, at) {
    const spot = under(at);
    if (!spot) return;
    let i = 0;
    for (const f of files) {
      try {
        const r = await fetch("/api/p/" + PR.pid + "/clip", { method: "POST", headers: { "Content-Type": f.type || "image/png", "X-Token": PR.token || "" }, body: f }), d = await r.json();
        if (!r.ok) throw new Error(d.error || "HTTP " + r.status);
        const size = await createImageBitmap(f).then((b) => [b.width, b.height], () => [400, 300]), w = Math.round(Math.min(spot.W * 0.42, Math.max(140, size[0] / 2)));
        const n = { id: PR.uid("n"), kind: "note", side: "pdf", page: spot.page, at: [+spot.x.toFixed(4), +spot.y.toFixed(4)], color: PR.ls.get("easyread-note-color", "yellow"), body: "![](" + d.src + ")", created: PR.nowIso(), ui: { pin: true, x: +(spot.x + i * 0.02).toFixed(4), y: +(spot.y + i * 0.03).toFixed(4), w } };
        PR.saveNote(n);
        i++;
      } catch (e) { PR.toast(PR.t("圖片沒附上：{msg}", { msg: PR.esc(e.message) })); }
    }
    if (i) { repaint(); PR.toast(PR.t("圖貼在第 {p} 頁了：抓右下角改大小，拖著換位置", { p: spot.page }), null, 2600); }
  }
  /* 上次在這份文件的筆記裡沒收好的白板、語音（drafts.js）：放回原來那一則；本來就是新的、找不到了，就放進現在這一頁的筆記 */
  let restored = false;
  function restore() {
    if (restored || !S.reader || PR.store.mode !== "server" || !PR.restoreDrafts) return;
    restored = true;
    const R = S.reader, star = (v) => (v && v.star ? { star: true } : {});
    PR.restoreDrafts({
      upload: async (f) => { const r = await fetch("/api/p/" + PR.pid + "/clip", { method: "POST", headers: { "Content-Type": f.type || "image/png", "X-Token": PR.token || "" }, body: f }), d = await r.json(); if (!r.ok) throw new Error(d.error || "HTTP " + r.status); return d.src; },
      swap(ref, src) {
        const old = "](" + ref + ")", fix = (s) => s.split(old).join("](" + src + ")"), has = (v) => String((v || {}).body || "").includes(old);
        const n = PR.myNotes().find(has), p = Object.keys(R.page_notes || {}).find((k) => has(R.page_notes[k]));
        if (n) PR.saveNote(Object.assign({}, n, { body: fix(n.body) }));
        else if (p) PR.commit(Object.assign({ op: "page_note", page: +p, body: fix(R.page_notes[p].body) }, star(R.page_notes[p])));
        else if (has(R.paper_note)) PR.commit({ op: "paper_note", body: fix(R.paper_note.body) });
        else return false;
        return true;
      },
      add(md) {
        const p = (PR.pdfPage && PR.pdfPage()) || 1, v = (R.page_notes || {})[p] || {};
        PR.commit(Object.assign({ op: "page_note", page: p, body: [v.body, md].filter(Boolean).join("\n\n") }, star(v)));
      },
      said(k) {
        repaint();
        PR.toast(k === "board" ? PR.t("上次沒收好的白板，放回筆記裡了") : PR.t("上次沒收好的語音，放回筆記裡了"), { label: PR.t("看看"), fn: () => PR.toggleNotesPanel && PR.toggleNotesPanel(true) }, 6000);
      },
    });
  }
  PR.on("pages-built", () => setTimeout(restore, 900));  // 等它回到上次讀的那一頁
  setTimeout(restore, 5000);  // 文章模式不排頁面

  const pics = (dt) => Array.from((dt && dt.files) || []).filter((f) => /^image\//.test(f.type));
  document.addEventListener("paste", (e) => {
    if (!pdf() || PR.store.mode !== "server" || e.defaultPrevented || (e.target.closest && e.target.closest("textarea, input, [contenteditable], .side-panel:not(#pageview)"))) return;
    const fs = pics(e.clipboardData);
    if (fs.length) { e.preventDefault(); putImages(fs, mouse); }
  });
  scroller.addEventListener("dragover", (e) => { if (pdf() && Array.from((e.dataTransfer || {}).types || []).includes("Files")) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
  scroller.addEventListener("drop", (e) => { const fs = pics(e.dataTransfer); if (!fs.length || !pdf() || PR.store.mode !== "server") return; e.preventDefault(); e.stopPropagation(); putImages(fs, { x: e.clientX, y: e.clientY }); });

  /* ---------- 書籤緞帶 ---------- */
  const starred = (p) => !!((((S.reader || {}).page_notes || {})[p]) || {}).star;
  PR.toggleStar = function (p) {
    p = p || PR.pdfPage();
    const pn = ((S.reader || {}).page_notes || {})[p] || {}, on = !pn.star;
    PR.commit(Object.assign({ op: "page_note", page: p, body: pn.body || "" }, on ? { star: true } : {}));
    ribbons();
    const r = on && (nodes()[p - 1] || { node: document }).node.querySelector(".pv-rib");
    if (r && r.animate) r.animate([{ transform: "translateY(-100%)" }, { transform: "translateY(12%)" }, { transform: "none" }], { duration: 420, easing: "cubic-bezier(.22,1,.36,1)" });
    if (PR.notesPanelOpen && PR.notesPanelOpen()) PR.renderNotesPanel();
    PR.toast(on ? PR.t("第 {p} 頁加了書籤（⇧B 在書籤之間跳）", { p }) : PR.t("第 {p} 頁的書籤拿掉了", { p }), null, 1500);
  };
  PR.nextStar = function (d) { const l = Object.keys((S.reader || {}).page_notes || {}).map(Number).filter(starred).sort((a, b) => a - b), p = PR.pdfPage(); if (!l.length) return PR.toast(PR.t("還沒有書籤：按 B 加一個"), null, 1500); const n = d < 0 ? l.slice().reverse().find((x) => x < p) || l[l.length - 1] : l.find((x) => x > p) || l[0]; PR.jumpedAt = Date.now(); PR.openPage(n); };
  function ribbons() { nodes().forEach(({ node }, i) => { const on = starred(i + 1), r = node.querySelector(":scope > .pv-rib"); if (on && !r) node.append(PR.el("button", { class: "pv-rib", title: PR.t("書籤：點一下拿掉"), "aria-label": PR.t("書籤") })); else if (!on && r) r.remove(); }); }
  document.addEventListener("click", (e) => { const r = e.target.closest && e.target.closest(".pv-rib"); if (r) { e.stopPropagation(); PR.toggleStar(+r.parentElement.dataset.n); } }, true);
  PR.on("pages-built", () => setTimeout(ribbons, 0)); PR.on("remote", ribbons); PR.on("reader", (op) => { if (op && op.op === "page_note") ribbons(); });

  /* ---------- 背誦模式 ---------- */
  let on = false, bar = null, total = 0;
  const masks = () => (pdf() ? PR.$$("#pageview .pv-mark:not(.q), #pageview .pv-ink .ik.tape") : PR.$$("#paper mark.hl:not(.q)"));
  const idOf = (m) => (m.dataset.note || (m.closest("[data-note]") || { dataset: {} }).dataset.note || "") + (m.dataset.i != null ? ":" + m.dataset.i : "");
  const open = new Set();
  PR.recallOn = () => on;
  PR.toggleRecall = function (want) {
    want = want == null ? !on : !!want;
    if (want === on) return;
    if (want) {
      const n = PR.myNotes().filter((x) => (x.kind !== "question" && (x.rects || (x.quote && !pdf()))) || (x.ink || []).some((s) => s.t === "tape"));
      if (!n.length) return PR.toast(PR.t("先把要背的地方畫線（或用畫筆的膠帶蓋住），再進背誦模式"), null, 3200);
      total = n.length;
    }
    on = want; open.clear();
    body.classList.toggle("recall", on);
    if (on && PR.closeSticky) PR.closeSticky();
    sync(); draw(); PR.emit("tools");
  };
  function sync() { if (!on) return; masks().forEach((m) => m.classList.toggle("open", open.has(idOf(m)))); }
  function draw() {
    if (!on) { if (bar) { const b = bar; bar = null; b.classList.remove("open"); setTimeout(() => b.remove(), 240); } return; }
    if (!bar) { bar = PR.el("div", { class: "fr-pill rc-bar" }); (pdf() ? PR.$("#pageview") : body).append(bar); requestAnimationFrame(() => bar && bar.classList.add("open")); }
    bar.innerHTML = PR.icon("l-brain", "sm") + "<b>" + open.size + "</b><span>/ " + total + '</span><button data-rcl="next" title="' + PR.esc(PR.t("掀開下一格（空白鍵）")) + '">' + PR.icon("next", "sm") + '</button><button data-rcl="hide" title="' + PR.esc(PR.t("全部蓋回去")) + '">' + PR.icon("undo2", "sm") + '</button><button data-rcl="show" title="' + PR.esc(PR.t("全部掀開")) + '">' + PR.icon("eye", "sm") + '</button><button data-rcl="off" title="' + PR.esc(PR.t("離開（Esc）")) + '">' + PR.icon("x", "sm") + "</button>";
  }
  function flip(id, force) { if (force === true || (force == null && !open.has(id))) open.add(id); else open.delete(id); sync(); draw(); }
  const ordered = () => PR.myNotes().filter((x) => x.kind !== "question" && (pdf() ? x.rects || (x.ink || []).some((s) => s.t === "tape") : x.quote)).sort((a, b) => (pdf() ? (a.page || 0) - (b.page || 0) || ((a.rects || [[0, ((a.ui || {}).box || [0, 0])[1]]])[0][1] - (b.rects || [[0, ((b.ui || {}).box || [0, 0])[1]]])[0][1]) : (PR.order[a.anchor] || 0) - (PR.order[b.anchor] || 0)));
  function next() {
    const p = pdf() ? PR.pdfPage() : 0, list = ordered(), n = list.find((x) => (x.page || 0) >= p && !isOpen(x)) || list.find((x) => !isOpen(x));
    if (!n) return PR.toast(PR.t("全部掀開了，都記得嗎？"), null, 1800);
    (n.ink ? n.ink.map((s, i) => (s.t === "tape" ? n.id + ":" + i : "")).filter(Boolean) : [n.id]).forEach((k) => open.add(k));
    if (pdf()) { const r = (n.rects || [[0, ((n.ui || {}).box || [0, 0.3])[1]]])[0], e = nodes()[n.page - 1].node.getBoundingClientRect(), v = scroller.getBoundingClientRect(), y = e.top + r[1] * e.height; if (y < v.top + 70 || y > v.bottom - 160) PR.pdfGoto(n.page, r[1]); }
    else { const m = document.querySelector('#paper mark[data-note="' + n.id + '"]'); if (m) m.scrollIntoView({ block: "center", behavior: "smooth" }); }
    sync(); draw();
  }
  const isOpen = (x) => (x.ink ? x.ink.every((s, i) => s.t !== "tape" || open.has(x.id + ":" + i)) : open.has(x.id));
  document.addEventListener("click", (e) => {
    if (!e.target.closest) return;
    const b = e.target.closest("[data-rcl]");
    if (b) { e.stopPropagation(); const k = b.dataset.rcl; if (k === "next") return next(); if (k === "off") return PR.toggleRecall(false); if (k === "hide") open.clear(); else ordered().forEach((n) => (n.ink ? n.ink.forEach((s, i) => s.t === "tape" && open.add(n.id + ":" + i)) : open.add(n.id))); sync(); return draw(); }
    if (!on || body.classList.contains("ink-mode") || String(getSelection())) return;
    const tape = e.target.closest(".ik.tape"), art = e.target.closest("#paper mark.hl");
    if (tape || art) { e.preventDefault(); e.stopImmediatePropagation(); return flip(idOf(tape || art)); }
    if (!e.target.closest("#pageview .pv-page") || e.target.closest(".fl, .pc, .pv-sticky, button, a")) return;
    const id = PR.pdfNoteAt && PR.pdfNoteAt(e);
    if (id && (live(id) || {}).kind !== "question") { e.preventDefault(); e.stopImmediatePropagation(); flip(id); }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target.closest && e.target.closest("textarea, input, [contenteditable]")) || (PR.presenting && PR.presenting())) return;
    if (on && e.key === " ") next(); else if (on && e.key === "Escape") PR.toggleRecall(false);
    else if (pdf() && e.key === "B" && e.shiftKey) PR.nextStar(1);
    else return;
    e.preventDefault(); e.stopImmediatePropagation();
  }, true);
  const marks = PR.renderPdfMarks;
  if (marks) PR.renderPdfMarks = function (only) { marks(only); sync(); };
  PR.on("rendered", () => setTimeout(sync, 0)); PR.on("margin-rendered", sync); PR.on("ink-drawn", sync);

  /* ---------- 標籤攤開全文 ---------- */
  PR.flagsFull = () => !!PR.ls.get("easyread-flags-full", false);
  PR.setFlagsFull = function (v) { PR.ls.set("easyread-flags-full", !!v); body.classList.toggle("fl-full", !!v); PR.renderFlags && PR.renderFlags(); };
  body.classList.toggle("fl-full", PR.flagsFull());
})(window.PR);
