/* 右侧笔记面板，三個分頁：
   - 本頁：跟著 PDF 現在這一頁走。上面是這一頁的筆記（上課邊聽邊打，自動存），下面是這一頁上的畫線、筆記、提問。
     正在打字時 PDF 翻到別頁不會把輸入框換掉，只給一顆「PDF 在第 N 頁」讓你自己切。
   - 全部：整份文件的標記按頁排好（或照時間，最新的在前），可以搜尋、按種類和顏色篩，一頁一頁可以收合，點一張就翻到那裡。
   - 總結：整篇的筆記（論文筆記），可以套範本、讓 AI 起草或點評。
   本頁筆記和整篇筆記都是區塊編輯器（js/common/blocks.js，像 Craft）：面板重畫時沿用同一個編輯器，正在打字就先不重畫。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  let tab = PR.ls.get("easyread-np-tab", "page");
  if (!["page", "notes", "paper", "cards"].includes(tab)) tab = "page";
  let filter = "all", color = "", query = "";
  let sortBy = PR.ls.get("easyread-np-sort", "page") === "recent" ? "recent" : "page";  // 全部分頁的排法：照頁（預設）／照時間
  const folded = new Set();  // 收起來的頁（只記在這次開著的期間）
  let editing = null;
  let pnEdit = false;   // 本頁筆記正在編輯（平常顯示排好的樣子，點一下才變成輸入框；空的直接是輸入框）
  let sumEdit = false;  // 整篇筆記同上
  let panelPage = 1, detached = false;
  const editors = {};         // 區塊編輯器：page（本頁筆記）、paper（整篇筆記）
  let pendingRender = false;  // 正在打字時有東西要重畫：等離開編輯再畫
  const panel = () => PR.$("#notespanel");
  const pdf = () => !!(PR.pdfMain && PR.pdfMain());
  const pageCount = () => ((S.paper.meta || {}).pages || []).length;
  const curPage = () => (pdf() && PR.pdfPage ? PR.pdfPage() : (PR.blockById[PR.readingBlock()] || {}).page || 1);
  const canAsk = () => !!(PR.canChat && PR.canChat() && PR.feature("chat"));

  PR.notesPanelOpen = () => PR.side === "notes";
  PR.notesTab = () => tab;
  PR.toggleNotesPanel = function (force, which) {
    const open = force != null ? force : PR.side !== "notes";
    if (which) { tab = which; PR.ls.set("easyread-np-tab", tab); }
    PR.openSide(open ? "notes" : null);
    if (open) { detached = false; PR.renderNotesPanel(null); }
    else { flushPageNote(); editing = null; }
  };

  /* 直接開始寫這一頁的筆記（快捷鍵 N、沒選字時） */
  PR.focusPageNote = function () {
    pnEdit = true;
    PR.toggleNotesPanel(true, "page");
    setTimeout(() => { if (editors.page) editors.page.focus("end"); }, 60);
  };
  PR.notesEditor = (k) => editors[k] || null;

  function sectionOf(id) {
    let cur = null;
    for (const b of S.paper.blocks || []) {
      if (b.type === "heading" || b.type === "references") cur = b;
      if (b.id === id) break;
    }
    return cur ? (cur.num ? cur.num + " " : "") + PR.plain(PR.textFor(cur.id) || cur.zh) : PR.t("论文开头");
  }
  PR.sectionOf = sectionOf;

  /* 錨點：段落 id；畫在 PDF 上、沒對到段落的筆記用 "page:N" */
  const anchorOfNote = (n) => (n.anchor && PR.blockById[n.anchor] ? n.anchor : n.side === "pdf" && n.page ? "page:" + n.page : "head");
  const isPage = (a) => String(a).startsWith("page:");
  const boxY = (loc) => ((loc.boxes && loc.boxes.length ? loc.boxes[0] : loc.box) || [0, 0])[1];
  const pageOfAnchor = (a) => (isPage(a) ? +String(a).slice(5) : (S.layout[a] || {}).page || (PR.blockById[a] || {}).page || 0);
  const pageOfNote = (n) => (n.side === "pdf" && n.page) || pageOfAnchor(n.anchor);
  const yOfNote = (n) => (n.side === "pdf" && n.region ? n.region[1] : n.side === "pdf" && n.rects && n.rects[0] ? n.rects[0][1] : S.layout[n.anchor] ? boxY(S.layout[n.anchor]) : 0);
  const starred = (p) => !!((S.reader.page_notes || {})[p] || {}).star;
  const pageNote = (p) => (((S.reader.page_notes || {})[p] || {}).body || "").trim();

  /* 整份文件的標記，按頁、按頁上的位置排；AI 對筆記的回答嵌在筆記卡片裡，不另外算一條 */
  function allItems() {
    const notes = S.reader.notes || {};
    const out = [];
    // 排序鍵：頁上的位置；拖過順序的用記下來的 ui.order（和位置同一個尺度，0–1），插在鄰居中間
    for (const n of PR.myNotes()) out.push({ src: "mine", anchor: anchorOfNote(n), page: pageOfNote(n), y: yOfNote(n), key: n.ui && n.ui.order != null ? n.ui.order : yOfNote(n), t: n.created || "", data: n });
    for (const e of S.discussion.entries || []) {
      if (e.reply_to && notes[e.reply_to] && !notes[e.reply_to].deleted) continue;
      const a = PR.anchorOfEntry(e);
      const y = S.layout[a] ? boxY(S.layout[a]) : 0;
      out.push({ src: "agent", anchor: a, page: pageOfAnchor(a), y, key: y, t: e.at || "", data: e });
    }
    const ord = (it) => (it.anchor === "head" ? -1 : PR.order[it.anchor] ?? 1e9);
    return out.sort((a, b) => a.page - b.page || (a.key - b.key) || ord(a) - ord(b) || (a.t < b.t ? -1 : 1));
  }
  PR.notesPanelItems = allItems;
  /* 拖排順序：把 id 放到 target 的前面／後面，新的排序鍵取兩個鄰居的中間（純函式，給測試） */
  PR.reorderKey = function (items, id, targetId, after) {
    const list = items.filter((it) => it.src === "mine" && it.data.id !== id);
    const i = list.findIndex((it) => it.data.id === targetId);
    if (i < 0) return null;
    const prev = after ? list[i] : list[i - 1], next = after ? list[i + 1] : list[i];
    const samePage = (it) => it && it.page === list[i].page;
    const lo = samePage(prev) ? prev.key : null, hi = samePage(next) ? next.key : null;
    if (lo != null && hi != null) return (lo + hi) / 2;
    if (lo != null) return lo + 0.01;
    if (hi != null) return hi - 0.01;
    return list[i].key;
  };
  const KEEP = (it) => {
    const d = it.data, mine = it.src === "mine";
    return { all: true, mine: mine && d.kind === "note", hl: mine && d.kind === "highlight", q: mine && d.kind === "question", agent: !mine || PR.repliesTo(d.id).length > 0, star: starred(it.page) };
  };
  function matches(it) {
    const d = it.data, mine = it.src === "mine";
    if (filter.startsWith("t:") ? !(mine && PR.noteTag && PR.noteTag(d) === filter.slice(2)) : !KEEP(it)[filter]) return false;
    if (color && !(mine && d.kind !== "question" && (d.quote || d.region) && (d.color || "yellow") === color)) return false;
    if (!query) return true;
    const text = [d.body, d.quote, d.title, d.q].concat(mine ? PR.repliesTo(d.id).map((r) => r.body) : []).filter(Boolean).join("\n").toLowerCase();
    return text.includes(query);
  }
  const pageLabel = (p) => (p ? PR.t("第 {page} 页", { page: p }) : PR.t("论文开头"));

  function listHtml() {
    const list = allItems().filter(matches);
    // 每一頁自己的筆記也排進來（放在那一頁的最前面），複習時一頁一頁看得到全部
    const pnPages = filter === "all" || filter === "mine" || filter === "star"
      ? Object.keys(S.reader.page_notes || {}).map(Number).filter((p) => pageNote(p) && !color && (filter !== "star" || starred(p)) && (!query || pageNote(p).toLowerCase().includes(query)))
      : [];
    const pages = Array.from(new Set(list.map((i) => i.page).concat(pnPages))).sort((a, b) => a - b);
    const pnHtml = (p) => '<div class="card pnote" data-pnote="' + p + '"><div class="hd"><span class="ic">' + PR.icon("notebook", "sm") + '</span><span class="lbl">' + PR.t("本頁筆記") + '</span><span class="where">p.' + p + '</span></div><div class="body">' + PR.mdBlocks(pageNote(p)) + "</div></div>";
    let h = "";
    if (sortBy === "recent") {  // 照時間：不分頁，最新的在最上面（每張卡片上本來就有頁碼）
      const stamp = (it) => it.data.updated || it.data.created || it.data.at || "";
      h = list.slice().sort((a, b) => (stamp(a) < stamp(b) ? 1 : stamp(a) > stamp(b) ? -1 : 0)).map((it) => PR.cardHtml(it, editing)).join("") + pnPages.map(pnHtml).join("");
    } else for (const p of pages) {
      const n = list.filter((it) => it.page === p).length + (pnPages.includes(p) ? 1 : 0), shut = folded.has(p) && !query;
      h += '<button type="button" class="np-sec' + (shut ? " shut" : "") + '" data-fold="' + p + '">' + PR.icon("chevron", "sm") + "<span>" + PR.esc(pageLabel(p)) + "</span>" + (starred(p) ? '<span class="st">' + PR.icon("star", "sm") + "</span>" : "") +
        '<span class="grow"></span><span class="n">' + n + "</span></button>";
      if (shut) continue;
      if (pnPages.includes(p)) h += pnHtml(p);
      for (const it of list) if (it.page === p) h += PR.cardHtml(it, editing);
    }
    if (!pages.length) h = '<div class="np-empty">' + PR.art(filter === "all" && !query && !color ? "notes" : "search") + "<p>" + (filter === "all" && !query && !color ? PR.t("選取文字就能畫線、寫筆記、問 AI") : PR.t("这个分类下没有内容。")) + "</p></div>";
    return h;
  }

  function pageHtml() {
    const p = panelPage, pn = (S.reader.page_notes || {})[p] || {};
    const items = allItems().filter((i) => i.page === p);
    const n = pageCount();
    const writing = pw && pw.page === p;  // AI 正在寫這一頁的筆記：先顯示寫到哪了，寫完才存
    const canWrite = canAsk() && PR.store && PR.store.mode === "server" && n > 0;
    return '<div class="np-page"><div class="np-phead">' +
      '<button class="btn icon sm" data-np-act="pprev" title="' + PR.t("上一頁") + '"' + (p <= 1 ? " disabled" : "") + ">" + PR.icon("back", "sm") + "</button>" +
      '<span class="np-pnum">' + PR.t("第 {p} / {n} 页", { p, n }) + "</span>" +
      '<button class="btn icon sm" data-np-act="pnext" title="' + PR.t("下一頁") + '"' + (p >= n ? " disabled" : "") + ">" + PR.icon("next", "sm") + "</button>" +
      '<span class="grow"></span><button class="np-chip" data-np-act="pgo"' + (detached ? "" : " hidden") + ">" + PR.t("PDF 在第 {n} 頁", { n: curPage() }) + "</button>" +
      '<button class="btn icon sm np-star' + (pn.star ? " on" : "") + '" data-np-act="star" title="' + PR.t("標成重點頁（之後可以只看重點頁）") + '">' + PR.icon("star", "sm") + "</button></div>" +
      (writing ? '<div class="np-pview writing"><div class="pw-body">' + PR.mdBlocks(joined(pw.base, pw.text), { live: true }) + '</div><p class="thinking"><i class="orb busy"></i></p></div>'
        : '<div class="np-bk page" id="npPageEd" data-page="' + p + '"></div>') +
      '<div class="np-ptools">' +
      (writing ? '<button class="btn icon" data-np-act="pwstop" title="' + PR.t("停止") + '">' + PR.icon("stop", "sm") + "</button>"
        : canWrite ? '<button class="btn icon" data-np-act="pwrite"' + (pw ? " disabled" : "") + ' title="' + PR.t("幫這頁寫筆記：AI 把這一頁講明白，寫進這一頁的筆記（接在你寫的後面）") + '">' + PR.icon(PR.hasIcon("wand") ? "wand" : "sparkle", "sm") + "</button>" : "") +
      (canAsk() ? '<button class="btn icon" data-np-act="explain" title="' + PR.t("解釋這一頁") + '">' + PR.icon("bulb", "sm") + "</button>" : "") +
      (pdf() ? '<button class="btn icon" data-np-act="region" title="' + PR.t("框選一塊問 AI 或寫筆記") + '">' + PR.icon("region", "sm") + "</button>" : "") + "</div>" +
      (items.length ? '<div class="np-sub">' + PR.icon("highlighter", "sm") + "<span>" + items.length + "</span></div>" : "") +
      '<div class="np-list">' + items.map((it) => PR.cardHtml(it, editing)).join("") + "</div>" +
      (PR.notesAi ? PR.notesAi.bar("page") : "") + "</div>";
  }

  const TEMPLATES = {
    paper: () => ["## " + PR.t("這篇在解決什麼問題"), "", "## " + PR.t("方法的關鍵"), "", "## " + PR.t("主要結果"), "", "## " + PR.t("限制與疑問"), "", "## " + PR.t("我的想法／可以用在哪"), ""].join("\n"),
    class: () => ["## " + PR.t("這堂課的重點"), "", "## " + PR.t("還不懂的地方"), "", "## " + PR.t("要複習／要做的"), ""].join("\n"),
  };
  function paperHtml() {
    const body = (S.reader.paper_note || {}).body || "";
    return '<div class="np-paper"><div class="np-tools"><button class="btn icon" data-np-act="template" title="' + PR.t("套用範本") + '"' + (body.trim() ? " hidden" : "") + ">" + PR.icon("template", "sm") + '</button><span class="grow"></span>' + PR.noteHelpButtons() + "</div>" +
      '<div class="np-bk paper" id="npPaperEd"></div>' + PR.noteHelpBox() + (PR.notesAi ? PR.notesAi.bar("paper") : "") + "</div>";
  }

  function notesHtml() {
    // 每種有幾條（沒有的那幾顆篩選鈕不出現，少一點雜訊；正在用的那顆一定留著）
    const all = allItems(), count = { all: all.length, mine: 0, hl: 0, q: 0, agent: 0, star: 0 };
    for (const it of all) { const k = KEEP(it); for (const key of ["mine", "hl", "q", "agent", "star"]) if (k[key]) count[key]++; const tg = it.src === "mine" && PR.noteTag ? PR.noteTag(it.data) : ""; if (tg && !(tg === "todo" && it.data.ui.done)) count["t:" + tg] = (count["t:" + tg] || 0) + 1; }
    const used = new Set(all.filter((it) => it.src === "mine" && it.data.kind !== "question" && (it.data.quote || it.data.region)).map((it) => it.data.color || "yellow"));
    // 篩選：一排圖示＋條數（全部、筆記、畫線、提問、AI、重點頁），字在滑鼠提示裡
    const chips = [["all", PR.t("全部"), "layers"], ["mine", PR.t("笔记"), "sticky"], ["hl", PR.t("划线"), "highlighter"], ["q", PR.t("提問"), "l-message-circle"], ["agent", "AI", "sparkle"], ["star", PR.t("重點頁"), "star"]]
      .concat((PR.NOTE_TAGS || []).map(([k, ic, name]) => ["t:" + k, name, ic]))
      .filter(([k]) => k === "all" || count[k] || filter === k)
      .map(([k, l, ic]) => '<button data-nf="' + k + '" class="' + (filter === k ? "on" : "") + (k.startsWith("t:") ? " nt-" + k.slice(2) : "") + '" title="' + PR.esc(l) + '" aria-label="' + PR.esc(l) + '">' + PR.icon(PR.hasIcon(ic) ? ic : "note", "sm") + (k !== "all" && count[k] ? '<i class="n">' + count[k] + "</i>" : "") + "</button>").join("");
    const dots = used.size > 1 || color ? '<span class="dots">' + PR.HL_COLORS.filter(([c]) => used.has(c) || color === c).map(([c, name]) => '<button data-nc="' + c + '" class="dot-' + c + (color === c ? " on" : "") + '" title="' + name + '"></button>').join("") + "</span>" : "";
    return '<div class="np-search">' + PR.icon("search", "sm") + '<input id="npSearch" placeholder="' + PR.t("搜尋筆記…") + '" value="' + PR.esc(query) + '">' +
      '<button class="btn icon sm np-sort' + (sortBy === "recent" ? " on" : "") + '" data-np-act="sort" title="' + (sortBy === "recent" ? PR.t("現在照時間排（最新的在前）；點一下改成照頁") : PR.t("現在照頁排；點一下改成照時間（最新的在前）")) + '">' + PR.icon(sortBy === "recent" ? "clock" : "sort", "sm") + "</button>" +
      (pdf() ? "" : '<button class="btn icon sm" data-np-act="add" title="' + PR.t("在現在這一段加一條筆記") + '">' + PR.icon("plus", "sm") + "</button>") + "</div>" +
      '<div class="np-filters">' + chips + '<span class="grow"></span>' + dots + '</div><div class="np-list' + (sortBy === "recent" ? " flat" : "") + '">' + listHtml() + "</div>";
  }

  /* editId：undefined＝只是資料變了重畫（正在打字就不打斷）；null＝收起編輯重畫；id＝編輯這一條 */
  PR.renderNotesPanel = function (editId) {
    const el = panel();
    if (!el) return;
    const ae = document.activeElement;
    if (editId === undefined && ae && el.contains(ae) && ae.matches && ae.matches("textarea, input")) { pendingRender = true; return; }
    if (editId === undefined && Object.values(editors).some((x) => x.isEditing())) { pendingRender = true; return; }
    if (editId !== undefined) {
      editing = editId;
      if (editId && tab === "paper") tab = "notes";
      if (editId && tab === "page") { const n = (S.reader.notes || {})[editId]; if (n && pageOfNote(n) !== panelPage) tab = "notes"; }
    }
    flushPageNote();
    if (tab === "page" && !detached) panelPage = Math.max(1, Math.min(pageCount() || 1, curPage()));
    const count = allItems().length;
    // 本頁／全部／總結：三顆圖示（頁、一疊、捲軸），字在滑鼠提示裡；全部的旁邊是條數
    // 卡片（複習卡，cards.js）：旁邊的數字是今天到期幾張
    const seg = [["page", PR.t("本頁"), "page"], ["notes", PR.t("全部"), "layers", count], ["paper", PR.t("總結"), "summary"]].concat(PR.cardsPanel ? [["cards", PR.t("複習卡"), "l-brain", PR.cardsPanel.count()]] : [])
      .map(([k, l, ic, n]) => '<button data-np="' + k + '" class="' + (tab === k ? "on" : "") + '" title="' + PR.esc(l) + '" aria-label="' + PR.esc(l) + '">' + PR.icon(PR.hasIcon(ic) ? ic : "note", "sm") + (n ? '<i class="n">' + n + "</i>" : "") + "</button>").join("");
    const keep = el.querySelector(".np-list") ? el.querySelector(".np-list").scrollTop : 0;
    el.innerHTML = '<div class="np-head"><div class="seg">' + seg + '</div><span class="grow"></span><button class="btn icon" data-np-act="md" title="' + PR.t("导出 Markdown") + '">' + PR.icon("download", "sm") + "</button>" +
      (PR.notesOnly ? "" : '<button class="btn icon" data-np-act="popout" title="' + PR.t("拉成獨立視窗") + '">' + PR.icon("popout", "sm") + "</button>" +
      '<button class="btn icon" data-np-act="close" title="' + PR.t("关闭") + '">' + PR.icon("x", "sm") + "</button>") + "</div>" +
      (tab === "paper" ? paperHtml() : tab === "notes" ? notesHtml() : tab === "cards" && PR.cardsPanel ? PR.cardsPanel.html() : pageHtml());
    mountEditors();
    if (tab === "cards" && PR.cardsPanel) PR.cardsPanel.mounted(el);
    if (PR.prepCards) PR.prepCards(PR.$$(".card", el));
    PR.$$(".np-list .card.mine[data-note]:not(.editing)", el).forEach((c) => { c.draggable = true; });  // 拖排順序、拖到另一張上建立關聯
    PR.$$("textarea:not([data-rich]):not(.md-src)", el).forEach(PR.autosize);
    const list = el.querySelector(".np-list");
    if (list) list.scrollTop = keep;
    const ta = editing && el.querySelector('.card[data-note="' + editing + '"] textarea');
    if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.scrollIntoView({ block: "nearest" }); }
  };

  /* ---------- 區塊編輯器：本頁筆記、整篇筆記 ----------
     面板每次重畫都是整個 innerHTML 換掉：編輯器做好一次就留著，重畫時把它的節點搬回新的位置（折疊的狀態、復原記錄都還在），
     內容有別的來源改了（另一台電腦、AI）就 setValue。 */
  async function uploadClip(file) {
    const r = await fetch("/api/p/" + PR.pid + "/clip", { method: "POST", headers: { "Content-Type": file.type || "image/png", "X-Token": PR.token || "" }, body: file });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "HTTP " + r.status);
    return d.src;
  }
  const refs = {
    get(id) { const n = (S.reader.notes || {})[id]; if (!n || n.deleted) return null; return { title: n.quote || "", body: n.body || "", page: pageOfNote(n) }; },
    go(id) { if (PR.goToNote) PR.goToNote(id); },
  };
  function mount(key, host, value, save, placeholder) {
    if (!host) return;
    let ed = editors[key];
    if (ed && ed.root && ed.root.className.includes("bk")) {
      // 換到另一頁的筆記時還在打字：先停下來、存進原來那一頁，才換頁碼（不然剛打的字會存到新的那一頁去）
      if (ed.isEditing() && host.dataset.page && ed.root.dataset.page && host.dataset.page !== ed.root.dataset.page) ed.blur();
      ed.root.id = host.id; ed.root.className = host.className + " bk" + (key === "page" ? " compact" : "");
      for (const k of Object.keys(host.dataset)) ed.root.dataset[k] = host.dataset[k];
      host.replaceWith(ed.root);
      ed.rebind(save);
      ed.setValue(value);
      return;
    }
    ed = editors[key] = PR.blockEditor(host, { value, placeholder, compact: key === "page", strip: true, onChange: save, upload: uploadClip, refs });
    ed.on("blur", () => { if (pendingRender) { pendingRender = false; PR.renderNotesPanel(); } });
    ed.on("ai", (r) => { if (PR.notesAi) PR.notesAi.start(ed, r, key); });
  }
  function mountEditors() {
    const el = panel();
    const page = el.querySelector("#npPageEd"), paper = el.querySelector("#npPaperEd");
    if (page) mount("page", page, (((S.reader.page_notes || {})[+page.dataset.page] || {}).body || ""), (md) => {
      const p = +(editors.page.root.dataset.page || panelPage), cur = (S.reader.page_notes || {})[p] || {};
      if (md !== (cur.body || "")) PR.commit(Object.assign({ op: "page_note", page: p, body: md }, cur.star ? { star: true } : {}));
    }, PR.t("這一頁的筆記…"));
    if (paper) mount("paper", paper, (S.reader.paper_note || {}).body || "", (md) => {
      if (md !== ((S.reader.paper_note || {}).body || "")) PR.commit({ op: "paper_note", body: md });
      const tpl = PR.$('#notespanel [data-np-act="template"]');
      if (tpl) tpl.hidden = !!md.trim();
      const btns = PR.$("#notespanel .nh-btns");  // 笔记从空变成有内容（或反过来）：“起草稿”换成“点评 / 帮我改”
      if (btns && (btns.querySelector('[data-nh="draft"]') ? 1 : 0) !== (md.trim() ? 0 : 1)) btns.outerHTML = PR.noteHelpButtons();
    }, PR.t("整篇的重點、想法、待辦…"));
  }

  /* ---------- 本頁筆記：打字就存；換頁、重畫之前先把還沒存的寫進去 ---------- */
  let pendingPn = null, pnT = null;
  function flushPageNote() {
    clearTimeout(pnT);
    if (!pendingPn) return;
    const { page, body } = pendingPn;
    pendingPn = null;
    const cur = (S.reader.page_notes || {})[page] || {};
    if (body !== (cur.body || "")) PR.commit(Object.assign({ op: "page_note", page, body }, cur.star ? { star: true } : {}));
  }
  function setStar(page, on) {
    flushPageNote();
    const cur = (S.reader.page_notes || {})[page] || {};
    PR.commit(Object.assign({ op: "page_note", page, body: cur.body || "" }, on ? { star: true } : {}));
  }
  /* ---------- 幫這頁寫筆記：AI 把這一頁講明白（不是摘要，見 notehelp.py PAGE_ASK），直接寫進本頁筆記，接在已經寫的後面。
     寫的時候先顯示在原地，寫完（或按停止）才存成一次修改；可以撤銷。翻到別頁它照樣寫完。 ---------- */
  let pw = null, pwQueued = false;
  const joined = (base, text) => ((base || "").trim() ? base.replace(/\s+$/, "") + "\n\n" : "") + text;
  function paintPw() {
    if (pwQueued) return;
    pwQueued = true;
    setTimeout(() => {
      pwQueued = false;
      const view = pw && panel().querySelector(".np-pview.writing"), body = view && view.querySelector(".pw-body");
      if (!body) return;
      const stick = view.scrollHeight - view.scrollTop - view.clientHeight < 48;  // 讀者往上捲回去看時不搶捲動
      body.innerHTML = PR.mdBlocks(joined(pw.base, pw.text), { live: true });
      if (stick) view.scrollTop = view.scrollHeight;
    }, 90);
  }
  async function writePage() {
    if (pw) return;
    flushPageNote();
    const page = panelPage, before = ((S.reader.page_notes || {})[page] || {}).body || "";
    const mine = (pw = { page, base: before, text: "", error: "", ctrl: new AbortController() });
    pnEdit = false;
    PR.renderNotesPanel(null);
    try {
      if (PR.chatModel) await PR.chatModel.load();
      const res = await fetch("/api/p/" + PR.pid + "/notehelp", {
        method: "POST", signal: mine.ctrl.signal, headers: { "Content-Type": "application/json", "X-Token": PR.token || "" },
        body: JSON.stringify({ mode: "page", page, note: before, model: PR.chatModel ? PR.chatModel.id() : "" }),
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
          if (ev.t) { mine.text += ev.t; paintPw(); }
          if (ev.error) mine.error = ev.error;
        }
      }
    } catch (e) {
      if (e.name !== "AbortError") mine.error = PR.t("没能完成：{msg}", { msg: e.message });
    }
    pw = null;
    const text = mine.text.trim();
    if (text) {
      // 寫的期間這頁筆記可能被改過（另一台、另一個分頁）：接在現在的內容後面，不蓋掉
      const cur = (S.reader.page_notes || {})[page] || {}, was = cur.body || "";
      PR.commit(Object.assign({ op: "page_note", page, body: joined(was, text) }, cur.star ? { star: true } : {}));
      PR.toast(PR.t("已寫進第 {page} 頁的筆記", { page }), { label: PR.t("撤销"), fn: () => {
        const now = (S.reader.page_notes || {})[page] || {};
        PR.commit(Object.assign({ op: "page_note", page, body: was }, now.star ? { star: true } : {}));
        PR.renderNotesPanel(null);
      } }, 6000);
    }
    if (mine.error) PR.toast(PR.esc(mine.error), null, 5000);
    const stale = panel().querySelector(".np-pview.writing");
    PR.renderNotesPanel();
    if (stale && stale.isConnected) PR.renderNotesPanel(null);  // 正在別的輸入框打字時上面那次不會重畫：這個狀態一定要收掉
  }

  /* PDF 翻頁了：沒在打字就跟過去；正在打字就留在原來那一頁，只亮一顆提示 */
  const follow = PR.debounce(() => {  // 等捲動停下來再換（翻頁的動畫會經過中間幾頁）
    if (!PR.notesPanelOpen() || tab !== "page") return;
    const p = curPage(), el = panel(), ae = document.activeElement;
    if (p === panelPage) { if (detached) { detached = false; const c = el.querySelector(".np-chip"); if (c) c.hidden = true; } return; }
    // 正在打字（輸入框，或區塊編輯器裡那一格——它是 contenteditable，不是 textarea）：留在原來那一頁
    if ((ae && el.contains(ae) && (ae.matches("textarea, input") || ae.isContentEditable)) || Object.values(editors).some((x) => x.isEditing())) {
      detached = true;
      const c = el.querySelector(".np-chip");
      if (c) { c.hidden = false; c.textContent = PR.t("PDF 在第 {n} 頁", { n: p }); }
      return;
    }
    detached = false; pnEdit = false;
    PR.renderNotesPanel(null);
  }, 160);
  const pv = PR.$(".pv-scroll");
  if (pv) pv.addEventListener("scroll", follow, { passive: true });
  if (window.addEventListener) window.addEventListener("scroll", follow, { passive: true });

  const savePaperNote = PR.debounce(() => { const ta = PR.$("#paperNote"); if (ta) PR.commit({ op: "paper_note", body: ta.value }); }, 600);
  const saveEditing = PR.debounce(() => {
    const ta = editing && panel().querySelector('.card[data-note="' + editing + '"] textarea');
    const n = editing && (S.reader.notes || {})[editing];
    if (ta && n && ta.value.trim() !== (n.body || "")) PR.saveNote(Object.assign({}, n, { body: ta.value.trim(), kind: n.kind === "highlight" && ta.value.trim() ? "note" : n.kind }));
  }, 600);
  function stopEditing() {
    const ta = editing && panel().querySelector('.card[data-note="' + editing + '"] textarea');
    const n = editing && (S.reader.notes || {})[editing];
    saveEditing.cancel();
    if (ta && n) PR.finishNote(n, ta.value);
    editing = null;
    PR.renderNotesPanel(null);
    PR.applyMarks();
  }

  /* 拖卡片：放在另一張的上下緣＝排到它前面／後面（同一頁內），放在中間＝建立關聯 */
  let dragId = null, dropOn = null;
  const clearDrop = () => { if (dropOn) { dropOn.classList.remove("drop-before", "drop-after", "drop-link"); dropOn = null; } };
  panel().addEventListener("dragstart", (e) => {
    const card = e.target.closest && e.target.closest(".np-list .card.mine[data-note]");
    if (!card) return;
    dragId = card.dataset.note;
    card.classList.add("dragging");
    if (e.dataTransfer) { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragId); }
  });
  panel().addEventListener("dragover", (e) => {
    const card = dragId && e.target.closest && e.target.closest(".np-list .card[data-note]");
    if (!card || card.dataset.note === dragId) { clearDrop(); return; }
    e.preventDefault();
    const r = card.getBoundingClientRect(), f = (e.clientY - r.top) / Math.max(1, r.height);
    const notes = S.reader.notes || {}, na = notes[dragId], nb = notes[card.dataset.note];
    const samePage = na && nb && pageOfNote(na) === pageOfNote(nb);  // 不同頁的只能建立關聯，排順序沒有意義
    const zone = !samePage ? "drop-link" : f < 0.28 ? "drop-before" : f > 0.72 ? "drop-after" : "drop-link";
    if (dropOn !== card || !card.classList.contains(zone)) { clearDrop(); dropOn = card; card.classList.add(zone); }
  });
  panel().addEventListener("dragleave", (e) => { if (dropOn && !panel().contains(e.relatedTarget)) clearDrop(); });
  panel().addEventListener("drop", (e) => {
    const card = dropOn, id = dragId;
    if (!card || !id) return;
    e.preventDefault();
    const zone = card.classList.contains("drop-link") ? "link" : card.classList.contains("drop-before") ? "before" : "after";
    clearDrop();
    const n = (S.reader.notes || {})[id];
    if (!n) return;
    if (zone === "link") { PR.linkNotes && PR.linkNotes(id, card.dataset.note); return; }
    const key = PR.reorderKey(allItems(), id, card.dataset.note, zone === "after");
    if (key == null) return;
    PR.saveNote(Object.assign({}, n, { ui: Object.assign({}, n.ui, { order: Math.round(key * 10000) / 10000 }) }), { ui: true });
    PR.renderNotesPanel();
  });
  panel().addEventListener("dragend", () => { PR.$$(".np-list .card.dragging", panel()).forEach((c) => c.classList.remove("dragging")); clearDrop(); dragId = null; });
  panel().addEventListener("input", (e) => {
    const t = e.target;
    if (t.id === "npSearch") { query = t.value.trim().toLowerCase(); const l = panel().querySelector(".np-list"); if (l) { l.innerHTML = listHtml(); PR.prepCards(PR.$$(".card", l)); } return; }
    if (t.matches("textarea")) PR.autosize(t);
    if (t.matches(".np-pnote")) { pendingPn = { page: +t.dataset.page, body: t.value }; clearTimeout(pnT); pnT = setTimeout(flushPageNote, 500); return; }
    if (t.id === "paperNote") {
      savePaperNote();
      const empty = !t.value.trim();
      const tpl = PR.$('#notespanel [data-np-act="template"]');
      if (tpl) tpl.hidden = !empty;
      const btns = PR.$("#notespanel .nh-btns");  // 笔记从空变成有内容（或反过来）：“起草稿”换成“点评 / 帮我改”
      if (btns && (btns.querySelector('[data-nh="draft"]') ? 1 : 0) !== (empty ? 1 : 0)) btns.outerHTML = PR.noteHelpButtons();
    } else if (t.matches(".card textarea")) saveEditing();
  });
  panel().addEventListener("keydown", (e) => {
    if (!e.target.matches(".card textarea")) return;
    const card = e.target.closest(".card");
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !(e.ctrlKey || e.metaKey) && card.classList.contains("k-question") && card.querySelector('[data-a="send"]')) {
      e.preventDefault(); saveEditing.cancel(); PR.sendQuestion(card.dataset.note, e.target.value, true); return;
    }
    if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) { e.preventDefault(); e.stopPropagation(); stopEditing(); }
  });
  panel().addEventListener("focusout", (e) => {
    if (e.target.id === "paperNote") savePaperNote.flush();
    if (e.target.matches && e.target.matches(".np-pnote")) flushPageNote();
    if (e.target.matches && e.target.matches(".np-pnote, #paperNote")) {  // 寫完離開：換回排好的樣子
      const ed = e.target.closest(".md-ed");
      setTimeout(() => {
        if (!ed.isConnected || ed.contains(document.activeElement) || !document.hasFocus()) return;
        pnEdit = sumEdit = false;
        PR.renderNotesPanel(null);
      }, 140);
    }
    if (!e.target.matches || !e.target.matches(".card textarea")) return;
    setTimeout(() => { const card = e.target.closest(".card"); if (card && card.isConnected && !card.contains(document.activeElement) && editing === card.dataset.note) stopEditing(); }, 150);
  });
  panel().addEventListener("click", (e) => {
    const np = e.target.closest("[data-np]");
    if (np) { tab = np.dataset.np; PR.ls.set("easyread-np-tab", tab); detached = false; return PR.renderNotesPanel(null); }
    const nf = e.target.closest("[data-nf]");
    if (nf) { filter = nf.dataset.nf; return PR.renderNotesPanel(null); }
    const nc = e.target.closest("[data-nc]");
    if (nc) { color = color === nc.dataset.nc ? "" : nc.dataset.nc; return PR.renderNotesPanel(null); }
    const act = e.target.closest("[data-np-act]");
    if (act) {
      const a = act.dataset.npAct;
      if (a === "close") PR.toggleNotesPanel(false);
      if (a === "sort") { sortBy = sortBy === "recent" ? "page" : "recent"; PR.ls.set("easyread-np-sort", sortBy); return PR.renderNotesPanel(null); }
      if (a === "popout") PR.notesPopout && PR.notesPopout();
      if (a === "md") PR.openExport();
      if (a === "pedit" || a === "sedit") {
        if (e.target.closest("a, img") || String(getSelection())) return;
        if (a === "pedit") pnEdit = true; else sumEdit = true;
        PR.renderNotesPanel(null);
        const ta = panel().querySelector(a === "pedit" ? ".np-pnote" : "#paperNote");
        if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }
        return;
      }
      if (a === "template") {
        const kind = (S.paper.meta || {}).kind;
        PR.commit({ op: "paper_note", body: TEMPLATES[kind === "slides" || kind === "notes" ? "class" : "paper"]() });
        PR.renderNotesPanel(null);
        if (editors.paper) editors.paper.focus("start");
      }
      if (a === "pprev" || a === "pnext") {
        flushPageNote();
        const to = Math.max(1, Math.min(pageCount(), panelPage + (a === "pnext" ? 1 : -1)));
        if (pdf()) { PR.openPage(to); detached = false; } else detached = true;  // 文章優先：面板自己翻，不動正文
        panelPage = to; pnEdit = false;
        PR.renderNotesPanel(null);
      }
      if (a === "pgo") { detached = false; PR.renderNotesPanel(null); }
      if (a === "star") { setStar(panelPage, !starred(panelPage)); PR.renderNotesPanel(null); }
      if (a === "region") PR.toggleRegion && PR.toggleRegion(true);
      if (a === "pwrite") writePage();
      if (a === "pwstop" && pw) pw.ctrl.abort();
      if (a === "explain") {  // 整頁當成一個框選的提問：頁面的圖和文字一起給模型
        const note = { id: PR.uid("n"), side: "pdf", page: panelPage, region: [0, 0, 1, 1], kind: "question", body: PR.t("解釋這一頁在講什麼、重點是什麼。"), created: PR.nowIso() };
        PR.saveNote(note);
        PR.renderNotesPanel(null);
        PR.askModel(note.id);
      }
      if (a === "add") {
        const id = (PR.currentBlock && PR.currentBlock()) || PR.readingBlock();
        if (PR.blockById[id]) PR.startNote({ anchor: id });
      }
      return;
    }
    const fold = e.target.closest("[data-fold]");
    if (fold) { const p = +fold.dataset.fold; folded.has(p) ? folded.delete(p) : folded.add(p); return PR.renderNotesPanel(null); }
    const pn = e.target.closest(".card.pnote");
    if (pn) { tab = "page"; PR.ls.set("easyread-np-tab", tab); panelPage = +pn.dataset.pnote; if (pdf()) { PR.goToPage(panelPage); detached = false; } else detached = true; return PR.renderNotesPanel(null); }
    const card = e.target.closest(".card");
    if (!card) return;
    if (card.dataset.note && !card.classList.contains("editing") && (e.target.closest(".card > .body") || e.target.closest('[data-a="edit"]')) && !e.target.closest("a") && !String(getSelection())) {
      editing = card.dataset.note; PR.renderNotesPanel(editing); return;
    }
    if (PR.cardClick(e, true)) return;
    if (e.target.closest("textarea, button, a")) return;
    const n = card.dataset.note && (S.reader.notes || {})[card.dataset.note];
    if (n && n.side === "pdf" && n.page && pdf()) {  // 畫在 PDF 上的：翻到那一頁、捲到標記那裡
      PR.goToPage(n.page);
      setTimeout(() => {
        const m = PR.$('.pv-mark[data-note="' + n.id + '"], .pv-area[data-note="' + n.id + '"], .pv-badge[data-note="' + n.id + '"]');
        if (m) m.scrollIntoView({ block: "center", behavior: "smooth" });
        PR.$$('.pv-mark[data-note="' + n.id + '"], .pv-area[data-note="' + n.id + '"]').forEach((x) => x.classList.add("active"));
      }, 80);
    } else if (card.dataset.anchor) {
      PR.goToAnchor(card.dataset.anchor);
      if (card.dataset.note) setTimeout(() => PR.$$('mark[data-note="' + card.dataset.note + '"], .pv-mark[data-note="' + card.dataset.note + '"]').forEach((m) => m.classList.add("active")), 400);
    }
  });

  /* 导出的 Markdown：整篇筆記 + 各頁筆記 + 按頁排好的标记 */
  /* pick：{paper, note, highlight, question, ai, chat, quote}，不传就全要 */
  PR.notesMarkdown = function (pick, chat) {
    pick = pick || { paper: true, note: true, highlight: true, question: true, ai: true, quote: true };
    const m = S.paper.meta || {};
    const link = m.url || (m.arxiv ? "https://arxiv.org/abs/" + String(m.arxiv).replace(/^arXiv:/i, "").split(/[\sv]/)[0] : "");
    const out = ["# " + (m.title_zh || m.title_en || ""), "", m.title_zh && m.title_en ? "*" + m.title_en + "*  " : "", [m.authors, m.date, link].filter(Boolean).join(" · "), ""];
    const pn = (S.reader.paper_note || {}).body;
    if (pick.paper && pn) out.push("## " + PR.t("總結"), "", pn, "");
    const pns = Object.entries(S.reader.page_notes || {}).filter(([, v]) => v && (v.body || v.star)).sort((a, b) => +a[0] - +b[0]);
    if (pick.paper && pns.length) {
      out.push("## " + PR.t("各頁筆記"), "");
      for (const [p, v] of pns) out.push("### " + PR.t("第 {page} 页", { page: p }) + (v.star ? " ★" : ""), "", v.body || "", "");
    }
    const want = (it) => it.src === "mine" ? !!pick[it.data.kind === "question" ? "question" : it.data.kind === "highlight" ? "highlight" : "note"] : !!pick.ai;
    const list = allItems().filter(want);
    if (list.length) out.push("## " + PR.t("批注"), "");
    let lastSec = null;
    for (const it of list) {
      const sec = pageLabel(it.page) + (PR.blockById[it.anchor] ? " · " + sectionOf(it.anchor) : "");
      if (sec !== lastSec) { out.push("### " + sec, ""); lastSec = sec; }
      const d = it.data;
      const q = pick.quote && d.quote ? PR.t("「{q}」", { q: d.quote }) + (it.src === "mine" && d.side === "en" ? PR.t("（原文）") : "") : pick.quote && d.region ? PR.t("（框選的區域）") : "";
      if (it.src === "mine") {
        out.push("- **" + (d.ink && d.kind !== "question" ? PR.t("手繪") : { question: PR.t("我的问题"), highlight: PR.t("划线") }[d.kind] || PR.t("我的笔记")) + "**" + q + (d.body ? PR.t("：") + d.body : ""));
        if (pick.ai) for (const r of PR.repliesTo(d.id)) out.push("", "  " + PR.t("**AI**（{model}）：", { model: r.by || "AI" }) + (r.body || "").replace(/\n/g, "\n  "));
      } else out.push("- **AI" + (d.kind === "reply" ? " " + PR.t("回答") : "") + (d.title ? PR.t("：") + d.title : "") + "**" + q + (d.q ? PR.t("（问：{q}）", { q: d.q }) : "") + "\n\n  " + (d.body || "").replace(/\n/g, "\n  "));
    }
    if (pick.chat && chat && chat.length) {
      out.push("", "## " + PR.t("问 AI 的对话"), "");
      for (const c of chat) out.push(c.role === "user" ? PR.t("**我**：") + c.content : PR.t("**AI**（{model}）：", { model: c.model || "" }) + c.content, "");
    }
    return out.join("\n");
  };
})(window.PR);
