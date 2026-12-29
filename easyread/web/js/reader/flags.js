/* 頁面筆記的標籤：每一則筆記是一片從頁緣伸出來的小標籤，字直接寫在上面——不用點開就知道這裡記了什麼。
   為什麼這樣：讀者的筆記大多只有一兩句，以前卻要對準一顆小圓點點開才看得到；邊註欄看得到字，但會把頁面擠窄，所以被關掉了。
   標籤待在頁面外面本來就空著的那一塊（左右置中後兩邊的空白），不蓋到內容、也不動頁面大小。
   - 空白夠寬：標籤上是筆記的前三行；不夠寬（開著右側面板、放大了）：縮成貼在頁緣上的一小片色籤，滑過去才長出來。
   - 滑過標籤：展開全文、頁上那一段亮起來、一條線連過去；反過來滑過頁上的標記，它的標籤也亮。
   - 點標籤：就在那裡打開來寫（sticky.js）。拖標籤：在空白處上下＝換位置，拖到左邊空白＝換邊，拖到頁面上＝釘成一張便利貼（隨處放、拉大小），
     按便利貼上的「收成標籤」回到頁緣。
   - 滑鼠移到頁緣外面的空白：冒出「＋」，按下去就在那個高度寫一則，不用先選字。
   - 這一頁有「本頁筆記」（右側面板寫的）：頁角上面一片，寫著第一行，點了就地打開。
   - 文章優先：同樣的標籤貼在文章那張紙的右緣，對著它說的那一段。
   三種顯示（PR.setNoteView，PDF 底下的膠囊、Aa 裡都能換）：flags 標籤（預設）、cards 卡片欄（pvmargin.js 那一欄，頁面會讓窄一點）、dots 只留小圓點。
   筆記的位置都記在筆記自己的 ui 裡，跟著同步：my（標籤的高度）、side（"l"＝左邊）、pin＋x/y/w/h（釘在頁面上）。
   純函式（tests/test_flags.cjs）：PR.flagStack（疊放）、PR.flagFit（空白多寬就用哪一種）、PR.flagClip（標籤上放幾個字）。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  const GAP = 6, FULL_MIN = 104, FULL_MAX = 236, PEEK_W = 296;

  /* ---------- 純函式 ---------- */
  /* items：[{id, y, h}]（y 是想要的位置）→ {id: top}。照 y 排，擠到就往下讓；最後一片超出底線（limit）時，整串往上推回去 */
  PR.flagStack = function (items, limit, gap) {
    const g = gap == null ? GAP : gap, list = items.slice().sort((a, b) => a.y - b.y || (a.id < b.id ? -1 : 1)), out = {};
    let end = -Infinity;
    for (const it of list) { out[it.id] = Math.max(it.y, end + g, 0); end = out[it.id] + it.h; }
    let floor = limit;
    for (let i = list.length - 1; i >= 0 && limit > 0; i--) {
      const it = list[i];
      if (out[it.id] + it.h <= floor) break;
      out[it.id] = Math.max(0, floor - it.h);
      floor = out[it.id] - g;
    }
    // 整頁都塞滿、推到頂也放不下：只好照順序往下排（超出頁底總比疊在一起好）
    end = -Infinity;
    for (const it of list) { if (out[it.id] < end + g) out[it.id] = end + g; end = out[it.id] + it.h; }
    return out;
  };
  /* gutter：頁面旁邊空著幾像素 → { mode: "full"｜"mini", w } */
  PR.flagFit = (gutter) => (gutter >= FULL_MIN ? { mode: "full", w: Math.round(Math.min(FULL_MAX, gutter - 28)) } : { mode: "mini", w: 20 });
  /* 標籤上只要前面一小段：長的在句子、空白的地方斷；不把 $公式$、**粗體** 從中間切開 */
  PR.flagClip = function (md, max) {
    let s = String(md || "").replace(/\r/g, "").trim();
    const n = max || 220;
    if (s.length <= n) return s;
    const cut = s.slice(0, n), at = Math.max(cut.lastIndexOf("\n"), cut.lastIndexOf("。") + 1, cut.lastIndexOf("，") + 1, cut.lastIndexOf(" "));  // i18n-ok 標點
    s = cut.slice(0, at >= n * 0.45 ? at : n);
    if ((s.match(/\$/g) || []).length % 2) s = s.slice(0, s.lastIndexOf("$"));
    if ((s.match(/\*\*/g) || []).length % 2) s = s.slice(0, s.lastIndexOf("**"));
    return s.trimEnd() + "…";
  };
  if (typeof document === "undefined" || !document.body || !PR.$ || !PR.$(".pv-scroll")) return;

  /* ---------- 狀態 ---------- */
  const note = (id) => ((S.reader || {}).notes || {})[id];
  const live = (id) => { const n = note(id); return n && !n.deleted ? n : null; };
  const nodes = () => (PR.pageNodes ? PR.pageNodes() : []);
  const scroller = PR.$(".pv-scroll"), paper = PR.$("#paper"), stage = PR.$("#stage");
  const inPdf = () => !!(PR.pdfMain && PR.pdfMain());
  const has = (n) => (n.kind !== "highlight" && !n.ink) || (n.body || "").trim() || PR.repliesTo(n.id).length > 0;  // 手繪沒寫字：圖就在頁面上，不用再一片空的標籤
  const isText = (n) => !!(n.ui && n.ui.form === "text");
  const isPin = (n) => !!(n.ui && n.ui.pin);
  PR.noteView = () => { const v = (PR.prefs || {}).noteView; return v === "cards" || v === "dots" ? v : "flags"; };
  PR.setNoteView = function (v) {
    if (PR.closeSticky) PR.closeSticky();
    PR.setPref("noteView", v, true);
    applyView();
    PR.renderPvMargin && PR.renderPvMargin();
    PR.renderMargin && PR.renderMargin();
    render();
    PR.toast(v === "cards" ? PR.t("筆記顯示為卡片") : v === "dots" ? PR.t("筆記僅顯示圓點") : PR.t("筆記顯示於頁緣"), null, 1600);
  };
  function applyView() {
    const v = PR.noteView();
    document.body.classList.toggle("nv-flags", v === "flags");
    document.body.classList.toggle("nv-dots", v === "dots");
    document.body.classList.toggle("no-margin", v !== "cards");
  }
  const yOf = (n) => (Array.isArray(n.region) ? n.region[1] : n.rects && n.rects[0] ? n.rects[0][1] : Array.isArray(n.at) ? n.at[1] : 0);
  /* 標記的尾巴（連線從這裡出去）：頁內座標 0–1 */
  const tailOf = (n) => (n.ui && Array.isArray(n.ui.box) ? [n.ui.box[2], (n.ui.box[1] + n.ui.box[3]) / 2] : Array.isArray(n.region) ? [n.region[2], (n.region[1] + n.region[3]) / 2] : n.rects && n.rects.length ? [n.rects[n.rects.length - 1][2], (n.rects[n.rects.length - 1][1] + n.rects[n.rects.length - 1][3]) / 2] : null);
  PR.pageNotesOn = (page) => PR.myNotes().filter((n) => n.side === "pdf" && n.page === page && (n.rects || n.region || n.at) && has(n) && !isText(n));

  /* ---------- 一片標籤 ---------- */
  function flagHtml(n) {
    const isQ = n.kind === "question", replies = PR.repliesTo(n.id), asking = PR.asking.has(n.id), text = PR.flagsFull && PR.flagsFull() ? String(n.body || "") : PR.flagClip(n.body, 260);
    const inner = text ? (/[$`*#|>[\]]|\n/.test(text) ? PR.mdBlocks(text) : "<p>" + PR.esc(text) + "</p>") : '<p class="q0">' + PR.esc((n.quote || PR.t("框選的區域")).slice(0, 80)) + "</p>";
    const state = isQ ? (asking ? '<i class="fl-s busy"></i>' : replies.length ? '<i class="fl-s">' + PR.icon("sparkle", "sm") + "</i>" : '<i class="fl-s wait"></i>') : "";
    return '<div class="fl ' + (isQ ? "q" : "c-" + (n.color || "yellow")) + '" data-note="' + PR.esc(n.id) + '" tabindex="-1">' + (PR.tagMark ? PR.tagMark(n) : "") + '<div class="fl-b">' + inner + "</div>" + state +
      '<div class="fl-x"><button data-fl="pin" title="' + PR.esc(PR.t("釘在頁面上")) + '">' + PR.icon("pin", "sm") + '</button><button data-fl="menu" title="' + PR.esc(PR.t("更多")) + '">' + PR.icon("more", "sm") + "</button></div></div>";
  }
  function sheetHtml(page, body) {  // 本頁筆記：頁角那一片
    const first = body.split("\n").map((l) => PR.plain(l.replace(/^#{1,6}\s+|^\s*[-*+]\s+(?:\[[ x]\]\s*)?|^\s*\d+[.)]\s+|^>\s?/gi, "")).trim()).filter(Boolean);
    return '<div class="fl pn" data-sheet="' + page + '" tabindex="-1"><div class="fl-b"><p><b>' + PR.esc((first[0] || "").slice(0, 60)) + "</b></p>" + (first[1] ? "<p>" + PR.esc(first.slice(1, 4).join("　").slice(0, 110)) + "</p>" : "") + '</div><i class="fl-s">' + PR.icon("notebook", "sm") + "</i></div>";
  }
  const pageBody = (page) => String((((S.reader || {}).page_notes || {})[page] || {}).body || "").trim();
  const sigOf = (n) => n.id + ":" + (n.updated || "") + ":" + PR.repliesTo(n.id).length + (PR.asking.has(n.id) ? "a" : "");

  /* ---------- 畫 ---------- */
  let fit = PR.flagFit(0), openId = null;
  const colOf = (host, side) => {
    const cls = "pv-flags" + (side === "l" ? " l" : "");
    let col = host.querySelector(":scope > ." + cls.replace(" ", ".") + (side === "l" ? "" : ":not(.l)"));
    if (!col) { col = PR.el("div", { class: cls }); host.append(col); }
    return col;
  };
  /* 空白有多寬：PDF 是頁面右緣到那一格右緣；文章是紙的右緣到畫面（或右側面板）的左緣 */
  function measure() {
    if (inPdf()) {
      const n = nodes()[0];
      if (!n) return 0;
      return (scroller.clientWidth - n.node.offsetWidth) / 2;
    }
    const r = paper.getBoundingClientRect(), side = document.body.classList.contains("side-open") ? (PR.$("#notespanel").offsetWidth || 0) : 0;
    return innerWidth - side - r.right - 8;
  }
  function draw(host, list, extra, H, wantY) {
    for (const side of ["r", "l"]) {
      const mine = list.filter((n) => ((n.ui || {}).side === "l" ? "l" : "r") === side && n.id !== openId);
      const old = host.querySelector(side === "l" ? ":scope > .pv-flags.l" : ":scope > .pv-flags:not(.l)");
      const sheet = side === "r" ? extra : "";
      if (!mine.length && !sheet) { if (old) old.remove(); continue; }
      const col = colOf(host, side), sig = mine.map(sigOf).join("|") + "#" + sheet;
      if (col._fw !== fit.w) { col._fw = fit.w; col.style.setProperty("--fw", fit.w + "px"); }  // 寫在這一欄上：寫在 html 上，整份文件的樣式都要重算一次
      if (col.dataset.sig !== sig) {
        col.dataset.sig = sig;
        col.innerHTML = sheet + mine.map(flagHtml).join("");
      }
      col.classList.toggle("mini", fit.mode === "mini");
      const left = fit.in && side === "r" ? -fit.in + "px" : ""; if (col.style.left !== left) col.style.left = left;
      jobs.push({ col, mine, H, wantY });
    }
  }
  let jobs = [];
  function settle() {  // 先全部量完（只排版一次），再一起擺位置
    const all = jobs.map((j) => ({ j, items: PR.$$(":scope > .fl", j.col).map((el) => ({ el, id: el.dataset.note || "sheet", h: el.offsetHeight, y: el.dataset.sheet ? 44 : j.wantY(note(el.dataset.note)) })) }));
    for (const { j, items } of all) {
      const top = PR.flagStack(items, j.H);
      for (const it of items) { const t = Math.round(top[it.id]) + "px"; if (it.el.style.top !== t) it.el.style.top = t; }
    }
    jobs = [];
  }
  function render() {
    applyView();
    if (!S.reader || !S.paper) return;
    const on = PR.noteView() === "flags", pdf = inPdf();
    if (!on || !pdf) PR.$$("#pageview .pv-flags").forEach((c) => c.remove());
    if (!on || pdf) PR.$$("#stage > .art-flags").forEach((c) => c.remove());
    if (!on) { pins(); return; }
    const room = measure();
    fit = PR.flagFit(room);
    fit.in = pdf || fit.mode !== "mini" ? 0 : Math.max(9, Math.ceil(fit.w - room - 6));  // 視窗很窄、紙貼到邊：小標籤往紙裡收，不要撐出左右捲動
    if (pdf) {
      const by = {};
      for (const n of PR.myNotes()) if (n.side === "pdf" && n.page && (n.rects || n.region || n.at) && has(n) && !isText(n) && !isPin(n)) (by[n.page] = by[n.page] || []).push(n);
      nodes().forEach(({ node }, i) => {
        const p = i + 1, H = node.offsetHeight || 1, b = pageBody(p);
        draw(node, by[p] || [], b && openId !== "page:" + p ? sheetHtml(p, b) : "", H, (n) => ((n.ui || {}).my != null ? n.ui.my : Math.max(0, yOf(n) - 0.004)) * H);
      });
    } else article();
    settle();
    pins();
    if (hot && !PR.$(".fl.hot")) light(null);  // 標籤換了位置、換了邊：舊的連線不能留在原地
    PR.emit("flags");
  }
  /* 文章優先：貼在紙的右緣，對著標記（或那一段）的高度 */
  function article() {
    let col = PR.$("#stage > .art-flags");
    if (!col) { col = PR.el("div", { class: "art-flags" }); stage.append(col); }
    const pr = paper.getBoundingClientRect(), sr = stage.getBoundingClientRect();
    Object.assign(col.style, { left: Math.round(pr.right - sr.left) + "px", top: Math.round(pr.top - sr.top) + "px", height: Math.round(pr.height) + "px" });
    const list = PR.myNotes().filter((n) => has(n) && !isText(n) && (n.side !== "pdf" || PR.blockById[n.anchor]) && document.getElementById("b-" + n.anchor));
    anchors = new Set(list.map((n) => "b-" + n.anchor));
    const at = new Map(list.map((n) => [n.id, artY(n, pr)]));
    draw(col, list.map((n) => (n.ui && n.ui.side ? Object.assign({}, n, { ui: {} }) : n)), "", pr.height, (n) => at.get(n.id) || 0);
  }
  function artY(n, pr) {
    const blk = document.getElementById("b-" + n.anchor), m = blk && !PR.unseen(blk) && PR.$$('mark[data-note="' + n.id + '"], [data-mirror="' + n.id + '"]', blk).find((x) => x.getClientRects().length);
    return blk ? (m || blk).getBoundingClientRect().top - pr.top - 3 : 0;
  }
  let raf = 0, anchors = new Set();
  const soon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; render(); }); };
  document.addEventListener("contentvisibilityautostatechange", (e) => { if (!e.skipped && anchors.has(e.target.id) && !inPdf()) soon(); }, true);  // 捲近了、內容排出來了：標籤重新對準畫線
  PR.renderFlags = render;
  PR.flagsSoon = soon;
  /* 便利貼打開著的那一則（或那一頁的本頁筆記）：標籤先收起來，不要同一則出現兩次 */
  PR.flagOpen = (id) => { openId = id || null; soon(); };

  /* ---------- 釘在頁面上的便利貼 ---------- */
  function pins() {
    const pdf = inPdf(), by = {};
    if (pdf) for (const n of PR.myNotes()) if (n.side === "pdf" && n.page && isPin(n) && !isText(n) && n.id !== openId && has(n)) (by[n.page] = by[n.page] || []).push(n);
    nodes().forEach(({ node }, i) => {
      const list = by[i + 1] || [], old = node.querySelector(":scope > .pv-pins");
      if (!list.length) { if (old) old.remove(); return; }
      const layer = old || PR.el("div", { class: "pv-pins" });
      if (!old) node.append(layer);
      const sig = list.map((n) => sigOf(n) + JSON.stringify(n.ui)).join("|");
      if (layer.dataset.sig === sig) return;
      layer.dataset.sig = sig;
      layer.innerHTML = list.map((n) => {
        const u = n.ui || {}, q = n.kind === "question", rep = q ? PR.repliesTo(n.id)[0] : null;
        return '<div class="pc ' + (q ? "q" : "c-" + (n.color || "yellow")) + (/^!\[[^\]]*\]\([^)\s]+\)$/.test(String(n.body || "").trim()) ? " pic" : "") + '" data-note="' + PR.esc(n.id) + '" style="left:' + ((u.x || 0) * 100).toFixed(2) + "%;top:" + ((u.y || 0) * 100).toFixed(2) + "%;width:" + Math.round(u.w || 230) + "px" + (u.h ? ";height:" + Math.round(u.h) + "px" : "") + '">' +
          '<div class="pc-x"><button data-fl="unpin" title="' + PR.esc(PR.t("收合為標籤")) + '">' + PR.icon("tag", "sm") + '</button><button data-fl="menu" title="' + PR.esc(PR.t("更多")) + '">' + PR.icon("more", "sm") + '</button></div><div class="pc-b">' +
          PR.mdBlocks(n.body || n.quote || "") + (rep ? '<div class="pc-a">' + PR.mdBlocks(rep.body) + "</div>" : "") + '</div><i class="pc-r"></i></div>';
      }).join("");
    });
  }

  /* ---------- 滑過：展開、連線、標記亮起來 ---------- */
  let hot = null, wire = null, peekT = 0;
  const flagEl = (id) => PR.$('.fl[data-note="' + id + '"]');
  function light(id, peek) {
    const now = id && flagEl(id);
    if (hot === id && (!now || now.classList.contains("hot"))) { if (peek && now) grow(now); return; }  // 標籤重畫過（換了位置）就重新亮一次
    if (hot) {
      PR.$$('.pv-mark[data-note="' + hot + '"], .pv-area[data-note="' + hot + '"], #paper mark[data-note="' + hot + '"]').forEach((m) => m.classList.remove("active"));
      PR.$$(".fl.hot, .fl.peek").forEach(shrink);
    }
    if (wire) { wire.remove(); wire = null; }
    hot = id;
    const n = id && live(id), el = n && flagEl(id);
    if (!n) return;
    PR.$$('.pv-mark[data-note="' + id + '"], .pv-area[data-note="' + id + '"], #paper mark[data-note="' + id + '"]').forEach((m) => m.classList.add("active"));
    if (!el) return;
    el.classList.add("hot");
    if (peek) grow(el);
    link(n, el);
  }
  function grow(el) {
    if (!el || el.classList.contains("peek")) return;
    const col = el.parentElement, page = col.parentElement, left = col.classList.contains("l");
    if (!el._full) {  // 展開看全文：標籤上平常只放前面一段，滑過去才換成整則（長的筆記不用每片都排好）
      const n = live(el.dataset.note);
      if (n && (n.body || "").length > 260) { el._short = el.querySelector(".fl-b").innerHTML; el.querySelector(".fl-b").innerHTML = PR.mdBlocks(n.body); el._full = true; }
    }
    // 多寬：整則本來就看得到的，一點都不動；空白放得下就待在空白裡（字往下長），不蓋到頁面
    const mini = fit.mode === "mini", room = mini ? 0 : fit.w, edge = mini ? measure() : Math.max(room, measure() - 22), b = el.querySelector(".fl-b");
    const whole = !mini && !el._full && b.scrollHeight <= b.clientHeight + 2, w = whole ? room : Math.max(room, edge >= 180 ? Math.min(edge, PEEK_W) : PEEK_W);
    el.style.width = w + "px";
    if (w > edge) el.style[left ? "right" : "left"] = Math.round(edge - w) + "px";  // 放不下的往頁面那邊長（貼齊那一格的邊）
    el.classList.add("peek");
    page.classList.add("flag-top");
    const r = el.getBoundingClientRect(), lim = (inPdf() ? scroller.getBoundingClientRect().bottom : innerHeight) - 10;
    if (r.bottom > lim) el.style.transform = "translateY(" + Math.round(Math.max(lim - r.bottom, 70 - r.top)) + "px)";
  }
  function shrink(el) {
    el.classList.remove("hot", "peek");
    el.style.width = el.style.left = el.style.right = el.style.transform = "";
    if (el._full) { el.querySelector(".fl-b").innerHTML = el._short; el._full = false; }
    const page = el.parentElement && el.parentElement.parentElement;
    if (page) page.classList.remove("flag-top");
  }
  function link(n, el) {
    if (!inPdf()) return;
    const node = (nodes()[n.page - 1] || {}).node, t = tailOf(n);
    if (!node || !t) return;
    const W = node.offsetWidth, H = node.offsetHeight, left = el.parentElement.classList.contains("l"), y = el.offsetTop + 15, x0 = t[0] * W + 3, y0 = t[1] * H, x1 = left ? -2 : W + 2, mid = left ? Math.min(-2, x1) : Math.max(x0 + 14, W - 26);
    wire = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    wire.setAttribute("class", "fl-wire " + (n.kind === "question" ? "q" : "c-" + (n.color || "yellow")));
    wire.innerHTML = left ? '<path d="M' + (n.rects ? n.rects[0][0] * W - 3 : n.region[0] * W) + " " + y0 + " H8 Q-2 " + y0 + " -2 " + y + '"/>'
      : '<path d="M' + x0.toFixed(1) + " " + y0.toFixed(1) + " H" + mid.toFixed(1) + " C" + (W - 6) + " " + y0.toFixed(1) + " " + (W - 10) + " " + y + " " + x1 + " " + y + '"/>';
    node.append(wire);
  }
  document.addEventListener("mouseover", (e) => {
    if (drag || !e.target.closest) return;
    const f = e.target.closest(".fl[data-note]");
    clearTimeout(peekT);
    if (f) { const id = f.dataset.note; peekT = setTimeout(() => { if (!drag) light(id, true); }, hot === id ? 0 : f.closest(".mini") ? 60 : 90); return; }
    if (hot && !e.target.closest(".fl, #ctxmenu")) peekT = setTimeout(() => light(null), 120);
  });
  // 滑過頁上的標記：它的標籤亮起來（不展開，展開會蓋住正在讀的）
  let lastMark = null;
  scroller.addEventListener("mousemove", PR.throttle(() => {
    const e = moveE;
    if (!e || e.buttons || drag || !inPdf() || PR.noteView() !== "flags" || (e.target.closest && e.target.closest(".fl, .pc, .pv-sticky"))) return;
    const id = PR.pdfNoteAt ? PR.pdfNoteAt(e) : null;
    if (id === lastMark) return;
    lastMark = id;
    if (id && live(id) && has(live(id))) { clearTimeout(peekT); light(id, false); } else if (!id && hot && !PR.$(".fl.peek")) light(null);
  }, 60));
  let moveE = null;
  document.addEventListener("mousemove", (e) => { moveE = e; }, true);

  /* ---------- 空白處的「＋」 ---------- */
  const add = PR.el("button", { class: "fl-add", title: PR.t("新增筆記") }, PR.icon("plus", "sm"));
  let addAt = null;
  const hideAdd = () => { if (addAt) { addAt = null; add.classList.remove("on"); } };
  scroller.addEventListener("mousemove", (e) => {
    if (e.buttons || drag || !inPdf() || PR.noteView() === "cards" || document.body.classList.contains("region-mode")) return hideAdd();
    if (e.target === add || add.contains(e.target)) return;
    if (e.target.closest(".fl, .pc, .pv-sticky, .pv-head, button")) return hideAdd();
    const page = e.target.closest(".pv-page"), list = nodes();
    let hit = null;
    if (!page) for (const { node } of list) {  // 不在任何一頁上：在哪一頁旁邊
      const r = node.getBoundingClientRect();
      if (e.clientY < r.top) break;
      if (e.clientY <= r.bottom && (e.clientX > r.right || e.clientX < r.left)) { hit = { node, r, left: e.clientX < r.left }; break; }
    }
    if (!hit) return hideAdd();
    const y = Math.max(12, Math.min(hit.r.height - 14, e.clientY - hit.r.top));
    if (add.parentNode !== hit.node) hit.node.append(add);
    add.classList.toggle("l", hit.left);
    add.style.top = Math.round(y - 13) + "px";
    add.classList.add("on");
    addAt = { page: +hit.node.dataset.n, y: y / hit.r.height, left: hit.left };
  }, { passive: true });
  scroller.addEventListener("mouseleave", hideAdd);
  scroller.addEventListener("scroll", hideAdd, { passive: true });
  /* 不選字也能寫：在第 page 頁、高度 y（0–1）開一則 */
  PR.freeNote = function (page, y, left) {
    const n = { side: "pdf", page, at: [left ? 0 : 1, +Math.max(0, Math.min(1, y)).toFixed(4)], kind: "note", color: PR.ls.get("easyread-note-color", "yellow") };
    if (left) n.ui = { side: "l" };
    const near = PR.blockAt && PR.blockAt(0.5, n.at[1], page);
    if (near) n.anchor = near;
    return PR.startNote(n);
  };
  /* N：在滑鼠指著的那個高度寫一則（滑鼠不在頁面附近就寫在畫面中間偏上） */
  PR.noteHere = function () {
    const list = nodes(), v = scroller.getBoundingClientRect(), y0 = moveE && moveE.clientY > v.top + 50 && moveE.clientY < v.bottom ? moveE.clientY : v.top + v.height * 0.35;
    for (const { node } of list) {
      const r = node.getBoundingClientRect();
      if (y0 <= r.bottom) return PR.freeNote(+node.dataset.n, (Math.max(y0, r.top + 4) - r.top) / r.height, false);
    }
  };
  add.addEventListener("click", (e) => { e.stopPropagation(); if (!addAt) return; const a = addAt; hideAdd(); PR.freeNote(a.page, a.y, a.left); });

  /* ---------- 點、拖 ---------- */
  let drag = null;
  const setUi = (n, patch, drop) => { const ui = Object.assign({}, n.ui, patch); (drop || []).forEach((k) => delete ui[k]); PR.saveNote(Object.assign({}, n, { ui }), { ui: true }); };
  PR.pinNote = function (id, at) {  // 釘到頁面上；at：{x, y}（頁內座標），不給就放在標記右下方
    const n = live(id);
    if (!n || !n.page) return;
    const t = tailOf(n) || [0.62, yOf(n)], u = n.ui || {};
    setUi(n, Object.assign({ pin: true, w: u.w || 230 }, at || (u.x != null ? { x: u.x, y: u.y } : { x: Math.min(0.7, t[0] + 0.02), y: Math.min(0.9, t[1] + 0.02) })));
    render();
  };
  PR.unpinNote = (id) => { const n = live(id); if (n) { setUi(n, {}, ["pin"]); render(); } };
  document.addEventListener("click", (e) => {
    if (!e.target.closest || Date.now() - (drag0 || 0) < 260) return;
    const el = e.target.closest(".fl, .pc");
    if (!el) return;
    if (e.target.closest("a[href], [data-nt-done]")) return;  // 待辦的方框自己處理（pagenote-plus.js）
    e.stopPropagation(); e.preventDefault();
    const b = e.target.closest("[data-fl]"), id = el.dataset.note;
    if (el.dataset.sheet) return PR.openPageSheet && PR.openPageSheet(+el.dataset.sheet);
    if (b && b.dataset.fl === "pin") { light(null); if (inPdf()) return PR.pinNote(id); return; }
    if (b && b.dataset.fl === "unpin") return PR.unpinNote(id);
    if (b && b.dataset.fl === "menu") return PR.noteMenu && PR.noteMenu(id, b);
    const top = el.getBoundingClientRect();
    light(null);
    PR.openSticky(id, { edit: (live(id) || {}).kind !== "question", from: top });
  }, true);
  document.addEventListener("contextmenu", (e) => {
    const el = e.target.closest && e.target.closest(".fl[data-note], .pc[data-note]");
    if (!el || !PR.noteMenu) return;
    e.preventDefault(); e.stopPropagation();
    PR.noteMenu(el.dataset.note, { x: e.clientX, y: e.clientY });
  }, true);
  let drag0 = 0;
  document.addEventListener("pointerdown", (e) => {
    const el = e.target.closest && e.target.closest(".fl[data-note], .pc[data-note]");
    if (!el || e.button !== 0 || !inPdf() || e.target.closest("button, a[href]")) return;
    const id = el.dataset.note, n = live(id), size = !!e.target.closest(".pc-r"), card = el.classList.contains("pc");
    if (!n || (card && !size && e.target.closest(".pc-b") && e.offsetX > e.target.clientWidth)) return;  // 按的是裡面的捲軸
    const x0 = e.clientX, y0 = e.clientY, r0 = el.getBoundingClientRect(), home = nodes()[n.page - 1].node;
    let ghost = null, spot = null;
    const start = () => {
      drag = { id };
      clearTimeout(peekT); light(null); hideAdd();
      document.body.classList.add("dragging-note");
      if (size) return;
      ghost = el.cloneNode(true);
      ghost.classList.remove("peek", "hot");
      ghost.classList.add("fl-ghost");
      Object.assign(ghost.style, { position: "fixed", left: r0.left + "px", top: r0.top + "px", width: Math.max(r0.width, card ? 0 : 150) + "px", height: card ? r0.height + "px" : "", right: "auto", transform: "" });
      document.body.append(ghost);
      el.style.visibility = "hidden";
    };
    const move = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!drag) { if (Math.abs(dx) + Math.abs(dy) < 5) return; start(); }
      if (size) { el.style.width = Math.max(130, r0.width + dx) + "px"; el.style.height = Math.max(44, r0.height + dy) + "px"; return; }
      ghost.style.left = r0.left + dx + "px"; ghost.style.top = r0.top + dy + "px";
      const h = home.getBoundingClientRect(), x = ev.clientX;
      spot = x > h.right - 6 ? "r" : x < h.left + 6 ? "l" : "page";
      ghost.classList.toggle("over", spot === "page");
      const sc = scroller.getBoundingClientRect();
      if (ev.clientY > sc.bottom - 30) scroller.scrollTop += 14; else if (ev.clientY < sc.top + 50) scroller.scrollTop -= 14;
    };
    const up = () => {
      window.removeEventListener("pointermove", move, true); window.removeEventListener("pointerup", up, true); window.removeEventListener("pointercancel", up, true);
      if (!drag) return;
      drag = null; drag0 = Date.now();
      document.body.classList.remove("dragging-note");
      const now = live(id), h = home.getBoundingClientRect(), W = h.width || 1, H = h.height || 1, f = (v) => +v.toFixed(4);
      if (now && size) setUi(now, { w: Math.round(el.offsetWidth), h: Math.round(el.offsetHeight) });
      else if (now && ghost) {
        const g = ghost.getBoundingClientRect();
        if (spot === "page") setUi(now, { pin: true, x: f((g.left - h.left) / W), y: f((g.top - h.top) / H), w: Math.round(card ? r0.width : (now.ui || {}).w || 230) });
        else if (spot) setUi(now, Object.assign({ my: f(Math.max(0, Math.min(0.985, (g.top - h.top) / H))) }, spot === "l" ? { side: "l" } : {}), ["pin"].concat(spot === "r" ? ["side"] : []));
      }
      if (ghost) ghost.remove();
      el.style.visibility = "";
      render();
    };
    window.addEventListener("pointermove", move, true); window.addEventListener("pointerup", up, true); window.addEventListener("pointercancel", up, true);
  });

  /* ---------- 什麼時候重畫 ---------- */
  const marks = PR.renderPdfMarks;
  PR.renderPdfMarks = function (only) { marks(only); soon(); };  // 筆記新增、改、刪都會重畫標記：標籤跟著
  ["pages-built", "remote", "rendered", "margin-rendered", "block-rendered", "ui-changed"].forEach((ev) => PR.on(ev, soon));
  if (window.ResizeObserver) {
    let w = 0;
    const ro = new ResizeObserver(() => { const now = Math.round(measure()) + ":" + (inPdf() ? (nodes()[0] || { node: {} }).node.offsetHeight : paper.offsetHeight); if (now !== w) { w = now; soon(); } });
    ro.observe(scroller); ro.observe(paper);
    PR.on("pages-built", (list) => { if (list && list[0]) ro.observe(list[0].node); });
  }
  document.addEventListener("load", (e) => { if (e.target && e.target.tagName === "IMG" && e.target.closest && e.target.closest(".pv-flags, .pv-pins, .art-flags")) soon(); }, true);
  applyView();
})(typeof window !== "undefined" ? window.PR : globalThis.PR);
