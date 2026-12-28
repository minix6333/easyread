/* AI 讀過整份之後的三樣東西（後端 insight.py）：右側「導讀」面板、頁面上的 AI 重點、心智圖（mindmap.js 用同一份資料）。
   導讀（I）：
   - 最上面是整份一句話、先備知識、分成幾個部分（一條分段的進度，讀到哪一段就亮到哪）。
   - 下面一頁一格：小標題、白話講解、和前後怎麼接、讀完該答得出來的問題。捲 PDF，面板自己跟到那一頁。
   - 一格上面：問這頁、存進這一頁的筆記、唸給我聽。
   AI 重點（H）：
   - AI 挑的句子直接亮在頁面上（一字不差的原文，後端核對過才留），六種顏色代表六種意思；底下一條可以只看某一種、調多寡、一句一句往下跳。
   - 點一句：存成我的畫線、問 AI、解釋。和自己的畫線長得不一樣（底是漸淡的、左邊一道色條），一眼分得出來。
   PR.quoteAt 是純函式（tests/test_insight.cjs）：一句原文在這一頁是第幾個字元到第幾個。 */
(function (PR) {
  "use strict";
  const strip = (s) => s.normalize("NFKC").toLowerCase().replace(/[\s\-‐‑‒–—\u00ad\u0002]+/g, "");
  /* chars：[[字, x0,y0,x1,y1]…]；回傳那一句用到的字元編號（找不到回 null） */
  PR.quoteAt = function (chars, quote) {
    const q = strip(String(quote || ""));
    if (!q) return null;
    if (!chars._q) { let t = ""; const map = []; chars.forEach((c, i) => { const s = strip(c[0]); for (let k = 0; k < s.length; k++) map.push(i); t += s; }); Object.defineProperty(chars, "_q", { value: { t, map }, enumerable: false, configurable: true }); }
    const at = chars._q.t.indexOf(q);
    return at < 0 ? null : chars._q.map.slice(at, at + q.length).filter((v, i, a) => !i || v !== a[i - 1]);
  };
  /* 字元 → 一行一個框（同一行、水平接得上就併起來） */
  PR.lineBoxes = function (chars, idx) {
    const out = [];
    for (const k of idx) {
      const [, x0, y0, x1, y1] = chars[k], l = out[out.length - 1], h = y1 - y0;
      if (l && y0 < l[3] - h * 0.4 && y1 > l[1] + h * 0.4 && x0 > l[0] - 0.01 && x0 < l[2] + 0.08) { l[2] = Math.max(l[2], x1); l[1] = Math.min(l[1], y0); l[3] = Math.max(l[3], y1); }
      else out.push([x0, y0, x1, y1]);
    }
    return out;
  };
  if (typeof document === "undefined" || !document.body || !PR.$ || !PR.$(".pv-scroll")) return;
  const S = PR.state, body = document.body, server = () => PR.store.mode === "server", KEY = "easyread-insight";
  const st = Object.assign({ w: 2, off: [] }, PR.ls.get(KEY, null) || {});
  const save = () => PR.ls.set(KEY, { w: st.w, off: st.off });
  let data = null, loading = null;
  const jobs = {};  // kind → {ctrl, n, total}
  const pages = () => ((S.paper || {}).meta || {}).pages || [];
  const pdf = () => PR.pdfMain && PR.pdfMain();
  PR.insight = () => data || {};
  const load = () => loading || (loading = (server() ? PR.api("/api/p/" + PR.pid + "/insight") : Promise.resolve({})).then((d) => (data = d || {}), () => (data = {})));
  PR.loadInsight = load;
  PR.insightBusy = (kind) => jobs[kind] || null;

  /* 請 AI 做：一段一段回來就先畫。kind：guide／skim／map；回傳做好的資料（停掉、失敗回 null） */
  PR.buildInsight = async function (kind, body0) {
    if (jobs[kind]) return null;
    const job = jobs[kind] = { ctrl: new AbortController(), n: 0, total: 0 };
    PR.emit("insight", kind);
    let out = null;
    try {
      const m = PR.chatState ? PR.chatState() : {};
      const r = await fetch("/api/p/" + PR.pid + "/insight/" + kind, { method: "POST", signal: job.ctrl.signal, headers: { "Content-Type": "application/json", "X-Token": PR.token || "" }, body: JSON.stringify(Object.assign({ page: PR.pdfPage ? PR.pdfPage() : 1, model: m.model || PR.ls.get("easyread-chat-model", "") || undefined }, body0 || {})) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "HTTP " + r.status);
      const rd = r.body.getReader(), dec = new TextDecoder();
      let buf = "";
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        for (let i; (i = buf.indexOf("\n")) >= 0;) {
          const line = buf.slice(0, i); buf = buf.slice(i + 1);
          if (!line.trim()) continue;
          const ev = JSON.parse(line);
          if (ev.error && !ev.done) throw new Error(ev.error);
          if (ev.total != null) { job.total = ev.total; if (ev.data) data = Object.assign(data || {}, { [kind]: ev.data }); }
          if (ev.n) job.n = ev.n;
          if (ev.part) merge(kind, ev.part);
          if (ev.done) { data = Object.assign(data || {}, { [kind]: ev.data }); out = ev.data; if (ev.partial) PR.toast(PR.t("有幾頁沒做成，按「接著做」再試一次")); }
          PR.emit("insight", kind);
        }
      }
    } catch (e) { if (e.name !== "AbortError") PR.toast(PR.t("沒做成：{msg}", { msg: PR.esc(e.message) }), null, 6000); }
    delete jobs[kind];
    PR.emit("insight", kind);
    return out;
  };
  PR.stopInsight = (kind) => { if (jobs[kind]) jobs[kind].ctrl.abort(); };
  function merge(kind, part) {
    const d = data[kind] = Object.assign({}, data[kind]);
    if (part.pages) { const by = new Map((d.pages || []).map((x) => [x.p, x])); part.pages.forEach((x) => by.set(x.p, Object.assign({ fresh: true }, x))); d.pages = [...by.values()].sort((a, b) => a.p - b.p); }
    if (part.items) { const by = new Map((d.items || []).map((x) => [x.id, x])); part.items.forEach((x) => by.set(x.id, x)); d.items = [...by.values()].sort((a, b) => a.p - b.p); }
    if (part.gists) d.items = Object.assign({}, d.items, part.gists);
    if (part.one != null) Object.assign(d, { one: part.one, pre: part.pre, parts: part.parts });
  }

  /* ================= 一、導讀面板 ================= */
  const panel = PR.$("#guidepanel");
  const KIND = { idea: ["bulb", PR.t("觀念")], def: ["l-quote", PR.t("定義")], method: ["l-workflow", PR.t("方法")], example: ["l-flask-conical", PR.t("例子")], result: ["l-chart-column", PR.t("結果")], figure: ["image", PR.t("圖表")], exercise: ["l-target", PR.t("練習")], admin: ["page", PR.t("課程資訊")] };
  const FACET = { idea: PR.t("重點"), def: PR.t("定義"), how: PR.t("方法"), res: PR.t("結果"), eg: PR.t("例子"), care: PR.t("注意") };
  PR.SKIM_FACETS = FACET;
  let tab = "pages", at = 0, follow = true;
  const open = () => PR.side === "guide";
  const nowPage = () => (pdf() && PR.pdfPage ? PR.pdfPage() : ((PR.blockById || {})[PR.readingBlock && PR.readingBlock()] || {}).page || 1);
  PR.openGuide = function (which) {
    if (which) tab = which;
    if (open() && !which) return PR.openSide(null);
    PR.openSide("guide");
    render();
    load().then(() => { render(); sync(true); });
  };
  PR.toggleGuide = (on) => { if (on === false) { if (open()) PR.openSide(null); } else if (!open()) PR.openGuide(); };
  const empty = (icon, title, text, act, label) => '<div class="gd-empty"><i class="orb"></i><h3>' + title + "</h3><p>" + text + '</p><button class="btn accent" data-gd="' + act + '">' + PR.icon(icon, "sm") + label + "</button></div>";
  function busyHtml(kind) {
    const j = jobs[kind];
    if (!j) return "";
    return '<div class="gd-busy"><i class="orb busy"></i><span>' + (j.total > 1 ? PR.t("AI 正在讀：{n} / {total} 段", { n: j.n, total: j.total }) : PR.t("AI 正在讀整份…")) + '</span><span class="gd-bar"><i style="transform:scaleX(' + (j.total ? Math.max(0.04, j.n / j.total) : 0.04).toFixed(3) + ')"></i></span><button class="btn icon sm" data-gd="stop" data-k="' + kind + '" title="' + PR.t("停止") + '">' + PR.icon("stop", "sm") + "</button></div>";
  }
  const TABS = () => [["pages", "guide", PR.t("逐頁")], ["skim", "highlighter", PR.t("重點句")], ["map", "mind", PR.t("心智圖")]].concat(PR.figuresHtml ? [["figs", "gallery", PR.t("圖表")]] : []);
  function render() {
    if (!panel || !open()) return;
    const keep = panel.querySelector(".gd-body"), y = keep ? keep.scrollTop : 0, was = panel.dataset.tab;
    panel.dataset.tab = tab;
    panel.innerHTML = '<div class="gd-head"><div class="seg gd-tabs">' + TABS().map(([k, icon, name]) => '<button data-gdt="' + k + '" class="' + (tab === k ? "on" : "") + '" title="' + PR.esc(name) + '">' + PR.icon(icon, "sm") + "<span>" + name + "</span></button>").join("") + "</div>" + headActs() + "</div>" +
      '<div class="gd-body">' + (!data ? '<p class="hint">' + PR.t("加载中…") + "</p>" : tab === "pages" ? pagesHtml() : tab === "skim" ? skimHtml() : tab === "figs" ? PR.figuresHtml() : mapHtml()) + "</div>";
    if (was === tab) panel.querySelector(".gd-body").scrollTop = y;
    if (tab === "map" && PR.drawMindPreview) PR.drawMindPreview(panel.querySelector(".gd-mini"));
    ((data || {}).guide || {}).pages && data.guide.pages.forEach((x) => { if (x.fresh) x.fresh = false; });  // 剛做好的那幾張只滑進來一次
    at = 0;
    mark();
  }
  PR.renderGuide = render;
  function headActs() {
    const g = (data || {}).guide || {}, kind = tab === "pages" ? "guide" : tab;
    if (!data || jobs[kind] || !["pages", "skim", "map"].includes(tab)) return "";
    const has = tab === "pages" ? (g.pages || []).length : tab === "skim" ? (((data.skim || {}).items) || []).length : (data.map || {}).root;
    return has ? '<button class="btn icon sm" data-gd="more" data-k="' + kind + '" title="' + PR.t("更多") + '">' + PR.icon("more", "sm") + "</button>" : "";
  }
  function pagesHtml() {
    const g = data.guide || {}, list = g.pages || [], total = pages().length;
    if (!list.length && !jobs.guide) return empty("sparkle", PR.t("一頁一頁帶你讀"), PR.t("AI 先把整份讀過，再告訴你每一頁在講什麼、怎麼接上一頁、讀完該答得出什麼。"), "guide", PR.t("開始導讀"));
    const part = (g.parts || []).map((p, i) => '<button class="gd-part" data-gp="' + p.a + '" style="flex:' + (p.b - p.a + 1) + '" title="' + PR.esc(p.t + "（" + p.a + "–" + p.b + "）\n" + p.s) + '"><i></i></button>').join("");  // i18n-ok 標點
    const top = g.one ? '<div class="gd-one"><p>' + PR.md(g.one, { cite: false, xref: false }) + "</p>" + ((g.pre || []).length ? '<div class="gd-pre" title="' + PR.esc(PR.t("先備知識：不熟的點一下問 AI")) + '">' + g.pre.map((x) => '<button data-gd="pre" data-q="' + PR.esc(x) + '">' + PR.esc(x) + "</button>").join("") + "</div>" : "") +
      (part ? '<div class="gd-parts">' + part + '</div><div class="gd-pname"></div>' : "") + "</div>" : "";
    const by = new Map(list.map((x) => [x.p, x])), starts = new Map((g.parts || []).map((p) => [p.a, p]));
    let h = "";
    for (let p = 1; p <= total; p++) {
      const x = by.get(p), s = starts.get(p);
      if (s) h += '<h4 class="gd-sec"><span>' + PR.esc(s.t) + "</span><em>" + s.a + "–" + s.b + "</em></h4>";
      if (x) h += card(x); else if (jobs.guide) h += '<div class="gd-c wait" data-gc="' + p + '"><span class="n">' + p + "</span><i></i><i></i></div>";
    }
    const left = total - list.length;
    return busyHtml("guide") + top + '<div class="gd-list">' + h + "</div>" + (left > 0 && !jobs.guide ? '<button class="btn line gd-left" data-gd="guide">' + PR.icon("sparkle", "sm") + PR.t("接著做剩下的 {n} 頁", { n: left }) + "</button>" : "");
  }
  function card(x) {
    const [icon, name] = KIND[x.k] || KIND.idea, md = (s) => PR.md(s || "", { cite: false, xref: false });
    return '<article class="gd-c k-' + x.k + (x.fresh ? " fresh" : "") + '" data-gc="' + x.p + '"><header><span class="n">' + x.p + '</span><b>' + md(x.t) + '</b><span class="k" title="' + PR.esc(name) + '">' + PR.icon(icon, "sm") + "</span></header>" +
      '<div class="more"><p class="s">' + md(x.s) + "</p>" + (x.w ? '<p class="w">' + PR.icon("l-link", "sm") + "<span>" + md(x.w) + "</span></p>" : "") + (x.m ? '<p class="m">' + md(x.m) + "</p>" : "") +
      (x.q ? '<button class="q" data-gd="quiz">' + PR.icon("question", "sm") + "<span>" + md(x.q) + "</span></button>" : "") +
      '<div class="acts"><button data-gd="ask" title="' + PR.t("問這一頁") + '">' + PR.icon("sparkle", "sm") + '</button><button data-gd="note" title="' + PR.t("存進這一頁的筆記") + '">' + PR.icon("notepen", "sm") + '</button><button data-gd="copy" title="' + PR.t("複製") + '">' + PR.icon("copy", "sm") + "</button></div></div></article>";
  }
  function skimHtml() {
    const items = ((data.skim || {}).items) || [];
    if (!items.length && !jobs.skim) return empty("highlighter", PR.t("只看這些句子就抓得到重點"), PR.t("AI 把最值得看的原文挑出來，直接亮在頁面上。六種顏色代表定義、重點、方法、結果、例子、注意。"), "skim", PR.t("幫我畫重點"));
    const vis = items.filter(shown), by = new Map();
    vis.forEach((x) => by.set(x.p, (by.get(x.p) || []).concat(x)));
    return busyHtml("skim") + '<div class="gd-sk">' + [...by].map(([p, xs]) => '<div class="gd-skp" data-gc="' + p + '"><span class="n">' + p + "</span><div>" + xs.map((x) => '<button class="gd-q f-' + x.k + '" data-gq="' + x.id + '" title="' + PR.esc(FACET[x.k]) + '">' + PR.esc(x.q) + "</button>").join("") + "</div></div>").join("") + "</div>";
  }
  function mapHtml() {
    const root = (data.map || {}).root;
    if (!root && !jobs.map) return empty("mind", PR.t("整份變成一張圖"), PR.t("觀念之間怎麼連一眼看完；點一個節點就翻到講它的那一頁，哪一支想看細一點再叫 AI 往下長。"), "map", PR.t("畫心智圖"));
    return busyHtml("map") + (root ? '<button class="gd-mini" data-gd="mind" title="' + PR.esc(PR.t("打開心智圖")) + '"></button>' : "");
  }
  /* 捲到第幾頁：那一格打開、其他收起來，捲到看得到的地方；分段的進度跟著亮 */
  function mark() {
    if (!open()) return;
    const p = nowPage(), g = (data || {}).guide || {};
    if (p === at) return;
    at = p;
    PR.$$("[data-gc]", panel).forEach((c) => { const on = +c.dataset.gc === p; if (c.classList.contains("now") !== on) c.classList.toggle("now", on); });
    (g.parts || []).forEach((x, i) => { const b = PR.$$(".gd-part", panel)[i]; if (b) { b.classList.toggle("now", p >= x.a && p <= x.b); b.firstElementChild.style.transform = "scaleX(" + Math.max(0, Math.min(1, (p - x.a + 1) / (x.b - x.a + 1))).toFixed(3) + ")"; } });
    const cur = (g.parts || []).find((x) => p >= x.a && p <= x.b), nm = panel.querySelector(".gd-pname");
    if (nm && cur) nm.innerHTML = "<b>" + PR.esc(cur.t) + "</b><span>" + PR.esc(cur.s) + "</span>";
  }
  function sync(now) {
    if (!open()) return;
    mark();
    const c = panel.querySelector('[data-gc="' + at + '"]'), b = panel.querySelector(".gd-body");
    if (!c || !b || !follow || b.matches(":hover")) return;
    const y = c.getBoundingClientRect().top - b.getBoundingClientRect().top + b.scrollTop - 54;
    if (now) b.scrollTop = y; else b.scrollTo({ top: y, behavior: "smooth" });
  }
  const syncSoon = PR.debounce(() => sync(false), 160);
  PR.$(".pv-scroll").addEventListener("scroll", syncSoon, { passive: true });
  PR.on("reading", syncSoon);
  PR.on("insight", (kind) => { if (open()) { render(); sync(false); } if (kind === "skim") { index(); drawSkim(); drawBar(); } });
  function go(p) { if (pdf()) { PR.jumpedAt = Date.now(); if (PR.rememberPdfSpot && Math.abs(p - PR.pdfPage()) > 1) PR.rememberPdfSpot(); } if (pdf()) PR.openPage(p); else PR.goToPage(p); }
  if (panel) panel.addEventListener("click", async (e) => {
    const t = e.target.closest("[data-gdt]"), b = e.target.closest("[data-gd]"), part = e.target.closest("[data-gp]"), q = e.target.closest("[data-gq]"), c = e.target.closest("[data-gc]");
    if (t) { tab = t.dataset.gdt; render(); sync(true); return; }
    if (part) return go(+part.dataset.gp);
    if (q) { const x = (data.skim.items || []).find((i) => i.id === q.dataset.gq); if (x) jumpSkim(x); return; }
    const p = c ? +c.dataset.gc : 0, x = p && ((data.guide || {}).pages || []).find((i) => i.p === p);
    if (!b) { if (c && !c.classList.contains("now")) go(p); return; }
    const k = b.dataset.gd;
    if (k === "guide" || k === "skim" || k === "map") { const d = await PR.buildInsight(k); if (d && k === "skim") PR.toggleSkim(true); return; }
    if (k === "stop") return PR.stopInsight(b.dataset.k);
    if (k === "mind") return PR.openMind();
    if (k === "more") return PR.menu(b, [{ label: PR.t("全部重做一次"), icon: "redo2", fn: () => PR.buildInsight(b.dataset.k, { redo: true }) }, { label: tab === "pages" ? PR.t("存成一份筆記") : PR.t("複製全部"), icon: tab === "pages" ? "notes" : "copy", fn: () => (tab === "pages" ? toNote() : copyAll()) }, "-",
      { label: PR.t("丟掉"), icon: "trash", danger: true, fn: async () => { await PR.api("/api/p/" + PR.pid + "/insight/" + b.dataset.k, { method: "POST", body: { op: "forget" } }); data[b.dataset.k] = {}; PR.emit("insight", b.dataset.k); } }]);
    if (k === "pre") return PR.chatAsk({ anchor: "", page: nowPage(), quote: "", draft: PR.t("讀這份之前要先會「{t}」。用最短的篇幅教我：是什麼、一個例子、這份哪裡會用到。", { t: b.dataset.q }) });
    if (!x) return;
    if (k === "ask") return PR.chatAsk({ anchor: "", page: p, quote: "", draft: "" });
    if (k === "quiz") return PR.chatAsk({ anchor: "", page: p, quote: "", text: PR.t("考我這一題，先不要給答案，等我回答再批改：{q}", { q: x.q }) });
    if (k === "copy") { navigator.clipboard.writeText(textOf(x)); return PR.toast(PR.t("已复制"), null, 1200); }
    if (k === "note") {
      const pn = ((S.reader || {}).page_notes || {})[p] || {}, old = pn.body || "";
      PR.commit(Object.assign({ op: "page_note", page: p, body: (old.trim() ? old.trimEnd() + "\n\n" : "") + textOf(x) }, pn.star ? { star: true } : {}));
      return PR.toast(PR.t("存進第 {p} 頁的筆記了", { p }), PR.toggleNotesPanel ? { label: PR.t("去看看"), fn: () => PR.toggleNotesPanel(true, "page") } : null, 3200);
    }
  });
  const textOf = (x) => "**" + x.t + "**\n" + x.s + (x.m ? "\n- " + x.m : "") + (x.q ? "\n- " + PR.t("問自己：") + x.q : "");
  async function toNote() {
    const g = data.guide, m = (S.paper || {}).meta || {}, starts = new Map((g.parts || []).map((p) => [p.a, p]));
    const md = (g.one ? "> " + g.one + "\n\n" : "") + g.pages.map((x) => { const s = starts.get(x.p); return (s ? "## " + s.t + "\n" + s.s + "\n\n" : "") + "### " + x.t + " [p." + x.p + "](/read/" + PR.pid + "#page=" + x.p + ")\n" + x.s + (x.m ? "\n\n**" + x.m + "**" : ""); }).join("\n\n");
    try { const n = await PR.api("/api/notes", { method: "POST", body: { title: (m.short_zh || m.title_zh || m.title_en || "") + " " + PR.t("導讀"), body: md, papers: [PR.pid] } }); if (PR.notesChanged) PR.notesChanged(); PR.toast(PR.t("已存成獨立筆記"), { label: PR.t("打開"), fn: () => PR.navigate("/note/" + n.id) }, 7000); } catch (e) { PR.toast(PR.t("沒建成：{msg}", { msg: PR.esc(e.message) })); }
  }
  function copyAll() { const xs = ((data.skim || {}).items || []).filter(shown); navigator.clipboard.writeText(tab === "skim" ? xs.map((x) => "- " + x.q + " (p." + x.p + ")").join("\n") : PR.mindMarkdown ? PR.mindMarkdown(data.map.root) : ""); PR.toast(PR.t("已复制"), null, 1200); }

  /* ================= 二、頁面上的 AI 重點 ================= */
  let on = false, bar = null, byPage = new Map(), cur = null;
  const shown = (x) => x.w > 3 - st.w && !st.off.includes(x.k);  // st.w：1 只看最關鍵、2 重要的、3 全部
  PR.skimShown = shown;
  function index() { byPage = new Map(); for (const x of (((data || {}).skim || {}).items || [])) byPage.set(x.p, (byPage.get(x.p) || []).concat(x)); }
  PR.keySentences = (p) => byPage.get(p) || [];
  PR.skimOn = () => on;
  PR.toggleSkim = async function (want) {
    want = want == null ? !on : !!want;
    if (want === on) return;
    if (want) {
      await load(); index();
      if (!byPage.size) { PR.openGuide("skim"); if (!jobs.skim) { const d = await PR.buildInsight("skim"); if (!d) return; } index(); }
      if (on || !byPage.size) return;
    }
    on = want; cur = null;
    body.classList.toggle("skim-on", on);
    drawSkim(); drawBar(); PR.emit("tools");
  };
  const pct = (v) => (v * 100).toFixed(3) + "%";
  async function drawPage(n) {
    const e = (PR.pageNodes() || [])[n - 1];
    if (!e) return;
    let box = e.node.querySelector(":scope > .pv-skim");
    const xs = on ? (byPage.get(n) || []).filter(shown) : [];
    if (!xs.length) { if (box) box.remove(); return; }
    const chars = await PR.charsFor(n);
    if (!on || !e.node.isConnected) return;
    const html = xs.map((x) => {
      if (!x.rects) { const idx = PR.quoteAt(chars, x.q); x.rects = idx ? PR.lineBoxes(chars, idx) : []; }
      return x.rects.length ? '<span class="f-' + x.k + (cur === x.id ? " cur" : "") + '" data-sk="' + x.id + '">' + x.rects.map(([x0, y0, x1, y1], i) => '<i' + (i ? "" : ' class="a"') + ' style="left:' + pct(x0) + ";top:" + pct(y0) + ";width:" + pct(x1 - x0) + ";height:" + pct(y1 - y0) + '"></i>').join("") + "</span>" : "";
    }).join("");
    if (!box) { box = PR.el("div", { class: "pv-skim" }); const img = e.node.querySelector(".pv-hl"); img.after(box); }
    if (box.dataset.sig !== html) { box.dataset.sig = html; box.innerHTML = html; }
  }
  function drawSkim() {
    PR.emit("skim");  // 文章裡的那一份（article-plus.js）
    if (!on) { PR.$$(".pv-skim").forEach((b) => b.remove()); return; }
    const p = PR.pdfPage(), near = [];
    for (let i = -3; i <= 4; i++) if (pages()[p + i - 1]) near.push(p + i);
    PR.$$(".pv-page > .pv-skim").forEach((b) => { if (!near.includes(+b.parentElement.dataset.n)) b.remove(); });
    near.forEach(drawPage);
  }
  PR.$(".pv-scroll").addEventListener("scroll", PR.throttle(() => { if (on) drawSkim(); }, 160), { passive: true });
  PR.on("pages-built", () => { if (on) setTimeout(drawSkim, 60); });
  PR.on("text-layer", (n) => { if (on) drawPage(n); });
  const flat = () => [...byPage.keys()].sort((a, b) => a - b).flatMap((p) => byPage.get(p).filter(shown));
  async function jumpSkim(x) {
    cur = x.id;
    if (!pdf()) { const el = document.querySelector('#paper [data-fk="' + x.id + '"]'); if (!el) return go(x.p); if (PR.unseen) PR.unseen(el.closest(".blk")); el.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
    const chars = await PR.charsFor(x.p), idx = x.rects || PR.quoteAt(chars, x.q);
    if (!x.rects) x.rects = idx ? PR.lineBoxes(chars, idx) : [];
    PR.pdfGoto(x.p, x.rects[0] ? x.rects[0][1] : null);
    if (on) { PR.$$(".pv-skim > span").forEach((s) => s.classList.toggle("cur", s.dataset.sk === x.id)); setTimeout(drawSkim, 350); }
  }
  function drawBar() {
    if (!on) { if (bar) { const b = bar; bar = null; b.classList.remove("open"); setTimeout(() => b.remove(), 240); } return; }
    if (!bar) { bar = PR.el("div", { class: "sk-bar" }); (pdf() ? PR.$("#pageview") : body).append(bar); requestAnimationFrame(() => bar && bar.classList.add("open")); }
    const all = ((data.skim || {}).items || []), n = {};
    all.forEach((x) => { if (x.w > 3 - st.w) n[x.k] = (n[x.k] || 0) + 1; });
    bar.innerHTML = Object.entries(FACET).filter(([k]) => all.some((x) => x.k === k)).map(([k, name]) => '<button class="sk-f f-' + k + (st.off.includes(k) ? " off" : "") + '" data-skf="' + k + '" title="' + PR.esc(PR.t("點一下：顯示或不顯示；點兩下：只看這一種")) + '"><i></i>' + name + "<em>" + (n[k] || 0) + "</em></button>").join("") + "<s></s>" +
      '<span class="sk-w" title="' + PR.esc(PR.t("多寡：只看最關鍵的 → 全部")) + '">' + [1, 2, 3].map((w) => '<button data-skw="' + w + '" class="' + (st.w >= w ? "on" : "") + '"><i></i></button>').join("") + "</span><s></s>" +
      '<button data-sks="-1" title="' + PR.esc(PR.t("上一句（⇧⇥）")) + '">' + PR.icon("up", "sm") + '</button><button data-sks="1" title="' + PR.esc(PR.t("下一句（⇥）")) + '">' + PR.icon("down", "sm") + '</button><button data-skx title="' + PR.esc(PR.t("關掉（H）")) + '">' + PR.icon("x", "sm") + "</button>";
  }
  async function step(d) {
    const xs = flat();
    if (!xs.length) return;
    let i = xs.findIndex((x) => x.id === cur);
    if (i < 0) { let p = PR.pdfPage(); if (!pdf()) p = nowPage(); i = d > 0 ? xs.findIndex((x) => x.p >= p) - 1 : xs.findIndex((x) => x.p >= p); if (i < -1) i = xs.length - 2; }
    let j = (i + d + xs.length) % xs.length;
    for (let k = 0; k < 10 && pdf(); k++) {  // AI 抄的句子偶爾和頁面上的字對不起來：跳過，停在下一句真的亮得出來的
      const x = xs[j];
      if (!x.rects) { const chars = await PR.charsFor(x.p), idx = PR.quoteAt(chars, x.q); x.rects = idx ? PR.lineBoxes(chars, idx) : []; }
      if (x.rects.length) break;
      j = (j + d + xs.length) % xs.length;
    }
    jumpSkim(xs[j]);
  }
  let fT = 0;
  document.addEventListener("click", (e) => {
    if (!e.target.closest) return;
    const f = e.target.closest("[data-skf]"), w = e.target.closest("[data-skw]"), s = e.target.closest("[data-sks]");
    if (e.target.closest("[data-skx]")) return PR.toggleSkim(false);
    if (f) {
      const k = f.dataset.skf;
      if (fT) { clearTimeout(fT); fT = 0; const only = Object.keys(FACET).filter((x) => x !== k); st.off = only.every((x) => st.off.includes(x)) ? [] : only; save(); drawSkim(); drawBar(); if (open()) render(); return; }
      fT = setTimeout(() => { fT = 0; st.off = st.off.includes(k) ? st.off.filter((x) => x !== k) : st.off.concat(k); save(); drawSkim(); drawBar(); if (open()) render(); }, 210);
      return;
    }
    if (w) { st.w = +w.dataset.skw; save(); drawSkim(); drawBar(); if (open()) render(); return; }
    if (s) return step(+s.dataset.sks);
  });
  /* 點亮起來的那一句（不吃滑鼠事件，照座標找，選字、畫線照常） */
  document.addEventListener("click", (e) => {
    if (!on || !e.target.closest || String(getSelection()) || body.matches(".ink-mode, .region-mode, .text-mode")) return;
    const pg = e.target.closest("#pageview .pv-page");
    if (!pg || e.target.closest(".pv-sticky, .pv-badge, a, button, textarea, input, .fl, .pt")) return;
    if (PR.pdfNoteAt && PR.pdfNoteAt(e)) return;  // 自己畫的線在上面：照舊
    const r = pg.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height, n = +pg.dataset.n;
    const hit = (byPage.get(n) || []).filter(shown).find((k) => (k.rects || []).some(([x0, y0, x1, y1]) => x >= x0 && x <= x1 && y >= y0 - 0.003 && y <= y1 + 0.003));
    if (!hit) return;
    e.stopPropagation();
    cur = hit.id; PR.$$(".pv-skim > span").forEach((s) => s.classList.toggle("cur", s.dataset.sk === hit.id));
    const note = (color) => { const chars = PR.charsFor(n); chars.then((c) => { const idx = PR.quoteAt(c, hit.q); PR.commit({ op: "note", note: { id: PR.uid("n"), kind: "highlight", side: "pdf", page: n, color, quote: hit.q, rects: hit.rects.map((q) => q.map((v) => +v.toFixed(4))), range: idx ? [idx[0], idx[idx.length - 1] + 1] : undefined, anchor: (PR.blockAt && PR.blockAt((hit.rects[0][0] + hit.rects[0][2]) / 2, (hit.rects[0][1] + hit.rects[0][3]) / 2, n)) || "", body: "", created: PR.nowIso(), updated: PR.nowIso() } }); if (PR.renderPdfMarks) PR.renderPdfMarks(n); }); };
    PR.menu({ x: e.clientX, y: e.clientY }, [{ head: FACET[hit.k] }, { label: PR.t("留下來：變成我的畫線"), icon: "highlighter", fn: () => note({ def: "blue", how: "green", res: "purple", eg: "teal", care: "orange" }[hit.k] || "yellow") }, { label: PR.t("解釋這一句"), icon: "sparkle", fn: () => PR.chatAsk({ anchor: "", page: n, quote: hit.q, text: PR.t("用白話解釋這一句，它在整份裡為什麼重要？") }) }, { label: PR.t("問別的…"), icon: "l-message-circle", fn: () => PR.chatAsk({ anchor: "", page: n, quote: hit.q }) }, { label: PR.t("複製"), icon: "copy", fn: () => navigator.clipboard.writeText(hit.q) }]);
  }, true);
  document.addEventListener("keydown", (e) => {
    if (!on || e.metaKey || e.ctrlKey || e.altKey || (e.target.closest && e.target.closest("textarea, input, [contenteditable]")) || (PR.presenting && PR.presenting()) || (PR.wallOpen && PR.wallOpen())) return;
    if (e.key === "Tab") { e.preventDefault(); e.stopImmediatePropagation(); step(e.shiftKey ? -1 : 1); }
  }, true);
  if (server()) setTimeout(() => load().then(index), 1200);  // 頁面牆的「AI 重點」要知道哪幾頁有
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR);
