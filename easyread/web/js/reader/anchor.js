/* 划线锚定（参考 Hypothesis 的 TextQuote：原话 + 前后文）和选中文字后的浮动条。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  const SKIP = ".katex-mathml, .stale-tag, button, .en-title, .num";

  function textNodes(root) {
    const out = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.parentElement && n.parentElement.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    for (let n; (n = w.nextNode());) out.push(n);
    return out;
  }
  const fullText = (root) => textNodes(root).map((t) => t.data).join("");
  PR.fullText = fullText;

  function offsetOf(root, container, offset) {
    let pos = 0;
    for (const t of textNodes(root)) {
      if (t === container) return pos + offset;
      const r = document.createRange();
      r.selectNodeContents(t);
      if (r.comparePoint(container, offset) < 0) return pos;
      pos += t.data.length;
    }
    return pos;
  }

  function findQuote(text, q, prefix, suffix) {
    if (!q) return -1;
    let best = -1, bestScore = -1;
    for (let i = text.indexOf(q); i >= 0; i = text.indexOf(q, i + 1)) {
      let score = 0;
      if (prefix && text.slice(Math.max(0, i - prefix.length), i).endsWith(prefix.slice(-8))) score += 2;
      if (suffix && text.slice(i + q.length, i + q.length + suffix.length).startsWith(suffix.slice(0, 8))) score += 2;
      if (score > bestScore) { best = i; bestScore = score; }
    }
    return best;
  }

  function wrap(root, start, end, attrs) {
    let pos = 0;
    for (const t of textNodes(root)) {
      const a = pos, b = pos + t.data.length;
      pos = b;
      if (b <= start || a >= end) continue;
      let node = t;
      const s = Math.max(start, a) - a, e = Math.min(end, b) - a;
      if (e < node.data.length) node.splitText(e);
      if (s > 0) node = node.splitText(s);
      const m = document.createElement("mark");
      for (const [k, v] of Object.entries(attrs)) m.setAttribute(k, v);
      node.parentNode.insertBefore(m, node);
      m.appendChild(node);
    }
  }

  const lost = new Set();
  PR.quoteLost = (id) => lost.has(id);

  function zhFor(item) {
    const host = document.getElementById("b-" + item.anchor);
    if (!host) return null;
    if (item.key) return host.querySelector('.zh[data-key="' + CSS.escape(item.key) + '"]');
    return PR.$$(".zh", host).find((z) => fullText(z).includes(item.quote)) || host.querySelector(".zh");
  }
  /* 标注挂在原文（side: "en"）还是译文上；找不到原话再到另一边找一次：
     只读原文时划在英文上的旧划线没有 side，翻译后英文挪到了 .en 里 */
  function locate(n) {
    const zh = zhFor(n);
    const first = PR.noteEl(zh, n.side), second = PR.noteEl(zh, n.side === "en" ? "zh" : "en");
    for (const el of [first, second]) {
      const i = el ? findQuote(fullText(el), n.quote, n.prefix, n.suffix) : -1;
      if (i >= 0) return { el, i };
    }
    return null;
  }

  PR.applyMarks = function (onlyBlock) {
    const scope = onlyBlock ? document.getElementById("b-" + onlyBlock) : PR.$("#paper");
    if (!scope) return;
    PR.$$("mark.hl", scope).forEach((m) => m.replaceWith(...m.childNodes));
    scope.normalize();
    if (!onlyBlock) lost.clear();
    const items = [];
    for (const n of PR.myNotes()) if (n.quote) items.push({ n, attrs: { class: "hl c-" + (n.color || "yellow") + (n.style === "underline" ? " s-ul" : "") + (n.kind === "question" ? " q" : ""), "data-note": n.id } });
    for (const e of S.discussion.entries || []) if (e.quote && e.anchor) items.push({ n: e, attrs: { class: "hl agent", "data-card": e.id } });
    for (const { n, attrs } of items) {
      if (onlyBlock && n.anchor !== onlyBlock) continue;
      if (n.side === "pdf" && !PR.blockById[n.anchor]) continue;  // 畫在 PDF 上、沒對到段落的：只畫在 PDF 上
      const at = locate(n);
      if (!at) { if (n.side !== "pdf") lost.add(n.id); continue; }  // PDF 上畫的原話在譯文裡找不到很正常，不算丟
      lost.delete(n.id);
      wrap(at.el, at.i, at.i + n.quote.length, attrs);
    }
    PR.applyMirrors && PR.applyMirrors(scope);
    PR.renderPdfMarks && PR.renderPdfMarks();
  };

  /* ---------- 选中文字 -> 浮动条 ---------- */
  const selbar = () => PR.$("#selbar");
  let pendingSel = null;

  function readSelection() {
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
    const range = sel.getRangeAt(0);
    const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    if (startEl && startEl.closest("#pageview .pv-text") && PR.pdfSelection) return PR.pdfSelection();  // 選的是 PDF 上的字
    // 译文 .zh 和原文 .en 都能划：原文的记 side: "en"（只读原文没译的块，.zh 里排的就是英文）
    const el = startEl && startEl.closest("#paper .zh, #paper .en");
    if (!el || !el.contains(range.endContainer) || el.querySelector("textarea")) return null;
    const zh = PR.zhOfEl(el);
    const blk = el.closest(".blk");
    if (!zh || !zh.dataset.key || !blk) return null;
    const text = fullText(el);
    const s = offsetOf(el, range.startContainer, range.startOffset);
    const e = offsetOf(el, range.endContainer, range.endOffset);
    const quote = text.slice(s, e);
    if (!quote.trim()) return null;
    const out = { anchor: blk.dataset.id, key: zh.dataset.key, quote, prefix: text.slice(Math.max(0, s - 32), s), suffix: text.slice(e, e + 32), rect: range.getBoundingClientRect() };
    if (PR.isEnEl(el)) out.side = "en";
    return out;
  }
  PR.readSelection = readSelection;  // chat-link.js：問 AI 跟著選的字走
  PR.hasPendingSelection = () => !!pendingSel && selbar().classList.contains("open");

  PR.pendingSelection = () => (PR.hasPendingSelection() ? pendingSel : null);
  /* 細細一條、只有圖示：左邊筆和顏色，中間筆記、翻譯、複製，最右邊圓的是「問 AI」 */
  function showSelbar() {
    pendingSel = document.body.classList.contains("region-mode") ? null : readSelection();
    const bar = selbar();
    if (!pendingSel) { bar.classList.remove("open"); return; }
    PR.hideBlockbar && PR.hideBlockbar();
    const pen = PR.prefs.pen === "underline" ? "underline" : "marker";
    const canAsk = !!(PR.canChat && PR.canChat() && PR.feature("chat"));
    const pdf = pendingSel.side === "pdf";
    const key = (k) => (PR.keysOn ? PR.t("（{k}）", { k }) : "");
    const btn = (s, icon, title, cls) => '<button data-s="' + s + '"' + (cls ? ' class="' + cls + '"' : "") + ' title="' + title + '">' + PR.icon(icon, "sm") + "</button>";
    // 右邊外部工具欄開著 ChatGPT 之類的 AI（外殼的 dock-ai.js）：選的字和出處可以直接貼進它的輸入框
    let side = null;
    try { side = window.parent !== window && window.parent.PR && window.parent.PR.dockAI ? window.parent.PR.dockAI.target() : null; } catch (e) { side = null; }
    bar.innerHTML = '<span class="pens"><button data-pen="marker" class="' + (pen === "marker" ? "on" : "") + '" title="' + PR.t("荧光笔：涂底色") + '">' + PR.icon("marker", "sm") + "</button>" +
      '<button data-pen="underline" class="' + (pen === "underline" ? "on" : "") + '" title="' + PR.t("下划线") + '">' + PR.icon("underline", "sm") + "</button></span>" +
      '<span class="dots pen-' + pen + '">' + PR.HL_COLORS.map(([c, name], i) =>
      '<button data-s="highlight" data-color="' + c + '" class="dot-' + c + '" title="' + (pen === "underline" ? PR.t("{color}色下划线", { color: name }) : PR.t("{color}色荧光笔", { color: name })) + key(i + 1) + '"></button>').join("") + "</span>" +
      btn("note", "note", PR.t("筆記") + key("N")) +
      (pdf && canAsk ? btn("translate", "en", PR.t("翻譯") + key("T")) : "") +
      (pendingSel.side ? "" : btn("en", "en", PR.t("看这段英文"))) +
      (/[A-Za-z]{2}/.test(pendingSel.quote) && PR.voice ? '<button data-saywd="' + PR.esc(PR.pdfJoinLines ? PR.pdfJoinLines(pendingSel.quote.split("\n")) : pendingSel.quote) + '" title="' + PR.t("朗讀（再按一次放慢）") + '">' + PR.icon("volume", "sm") + "</button>" : "") +
      btn("copy", "copy", PR.t("复制")) +
      (PR.openFind && pendingSel.quote.length < 80 && !/\n/.test(pendingSel.quote) ? btn("find", "search", PR.t("在文件中搜尋") + key("⌘F")) : "") +
      (PR.lexMatch && PR.lexMatch(pendingSel.quote) ? btn("term", "type", PR.t("術語說明")) : "") +
      (PR.store.mode === "server" && PR.excerptMenu ? btn("excerpt", "notebook", PR.t("加入筆記") + key("E")) : "") +
      (canAsk && PR.chatOpen && PR.chatOpen() ? btn("chat", "quote", PR.t("引用到对话")) : "") +
      (side ? btn("dockai", "panelright", PR.esc(PR.t("問右邊的 {name}", { name: side.name }))) : "") +
      (canAsk ? btn("question", "sparkle", PR.t("問 AI") + key("Q"), "primary") : btn("question", "l-message-circle", PR.t("提问") + key("Q")));
    bar.classList.add("open");
    if (pdf && canAsk && PR.warmQuick) PR.warmQuick();  // 選了字就先把選字翻譯的模型行程拉起來（不連網、不花額度）
    const r = pendingSel.rect, w = bar.offsetWidth, h = bar.offsetHeight || 40;
    const x = Math.min(innerWidth - w - 8, Math.max(8, r.left + r.width / 2 - w / 2));
    const below = r.top - h - 8 < 58, y = below ? r.bottom + 8 : r.top - h - 8;
    bar.style.left = x + "px"; bar.style.top = y + "px";
    // 從選的字那裡長出來（base.css 的浮層是縮小、糊的→清楚）：縮放的原點在選取的正中間、靠字的那一邊
    bar.style.transformOrigin = Math.round(Math.max(0, Math.min(w, r.left + r.width / 2 - x))) + "px " + (below ? "0" : "100%");
  }
  document.addEventListener("mouseup", (e) => { if (!(e.target.closest && e.target.closest("#selbar, #blockbar"))) setTimeout(showSelbar, 10); });
  document.addEventListener("keyup", (e) => { if (e.shiftKey && e.key.startsWith("Arrow")) showSelbar(); });
  document.addEventListener("selectionchange", PR.debounce(() => { const s = getSelection(); if (!s || s.isCollapsed) selbar().classList.remove("open"); }, 120));

  PR.selectionAction = function (kind, color) {
    if (!pendingSel) return;
    const { anchor, key, quote, prefix, suffix, side, page, range, rects, rect } = pendingSel;
    selbar().classList.remove("open");
    getSelection().removeAllRanges();
    pendingSel = null;
    if (kind === "en") { PR.toggleEn(anchor, true); return; }
    if (kind === "excerpt") {  // 加到獨立筆記（excerpt.js）：選單出現在選的字底下
      const r = rect || { left: innerWidth / 2, bottom: innerHeight / 3 };
      if (PR.excerptMenu) PR.excerptMenu({ anchor, quote, side, page }, { x: Math.max(8, r.left), y: r.bottom + 6 });
      return;
    }
    if (kind === "copy") { navigator.clipboard.writeText(quote).then(() => PR.toast(PR.t("已复制"), null, 1200)); return; }
    if (kind === "term") { const x = PR.lexMatch && PR.lexMatch(quote); if (x && PR.showLexCard) PR.showLexCard(x, rect); return; }  // 術語表裡有的詞（lexicon.js）
    if (kind === "chat") { PR.chatAsk({ anchor, quote, page }); return; }
    if (kind === "dockai") { try { window.parent.PR.dockAI.ask(quote, page); } catch (e) { /* 外部工具欄剛收起來 */ } return; }
    if (kind === "translate") { if (side === "pdf" && PR.translateSelection) PR.translateSelection({ anchor, page, range, rects, quote }); return; }
    // PDF 上選的：記頁碼、字元範圍和框，錨到落在的那一段（可能沒有）；譯文上選的：原話＋前後文
    const note = side === "pdf" ? { anchor: anchor || null, page, range, rects, quote, kind, color: color || "yellow", side }
      : { anchor, key, quote, prefix, suffix, kind, color: color || "yellow" };
    if (kind === "question") delete note.color;  // 提問不是畫線：原文上只留一道點線
    if (side && side !== "pdf") note.side = side;
    if (PR.prefs.pen === "underline") note.style = "underline";
    const redraw = () => { PR.applyMarks(PR.blockById[anchor] ? anchor : undefined); PR.renderMargin(); };
    if (kind === "highlight") {
      Object.assign(note, { id: PR.uid("n"), body: "", created: PR.nowIso() });
      PR.saveNote(note);
      redraw();
      PR.toast(PR.t("已划线　点划线可以写笔记或改颜色"), { label: PR.t("撤销"), fn: () => { PR.commit({ op: "note_del", id: note.id }); redraw(); } }, 2600);
    } else PR.startNote(note);
  };
  selbar().addEventListener("mousedown", (e) => e.preventDefault()); // 点按钮时别丢掉选区
  selbar().addEventListener("click", (e) => {
    const p = e.target.closest("[data-pen]");
    if (p) {  // 换笔：荧光笔 / 下划线，记住上次用的
      PR.prefs.pen = p.dataset.pen; PR.applyPrefs();
      PR.$$("[data-pen]", selbar()).forEach((x) => x.classList.toggle("on", x === p));
      PR.$(".dots", selbar()).className = "dots pen-" + p.dataset.pen;
      return;
    }
    const b = e.target.closest("button[data-s]");
    if (b && b.dataset.s === "find") { selbar().classList.remove("open"); pendingSel = null; PR.openFind(); return; }  // 選取還在：搜尋列直接拿它來找
    if (b) PR.selectionAction(b.dataset.s, b.dataset.color);
  });

  /* 点划线：写笔记 / 换颜色 / 删掉 */
  document.addEventListener("click", (e) => {
    const m = e.target.closest("mark.hl[data-note]");
    if (!m || getSelection().toString()) return;
    const n = (S.reader.notes || {})[m.dataset.note];
    if (!n) return;
    e.stopPropagation();
    PR.noteMarkClick(m, n);
  }, true);
  /* 点划线（或另一边的同步标记 m）：划线弹出改色菜单，笔记和问题打开编辑 */
  PR.noteMarkClick = function (m, n) {
    if (n.kind !== "highlight") {
      if (n.side === "pdf" && PR.openSticky && PR.pdfMain && PR.pdfMain()) PR.openSticky(n.id);  // PDF 上的：打開便利貼（先看，點內容再改）
      else PR.openNoteEditor(n.id);
      return;
    }
    const ul = n.style === "underline";
    if (n.side === "pdf" && PR.editPdfRange && PR.pdfMain && PR.pdfMain()) PR.editPdfRange(n.id);  // 兩頭出現把手，拖動可以改範圍（pdfpick.js）
    PR.popover(m, '<div class="hd">' + PR.t("我的划线") + '</div><div class="hl-edit"><span class="pens"><button data-hl-style="marker" class="' + (ul ? "" : "on") + '" title="' + PR.t("荧光笔") + '">' + PR.icon("marker", "sm") + '</button><button data-hl-style="underline" class="' + (ul ? "on" : "") + '" title="' + PR.t("下划线") + '">' + PR.icon("underline", "sm") + "</button></span>" +
      '<span class="dots pen-' + (ul ? "underline" : "marker") + '">' + PR.HL_COLORS.map(([c, name]) =>
      '<button data-hl-color="' + c + '" title="' + name + '" class="dot-' + c + ((n.color || "yellow") === c ? " on" : "") + '"></button>').join("") + "</span></div>" +
      '<div style="display:flex;gap:6px"><button class="btn sm line" data-hl="note">' + PR.icon("note", "sm") + PR.t("筆記") + '</button><button class="btn sm line" data-hl="question">' + PR.icon("sparkle", "sm") + PR.t("提问") + '</button><span style="flex:1"></span><button class="btn sm danger" data-hl="del">' + PR.icon("trash", "sm") + PR.t("删除") + '</button></div>', { sticky: true });
    PR.$("#popover").onclick = (ev) => {
      const c = ev.target.closest("[data-hl-color]"), b = ev.target.closest("[data-hl]");
      const scope = PR.blockById[n.anchor] ? n.anchor : undefined;  // PDF 上沒對到段落的：整頁重畫
      if (c) { PR.saveNote(Object.assign({}, n, { color: c.dataset.hlColor })); PR.applyMarks(scope); PR.hidePopover(); return; }
      const sty = ev.target.closest("[data-hl-style]");
      if (sty) { const x = Object.assign({}, n); if (sty.dataset.hlStyle === "underline") x.style = "underline"; else delete x.style; PR.saveNote(x); PR.applyMarks(scope); PR.hidePopover(); return; }
      if (!b) return;
      PR.hidePopover();
      if (b.dataset.hl === "del") { PR.commit({ op: "note_del", id: n.id }); PR.applyMarks(scope); PR.renderMargin(); }
      else if (b.dataset.hl === "question" && n.side === "pdf") PR.startNote({ side: "pdf", anchor: n.anchor || null, page: n.page, range: n.range, rects: n.rects, quote: n.quote, kind: "question" });  // 畫線留著，另外開一個提問
      else if (n.side === "pdf" && PR.openSticky && PR.pdfMain && PR.pdfMain()) PR.openSticky(n.id, { edit: true });  // 寫了字才會變成筆記
      else { PR.saveNote(Object.assign({}, n, { kind: b.dataset.hl })); PR.openNoteEditor(n.id); }
    };
  };
})(window.PR);
