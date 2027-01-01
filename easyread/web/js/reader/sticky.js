/* 筆記打開來寫、看的那一張（卡片本身是 margin.js 的 cardHtml）：PDF 和文章優先共用。
   - 打開：點頁邊的標籤（flags.js）、選字按「筆記／問 AI」、框選一塊（region.js）、點頁上的標記、頁緣的「＋」。
   - 開在頁面外面的空白處、對著它說的那一段，不蓋住正在讀的內容；空白不夠寬才往頁面上靠。整張都看得到。
   - 收起：Esc、⌘↩、點別的地方（自動存），變回頁邊的標籤。
   - 抓標題列拖：拖到頁面上＝釘在那裡（之後一直攤開著），拖回空白處＝只是換高度。
   - 新開的先是草稿：寫了字才存，空著收起就什麼都不留。
   - 提問：Enter 送出，回答直接流進這張卡片（ask.js）。
   - 選字翻譯：譯文出現在同一種小框裡，可以複製、存成筆記。
   - 本頁筆記（PR.openPageSheet）：點頁角那一片就在旁邊打開來寫，和右側面板「本頁」是同一份。
   一次只開一張。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  let cur = null;  // { id, page, draft, edit, tr }；tr：選字翻譯 { sel, text, model, error, streaming, ctrl }
  let box = null;

  const flags = () => !!(PR.noteView && PR.noteView() === "flags");
  /* 畫在哪：PDF 的那一頁，或文章那張紙。host 是放它的元素、base 是量位置的那張紙、view 是看得到的範圍 */
  function hostOf() {
    if (!cur) return null;
    if (cur.art) {
      const side = document.body.classList.contains("side-open") ? (PR.$("#notespanel").offsetWidth || 0) : 0;
      return { host: PR.$("#stage"), base: PR.$("#paper"), view: { left: 0, right: innerWidth - side, top: 0, bottom: innerHeight } };
    }
    const e = entryOf(cur.page);
    return e ? { host: e.node, base: e.node, view: PR.$(".pv-scroll").getBoundingClientRect() } : null;
  }
  const paintMarks = (c) => { if (c.art) { if (PR.applyMarks) PR.applyMarks(); if (PR.renderMargin) PR.renderMargin(); } else PR.renderPdfMarks(c.page); };
  const saved = (id) => { const n = (S.reader.notes || {})[id]; return n && !n.deleted ? n : null; };
  const noteOf = () => (cur ? saved(cur.id) || cur.draft : null);
  PR.stickyNote = () => (cur ? cur.id : null);
  PR.stickyDraft = () => (cur && cur.draft ? cur.draft : null);
  const entryOf = (page) => (PR.pageNodes ? PR.pageNodes() : [])[page - 1];
  const act = (a, icon, title) => '<button data-a="' + a + '" title="' + PR.esc(title) + '">' + PR.icon(icon, "sm") + "</button>";

  /* ---------- 位置：頁面外面的空白處，頂端對著它說的那一段 ---------- */
  function anchorY(n, base) {  // 在那張紙上的高度（px）
    if (cur.sheet) return 0;
    if (cur.art) {
      const m = PR.$$('#paper mark[data-note="' + n.id + '"], #paper [data-mirror="' + n.id + '"]').find((x) => x.getClientRects().length), el = m || document.getElementById("b-" + n.anchor);
      return el ? el.getBoundingClientRect().top - base.getBoundingClientRect().top : 0;
    }
    const y = n.ui && n.ui.my != null && flags() ? n.ui.my : n.region ? n.region[1] : n.rects && n.rects.length ? n.rects[0][1] : n.at ? n.at[1] : 0.08;
    return y * base.offsetHeight;
  }
  const TR_SIZE = "easyread-tr-size", SHEET_SIZE = "easyread-sheet-size";  // 選字翻譯、本頁筆記上次拉成多大
  const localSize = () => (cur.tr ? TR_SIZE : cur.sheet ? SHEET_SIZE : null);
  function place() {
    const n = cur && (cur.sheet ? {} : noteOf()), h = n && hostOf();
    if (!n || !h || !box) return;
    const { host, base, view } = h, br = base.getBoundingClientRect(), hr = host.getBoundingClientRect(), W = br.width, H = br.height;
    const ox = br.left - hr.left, oy = br.top - hr.top;
    const ui = localSize() ? PR.ls.get(localSize(), null) || {} : n.ui || {}, card = box.firstElementChild;
    const left = !localSize() && ui.side === "l", room = (left ? br.left - view.left : view.right - br.right) - 16;
    const want = cur.sheet ? 440 : n.kind === "question" || cur.tr ? 380 : 320;
    const w = Math.round(Math.max(220, Math.min(view.right - view.left - 16, ui.w || Math.min(want, Math.max(cur.sheet ? 360 : 280, room)))));
    box.style.width = w + "px";
    if (card) { card.style.width = w + "px"; if (ui.h) card.style.height = ui.h + "px"; }
    if (box.classList.contains("dragging")) return;
    const bh = box.offsetHeight, top0 = view.top - br.top + (cur.art ? 66 : 62), bot = view.bottom - br.top - 14;
    let x, y;
    if (ui.pin && ui.x != null) { x = ui.x * W; y = ui.y * H; }
    else {
      const rail = PR.$("#noterail"), edge = rail && !rail.hidden && rail.offsetWidth ? 24 : 8;  // 最右邊那條總覽尺留著看得到
      x = left ? Math.max(view.left - br.left + 8, -w - 8) : Math.min(W + 8, view.right - br.left - w - edge);
      y = cur.y != null ? cur.y : anchorY(n, base) - 6;
      // 整張要看得到：第一次擺、或寫著寫著長到畫面外才往上讓；讀者自己捲走了就不追
      if (cur.y == null) y = Math.max(Math.min(y, bot - bh), Math.min(top0, Math.max(0, y)));
      else if (y + bh > bot && y < bot && y > top0) y = Math.max(top0, bot - bh);
      cur.y = y;
    }
    box.style.bottom = "auto";
    box.style.left = Math.round(ox + x) + "px";
    box.style.top = Math.round(oy + Math.max(cur.art ? -40 : 0, y)) + "px";
    clearFab();
  }
  /* 右下角「問 AI」那顆球：卡片長到它底下時先讓開，卡片最下面那排按鈕才按得到 */
  function clearFab() {
    const fab = PR.$(".pv-ai");
    if (!fab) return;
    const b = fab.offsetWidth && box && box.isConnected ? box.getBoundingClientRect() : null, f = b && fab.getBoundingClientRect();
    fab.classList.toggle("away", !!b && b.right > f.left - 8 && b.left < f.right + 8 && b.bottom > f.top - 8 && b.top < f.bottom + 8);
  }
  document.addEventListener("scroll", PR.throttle(() => { if (cur || PR.$(".pv-ai.away")) clearFab(); }, 90), { passive: true, capture: true });

  /* ---------- 畫 ---------- */
  function render() {
    if (!cur) return;
    if (cur.tr) return renderTr();
    if (cur.sheet) return renderSheet();
    const n = noteOf(), h = hostOf();
    if (!n || !h) { PR.closeSticky({ discard: true }); return; }
    mountBox(h.host);
    box.innerHTML = PR.cardHtml({ src: "mine", data: n, anchor: PR.blockById[n.anchor] ? n.anchor : "page:" + n.page }, cur.edit ? n.id : null);
    PR.prepCard(box.firstChild);
    // 剛框好的一塊（還沒寫字的草稿）：除了問 AI、寫筆記，還可以把它釘在旁邊對照著讀，或設成這份文件的封面（pins.js）
    if (cur.draft && n.region && !n.spans && PR.pinRegion) box.insertAdjacentHTML("beforeend", '<div class="st-extras">' +
      '<button data-rx="pin" title="' + PR.esc(PR.t("釘在旁邊：往下讀的時候它一直在")) + '">' + PR.icon("pin", "sm") + "</button>" +
      (PR.store.mode === "server" ? '<button data-rx="cover" title="' + PR.esc(PR.t("設為這份文件的封面")) + '">' + PR.icon("image", "sm") + "</button>" : "") + "</div>");
    place();
  }
  /* 從哪一片標籤長出來的：第一次放上去時從那裡展開（縮放的原點在標籤那一側） */
  function mountBox(host) {
    if (!box) { box = document.createElement("div"); box.className = "pv-sticky"; }
    if (box.parentNode !== host) host.append(box);
  }
  /* 本頁筆記：和右側面板「本頁」同一份，在頁面旁邊就地寫 */
  function renderSheet() {
    const h = hostOf();
    if (!h) return;
    mountBox(h.host);
    const body = (((S.reader || {}).page_notes || {})[cur.page] || {}).body || "";
    box.innerHTML = '<div class="card mine psheet editing"><div class="hd"><span class="ic">' + PR.icon("notebook", "sm") + '</span><span class="lbl">' + PR.t("本頁筆記") + '</span><span class="where on">p.' + cur.page + '</span><span class="grow"></span><span class="acts on">' +
      act("sheetpanel", "panelright", PR.t("在右側面板打開")) + act("sheetclose", "x", PR.t("收合（Esc）")) + "</span></div>" + PR.mdEd('<textarea rows="1" placeholder="' + PR.esc(PR.t("本頁筆記…")) + '">' + PR.esc(body) + "</textarea>") + "</div>";
    PR.prepCard(box.firstChild);
    place();
  }
  PR.openPageSheet = function (page) {
    if (cur && cur.sheet && cur.page === page) return PR.closeSticky();
    PR.closeSticky();
    if (!entryOf(page) || !(PR.pdfMain && PR.pdfMain())) return PR.toggleNotesPanel && PR.toggleNotesPanel(true, "page");
    cur = { id: "page:" + page, page, sheet: true, edit: true };
    if (PR.flagOpen) PR.flagOpen(cur.id);
    render();
    focus();
  };
  function saveSheet(value) {
    const was = ((S.reader || {}).page_notes || {})[cur.page] || {}, body = value == null ? "" : value;
    if (body !== (was.body || "")) PR.commit(Object.assign({ op: "page_note", page: cur.page, body }, was.star ? { star: true } : {}));
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".st-extras [data-rx]");
    if (!b || !cur || !cur.draft || !cur.draft.region) return;
    const page = cur.page, rect = cur.draft.region.slice();
    PR.closeSticky({ discard: true });
    if (b.dataset.rx === "pin") PR.pinRegion(page, rect);
    else if (PR.setCover) PR.setCover(page, rect);
  });
  PR.renderSticky = () => { if (cur && !cur.tr && !cur.edit) render(); else if (cur && cur.edit) place(); };
  /* 整張要看得到：超出去就把頁面捲一點 */
  function reveal() {
    if (!box) return;
    const h = hostOf(), r = box.getBoundingClientRect();
    if (h && (r.bottom > h.view.bottom + 4 || r.top < h.view.top) && r.height < h.view.bottom - h.view.top - 70) box.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  function focus() {
    const ta = box && box.querySelector("textarea");
    if (!ta) return;
    PR.autosize(ta);
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(ta.value.length, ta.value.length);
    reveal();
  }
  /* 筆記裡的圖片載入後高度才定下來 */
  document.addEventListener("load", (e) => { if (box && e.target && e.target.tagName === "IMG" && box.contains(e.target)) { place(); reveal(); } }, true);

  /* ---------- 拖位置、拉大小：抓標題列拖；右下角拉大小（CSS resize）。放開時記在筆記裡（ui），下次打開還在那裡 ---------- */
  function rememberUi(patch) {
    if (!cur) return;
    if (localSize()) { const old = PR.ls.get(localSize(), null) || {}; if (patch.w || patch.h) PR.ls.set(localSize(), { w: patch.w || old.w, h: patch.h || old.h }); return; }
    const n = saved(cur.id);
    if (n) PR.saveNote(Object.assign({}, n, { ui: Object.assign({}, n.ui, patch) }), { ui: true });
    else if (cur.draft) cur.draft.ui = Object.assign({}, cur.draft.ui, patch);
  }
  document.addEventListener("mousedown", (e) => {
    const hd = box && e.target.closest && e.target.closest(".pv-sticky .card > .hd");
    if (!hd || e.button !== 0 || e.target.closest("button, input, textarea, a")) return;
    e.preventDefault();
    const h = hostOf();
    if (!h) return;
    const x0 = e.clientX, y0 = e.clientY, left0 = box.offsetLeft, top0 = box.offsetTop;
    let moved = false;
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
      moved = true;
      box.classList.add("dragging");
      box.style.left = Math.round(left0 + dx) + "px";
      box.style.top = Math.round(top0 + dy) + "px";
    };
    const up = () => {
      document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up);
      box.classList.remove("dragging");
      if (!moved || !cur) return;
      const b = box.getBoundingClientRect(), p = h.base.getBoundingClientRect(), f = (v) => +v.toFixed(4), mid = b.left + Math.min(b.width / 2, 90);
      cur.y = b.top - p.top;
      if (cur.tr || cur.sheet || cur.art) return;
      const n = saved(cur.id) || cur.draft, ui = Object.assign({}, n.ui);
      // 拖到頁面上：釘在那裡；拖到頁面外的空白：還是一片標籤，只是換了高度、換了邊
      if (mid > p.left && mid < p.right - 10) Object.assign(ui, { pin: true, x: f((b.left - p.left) / p.width), y: f((b.top - p.top) / p.height), w: ui.w || Math.round(b.width) });
      else { delete ui.pin; ui.my = f(Math.max(0, (b.top - p.top) / p.height)); if (mid <= p.left) ui.side = "l"; else delete ui.side; }
      if (saved(cur.id)) PR.saveNote(Object.assign({}, n, { ui }), { ui: true }); else cur.draft.ui = ui;
    };
    document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
  });
  /* 拉了大小（瀏覽器的 resize 把手改的是卡片的 inline 寬高）：放開滑鼠時記下來 */
  document.addEventListener("mouseup", () => {
    const card = box && box.firstElementChild;
    if (!card || !card.style.width && !card.style.height) return;
    const w = Math.round(parseFloat(card.style.width) || 0), h = Math.round(parseFloat(card.style.height) || 0);
    if (!cur) return;
    const old = localSize() ? PR.ls.get(localSize(), null) || {} : (saved(cur.id) || cur.draft || {}).ui || {};
    if ((w && w !== (old.w || 0) && w !== Math.round(parseFloat(box.style.width) || 0)) || (h && h !== (old.h || 0))) {
      box.style.width = w + "px";
      rememberUi({ w: w || old.w, h: h || old.h });
    }
  });

  PR.openSticky = function (id, opts) {
    opts = opts || {};
    if (cur && cur.id === id && !opts.draft) {
      if (opts.edit && !cur.edit) { cur.edit = true; PR.editingNote = id; render(); focus(); }
      return;
    }
    PR.closeSticky();
    const n = opts.draft || saved(id);
    if (!n) return;
    const art = !(PR.pdfMain && PR.pdfMain());
    if (!art && (!n.page || !entryOf(n.page))) return;
    // 從筆記面板、總覽尺點過來：那一頁不在畫面上才翻過去（就在眼前的話，頁面一動都不要動）
    if (!art && !opts.draft) { const r = entryOf(n.page).node.getBoundingClientRect(), v = PR.$(".pv-scroll").getBoundingClientRect(); if (r.bottom < v.top + 80 || r.top > v.bottom - 80) PR.openPage(n.page, null, { instant: true }); }
    const empty = !(n.body || "").trim();
    cur = { id, page: n.page || 0, art, draft: opts.draft || null, edit: !!(opts.edit || opts.draft || empty) };
    if (cur.edit) PR.editingNote = id;
    if (PR.flagOpen) PR.flagOpen(id);
    render();
    paintMarks(cur);
    if (cur.edit) { focus(); if (PR.chatModel) PR.chatModel.load().then(() => PR.emit("chat-model")); }
    else setTimeout(reveal, 60);
  };

  /* 存：草稿寫了字才存成筆記；finishing 是收起時（空的問題／框選／新開的會刪掉，見 PR.finishNote） */
  function save(value, finishing) {
    if (!cur || cur.tr) return;
    if (cur.sheet) return saveSheet(value);
    const body = (value || "").trim();
    const n = saved(cur.id);
    if (!n) {
      if (!body || !cur.draft) return;
      PR.saveNote(Object.assign({}, cur.draft, { body }));
      cur.draft = null;
      return;
    }
    if (finishing) PR.finishNote(n, value || "");
    else if (body && body !== (n.body || "")) PR.saveNote(Object.assign({}, n, { body, kind: n.kind === "highlight" ? "note" : n.kind }));
  }
  const autosave = PR.debounce(() => { const ta = cur && cur.edit && box && box.querySelector("textarea"); if (ta) save(ta.value, false); }, 600);

  PR.closeSticky = function (opts) {
    if (!cur) return;
    const c = cur;
    autosave.cancel();
    if (c.tr) { if (c.tr.ctrl) c.tr.ctrl.abort(); }
    else if (!(opts && opts.discard)) {
      const ta = c.edit && box && box.querySelector("textarea");
      if (ta) save(ta.value, true);
    }
    cur = null;
    if (PR.editingNote === c.id) PR.editingNote = null;
    if (box) { if (PR.foldAway) PR.foldAway(box); box.remove(); box = null; }
    clearFab();
    if (PR.flagOpen) PR.flagOpen(null);
    paintMarks(c);
    if (PR.notesPanelOpen && PR.notesPanelOpen()) PR.renderNotesPanel();
  };

  /* 編輯時換「筆記／提問」或顏色 */
  PR.stickyPatch = function (patch) {
    if (!cur || cur.tr) return;
    const ta = box && box.querySelector("textarea");
    const body = ta ? ta.value.trim() : null;
    const n = saved(cur.id);
    if (n) PR.saveNote(Object.assign({}, n, body != null ? { body } : {}, patch));
    else if (cur.draft) Object.assign(cur.draft, body != null ? { body } : {}, patch);
    if (patch.kind && noteOf() && noteOf().region) PR.ls.set("easyread-region-kind", patch.kind);  // 框選後預設開哪一種：記上次用的
    if (patch.color) PR.ls.set("easyread-note-color", patch.color);  // 下一則新的用同一個顏色
    render(); focus();
    paintMarks(cur);
  };

  /* 送出問題：存成提問、收起編輯，回答流進這張卡片 */
  PR.stickySend = function (text, mode) {
    if (!cur || cur.tr) return;
    const ta = box && box.querySelector("textarea");
    const body = (text || (ta ? ta.value : "")).trim();
    const n = noteOf();
    if (!body || !n) return;
    autosave.cancel();
    PR.saveNote(Object.assign({}, n, { body, kind: "question", mode: mode || undefined }));
    cur.draft = null; cur.edit = false;
    if (PR.editingNote === cur.id) PR.editingNote = null;
    render();
    paintMarks(cur);
    PR.askInline(cur.id);
  };

  /* ---------- 選字翻譯 ---------- */
  function renderTr() {
    const t = cur.tr, h = hostOf();
    if (!h) return;
    mountBox(h.host);
    const q = t.sel.quote || "";
    box.innerHTML = '<div class="card tr"><div class="hd"><span class="ic">' + PR.icon("en", "sm") + '</span><span class="lbl">' + PR.t("翻譯") + '</span><span class="meta on">' + PR.esc(t.model || "") + "</span>" +
      (t.streaming ? '<span class="spin"></span>' : "") + '<span class="grow"></span><span class="acts on">' +
      (t.streaming ? act("trstop", "stop", PR.t("停止")) : (t.text ? act("trcopy", "copy", PR.t("复制")) + act("trsave", "note", PR.t("儲存為筆記")) : "") + act("trredo", "redo", PR.t("重新翻譯"))) +
      act("trclose", "x", PR.t("关闭")) + "</span></div>" +
      '<div class="quote" lang="en">' + (/[A-Za-z]{2}/.test(q) ? PR.sayHtml(q) : "") + PR.esc(q.length > 160 ? q.slice(0, 160) + "…" : q) + "</div>" +
      '<div class="body">' + (t.error ? '<p class="err">' + PR.esc(t.error) + "</p>" : t.text ? PR.mdBlocks(t.text, t.streaming ? { live: true } : null) : '<p class="thinking"><i class="orb busy"></i></p>') + "</div></div>";
    place();
  }
  const paintTr = PR.throttle(() => {
    const b = cur && cur.tr && box && box.querySelector(".body");
    if (b && cur.tr.text) b.innerHTML = PR.mdBlocks(cur.tr.text, { live: true });
    const m = cur && cur.tr && box && box.querySelector(".meta");
    if (m && cur.tr.model) m.textContent = cur.tr.model;
  }, 60);
  async function runTr() {
    const mine = cur, t = cur.tr;
    Object.assign(t, { text: "", error: "", streaming: true, ctrl: new AbortController() });
    renderTr();
    try {
      const res = await fetch("/api/p/" + PR.pid + "/quick", {
        method: "POST", signal: t.ctrl.signal, headers: { "Content-Type": "application/json", "X-Token": PR.token || "" },
        body: JSON.stringify({ mode: "translate", text: t.sel.quote }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || "HTTP " + res.status);
      const reader = res.body.getReader(), dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let i;
        while ((i = buf.indexOf("\n")) >= 0) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          const ev = JSON.parse(line);
          if (ev.model) { t.model = ev.model; paintTr(); }
          if (ev.t) { t.text += ev.t; paintTr(); }
          if (ev.error) t.error = ev.error;
        }
      }
    } catch (e) {
      if (e.name !== "AbortError") t.error = PR.t("翻譯失敗：{msg}", { msg: e.message });
    }
    t.streaming = false; t.ctrl = null;
    if (cur === mine) renderTr();
  }
  /* 選字工具列一出現就叫伺服器把翻譯用的模型行程拉起來（claude_live），按「翻譯」時少等一秒；一分鐘內只叫一次 */
  let warmAt = 0;
  PR.warmQuick = function () {
    if (Date.now() - warmAt < 60000 || !PR.canChat || !PR.canChat()) return;
    warmAt = Date.now();
    PR.api("/api/p/" + PR.pid + "/quick", { method: "POST", body: { mode: "warm" } }).catch(() => {});
  };
  /* sel：PR.pdfSelection() 的結果（頁碼、字元範圍、框、原話） */
  PR.translateSelection = function (sel) {
    if (!sel || !sel.page || !(sel.quote || "").trim()) return;
    PR.closeSticky();
    const id = PR.uid("n");
    // 翻譯時原文上先畫一道點線，看得出譯的是哪一段；不存
    cur = { id, page: sel.page, tr: { sel }, draft: { id, side: "pdf", page: sel.page, range: sel.range, rects: sel.rects, quote: sel.quote, anchor: sel.anchor || null, kind: "question", temp: true } };
    PR.renderPdfMarks(sel.page);
    runTr();
  };
  function trClick(a) {
    const t = cur.tr;
    if (a === "trstop") { if (t.ctrl) t.ctrl.abort(); }
    else if (a === "trclose") PR.closeSticky();
    else if (a === "trredo") runTr();
    else if (a === "trcopy") navigator.clipboard.writeText(t.text).then(() => PR.toast(PR.t("已复制")));
    else if (a === "trsave") {
      const d = cur.draft, page = cur.page;
      const note = { id: d.id, side: "pdf", page, range: d.range, rects: d.rects, quote: d.quote, anchor: d.anchor, kind: "note", color: "blue", body: t.text.trim(), created: PR.nowIso() };
      cur.draft = null;
      PR.closeSticky();
      PR.saveNote(note);
      PR.renderPdfMarks(page);
      PR.toast(PR.t("已儲存為筆記"), { label: PR.t("撤销"), fn: () => { PR.commit({ op: "note_del", id: note.id }); PR.renderPdfMarks(page); } }, 3200);
    }
  }

  /* ---------- 事件 ---------- */
  document.addEventListener("input", (e) => {
    if (!box || !box.contains(e.target) || !e.target.matches("textarea")) return;
    PR.autosize(e.target);
    autosave();
  });
  document.addEventListener("keydown", (e) => {
    if (!cur) return;
    const inTa = box && box.contains(e.target) && e.target.matches("textarea");
    if (inTa && !cur.tr) {
      const n = noteOf();
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !(e.metaKey || e.ctrlKey) && n && n.kind === "question" && box.querySelector('[data-a="send"]')) {
        e.preventDefault(); e.stopPropagation(); PR.stickySend(); return;
      }
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); e.stopPropagation(); PR.closeSticky(); return; }
    }
    if (e.key === "Escape" && !e.isComposing) {
      if (box && box.querySelector(".bk-menu.open, .bk-mention.open, .bk-pop")) return;  // 裡面的編輯器開著「/」選單、「@」清單、公式小框：Esc 先收那個
      e.preventDefault(); e.stopImmediatePropagation(); PR.closeSticky();
    }
  }, true);
  /* 點別的地方：收起（小圓點、選字工具列、選單不算） */
  document.addEventListener("mousedown", (e) => {
    if (!cur || !e.target.closest) return;
    if (e.target.closest(".pv-sticky, .pv-badge, .fl, .pc, .fl-add, #noterail, #ctxmenu, #selbar, #popover, .confirm, #toast, .dialog-backdrop, #tip")) return;
    PR.closeSticky();
  }, true);
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest(".pv-badge[data-note]");
    if (b) {
      e.stopPropagation(); e.preventDefault();
      if (cur && cur.id === b.dataset.note) PR.closeSticky(); else PR.openSticky(b.dataset.note);
      return;
    }
    const sh = cur && cur.sheet && box && box.contains(e.target) && e.target.closest('[data-a^="sheet"]');
    if (sh) {
      e.stopPropagation();
      const page = cur.page;
      PR.closeSticky();
      if (sh.dataset.a === "sheetpanel" && PR.toggleNotesPanel) { PR.openPage(page, null, { instant: true }); PR.toggleNotesPanel(true, "page"); }
      return;
    }
    const a = cur && cur.tr && box && box.contains(e.target) && e.target.closest("[data-a]");
    if (a) { e.stopPropagation(); trClick(a.dataset.a); }
  }, true);
  /* 快速問題的小按鈕（解釋／舉例…）：填進去直接送 */
  document.addEventListener("click", (e) => {
    const q = e.target.closest && e.target.closest(".card [data-q]");
    if (!q) return;
    const card = q.closest(".card");
    if (card.closest(".pv-sticky")) PR.stickySend(q.dataset.q, q.dataset.mode);
    else PR.sendQuestion(card.dataset.note, q.dataset.q, !!card.closest("#notespanel"), q.dataset.mode);
  });
  PR.on("remote", () => { if (cur && !cur.tr && !cur.sheet) { if (!noteOf()) PR.closeSticky({ discard: true }); else if (!cur.edit) render(); } });
  PR.on("md-preview", (ta) => { if (cur && box && box.contains(ta)) place(); });
  window.addEventListener("resize", PR.debounce(() => { if (cur) place(); }, 120));
})(window.PR);
