/* 右侧“问 AI”面板：边读边和模型实时对话，回答逐字流出来。
   - 多个对话：顶部点标题展开对话列表，可以新建、切换、改名、删除（存在论文目录的 chat.json）。
   - 模型：输入框左下角切换，名单在“设置 → 模型”里配（默认 Claude Opus 5.5 / Sonnet 5.5 / GPT）。
   - 上下文：默认带上你正在读的段落；可以引用多段——选中文字点“问 AI”、段落操作条的“问 AI”，
     或者把选中的文字直接拖进输入框，每段一个小标签，可以逐个去掉。
   - 你的划线、笔记、问题不会每次都带；问到“标红的”“划线”“我的笔记”时，后台才把对应颜色的标记找出来。
   - 圖片：直接貼上（Ctrl/⌘+V）、把圖片檔拖進來、或按迴紋針選檔；在 PDF 上框選的區域也是當圖片附上。圖片存在這份文件的 clips/。
   - 页边笔记里的问题在卡片裡就地回答（ask.js），「追問」才到這裡接著問。
   - 整份文件：每一問都帶全文地圖和問題相關的幾頁（chat.py / docmap.py）；「整份導讀」把整份文字給模型，按部分講主題、觀念、先備知識和數學。
   - 回答裡選一段字可以「問這句」（chat-aside.js，小視窗另外問）；每段回答可以「加入筆記」並分類（noteadd.js）。
   - 在文件上選了字，這一問就是在問那一句（「選取」標籤，chat-link.js）；面板可以拉成獨立視窗（同一個檔）。
   - 標題列的書本圖示：AI 讀過整份了沒、補充資料（chat-doc.js）。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  const panel = () => PR.$("#chatpanel");
  const st = { loaded: false, threads: [], cur: null, localSeq: 0, models: [], def: "", model: "", answerStyle: "standard", listOpen: false, menuOpen: false, usageOpen: false, limits: null, refs: [], auto: null, noAuto: false, streaming: null, draft: "" };
  const styleOf = (t) => t && t.answer_style === "ste100" ? "ste100" : "standard";
  Object.assign(st, { chatOptions: {}, effortOpen: false, catalog: null, images: [], uploading: 0, sel: null, scope: null, scopeOpen: false, scopePick: null });
  PR.chatState = () => st;  // 問的範圍（chat-scope.js）要讀寫這一份
  const clipUrl = (src) => "/p/" + PR.pid + "/" + src;
  const clipCls = (src) => (/\/c-/.test(src) ? " pdf" : "");  // 從 PDF 框選的（深色模式要跟著頁面反相）；貼進來的照片不動

  PR.canChat = () => PR.store.mode === "server";
  /* 在线演示 / 离线版：带着对话记录时可以看，不能问 */
  PR.chatView = () => PR.canChat() || !!(S.chat && (S.chat.threads || []).length);
  PR.chatOpen = () => PR.side === "chat";
  PR.toggleChat = function (force) {
    if (force !== false && PR.chatLink && PR.chatLink.forward("toggle")) return;  // 問 AI 在獨立視窗：把那個視窗叫到前面
    const open = force != null ? force : PR.side !== "chat";
    PR.openSide(open ? "chat" : null);
    if (open) {
      autoContext(); load().then(() => { render(); focusInput(); }); render();
      PR.chatDoc && PR.chatDoc.refresh();
      PR.chatLink && PR.chatLink.capture();  // 打開前就選著字：直接認得
    } else if (st.sel) { st.sel = null; PR.chatLink && PR.chatLink.cleared(); }
  };
  const focusInput = () => setTimeout(() => { const t = PR.$("#chatInput"); t && t.focus(); }, 300);
  /* 讀者點進輸入框、換了模型：先叫伺服器把模型行程拉起來（不連網、不花額度），按送出時少等一秒。一分鐘內同一個模型只叫一次 */
  const warmedAt = {};
  function warm() {
    const id = st.model || st.def;
    if (!id || !PR.canChat()) return;
    const key = id + (PR.web.on() ? "+web" : "");  // 上網的開關不一樣，備好的行程也不一樣（工具不同）
    if (warmedAt[key] && Date.now() - warmedAt[key] < 60000) return;
    warmedAt[key] = Date.now();
    PR.api("/api/p/" + PR.pid + "/chat/warm", { method: "POST", body: Object.assign({ model: id }, PR.web.body(st.models.find((m) => m.id === id))) }).catch(() => {});
  }
  document.addEventListener("focusin", (e) => { if (e.target.id === "chatInput") warm(); });

  /* 正在讀哪裡：指著的段落，或 PDF 正在看的那一頁 */
  function readingContext() {
    const id = (PR.currentBlock && PR.currentBlock()) || PR.readingBlock();
    if (PR.blockById[id]) return { anchor: id, quote: "" };
    if (PR.pdfMain && PR.pdfMain() && PR.pdfPage) return { anchor: "", quote: "", page: PR.pdfPage() };  // 沒翻譯的 PDF：帶上正在看的那一頁
    return null;
  }
  PR.chatAutoContext = readingContext;
  let remoteAuto = null;  // 獨立視窗：主視窗告訴這邊正在讀哪裡
  function autoContext() { st.auto = PR.chatOnly ? remoteAuto : readingContext(); }
  PR.chatSetAuto = function (auto) {
    remoteAuto = auto && (PR.blockById[auto.anchor] || auto.page) ? auto : null;
    if (st.streaming) return;
    autoContext();
    paintChips();
  };
  /* 在文件上選的那一句（chat-link.js 設）：這一問就是在問它 */
  PR.chatSel = {
    get: () => st.sel,
    set(sel) {
      const same = (a, b) => (!a && !b) || (a && b && a.anchor === b.anchor && a.quote === b.quote && (a.page || 0) === (b.page || 0));
      if (same(st.sel, sel)) return;
      st.sel = sel || null;
      paintChips();
      if (sel) warm();
    },
  };
  /* 引用：段落（anchor），或 PDF 上的一頁／一段原話（page，沒對到段落時） */
  function addRef(anchor, quote, page) {
    if (!PR.blockById[anchor]) { if (!page) return false; anchor = ""; }
    quote = (quote || "").trim();
    page = anchor ? undefined : page;
    const same = (r) => r.anchor === anchor && (r.page || 0) === (page || 0);
    if (st.refs.some((r) => same(r) && r.quote === quote)) return false;
    st.refs = st.refs.filter((r) => !(same(r) && !r.quote && quote)).concat({ anchor, quote, ...(page ? { page } : {}) });  // 同段先引整段、再选一句：换成那句
    return true;
  }
  /* 这次提问带哪几段：手动引用的；没有就用正在读的那段 */
  const sendRefs = () => (st.refs.length ? st.refs.slice() : st.sel ? [st.sel] : st.auto && !st.noAuto ? [st.auto] : []);

  /* 外部入口：段落操作条、选中文字（都是“加一段引用”），笔记卡片（直接问这一条） */
  PR.chatAsk = function (opts) {
    if (PR.chatLink && PR.chatLink.forward("ask", opts)) return;  // 問 AI 在獨立視窗：交給那邊
    if (PR.side !== "chat") { PR.openSide("chat"); autoContext(); }
    load().then(async () => {
      // 追問：接著那一問的對話（就地問答時建的），還在的話切過去
      if (opts.thread && !st.streaming && st.threads.some((t) => t.id === opts.thread)) { st.cur = opts.thread; st.answerStyle = styleOf(thread()); st.chatOptions = { ...(thread().chat_options || {}) }; st.scope = thread().scope || null; }
      if (opts.text) return send(opts.text, opts.note, [{ anchor: opts.anchor, quote: opts.quote || "", ...(opts.page && !PR.blockById[opts.anchor] ? { page: opts.page } : {}) }]);
      const added = addRef(opts.anchor, opts.quote, opts.page);
      if (opts.draft) st.draft = opts.draft;
      render(); focusInput();
      if (opts.region && opts.page) {  // 框選的區域：渲染成圖附上（跨頁的每一頁一張）
        for (const s of [{ page: opts.page, rect: opts.region }].concat(opts.spans || []).slice(0, 6)) {
          try { addImage((await PR.api("/api/p/" + PR.pid + "/clip", { method: "POST", body: { page: s.page, rect: s.rect } })).src); } catch (e) { PR.toast(PR.esc(e.message)); }
        }
      }
      if (added && st.refs.length > 1) PR.toast(PR.t("已引用 {n} 段", { n: st.refs.length }), null, 1000);
    });
  };

  /* 頁面牆挑了幾頁來問：一頁一個標籤（最多 12 頁，後台每頁都附原文） */
  PR.chatPages = function (list) {
    const want = (list || []).slice(0, 12);
    if (PR.chatLink && PR.chatLink.forward("pages", want)) return;
    if (PR.side !== "chat") { PR.openSide("chat"); autoContext(); }
    load().then(() => { st.refs = []; want.forEach((p) => addRef("", "", p)); render(); focusInput(); if ((list || []).length > want.length) PR.toast(PR.t("一次最多 {n} 頁，已附上前 {n} 頁", { n: want.length })); });
  };

  /* ---------- 圖片 ---------- */
  function addImage(src) {
    if (!src || st.images.includes(src)) return;
    if (st.images.length >= 6) return PR.toast(PR.t("一次最多附 6 張圖"));
    st.images.push(src);
    render(); focusInput();
  }
  async function upload(files) {
    const list = Array.from(files || []).filter((f) => f && /^image\//.test(f.type));
    if (!list.length) return false;
    st.uploading += list.length;
    render();
    for (const f of list) {
      try {
        const r = await fetch("/api/p/" + PR.pid + "/clip", { method: "POST", headers: { "Content-Type": f.type || "image/png", "X-Token": PR.token || "" }, body: f });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || "HTTP " + r.status);
        st.uploading--;
        addImage(d.src);
      } catch (e) { st.uploading--; render(); PR.toast(PR.t("無法附加圖片：{msg}", { msg: PR.esc(e.message) })); }
    }
    return true;
  }

  /* 等第一個字的時候：三個點旁邊寫已經等了幾秒、現在卡在哪（重新連線、模型太擠自動再問、開始思考）。
     以前只有三個點，等上二三十秒看不出是在排隊還是壞了。key：面板是 "chat"，卡片上的提問是那則筆記的 id（ask.js）。
     每秒只改那幾個字，不重畫。 */
  PR.waitStatus = (function () {
    const waits = {};
    let timer = null;
    const text = (w) => {
      const n = Math.round((Date.now() - w.t0) / 1000), s = w.status || {};
      if (s.kind === "reconnect") return PR.t("連線斷了，重新連線中… {n} 秒", { n });
      if (s.kind === "busy") return PR.t("模型太擠，自動再問（第 {a}／{b} 次）… {n} 秒", { a: s.attempt || 1, b: s.of || 1, n });
      const web = PR.webStatusText(s);
      if (web) return web + " · " + PR.t("{n} 秒", { n });
      if (n < 4) return "";
      return s.kind === "thinking" ? PR.t("思考中… {n} 秒", { n }) : PR.t("已等 {n} 秒", { n });
    };
    const paint = () => {
      if (document.querySelectorAll) for (const key of Object.keys(waits)) document.querySelectorAll('.wait-status[data-wait="' + key + '"]').forEach((el) => { const t = text(waits[key]); if (el.textContent !== t) el.textContent = t; });
      if (!Object.keys(waits).length && timer) { clearInterval(timer); timer = null; }
    };
    return {
      start(key) { waits[key] = { t0: Date.now(), status: null }; if (!timer && typeof setInterval === "function") timer = setInterval(paint, 1000); },
      set(key, status) { if (waits[key]) { waits[key].status = status; paint(); } },
      stop(key) { delete waits[key]; },
      html(key) { return '<span class="wait-status" data-wait="' + PR.esc(key) + '">' + (waits[key] ? PR.esc(text(waits[key])) : "") + "</span>"; },
    };
  })();
  /* 不會逐字串流的引擎（Codex）：等的時候說一聲，不然看起來像當掉 */
  PR.waitHint = function (id) {
    const m = st.models.find((x) => x.id === (id || st.model));
    if (!m || m.engine === "claude" || m.engine === "openai") return "";
    return '<span class="wait-hint">' + PR.t("{model} 完成後一次顯示，約 10–30 秒", { model: PR.esc(m.label || m.name) }) + "</span>";
  };
  /* 現在用哪個模型：問 AI 面板、便利貼裡的提問、筆記卡片共用一個（ask.js、margin.js 用） */
  PR.chatModel = {
    load: () => load(),
    id: () => st.model || st.def || "",
    list: () => st.models,  // 講稿的設定畫面要列出來選
    label: () => (st.models.length ? modelOf(st.model).label || "" : ""),
    web: () => PR.web.body(st.models.length ? modelOf(st.model || st.def) : null),  // 這一問帶不帶「可以上網查」
    set(id) {
      if (st.streaming || !st.models.some((m) => m.id === id)) return;
      st.model = id; st.chatOptions = {};
      PR.ls && PR.ls.set("easyread-chat-model", id);
      warm();
      if (PR.chatOpen()) render();
      PR.emit && PR.emit("chat-model");
    },
    menu(at) {
      load().then(() => PR.menu(at, st.models.map((m) => ({ label: m.label, checked: m.id === st.model, disabled: m.ready === false, fn: () => PR.chatModel.set(m.id) }))
        .concat(["-", { label: PR.t("管理模型…"), icon: "gear", fn: () => PR.openSettings("chat") }])));
    },
  };
  PR.chatCurrent = () => st.cur;
  /* 下次讀對話清單時切到這個對話（獨立視窗接著側邊正在看的那個；收回時側邊接著獨立視窗的） */
  let wantThread = typeof location !== "undefined" && /[?&]chat=1(&|$)/.test(location.search) ? new URLSearchParams(location.search).get("thread") : null;  // 這時 chat-link.js 還沒載入，PR.chatOnly 還沒設
  PR.chatUse = function (id) { wantThread = id || null; st.loaded = false; };
  /* 就地問答建了新對話：下次打開面板時重新讀清單 */
  PR.chatReload = function () { if (st.streaming) return; st.loaded = false; if (PR.chatOpen()) load().then(render); };

  async function load(force, modelsOnly) {
    if (st.loaded && !force) return;
    if (!PR.canChat()) {
      st.threads = (S.chat && S.chat.threads) || []; st.cur = st.cur || (st.threads[0] || {}).id || null; st.loaded = true;
      st.answerStyle = styleOf(thread());
      return;
    }
    try {
      const d = await PR.api("/api/p/" + PR.pid + "/chat");
      // 设置变更只刷新模型，不能覆盖尚未发送的模式或正在流式回答的对话。
      if (!modelsOnly) st.threads = d.threads || [];
      st.models = d.models || []; st.def = d.default; st.limits = d.limits || null;
      if (!st.catalog) PR.api("/api/engines").then((d) => { st.catalog = d.models || {}; }).catch(() => {});  // 只給思考強度的選單用，不等它
      const last = PR.ls ? PR.ls.get("easyread-chat-model", "") : "";  // 上次手動換過的模型
      if (!st.model && last && st.models.some((m) => m.id === last && m.ready !== false)) st.model = last;
      if (!st.model || !st.models.some((m) => m.id === st.model)) st.model = st.def;
      if (!modelsOnly) {
        if (wantThread) { if (st.threads.some((t) => t.id === wantThread)) st.cur = wantThread; wantThread = null; }
        if (st.cur && !st.threads.some((t) => t.id === st.cur)) st.cur = null;
        if (st.cur) { st.answerStyle = styleOf(thread()); st.chatOptions = { ...(thread().chat_options || {}) }; st.scope = thread().scope || null; }  // 問的範圍跟著對話（拉成獨立視窗、接回來時）
      }
      st.loaded = true;
    } catch (e) { PR.toast(PR.t("读不到对话记录：{msg}", { msg: PR.esc(e.message) })); }
  }
  PR.on("settings-saved", () => { if (st.loaded) load(true, true).then(render); });

  const thread = () => st.threads.find((t) => t.id === st.cur) || null;
  const modelOf = (id) => st.models.find((m) => m.id === id) || st.models[0] || { label: PR.t("模型") };

  function plainTex(t) {
    return (t || "").replace(/\$\$?([^$]*)\$\$?/g, (m, x) => x.replace(/\\([a-zA-Z]+)\s*/g, (y, name) => ({ mu: "μ", sigma: "σ", epsilon: "ε", alpha: "α", beta: "β", theta: "θ", pi: "π", sum: "Σ", mid: "|", succ: "≻", log: "log ", exp: "exp " })[name] || "").replace(/[{}\\^_]/g, ""));
  }
  function ctxLabel(c) {
    if (!c) return "";
    if (!PR.blockById[c.anchor]) {
      if (!c.page) return "";
      const q = plainTex(c.quote || "").replace(/\*\*|\x60/g, "");  // \x60 是反引號；寫成字面會把 i18n 檢查的掃描器弄糊塗
      return PR.t("PDF 第 {page} 页", { page: c.page }) + (q ? " · " + PR.t("「{q}」", { q: q.slice(0, 18) + (q.length > 18 ? "…" : "") }) : "");
    }
    const b = PR.blockById[c.anchor];
    if (b.type === "math" && !c.quote) return (PR.sectionOf ? PR.sectionOf(c.anchor) + " · " : "") + (b.tag ? PR.t("公式 ({tag})", { tag: b.tag }) : PR.t("一个公式"));
    const text = plainTex(c.quote || PR.textFor(PR.blockKeys(b)[0] || b.id) || b.caption_zh || b.tex || "").replace(/\*\*|`/g, "");  // 先去公式记号再去粗体，不然 $ 已被 PR.plain 去掉、TeX 原样露出来
    const sec = PR.sectionOf ? PR.sectionOf(c.anchor) : "";
    return (sec ? sec + " · " : "") + PR.t("「{q}」", { q: text.slice(0, 18) + (text.length > 18 ? "…" : "") });
  }
  function refChip(r, i, auto) {
    const label = ctxLabel(r);
    const tip = (auto ? PR.t("会带上你正在读的这段：") : PR.t("引用：")) + label + "\n" + PR.t("可拖入選取文字，或使用段落的「問 AI」加入多個段落");
    return '<span class="chip-ctx' + (auto ? " auto" : "") + '" title="' + PR.esc(tip) + '">' + PR.icon(auto ? "book" : "link", "sm") + "<span>" + PR.esc(label) +
      '</span><button data-c="' + (auto ? "noauto" : "unref") + '" data-i="' + i + '" title="' + PR.t("不带这段") + '">×</button></span>';
  }
  /* 輸入框上面的標籤：手動引用的幾段；沒有就是選取的那一句；再沒有就是正在讀的地方 */
  function selChip(r) {
    const label = ctxLabel(r) || PR.t("「{q}」", { q: r.quote.slice(0, 18) + (r.quote.length > 18 ? "…" : "") });
    return '<span class="chip-ctx sel" title="' + PR.esc(PR.t("這一問在問你選的這一句：") + "\n" + r.quote.slice(0, 300)) + '">' + PR.icon("cursor", "sm") + "<span>" + PR.t("選取") + " · " + PR.esc(label) +
      '</span><button data-c="unsel" title="' + PR.t("不問這一句") + '">×</button></span>';
  }
  function chipsHtml() {
    return (PR.chatScope ? PR.chatScope.chip(st) : "") + (st.refs.length ? st.refs.map((r, i) => refChip(r, i)).join("") : st.sel ? selChip(st.sel) : st.auto && !st.noAuto ? refChip(st.auto, 0, true) : "");
  }
  /* 只換標籤那一排：選字、捲動時不重畫整個面板（輸入框的游標和正在打的字不能動） */
  function paintChips() {
    const box = PR.$("#chatpanel .ch-compose > .ch-chips");
    if (box) box.innerHTML = chipsHtml();
  }
  function markCounts() {
    const out = {};
    PR.myNotes().forEach((n) => { if (n.quote) out[n.color || "yellow"] = (out[n.color || "yellow"] || 0) + 1; });
    return out;
  }
  const colorName = (c) => (PR.HL_COLORS.find(([k]) => k === c) || [c, c])[1];
  const when = (iso) => (iso ? PR.shortTime(iso) : "");

  /* ---------- 書籤：在一則回答上做記號，聊到後面（或換到別的對話）可以從標題列的書籤跳回來 ---------- */
  function marks() {  // 這份文件裡所有有書籤的回答：[{ t（對話）, m（回答）, q（它前面那個問題） }]，照對話最近用過的、對話裡的順序
    const out = [];
    for (const t of st.threads) (t.messages || []).forEach((m, i, all) => { if (m.mark && m.role === "assistant") out.push({ t, m, q: i > 0 && all[i - 1].role === "user" ? all[i - 1] : null }); });
    return out;
  }
  function openThread(tid) {
    st.cur = tid; st.listOpen = false;
    const t = thread();
    if (t && t.model && st.models.some((m) => m.id === t.model)) st.model = t.model;
    st.answerStyle = styleOf(t);
    st.chatOptions = { ...((t && t.chat_options) || {}) }; st.effortOpen = false;
    st.scope = (t && t.scope) || null; st.scopeOpen = false; st.scopePick = null;
    render();
  }
  function jumpTo(tid, mid) {
    if (st.cur !== tid) { if (st.streaming) return PR.toast(PR.t("请先停止当前回答")); openThread(tid); }
    const el = PR.$('#chatpanel .cm.ai[data-id="' + CSS.escape(mid) + '"]');
    if (!el) return;
    const q = el.previousElementSibling && el.previousElementSibling.classList.contains("user") ? el.previousElementSibling : el;  // 從問題那裡開始看
    q.scrollIntoView({ block: "start", behavior: "smooth" });
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
    setTimeout(() => el.classList.remove("flash"), 1600);
  }
  function marksMenu(at) {
    const groups = new Map();
    for (const x of marks()) { if (!groups.has(x.t.id)) groups.set(x.t.id, []); groups.get(x.t.id).push(x); }
    const snip = (s) => { s = PR.plain(String(s || "")).replace(/\s+/g, " ").trim(); return s.length > 36 ? s.slice(0, 35) + "…" : s; };
    const items = [];
    for (const [tid, xs] of groups) {
      if (items.length) items.push("-");
      items.push({ label: PR.plain(xs[0].t.title || PR.t("新对话")), icon: "chats", disabled: true });
      for (const x of xs) items.push({ label: snip(x.q ? x.q.content : x.m.content) || PR.t("（回答）"), icon: "markon", fn: () => jumpTo(tid, x.m.id) });
    }
    PR.menu(at, items);
  }
  async function toggleMark(m, on) {
    try {
      const r = await PR.api("/api/p/" + PR.pid + "/chat/mark", { method: "POST", body: { thread: st.cur, id: m.id, on } });
      st.threads = r.threads || st.threads;
      render();
      if (on) PR.toast(PR.t("加了書籤：上面的書籤可以跳回這一則"), null, 2500);
    } catch (err) { PR.toast(PR.t("加入失敗：{msg}", { msg: PR.esc(err.message) })); }
  }
  PR.chatMarks = { list: marks, jump: jumpTo };

  /* ---------- 画面 ---------- */
  function headHtml() {
    const t = thread();
    return '<div class="ch-head"><button class="ch-title" data-c="list" title="' + PR.t("全部对话") + '">' + PR.icon("menu", "sm") + "<span>" + PR.md(t ? t.title : PR.t("新对话"), { cite: false, xref: false }) + "</span>" + PR.icon("chevron", "sm") + "</button>" +
      '<span class="grow"></span>' + (marks().length ? '<button class="btn icon" data-c="marks" title="' + PR.t("前往書籤") + '">' + PR.icon("mark", "sm") + "</button>" : "") +
      (PR.canChat() && PR.chatDoc ? PR.chatDoc.button() : "") +
      (PR.canChat() ? '<button class="btn icon" data-c="overview" title="' + PR.t("整份導讀：各部分主題、重要觀念、先備知識與數學") + '"' + (st.streaming ? " disabled" : "") + ">" + PR.icon("list", "sm") + "</button>" : "") +
      (PR.chatPlus && PR.canChat() && t && (t.messages || []).length ? '<button class="btn icon" data-c="chat-more" title="' + PR.t("更多") + '">' + PR.icon("more", "sm") + "</button>" : "") +
      '<button class="btn icon" data-c="new" title="' + PR.t("新对话") + '">' + PR.icon("plus", "sm") + "</button>" +
      (PR.chatOnly ? '<button class="btn icon" data-c="dock" title="' + PR.t("收回主視窗的側邊") + '">' + PR.icon("dock", "sm") + "</button>"
        : (PR.canChat() && typeof BroadcastChannel !== "undefined" ? '<button class="btn icon" data-c="popout" title="' + PR.t("拉成獨立視窗") + '">' + PR.icon("popout", "sm") + "</button>" : "") +
          '<button class="btn icon" data-c="close" title="' + PR.t("关闭") + '">' + PR.icon("x", "sm") + "</button>") + "</div>" +
      (st.listOpen ? listHtml() : "");
  }
  function listHtml() {
    const rows = st.threads.map((t) => '<div class="ch-thread' + (t.id === st.cur ? " on" : "") + (t.aside ? " sub" : "") + '" data-t="' + PR.esc(t.id) + '"><div class="tt">' + (t.scope && PR.chatScope ? '<span class="tt-scope" title="' + PR.esc(PR.chatScope.label(t.scope)) + '">' + PR.icon(PR.chatScope.icon(t.scope), "sm") + "</span>" : "") + PR.md(t.title, { cite: false, xref: false }) + "</div>" +
      '<div class="tm">' + PR.t("{n} 问", { n: Math.round((t.messages || []).length / 2) }) + " · " + PR.esc(when(t.updated)) + "</div>" +
      '<button class="tx" data-c="rename" title="' + (st.streaming ? PR.t("请先停止当前回答") : PR.t("改名")) + '"' + (st.streaming ? ' disabled' : '') + '>' + PR.icon("edit", "sm") + '</button><button class="tx" data-c="del" title="' + (st.streaming ? PR.t("请先停止当前回答") : PR.t("删除")) + '"' + (st.streaming ? ' disabled' : '') + '>' + PR.icon("trash", "sm") + "</button></div>").join("");
    // 對話多了（超過六串）：最上面一格搜尋，打字就只留標題對得上的（不重畫，只藏起來）
    const find = st.threads.length > 6 ? '<label class="ch-find">' + PR.icon("search", "sm") + '<input type="search" data-c="find" placeholder="' + PR.t("搜尋對話") + '" autocomplete="off"></label>' : "";
    return '<div class="ch-list"><button class="ch-thread newt" data-c="new">' + PR.icon("plus", "sm") + PR.t("新对话") + "</button>" + find + (rows || '<div class="ch-none">' + PR.art("chat", "sm") + "<p>" + PR.t("沒有對話。") + "</p></div>") + "</div>";
  }
  function msgHtml(m, i) {
    if (m.role === "user") {
      return '<div class="cm user" data-i="' + i + '">' + (PR.chatPlus && PR.canChat() && !st.streaming ? PR.chatPlus.userActs(m, i) : "") + (m.images && m.images.length ? '<div class="cm-imgs">' + m.images.map((src) => '<a href="' + PR.esc(clipUrl(src)) + '" target="_blank" rel="noopener"><img class="' + clipCls(src).trim() + '" src="' + PR.esc(clipUrl(src)) + '" alt=""></a>').join("") + "</div>" : "") +
        '<div class="bubble">' + PR.md(m.content, { cite: false, xref: false }) + "</div>" +
        (m.scope && PR.chatScope ? '<span class="cm-scope">' + PR.icon(PR.chatScope.icon(m.scope), "sm") + "<span>" + PR.esc(PR.chatScope.label(m.scope)) + "</span></span>" : "") +
        ((m.refs && m.refs.length ? m.refs : m.anchor || m.page ? [m] : []).filter((r) => PR.blockById[r.anchor] || r.page)
          .map((r) => '<button class="cm-ctx" data-c="go" data-anchor="' + PR.esc(PR.blockById[r.anchor] ? r.anchor : "") + '" data-page="' + (r.page || "") + '">' + PR.icon("link", "sm") + "<span>" + PR.esc(ctxLabel(r)) + "</span></button>").join("")) + "</div>";
    }
    const live = st.streaming && st.streaming.msg === m;
    return '<div class="cm ai' + (m.error ? " err" : "") + (m.mark ? " marked" : "") + '" data-id="' + PR.esc(m.id || "") + '" data-beside><div class="who"><i class="orb' + (live ? " busy" : "") + '"></i>' + PR.esc(m.model || "AI") +
      (m.mark ? '<span class="cm-mark" title="' + PR.t("有書籤") + '">' + PR.icon("markon", "sm") + "</span>" : "") +
      (m.answer_style === "ste100" ? '<span class="cm-style" title="' + PR.t("简明回答") + '">' + PR.icon(PR.hasIcon && PR.hasIcon("brief") ? "brief" : "list", "sm") + "</span>" : "") + (live ? ' <span class="spin"></span>' : "") + "</div>" + (PR.chatPlus ? PR.chatPlus.tabs(m) : "") +
      '<div class="body">' + (m.error ? PR.esc(m.error) : m.content ? (!live && PR.chatPlus && PR.chatPlus.body(m)) || PR.mdBlocks(m.content, live ? { live: true } : null) : '<p class="thinking"><i class="orb busy"></i>' + (live ? PR.waitStatus.html("chat") : "") + (st.streaming && st.streaming.live ? "" : PR.waitHint(st.model)) + "</p>") + "</div>" +
      (live ? '<div class="web-live" hidden></div>' : "") + '<div class="src-slot">' + PR.sourcesHtml(m.sources, live ? { live: true } : null) + "</div>" +
      (!live && !m.error && PR.chatPlus ? PR.chatPlus.nexts(m, i) : "") +
      // 回答底下一排圖示：複製、加入筆記、放到頁邊（字在滑鼠提示裡）
      (!live && !m.error && m.id ? '<div class="acts"><button data-c="copy" title="' + PR.t("复制") + '" aria-label="' + PR.t("复制") + '">' + PR.icon("copy", "sm") + '</button><button data-c="tonote" title="' + PR.t("加入筆記") + '" aria-label="' + PR.t("加入筆記") + '">' + PR.icon("notebook", "sm") + "</button>" + (PR.canChat() ? '<button data-c="pin" title="' + PR.t("加入頁緣") + '" aria-label="' + PR.t("加入頁緣") + '">' + PR.icon(PR.hasIcon && PR.hasIcon("sticky") ? "sticky" : "note", "sm") + "</button>" : "") +
        (PR.chatPlus ? PR.chatPlus.acts(m) : "") +
        (thread() && !thread().local ? '<button data-c="mark" class="' + (m.mark ? "on" : "") + '" title="' + (m.mark ? PR.t("移除書籤") : PR.t("加書籤：聊到後面可以從上面的書籤跳回這一則")) + '" aria-label="' + PR.t("書籤") + '">' + PR.icon(m.mark ? "markon" : "markadd", "sm") + "</button>" : "") +
        (m.usage && m.usage.calls ? '<span class="cm-usage" title="' + PR.t("输入 {input}（缓存命中 {cached}），输出 {output}", { input: PR.fmtTokens(m.usage.input), cached: PR.fmtTokens(m.usage.cached), output: PR.fmtTokens(m.usage.output) }) + '">' + PR.fmtTokens(m.usage.input + m.usage.output) + " token</span>" : "") + "</div>" : "") + "</div>";
  }
  function emptyHtml() {
    if (st.scope && PR.chatScope) {  // 一起問好幾份：建議的問題換成跨文件的
      const lib = [PR.t("比較這幾份文件處理相同問題的方法。"), PR.t("整理共同結論與互相矛盾之處。"), PR.t("列出與目前文件最相關的文件並說明原因。"), PR.t("撰寫文獻回顧，逐句標註出處")];
      const IC = ["layers", "bulb", "link", "notebook"];
      return '<div class="ch-empty"><h3>' + PR.esc(PR.t("提問範圍：{what}", { what: PR.chatScope.label(st.scope) })) + "</h3>" +
        '<div class="chips">' + lib.map((q, i) => '<button data-c="suggest"><span class="ic">' + PR.icon(IC[i], "sm") + '</span><span class="tx">' + PR.esc(q) + "</span></button>").join("") + "</div></div>";
    }
    const counts = markCounts();
    const colors = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
    const sug = [[PR.t("淺顯說明"), PR.t("用淺顯的文字說明這段內容。"), "bulb"], [PR.t("公式說明"), PR.t("說明這個公式各項的意義與推導過程。"), "formula"], [PR.t("結論評估"), PR.t("評估這裡的結論與前提。"), "scope"]];
    if (colors.length) sug.unshift([PR.t("畫線關聯"), PR.t("整理{color}畫線內容之間的關聯。", { color: colorName(colors[0]) }), "highlighter"], [PR.t("全文主軸"), PR.t("依據我的畫線內容整理全文主軸"), "outline"]);
    const overview = PR.canChat() ? '<button data-c="overview" title="' + PR.esc(PR.t("課前預習：各部分主題、重要觀念、先備知識與數學")) + '"><span class="ic">' + PR.icon("guide", "sm") + '</span><span class="tx">' + PR.t("課前預習") + "</span></button>" +
      // 考我：AI 一題一題出、讀者答完批改（chat.py 的 MODES.quiz）
      '<button data-c="quiz" title="' + PR.esc(PR.t("測驗模式：逐題作答並批改")) + '"><span class="ic">' + PR.icon("todo", "sm") + '</span><span class="tx">' + PR.t("測驗模式") + "</span></button>" : "";
    return '<div class="ch-empty orbs"><i class="orb big"></i><div class="chips">' + overview + sug.map(([l, q, ic]) => '<button data-c="suggest" data-q="' + PR.esc(q) + '" title="' + PR.esc(q) + '"><span class="ic">' + PR.icon(ic, "sm") + '</span><span class="tx">' + l + "</span></button>").join("") + "</div></div>";
  }
  function composerHtml() {
    if (!PR.canChat()) {
      const repo = (S.demo && S.demo.repo) || "https://github.com/Edwardxlai/easyread";
      return '<div class="ch-compose ch-readonly"><b>' + PR.t("示範版本不支援提問") + "</b><span>" + PR.t("安裝後可使用 Claude、GPT 或免費模型提問，並引用多個段落。") + "</span>" +
        '<a class="btn sm accent" href="' + repo + '" target="_blank" rel="noopener">' + PR.t("去 GitHub 安装 ↗") + "</a></div>";
    }
    const m = modelOf(st.model);
    const chips = chipsHtml();
    const menu = st.menuOpen ? '<div class="ch-menu">' + st.models.map((x) => '<button data-c="model" data-m="' + PR.esc(x.id) + '" class="' + (x.id === st.model ? "on" : "") + '"' + (x.ready === false ? ' disabled title="' + PR.esc(x.hint) + '"' : "") + ">" +
      "<b>" + PR.esc(x.label) + (x.id === st.model ? '<span class="ch-model-check">✓</span>' : '') + "</b><small>" + PR.esc(x.ready === false ? x.hint : [x.source, x.id === st.def ? PR.t("默认") : ""].filter(Boolean).join(" · ")) + "</small></button>").join("") +
      PR.chatEffort.section(st, m) + PR.chatEffort.speedSection(st, m) + (PR.chatPlus ? PR.chatPlus.alsoRow(st) : "") + '<hr><button data-c="manage">' + PR.icon("gear", "sm") + PR.t("管理模型…") + "</button></div>" : "";
    // 简明回答（ASD-STE100 写作规则）：一个小开关放在模型旁边，不单独占一行
    const brief = st.answerStyle === "ste100";
    const style = '<button class="ch-pill' + (brief ? " on" : "") + '" data-c="style"' + (st.streaming ? " disabled" : "") + ' aria-pressed="' + brief + '" title="' +
      PR.esc(PR.t("簡明回答：以短句與條列呈現，保留數字與前提條件。會附上全文，用量較多。")) + '" aria-label="' + PR.t("简明回答") + '">' + PR.icon(PR.hasIcon && PR.hasIcon("brief") ? "brief" : "list", "sm") + "</button>";
    // 上網查資料：一顆地球（開著是強調色）；模型不能上網時是灰的、說明為什麼
    const webOk = PR.web.ok(m), webOn = webOk && PR.web.on();
    const web = '<button class="ch-web' + (webOn ? " on" : "") + '" data-c="web"' + (st.streaming || !webOk ? " disabled" : "") + ' aria-pressed="' + webOn + '" title="' +
      PR.esc(!webOk ? PR.t("這個模型不能上網查") : webOn ? PR.t("允許網路搜尋") : PR.t("不上網查")) + '">' + PR.icon("globe", "sm") + "</button>";
    const imgs = st.images.length || st.uploading ? '<div class="ch-imgs">' + st.images.map((src, i) => '<span class="ch-img"><img class="' + clipCls(src).trim() + '" src="' + PR.esc(clipUrl(src)) + '" alt=""><button data-c="unimg" data-i="' + i + '" title="' + PR.t("不附這張") + '">×</button></span>').join("") +
      (st.uploading ? '<span class="ch-img busy"><span class="spin"></span></span>' : "") + "</div>" : "";
    return '<div class="ch-compose">' + (PR.chatScope ? PR.chatScope.picker(st) : "") + '<div class="ch-chips">' + chips + "</div>" + imgs +
      '<div class="ch-slash" hidden></div><textarea id="chatInput" rows="1" placeholder="' + (PR.chatPlus ? PR.t("輸入問題…　/ 指令") : PR.t("輸入問題…")) + '">' + PR.esc(st.draft) + "</textarea>" +
      '<div class="ch-bar"><button class="ch-attach" data-c="attach" title="' + PR.t("附圖片（也可以直接貼上）") + '"' + (st.streaming ? " disabled" : "") + ">" + PR.icon("clip", "sm") + "</button>" + (PR.chatPlus ? '<button class="ch-attach" data-c="slash" title="' + PR.t("指令（/）") + '">' + PR.icon("l-zap", "sm") + "</button>" : "") + web +
      (PR.chatScope ? PR.chatScope.button(st) + PR.chatScope.menu(st) : "") +
      '<button class="ch-model" data-c="menu" title="' + PR.t("模型與思考強度") + '"' + (st.streaming ? ' disabled' : '') + '>' + PR.esc(m.label) + PR.chatEffort.suffix(st, m) + PR.icon("chevron", "sm") + "</button>" + style + menu +
      '<span class="grow"></span>' + PR.usageChip(st.limits, thread() && thread().messages, st.usageOpen) +
      (st.usageOpen ? PR.usagePop(st.limits, thread() && thread().messages) : "") + (st.streaming ? '<button class="ch-send stop" data-c="stop" title="' + PR.t("停止") + '">' + PR.icon("stop", "sm") + "</button>"
        : '<button class="ch-send" data-c="send" title="' + PR.t("发送（Enter）；换行用 Shift+Enter") + '">' + PR.icon("arrowUp", "sm") + "</button>") + "</div></div>";
  }
  /* 對話很長、往上捲去看前面時：輸入框上方出現一顆「↓」，點了回到最新的地方（寫到一半的回答也是） */
  function syncJump() {
    const el = panel(), box = PR.$("#chatList"), j = el && el.querySelector(".ch-jump");
    if (!box || !j) return;
    j.classList.toggle("on", box.scrollHeight - box.scrollTop - box.clientHeight > 240);
  }
  PR.chatRender = () => render();
  PR.chatCore = { send, thread, modelOf, load, focusInput };  // chat-plus.js 用
  function render() {
    const el = panel();
    if (!el) return;
    const ta = PR.$("#chatInput");
    if (ta) st.draft = ta.value;
    const t = thread();
    const msgs = t ? t.messages || [] : [];
    el.innerHTML = headHtml() + '<div class="ch-scroll" id="chatList">' + (msgs.length ? msgs.map(msgHtml).join("") : st.loaded ? emptyHtml() : '<p class="hint" style="padding:20px">' + PR.t("加载中…") + "</p>") + "</div>" + composerHtml();
    const box = PR.$("#chatList");
    if (box && box.insertAdjacentHTML) {
      box.insertAdjacentHTML("afterend", '<button class="ch-jump" data-c="jump" title="' + PR.t("回到最新") + '">' + PR.icon("arrowUp", "sm") + "</button>");
      if (box.addEventListener) box.addEventListener("scroll", syncJump, { passive: true });
    }
    // 剛送出的那一問、和接著要寫的回答：從底下浮上來（只有新加的這兩則；整串重畫時其他的不動）
    if (st.fresh && box.querySelectorAll) Array.from(box.querySelectorAll(":scope > .cm")).slice(-st.fresh).forEach((m) => m.classList.add("cm-new"));
    st.fresh = 0;
    box.scrollTop = box.scrollHeight;
    const input = PR.$("#chatInput");
    if (input) PR.autosize(input);
  }
  /* 串流時只重畫還沒寫完的那一段：前面已經成段（空行之後、不在程式碼圍欄或公式裡）的 HTML 封存起來不再碰，
     每個字進來只重新解析結尾那一段，KaTeX 和表格不用每次重算，長回答也不卡（「sealed prefix / live tail」的做法） */
  const live = { msg: null, at: 0, html: "" };
  function safeCut(text) {
    let fence = 0, math = 0, br = 0, cut = 0;
    for (const m of text.matchAll(/\x60\x60\x60|\$\$|\\\[|\\\]|\n[ \t]*\n/g)) {  // \x60 是反引號（寫成字面會干擾 i18n 檢查）
      const t = m[0];
      if (t.charCodeAt(0) === 96) fence ^= 1;
      else if (t === "$$") math ^= 1;
      else if (t === "\\[") br++;
      else if (t === "\\]") br = Math.max(0, br - 1);
      else if (!fence && !math && !br) cut = m.index + t.length;
    }
    return cut;
  }
  function renderLive() {
    const node = st.streaming && PR.$("#chatList .cm.ai:last-child .body");
    if (!node) return;
    const text = st.streaming.msg.content.replace(/\n*[ \t]*\x60{0,3}@@[\s\S]*$/, "").replace(/\n+@$/, "");  // 最後那行「接著可以問」（@@next）不是回答的內容，寫的時候就不露出來
    if (!text) { if (!node.querySelector(".thinking")) node.innerHTML = '<p class="thinking"><i class="orb busy"></i>' + PR.waitStatus.html("chat") + "</p>"; return; }
    if (live.msg !== st.streaming.msg || live.at > text.length) Object.assign(live, { msg: st.streaming.msg, at: 0, html: "" });
    let sealed = node.firstElementChild, tail = node.lastElementChild;
    if (!sealed || !sealed.classList.contains("md-sealed")) {
      node.innerHTML = '<div class="md-sealed"></div><div class="md-tail"></div>';
      sealed = node.firstElementChild; tail = node.lastElementChild;
      sealed.innerHTML = live.html;
    }
    const cut = safeCut(text);
    const cite = (x) => (st.streaming.msg.docs && PR.chatScope ? PR.chatScope.cite(x, st.streaming.msg.docs) : x);  // 問整個文獻庫：〔D3 p.5〕寫到就畫成連結
    if (cut > live.at) {
      const more = PR.mdBlocks(cite(text.slice(live.at, cut)), { live: true });
      live.html += more; live.at = cut;
      sealed.insertAdjacentHTML("beforeend", more);
    }
    tail.innerHTML = PR.mdBlocks(cite(text.slice(live.at)), { live: true });
    const box = PR.$("#chatList");
    if (box.scrollHeight - box.scrollTop - box.clientHeight < 160) box.scrollTop = box.scrollHeight;
  }
  const renderLiveSoon = PR.throttle(renderLive, 60);
  /* 寫到一半又去上網查：回答最後一行說在查什麼（下一段字來了就收掉） */
  function webLive(text) {
    const el = PR.$("#chatList .cm.ai:last-child .web-live");
    if (!el) return;
    el.hidden = !text;
    if (text) el.innerHTML = '<span class="spin"></span>' + PR.esc(text);
  }
  /* 查到的網頁：一個個加到回答底下（只加新的那一個，前面的不重畫、不再淡入一次） */
  function paintSources(msg) {
    const slot = st.streaming && st.streaming.msg === msg ? PR.$("#chatList .cm.ai:last-child .src-slot") : null;
    if (!slot) return;
    const box = slot.querySelector(".cm-sources"), last = msg.sources[msg.sources.length - 1];
    if (!box || !last || !PR.sourceChip) { slot.innerHTML = PR.sourcesHtml(msg.sources, { live: true }); return; }
    box.insertAdjacentHTML("beforeend", PR.sourceChip(last));
    const h = box.querySelector(".src-h");
    if (h) h.innerHTML = PR.icon("globe", "sm") + PR.t("參考了 {n} 個網頁", { n: msg.sources.length });
  }

  /* ---------- 发送 ---------- */
  async function send(text, noteId, only, opts) {
    text = (text || "").trim();
    opts = opts || {};
    if (!text || st.streaming || st.uploading) return;
    if (opts.mode === "overview") st.cur = null;  // 導讀自己開一個新對話
    const refs = opts.mode === "overview" ? [] : only || sendRefs();
    if (!only && st.sel) { st.sel = null; PR.chatLink && PR.chatLink.cleared(); }  // 這一句問出去了：選取收掉
    const images = only || opts.mode === "overview" ? [] : st.images.slice();
    const c = refs[0] || null;
    const answerStyle = st.answerStyle;
    const modelId = st.model;
    const chatOptions = { ...st.chatOptions };
    let t = thread();
    if (!t) { t = { id: null, title: text.slice(0, 22), messages: [], updated: PR.nowIso() }; st.threads.unshift(t); }
    t.answer_style = answerStyle;
    t.model = modelId;
    t.chat_options = chatOptions;
    const scope = opts.mode === "overview" ? null : st.scope;
    t.scope = scope || undefined;
    const user = { role: "user", content: text, ...(scope ? { scope } : {}), anchor: c ? c.anchor : null, page: (c && c.page) || null, quote: c ? c.quote : "", note: noteId || null, refs, answer_style: answerStyle, ...(images.length ? { images } : {}), ...(opts.mode ? { mode: opts.mode } : {}) };
    const msg = { role: "assistant", content: "", model: modelOf(modelId).label, answer_style: answerStyle };
    t.messages.push(user, msg);
    const ctrl = new AbortController();
    st.streaming = { ctrl, msg };
    if (PR.tabBusy) PR.tabBusy(true);
    PR.waitStatus.start("chat");
    st.draft = ""; st.listOpen = false; st.menuOpen = false; st.effortOpen = false; st.scopeOpen = false; st.scopePick = null;
    if (!only) st.images = [];
    if (PR.$("#chatInput")) PR.$("#chatInput").value = "";
    if (noteId) { PR.asking.add(noteId); PR.renderMargin(); }
    st.fresh = 2;
    render();
    if (st.also && !noteId && !opts.mode && PR.chatPlus) PR.chatPlus.also(t, user, msg, st.also);  // 兩個模型一起答
    try {
      const res = await fetch("/api/p/" + PR.pid + "/chat", {
        method: "POST", signal: ctrl.signal, headers: { "Content-Type": "application/json", "X-Token": PR.token || "" },
        body: JSON.stringify({ thread: t.local ? null : t.id, text, anchor: user.anchor, page: user.page, quote: user.quote, refs, note: noteId || null, model: modelId, answer_style: answerStyle, chat_options: chatOptions, scope: scope || null, suggest: !noteId, ...PR.web.body(modelOf(modelId)), ...(images.length ? { images } : {}), ...(opts.mode ? { mode: opts.mode } : {}) }),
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
          if (ev.thread && (!t.id || t.local)) { t.id = ev.thread; delete t.local; st.cur = ev.thread; }
          if (ev.model) msg.model = ev.model;
          if (ev.docs) msg.docs = ev.docs;  // 範圍裡的文件代號（〔D3 p.5〕→ 哪一份）
          if (ev.answer_style) msg.answer_style = t.answer_style = ev.answer_style;
          if (ev.stream === "live" && st.streaming) { st.streaming.live = true; renderLiveSoon(); }  // Codex 真的在逐字串流：不用提示「寫完才會一次顯示」
          if (ev.status) { PR.waitStatus.set("chat", ev.status); if (msg.content) webLive(PR.webStatusText(ev.status)); }  // 還沒出字：重新連線、太擠、思考、上網查；寫到一半又去查：最後一行說一聲
          if (ev.source) { (msg.sources = msg.sources || []).push(ev.source); paintSources(msg); }
          if (ev.sources) { msg.sources = ev.sources; const slot = PR.$("#chatList .cm.ai:last-child .src-slot"); if (slot && st.streaming && st.streaming.msg === msg) slot.innerHTML = PR.sourcesHtml(msg.sources); }  // 最後的清單：引用的照文中順序
          if (ev.t) { if (!msg.content) PR.waitStatus.stop("chat"); webLive(""); msg.content += ev.t; renderLiveSoon(); }
          if (ev.done) { if (ev.next) msg.next = ev.next; msg.id = ev.id; if (typeof ev.text === "string") msg.content = ev.text; if (ev.usage) msg.usage = ev.usage; if (ev.usage && ev.usage.limits) st.limits = { limits: ev.usage.limits, at: Date.now() / 1000 }; }
          if (ev.error) msg.error = ev.error;
        }
      }
    } catch (e) {
      if (e.name === "AbortError") {
        // 按了停止：伺服器沒機會把〔D3 p.5〕換成連結再送回來（存的那份它自己會換）——這裡先換，不然會被當成這一份的第 5 頁
        if (msg.docs && PR.chatScope) msg.content = PR.chatScope.cite(msg.content, msg.docs);
        msg.content += "\n\n" + PR.t("（已停止）");
      }
      else msg.error = PR.t("回答失敗：{msg}", { msg: e.message });
    }
    st.streaming = null;
    if (PR.tabBusy) PR.tabBusy(false);
    PR.waitStatus.stop("chat");
    // 首次提问在服务端分配 ID 前失败，也应能切到新对话或重试。
    if (!t.id) { t.id = "local-" + (++st.localSeq); t.local = true; st.cur = t.id; }
    t.updated = PR.nowIso();
    if (noteId) { PR.asking.delete(noteId); setTimeout(() => PR.poll && PR.poll(), 300); }
    if (!only) { st.refs = []; st.noAuto = false; autoContext(); }  // 问完清掉引用，回到“正在读”
    render();
    PR.chatDoc && PR.chatDoc.refresh();  // 第一問會在背景開始預讀：狀態跟著更新
    PR.chatLink && PR.chatLink.changed();
  }

  /* ---------- 事件 ---------- */
  document.addEventListener("click", async (e) => {
    if (!e.target.closest("#chatpanel")) return;
    const b = e.target.closest("[data-c]");
    if (e.target.closest("#chatDocPop")) return;  // 「AI 讀過的範圍」那一塊自己處理（chat-doc.js）
    if (!b) { if ((st.menuOpen && !e.target.closest(".ch-menu")) || (st.scopeOpen && !e.target.closest(".ch-menu")) || (st.usageOpen && !e.target.closest(".us-pop"))) { st.menuOpen = st.usageOpen = st.scopeOpen = false; render(); } return; }
    const c = b.dataset.c;
    if (PR.chatScope && !st.streaming && PR.chatScope.act(c, b, st)) return render();
    const row = b.closest(".ch-thread[data-t]");
    if (c === "close") return PR.toggleChat(false);
    if (c === "doc") return PR.chatDoc.toggle();
    if (c === "popout") return PR.chatPopout && PR.chatPopout();
    if (c === "dock") return PR.chatDock && PR.chatDock();
    if (c === "unsel") { st.sel = null; PR.chatLink && PR.chatLink.cleared(); return paintChips(); }
    if (c === "list") { st.listOpen = !st.listOpen; st.menuOpen = st.scopeOpen = false; st.scopePick = null; render(); if (st.listOpen) { const f = PR.$("#chatpanel .ch-find input"); if (f) f.focus(); } return; }
    if (c === "jump") { const box = PR.$("#chatList"); if (box) box.scrollTo({ top: box.scrollHeight, behavior: "smooth" }); return; }
    if (c === "marks") return marksMenu(b);
    if (c === "find") return;
    if (c === "new") { if (st.streaming) return; st.chatOptions = {}; st.effortOpen = false; st.cur = null; st.listOpen = false; st.scope = null; st.scopeOpen = false; st.scopePick = null; st.model = st.def; st.answerStyle = "standard"; st.refs = []; st.noAuto = false; autoContext(); render(); return focusInput(); }
    if (c === "web") {
      if (st.streaming) return;
      PR.web.set(!PR.web.on());
      render();
      warm();
      return;
    }
    if (c === "style") {
      if (st.streaming) return;
      st.answerStyle = st.answerStyle === "ste100" ? "standard" : "ste100";
      const t = thread();
      if (t) t.answer_style = st.answerStyle;
      return render();
    }
    if (c === "effort-level") { if (st.streaming) return; const m = modelOf(st.model); st.chatOptions.reasoning_effort = b.dataset.effort === PR.chatEffort.fallback(st, m) && !m.reasoning_effort ? "" : b.dataset.effort; return render(); }  // 菜单不关；点的就是默认档就不传，跟着 CLI
    if (c === "menu") { st.menuOpen = !st.menuOpen; st.listOpen = st.usageOpen = st.scopeOpen = false; st.scopePick = null; return render(); }  // 一次只開一個選單（範圍的選單也收）
    if (c === "usage") { st.usageOpen = !st.usageOpen; st.listOpen = st.menuOpen = st.scopeOpen = false; st.scopePick = null; return render(); }
    if (c === "speed") {  // Fast 開關：改的是設定裡那張模型卡片（選單不關）
      if (st.streaming) return;
      const m = modelOf(st.model), fast = b.dataset.fast === "1";
      if (fast === PR.chatEffort.isFast(st, m)) return;
      try { const d = await PR.api("/api/chat/model-option", { method: "POST", body: { id: m.id, service_tier: PR.chatEffort.tierFor(st, m, fast) } }); if (d && d.models) st.models = d.models; } catch (err) { PR.toast(PR.esc(err.message)); }
      return render();
    }
    if (c === "model") { if (st.streaming) return; st.menuOpen = false; return PR.chatModel.set(b.dataset.m); }
    if (c === "attach") {  // 選圖片檔
      const f = document.createElement("input");
      f.type = "file"; f.accept = "image/png,image/jpeg,image/gif,image/webp"; f.multiple = true;
      f.onchange = () => upload(f.files);
      return f.click();
    }
    if (c === "unimg") { st.images.splice(+b.dataset.i, 1); return render(); }
    if (c === "manage") { st.menuOpen = false; render(); return PR.openSettings("chat"); }
    if (c === "send") return send(PR.$("#chatInput").value);
    if (c === "stop" && st.streaming) return st.streaming.ctrl.abort();
    if (c === "suggest") return send(b.dataset.q || b.textContent);
    if (c === "quiz") { if (st.streaming) return; return send(PR.t("測驗模式：逐題作答並批改"), null, null, { mode: "quiz" }); }
    if (c === "overview") { if (st.streaming) return; return send(PR.t("整理各部分的主題、重要觀念、先備知識與數學。"), null, null, { mode: "overview" }); }
    if (c === "unref") { st.refs.splice(+b.dataset.i, 1); return render(); }
    if (c === "noauto") { st.noAuto = true; return render(); }
    if (c === "go") return PR.chatOnly ? PR.chatLink.go(b.dataset.anchor, +b.dataset.page) : b.dataset.anchor ? PR.jumpTo("b-" + b.dataset.anchor) : PR.openPage(+b.dataset.page);
    if ((c === "rename" || c === "del") && st.streaming) return PR.toast(PR.t("请先停止当前回答，再修改对话"));
    if (c === "rename" && row) {
      const t = st.threads.find((x) => x.id === row.dataset.t);
      if (!t) return;
      const title = await PR.promptText({ title: PR.t("对话改名"), value: t.title, ok: PR.t("改名"), at: row });
      if (title) { t.title = title; if (!t.local) await PR.api("/api/p/" + PR.pid + "/chat/rename", { method: "POST", body: { thread: t.id, title: t.title } }); render(); }
      return;
    }
    if (c === "del" && row) {
      const t = st.threads.find((x) => x.id === row.dataset.t);
      if (!t) return;
      if (!(await PR.confirm({ title: PR.t("刪除這個對話"), body: PR.t("「{title}」。頁緣的討論不受影響。", { title: t.title }), ok: PR.t("删除"), danger: true, at: row }))) return;
      if (!t.local) await PR.api("/api/p/" + PR.pid + "/chat/delete", { method: "POST", body: { thread: t.id } });
      st.threads = st.threads.filter((x) => x !== t);
      if (st.cur === t.id) { st.cur = null; st.answerStyle = "standard"; st.scope = null; st.scopeOpen = false; st.scopePick = null; }
      return render();
    }
    if (PR.chatPlus && PR.chatPlus.act(c, b)) return;
    const card = b.closest(".cm.ai");
    const m = card && thread() && thread().messages.find((x) => x.id === card.dataset.id);
    if (c === "copy" && m) navigator.clipboard.writeText(m.content).then(() => PR.toast(PR.t("已复制")));
    if (c === "mark" && m) return toggleMark(m, !m.mark);
    if (c === "tonote" && m) {
      const msgs = thread().messages, i = msgs.indexOf(m), q = i > 0 && msgs[i - 1].role === "user" ? msgs[i - 1] : null;
      PR.noteAddMenu(b, { title: q ? q.content : "", body: m.content, page: (q && q.page) || 0 });
    }
    if (c === "pin" && m) {
      try {
        await PR.api("/api/p/" + PR.pid + "/chat/pin", { method: "POST", body: { thread: st.cur, id: m.id } });
        PR.toast(PR.t("已加入頁緣")); setTimeout(() => PR.poll && PR.poll(), 200);
        PR.chatLink && PR.chatLink.changed();
      } catch (err) { PR.toast(PR.t("加入失敗：{msg}", { msg: PR.esc(err.message) })); }
    }
  });
  document.addEventListener("click", (e) => {  // 点对话列表里的一行：切过去
    const row = e.target.closest("#chatpanel .ch-thread[data-t]");
    if (!row || e.target.closest("[data-c]") || st.streaming) return;
    openThread(row.dataset.t);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && (st.effortOpen || st.menuOpen || st.scopeOpen || st.scopePick)) { st.effortOpen = st.menuOpen = st.scopeOpen = false; st.scopePick = null; render(); return; }
    if (e.target.id !== "chatInput") return;
    if (PR.chatPlus && PR.chatPlus.slashKey(e)) return;
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(e.target.value); }
    if (e.key === "Escape") e.target.blur();
  });
  document.addEventListener("input", (e) => {
    if (e.target.id === "chatInput") { PR.autosize(e.target); if (PR.chatPlus) PR.chatPlus.slash(e.target); }
    if (e.target.dataset && e.target.dataset.c === "find") {  // 找對話：只藏起來，不重畫（輸入框才不會失焦）
      const q = e.target.value.trim().toLowerCase();
      PR.$$("#chatpanel .ch-thread[data-t]").forEach((r) => { r.hidden = !!q && !r.textContent.toLowerCase().includes(q); });
    }
  });
  /* 貼上圖片（截圖、從別處複製的圖）：變成附圖，不是貼成一堆字 */
  document.addEventListener("paste", (e) => {
    if (!e.target || e.target.id !== "chatInput" || !PR.canChat()) return;
    const files = Array.from((e.clipboardData && e.clipboardData.items) || []).filter((it) => it.kind === "file" && /^image\//.test(it.type)).map((it) => it.getAsFile()).filter(Boolean);
    if (!files.length) return;
    e.preventDefault();
    const ta = PR.$("#chatInput");
    if (ta) st.draft = ta.value;
    upload(files);
  });
  /* 把正文里选中的文字拖进问 AI 面板：变成一段引用，而不是一堆粘进来的字 */
  let dragRef = null;
  document.addEventListener("dragstart", (e) => {
    const sel = window.getSelection();
    const node = sel && sel.rangeCount && sel.getRangeAt(0).startContainer;
    const el = node && (node.nodeType === 1 ? node : node.parentElement);
    const host = el && el.closest("#paper [id^='b-']");
    dragRef = host ? { anchor: host.id.slice(2), quote: sel.toString().trim().slice(0, 1000) } : null;
    if (!dragRef && el && el.closest("#pageview .pv-text") && PR.pdfSelection) {  // 從 PDF 上拖進來
      const s = PR.pdfSelection();
      if (s) dragRef = { anchor: s.anchor || "", quote: s.quote.slice(0, 1000), page: s.page };
    }
    if (dragRef && PR.chatOpen()) panel().classList.add("drop-ok");
  });
  document.addEventListener("dragend", () => { dragRef = null; panel().classList.remove("drop-ok", "drop-on"); });
  const hasFiles = (e) => !!(e.dataTransfer && Array.from(e.dataTransfer.types || []).includes("Files"));
  panel().addEventListener("dragover", (e) => { if (!dragRef && !(hasFiles(e) && PR.canChat())) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; panel().classList.add("drop-on"); });
  panel().addEventListener("dragleave", (e) => { if (!panel().contains(e.relatedTarget)) panel().classList.remove("drop-on"); });
  panel().addEventListener("drop", (e) => {
    if (!dragRef && hasFiles(e) && PR.canChat()) {  // 把圖片檔拖進來
      e.preventDefault();
      panel().classList.remove("drop-ok", "drop-on");
      const ta = PR.$("#chatInput");
      if (ta) st.draft = ta.value;
      upload(e.dataTransfer.files);
      return;
    }
    if (!dragRef) return;
    e.preventDefault();
    panel().classList.remove("drop-ok", "drop-on");
    const { anchor, quote, page } = dragRef;
    dragRef = null;
    addRef(anchor, quote, page);
    render(); focusInput();
  });
  /* 读到别处时，上下文跟着换成当前段（手动指定的不动）；PDF 優先時跟著 PDF 捲動 */
  const followReading = PR.debounce(() => {
    if (!PR.chatOpen() || st.streaming || PR.chatOnly) return;
    const before = st.auto && (st.auto.anchor || "p" + st.auto.page);
    autoContext();
    if ((st.auto && (st.auto.anchor || "p" + st.auto.page)) === before || st.refs.length || st.noAuto || st.sel) return;
    paintChips();
  }, 400);
  window.addEventListener("scroll", followReading, { passive: true });
  const pv = PR.$(".pv-scroll");
  if (pv) pv.addEventListener("scroll", followReading, { passive: true });
})(window.PR);
