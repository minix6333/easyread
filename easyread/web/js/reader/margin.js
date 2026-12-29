/* 边注：共读讨论（discussion.json）和我的笔记（reader.json）。
   宽屏排在正文右侧、贴着对应段落；窄屏或开着侧面板时收成段尾角标，点开在段落下方。
   卡片（cardHtml）是共用的：頁邊、筆記面板、PDF 上的便利貼（sticky.js）都用同一張——
   我的筆記／問題一張卡，AI 對它的回答嵌在卡片裡面；AI 自己寫的解釋另外一張。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  const KIND_LABEL = { explain: PR.t("AI · 解释"), qa: PR.t("AI · 问答"), insight: PR.t("AI · 补充"), reply: PR.t("AI · 回答你的问题"), check: PR.t("原文確認提示") };
  const expanded = new Set();
  PR.editingNote = null;
  PR.asking = new Set();   // 正在等模型回答的问题
  PR.liveAnswers = {};     // 筆記 id → { text, model, error }：正在流出來的回答（ask.js）

  PR.myNotes = () => Object.values(S.reader.notes || {}).filter((n) => !n.deleted);
  PR.repliesTo = (nid) => (S.discussion.entries || []).filter((e) => e.reply_to === nid);
  const anchorOf = (a) => (a && (a === "head" || PR.blockById[a]) ? a : "head");
  PR.anchorOfEntry = (e) => anchorOf(e.anchor || (((S.reader.notes || {})[e.reply_to] || {}).anchor));

  /* 按锚点分组：组内按时间，agent 的回复紧跟在被回复的笔记后面 */
  function collect() {
    const groups = {};
    const push = (anchor, item) => { item.anchor = anchor; (groups[anchor] = groups[anchor] || []).push(item); };
    const noteById = {};
    const notes = PR.myNotes();
    notes.forEach((n) => (noteById[n.id] = n));
    for (const n of notes) {
      if (n.kind === "highlight" && !n.ink && !(n.body || "").trim() && PR.editingNote !== n.id) continue;
      if (n.side === "pdf" && !PR.blockById[n.anchor]) continue;  // 畫在 PDF 上、沒對到段落的：卡片在 PDF 旁邊和筆記面板
      push(anchorOf(n.anchor), { src: "mine", t: n.created || n.updated || "", data: n });
    }
    for (const e of S.discussion.entries || []) {
      if (e.reply_to && noteById[e.reply_to]) continue;  // 對筆記的回答嵌在那張筆記卡片裡
      push(PR.anchorOfEntry(e), { src: "agent", t: e.at || "", data: e });
    }
    for (const list of Object.values(groups)) list.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : 0));
    return groups;
  }

  /* 框選的區域（選不到字的圖、投影片）：用整頁圖當背景裁出那一塊當縮圖 */
  function clipHtml(d, tall) {
    const p = d.region && d.page && ((S.paper.meta || {}).pages || [])[d.page - 1];
    if (!p) return "";
    const [x0, y0, x1, y1] = d.region, w = Math.max(x1 - x0, 0.001), h = Math.max(y1 - y0, 0.001);
    const ratio = (h * (p.h || 792)) / (w * (p.w || 612));  // 高 / 寬
    const src = PR.imageUrl(p.img) + (PR.store.mode === "server" ? "?w=1600&v=2" : "");  // v：見 pageview.js 的 srcOf
    return '<div class="clip" style="width:min(100%,' + Math.round((tall || 170) / ratio) + "px);aspect-ratio:" + (1 / ratio).toFixed(4) + ";background-image:url(&quot;" + PR.esc(src) + "&quot;);background-size:" +
      (100 / w).toFixed(2) + "% " + (100 / h).toFixed(2) + "%;background-position:" + (w < 1 ? (x0 / (1 - w)) * 100 : 0).toFixed(2) + "% " + (h < 1 ? (y0 / (1 - h)) * 100 : 0).toFixed(2) + '%"></div>';
  }
  PR.clipHtml = clipHtml;
  const act = (a, icon, title, extra) => '<button data-a="' + a + '" title="' + PR.esc(title) + '"' + (extra || "") + ">" + PR.icon(icon, "sm") + "</button>";
  /* AI 對這條筆記／問題的回答：嵌在卡片裡。qa：提問卡片——回答就是正文，模型和時間放在文末一行（像文章的署名） */
  function replyHtml(e, qa) {
    const can = PR.store.mode === "server";
    if (qa) return '<div class="reply qa-a" data-card="' + PR.esc(e.id) + '"><div class="body">' + PR.mdBlocks(e.body) + '</div><div class="rft">' + (qa.page ? '<span class="where">p.' + qa.page + "</span>" : "") +
      '<span class="who">' + PR.esc(e.by || "AI") + '</span><span class="meta" title="' + PR.esc(PR.shortTime(e.updated || e.at)) + '">' + PR.shortDay(e.updated || e.at) + '</span><span class="grow"></span><span class="acts">' +
      act("rcopy", "copy", PR.t("复制")) + (can && PR.canChat && PR.canChat() ? act("regen", "redo", PR.t("重新回答")) : "") + (can ? act("adel", "trash", PR.t("删除")) : "") + "</span></div></div>";
    return '<div class="reply" data-card="' + PR.esc(e.id) + '"><div class="rhd"><span class="ic ai">' + PR.icon("sparkle", "sm") + '</span><span class="who">' + PR.esc(e.by || "AI") + '</span><span class="meta">' + PR.shortTime(e.updated || e.at) +
      '</span><span class="grow"></span><span class="acts">' + act("rcopy", "copy", PR.t("复制")) + (can && PR.canChat && PR.canChat() ? act("regen", "redo", PR.t("重新回答")) : "") + (can ? act("adel", "trash", PR.t("删除")) : "") + "</span></div>" +
      '<div class="body">' + PR.mdBlocks(e.body) + "</div></div>";
  }
  /* 正在流出來的回答（ask.js 一邊收一邊改這一塊） */
  function liveHtml(id, qa) {
    const l = PR.liveAnswers[id];
    if (!l) return "";
    const acts = '<span class="acts on">' + (l.error ? act("ask", "redo", PR.t("再試一次")) + act("dismiss", "x", PR.t("关闭")) : act("stop", "stop", PR.t("停止"))) + "</span>";
    const body = '<div class="body">' + (l.error ? PR.esc(l.error) : l.text ? PR.mdBlocks(l.text, { live: true }) : '<p class="thinking"><i class="orb busy"></i>' + (PR.waitStatus ? PR.waitStatus.html(id) : "") + (PR.waitHint ? PR.waitHint() : "") + "</p>") + "</div>";
    if (qa) return '<div class="reply live qa-a' + (l.error ? " err" : "") + '">' + body + '<div class="rft"><span class="who">' + PR.esc(l.model || "AI") + "</span>" + (l.error ? "" : '<span class="spin"></span>') + '<span class="grow"></span>' + acts + "</div></div>";
    return '<div class="reply live' + (l.error ? " err" : "") + '"><div class="rhd"><span class="ic ai">' + PR.icon("sparkle", "sm") + '</span><span class="who">' + PR.esc(l.model || "AI") + "</span>" + (l.error ? "" : '<span class="spin"></span>') +
      '<span class="grow"></span><span class="acts on">' + (l.error ? act("ask", "redo", PR.t("再試一次")) + act("dismiss", "x", PR.t("关闭")) : act("stop", "stop", PR.t("停止"))) + "</span></div>" +
      '<div class="body">' + (l.error ? PR.esc(l.error) : l.text ? PR.mdBlocks(l.text, { live: true }) : '<p class="thinking"><i class="orb busy"></i>' + (PR.waitStatus ? PR.waitStatus.html(id) : "") + (PR.waitHint ? PR.waitHint() : "") + "</p>") + "</div></div>";
  }
  const pageOf = (d) => (d.side === "pdf" && d.page) || (PR.blockById[d.anchor] || {}).page || 0;

  // 快速提問的小圖示：解釋＝燈泡、解題＝勾、推導＝Σ、圖解＝流程圖；舉例是清單、翻譯是文字
  const QICON = { explain: "bulb", solve: "check", derive: "sigma", diagram: "flow" };
  function cardHtml(item, editingId) {
    const d = item.data;
    if (item.src === "agent") {
      // 核對提示（翻譯時 AI 順手標的疑點）一來就是一大串：預設收成一行標題，點了才展開
      const fold = d.kind === "check" && !expanded.has(d.id);
      return '<div class="card agent' + (d.kind === "check" ? " check" : "") + (fold ? " fold" : "") + '" data-card="' + PR.esc(d.id) + '" data-anchor="' + PR.esc(item.anchor) + '">' +
        '<div class="hd"><span class="ic ai">' + PR.icon(d.kind === "check" ? "alert" : "sparkle", "sm") + '</span><span class="lbl">' + (KIND_LABEL[d.kind] || "AI") + "</span>" +
        (d.kind === "check" && d.title ? '<span class="fold-t">' + PR.esc(PR.plain(d.title)) + "</span>" : "") + '<span class="meta">' + PR.shortTime(d.updated || d.at) + '</span><span class="grow"></span>' +
        (d.kind === "check" ? '<button class="fold-x" data-a="fold" title="' + (fold ? PR.t("展開") : PR.t("收合")) + '">' + PR.icon("chevron", "sm") + "</button>" : "") +
        (PR.store.mode !== "server" ? "" : '<span class="acts">' + (d.reply_to && (S.reader.notes || {})[d.reply_to] && PR.canChat && PR.canChat() ? act("regen", "redo", PR.t("重新回答")) : "") + act("adel", "trash", PR.t("删除")) + "</span>") + "</div>" +
        (d.quote ? '<div class="quote">' + PR.md(d.quote, { cite: false, xref: false }) + "</div>" : "") +
        (d.title ? '<div class="ttl">' + PR.md(d.title, { xref: false }) + "</div>" : "") +
        (d.q ? '<div class="q">' + PR.md(d.q) + "</div>" : "") +
        '<div class="body">' + PR.mdBlocks(d.body) + "</div></div>";
    }
    const replies = PR.repliesTo(d.id);
    const answered = replies.length > 0;
    const asking = PR.asking.has(d.id);
    const isQ = d.kind === "question";
    const lbl = isQ ? (answered ? PR.t("我的问题") : asking ? PR.t("模型思考中") : PR.t("我的问题") + " · " + PR.t("待回答")) : d.ink ? PR.t("手繪") : d.kind === "highlight" ? PR.t("我的划线") : PR.t("我的笔记");
    const lost = d.quote && PR.quoteLost && PR.quoteLost(d.id) ? " lost" : "";
    const editing = (editingId !== undefined ? editingId : PR.editingNote) === d.id;
    const canAsk = PR.canChat && PR.canChat() && PR.feature("chat");
    const page = pageOf(d);
    // 動作（滑鼠移上去才出現）：改、讓 AI 回答／點評／追問、刪
    const askBtn = !canAsk || d.kind === "highlight" || !d.body || asking ? ""
      : isQ ? (answered ? act("followup", "message", PR.t("追问 AI")) : act("ask", "sparkle", PR.t("让 AI 回答"))) : act("ask", "sparkle", PR.t("让 AI 点评"));
    // 提問（不在寫的時候）排成一篇短文：問題是標題、原文是引言、AI 的回答是正文，模型和時間是文末一行；沒有問號圖示、沒有框中框。
    // 標題列就是問題那一行（頁邊的卡片拿它拖、收起時只剩它），動作滑過去才疊在右上角。長的回答收著，「繼續閱讀」打開整篇（qa-read.js）
    const qa = isQ && !editing ? { page } : null;
    const readBtn = qa && answered && PR.openQa ? act("read", "l-book-open", PR.t("打開閱讀")) : "";
    const head = qa ? '<div class="hd"><div class="qa-t">' + (d.body ? PR.md(d.body, { xref: false }) : "") + '</div><span class="acts">' + readBtn + askBtn + act("edit", "edit", PR.t("编辑")) + act("menu", "more", PR.t("更多")) + "</span></div>"
      : '<div class="hd">' + (PR.tagMark && PR.noteTag(d) ? PR.tagMark(d) : '<span class="ic">' + PR.icon(isQ ? "l-message-circle" : d.ink ? "pen" : d.kind === "highlight" ? "marker" : "note", "sm") + "</span>") + '<span class="lbl">' + lbl + "</span>" +
      (page ? '<span class="where" title="' + PR.esc(PR.shortTime(d.updated || d.created)) + '">p.' + page + "</span>" : "") + '<span class="meta">' + PR.shortTime(d.updated || d.created) + '</span><span class="grow"></span>' +
      (editing ? "" : '<span class="acts">' + askBtn + act("edit", "edit", PR.t("编辑")) + act("menu", "more", PR.t("更多")) + "</span>") + "</div>";
    // 關聯的筆記：一排小標籤，點了跳過去，× 取消關聯
    const links = (d.links || []).map((id) => noteById(id)).filter((x) => x && !x.deleted);
    const linksHtml = links.length ? '<div class="links">' + links.map((x) => '<span class="lk"><button data-a="goto" data-to="' + PR.esc(x.id) + '" title="' + PR.t("看這條關聯的筆記") + '">' + PR.icon("link", "sm") +
      "<span>" + PR.esc(linkLabel(x)) + '</span></button><button class="lk-x" data-a="unlink" data-to="' + PR.esc(x.id) + '" title="' + PR.t("取消關聯") + '">×</button></span>').join("") + "</div>" : "";
    const quote = (d.ink && PR.inkThumb ? PR.inkThumb(d) : d.region ? clipHtml(d) : "") + (d.quote ? '<div class="quote' + lost + '"' + (d.side === "en" || d.side === "pdf" ? ' lang="en"' : "") + ">" +
      (d.side === "en" ? '<span class="side-tag">' + PR.t("原文") + "</span>" : "") + PR.md(d.quote, { cite: false, xref: false }) + "</div>" : "");
    // 快速問題：還沒打字時給幾顆小按鈕，按了直接送。推導、圖解是專門的寫法（data-mode，伺服器那邊換一套要求，見 chat.py MODES）
    const quick = !isQ || !canAsk || d.body ? "" : '<div class="qchips">' + (d.region
      ? [[PR.t("解釋"), PR.t("說明這個區域的內容與重點。"), "explain"], [PR.t("解題"), PR.t("把框起來的題目完整解出來，算式和答案都寫清楚。"), "solve"],
        [PR.t("推導"), PR.t("逐步寫出這裡的推導，並說明每一步的依據。"), "derive"],
        [PR.t("圖解"), PR.t("以圖表說明這個區域。"), "diagram"], [PR.t("翻譯"), PR.t("翻譯這個區域的文字。")]]
      : [[PR.t("解釋"), PR.t("說明這段內容。"), "explain"], [PR.t("舉例"), PR.t("舉一個具體的例子說明這段。")], [PR.t("解題"), PR.t("把這題完整解出來，算式和答案都寫清楚。"), "solve"],
        [PR.t("推導"), PR.t("逐步寫出這裡的推導，並說明每一步的依據。"), "derive"], [PR.t("圖解"), PR.t("以圖表說明這段內容。"), "diagram"]])
      .map(([l, q, m]) => '<button data-q="' + PR.esc(q) + '"' + (m ? ' data-mode="' + m + '"' : "") + ">" + PR.icon(QICON[m] || (l === PR.t("翻譯") ? "en" : "list"), "sm") + "<span>" + l + "</span></button>").join("") + "</div>";
    const body = editing
      ? (PR.mdEd || ((h) => h))('<textarea rows="1" placeholder="' + (isQ ? PR.t("輸入問題") : PR.t("寫筆記…")) + '">' + PR.esc(d.body || "") + "</textarea>", { bar: !isQ }) + quick +
        '<div class="kinds"><span class="kseg"><button data-k="note" class="' + (!isQ ? "on" : "") + '" title="' + PR.t("筆記") + '" aria-label="' + PR.t("筆記") + '">' + PR.icon(PR.hasIcon("sticky") ? "sticky" : "note", "sm") +
          '</button><button data-k="question" class="' + (isQ ? "on" : "") + '" title="' + PR.t("提問") + '" aria-label="' + PR.t("提問") + '">' + PR.icon("l-message-circle", "sm") + "</button></span>" + (PR.tagRow && !isQ ? PR.tagRow(d) : "") +
        (isQ ? "" : colorDots(d)) + '<span class="grow"></span>' +
        (isQ && canAsk ? '<button class="ask-model" data-a="model" title="' + PR.t("更換模型") + '"><span>' + PR.esc((PR.chatModel && PR.chatModel.label()) || PR.t("模型")) + "</span>" + PR.icon("chevron", "sm") + "</button>" +
          '<button class="send" data-a="send" title="' + PR.t("送出（Enter）") + '">' + PR.icon("arrowUp", "sm") + "</button>"
          : "") + "</div>"
      : (d.body ? '<div class="body">' + PR.mdBlocks(d.body) + "</div>" : "");
    // 還沒回答的提問：一顆「讓 AI 回答」（以前是問號圖示旁的一個小點）
    const wait = qa && !answered && !asking && !PR.liveAnswers[d.id] && askBtn ? '<div class="qa-wait"><button data-a="ask">' + PR.icon("sparkle", "sm") + "<span>" + PR.t("让 AI 回答") + "</span></button></div>" : "";
    return '<div class="card mine k-' + (d.kind || "note") + (d.ink || d.region ? " with-pic" : "") + (qa ? " qa" : "") + (editing ? " editing" : "") + (d.color && !isQ ? " c-" + d.color : "") + (isQ && !answered ? (asking ? " asking" : " pending") : "") + '" data-note="' + PR.esc(d.id) + '" data-anchor="' + PR.esc(item.anchor) + '">' +
      head + quote + (qa ? "" : body) + replies.map((r) => replyHtml(r, qa)).join("") + liveHtml(d.id, qa) + wait + linksHtml + "</div>";
  }
  PR.cardHtml = cardHtml;
  PR.collectNotes = collect;
  /* 關聯標籤上的字：筆記的前幾個字（沒寫字就用原話、框選），加頁碼 */
  function linkLabel(n) {
    const text = PR.plain((n.body || "").trim()) || (n.quote || "").trim() || (n.region ? PR.t("框選的區域") : PR.t("筆記"));
    const page = pageOf(n);
    return text.replace(/\s+/g, " ").slice(0, 16) + (text.length > 16 ? "…" : "") + (page ? " · p." + page : "");
  }
  function colorDots(d) {
    if (!d.quote) return "";
    return '<span class="dots">' + PR.HL_COLORS.map(([c, name]) =>
      '<button data-color="' + c + '" class="dot-' + c + ((d.color || "yellow") === c ? " on" : "") + '" title="' + name + '"></button>').join("") + "</span>";
  }

  // PDF 優先時譯文排在 PDF 旁邊，沒有空間放邊注欄（#margin 是藏著的）：卡片收成段尾角標，不然會畫進看不見的地方
  const roomy = () => window.matchMedia("(min-width: 1240px)").matches && !document.body.classList.contains("pdf-main") &&
    !document.body.classList.contains("side-open") && !document.body.classList.contains("no-margin");
  PR.marginWide = () => roomy() || document.body.classList.contains("margin-fit");

  /* 視窗不夠寬、或右邊開著面板（問 AI、筆記）時，以前筆記和 AI 的回答只能收成段尾的小數字、點開排在段落下面。
     現在只要剩下的寬度還擺得下「正文＋一欄卡片」，就照樣排在右邊（正文讓窄一點）；真的擺不下才收成小數字。
     純函式（tests/test_margin_fit.cjs）：avail＝正文區可用的寬度，want＝想要的欄寬，measure＝設定的版心寬（px）。
     回傳 null（擺不下）或 {stage, gutter, gap, margin}（都是 px） */
  PR.marginFit = function (avail, want, measure) {
    const GUTTER = 28, GAP = 30, PAD = 12, MIN_TEXT = 460, MIN_M = 210;
    const room = avail - PAD * 2 - GUTTER - GAP;
    if (room < MIN_TEXT + MIN_M) return null;
    const margin = Math.round(Math.max(MIN_M, Math.min(want || 260, room - MIN_TEXT, 420)));
    const text = Math.min(room - margin, Math.max(MIN_TEXT, measure || 735));
    return { stage: Math.round(GUTTER + text + GAP + margin), gutter: GUTTER, gap: GAP, margin };
  };
  PR.fitMargin = function () {
    const b = document.body, root = document.documentElement;
    let fit = null, sideW = 0;
    const side = b.classList.contains("side-open");
    if (!roomy() && !b.classList.contains("pdf-main") && !b.classList.contains("no-margin") && innerWidth > 760 && !(side && innerWidth < 1180)) {
      const panel = side ? PR.$(".side-panel") : null;
      sideW = panel ? panel.offsetWidth + 8 : 0;
      const fs = parseFloat(getComputedStyle(PR.$("#stage")).fontSize) || 21;
      fit = PR.marginFit(innerWidth - sideW, Number((PR.prefs || {}).marginW) || 0, (Number((PR.prefs || {}).measure) || 35) * fs);
    }
    if (b.classList.contains("margin-fit") === !!fit && (!fit || root.style.getPropertyValue("--fit-stage") === fit.stage + "px")) return !!fit;
    b.classList.toggle("margin-fit", !!fit);
    if (fit) {
      root.style.setProperty("--fit-stage", fit.stage + "px");
      root.style.setProperty("--fit-gutter", fit.gutter + "px");
      root.style.setProperty("--fit-gap", fit.gap + "px");
      root.style.setProperty("--fit-margin", fit.margin + "px");
      root.style.setProperty("--fit-left", Math.max(12, Math.round((innerWidth - sideW - fit.stage) / 2)) + "px");
    }
    return !!fit;
  };

  /* 只是寬度變了（開關側欄、改視窗大小），筆記的內容沒變：旁邊本來就沒有卡片欄、現在也擺不下，就不用整份重畫 */
  let lastWide = null;
  PR.refitMargin = function () {
    const b = document.body.classList;
    PR.fitMargin();
    if (lastWide !== false || PR.marginWide() || (b.contains("pdf-main") && !b.contains("art-open"))) return PR.renderMargin();
    PR.renderPvMargin && PR.renderPvMargin();
    PR.emit("margin-rendered");
  };
  /* 段尾的小數字點開：那一段的卡片這時候才看得到，量高度、收長文等打開才做 */
  PR.openInline = function (host, on) {
    if (!host) return;
    host.classList.toggle("notes-open", on);
    if (host.classList.contains("notes-open")) prepCards(host.querySelectorAll(":scope > .inline-notes .card"));
  };
  PR.renderMargin = function () {
    const groups = collect();
    PR.noteGroups = groups;
    const margin = PR.$("#margin");
    // PDF 優先、譯文收著：正文整個藏著，卡片畫了也看不到——只更新 PDF 旁的邊註欄就好（開關面板時省下幾毫秒）
    if (document.body.classList.contains("pdf-main") && !document.body.classList.contains("art-open")) {
      PR.renderPvMargin && PR.renderPvMargin();
      return;
    }
    PR.$$(".note-pin, .inline-notes").forEach((n) => n.remove());
    PR.fitMargin();
    const wide = lastWide = PR.marginWide();
    margin.innerHTML = wide ? '<div class="margin-grip" title="' + PR.t("拖動調整筆記欄寬度（雙擊回預設）") + '"></div>' : "";
    const flagged = PR.noteView && PR.noteView() === "flags";  // 自己的筆記在頁邊的標籤上（flags.js）：段尾只放 AI 自己寫的
    for (const [anchor, all] of Object.entries(groups)) {
      const host = document.getElementById("b-" + anchor), items = flagged ? all.filter((i) => i.src === "agent") : all;
      if (!host || !items.length) continue;
      const html = items.map((it) => cardHtml(it)).join("");
      if (wide) margin.insertAdjacentHTML("beforeend", html);
      else {
        const mine = items.every((i) => i.src === "mine");
        host.appendChild(PR.el("button", { class: "note-pin" + (mine ? " mine" : ""), title: PR.t("讨论与笔记"), "data-t": "pin", text: String(items.length) }));
        host.appendChild(PR.el("div", { class: "inline-notes" }, html));
      }
    }
    prepCards(PR.$$("#margin .card, .blk.notes-open > .inline-notes .card"));
    if (wide && PR.applyCardUi) PR.$$("#margin .card").forEach((c) => PR.applyCardUi(c));  // 收起、拉過的大小（cardsize.js）
    if (wide) PR.layoutMargin();
    PR.renderPvMargin && PR.renderPvMargin();  // PDF 頁旁邊的邊註欄（pvmargin.js）跟著重畫
    PR.emit("margin-rendered");
  };

  PR.prepCard = prepCard;
  PR.prepCards = prepCards;
  /* 卡片裡的圖是插進頁面之後才畫的（flow.js）：畫好高度才定下來，這時再判斷要不要收起、重新疊放 */
  PR.on("flow-drawn", (els) => {
    const cards = new Set(els.map((el) => el.closest && el.closest(".card")).filter(Boolean));
    if (!cards.size) return;
    prepCards(cards);
    PR.layoutMargin();
    PR.layoutPvMargin && PR.layoutPvMargin();
  });
  /* 一批卡片一起準備：先全部量完（只排版一次）再一起改。以前一張一張「量高度→加按鈕」交替，
     筆記面板一打開十幾張卡就排版十幾次（每次幾毫秒，面板開的那一下卡住） */
  function prepCards(cards) {
    cards = Array.from(cards || []);
    if (PR.mountCardEditor) for (const card of cards) card.querySelectorAll("textarea[data-rich]").forEach((ta) => PR.mountCardEditor(ta));  // 筆記用所見即所得的編輯器（mded.js）
    // 长的先收起；展开过的也留一个“收起全文”（#31）。筆記本身和每一則回答各自收
    const long = [];
    for (const card of cards) for (const body of card.querySelectorAll(".body")) {
      const host = body.closest(".reply") || card;
      if (host.classList.contains("live") || (body.nextElementSibling && body.nextElementSibling.matches(".more"))) continue;
      if (body.scrollHeight > 220) long.push([body, host]);
    }
    for (const [body, host] of long) {
      if (host.classList.contains("qa-a") && PR.openQa) {
        body.classList.add("clamp");
        body.insertAdjacentHTML("afterend", '<button class="more" data-a="read">' + PR.t("繼續閱讀") + "</button>");
        continue;
      }
      const open = expanded.has(host.dataset.card || host.dataset.note);
      body.classList.toggle("clamp", !open);
      body.insertAdjacentHTML("afterend", '<button class="more" data-a="more">' + (open ? PR.t("收合全文") : PR.t("展开全文")) + "</button>");
    }
    for (const card of cards) { const ta = card.querySelector("textarea:not([data-rich])"); if (ta) PR.autosize(ta); }
  }
  function prepCard(card) { prepCards([card]); }

  /* 宽屏：卡片贴着锚点，放不下就往下顺延 */
  PR.layoutMargin = function () {
    if (!PR.marginWide()) return;
    const margin = PR.$("#margin");
    const mTop = margin.getBoundingClientRect().top;
    const cards = PR.$$(".card", margin).map((c) => {
      const host = document.getElementById("b-" + c.dataset.anchor);
      let y = host ? host.getBoundingClientRect().top - mTop : 0;
      // 划线所在的那边可能藏着（原文模式藏译文）：取看得见的划线，没有就取另一边的同步标记
      const sel = c.dataset.note ? 'mark[data-note="' + c.dataset.note + '"], [data-mirror="' + c.dataset.note + '"]' : 'mark[data-card="' + c.dataset.card + '"]';
      const mark = host && !PR.unseen(host) && PR.$$(sel, host).find((m) => m.getClientRects().length);  // 還沒捲到的段落先對齊段落，捲近了再對準畫線
      if (mark) y = Math.max(y, mark.getBoundingClientRect().top - mTop - 4);
      return { c, y };
    });
    cards.sort((a, b) => a.y - b.y);
    let bottom = -Infinity;
    for (const { c, y } of cards) {
      const top = Math.max(y, bottom + 16), off = top - y;  // off：被上面的卡片擠下來多少
      if (PR.moveTop) PR.moveTop(c, top, c._off == null ? 0 : c._off - off); else c.style.top = Math.round(top) + "px";
      c._off = off;
      bottom = top + c.offsetHeight;
    }
    margin.style.minHeight = Math.max(0, bottom) + "px";
  };
  let nearT = 0;
  document.addEventListener("contentvisibilityautostatechange", (e) => {  // 捲近了、內容排出來了：有卡片的段落重新對準
    const id = !e.skipped && e.target.id;
    if (id && !nearT && PR.marginWide() && PR.noteGroups && PR.noteGroups[id.slice(2)]) nearT = requestAnimationFrame(() => { nearT = 0; PR.layoutMargin(); });
  }, true);

  /* ---------- 拖筆記欄的寬度（文章優先）：抓正文和卡片之間那一道；卡片裡的字跟著重排。版心是置中的，欄寬每變 2px 握把才移 1px ---------- */
  document.addEventListener("mousedown", (e) => {
    const grip = e.target.closest && e.target.closest(".margin-grip");
    if (!grip || e.button !== 0) return;
    e.preventDefault();
    const margin = PR.$("#margin"), stage = PR.$("#stage"), root = document.documentElement;
    const fit = document.body.classList.contains("margin-fit");  // 擠著排的時候：欄變寬正文就變窄，握把跟著 1:1 走
    const x0 = e.clientX, w0 = margin.offsetWidth, max = fit ? Math.min(420, stage.offsetWidth - 28 - 30 - 460) : Math.min(560, innerWidth - (stage.offsetWidth - w0) - 24);
    let w = w0, raf = 0;
    document.body.classList.add("margin-sizing");
    const move = (ev) => {
      w = Math.round(Math.max(220, Math.min(Math.max(220, max), w0 + (fit ? 1 : 2) * (x0 - ev.clientX))));
      root.style.setProperty(fit ? "--fit-margin" : "--margin-w", w + "px");
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; PR.layoutMargin(); });
    };
    const up = () => {
      document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up);
      document.body.classList.remove("margin-sizing");
      if (w !== w0) PR.setPref("marginW", w, true);
    };
    document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
  });
  document.addEventListener("dblclick", (e) => { if (e.target.closest && e.target.closest(".margin-grip")) PR.setPref("marginW", 0, true); });

  /* ---------- 笔记的增删改 ---------- */
  const noteById = (id) => (S.reader.notes || {})[id];
  /* opts.ui：只是拖了位置、拉了大小（note.ui），不進復原記錄 */
  PR.saveNote = function (note, opts) { note.updated = PR.nowIso(); PR.commit(Object.assign({ op: "note", note }, opts && opts.ui ? { ui: true } : {})); };

  /* 畫在 PDF 上的筆記（PDF 優先版面）：在標記旁邊的便利貼裡寫（sticky.js），不佔版面 */
  const onPdf = (n) => !!(n && PR.openSticky && (PR.pdfMain && PR.pdfMain() ? n.side === "pdf" : PR.noteView && PR.noteView() === "flags" && !(PR.notesPanelOpen && PR.notesPanelOpen())));
  PR.freshNotes = new Set();  // 這次新開、還沒寫過字的筆記：空著收起就直接刪掉
  PR.startNote = function (opts) {
    const note = Object.assign({ id: PR.uid("n"), kind: "note", body: "", created: PR.nowIso() }, opts);
    if (onPdf(note)) { PR.openSticky(note.id, { draft: note }); return note; }  // 先當草稿，寫了字才存
    PR.freshNotes.add(note.id);
    PR.saveNote(note);
    if (PR.notesPanelOpen && PR.notesPanelOpen()) PR.renderNotesPanel(note.id);
    else PR.openNoteEditor(note.id);
    return note;
  };

  PR.openNoteEditor = function (id) {
    const n = noteById(id);
    if (onPdf(n)) { PR.openSticky(id, { edit: true }); return; }
    if (PR.notesPanelOpen && PR.notesPanelOpen()) { PR.renderNotesPanel(id); return; }
    PR.editingNote = id;
    PR.renderMargin();
    PR.applyMarks && PR.applyMarks();
    if (!PR.marginWide() && n) PR.openInline(document.getElementById("b-" + anchorOf(n.anchor)), true);
    const ta = PR.$('#margin .card[data-note="' + id + '"] textarea, .inline-notes .card[data-note="' + id + '"] textarea');
    if (ta) {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
      const r = ta.getBoundingClientRect();
      if (r.bottom > innerHeight - 40 || r.top < 70) ta.scrollIntoView({ block: "center", behavior: "smooth" });
      else { const c = ta.closest(".card").getBoundingClientRect(), over = Math.min(c.bottom - (innerHeight - 28), c.top - 80); if (over > 0) window.scrollBy({ top: over, behavior: "smooth" }); }  // 顏色和分類那一排也要看得到
    }
  };

  PR.closeNoteEditor = function () {
    const id = PR.editingNote;
    if (!id) return;
    if (PR.stickyNote && PR.stickyNote() === id) { PR.closeSticky(); return; }
    const ta = PR.$('#margin .card[data-note="' + id + '"] textarea, .inline-notes .card[data-note="' + id + '"] textarea, .pv-margin .card[data-note="' + id + '"] textarea');
    const n = noteById(id);
    PR.editingNote = null;
    if (n && ta) PR.finishNote(n, ta.value);
    PR.renderMargin();
    PR.applyMarks && PR.applyMarks();
  };
  /* 结束编辑。空著的：問題、框選、剛新開的直接刪；原本是畫線的退回成畫線（畫線還在）。
     手繪：沒寫字就只是沒寫字，畫一定留著（存成「畫線」那一種，見 ink.js 的 save） */
  PR.finishNote = function (n, value) {
    const body = value.trim();
    const fresh = PR.freshNotes.delete(n.id);
    if (!body && n.ink && n.ink.length) {
      if ((n.body || "").trim() || n.kind !== "highlight") PR.saveNote(Object.assign({}, n, { kind: "highlight", body: "" }));
    } else if (!body && n.kind !== "highlight") {
      if (n.quote && n.kind !== "question" && !fresh && !n.region) PR.saveNote(Object.assign({}, n, { kind: "highlight", body: "" }));
      else PR.commit({ op: "note_del", id: n.id });
    } else if (body !== (n.body || "")) PR.saveNote(Object.assign({}, n, { body, kind: n.kind === "highlight" ? "note" : n.kind }));
  };

  PR.autosaveNote = PR.debounce(() => {
    const id = PR.editingNote;
    const ta = id && PR.$('#margin .card[data-note="' + id + '"] textarea, .inline-notes .card[data-note="' + id + '"] textarea, .pv-margin .card[data-note="' + id + '"] textarea');
    const n = id && noteById(id);
    if (ta && n && ta.value.trim() !== (n.body || "")) {
      const copy = Object.assign({}, n, { body: ta.value.trim() });
      if (copy.kind === "highlight" && copy.body) copy.kind = "note";
      PR.saveNote(copy);
    }
  }, 600);

  /* 笔记卡片上的“让 AI 回答 / 点评”：回答直接流進這張卡片（ask.js），同時成為這條筆記的回覆。
     “追问”：到右邊的問 AI 面板接著問（接在這一問的對話後面） */
  PR.askModel = function (nid) {
    if (PR.askInline) return PR.askInline(nid);
    const n = noteById(nid);
    if (n) PR.chatAsk({ anchor: n.anchor, quote: n.quote, page: n.page, text: n.body, note: nid });
  };
  PR.followUp = function (nid) {
    const n = noteById(nid);
    if (!n) return;
    PR.closeSticky && PR.closeSticky();
    PR.chatAsk({ anchor: n.anchor, quote: n.quote, page: n.page, draft: "", thread: n.thread, region: n.region, spans: n.spans });
  };
  PR.on("job-finished", (j) => {
    if (j.kind !== "answer") return;
    PR.asking.delete(j.note);
    if (j.state === "error") PR.toast(PR.t("模型回答失败：{msg}", { msg: PR.esc(j.message) }));
    PR.renderMargin(); PR.notesPanelOpen && PR.notesPanelOpen() && PR.renderNotesPanel();
  });

  /* ---------- 卡片上的交互（边注和笔记面板共用） ---------- */
  const CARD_TA = "#margin .card textarea, .inline-notes .card textarea, .pv-margin .card textarea";
  document.addEventListener("input", (e) => {
    if (e.target.matches(CARD_TA)) { PR.autosize(e.target); PR.autosaveNote(); PR.layoutMargin(); PR.layoutPvMargin && PR.layoutPvMargin(); }
  });
  document.addEventListener("keydown", (e) => {
    if (!e.target.matches(CARD_TA)) return;
    const card = e.target.closest(".card");
    // 問題：Enter 直接送給 AI（Shift+Enter 換行）
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && !(e.ctrlKey || e.metaKey) && card.classList.contains("k-question") && card.querySelector('[data-a="send"]')) {
      e.preventDefault(); PR.sendQuestion(card.dataset.note, e.target.value, false); return;
    }
    if (e.key === "Escape" || (e.key === "Enter" && (e.ctrlKey || e.metaKey))) {
      e.preventDefault(); PR.autosaveNote.flush(); PR.closeNoteEditor();
    }
  });
  /* 把卡片裡正在寫的問題存好、收起編輯，然後交給 AI 回答 */
  PR.sendQuestion = function (nid, value, inPanel, mode) {
    const n = noteById(nid), body = (value || "").trim();
    if (!n || !body) return;
    PR.freshNotes.delete(nid);
    // mode：按「推導／圖解」送的記在這條提問上（重新回答時還是同一種寫法）；自己打字送的就清掉
    if (body !== (n.body || "") || n.kind !== "question" || (n.mode || "") !== (mode || "")) PR.saveNote(Object.assign({}, n, { body, kind: "question", mode: mode || undefined }));
    if (PR.editingNote === nid) PR.editingNote = null;
    if (inPanel) PR.renderNotesPanel(null); else { PR.renderMargin(); PR.applyMarks && PR.applyMarks(); }
    PR.askModel(nid);
  };
  document.addEventListener("focusout", (e) => {
    if (!e.target.matches(CARD_TA)) return;
    setTimeout(() => {
      const card = e.target.closest(".card");
      if (!card || !card.isConnected) return;   // 卡片被重排替换掉了，新卡片已接手编辑
      if (card.contains(document.activeElement)) return;
      if (PR.editingNote === card.dataset.note) { PR.autosaveNote.flush(); PR.closeNoteEditor(); }
    }, 150);
  });

  PR.cardClick = function (e, inPanel) {
    const card = e.target.closest(".card");
    if (!card) return false;
    const a = e.target.closest("[data-a]"), k = e.target.closest("[data-k]"), col = e.target.closest("[data-color]");
    const nid = card.dataset.note;
    const inSticky = !!card.closest(".pv-sticky"), inMargin = !!card.closest(".pv-margin");
    const repaint = () => (inSticky ? PR.renderSticky() : inPanel ? PR.renderNotesPanel() : PR.renderMargin());
    const rerender = () => (inSticky ? PR.openSticky(nid, { edit: true }) : inMargin ? PR.editInMargin(nid) : inPanel ? PR.renderNotesPanel(nid) : PR.openNoteEditor(nid));
    if (card.classList.contains("fold") && !a && !e.target.closest("a, button")) {  // 收著的核對提示：點卡片任何地方都展開（在面板裡同時跳到那一段）
      expanded.add(card.dataset.card);
      card.classList.remove("fold");
      const x = card.querySelector(".fold-x"); if (x) x.title = PR.t("收合");
      PR.layoutMargin(); PR.layoutPvMargin && PR.layoutPvMargin();
    }
    if (a && a.dataset.a === "fold") {  // 核對提示：展開／收回一行
      const id = card.dataset.card, open = !expanded.has(id);
      open ? expanded.add(id) : expanded.delete(id);
      card.classList.toggle("fold", !open);
      a.title = open ? PR.t("收合") : PR.t("展開");
      PR.layoutMargin(); PR.layoutPvMargin && PR.layoutPvMargin();
      return true;
    }
    if (nid && a && a.dataset.a === "menu") { cardMenu(card, a, inPanel); return true; }
    // 關聯：建立（進入選取模式）、跳過去、取消
    if (nid && a && a.dataset.a === "link") { PR.linkFrom && PR.linkFrom(nid); return true; }
    if (nid && a && a.dataset.a === "toref") { PR.noteRefMenu && PR.noteRefMenu(a, nid); return true; }
    if (a && a.dataset.a === "goto") { PR.goToNote && PR.goToNote(a.dataset.to); return true; }
    if (nid && a && a.dataset.a === "unlink") { PR.unlinkNotes && PR.unlinkNotes(nid, a.dataset.to); return true; }
    if (a && a.dataset.a === "more") {
      const body = a.previousElementSibling, host = a.closest(".reply") || card;
      const id = host.dataset.card || host.dataset.note, open = !expanded.has(id);
      open ? expanded.add(id) : expanded.delete(id);
      body && body.classList.toggle("clamp", !open);
      a.textContent = open ? PR.t("收合全文") : PR.t("展开全文");
      PR.layoutMargin();
      if (!open && card.getBoundingClientRect().top < 0) card.scrollIntoView({ block: "nearest" });  // 收起后卡片顶端跑到屏幕上方了，拉回来
      return true;
    }
    if (nid && a && a.dataset.a === "read") { PR.openQa && PR.openQa(nid, a); return true; }
    // 嵌在筆記卡片裡的回答：複製、重新回答、刪除
    const reply = e.target.closest(".reply[data-card]");
    if (reply && a) {
      const entry = (S.discussion.entries || []).find((x) => x.id === reply.dataset.card);
      if (a.dataset.a === "rcopy" && entry) navigator.clipboard.writeText(entry.body || "").then(() => PR.toast(PR.t("已复制")));
      else if (a.dataset.a === "adel" || a.dataset.a === "regen") delAgent(reply.dataset.card, a.dataset.a === "regen", a);
      return true;
    }
    if (card.dataset.card && a && (a.dataset.a === "adel" || a.dataset.a === "regen")) { delAgent(card.dataset.card, a.dataset.a === "regen", a); return true; }
    if (nid && a) {
      const n = noteById(nid) || (PR.stickyDraft && PR.stickyDraft() && PR.stickyDraft().id === nid ? PR.stickyDraft() : null);
      const ta = card.querySelector("textarea");
      if (a.dataset.a === "edit") rerender();
      else if (a.dataset.a === "ask") PR.askModel(nid);
      else if (a.dataset.a === "followup") PR.followUp(nid);
      else if (a.dataset.a === "stop") PR.stopInline && PR.stopInline(nid);
      else if (a.dataset.a === "dismiss") { delete PR.liveAnswers[nid]; repaint(); }
      else if (a.dataset.a === "model") PR.chatModel && PR.chatModel.menu(a);
      else if (a.dataset.a === "send") { if (inSticky) PR.stickySend(); else PR.sendQuestion(nid, ta ? ta.value : n.body, inPanel); }
      else if (a.dataset.a === "kind" && n) { PR.saveNote(Object.assign({}, n, { kind: n.kind === "question" ? "note" : "question" })); repaint(); PR.applyMarks(); }
      else if (a.dataset.a === "del" && n) deleteNote(n, inSticky);
      return true;
    }
    if (nid && (k || col)) {
      if (inSticky) { PR.stickyPatch(k ? { kind: k.dataset.k } : { color: col.dataset.color }); return true; }
      const n = noteById(nid);
      const ta = card.querySelector("textarea");
      const patch = k ? { kind: k.dataset.k } : { color: col.dataset.color };
      PR.saveNote(Object.assign({}, n, { body: ta ? ta.value.trim() : n.body }, patch));
      PR.applyMarks();
      rerender();
      return true;
    }
    if (nid && !card.classList.contains("editing") && e.target.closest(".body") && !e.target.closest("a, .reply, img") && !String(getSelection())) { rerender(); return true; }
    if (card.dataset.anchor && inPanel) { PR.goToAnchor(card.dataset.anchor); return true; }
    return false;
  };
  function deleteNote(n, inSticky) {
    if (inSticky) PR.closeSticky({ discard: true });
    PR.commit({ op: "note_del", id: n.id });
    PR.renderMargin(); PR.applyMarks(); PR.notesPanelOpen && PR.notesPanelOpen() && PR.renderNotesPanel();
    PR.toast(PR.t("已删除这条笔记"), { label: PR.t("撤销"), fn: () => { PR.saveNote(Object.assign({}, n, { deleted: false })); PR.renderMargin(); PR.applyMarks(); PR.notesPanelOpen && PR.notesPanelOpen() && PR.renderNotesPanel(); } });
  }
  /* 一條筆記的選單（卡片上的「⋯」、或在卡片上按右鍵）：改、問 AI、換顏色、複製、改成提問／筆記、加進總結、建立關聯、刪 */
  function cardMenu(card, at, inPanel) {
    const nid = card.dataset.note, n = noteById(nid);
    if (!n) return;
    const inSticky = !!card.closest(".pv-sticky"), inMargin = !!card.closest(".pv-margin");
    const repaint = () => { PR.applyMarks && PR.applyMarks(); inSticky ? PR.renderSticky() : PR.renderMargin(); if (PR.notesPanelOpen && PR.notesPanelOpen()) PR.renderNotesPanel(); };
    const free = !card.isConnected, pin = free && n.side === "pdf" && PR.pinNote;
    const edit = () => (inSticky || free ? PR.openSticky(nid, { edit: true }) : inMargin ? PR.editInMargin(nid) : inPanel ? PR.renderNotesPanel(nid) : PR.openNoteEditor(nid));
    const isQ = n.kind === "question", answered = PR.repliesTo(nid).length > 0;
    const canAsk = PR.canChat && PR.canChat() && PR.feature("chat") && n.kind !== "highlight" && n.body && !PR.asking.has(nid);
    const text = [n.quote ? PR.t("「{q}」", { q: n.quote }) : "", n.body || ""].filter(Boolean).join("\n");
    PR.menu(at, [
      isQ && answered && PR.openQa ? { label: PR.t("打開閱讀"), icon: "l-book-open", fn: () => PR.openQa(nid) } : null,
      { label: PR.t("编辑"), icon: "edit", fn: edit },
      pin ? (n.ui && n.ui.pin ? { label: PR.t("收合為標籤"), icon: "tag", fn: () => PR.unpinNote(nid) } : { label: PR.t("釘在頁面上"), icon: "pin", fn: () => PR.pinNote(nid) }) : null,
      canAsk ? { label: isQ ? (answered ? PR.t("追问 AI") : PR.t("让 AI 回答")) : PR.t("让 AI 点评"), icon: "sparkle", fn: () => (isQ && answered ? PR.followUp(nid) : PR.askModel(nid)) } : null,
      (n.quote || n.region) && !isQ ? { dots: PR.HL_COLORS.map(([c, name]) => ({ color: "var(--ul-" + c + ")", title: name, on: (n.color || "yellow") === c, fn: () => { PR.saveNote(Object.assign({}, n, { color: c })); repaint(); } })) } : null,
      PR.NOTE_TAGS && !isQ ? { row: PR.NOTE_TAGS.map(([k, icon, name]) => ({ icon, title: name, on: PR.noteTag(n) === k, fn: () => PR.setNoteTag(nid, k) })) } : null,
      "-",
      text ? { label: PR.t("複製文字"), icon: "copy", fn: () => navigator.clipboard.writeText(text).then(() => PR.toast(PR.t("已复制"), null, 1200)) } : null,
      n.kind !== "highlight" ? { label: isQ ? PR.t("轉為筆記") : PR.t("轉為問題"), icon: isQ ? "note" : "l-message-circle",
        fn: () => { if (isQ && answered && PR.qaToNote) return PR.qaToNote(nid); PR.saveNote(Object.assign({}, n, { kind: isQ ? "note" : "question" })); repaint(); } } : null,  // 回答過的提問：問答合成一張筆記（noteadd.js）
      PR.noteRefMenu ? { label: PR.t("加入總結…"), icon: "notebook", fn: () => setTimeout(() => PR.noteRefMenu(at, nid), 0) } : null,
      PR.cardsFromNote && PR.canChat && PR.canChat() ? { label: PR.t("做成複習卡"), icon: "l-brain", fn: () => PR.cardsFromNote(n) } : null,
      PR.recOfNote && PR.recOfNote(n) ? { label: PR.t("播放當時錄音"), icon: "volume", fn: () => { const [rid, t] = PR.recOfNote(n); PR.playRec(rid, t); } } : null,
      PR.linkFrom ? { label: PR.t("建立關聯"), icon: "link", fn: () => PR.linkFrom(nid) } : null,
      "-",
      { label: PR.t("删除"), icon: "trash", danger: true, fn: () => deleteNote(n, inSticky) },
    ]);
  }
  /* 標籤、釘著的便利貼的選單（flags.js）：和卡片上那個同一份 */
  PR.noteMenu = function (id, at) {
    const fake = document.createElement("div");
    fake.className = "card";
    fake.dataset.note = id;
    cardMenu(fake, at, false);
  };
  document.addEventListener("contextmenu", (e) => {
    const card = e.target.closest && e.target.closest(".card.mine[data-note]");
    if (!card || card.classList.contains("editing") || e.target.closest("a, textarea, input") || String(getSelection())) return;  // 選著字按右鍵：留給系統（複製）
    e.preventDefault();
    cardMenu(card, { x: e.clientX, y: e.clientY }, !!card.closest("#notespanel"));
  });
  /* 跳到錨點：段落 id 跳正文；"page:N" 是只畫在 PDF 上的筆記，翻到那一頁 */
  PR.goToAnchor = function (a) {
    if (String(a).startsWith("page:")) PR.goToPage(+String(a).slice(5));
    else if (PR.pdfMain && PR.pdfMain() && !(PR.articleOpen && PR.articleOpen())) { const b = PR.blockById[a]; if (b && b.page) PR.goToPage(b.page, a); }  // 譯文收著：翻到那一段所在的頁
    else PR.jumpTo("b-" + a);
  };
  /* 翻到某一頁；跳得遠就留一個「回剛才那頁」 */
  PR.goToPage = function (n, blockId) {
    PR.jumpedAt = Date.now();  // 有人明確要看第幾頁（連結、筆記、右邊 AI 回答裡的頁碼）：剛打開時「接著上次那一頁」就別再拉回去（pdfmode.js）
    const from = PR.pdfPage ? PR.pdfPage() : n;
    PR.openPage(n, blockId);
    if (Math.abs(from - n) >= 2) PR.toast(PR.t("第 {page} 页", { page: n }), { label: PR.t("回第 {n} 頁", { n: from }), fn: () => PR.openPage(from) }, 5000);
  };
  document.addEventListener("click", (e) => { if (e.target.closest("#margin, .inline-notes, .pv-sticky, .pv-margin")) PR.cardClick(e, false); });

  /* AI 写的卡片：删除；回答类的还能重新回答（删掉旧的，再问一次） */
  async function delAgent(id, regen, btn) {
    const e = (S.discussion.entries || []).find((x) => x.id === id);
    if (!e) return;
    if (!regen && !(await PR.confirm({ title: PR.t("刪除這則 AI 內容"), body: PR.t("删了不能撤销。"), ok: PR.t("删除"), danger: true, at: btn }))) return;
    try {
      await PR.api("/api/p/" + PR.pid + "/discussion_del", { method: "POST", body: { id } });
    } catch (err) { return PR.toast(PR.t("删除失败：{msg}", { msg: PR.esc(err.message) })); }
    S.discussion.entries = S.discussion.entries.filter((x) => x.id !== id);
    PR.renderMargin(); PR.applyMarks();
    if (PR.notesPanelOpen && PR.notesPanelOpen()) PR.renderNotesPanel();
    PR.renderSticky && PR.renderSticky();
    if (regen) PR.askModel(e.reply_to);
  }

  /* 卡片和段落互相高亮 */
  function link(card, on) {
    const host = document.getElementById("b-" + card.dataset.anchor);
    host && host.classList.toggle("linked", on);
    card.classList.toggle("linked", on);
    const sel = card.dataset.note ? 'mark[data-note="' + card.dataset.note + '"], [data-mirror="' + card.dataset.note + '"], .pv-mark[data-note="' + card.dataset.note + '"], .pv-area[data-note="' + card.dataset.note + '"]' : 'mark[data-card="' + card.dataset.card + '"]';
    PR.$$(sel).forEach((m) => m.classList.toggle("active", on));
  }
  document.addEventListener("mouseover", (e) => {
    const card = e.target.closest && e.target.closest("#margin .card, #notespanel .card, .pv-margin .card");
    if (card && !card.classList.contains("linked")) { PR.$$(".card.linked").forEach((c) => link(c, false)); link(card, true); }
    if (!card && e.target.closest && !e.target.closest("#margin, #notespanel, .pv-margin")) PR.$$(".card.linked").forEach((c) => link(c, false));
  });

  PR.flashCard = function (id) {
    const card = PR.$('.card[data-card="' + id + '"], .card[data-note="' + id + '"]');
    if (!card) return;
    if (!PR.marginWide()) PR.openInline(card.closest(".blk"), true);
    card.classList.remove("new"); void card.offsetWidth; card.classList.add("new");
  };
})(window.PR);
