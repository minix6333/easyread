/* 文献库右侧详情：元数据编辑、分类、状态、翻译任务、引用、删除。 */
(function (PR) {
  "use strict";
  const L = PR.lib;

  async function copy(text, what) {
    try { await navigator.clipboard.writeText(text); PR.toast(PR.t("已复制{what}", { what })); }
    catch (e) { PR.toast(PR.t("複製失敗，請手動選取")); }
  }


  /* 標題可以直接改。大標題是原文（和卡片上的一樣）；翻譯過的，譯文標題縮成下面一小行「譯名」（一樣可以改） */
  function titleFields(i) {
    const tr = '<div class="%c" contenteditable="plaintext-only" data-meta="title_zh" lang="' + (i.target || "zh") + '" spellcheck="false">' + PR.esc(i.title_zh || "") + "</div>";
    const en = '<div class="%c" contenteditable="plaintext-only" data-meta="title_en" lang="en" spellcheck="false">' + PR.esc(i.title_en || "") + "</div>";
    if (!i.title_en) return tr.replace("%c", "title-main");  // 本來就是中文的文件：只有一個標題
    if (!PR.titles(i).translated) return en.replace("%c", "title-main");
    return en.replace("%c", "title-main") + '<div class="title-orig"><span>' + PR.t("譯名") + "</span>" + tr.replace("%c", "title-sub") + "</div>";
  }

  function jobHtml(i) {
    const j = i.job || {};
    if (j.state === "confirm") return PR.pageCapHtml(j);
    const running = ["queued", "running"].includes(j.state);
    const pct = j.total ? Math.round((j.done / j.total) * 100) : 0;
    let h = '<div class="jobbox">';
    if (running) {
      h += '<div><span class="spin"></span> ' + PR.esc(j.message || PR.t("处理中")) + (j.total ? PR.t("（{done}/{total} 页）", { done: j.done, total: j.total }) : "") + "</div>" +
        (PR.usageShort(j.usage) ? '<div class="hint">' + PR.esc(PR.usageShort(j.usage)) + "</div>" : "") +
        '<div class="bar"><i style="width:' + pct + '%"></i></div><div class="row2"><button class="btn sm line" data-d="cancel">' + PR.t("取消") + "</button>" +
        '<button class="btn sm" data-d="read">' + PR.t("翻譯時可先閱讀") + "</button></div>";
    } else {
      const full = i.pages && i.done_pages >= i.pages;
      const en = i.en_pages || 0, read = en > 0 || j.read;  // 只读原文：整理成英文块，没翻译
      h += read ? "<div>" + PR.t("英文原文：{done} / {total} 页", { done: i.done_pages, total: i.pages }) + (full ? PR.t(" · 全文") : "") + (i.done_pages - en ? PR.t(" · 其中 {n} 页已译", { n: i.done_pages - en }) : "") + "</div>"
        : "<div>" + PR.t("译文：{s}", { s: i.pages ? PR.t("{done} / {total} 页", { done: i.done_pages, total: i.pages }) : PR.t("尚未处理") }) + (full ? PR.t(" · 全文") : "") + "</div>";
      const failed = Object.keys(j.failed || {}).map(Number).sort((a, b) => a - b);
      if (j.state === "error") h += '<div class="err">' + (j.read ? PR.t("上次整理原文出错：") : PR.t("上次翻译出错：")) + PR.esc(j.error || j.message) + "</div>";
      if (j.read && j.state === "error") h += '<p class="hint">' + PR.t("整理原文需要可用模型。请检查模型设置后重试；重试使用当前翻译模型，已整理的内容会保留。") + '</p><button class="btn sm line" data-d="model-settings">' + PR.t("模型设置") + "</button>";
      h += PR.usageCard(j.usage, j.usage_total);
      if (j.state === "partial" && failed.length) h += '<div class="err">' + (j.read ? PR.t("第 {pages} 頁整理失敗：", { pages: PR.esc(pageList(failed)) }) : PR.t("第 {pages} 頁翻譯失敗：", { pages: PR.esc(pageList(failed)) })) + PR.esc(j.error || "") + "</div>";
      h += '<div class="row2" style="margin-top:8px">' +
        (j.state === "partial" && failed.length ? '<button class="btn sm accent" data-d="retry-failed">' + PR.t("重试这 {n} 页", { n: failed.length }) + "</button>" : "") +
        (en ? '<button class="btn sm accent" data-d="translate-en">' + PR.t("翻译成{lang}", { lang: PR.targetName(PR.target) }) + "</button>" : "") +
        (!full && !(j.state === "partial" && failed.length) ? '<button class="btn sm ' + (en ? "line" : "accent") + '" data-d="' + (read ? "read-rest" : "translate") + '">' + (read ? (j.state === "error" ? PR.t("重试整理原文") : PR.t("继续整理剩下的页")) : i.done_pages ? PR.t("继续翻译剩下的页") : PR.t("开始翻译")) + "</button>" : "") +
        (!full && j.state === "partial" && failed.length && i.pages - i.done_pages > failed.length ? '<button class="btn sm line" data-d="' + (read ? "read-rest" : "translate") + '">' + (read ? PR.t("继续整理剩下的页") : PR.t("继续翻译剩下的页")) + "</button>" : "") +
        (j.state ? '<button class="btn sm" data-d="log">' + PR.icon("log", "sm") + PR.t("翻译记录") + "</button>" : "") + "</div>" +
        (L.engine === "none" ? '<div class="hint" style="margin-top:6px">' + PR.t("未啟用翻譯引擎，請至設定選擇。") + "</div>" : "");
    }
    return h + "</div>";
  }

  function pageList(ns) { // [3,4,5,9] → "3–5、9"
    const out = [];
    ns.forEach((n) => { const r = out[out.length - 1]; if (r && n === r[1] + 1) r[1] = n; else out.push([n, n]); });
    return out.map(([a, b]) => (a === b ? a : a + "–" + b)).join(PR.t("、"));
  }

  PR.renderDetail = function () {
    const box = PR.$("#detail");
    const i = L.byId(L.selected);
    if (!i) { box.innerHTML = '<div class="detail-empty">' + (PR.art ? PR.art("docs") : PR.icon("panelright")) + "<p>" + PR.t("選一篇看詳細資訊") + "</p></div>"; return; }
    if (box.contains(document.activeElement) && document.activeElement.matches("[contenteditable], input")) return; // 正在编辑，不打断
    // 封面和卡片上的是同一張（橫的，covers.py）；點它就是打開。右下角一圈是讀到多少
    const pct = Math.round((i.progress || 0) * 100), g = seen.get(i.id);
    const cover = '<a class="dt-cover' + (i.thumb ? "" : " blank") + '" href="/read/' + i.id + '" aria-label="' + PR.t("打开阅读") + '"' + (i.thumb ? ' style="background-image:url(' + (i.cover || i.thumb) + ')"' : "") + ">" + (i.thumb ? "" : PR.icon("pdf")) +
      (pct ? '<i class="dt-ring" style="--p:' + pct + '"><b>' + pct + "</b></i>" : "") + "</a>";
    const readLabel = i.progress > 0.02 ? PR.t("繼續閱讀") : PR.t("开始阅读");
    const status = [["unread", "circle", PR.t("未读")], ["reading", "progress", PR.t("在读")], ["done", "check2", PR.t("已读")]].map(([k, ic, l]) =>
      '<button data-status="' + k + '" class="' + ((i.status || "unread") === k ? "on" : "") + '">' + PR.icon(ic, "sm") + l + "</button>").join("");
    // 分类：全部分类都列出来，点一下放进 / 拿出
    const cats = L.cats().map((c) => '<button class="catchip' + ((i.tags || []).includes(c) ? " on" : "") + '" data-cattoggle="' + PR.esc(c) + '">' + (L.catIcon ? L.catIcon(c) : PR.icon("folder", "sm")) + PR.esc(c) + "</button>").join("");
    const fold = (k, title, body, open) => '<details class="dt-s" data-fold="' + k + '"' + ((folds[k] == null ? open : folds[k]) ? " open" : "") + "><summary><span>" + title + "</span>" + PR.icon("chevron", "sm") + "</summary><div>" + body + "</div></details>";
    const by = [i.authors && i.authors.split(/[,;，、]/).slice(0, 3).join(", ") + (i.authors.split(/[,;，、]/).length > 3 ? PR.t(" 等") : ""), i.venue || i.arxiv, i.year].filter(Boolean).join(" · ");
    box.innerHTML = '<div class="detail-head"><span>' + PR.t("论文详情") + '</span><button class="detail-close" data-d="close" title="' + PR.t("收合（Esc）") + '">' + PR.icon("x", "sm") + "</button></div>" +
      '<div class="detail-inner">' +
      cover + titleFields(i) + ((L.ones || {})[i.id] ? '<button type="button" class="dt-one" data-d="xray">' + PR.esc(L.ones[i.id]) + "</button>" : "") + (by ? '<p class="dt-by">' + PR.esc(by) + "</p>" : "") +
      '<div class="dt-acts"><a class="btn accent" href="/read/' + i.id + '">' + PR.icon("book", "sm") + readLabel + "</a>" +
      '<button class="btn icon line" data-d="xray" title="' + PR.t("論文分析") + '">' + PR.icon("xray", "sm") + "</button>" +
      '<a class="btn icon line" href="/p/' + i.id + '/source.pdf" target="_blank" rel="noopener" title="' + PR.t("打开原 PDF") + '">' + PR.icon("pdf", "sm") + "</a>" +
      '<button class="btn icon line" data-d="cite" title="' + PR.t("複製引用格式：IEEE、APA、BibTeX") + '">' + PR.icon("quote", "sm") + "</button>" +
      '<button class="btn icon line' + (i.starred ? " starred" : "") + '" data-d="star" title="' + PR.t("星标（S）") + '">' + PR.icon("star", "sm") + "</button>" +
      '<button class="btn icon line" data-d="more" title="' + PR.t("更多：导出、打开文件夹、回收站") + '">' + PR.icon("more", "sm") + "</button></div>" +
      '<div class="dt-n">' + stat("clock", g ? mins(g.total_sec) : "—", PR.t("已閱讀")) + stat("page", i.pages || "—", PR.t("頁")) + stat("note", i.notes, PR.t("筆記")) + stat("highlighter", i.highlights, PR.t("畫線")) + "</div>" +
      (g ? mapHtml(i, g) : '<div class="dt-map wait"></div>') +
      '<div class="seg dt-st">' + status + "</div>" +
      '<div class="cats">' + cats + '<button class="catchip add" data-d="newcat">' + PR.icon("plus", "sm") + PR.t("新分类") + "</button>" +
      '<input id="catInput" class="catchip" placeholder="' + PR.t("分类名，回车确定") + '" maxlength="30" hidden></div>' +
      (g && g.recent.length ? fold("recent", PR.t("最近編輯"), '<div class="dt-r">' + g.recent.map((n) => '<a href="/read/' + i.id + (n.page ? "#page=" + n.page : "") + '" style="--c:var(--nc-' + PR.esc(n.color || "yellow") + ')">' + (n.quote && n.text ? "<q>" + PR.esc(n.quote) + "</q>" : "") + "<span>" + PR.esc(n.text || n.quote) + "</span><em>" + (n.page ? "p." + n.page + " · " : "") + PR.esc(PR.relTime(n.at)) + "</em></a>").join("") + "</div>", true) : "") +
      (i.abstract ? fold("abs", PR.t("摘要"), '<div class="abstract" id="abs">' + PR.esc(i.abstract.replace(/\$([^$]+)\$/g, "$1")) + '</div><button class="linkish" data-d="abs">' + PR.t("展开全文") + "</button>", true) : "") +
      fold("tr", PR.t("翻译"), jobHtml(i), !!(i.job && ["queued", "running", "confirm", "error", "partial"].includes(i.job.state))) +
      fold("info", PR.t("書目"), '<div class="kv"><span>' + PR.t("作者") + '</span><span contenteditable="plaintext-only" data-meta="authors">' + PR.esc(i.authors) + "</span>" +
      '<span>' + PR.t("年份") + '</span><span contenteditable="plaintext-only" data-meta="year">' + PR.esc(i.year) + "</span>" +
      '<span>' + PR.t("出处") + '</span><span contenteditable="plaintext-only" data-meta="venue">' + PR.esc(i.venue || i.arxiv) + "</span>" +
      '<span>' + PR.t("链接") + '</span><span contenteditable="plaintext-only" data-meta="url">' + PR.esc(i.url) + "</span>" +
      '<span>DOI</span><span contenteditable="plaintext-only" data-meta="doi" aria-label="DOI" title="' + PR.t("可粘贴 DOI 编号或 doi.org 链接") + '">' + PR.esc(i.doi) + "</span>" +
      "<span>" + PR.t("添加于") + "</span><span>" + PR.esc(PR.relTime(i.added)) + "</span>" + (i.last_opened ? "<span>" + PR.t("上次打開") + "</span><span>" + PR.esc(PR.relTime(i.last_opened)) + "</span>" : "") + "</div>", true) +
      "</div>";
    glance(i);
  };
  /* 讀多久、筆記在哪幾頁、最近寫的：選到這一份才跟伺服器要，記著（筆記數變了再要一次） */
  const seen = new Map(), folds = PR.ls.get("foli-dt-fold", {}) || {};
  const mins = (s) => { const m = Math.round((s || 0) / 60); return m >= 60 ? (m / 60).toFixed(m >= 600 ? 0 : 1).replace(/\.0$/, "") + "h" : m + "m"; };
  const stat = (icon, v, l) => "<div>" + PR.icon(icon, "sm") + "<b>" + v + "</b><small>" + l + "</small></div>";
  function mapHtml(i, g) {
    const n = i.pages || 0, at = Math.max(1, Math.round((i.progress || 0) * n)), top = Math.max(1, ...g.days), any = g.days.some(Boolean);
    let h = "";
    if (n > 1 && n <= 400) { for (let k = 1; k <= n; k++) { const c = g.pages[k]; h += '<a href="/read/' + i.id + "#page=" + k + '" class="' + (c ? "n" : "") + (k <= at && i.progress ? " r" : "") + '" data-tip="' + PR.esc(PR.t("第 {page} 页", { page: k }) + (c ? " · " + PR.t("{n} 条笔记", { n: c[0] }) : "")) + '"' + (c ? ' style="--h:' + Math.min(1, 0.4 + c[0] * 0.15).toFixed(2) + (c[1] ? ";--c:var(--nc-" + c[1] + ")" : "") + '"' : "") + "></a>"; } h = '<div class="dt-map" style="--n:' + n + '">' + h + "</div>"; }
    return h + (any ? '<div class="dt-days" data-tip="' + PR.esc(PR.t("最近四週")) + '">' + g.days.map((s) => '<i style="--h:' + (s ? Math.max(0.12, s / top) : 0).toFixed(2) + '"></i>').join("") + "</div>" : "");
  }
  let asking = "";
  async function glance(i) {
    const g = seen.get(i.id), mark = i.notes + "/" + i.highlights + "/" + (i.last_opened || "");
    if ((g && g.mark === mark) || asking === i.id) return;
    asking = i.id;
    await new Promise((r) => setTimeout(r, g ? 0 : 120));  // 方向鍵一路往下走：停下來的那一份才要
    if (L.selected !== i.id || !(L.inspOpen && L.inspOpen())) { asking = ""; return; }
    try { const x = await PR.api("/api/p/" + i.id + "/glance"); x.mark = mark; seen.set(i.id, x); if (L.selected === i.id) PR.renderDetail(); } catch (e) { /* 沒有也不影響其他的 */ }
    asking = "";
  }

  async function saveMeta(el) {
    const i = L.byId(L.selected);
    const key = el.dataset.meta;
    const val = key === "doi" ? PR.normalizeDoi(el.textContent) : el.textContent.trim();
    if (key === "doi" && val && !/^10\.\d{4,9}\/[^\s{}]+$/.test(val)) {
      PR.toast(PR.t("DOI 格式不正确，请填写 10. 开头的编号或 doi.org 链接"));
      el.textContent = i.doi || "";
      return;
    }
    if (key === "doi") el.textContent = val;
    if ((i[key] || "") === val) return;
    const override = Object.assign({}, { [key]: val });
    await L.patch(i.id, { meta_override: Object.assign({}, i.meta_override || {}, override) });
  }

  const box = PR.$("#detail");
  box.addEventListener("toggle", (e) => { const d = e.target.closest && e.target.closest("[data-fold]"); if (d) { folds[d.dataset.fold] = d.open; PR.ls.set("foli-dt-fold", folds); } }, true);
  box.addEventListener("focusout", (e) => { if (e.target.matches("[data-meta]")) saveMeta(e.target); });
  box.addEventListener("keydown", (e) => {
    if (e.target.matches("[data-meta]") && e.key === "Enter") { e.preventDefault(); e.target.blur(); }
    if (e.target.id === "catInput" && e.key === "Enter" && e.target.value.trim()) { L.addCat(e.target.value, L.selected); e.target.value = ""; }
    if (e.target.id === "catInput" && e.key === "Escape") { e.stopPropagation(); e.target.value = ""; e.target.blur(); }
  });
  /* 新分类：平时是个按钮，点了才变成输入框；没输入就离开，变回按钮 */
  box.addEventListener("focusout", (e) => {
    if (e.target.id !== "catInput" || e.target.value.trim()) return;
    e.target.hidden = true;
    const btn = box.querySelector('[data-d="newcat"]');
    if (btn) btn.hidden = false;
  });
  box.addEventListener("click", async (e) => {
    const i = L.byId(L.selected);
    if (!i) return;
    const cap = e.target.closest("[data-page-cap]");
    if (cap) return PR.handlePageCap(cap, i.id, i.job, () => L.load());
    const st = e.target.closest("[data-status]");
    if (st) return L.patch(i.id, { status: st.dataset.status });
    const ct = e.target.closest("[data-cattoggle]");
    if (ct) return L.toggleInCat(i.id, ct.dataset.cattoggle);
    const d = e.target.closest("[data-d]");
    if (!d) return;
    const act = d.dataset.d;
    if (act === "newcat") { d.hidden = true; const inp = PR.$("#catInput"); inp.hidden = false; inp.focus(); return; }
    if (act === "close") L.setInsp ? L.setInsp(false) : L.select(null);
    else if (act === "star") L.patch(i.id, { starred: !i.starred });
    else if (act === "read") L.openReader(i.id);
    else if (act === "model-settings") PR.openSettings("chat");
    else if (act === "abs") { PR.$("#abs").classList.toggle("open"); d.textContent = PR.$("#abs").classList.contains("open") ? PR.t("收合") : PR.t("展开全文"); }
    else if (act === "xray") PR.openXray({ doc: i.id, title: PR.titles(i).main, tab: "see" });
    else if (act === "cite") PR.menu(d, [
      { label: PR.t("IEEE · 資工、電機領域"), icon: "copy", fn: () => PR.copyCite(i, "ieee").then(() => PR.toast(PR.t("已複製 {name}", { name: "IEEE" }))) },
      { label: PR.t("APA · 英文论文常用"), icon: "copy", fn: () => copy(PR.cite(i, "apa"), PR.t(" APA 引用")) },
      { label: "BibTeX · LaTeX / Overleaf", icon: "copy", fn: () => copy(PR.cite(i, "bibtex"), " BibTeX") },
      { label: PR.t("GB/T 7714 · 中文论文、学位论文"), icon: "copy", fn: () => copy(PR.cite(i, "gb"), PR.t(" GB/T 7714 引用")) },
      { label: PR.t("Zotero RDF · 保留预印本类型"), icon: "download", fn: () => PR.openCiteExport([i], i.title_en || i.title_zh, "zotero") },
      "-",
      { label: PR.t("标题 + 链接 · 发给别人"), icon: "link", fn: () => copy((i.title_zh ? PR.t("{a}（{b}）", { a: i.title_zh, b: i.title_en }) : i.title_en) + "\n" + (i.url || ""), PR.t("标题和链接")) },
    ]);
    else if (act === "more") PR.rowMenu(i.id, d);
    else if (act === "cancel") { await PR.api("/api/p/" + i.id + "/cancel", { method: "POST", body: {} }); L.load(); }
    else if (act === "retry-failed") { await PR.api("/api/p/" + i.id + "/translate", { method: "POST", body: { failed: true } }); PR.toast(PR.t("正在重试")); L.load(); }
    else if (act === "log") { const r = await PR.api("/api/p/" + i.id + "/log"); PR.showText(PR.t("翻译记录"), r.text); }
    else if (act === "translate") { await PR.api("/api/p/" + i.id + "/translate", { method: "POST", body: {} }); PR.toast(PR.t("已开始翻译")); L.load(); }
    else if (act === "translate-en") { await PR.api("/api/p/" + i.id + "/translate", { method: "POST", body: { en: true } }); PR.toast(PR.t("已开始翻译，笔记和划线都保留")); L.load(); }
    else if (act === "read-rest") {
      try {
        await PR.api("/api/p/" + i.id + "/translate", { method: "POST", body: { read: true, ...((i.job || {}).state === "error" ? { scope: i.job.scope || "all" } : {}) } });
        PR.toast(PR.t("已开始整理原文")); L.load();
      } catch (error) { PR.toast(PR.esc(error.message)); }
    }
  });
  async function retranslateAll(i) {
    if (!(await PR.confirm({ title: PR.t("全部重新翻譯"), body: PR.t("会消耗模型额度。你改过的译文、笔记都保留。"), ok: PR.t("重新翻译") }))) return;
    await PR.api("/api/p/" + i.id + "/translate", { method: "POST", body: { pages: "1-" + i.pages } });
    PR.toast(PR.t("已开始重新翻译")); L.load();
  }

  PR.rowMenu = function (id, where) {
    const i = L.byId(id);
    const setStatus = (s) => () => L.patch(id, { status: s });
    PR.menu(where, [
      { label: PR.t("打开阅读"), icon: "book", kbd: "Enter", fn: () => L.openReader(id) },
      { label: PR.t("快速查看"), icon: "eye", kbd: PR.t("空格"), fn: () => PR.quickLook && PR.quickLook.open("paper", id) },
      { label: PR.t("打开原 PDF"), icon: "pdf", fn: () => window.open("/p/" + id + "/source.pdf") },
      "-",
      { label: i.starred ? PR.t("取消星标") : PR.t("加星标"), icon: "star", kbd: "S", fn: () => L.patch(id, { starred: !i.starred }) },
      { label: L.side.pinned.includes("p:" + id) ? PR.t("取消置顶") : PR.t("置顶到侧栏"), icon: "pin", fn: () => L.togglePin("p:" + id) },
      "-",
      ...L.catMenuItems(id),
      "-",
      ...[["unread", PR.t("标为未读")], ["reading", PR.t("标为在读")], ["done", PR.t("标为已读")]].map(([s, label]) => ({ label, checked: (i.status || "unread") === s, fn: setStatus(s) })),
      "-",
      { label: PR.t("复制 BibTeX"), icon: "copy", fn: () => copy(PR.cite(i, "bibtex"), " BibTeX") },
      { label: PR.t("导出离线 HTML（可发给别人）"), icon: "download", fn: () => { PR.toast(PR.t("正在打包…")); location.href = "/api/p/" + id + "/export"; } },
      { label: PR.t("打开所在文件夹"), icon: "folder", fn: () => PR.api("/api/p/" + id + "/reveal", { method: "POST", body: {} }).catch((e) => PR.toast(PR.esc(e.message))) },
      ...(i.cover_custom ? [{ label: PR.t("還原預設封面"), icon: "image", fn: async () => { await PR.api("/api/p/" + id + "/item", { method: "POST", body: { cover: null } }).catch((e) => PR.toast(PR.esc(e.message))); L.load(); } }] : []),  // 自己框過封面的才有（閱讀頁框選 →「設為封面」）
      { label: PR.t("論文分析"), icon: "xray", fn: () => PR.openXray({ doc: id, title: PR.titles(i).main, tab: "see" }) },
      { label: PR.t("講稿"), icon: "talk", fn: () => PR.navigate("/read/" + id + "#talk") },
      ...(PR.openStars && !/^(slides|notes)$/.test(i.kind || "") ? [{ label: PR.t("引用關係"), icon: "graph", fn: () => PR.openStars({ doc: id, title: PR.titles(i).main }) }] : []),
      { label: PR.t("建立測驗"), icon: "todo", fn: () => PR.openExam({ docs: [id], title: PR.titles(i).short }) },
      { label: PR.t("全部重新翻译"), icon: "redo", fn: () => retranslateAll(i) },
      { label: PR.t("翻译记录"), icon: "log", fn: async () => { const r = await PR.api("/api/p/" + id + "/log"); PR.showText(PR.t("翻译记录"), r.text); } },
      { label: PR.t("移到回收站"), icon: "trash", fn: async () => {
        if (!(await PR.confirm({ title: PR.t("移到垃圾桶"), body: PR.t("《{title}》將移到垃圾桶，可隨時還原。", { title: i.title_zh || i.title_en }), ok: PR.t("移到回收站"), danger: true }))) return;
        const r = await PR.api("/api/p/" + id + "/delete", { method: "POST", body: {} }).catch((e) => { PR.toast(PR.t("刪除失敗：") + PR.esc(e.message)); return null; });
        if (!r) return;
        if (L.docsGone) L.docsGone([id]);  // 它開著的分頁一起關掉
        if (L.fadeOut) await L.fadeOut('.row[data-id="' + id + '"]');
        L.select(null); await L.load();
        const name = r && r.trash ? r.trash.split(/[\\/]/).pop() : "";
        PR.toast(PR.t("已移到回收站"), name ? { label: PR.t("撤销"), fn: () => PR.restoreTrash(name) } : null);
      } },
    ]);
  };
})(window.PR);
