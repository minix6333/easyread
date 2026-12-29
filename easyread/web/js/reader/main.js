/* 阅读页启动与全局事件：滚动、快捷键、远端更新（agent 追加讨论、后台翻译进度）。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  const body = document.body;

  /* 当前阅读的块：视口上部 30% 那条线穿过的块 */
  PR.readingBlock = function () {
    // PDF 優先、譯文收著：正在讀的就是 PDF 視窗中間那一段（pageview.js 記著）
    if (PR.pdfMain && PR.pdfMain() && !(PR.articleOpen && PR.articleOpen())) return (PR.pdfBlock && PR.pdfBlock()) || "head";
    const line = innerHeight * 0.3;
    let best = null;
    for (const el of PR.$$("#paper > .blk, #paper > .paper-head")) {
      if (el.getBoundingClientRect().top <= line) best = el; else break;
    }
    return best ? best.dataset.id : "head";
  };
  PR.currentHeading = function () {
    const id = PR.readingBlock();
    if (!PR.blockById[id]) return null;
    let cur = null;
    for (const b of S.paper.blocks || []) {
      if (b.type === "heading" || b.type === "references") cur = b.id;
      if (b.id === id) break;
    }
    return cur;
  };

  let lastBlock = null;
  const saveProgress = PR.debounce(() => {
    const id = PR.readingBlock();
    const max = document.documentElement.scrollHeight - innerHeight;
    const ratio = Math.round((max > 0 ? scrollY / max : 0) * 100) / 100;
    const p = S.reader.progress || {};
    const page = PR.pdfMain && PR.pdfMain() && PR.pdfPage ? PR.pdfPage() : null;  // PDF 優先：也記頁碼，下次直接翻到
    if (id !== p.block || Math.abs((p.ratio || 0) - ratio) > 0.02 || (page && page !== p.page)) PR.commit({ op: "progress", block: id, ratio: Math.max(ratio, 0), ...(page ? { page } : {}) });
  }, 5000);
  PR.saveProgressSoon = saveProgress;

  const onScroll = PR.throttle(() => {
    const max = document.documentElement.scrollHeight - innerHeight;
    PR.$("#progress i").style.width = (max > 0 ? (scrollY / max) * 100 : 0) + "%";
    const id = PR.readingBlock();
    if (id !== lastBlock) {
      lastBlock = id;
      PR.emit("reading", id);  // 頂欄的「現在讀到哪一節」（outline.js）
      PR.syncPage(false);
      PR.navMark && PR.navMark();
    }
    saveProgress();
  }, 120);

  /* ---------- 快捷键 ---------- */
  document.addEventListener("keydown", (e) => {
    if (e.target.closest("textarea, input, [contenteditable]") || e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.toLowerCase();
    if (PR.hasPendingSelection() && PR.keysOn) {
      const m = /^[1-8]$/.test(k) ? (PR.HL_COLORS[+k - 1] || [])[0] : null;  // 1–8：八種顏色
      if (m) { e.preventDefault(); return PR.selectionAction("highlight", m); }
      if (k === "n" || k === "q") { e.preventDefault(); return PR.selectionAction(k === "n" ? "note" : "question"); }
      if (k === "e" && PR.store.mode === "server" && PR.excerptMenu) { e.preventDefault(); return PR.selectionAction("excerpt"); }  // 加到獨立筆記
      if (k === "t" && (PR.pendingSelection() || {}).side === "pdf" && PR.canChat && PR.canChat()) { e.preventDefault(); return PR.selectionAction("translate"); }
    }
    if (k === "escape") {
      if (PR.$("#settings").classList.contains("open") || PR.$("#popover").classList.contains("open") || body.classList.contains("drawer-open")) {
        PR.toggleDrawer(false); PR.hidePopover(); PR.$("#settings").classList.remove("open");
      } else if (PR.currentBlock()) PR.setCurrent(null);
      else if (PR.side) PR.openSide(null);
      PR.$("#selbar").classList.remove("open");
      return;
    }
    const act = PR.keyAction(k);  // 键位可在“说明 → 快捷键”里改
    if (act && PR.runAction(act)) e.preventDefault();
  });

  /* 回答、筆記裡的頁碼（markup.js 的 a.pgref）：點了翻到那一頁；知道是哪一段，PDF 上就把那一段框出來。
     AI 說「見第 7 頁」的時候，一下就能對原文 */
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a.pgref");
    if (!a) return;
    e.preventDefault();
    const page = +a.dataset.page, anchor = a.dataset.anchor && PR.blockById[a.dataset.anchor] ? a.dataset.anchor : "";
    if (PR.chatOnly || PR.notesOnly) { if (PR.chatLink && PR.chatLink.go) PR.chatLink.go(anchor, page); return; }  // 獨立視窗：請主視窗翻
    if (PR.pdfMain && PR.pdfMain()) PR.openPage(page, anchor || null);
    else if (anchor) PR.jumpTo("b-" + anchor);
    else PR.openPage(page);
  });

  /* ⌘S：本來就自動存，按了就把還沒送出的馬上寫進去，說一聲（也免得跳出瀏覽器的「儲存網頁」） */
  document.addEventListener("keydown", (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== "s") return;
    e.preventDefault();
    if (document.activeElement && document.activeElement.matches("textarea")) document.activeElement.dispatchEvent(new Event("input", { bubbles: true }));
    PR.autosaveNote && PR.autosaveNote.flush();
    PR.flush && PR.flush();
    PR.toast(PR.t("已儲存（平常會自動存）"), null, 1400);
  });

  /* ---------- 数据变化 ---------- */
  const busy = () => PR.editingKey || PR.editingNote;
  const refreshNotes = PR.debounce(() => {
    if (busy()) return refreshNotes();
    PR.applyMarks(); PR.renderMargin();
    if (PR.notesPanelOpen()) PR.renderNotesPanel();
    if (body.classList.contains("drawer-open") || body.classList.contains("nav-open")) PR.renderDrawer();
  }, 80);
  PR.on("reader", (op) => { if (op && op.op === "progress") return; if (!busy()) refreshNotes(); });

  const seen = new Set();
  PR.on("remote", (changed) => {
    if (changed.includes("job")) PR.renderJobState();
    const after = () => {
      if (changed.includes("paper") || changed.includes("reader")) {
        PR.rerenderKeepingPlace();
        const m = S.paper.meta || {};
        PR.$(".bar-title").textContent = m.short_zh || m.title_zh || m.title_en || "";
      } else if (changed.includes("job")) {
        const pend = PR.$(".pending-pages .pending, .page-cap");
        if (pend || (S.job || {}).state === "confirm") PR.rerenderKeepingPlace();
      }
      PR.applyMarks(); PR.renderMargin();
      if (PR.notesPanelOpen()) PR.renderNotesPanel();
      if (body.classList.contains("drawer-open") || body.classList.contains("nav-open")) PR.renderDrawer();
      if (changed.includes("discussion")) announceNew();
    };
    if (busy()) { const t = setInterval(() => { if (!busy()) { clearInterval(t); after(); } }, 800); } else after();
  });

  function announceNew() {
    const fresh = (S.discussion.entries || []).filter((e) => !seen.has(e.id));
    fresh.forEach((e) => seen.add(e.id));
    PR.ls.set("pr-seen-" + PR.paperKey, Array.from(seen));
    if (!fresh.length) return;
    const first = fresh[0];
    fresh.forEach((e) => PR.flashCard(e.id));
    const what = PR.plain(first.title || first.q || first.body || "").slice(0, 28);
    PR.toast(PR.t("新增 {n} 条：{what}", { n: fresh.length, what: PR.esc(what) + (what.length >= 28 ? "…" : "") }), {
      label: PR.t("去看看"), fn: () => { PR.jumpTo("b-" + PR.anchorOfEntry(first)); setTimeout(() => PR.flashCard(first.id), 400); },
    }, 7000);
  }

  /* ---------- 启动 ---------- */
  /* 讀取中（craft.css 的 body.rd-loading）：文件畫出來（頁面排好、或文章排好）、出錯、或十秒後就拿掉 */
  body.classList.add("rd-loading");
  const loaded = () => body.classList.remove("rd-loading");
  PR.on("pages-built", loaded);
  PR.on("rendered", loaded);
  setTimeout(loaded, 10000);
  async function boot() {
    PR.applyPrefs(true);  // 先照瀏覽器記的畫出來（不存：見 panels.js）
    try { await PR.load(); } catch (e) {
      loaded();
      PR.loadError = e; PR.emit("load-failed", e);  // 瀏覽器擴充功能：換成看得懂的卡片（ext/page/viewer.js）
      PR.$("#paper").innerHTML = '<div class="pending">' + PR.t("读不到论文：{msg}。", { msg: PR.esc(e.message) }) + '<a href="/">' + PR.t("回文献库") + "</a></div>";
      if (e.status === 404 && PR.docMissing) PR.docMissing();  // 已經刪掉的文件（分頁是上次留下來的）：請外殼把這個分頁收掉
      return;
    }
    if (PR.store.mode === "server") {  // 以本机 prefs.json 为准
      const p = await PR.loadPrefs();
      if (p.reader) { Object.assign(PR.prefs, PR.migratePrefs(Object.assign({}, p.reader))); PR.applyPrefs(true); }  // 伺服器存的才是準的：套上去，一樣不用存回去
      PR.useServerUi(p);
    }
    if (PR.store.mode === "static") PR.$("#backBtn").style.display = "none";
    else PR.libraryNav.readerBack(PR.pid);
    PR.applyFeatures();
    const m = S.paper.meta || {};
    if (PR.notesOnly) {  // 筆記的獨立視窗（notes-link.js）：只要筆記面板
      loaded();
      document.title = PR.t("筆記") + " · " + (m.short_zh || m.title_zh || m.title_en || PR.t("论文"));
      PR.buildIndex();
      PR.startPolling();
      PR.toggleNotesPanel(true);
      return;
    }
    if (PR.chatOnly) {  // 問 AI 的獨立視窗（chat-link.js）：只要面板，不畫正文和 PDF，也不記閱讀進度
      loaded();
      document.title = PR.t("問 AI") + " · " + (m.short_zh || m.title_zh || m.title_en || PR.t("论文"));
      PR.buildIndex();
      PR.startPolling();
      PR.toggleChat(true);
      PR.chatHello && PR.chatHello();
      return;
    }
    document.title = (m.short_zh || m.title_zh || m.title_en || PR.t("论文")) + " · FOLI";
    PR.$(".bar-title").textContent = m.short_zh || m.title_zh || m.title_en || "";
    PR.ls.get("pr-seen-" + PR.paperKey, (S.discussion.entries || []).map((e) => e.id)).forEach((id) => seen.add(id));
    PR.ls.set("pr-seen-" + PR.paperKey, Array.from(seen));
    PR.renderPaper();
    PR.setupDemo();  // 署名要放在论文标题下面，得等正文渲染出来
    PR.applyMarks();
    PR.renderMargin();
    PR.renderJobState();
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", PR.debounce(() => { PR.fitWide(); PR.refitMargin(); }, 150));
    if (document.fonts) document.fonts.ready.then(() => { PR.fitWide(null, true); PR.layoutMargin(); });
    // 正文变宽变窄（最大化、贴边分屏只来一次 resize，那时版面可能还没变完）就重新缩放宽公式
    let paperW = 0;
    new ResizeObserver(PR.debounce(() => {
      const w = PR.$("#paper").clientWidth;
      if (w !== paperW) { paperW = w; PR.fitWide(); }
      PR.layoutMargin();
    }, 80)).observe(PR.$("#paper"));
    PR.startPolling();

    if (location.hash && document.getElementById(location.hash.slice(1))) {
      // 打开带 #段落 的链接：先跳过去，等字体、公式排好后再对一次中，免得排版变动把它挤偏
      const id = location.hash.slice(1);
      setTimeout(() => PR.jumpTo(id, { noBack: true, instant: true }), 200);
      Promise.all([document.fonts ? document.fonts.ready : null, new Promise((r) => setTimeout(r, 900))])
        .then(() => PR.jumpTo(id, { noBack: true, instant: true, noFlash: true }));
    } else {
      const b = PR.blockById[(S.reader.progress || {}).block];
      const pdfFirst = PR.pdfMain && PR.pdfMain();  // PDF 優先：pdfmode.js 直接翻到上次的頁，不用問
      if (b && scrollY < 50 && !pdfFirst) {
        let h = null;
        for (const x of S.paper.blocks) { if (x.type === "heading") h = x; if (x.id === b.id) break; }
        PR.toast(h ? PR.t("上次读到「{sec}」", { sec: (h.num ? h.num + " " : "") + PR.plain(PR.textFor(h.id)) }) : PR.t("上次读到第 {page} 页", { page: b.page }),
          { label: PR.t("接着读"), fn: () => PR.jumpTo("b-" + b.id, { noBack: true }) }, 8000);
      } else if (!PR.ls.get("easyread-hint-seen", false)) {
        PR.ls.set("easyread-hint-seen", true);
        const touch = matchMedia("(pointer: coarse)").matches;  // 手机上没有右键和键盘
        const tip = S.demo ? PR.t("在线演示：点段落、选中文字试试划线和笔记；顶栏“问 AI”里有一段真实的 AI 对话。")
          : pdfFirst ? PR.t("選取文字就能畫線、寫筆記、問 AI")
          : touch ? PR.t("点一下段落出现操作条；长按选中文字，可以划线、写笔记。")
          : PR.t("点一下段落出现操作条，右键有完整菜单；选中文字可以划线、写笔记。") + (PR.keysOn ? PR.t("<kbd>=</kbd> <kbd>-</kbd> 调字号") : "");
        setTimeout(() => PR.toast(tip, null, 9000), 800);
      }
    }
  }
  boot();

  /* 外殼要不要讓這一格先休息（太久沒看、開著太多份，見 shell.js 的 sweep）：有東西還沒存、正在打字、AI 還在回答就不行 */
  PR.canSleep = function () {
    if (PR.store.pending || PR.asking.size || PR.editingNote || (PR.drafts && PR.drafts.any()) || (PR.stickyNote && PR.stickyNote())) return false;
    const typed = PR.$$("textarea, input[type=text]").some((t) => t.value.trim() && !t.closest("#findbar") && t.offsetParent);
    return !typed && !PR.$(".bk-b.editing, .bk-preview") && ["queued", "running"].indexOf((S.job || {}).state) < 0;
  };
})(window.PR);
