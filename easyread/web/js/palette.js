/* 快速開啟（⌘K、⌘T；外殼才有）：打幾個字，跳到開著的分頁、任何一份文件或筆記，或做一件事；
   標題對不到的，還會到所有文件的內文、文件上自己寫的筆記、獨立筆記裡找（伺服器的 /api/search），結果直接開到那一頁、把那個詞標出來。
   - 左邊清單、右邊預覽：封面、讀到哪、筆記在哪幾頁、最近寫的；內文找到的直接看那一頁長什麼樣；換風格的看得到樣子。
   - 上面一排分類（Tab 換）：全部、文件、筆記、內文、動作。打 > 只找動作。
   - 目前開著的那一份的工具（放映、畫筆、心智圖…）也在這裡找得到；打頁碼（p12、第12頁）跳到那一頁；打算式（12*8+3、sqrt(2)）直接算。
   - 鍵盤叫出來的東西不做開合動畫：一天按上百次，動畫只會讓它變慢。↑↓ 選、Enter 開、⌘Enter 在旁邊並排開、Esc 關。
   - 清單的資料：開的時候跟伺服器要一次（文件、筆記各一份），上一次的先拿來用，不用等。
   PR.paletteRank／paletteMark／paletteCalc 是純函式（tests/test_palette.cjs）。 */
