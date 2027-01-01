/* 文献库：列表、筛选、排序、键盘操作、状态轮询。 */
(function (PR) {
  "use strict";
  const L = (PR.lib = { items: [], view: PR.ls.get("foli-start", "today") === "today" ? "today" : "all", tag: null, q: "", sort: PR.ls.get("easyread-sort", "opened"), selected: null, engine: "claude", picked: new Set(), picking: false });
  const prefs = PR.ls.get("easyread-prefs", {});
  PR.applyTheme(prefs.theme);


  PR.$("#importBtn").innerHTML = PR.icon("plus");
  PR.$("#importBtn").title = PR.t("导入论文");
  PR.$("#settingsBtn").innerHTML = PR.icon("gear");
  /* 排序：一顆圖示鈕，底下疊一個看不見的 <select>（點了就是系統的選單） */
  PR.$("#sortBtn").insertAdjacentHTML("afterbegin", PR.icon("sort"));
  /* 篩選、檢視：各開一個小框（library/views.js） */
  for (const [id, icon, tip, kind] of [["filterBtn", "filter", PR.t("篩選"), "filter"], ["viewBtn", "sliders", PR.t("檢視、分組、排序"), "view"]]) { const b = PR.$("#" + id); b.innerHTML = PR.icon(icon); b.title = tip; b.onclick = () => L.openViewPop(kind, b); }
  /* 「更多」：批次操作、深淺色、設定（頂欄只留常用的） */
  PR.$("#moreBtn").innerHTML = PR.icon("more");
  PR.$("#moreBtn").onclick = (e) => {
    const dark = document.documentElement.dataset.theme === "dark";
    PR.menu(e.currentTarget, [
      { label: PR.t("批量操作"), icon: "check", disabled: !L.items.length, fn: () => { if (L.PAGES[L.view]) L.view = "all"; L.startPick(); } },
      { label: PR.t("隨機開啟"), icon: "shuffle", disabled: !L.items.length, fn: () => { const l = L.PAGES[L.view] ? L.items : L.filtered(); if (l.length) L.openReader(l[Math.floor(Math.random() * l.length)].id); } },
      { label: PR.t("關聯圖"), icon: "graph", fn: () => PR.openGraph({}) },
      { label: PR.t("啟動畫面"), icon: "l-home", sub: [["today", PR.t("今天")], ["all", PR.t("全部文件")]].map(([k, l]) => ({ label: l, checked: PR.ls.get("foli-start", "today") === k, fn: () => PR.ls.set("foli-start", k) })) },
      "-",
      { label: dark ? PR.t("淺色模式") : PR.t("深色模式"), icon: dark ? "sun" : "moon", fn: () => PR.toggleTheme() },
      { label: PR.t("设置"), icon: "gear", kbd: "⌘,", fn: () => PR.openSettings() },
    ]);
  };
  PR.$(".search .si").outerHTML = PR.icon("search", "sm");
  PR.$("#sort").value = L.sort;
  /* 清單／格子那兩顆（窄視窗、檢查腳本還在用）：按了換看法，畫面在 library/views.js */
  PR.$$("#libView button").forEach((b) => { b.innerHTML = PR.icon(b.dataset.lv === "grid" ? "grid" : "list", "sm"); b.addEventListener("click", () => L.setLayout(b.dataset.lv)); });

  L.byId = (id) => L.items.find((i) => i.id === id);
  function readerUrl(id) {
    const main = PR.$(".main"), row = PR.$$(".row").find((r) => r.dataset.id === id);
    const bounds = main.getBoundingClientRect(), rect = row && row.getBoundingClientRect();
    const view = L.VIEWS.find((v) => v[0] === L.view) || L.VIEWS[0];
    return PR.libraryNav.readerUrl(id, {
      view: L.view, tag: L.tag, q: L.q, sort: L.sort, label: view[1],
      scroll: main.scrollTop,
      offset: rect && rect.top >= bounds.top && rect.bottom <= bounds.bottom ? rect.top - bounds.top : null,
    });
  }
  L.readerUrl = (id) => readerUrl(id);
  L.openReader = (id) => { PR.navigate ? PR.navigate(readerUrl(id)) : (location.href = readerUrl(id)); };  // 在外殼裡：開成分頁（frame-bridge.js）
  function prepareReaderLink(e) {
    const link = e.target.closest("a[href]");
    if (!link || !link.closest("#detail, #side")) return;
    const match = (link.getAttribute("href") || "").match(/^\/read\/([a-zA-Z0-9_-]+)(?:\?|$)/);
    if (match) link.href = readerUrl(match[1]);
  }
  ["click", "auxclick", "contextmenu"].forEach((name) => document.addEventListener(name, prepareReaderLink, true));
  L.patch = async function (id, fields) {
    const it = L.byId(id);
    if (it) { Object.assign(it, fields.meta_override ? {} : fields); L.render(); }  // 先改界面，再存盘
    try { await PR.api("/api/p/" + id + "/item", { method: "POST", body: fields }); if (PR.docsChanged) PR.docsChanged(); }
    catch (e) { PR.toast(PR.t("保存失败：{msg}", { msg: PR.esc(e.message) })); }
    await L.load();
  };

  let loadSeq = 0, loadDone = 0;
  L.loaded = () => loadDone > 0;
  L.load = async function () {
    if (L.loadNotes) L.loadNotes();  // 獨立筆記的清單、分類的圖示顏色（library/notes.js）
    const seq = ++loadSeq, d = await PR.api("/api/library");
    if (seq < loadDone) return;  // 比已經畫出來的那一份還舊（兩個請求前後腳、回來的順序反了）：不要蓋回去
    loadDone = seq;
    apply(d);
    if (d.library_status === "idle") L.tellDocs("paper", d.items.map((i) => i.id));
  };
  /* 外殼裡開著的分頁要和文獻庫對得上：文件、筆記不在了，開著它的分頁要跟著關（不然分頁列上留著一個打不開的）。
     - 在這裡刪的：刪成功就叫 L.docsGone，馬上關；
     - 別處刪的（別台刪了同步過來、另一個視窗）：輪詢的清單裡「上次還在、連續兩次都沒有」才算——
       只憑一次不算，免得清單剛好讀到一半、或一份比較舊的清單晚到，就把正在寫的筆記關掉；
     - 第一次拿到清單時整份交給外殼（docs）：上次開著、現在已經不在的分頁，一開 App 就收掉。 */
  const have = { paper: null, note: null }, absent = new Map();
  const tellShell = (msg) => { if (PR.framed) window.parent.postMessage(Object.assign({ easyread: true }, msg), location.origin); };
  L.tellDocs = function (kind, ids) {
    const cur = new Set(ids);
    if (!have[kind]) { have[kind] = cur; tellShell({ type: "docs", kind, ids }); return; }
    const gone = [];
    for (const id of have[kind]) {
      if (cur.has(id)) { absent.delete(id); continue; }
      if (absent.get(id)) { gone.push(id); absent.delete(id); } else { absent.set(id, 1); cur.add(id); }
    }
    have[kind] = cur;
    if (gone.length) tellShell({ type: "gone", ids: gone });
  };
  /* 刪掉的那幾列先淡出去（.leaving，craft.css），再把清單重畫：回傳一個淡完才好的 Promise */
  L.fadeOut = function (sel) {
    const els = PR.$$(sel), bin = PR.$("#side [data-trash]"), side = PR.$("#side"), r = side && side.getBoundingClientRect();
    const to = bin && bin.offsetParent ? bin : r && r.width > 60 && r.left >= 0 ? { left: r.left + 14, top: r.bottom - 76, width: 40, height: 30 } : null;  // 垃圾桶本來是空的：側欄還沒有那一列，先往左下角飛
    const tossed = L.tossed; L.tossed = false;
    if (tossed || (hand && bin)) { if (hand) hand.drop(bin); els.forEach((el) => { el.style.transition = "opacity .16s"; el.style.opacity = "0"; }); return new Promise((done) => setTimeout(done, 200)); }  // 拿在手上丟進來的
    if (PR.flight && PR.flight.ok && to && els.length) {  // 揉成一團丟進垃圾桶
      const list = els.slice(0, 8).map((el) => { return Object.assign({ from: PR.paperRect(el) }, PR.paperOf(el)); }), p = PR.flight.crush(list, to);
      if (p) { els.forEach((el) => { el.style.transition = "opacity .16s"; el.style.opacity = "0"; }); if (bin) p.then(() => bin.animate([{ scale: 1 }, { scale: 1.2, offset: 0.35 }, { scale: 0.95, offset: 0.7 }, { scale: 1 }], { duration: 420, easing: "ease-out" })); return new Promise((done) => setTimeout(done, 330)); }
    }
    if (PR.flyTo && to) els.slice(0, 6).forEach((el, k) => setTimeout(() => { const c = el.querySelector(".cv") || el, im = c.querySelector && c.querySelector("img"); PR.flyTo(c, to, { img: im ? im.currentSrc || im.src : (/url\(["']?([^"')]+)/.exec(getComputedStyle(c).backgroundImage) || [])[1] }); }, k * 55));
    els.forEach((el) => el.classList.add("leaving"));
    return new Promise((done) => setTimeout(done, els.length ? 150 : 0));
  };
  /* 拖曳：把紙從卡片裡拿起來，一疊跟著游標走（拿不起來——沒有顯示卡、減少動態——就用瀏覽器原本的拖曳影子）。
     e：dragstart 事件；items：[{el, img, text}]；回 {drop(to)}，放開時叫；沒放到地方的，dragend 會自己飛回去 */
  let hand = null, blank = null;
  /* 拖曳結束，一定會叫到一次。放下之後清單重畫、被拖的那一列已經不在頁面上時，dragend 傳不到 document：所以也掛在那一列自己身上。
     沒有這個，「正在拖哪一篇」會留到下一次拖曳，下一次就會動到上一篇 */
  L.dragEnd = function (e, fn) { const el = e.target, end = () => { el.removeEventListener("dragend", end); document.removeEventListener("dragend", end); fn(); }; el.addEventListener("dragend", end); document.addEventListener("dragend", end); };
  L.lift = function (e, items) {
    if (hand) hand.drop(null);
    const h = PR.flight && PR.flight.ok && PR.flight.carry(items.slice(0, 5).map((x) => ({ img: x.img, text: x.text, title: true, whole: true, from: x.el ? PR.paperRect(x.el) : null })), { x: e.clientX, y: e.clientY });
    if (!h) return null;
    blank = blank || Object.assign(document.createElement("canvas"), { width: 1, height: 1 });
    e.dataTransfer.setDragImage(blank, 0, 0);
    const els = items.map((x) => x.el).filter(Boolean), tag = items.length > 1 ? PR.el("b", { class: "hand-n" }, String(items.length)) : null;
    requestAnimationFrame(() => els.forEach((el) => el.classList.add("taken")));  // 等瀏覽器拍完拖曳影子才把卡片裡的紙拿掉
    if (tag) { document.body.append(tag); tag.style.transform = "translate(" + e.clientX + "px," + e.clientY + "px)"; }
    const back = () => els.forEach((el) => el.classList.remove("taken"));
    const me = hand = {
      items, done: false,
      move(x, y) { h.move(x, y); if (tag) tag.style.transform = "translate(" + x + "px," + y + "px)"; },
      keep() { me.mine = true; setTimeout(() => { if (!me.done) me.drop(null); }, 900); },  // 放好了，等清單重畫完才知道落在哪：dragend 先不要送回原位
      drop(to, o) { if (me.done) return Promise.resolve(); me.done = true; if (hand === me) hand = null; if (tag) tag.remove(); if (to && !(o && o.land)) back(); return h.drop(to, o).then(back, back); },
    };
    L.dragEnd(e, () => { if (!me.mine) me.drop(null); });
    return me;
  };
  document.addEventListener("dragover", (e) => { if (!hand) return; e.preventDefault(); hand.move(e.clientX, e.clientY); }, { passive: false, capture: true });  // 哪裡都算「放得下」：macOS 才不會等拖曳影子慢慢滑回去才通知
  document.addEventListener("drop", (e) => { if (hand) e.preventDefault(); });
  L.inHand = () => hand;
  /* 新匯入的：從放開的地方（或視窗上緣）落到清單上自己的那張卡 */
  L.arrive = function (ids, at) {
    if (!PR.flight || !PR.flight.ok) return;
    requestAnimationFrame(() => ids.slice(0, 6).forEach((id, i) => {
      const el = PR.$('.row[data-id="' + CSS.escape(id) + '"]'), it = L.byId(id), r = el && el.getBoundingClientRect();
      if (!it || !r || !r.width || r.bottom < 0 || r.top > innerHeight) return;
      const c = el.querySelector(".cv") || el, show = () => { c.style.visibility = ""; }, x = at ? at.x : innerWidth / 2 + (i - 1) * 60, y = at ? at.y : -160;
      c.style.visibility = "hidden"; setTimeout(show, 2200);
      setTimeout(() => { const f = PR.flight.fly({ img: it.thumb || it.cover, text: it.title_zh || it.title_en || "", title: true, from: { left: x - 62, top: y - 80, width: 124, height: 160 }, to: PR.paperRect(el), push: 0.9 }); if (f) f.land.then(show); else show(); }, i * 80);
    }));
  };
  /* 還原：從垃圾桶一團攤開、飛回清單上的位置。ids：文件或筆記的代號（垃圾桶裡的名字也可以，前面就是代號） */
  L.comeBack = function (ids) {
    const bin = PR.$("#side [data-trash]") || PR.$("#side");
    if (!PR.flight || !PR.flight.ok || !bin) return;
    requestAnimationFrame(() => ids.slice(0, 5).forEach((x, i) => {
      const id = String(x).replace(/^note-/, "").split(/[-_.\s]/)[0], el = PR.$('.row[data-id="' + CSS.escape(id) + '"]') || PR.$('[data-note="' + CSS.escape(id) + '"]'), r = el && el.getBoundingClientRect();
      if (!r || r.bottom < 0 || r.top > innerHeight) return;
      const c = el.querySelector(".cv") || el, b = bin.getBoundingClientRect(), it = L.byId && L.byId(id), pic = it && (it.cover || it.thumb);
      const im = Array.from(c.querySelectorAll("img")).pop(), laid = !im || im.complete ? Promise.resolve() : Promise.race([new Promise((r) => im.addEventListener("load", r, { once: true })), new Promise((r) => setTimeout(r, 260))]);  // 封面排好了才知道紙在卡片的哪裡
      c.style.visibility = "hidden";
      const show = () => { c.style.visibility = ""; };
      setTimeout(show, 2200);
      laid.then(() => new Promise((r) => setTimeout(r, i * 70))).then(() => { const p = PR.flight.unfold(Object.assign({ from: { left: b.left, top: b.bottom - 40, width: 40, height: 40 }, to: PR.paperRect(el) }, pic ? { img: pic } : PR.paperOf(el))); return p || null; }).then(show, show);
    }));
  };
  L.docsGone = function (ids) {
    for (const id of ids) { absent.delete(id); if (have.paper) have.paper.delete(id); if (have.note) have.note.delete(id); }
    if (ids.length) tellShell({ type: "gone", ids });
  };
  function apply(d) {
    L.lastData = d;  // 切换界面语言前存一份，刷新后先拿它画列表，不闪空白（lang-toggle.js）
    PR.token = d.token;
    L.engine = d.engine;
    L.engineLabel = d.engine_label;
    L.firstRun = d.first_run;
    L.autoTranslate = !!d.auto_translate;
    L.version = d.version;
    L.trashCount = d.trash || 0;
    const w = d.web || {};  // 剛從瀏覽器加進來的（webext.py）：說一聲，按了就打開
    if (w.id && w.at !== L.webAt) { const first = L.webAt === undefined; L.webAt = w.at; if (!first || Date.now() / 1000 - w.at < 40) PR.toast(PR.t("已從瀏覽器加入：{title}", { title: PR.esc(String(w.title || "").slice(0, 60)) }) + (w.notes ? PR.t("（{n} 則筆記）", { n: w.notes }) : ""), { label: PR.t("打開"), fn: () => PR.navigate("/read/" + w.id) }, 8000); } else if (L.webAt === undefined) L.webAt = 0;
    if (PR.libraryLocationNotice) PR.libraryLocationNotice(d);
    engineChip();
    // 多了、少了幾篇（匯入好了、刪掉、從回收站拿回來、別台同步過來）：重畫時其他卡片滑去補位、新的淡入（不是一下子全部跳過去）
    const ids = (list) => (list || []).map((i) => i.id).sort().join(",");
    if (L.items.length && ids(L.items) !== ids(d.items)) L.moveNext = true;
    L.items = d.items;
    L.render();
    schedule();
  }

  let pollT;
  function schedule() {
    clearTimeout(pollT);
    const busy = L.items.some((i) => i.job && ["queued", "running"].includes(i.job.state));
    pollT = setTimeout(() => L.load().catch(() => schedule()), busy ? 2500 : 15000);
  }

  function filtered() {
    const view = L.VIEWS.find((v) => v[0] === L.view) || L.VIEWS[0];
    const q = L.q.trim().toLowerCase();
    let list = L.items.filter(view[3]);
    if (L.tag) list = list.filter((i) => i.tags.includes(L.tag));
    if (L.V) list = list.filter((i) => L.V.match(i, L.V.f));  // 篩選（library/views.js）
    if (q) list = list.filter((i) => [i.title_zh, i.title_en, i.authors, i.venue, i.arxiv, i.abstract, (i.tags || []).join(" "), i.year]
      .join(" ").toLowerCase().includes(q));
    return L.sortList(list);
  }
  L.filtered = filtered;

  L.jobLine = function (i) {
    const j = i.job;
    if (j && j.state === "confirm") return '<span class="stat">' + PR.t("等你确认") + "</span>";
    if (j && ["queued", "running"].includes(j.state)) {
      const pct = j.total ? " " + PR.t("{done}/{total} 页", { done: j.done, total: j.total }) : "";
      return '<span class="stat job"><span class="spin"></span>' + PR.esc(j.state === "queued" ? PR.t("排队中") : (j.message || PR.t("处理中"))) + pct + "</span>";
    }
    if (j && j.state === "error") return '<span class="stat err">' + (j.read ? PR.t("整理原文出错") : PR.t("翻译出错")) + "</span>";
    if (j && j.state === "partial") return '<span class="stat err">' + (j.read ? PR.t("{n} 頁整理失敗", { n: Object.keys(j.failed || {}).length }) : PR.t("{n} 頁翻譯失敗", { n: Object.keys(j.failed || {}).length })) + "</span>";
    const tr = i.done_pages - (i.en_pages || 0);
    if (i.en_pages && !tr) return '<span class="stat">' + PR.t("英文原文") + "</span>";
    if (i.pages && tr <= 0) return '<span class="stat">' + PR.t("{n} 页", { n: i.pages }) + "</span>";  // 沒翻譯過：只說幾頁（「已譯 0／103 頁」像是還欠著什麼）
    if (i.pages && tr < i.pages) return '<span class="stat">' + PR.t("已译 {done}/{total} 页", { done: tr, total: i.pages }) + "</span>";
    return "";
  };

  /* 清單換了內容但大部分還是同一批（L.moveNext：刪了、多了幾篇、換了排序）：重畫前記下每一張看得到的卡片在哪（照 data-id／data-note），
     重畫後同一張從舊位置滑到新位置、新出現的淡入。換分類、搜尋這種一天幾十次的不動（直接換）。 */
  const CARDS = "#list .gc, #list .lr, #list .bc, #list > .ncard, #list .nt1";  // 會自己滑來滑去的那幾種
  const rowKey = (el) => (el.dataset.id ? "p" + el.dataset.id : el.dataset.note ? "n" + el.dataset.note : "");
  function rowsBefore() {
    if (!L.moveNext) return null;
    L.moveNext = false;
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !document.body.animate) return null;
    const vh = innerHeight, at = new Map();
    PR.$$(CARDS).forEach((el) => {
      const k = rowKey(el), b = k && el.getBoundingClientRect();
      if (b && b.width && b.bottom > -120 && b.top < vh + 120) at.set(k, b);
    });
    return at;
  }
  function rowsAfter(at) {
    if (!at) return;
    const vh = innerHeight, ease = PR.spring(), dur = PR.dur();
    PR.$$(CARDS).forEach((el) => {
      const k = rowKey(el);
      if (!k) return;
      const a = el.getBoundingClientRect(), b = at.get(k);
      if (!(a.bottom > -120 && a.top < vh + 120) && !b) return;
      if (!b) { el.animate([{ opacity: 0, scale: 0.96 }, { opacity: 1, scale: 1 }], { duration: 260, easing: "cubic-bezier(.23, 1, .32, 1)", delay: 80 }); return; }
      const dx = b.left - a.left, dy = b.top - a.top;
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) el.animate([{ translate: dx + "px " + dy + "px" }, { translate: "0px 0px" }], { duration: dur, easing: ease });
    });
  }
  /* 換分類、換「全部／在讀…」：清單換成另一批，淡進來一下（一天點幾十次，所以只動透明度、很短） */
  L.listIn = function () {
    const el = PR.$("#list");
    if (el && el.animate && !matchMedia("(prefers-reduced-motion: reduce)").matches) el.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 170, easing: "ease-out" });
  };
  /* 被別的分頁蓋住的時候不重畫（每 15 秒的輪詢、打開一份文件都會叫到這裡，剛好和打開的動畫搶時間）：記著，切回來再畫 */
  let behind = false;
  PR.on && PR.on("shown", () => { if (behind) L.render(); });
  L.render = function () {
    if (L.spot != null && PR.tucked && PR.tucked()) { behind = true; return; }
    behind = false;
    const before = rowsBefore();
    PR.renderSide();
    // 「全部筆記」只列筆記；點了某個分類，那個分類裡的筆記排在論文前面（library/notes.js）
    const notesView = L.view === "notes" && !L.tag, el = PR.$("#list"), special = L.PAGES && !L.tag && L.PAGES[L.view];
    const was = document.body.dataset.lib, spot = L.view + "/" + (L.tag || "");
    if (spot !== L.spot) { L.spot = spot; if (PR.framed) setTimeout(() => window.parent.postMessage({ easyread: true, type: "lib-view" }, location.origin), 0); }  // 換了畫面：外殼記一筆（上一頁）
    document.body.dataset.lib = L.tag ? "cat" : special || notesView ? L.view : "docs";
    if (was !== document.body.dataset.lib && L.setInsp && wideLib.matches) { const want = !special && PR.ls.get(INSP_KEY, false) === true; if (L.inspOpen() !== want) L.setInsp(want, { keep: true, instant: true }); }  // 今天、統計這幾面不留右邊那一欄，離開時照原來的
    if (special && !L.q.trim()) {  // 今天、要做的、統計（library/home.js、pages.js）：自己畫
      (PR.focusIn || ((x, s) => (x.textContent = s)))(PR.$("#viewTitle"), special.title());
      PR.$("#count").textContent = "";
      PR.renderBatch && PR.renderBatch([]);
      if (el.dataset.kind !== L.view) { el.dataset.kind = L.view; el.innerHTML = ""; el.className = "list pg-" + L.view; }
      document.body.classList.remove("lib-notes");
      return special.render(el);
    }
    if (el.dataset.kind) { delete el.dataset.kind; el.innerHTML = ""; }
    const list = notesView ? [] : filtered();
    const notes = L.notesShown ? L.notesShown() : [];
    const view = L.VIEWS.find((v) => v[0] === L.view) || L.VIEWS[0];
    (PR.focusIn || ((el, s) => (el.textContent = s)))(PR.$("#viewTitle"), L.tag ? L.tag : notesView ? PR.t("筆記") : L.view === "all" || special ? PR.t("全部文件") : view[1]);
    PR.$("#count").textContent = notesView ? PR.t("{n} 份", { n: notes.length }) : PR.t("{n} 篇", { n: list.length }) + (notes.length ? " · " + PR.t("{n} 份筆記", { n: notes.length }) : "");
    PR.renderBatch && PR.renderBatch(list);
    PR.$("#filterBtn").classList.toggle("has", !!L.V && !L.V.empty(L.V.f));
    el.className = "list " + (notesView || L.tag && !list.length ? "grid" : "v-" + L.V.layout + (L.V.layout === "list" ? "" : L.V.layout === "grid" ? " grid" : ""));
    el.classList.toggle("notes-view", notesView);
    if (document.body) document.body.classList.toggle("lib-notes", notesView);
    const hero = L.tag && L.catHeroHtml ? L.catHeroHtml(L.tag, list, notes) : "", chips = L.filterChips ? L.filterChips() : "";
    if (notesView) el.innerHTML = (L.noteTagsHtml ? L.noteTagsHtml() : "") + (notes.length || !L.q.trim() ? L.noteCardsHtml(notes, !L.q.trim()) : emptyState("search", PR.t("沒有符合的筆記"), ""));
    else el.innerHTML = hero + chips + (notes.length ? '<div class="hn cat-n">' + notes.slice(0, 24).map((n) => L.noteTile(n)).join("") + "</div>" : "") +
      (list.length ? L.papersHtml(list) : notes.length ? "" : emptyHtml());
    const slot = el.querySelector(".am-slot"); if (slot) L.mountAtlas(slot, list);
    if (L.selected && !L.byId(L.selected)) L.select(null);
    else PR.renderDetail && PR.renderDetail();
    rowsAfter(before);
  };
  /* 空的時候（搜尋、分類裡沒有東西）：置中一顆淡淡的圖示、一句話；有搜尋字的話多一顆「清除搜尋」 */
  function emptyState(icon, title, hint) {
    return '<div class="empty-state">' + (PR.art ? PR.art({ search: "search", folder: "docs", star: "docs", notes: "notes", notebook: "notes", question: "chat" }[icon] || "docs") : '<div class="es-ic">' + PR.icon(icon) + "</div>") + '<div class="big">' + title + "</div>" + (hint ? '<div class="es-hint">' + hint + "</div>" : "") +
      (L.q.trim() ? '<button class="btn sm" data-clear-q>' + PR.t("清除搜尋") + "</button>" : "") + "</div>";
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest || !e.target.closest("[data-clear-q]")) return;
    L.q = ""; PR.$("#q").value = ""; L.render(); L.listIn && L.listIn();
  });
  L.welcomeHtml = () => emptyHtml();
  function emptyHtml() {
    if (!L.loaded()) return PR.skel ? PR.skel("card", 8) : "";  // 清單還沒讀回來：不要先閃一下「匯入第一份文件」
    if (L.items.length) return emptyState(L.q.trim() ? "search" : "folder", PR.t("没有符合条件的论文"), PR.t("請調整關鍵字或篩選條件。"));
    const ok = L.engineReady;
    return '<div class="welcome">' + PR.logo("hero") + "<h2>" + PR.t("匯入第一份文件") + "</h2>" +
      '<p class="sub">' + PR.t("匯入 PDF 並於背景逐頁翻譯，可對照原文、畫線、新增筆記與提問。") + "</p>" +
      '<ol class="steps">' +
      '<li class="' + (ok ? "done" : "") + '"><b>' + PR.t("選擇翻譯模型") + "</b><span>" + (ok === undefined ? '<span class="spin"></span> ' + PR.t("檢查中") : ok ? PR.t("已就绪：{name}", { name: PR.esc(L.engineLabel) }) : PR.t("尚未設定") + (L.engineHint ? " · " + L.engineHint : "")) + "</span>" +
      '<button class="btn sm" onclick="PR.openSettings()">' + PR.t("設定") + "</button></li>" +
      "<li><b>" + PR.t("匯入論文") + "</b><span>" + PR.kbd(PR.t("拖曳 PDF、貼上 arXiv 連結，或按 ⌘V")) + "</span>" +
      '<button class="btn sm accent" onclick="PR.openImport()">' + PR.icon("plus", "sm") + PR.t("导入") + "</button></li>" +
      '<li><b>' + PR.t("開始閱讀") + "</b><span>" + PR.t("點選段落顯示操作列，選取文字可畫線、新增筆記與提問；快捷鍵：<kbd>?</kbd>") + "</span></li></ol>" +
      '<p class="try">' + PR.t("範例論文") + ' <button class="linkish" onclick="PR.importRef(&quot;1706.03762&quot;)">Attention Is All You Need</button></p></div>';
  }

  /* 顶栏上的引擎状态：一眼看出现在用什么翻译、能不能用 */
  async function engineChip() {
    const chip = PR.$("#engineChip");
    chip.innerHTML = '<span class="dot"></span><span>' + PR.esc(L.engineLabel || "") + "</span>";
    if (L.engineReady === undefined && !engineChip.pending) {
      engineChip.pending = true;
      const r = await PR.api("/api/engines").catch(() => null);
      engineChip.pending = false;
      L.engineReady = r ? r.ready : true;
      const f = r && r.found && r.found[L.engine];
      L.engineHint = f && !f.found ? PR.t("本機找不到 {name}", { name: L.engineLabel }) : L.engine === "openai" ? PR.t("API 未設定金鑰") : "";
      L.render();
    }
    chip.classList.toggle("bad", L.engineReady === false);
    chip.title = L.engineReady === false ? PR.t("翻譯引擎無法使用：{hint}", { hint: L.engineHint || "" }) : PR.t("翻譯引擎");
    // 頂欄不放文字狀態：引擎不能用時設定的齒輪上一顆紅點，滑鼠提示說原因
    const gear = PR.$("#settingsBtn");
    gear.classList.toggle("bad", L.engineReady === false);
    gear.title = L.engineReady === false ? chip.title : PR.t("设置");
  }
  PR.$("#engineChip").onclick = () => PR.openSettings();

  /* 選一篇：只標出來；右邊的詳細資訊欄開著的話換成這一篇。選了不會再把欄打開——
     以前點一下卡片就多開一欄，整排卡片瞬間被擠到別的位置，要再點一次進去時滑鼠還得重新找（讀者回報過）。 */
  L.select = function (id) {
    L.selected = id;
    PR.$(".lib").classList.toggle("has-detail", !!id);
    PR.$$(".row, .am-n").forEach((r) => r.classList.toggle("on", r.dataset.id === id));
    PR.renderDetail && PR.renderDetail();
  };

  /* ---------- 欄開合（寬視窗）的動畫 ----------
     版面一次換好（不做欄寬的動畫——以前卡片會在中途被擠壓、換行，一跳一跳的）：
     卡片、頂欄的標題從舊位置滑到新位置（PR.flip，只動 translate）；一整條有底色的（清單檢視那張紙、上面的提示條）邊緣跟著滑；
     欄自己（側欄、右欄）同一條曲線、同一段時間滑進滑出，看起來是欄把內容推開。
     shrink：內容區變窄（打開側欄、右欄）——卡片的舊位置在新版面會被切掉，所以在舊版面裡滑、滑完才換（hold）。 */
  L.relayout = function (change, opts) {
    opts = opts || {};
    const list = PR.$("#list"), grid = !!list.querySelector(".gc, .lr, .ncard");
    const cards = grid ? PR.$$(CARDS) : [];
    const items = cards.concat(PR.$$("#importBtn, .list-head > *"));
    const edges = PR.$$(".main > *").filter((e) => e !== list || !grid);
    return PR.flip(items, change, { hold: opts.shrink ? opts.hold : null, edges, scale: cards, done: opts.done });
  };
  /* 不要動畫（視窗跨過寬窄的界線、一開頁）：欄的滑進滑出也跳過 */
  L.instant = function (change) {
    const lib = PR.$(".lib");
    lib.classList.add("lay-instant");
    change();
    lib.offsetWidth;
    requestAnimationFrame(() => lib.classList.remove("lay-instant"));
  };

  /* ---------- 右邊的詳細資訊欄：使用者自己開關（頂欄最右邊那顆、按 i） ----------
     寬視窗是一欄（記住開著還是關著，預設開著）；窄視窗是從右邊滑出來蓋在內容上的一塊，點外面、按 Esc 收回。 */
  const INSP_KEY = "foli-lib-insp";  // 第三輪起預設收著（以前預設開著、沒選東西時是空的一大塊）
  const wideLib = matchMedia("(min-width: 1100px)");
  L.inspOpen = () => PR.$(".lib").classList.contains("insp-on");
  function syncInspBtn() {
    const b = PR.$("#inspBtn");
    if (b) { b.classList.toggle("on", L.inspOpen()); b.setAttribute("aria-pressed", String(L.inspOpen())); }
  }
  L.setInsp = function (open, opts) {
    opts = opts || {};
    const lib = PR.$(".lib");
    open = !!open;
    if (!opts.keep && wideLib.matches) PR.ls.set(INSP_KEY, open);
    if (L.inspOpen() === open) { syncInspBtn(); return; }
    const change = () => { lib.classList.toggle("insp-on", open); syncInspBtn(); if (open && PR.renderDetail) PR.renderDetail(); };
    if (opts.instant) L.instant(change);
    else if (!wideLib.matches) change();  // 窄視窗：蓋在內容上的一塊，CSS 自己滑進滑出
    else L.relayout(change, { shrink: open, hold: (on) => lib.classList.toggle("insp-hold", on) });
  };
  L.toggleInsp = () => L.setInsp(!L.inspOpen());
  (function initInsp() {
    const b = PR.$("#inspBtn");
    if (b) { b.innerHTML = PR.icon("panelright"); b.title = PR.t("詳細資訊（i）"); b.onclick = () => L.toggleInsp(); }
    const want = wideLib.matches && PR.ls.get(INSP_KEY, false) === true;
    PR.$(".lib").classList.toggle("insp-on", want);
    syncInspBtn();
    wideLib.addEventListener("change", () => L.setInsp(wideLib.matches && PR.ls.get(INSP_KEY, false) === true, { keep: true, instant: true }));
  })();

  function restoreReturn() {
    const state = PR.libraryNav.restore();
    if (!state) return;
    L.view = state.view === "notes" || L.PAGES[state.view] || L.VIEWS.some((v) => v[0] === state.view) ? state.view : "all";
    L.tag = state.tag && L.cats().includes(state.tag) ? state.tag : null;
    L.q = state.q;
    L.sort = L.sortKeys[state.sort] ? state.sort : "opened";
    PR.$("#q").value = L.q;
    PR.$("#sort").value = L.sort;
    L.selected = filtered().some((i) => i.id === state.paper) ? state.paper : null;
    PR.$(".lib").classList.toggle("has-detail", !!L.selected);  // 只是「有選著一篇」；欄開不開是 insp-on（使用者自己開關）
    L.render();
    requestAnimationFrame(() => {
      const main = PR.$(".main"), row = PR.$$(".row").find((r) => r.dataset.id === state.paper);
      main.scrollTop = state.scroll;
      if (!row) return;
      if (state.offset !== null) main.scrollTop += row.getBoundingClientRect().top - main.getBoundingClientRect().top - state.offset;
      const rect = row.getBoundingClientRect(), bounds = main.getBoundingClientRect(), head = PR.$(".topbar");  // 清單從浮著的頂欄底下捲過去
      if (rect.top < bounds.top + head.offsetHeight || rect.bottom > bounds.bottom) row.scrollIntoView({ block: "center" });
      PR.$("#list").focus({ preventScroll: true });
    });
  }

  /* ---------- 事件 ---------- */
  /* 點一下選起來；已經選著的那篇再點一次就打開（雙擊也是——雙擊的第二下 detail 是 2，交給 dblclick，不會開兩次） */
  PR.$("#list").addEventListener("click", (e) => {
    const r = e.target.closest(".row");
    if (!r) return;
    if (L.selected === r.dataset.id && e.detail === 1 && !L.picking && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.target.closest("[data-pick], .pick")) {
      L.openReader(r.dataset.id);
      return;
    }
    if (e.detail <= 1) L.select(r.dataset.id);
  });
  /* 点列表空白处、侧栏、标题栏空白：取消選取（欄開著的話換成空的那一頁，版面不動）；窄視窗蓋在上面的那塊點外面就收 */
  document.addEventListener("click", (e) => {
    if (!wideLib.matches && L.inspOpen() && !e.target.closest("#detail, #inspBtn, .row, .dialog-backdrop, .menu, #toast")) L.setInsp(false, { keep: true });
    if (!L.selected || e.target.closest(".row, #detail, .dialog-backdrop, .menu, #toast, .topbar button, .topbar input, select")) return;
    if (e.target.closest(".main, .side, .topbar")) L.select(null);
  });
  PR.$("#list").addEventListener("dblclick", (e) => { const r = e.target.closest(".row"); if (r) L.openReader(r.dataset.id); });
  PR.$("#list").addEventListener("contextmenu", (e) => {
    const r = e.target.closest(".row");
    if (!r) return;
    e.preventDefault();
    L.select(r.dataset.id);
    PR.rowMenu && PR.rowMenu(r.dataset.id, { x: e.clientX, y: e.clientY });
  });
  PR.$("#q").addEventListener("input", PR.debounce((e) => { L.q = e.target.value; L.render(); }, 120));
  PR.$("#sort").addEventListener("change", (e) => { L.V.desc = e.target.value !== "title"; L.sort = e.target.value; PR.ls.set("easyread-sort", L.sort); L.moveNext = true; L.render(); });
  /* 換到別的一面 */
  L.goView = (k) => { L.view = k; L.tag = null; L.smart = null; if (L.V && !L.V.empty(L.V.f) && L.PAGES[k]) L.V.f = {}; if (L.q) { L.q = ""; PR.$("#q").value = ""; } PR.$(".main").scrollTop = 0; L.render(); L.listIn && L.listIn(); };
  L.goCat = (c) => { L.tag = c; L.view = "all"; L.smart = null; PR.$(".main").scrollTop = 0; L.render(); L.listIn && L.listIn(); };

  document.addEventListener("keydown", (e) => {
    if (e.target.closest("input, textarea, select, [contenteditable]")) {
      if (e.key === "Escape") e.target.blur();
      return;
    }
    if (PR.$(".dialog-backdrop.open")) return;
    const rows = PR.$$(".row");
    const idx = rows.findIndex((r) => r.dataset.id === L.selected);
    if ((e.metaKey || e.ctrlKey) && PR.framed && e.key !== "/") return;  // 外殼裡 ⌘K、⌘T、⌘W… 是外殼的（frame-bridge.js 轉過去），這裡的單鍵快捷不要跟著動
    if (e.key === "/" || (e.key === "k" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); PR.$("#q").focus(); }
    else if (e.key === "ArrowDown" || e.key === "j") { e.preventDefault(); const r = rows[Math.min(rows.length - 1, idx + 1)]; if (r) { L.select(r.dataset.id); r.scrollIntoView({ block: "nearest" }); } }
    else if (e.key === "ArrowUp" || e.key === "k") { e.preventDefault(); const r = rows[Math.max(0, idx - 1)]; if (r) { L.select(r.dataset.id); r.scrollIntoView({ block: "nearest" }); } }
    else if (e.key === "Enter" && L.selected) L.openReader(L.selected);
    else if (e.key === "Escape") { if (!wideLib.matches && L.inspOpen()) L.setInsp(false, { keep: true }); else L.select(null); }
    else if (e.key === "i" && !e.metaKey && !e.ctrlKey && !e.altKey) L.toggleInsp();
    else if (e.key === "s" && L.selected) { const it = L.byId(L.selected); L.patch(it.id, { starred: !it.starred }); }
  });

  PR.onSettingsSaved = () => L.load();
  // 从阅读页按“返回”回来时浏览器可能直接用缓存的旧页面：重新取一次，在读状态、进度马上更新
  window.addEventListener("pageshow", (e) => { if (e.persisted) L.load().then(restoreReturn).catch(() => {}); });
  // 等侧栏、详情这些脚本都加载完再取数据：数据先到、脚本还没到时会出错
  document.addEventListener("DOMContentLoaded", () => {
    const prefsReady = PR.loadPrefs().then((p) => { if (p.reader && p.reader.theme) PR.applyTheme(p.reader.theme); PR.useServerUi(p); L.useServerSide(p); }).catch(() => {});
    try {
      const snap = JSON.parse(sessionStorage.getItem("easyread-lib-snap") || "null");
      sessionStorage.removeItem("easyread-lib-snap");
      if (snap && Date.now() - snap.t < 15000) apply(snap.d);
    } catch (e) { /* 没有就等下面取 */ }
    Promise.all([prefsReady, L.load()]).then(restoreReturn).then(() => PR.painted && PR.painted()).catch((e) => { PR.$("#list").innerHTML = '<div class="empty-state"><div class="big">' + PR.t("连不上本地服务") + "</div>" + PR.esc(e.message) + "</div>"; });
  });
})(window.PR);