(function (PR) {
  "use strict";
  /* q 的每個詞都要出現在這一筆裡；分數：標題開頭 > 標題裡某個詞的開頭 > 標題中間 > 其他欄位（作者、分類…）。對不上回 -1 */
  PR.paletteRank = function (q, title, extra) {
    const terms = String(q || "").toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) return 0;
    const t = String(title || "").toLowerCase(), x = String(extra || "").toLowerCase();
    let score = 0;
    for (const term of terms) {
      const i = t.indexOf(term);
      if (i === 0) score += 100;
      else if (i > 0) score += /[\s\-_:：，、（(／/·]/.test(t[i - 1]) ? 70 : 50;
      else if (x.includes(term)) score += 15;
      else return -1;
    }
    return score - Math.min(20, t.length / 12);  // 一樣對得上的，標題短的在前
  };
  /* 標題裡對上的那幾段：[[起, 訖]…]，照順序、不重疊 */
  PR.paletteMark = function (q, title) {
    const t = String(title || "").toLowerCase(), hit = [];
    for (const term of String(q || "").toLowerCase().split(/\s+/).filter(Boolean)) { const i = t.indexOf(term); if (i >= 0) hit.push([i, i + term.length]); }
    hit.sort((a, b) => a[0] - b[0]);
    const out = [];
    for (const h of hit) { const last = out[out.length - 1]; if (last && h[0] <= last[1]) last[1] = Math.max(last[1], h[1]); else out.push(h); }
    return out;
  };
  /* 算式：四則、次方、括號、百分號、常用函式。看起來不像算式、或算不出來回 null（自己解析，不用 eval） */
  PR.paletteCalc = function (src) {
    const s = String(src || "").toLowerCase().replace(/[×✕]/g, "*").replace(/÷/g, "/").replace(/−/g, "-").replace(/（/g, "(").replace(/）/g, ")").replace(/,(?=\d{3}(\D|$))/g, "").replace(/=\s*$/, "").replace(/\s+/g, "");
    if (!/\d|pi|\be\b/.test(s) || !/[+\-*/^%(]/.test(s.slice(1)) || /[^\d.+\-*/^%(),a-z]/.test(s)) return null;
    const F = { sqrt: Math.sqrt, ln: Math.log, log: Math.log10, log2: Math.log2, exp: Math.exp, sin: Math.sin, cos: Math.cos, tan: Math.tan, abs: Math.abs, round: Math.round, floor: Math.floor, ceil: Math.ceil, max: Math.max, min: Math.min };
    let i = 0;
    const bad = () => { throw new Error("x"); };
    const eat = (c) => (s[i] === c ? (i++, true) : false);
    function atom() {
      if (eat("(")) { const v = sum(); if (!eat(")")) bad(); return v; }
      const n = /^\d*\.?\d+(?:e[+-]?\d+)?|^\d+\.?/.exec(s.slice(i));
      if (n) { i += n[0].length; return parseFloat(n[0]); }
      const w = /^[a-z]+\d*/.exec(s.slice(i));
      if (!w) bad();
      i += w[0].length;
      if (w[0] === "pi") return Math.PI;
      if (w[0] === "e") return Math.E;
      if (!F[w[0]] || !eat("(")) bad();
      const args = [sum()];
      while (eat(",")) args.push(sum());
      if (!eat(")")) bad();
      return F[w[0]](...args);
    }
    function post() { let v = atom(); while (s[i] === "%") { i++; v /= 100; } return v; }
    function pow() { const v = post(); return eat("^") ? Math.pow(v, sign()) : v; }
    function sign() { return eat("-") ? -sign() : eat("+") ? sign() : pow(); }
    function mul() { let v = sign(); for (;;) { if (eat("*")) v *= sign(); else if (eat("/")) v /= sign(); else return v; } }
    function sum() { let v = mul(); for (;;) { if (eat("+")) v += mul(); else if (eat("-")) v -= mul(); else return v; } }
    try {
      const v = sum();
      return i === s.length && isFinite(v) ? Number(v.toPrecision(12)) : null;
    } catch (e) { return null; }
  };
  if (typeof document === "undefined" || !PR.shell) return;

  const S = PR.shell, t = PR.t, esc = PR.esc, ic = (n) => PR.icon(n, "sm");
  const MAX = 7;  // 每一段最多列幾筆（只看一類時多列一些）
  let box = null, input = null, list = null, view = null, rows = [], sel = 0, moved = false, tab = "all";
  let data = { papers: [], notes: [] }, hits = [], hitsFor = "", seq = 0, timer = 0, peekT = 0;
  const glances = new Map();  // 文件 id → 右側預覽要的（讀多久、筆記在哪幾頁、最近寫的）
  const TABS = () => [["all", "grid", t("全部")], ["doc", "book", t("文件")], ["note", "notebook", t("筆記")], ["text", "quote", t("內文")], ["act", "l-zap", t("動作")]];
  const dark = () => document.documentElement.dataset.theme === "dark";
  const paperTitle = (p) => p.title_en || p.title_zh || p.short_zh || p.id;  // 和主頁卡片一樣：原文標題
  const noteTitle = (n) => n.title || t("未命名筆記");
  const noteIcon = (n) => (PR.tintIcon ? PR.tintIcon(n.icon, n.color, PR.hasIcon("notes") ? "notes" : "notebook") : ic("notebook"));
  const byTime = (k1, k2) => (a, b) => String(b[k1] || b[k2] || "").localeCompare(String(a[k1] || a[k2] || ""));
  const recentQ = () => PR.ls.get("foli-pal-q", []).filter((x) => typeof x === "string").slice(0, 6);

  async function load() {
    try {
      const [lib, notes] = await Promise.all([PR.api("/api/library"), PR.api("/api/notes")]);
      data = { papers: lib.items || [], notes: notes.items || [] };
      PR.token = lib.token || notes.token || PR.token;  // 外殼自己沒有權杖：建筆記、存主題要用
      if (box) render(true);
    } catch (e) { /* 連不上：用上一次的 */ }
  }

  /* ---------- 可以做的事 ---------- */
  async function newNote() {
    try {
      const n = await PR.api("/api/notes", { method: "POST", body: {} });
      S.changed();
      S.open("/note/" + n.id, "");
    } catch (e) { PR.toast(t("建立失敗：{msg}", { msg: esc(e.message) })); }
  }
  /* 文獻庫那一格可能這時候才載入：等它好了再做 */
  function inLib(fn) {
    S.home();
    let n = 0;
    const go = () => { const w = S.lib(), P = w && w.PR; if (P && P.lib && P.lib.goView && P.lib.PAGES && P.openSettings) { fn(P, P.lib); return true; } return ++n > 60; };
    if (go()) return;
    const k = setInterval(() => { if (go()) clearInterval(k); }, 80);
  }
  PR.settingsFrom = (tab) => inLib((P) => P.openSettings(tab || undefined));  // 外殼打開設定的某一頁（桌面精靈的「精靈設定」）
  const acts = () => [
    { title: t("新筆記"), icon: "plus", words: "new note 新增 建立 筆記", about: t("在新分頁開啟空白筆記"), run: newNote },  // i18n-ok 搜尋用的關鍵字，不顯示
    { title: t("快速記事"), icon: "l-zap", words: "capture quick memo 隨手 快速 記事", about: t("新增一則到今天的快速記事"), run: () => inLib((P, L) => { L.goView("today"); setTimeout(() => { const i = P.$(".hm-q input, .hm-q textarea"); if (i) i.focus(); }, 260); }) },  // i18n-ok
    { title: t("导入论文"), icon: "upload", words: "import pdf arxiv doi 匯入 新增 文件", about: t("PDF、連結、arXiv 編號、DOI、論文標題"), run: () => inLib((P) => P.openImport()) },  // i18n-ok
    { title: t("今天"), icon: "l-home", words: "home today dashboard 主頁 首頁", about: t("閱讀進度、待辦、複習、目標"), run: () => inLib((P, L) => L.goView("today")) },  // i18n-ok
    { title: t("全部文件"), icon: "folder", words: "library all papers 文獻庫", run: () => inLib((P, L) => L.goView("all")), quiet: true },  // i18n-ok
    { title: t("全部筆記"), icon: "notebook", words: "notes all", run: () => inLib((P, L) => L.goView("notes")), quiet: true },
    { title: t("待辦"), icon: "todo", words: "todo task 待辦 期限", run: () => inLib((P, L) => L.goView("todos")), quiet: true },  // i18n-ok
    { title: t("研究想法比對"), icon: "idea", words: "idea novelty prior art 點子 新不新 有人做過", run: () => inLib((P) => P.openIdea()) },  // i18n-ok
    { title: t("最新論文"), icon: "radar", words: "radar arxiv new papers 新論文 訂閱", run: () => inLib((P, L) => L.goView("radar")) },  // i18n-ok
    { title: t("測驗"), icon: "todo", words: "exam quiz test 考試 小考 出題", run: () => inLib((P, L) => P.openExam({ docs: L.tag ? L.items.filter((i) => (i.tags || []).includes(L.tag)).map((i) => i.id) : L.items.filter((i) => i.last_opened).sort((a, b) => String(b.last_opened).localeCompare(String(a.last_opened))).slice(0, 4).map((i) => i.id), title: L.tag || t("最近閱讀") })) },  // i18n-ok
    { title: t("統計"), icon: "chart", words: "stats statistics 熱圖 時間", run: () => inLib((P, L) => L.goView("stats")), quiet: true },  // i18n-ok
    { title: t("回收站"), icon: "trash", words: "trash bin deleted 垃圾桶 刪掉 還原", run: () => inLib((P, L) => L.openTrash()), quiet: true },  // i18n-ok
    { title: t("關聯圖"), icon: "graph", words: "graph links relation 連結", run: () => inLib((P) => P.openGraph && P.openGraph({})), quiet: true },  // i18n-ok
    { title: t("快速記事"), icon: "sheets", kbd: PR.kbd("⌘J"), words: "sheet paper quick note meeting 紙 開會 記一下 便條", run: () => PR.sheets1 && PR.sheets1.open(), quiet: true },  // i18n-ok 關鍵字
    { title: t("新增一張記事"), icon: "plus", words: "new sheet paper meeting 開會 記一下", run: () => PR.sheets1 && PR.sheets1.open({ fresh: true }) },  // i18n-ok 關鍵字
    { title: t("所有分頁"), icon: "layers", kbd: PR.kbd("⌘⇧A"), words: "tabs overview 總覽", run: () => PR.overview && PR.overview.open(), quiet: true },  // i18n-ok
    { title: t("分割視窗"), icon: "panel", kbd: PR.kbd("⌘\\"), words: "split 並排 分割", about: t("並排顯示兩到三份文件"), run: () => S.split() },  // i18n-ok
    { title: dark() ? t("淺色模式") : t("深色模式"), icon: dark() ? "sun" : "moon", words: "theme dark light 主題 外觀 深色 淺色", run: () => PR.toggleTheme && PR.toggleTheme() },  // i18n-ok
    ...(PR.FLUX || []).map(([id, name]) => ({ title: t("換風格：{name}", { name }), icon: "sparkle", words: "style theme 風格 主題 流體 外觀 " + id, skin: [id, name], run: () => PR.setSkin(id), quiet: true })),  // i18n-ok
    { title: t("设置"), icon: "gear", words: "settings preferences 設定 偏好 模型", run: () => inLib((P) => P.openSettings()) },  // i18n-ok
    ...[["look", t("外观"), "palette"], ["chat", t("模型"), "bot"], ["reading", t("阅读"), "book"], ["keys", t("快捷键"), "typewriter"], ["cloud", t("云端文献库"), "cloud"]].map(([k, l, icon]) => ({ title: t("设置") + " · " + l, icon, words: "settings 設定 " + k, run: () => inLib((P) => P.openSettings(k)), quiet: true })),  // i18n-ok
    { title: t("检查更新"), icon: "download", words: "update version 更新 版本", run: () => inLib((P) => { P.openSettings("reading"); setTimeout(() => { const b = P.$("#settingsDlg [data-upd], #updCheck"); if (b) b.scrollIntoView({ block: "center" }); }, 300); }), quiet: true },  // i18n-ok
    S.closed() ? { title: t("重新開啟關閉的分頁"), icon: "redo", kbd: PR.kbd("⌘⇧T"), words: "reopen closed tab 復原", run: () => S.reopen() } : null,  // i18n-ok
  ].filter(Boolean);
  /* 目前開著的那一份自己的工具（閱讀頁的工具盤、筆記頁的動作）：不用先記住在哪一顆按鈕底下 */
  function hereActs() {
    const on = S.tabs().find((x) => x.on);
    if (!on || on.kind === "library") return [];
    const w = S.frameOf(on.url.split(/[?#]/)[0]), P = w && w.PR, get = P && (P.toolActs || P.noteActs);
    if (!get) return [];
    try { return get().map((a) => ({ title: a.title, icon: a.icon, kbd: a.kbd || "", tick: a.on, words: a.words || "", here: true, run: () => { S.refocus(); a.run(); } })); } catch (e) { return []; }
  }
  /* 打頁碼：目前這一份（或正選著的）跳過去 */
  function pageAct(q) {
    const m = /^(?:p\.?\s*|第\s*)?(\d{1,4})\s*(?:頁|页)?$/i.exec(q), on = S.tabs().find((x) => x.on);
    if (!m || !on || on.kind !== "paper") return [];
    const p = data.papers.find((x) => x.id === on.doc), n = +m[1];
    if (!n || (p && p.pages && n > p.pages)) return [];
    return [{ title: t("跳到第 {n} 頁", { n }), sub: on.title, icon: "page", page: [on.doc, n], run: () => S.open("/read/" + on.doc + "#page=" + n) }];
  }
  function calcAct(q) {
    const v = PR.paletteCalc(q);
    if (v == null) return [];
    const s = String(v);
    return [{ title: "= " + s, sub: q, icon: "l-calculator", calc: s, run: () => { navigator.clipboard.writeText(s).then(() => PR.toast(t("已複製 {v}", { v: esc(s) }))).catch(() => {}); S.refocus(); } }];
  }

  /* ---------- 這一輪要列什麼 ---------- */
  function build(q) {
    if (/^>/.test(q)) { q = q.slice(1).trim(); if (tab === "all") return only("act", q); }
    return tab === "all" ? all(q) : only(tab, q);
  }
  /* 分頁上寫的可能是短名（PSP），認得它的卻是完整標題、作者：找的時候三樣都比；短名的那一列後面補上完整標題 */
  const tabDoc = (x) => (x.doc && (data.papers.find((p) => p.id === x.doc) || data.notes.find((n) => n.id === x.doc))) || null;
  const tabFull = (x) => { const d = tabDoc(x), full = d ? (x.kind === "note" ? noteTitle(d) : paperTitle(d)) : ""; return full && full !== x.title ? full : ""; };
  const tabScore = (q) => (x) => { const d = tabDoc(x); return Math.max(PR.paletteRank(q, x.title, ""), d ? (x.kind === "note" ? noteScore(q)(d) : paperScore(q)(d)) : -1); };
  const tabRow = (x) => ({ title: x.title, sub: tabFull(x), icon: ic(x.kind === "library" ? "folder" : x.kind === "note" ? "notebook" : "book"), hint: t("已開啟"), doc: x.doc && [x.kind === "note" ? "note" : "paper", x.doc], run: (beside) => (beside && x.doc ? S.open(x.url, x.title, true) : S.show(x.id)) });
  const paperRow = (open) => (p) => ({ title: paperTitle(p), sub: [String(p.authors || "").split(/[,;，、]/).slice(0, 2).join(", "), p.year].filter(Boolean).join(" · "), icon: ic(p.kind === "slides" ? "page" : "book"), doc: ["paper", p.id],
    hint: open.has(p.id) ? t("已開啟") : "", url: "/read/" + p.id, run: (beside) => S.open("/read/" + p.id, p.short_zh || paperTitle(p), beside) });
  const noteRow = (open) => (n) => ({ title: noteTitle(n), sub: n.folder || "", icon: noteIcon(n), doc: ["note", n.id], hint: open.has(n.id) ? t("已開啟") : "", url: "/note/" + n.id, run: (beside) => S.open("/note/" + n.id, noteTitle(n), beside) });
  const top = (xs, score, row, n) => xs.map((x) => [score(x), x]).filter((x) => x[0] >= 0).sort((a, b) => b[0] - a[0]).slice(0, n || MAX).map((x) => row(x[1]));
  const paperScore = (q) => (p) => PR.paletteRank(q, paperTitle(p), [p.title_en, p.title_zh, p.short_zh, p.authors, p.venue, p.year, (p.tags || []).join(" ")].join(" "));
  const noteScore = (q) => (n) => PR.paletteRank(q, noteTitle(n), [n.folder, n.preview, (n.tags || []).join(" ")].join(" "));
  const actScore = (q) => (a) => PR.paletteRank(q, a.title, a.words);
  function only(kind, q) {
    const out = [], open = new Set(S.tabs().map((x) => x.doc).filter(Boolean)), sec = (name, xs) => { if (xs.length) { out.push({ sec: name }); xs.forEach((x) => out.push(x)); } };
    if (kind === "doc") sec(q ? t("文件") : t("最近"), q ? top(data.papers, paperScore(q), paperRow(open), 40) : data.papers.slice().sort(byTime("last_opened", "added")).slice(0, 40).map(paperRow(open)));
    else if (kind === "note") sec(q ? t("筆記") : t("最近"), q ? top(data.notes, noteScore(q), noteRow(open), 40) : data.notes.slice().sort(byTime("updated", "created")).slice(0, 40).map(noteRow(open)));
    else if (kind === "text") { if (hitsFor === q) sec(t("內文"), hits); }
    else { sec(t("目前文件"), q ? top(hereActs(), actScore(q), (a) => a, 30) : hereActs()); sec(t("動作"), q ? top(acts(), actScore(q), (a) => a, 40) : acts()); }
    return out;
  }
  function all(q) {
    const out = [], tabs = S.tabs(), open = new Set(tabs.map((x) => x.doc).filter(Boolean));
    const sec = (name, xs) => { if (xs.length) { out.push({ sec: name }); xs.forEach((x) => out.push(x)); } };
    if (!q) {  // 還沒打字：別的分頁、最近看的
      sec(t("分頁"), tabs.filter((x) => !x.on).slice(0, MAX).map(tabRow));
      sec(t("最近"), data.papers.filter((p) => !open.has(p.id)).sort(byTime("last_opened", "added")).slice(0, 5).map(paperRow(open))
        .concat(data.notes.filter((n) => !open.has(n.id)).sort(byTime("updated", "created")).slice(0, 3).map(noteRow(open))));
      sec(t("動作"), acts().filter((a) => !a.quiet));  // 其他的打了字、或切到「動作」才列（不然一打開就是一長串）
      return out;
    }
    sec(t("算式"), calcAct(q));
    sec(t("目前文件"), pageAct(q));
    sec(t("分頁"), top(tabs.filter((x) => !x.on && x.kind !== "library"), tabScore(q), tabRow));
    sec(t("文件"), top(data.papers.filter((p) => !tabs.some((x) => !x.on && x.doc === p.id)), paperScore(q), paperRow(open)));
    sec(t("筆記"), top(data.notes.filter((n) => !tabs.some((x) => !x.on && x.doc === n.id)), noteScore(q), noteRow(open)));
    sec(t("目前文件"), top(hereActs(), actScore(q), (a) => a, 5));
    sec(t("動作"), top(acts(), actScore(q), (a) => a));
    if (hitsFor === q) sec(t("內文"), hits);
    return out;
  }
  /* 內文裡找到的：一筆一列，開到那一頁、把那個詞標出來 */
  function hitRows(res, q) {
    const out = [];
    for (const r of res) {
      if (r.kind === "sheet") {  // 快速記事的紙：打開桌面、拿那一張到中間
        const h = r.hits[0] || {}, s = String(h.snippet || ""), a = h.mark ? h.mark[0] : 0, b = h.mark ? h.mark[1] : 0;
        out.push({ title: r.title || t("快速記事"), where: t("快速記事") + (r.archived ? " · " + t("封存") : ""), page: null, snip: esc(s.slice(0, a)) + "<mark>" + esc(s.slice(a, b)) + "</mark>" + esc(s.slice(b)), icon: ic("sheets"), run: () => PR.sheets1 && PR.sheets1.open({ id: r.id }) });
        continue;
      }
      const doc = r.kind === "note" ? data.notes.find((n) => n.id === r.id) : data.papers.find((p) => p.id === r.id);
      if (!doc) continue;
      const title = r.kind === "note" ? noteTitle(doc) : paperTitle(doc);
      for (const h of r.hits.slice(0, r.kind === "note" ? 1 : 2)) {
        const s = String(h.snippet || ""), a = h.mark ? h.mark[0] : 0, b = h.mark ? h.mark[1] : 0;
        const url = r.kind === "note" ? "/note/" + r.id : "/read/" + r.id + "#" + (h.page ? "page=" + h.page + "&" : "") + "find=" + encodeURIComponent(q);
        out.push({ title, where: h.page ? t("第 {page} 页", { page: h.page }) + (h.where === "note" ? " · " + t("我的筆記") : "") : "", doc: [r.kind === "note" ? "note" : "paper", r.id], page: r.kind === "note" || !h.page ? null : [r.id, h.page],
          snip: esc(s.slice(0, a)) + "<mark>" + esc(s.slice(a, b)) + "</mark>" + esc(s.slice(b)), icon: r.kind === "note" ? noteIcon(doc) : ic("quote"),
          run: (beside) => S.open(url, r.kind === "note" ? title : doc.short_zh || title, beside) });
      }
      if (out.length >= 24) break;
    }
    return out;
  }
  function searchSoon(q) {
    clearTimeout(timer);
    if (q.length < 2 || /^>/.test(q)) { hits = []; hitsFor = ""; return; }
    const mine = ++seq;
    timer = setTimeout(async () => {
      try {
        const r = await PR.api("/api/search?q=" + encodeURIComponent(q) + "&limit=" + (tab === "text" ? 20 : 8));
        if (mine !== seq || !box || input.value.trim() !== q) return;
        hits = hitRows(r.results || [], q); hitsFor = q;
        render(true);
      } catch (e) { /* 找不到就只列標題對得上的 */ }
    }, 180);
  }

  /* ---------- 右邊的預覽 ---------- */
  const fact = (icon, s) => (s ? "<span>" + ic(icon) + esc(s) + "</span>" : "");
  const img = (id, n, w) => '<img alt="" decoding="async" src="/p/' + id + "/pages/page-" + String(n).padStart(3, "0") + ".webp?w=" + (w || 500) + '&v=2">';
  function mapHtml(p, g) {
    const n = p.pages || 0, at = Math.round((p.progress || 0) * n);
    if (n < 2 || n > 400) return "";
    let h = "";
    for (let k = 1; k <= n; k++) { const c = (g.pages || {})[k]; h += '<i class="' + (c ? "n" : "") + (k <= at ? " r" : "") + '"' + (c ? ' style="--h:' + Math.min(1, 0.35 + c[0] * 0.16).toFixed(2) + (c[1] ? ";--c:var(--nc-" + c[1] + ")" : "") + '"' : "") + "></i>"; }
    return '<div class="pv-map" style="--n:' + n + '">' + h + "</div>";
  }
  function peek() {
    clearTimeout(peekT);
    if (!view || !view.offsetWidth) return;
    const r = rows[sel], q = input.value.trim();
    const put = (html, key) => { if (view.dataset.k === key) return; view.dataset.k = key; view.innerHTML = html; view.classList.remove("in"); void view.offsetWidth; view.classList.add("in"); };
    if (!r) return put('<div class="pv-none">' + (PR.art ? PR.art(q ? "search" : "docs") : "") + "</div>", "none" + !!q);
    if (r.calc) return put('<div class="pv-calc"><small>' + esc(r.sub) + "</small><b>" + esc(r.calc) + "</b></div>", "c" + r.calc);
    if (r.skin) return put('<div class="pv-skin">' + '<span class="scn"><span class="sk-scope" data-skin="' + (r.skin[0] || "graphite") + '"></span></span>' + "</div>", "s" + r.skin[0]);
    if (r.page) return put('<div class="pv-page">' + img(r.page[0], r.page[1], 700) + "</div>" + (r.snip ? '<p class="pv-snip">' + r.snip + "</p>" : "") + '<div class="pv-f">' + fact("page", t("第 {page} 页", { page: r.page[1] })) + "</div>", "p" + r.page.join("-") + (r.snip || "").length);
    if (!r.doc) return put('<div class="pv-act"><span class="' + (r.here ? "here" : "") + '">' + (/^</.test(r.icon || "") ? r.icon : PR.icon(r.icon || "l-zap")) + "</span><b>" + esc(r.title) + "</b>" + (r.about ? "<p>" + esc(r.about) + "</p>" : "") + (r.kbd ? "<kbd>" + esc(r.kbd) + "</kbd>" : "") + "</div>", "a" + r.title);
    if (r.doc[0] === "note") {
      const n = data.notes.find((x) => x.id === r.doc[1]);
      if (!n) return put('<div class="pv-none"></div>', "none");
      const left = (n.todos || []).length;
      return put('<div class="pv-note"' + (n.color ? ' data-c="' + esc(n.color) + '"' : "") + '><span class="pv-ni">' + noteIcon(n) + "</span><h4>" + esc(noteTitle(n)) + "</h4><p>" + esc(n.preview || t("空白的筆記")) + '</p></div><div class="pv-f">' + fact("folder", n.folder) + fact("clock", PR.relTime(n.updated)) + (left ? fact("todo", String(left)) : "") + ((n.tags || []).slice(0, 4).map((x) => fact("hash", x)).join("")) + "</div>", "n" + n.id + n.updated);
    }
    const p = data.papers.find((x) => x.id === r.doc[1]);
    if (!p) return put('<div class="pv-none"></div>', "none");
    const g = glances.get(p.id), pct = Math.round((p.progress || 0) * 100), min = g ? Math.round(g.total_sec / 60) : 0;
    put('<div class="pv-cover' + (p.kind === "slides" ? " wide" : "") + '">' + img(p.id, 1) + (pct ? '<i style="--p:' + pct + '%"></i>' : "") + "</div><h4>" + esc(paperTitle(p)) + "</h4>" + (p.title_zh && p.title_en ? '<p class="pv-zh">' + esc(p.title_zh) + "</p>" : "") +
      '<p class="pv-by">' + esc([String(p.authors || "").split(/[,;，、]/).slice(0, 3).join(", "), p.venue || p.arxiv, p.year].filter(Boolean).join(" · ")) + "</p>" + (g ? mapHtml(p, g) : "") +
      '<div class="pv-f">' + fact("progress", pct ? pct + "%" : "") + fact("page", p.pages ? t("{n} 页", { n: p.pages }) : "") + fact("note", p.notes + p.highlights ? String(p.notes + p.highlights) : "") + fact("clock", min ? (min >= 60 ? t("{h} 小時 {m} 分", { h: Math.floor(min / 60), m: min % 60 }) : t("{n} 分鐘", { n: min })) : "") + (p.tags || []).slice(0, 3).map((x) => fact("folder", x)).join("") + "</div>" +
      (g && g.recent.length ? '<div class="pv-r">' + g.recent.slice(0, 3).map((n) => '<div style="--c:var(--nc-' + esc(n.color || "yellow") + ')">' + esc(n.text || n.quote) + (n.page ? "<em>p." + n.page + "</em>" : "") + "</div>").join("") + "</div>" : ""), "d" + p.id + (g ? "+" : ""));
    if (!g) peekT = setTimeout(async () => { try { const x = await PR.api("/api/p/" + p.id + "/glance"); glances.set(p.id, x); if (box && rows[sel] && rows[sel].doc && rows[sel].doc[1] === p.id) peek(); } catch (e) { /* 沒有就只看封面 */ } }, 140);
  }

  /* ---------- 畫 ---------- */
  function mark(q, title) {
    let h = "", at = 0;
    for (const [a, b] of PR.paletteMark(q.replace(/^>\s*/, ""), title)) { h += esc(title.slice(at, a)) + "<b>" + esc(title.slice(a, b)) + "</b>"; at = b; }
    return h + esc(title.slice(at));
  }
  function render(keep) {
    const q = input.value.trim(), xs = build(q);
    rows = xs.filter((x) => !x.sec);
    if (!keep) sel = 0;
    sel = Math.max(0, Math.min(sel, rows.length - 1));
    let i = -1;
    const old = !q && tab === "all" ? recentQ() : [];
    list.innerHTML = (old.length ? '<div class="pal-old">' + ic("history") + old.map((x) => '<button type="button" data-q="' + esc(x) + '">' + esc(x) + "</button>").join("") + "</div>" : "") + (xs.length ? xs.map((x) => {
      if (x.sec) return '<div class="pal-sec">' + esc(x.sec) + "</div>";
      i++;
      return '<div class="pal-row' + (i === sel ? " on" : "") + (x.snip ? " hit" : "") + (x.here ? " here" : "") + '" data-i="' + i + '" role="option" aria-selected="' + (i === sel) + '"><span class="pal-ic">' + (/^</.test(x.icon || "") ? x.icon : ic(x.icon || "book")) + "</span>" +
        '<span class="pal-main"><span class="pal-t"><span>' + mark(q, String(x.title)) + "</span>" + (x.where ? "<i>" + esc(x.where) + "</i>" : "") + "</span>" + (x.snip ? '<span class="pal-s">' + x.snip + "</span>" : x.sub ? '<span class="pal-s">' + esc(x.sub) + "</span>" : "") + "</span>" +
        (x.tick ? '<span class="pal-hint on">' + ic("check") + "</span>" : "") + (x.kbd ? '<span class="pal-hint kbd">' + esc(x.kbd) + "</span>" : x.hint ? '<span class="pal-hint">' + esc(x.hint) + "</span>" : "") + "</div>";
    }).join("") : '<div class="pal-none">' + (q ? (tab === "text" && hitsFor !== q && q.length > 1 ? '<span class="spin"></span>' : t("找不到「{q}」", { q: esc(q) })) : tab === "text" ? t("輸入兩個字以上以搜尋內文") : t("沒有文件")) + "</div>");
    if (!keep) list.scrollTop = 0;
    peek();
  }
  function pick(n) {
    if (!rows.length) return;
    sel = (n + rows.length) % rows.length;
    PR.$$(".pal-row", list).forEach((el) => { const on = +el.dataset.i === sel; el.classList.toggle("on", on); el.setAttribute("aria-selected", String(on)); if (on) el.scrollIntoView({ block: "nearest" }); });
    if (sel === 0) list.scrollTop = 0;
    peek();
  }
  function setTab(k) {
    tab = k;
    PR.$$(".pal-tabs button", box).forEach((b) => b.classList.toggle("on", b.dataset.pt === k));
    render(); searchSoon(input.value.trim());
    input.focus();
  }
  function run(beside) {
    const r = rows[sel], q = input.value.trim();
    if (!r) return;
    if (q.length > 1 && !r.calc) PR.ls.set("foli-pal-q", [q].concat(recentQ().filter((x) => x !== q)).slice(0, 6));
    close(true);
    r.run(!!beside);
  }

  /* ---------- 開關 ---------- */
  function open(kind) {
    if (box) return;
    if (PR.closeMenu) PR.closeMenu();
    tab = TABS().some((x) => x[0] === kind) ? kind : "all";
    box = PR.el("div", { id: "palette" }, '<div class="pal" role="dialog" aria-label="' + esc(t("快速開啟")) + '"><label class="pal-in">' + PR.icon("search") +
      '<input type="text" spellcheck="false" autocomplete="off" placeholder="' + esc(t("搜尋文件、筆記或內文")) + '"><kbd>esc</kbd></label><div class="pal-tabs">' + TABS().map(([k, icon, l]) => '<button type="button" data-pt="' + k + '" class="' + (k === tab ? "on" : "") + '">' + ic(icon) + l + "</button>").join("") +
      '</div><div class="pal-b"><div class="pal-list" role="listbox"></div><aside class="pal-pv"></aside></div><footer class="pal-f"><span><kbd>↑</kbd><kbd>↓</kbd></span><span><kbd>↵</kbd>' + t("打開") + "</span><span><kbd>" + PR.kbd("⌘↵") + "</kbd>" + t("並排") + "</span><span><kbd>tab</kbd>" + t("切換類別") + "</span></footer></div>");
    document.body.append(box);
    input = box.querySelector("input"); list = box.querySelector(".pal-list"); view = box.querySelector(".pal-pv");
    hits = []; hitsFor = ""; moved = false; glances.clear();
    input.addEventListener("input", () => { const q = input.value.trim(); if (hitsFor !== q) { hits = []; hitsFor = ""; } render(); searchSoon(q); });
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;  // 選字中的 Enter、方向鍵是輸入法的
      if (e.key === "ArrowDown" || (e.key === "n" && e.ctrlKey)) { e.preventDefault(); pick(sel + 1); }
      else if (e.key === "ArrowUp" || (e.key === "p" && e.ctrlKey)) { e.preventDefault(); pick(sel - 1); }
      else if (e.key === "Tab" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); const k = TABS().map((x) => x[0]), n = k.indexOf(tab) + (e.shiftKey ? -1 : 1); setTab(k[(n + k.length) % k.length]); }
      else if (e.key === "Enter") { e.preventDefault(); run(e.metaKey || e.ctrlKey); }
      else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); if (input.value && tab !== "all") return setTab("all"); close(); }
    });
    box.addEventListener("mousedown", (e) => { if (e.target === box) { e.preventDefault(); close(); } else if (!e.target.closest("input")) e.preventDefault(); });  // 點清單、分類：游標留在輸入框
    box.addEventListener("click", (e) => { const b = e.target.closest("[data-pt]"), o = e.target.closest("[data-q]"), k = e.target.closest(".pal-pv [data-skin-pick]"); if (b) setTab(b.dataset.pt); else if (o) { input.value = o.dataset.q; input.dispatchEvent(new Event("input", { bubbles: true })); } else if (k) run(); });
    list.addEventListener("mousemove", (e) => { const r = e.target.closest(".pal-row"); if (!r) return; if (!moved) { moved = true; return; } if (+r.dataset.i !== sel) { sel = +r.dataset.i; PR.$$(".pal-row", list).forEach((el) => { const on = el === r; el.classList.toggle("on", on); el.setAttribute("aria-selected", String(on)); }); peek(); } });  // 第一下不算：清單剛好畫在游標底下而已
    list.addEventListener("click", (e) => { const r = e.target.closest(".pal-row"); if (!r) return; sel = +r.dataset.i; run(e.metaKey || e.ctrlKey); });
    render();
    input.focus();
    load();
  }
  function close(acting) {
    if (!box) return;
    clearTimeout(timer); clearTimeout(peekT); seq++;
    box.remove(); box = input = list = view = null; rows = [];
    if (!acting) S.refocus();  // 沒有要去哪裡：焦點還給剛才那一格
  }
  PR.palette = { open, close, toggle: () => (box ? close() : open()), isOpen: () => !!box };
  load();
})(window.PR);
