/* 文章模式的進階讀法：
   - 左右並排：原文在左、譯文在右，一段對一段（雙語旁邊的 ▾，或按 B 換到雙語再選）。
   - 精簡檢視（K 旁邊那顆「精簡」）：AI 替每一段寫一句話。「眉批」是那句話放在段落上面；「收合」是整篇只剩這些句子，
     一兩個畫面看完一篇，想細看哪一段就點開。
   - AI 重點（H）在文章裡也看得到：原文那一句和對應的譯文那一句一起亮。
   - 公式點一下：用到的符號各是什麼（術語表裡有的）、複製 TeX、請 AI 解釋。
   - 左緣的章節脊：一節一個刻度，讀過的亮著；滑鼠靠近就展開成目錄，點了跳過去。
   - 頁碼（p.4）滑過去：原 PDF 那一塊長什麼樣。頂欄的「現在讀到哪」多一個「還要幾分鐘」。
   PR.minutesLeft、PR.symbolsIn 是純函式（tests/test_article.cjs）。 */
(function (PR) {
  "use strict";
  /* 還要讀多久（分鐘）：中日韓一分鐘 420 字、英文一分鐘 210 個詞；公式一條算 20 秒 */
  PR.minutesLeft = function (texts) {
    let s = 0;
    for (const t of texts) {
      const x = String(t || ""), math = (x.match(/\$[^$]+\$/g) || []).length, y = x.replace(/\$[^$]+\$/g, " "), cjk = (y.match(/[㐀-鿿぀-ヿ가-힯]/g) || []).length;
      s += cjk / 420 + (y.replace(/[㐀-鿿぀-ヿ가-힯]/g, " ").match(/[A-Za-z][A-Za-z'’-]*/g) || []).length / 210 + math * 0.06;
    }
    return s;
  };
  /* 一條公式用到術語表裡的哪些符號；長的先認（x_t 認到了就不再算 x） */
  PR.symbolsIn = function (tex, symbols) {
    const norm = (s) => String(s || "").replace(/\\(?:left|right|mathrm|mathbf|mathcal|boldsymbol|bm|text|displaystyle|,|;|!|quad)\b/g, "").replace(/[{}\s]/g, "");
    let rest = " " + norm(tex) + " ";
    const out = [];
    for (const x of symbols.slice().sort((a, b) => norm(b.t).length - norm(a.t).length)) {
      const k = norm(x.t).replace(/\(.*\)$/, "");
      if (!k) continue;
      let i = rest.indexOf(k), hit = false;
      while (i >= 0) {
        const before = rest[i - 1], after = rest[i + k.length], word = /[A-Za-z]/;
        if (!(word.test(k[0]) && word.test(before || "") && k.length === 1 && before !== undefined && /\\[A-Za-z]*$/.test(rest.slice(0, i))) && !(/\\[A-Za-z]+$/.test(k) && word.test(after || ""))) { hit = true; rest = rest.slice(0, i) + "\u0000".repeat(k.length) + rest.slice(i + k.length); }
        i = rest.indexOf(k, i + 1);
      }
      if (hit) out.push(x);
    }
    return out;
  };
  if (typeof document === "undefined" || !document.body || !PR.$ || !PR.$("#paper")) return;
  const S = PR.state, body = document.body, paper = PR.$("#paper"), KEY = "easyread-article";
  const st = Object.assign({ cols: false, gist: "" }, PR.ls.get(KEY, null) || {});
  const save = () => PR.ls.set(KEY, st);
  const article = () => !(PR.pdfMain && PR.pdfMain()) || (PR.articleOpen && PR.articleOpen());
  const main = () => !(PR.pdfMain && PR.pdfMain());

  /* ---------- 左右並排 ---------- */
  function pairs() { PR.$$(".paired-translation", paper).forEach((z) => z.parentElement.classList.add("duo")); body.classList.toggle("view-cols", !!st.cols && PR.prefs.mode === "bi"); }
  PR.biCols = () => !!st.cols;
  PR.setBiCols = function (on) {
    st.cols = !!on; save();
    const el = PR.readingBlock && document.getElementById("b-" + PR.readingBlock()), y = el && el.getBoundingClientRect().top;
    const go = () => { if (PR.prefs.mode !== "bi" && on) PR.setPref("mode", "bi"); pairs(); PR.fitWide && PR.fitWide(); PR.refitMargin && PR.refitMargin(); if (el && el.isConnected) window.scrollBy(0, el.getBoundingClientRect().top - y); };  // 正在讀的那一段留在原地
    if (PR.morph && PR.sideMotion !== false) PR.morph(go, { type: "view" }); else go();
  };
  const om = PR.$("#orderMenu");
  if (om) new MutationObserver(() => {  // 雙語的順序選單多一個「左右並排」
    if (om.querySelector("[data-cols]") || !om.firstElementChild) return;
    const on = st.cols && PR.prefs.mode === "bi";
    om.insertAdjacentHTML("beforeend", '<hr><button role="menuitemcheckbox" aria-checked="' + on + '" data-cols><span class="tick">' + (on ? PR.icon("check", "sm") : "") + "</span>" + PR.t("左右並排") + "</button>");
  }).observe(om, { childList: true });
  if (om) om.addEventListener("click", (e) => { if (e.target.closest("[data-cols]")) { PR.toggleOrderMenu(false); PR.setBiCols(!(st.cols && PR.prefs.mode === "bi")); } });
  PR.on("rendered", pairs); PR.on("block-rendered", pairs);

  /* ---------- 精簡檢視 ---------- */
  let bar = null;
  const gists = () => (PR.insight && (PR.insight().gist || {}).items) || {};
  PR.gistOn = () => st.gist || "";
  function drawGist() {
    const g = gists(), mode = article() ? st.gist : "";
    body.classList.toggle("gist-note", mode === "note"); body.classList.toggle("gist-fold", mode === "fold");
    PR.$$(".blk > .gist", paper).forEach((e) => { if (!mode || !g[e.parentElement.dataset.id]) e.remove(); });
    if (mode) for (const id in g) {
      const b = document.getElementById("b-" + id);
      if (!b) continue;
      let e = b.querySelector(":scope > .gist");
      if (!e) { e = PR.el("button", { class: "gist", type: "button" }); b.prepend(e); }
      if (e.dataset.t !== g[id]) { e.dataset.t = g[id]; e.innerHTML = PR.md(g[id], { cite: false, xref: false }); }
    }
    drawBar();
  }
  function drawBar() {
    const mode = article() ? st.gist : "", j = PR.insightBusy && PR.insightBusy("gist");
    if (!mode && !j) { if (bar) { const b = bar; bar = null; b.classList.remove("open"); setTimeout(() => b.remove(), 240); } return; }
    if (!bar) { bar = PR.el("div", { class: "gist-bar" }); body.append(bar); requestAnimationFrame(() => bar && bar.classList.add("open")); }
    const b = (k, name, title) => '<button data-gm="' + k + '" class="' + (mode === k ? "on" : "") + '" title="' + PR.esc(title) + '">' + name + "</button>";
    bar.innerHTML = j ? '<i class="orb busy"></i><span>' + (j.total > 1 ? PR.t("AI 正在讀：{n} / {total} 段", { n: j.n, total: j.total }) : PR.t("AI 正在讀整份…")) + '</span><button data-gm="stop" title="' + PR.t("停止") + '">' + PR.icon("stop", "sm") + "</button>"
      : b("note", PR.t("眉批"), PR.t("每段上面一句話")) + b("fold", PR.t("收合"), PR.t("整篇只剩每段一句話，點開才看全文")) + '<button data-gm="more" title="' + PR.t("更多") + '">' + PR.icon("more", "sm") + '</button><button data-gm="" title="' + PR.t("關掉") + '">' + PR.icon("x", "sm") + "</button>";
  }
  function setGist(mode) {
    const keep = PR.readingBlock && document.getElementById("b-" + PR.readingBlock()), y = keep && keep.getBoundingClientRect().top;
    st.gist = mode; save();
    PR.$$(".blk.gist-open", paper).forEach((b) => b.classList.remove("gist-open"));
    drawGist();
    if (keep && keep.isConnected) window.scrollBy(0, keep.getBoundingClientRect().top - y);  // 收合、展開：正在讀的那一段留在原地
    PR.refitMargin && PR.refitMargin();
    PR.emit("tools");
  }
  PR.toggleGist = async function (mode) {
    if (st.gist && !mode) return setGist("");
    await PR.loadInsight();
    if (!Object.keys(gists()).length) { if (PR.insightBusy("gist")) return; st.gist = mode || "note"; const p = PR.buildInsight("gist"); drawBar(); const d = await p; if (!d) { st.gist = ""; save(); return drawGist(); } }
    setGist(mode || "note");
  };
  PR.on("insight", (k) => { if (k === "gist") drawGist(); if (k === "skim") artSkim(); });
  document.addEventListener("click", (e) => {
    const m = e.target.closest && e.target.closest("[data-gm]"), g = e.target.closest && e.target.closest(".blk > .gist");
    if (m) { const k = m.dataset.gm; if (k === "stop") return PR.stopInsight("gist"); if (k === "more") return PR.menu(m, [{ label: PR.t("全部重做一次"), icon: "redo2", fn: () => PR.buildInsight("gist", { redo: true }) }, { label: PR.t("複製這份摘要"), icon: "copy", fn: () => { const g0 = gists(), out = []; for (const b of S.paper.blocks) { if (b.type === "heading") out.push("\n## " + PR.plain(PR.textFor(b.id) || b.zh || b.en || "")); else if (g0[b.id]) out.push("- " + g0[b.id]); } navigator.clipboard.writeText(out.join("\n").trim()).then(() => PR.toast(PR.t("已复制"), null, 1200)); } }]); return setGist(k); }
    if (g && st.gist === "fold") { e.stopPropagation(); const b = g.parentElement, on = b.classList.toggle("gist-open"); if (on && b.animate) PR.$$(":scope > :not(.gist)", b).forEach((x) => x.animate([{ opacity: 0, translate: "0 -8px" }, { opacity: 1, translate: "0 0" }], { duration: 260, easing: "cubic-bezier(.22,1,.3,1)" })); PR.refitMargin && PR.refitMargin(); }
  }, true);

  /* ---------- AI 重點：文章裡也亮 ---------- */
  const strip = (s) => String(s || "").normalize("NFKC").toLowerCase().replace(/\$[^$]*\$|[^\p{L}\p{N}]+/gu, "");
  let placed = null;
  function place() {  // 每一句重點落在哪一段的第幾句（原文比對；只算一次）
    const items = ((PR.insight().skim || {}).items) || [], byPage = new Map(), out = [];
    for (const b of S.paper.blocks || []) if (b.type === "para" || b.type === "list") { const k = b.page || 0; byPage.set(k, (byPage.get(k) || []).concat(b)); }
    for (const x of items) {
      const q = strip(x.q), near = [x.p, x.p - 1, x.p + 1].flatMap((p) => byPage.get(p) || []);
      if (q.length < 10) continue;
      for (const b of near) {
        const keys = b.type === "para" ? [[b.id, b.en]] : (b.items || []).map((it, i) => [b.id + "#" + i, it && it.en]), hit = keys.find(([, en]) => strip(en).includes(q.slice(0, 80)));
        if (!hit) continue;
        const al = PR.alignOf(hit[0]), en = hit[1];
        let from = -1, to = -1;
        if (al) { let prev = 0, acc = ""; al.forEach(([end], i) => { const a = acc.length; acc += strip(en.slice(prev, end)); prev = end; const at = strip(en).indexOf(q.slice(0, 80)); if (from < 0 && acc.length > at) from = i; if (a < at + q.length) to = i; }); }
        out.push({ x, key: hit[0], from, to });
        break;
      }
    }
    return out;
  }
  function artSkim() {
    PR.$$("[data-fk]", paper).forEach((e) => { e.removeAttribute("data-fk"); e.classList.remove("f-idea", "f-def", "f-how", "f-res", "f-eg", "f-care"); });
    if (!PR.skimOn || !PR.skimOn() || !article() || !S.paper) return;
    placed = placed && placed.n === (((PR.insight().skim || {}).items) || []).length ? placed : Object.assign(place(), { n: (((PR.insight().skim || {}).items) || []).length });
    for (const { x, key, from, to } of placed) {
      if (PR.skimShown && !PR.skimShown(x)) continue;
      const zh = paper.querySelector('.zh[data-key="' + CSS.escape(key) + '"]');
      if (!zh) continue;
      for (const el of [zh, PR.enOfZh(zh)].filter(Boolean)) {
        const ss = from >= 0 ? PR.$$(".snt", el).filter((s) => +s.dataset.s >= from && +s.dataset.s <= to) : [];
        (ss.length ? ss : [el]).forEach((s) => { s.dataset.fk = x.id; s.classList.add("f-" + x.k); });
      }
    }
  }
  PR.on("skim", artSkim); PR.on("rendered", () => setTimeout(() => { artSkim(); drawGist(); spine(); }, 0)); PR.on("block-rendered", () => { artSkim(); drawGist(); });

  /* ---------- 公式解讀卡 ---------- */
  let lex = null;
  const texOf = (k) => { const a = k.querySelector('annotation[encoding="application/x-tex"]'); return a ? a.textContent.trim() : ""; };
  paper.addEventListener("click", async (e) => {
    const k = e.target.closest(".katex");
    if (!k || String(getSelection()) || e.target.closest("a, button")) return;
    const tex = texOf(k);
    if (!tex || tex.length < 2) return;
    e.stopPropagation();
    if (!lex && PR.store.mode === "server") lex = await PR.api("/api/p/" + PR.pid + "/lexicon").then((d) => d.items || [], () => []);
    const syms = PR.symbolsIn(tex, (lex || []).filter((x) => x.k === "symbol")).slice(0, 10), blk = k.closest(".blk"), can = PR.canChat && PR.canChat() && PR.feature("chat");
    PR.popover(k, '<div class="fxp"><div class="fxp-big">' + PR.tex(tex, true) + "</div>" + (syms.length ? '<dl class="fxp-s">' + syms.map((x) => "<dt>" + PR.tex(x.t, false) + "</dt><dd>" + PR.esc(x.def) + (x.page ? ' <button data-fx="page" data-p="' + x.page + '">p.' + x.page + "</button>" : "") + "</dd>").join("") + "</dl>" : "") +
      '<div class="fxp-do">' + (can ? '<button data-fx="ask">' + PR.icon("sparkle", "sm") + PR.t("解釋這條") + '</button><button data-fx="derive">' + PR.icon("formula", "sm") + PR.t("推導") + "</button>" : "") + '<button data-fx="copy">' + PR.icon("copy", "sm") + "TeX</button></div></div>", { sticky: true });
    const pop = PR.$("#popover");
    pop.onclick = (ev) => {
      const b = ev.target.closest("[data-fx]");
      if (!b) return;
      ev.stopPropagation(); PR.hidePopover();
      const id = (blk || { dataset: {} }).dataset.id || "", kind = b.dataset.fx;
      if (kind === "copy") return navigator.clipboard.writeText(tex).then(() => PR.toast(PR.t("已复制"), null, 1200));
      if (kind === "page") return PR.goToPage(+b.dataset.p);
      PR.chatAsk({ anchor: id, quote: "$" + tex + "$", text: kind === "derive" ? PR.t("把這條式子一步一步推給我看。") : PR.t("這條式子在算什麼？每一項是什麼意思？") });
    };
  });

  /* ---------- 原版面預覽：滑過頁碼 ---------- */
  let hoverT = 0;
  paper.addEventListener("mouseover", (e) => {
    const m = e.target.closest(".pgmark");
    clearTimeout(hoverT);
    if (!m) return;
    if (m.title) { m.setAttribute("aria-label", m.title); m.removeAttribute("title"); }  // 預覽出來就不用再一個小提示疊在上面
    hoverT = setTimeout(() => {
      const id = m.closest(".blk").dataset.id, L = (S.layout || {})[id], b = PR.blockById[id] || {}, page = (L && L.page) || b.page;
      if (!page) return;
      const box = L && L.box, r = box ? [0.04, Math.max(0, box[1] - 0.05), 0.96, Math.min(1, Math.max(box[3] + 0.05, box[1] + 0.24))] : [0, 0, 1, 0.5];
      PR.popover(m, '<div class="pg-peek">' + PR.clipHtml({ page, region: r }, 300) + "<span>p." + page + "</span></div>");
    }, 260);
  });
  paper.addEventListener("mouseout", (e) => { if (e.target.closest(".pgmark")) { clearTimeout(hoverT); PR.hidePopoverSoon && PR.hidePopoverSoon(); } });

  /* ---------- 章節脊 ---------- */
  const rail = PR.el("nav", { class: "spine", "aria-label": PR.t("目录") });
  body.append(rail);
  function spine() {
    const hs = (PR.headings || []).filter((h) => h.level <= 2 || !h.level);
    rail.hidden = hs.length < 3;
    rail.innerHTML = hs.map((h) => '<button data-sp="' + PR.esc(h.id) + '" class="l' + (h.level || 1) + '"><i></i><span>' + (h.num ? "<b>" + PR.esc(h.num) + "</b>" : "") + PR.esc(PR.plain(PR.textFor(h.id) || h.zh || h.en || "")) + "</span></button>").join("");
    tick();
  }
  function tick() {
    if (!S.paper) return;
    const now = PR.currentHeading && PR.currentHeading(), all = PR.$$("[data-sp]", rail);
    let at = all.findIndex((b) => b.dataset.sp === now);
    if (at < 0 && now) { const o = PR.order[now]; all.forEach((b, i) => { if (PR.order[b.dataset.sp] <= o) at = i; }); }
    all.forEach((b, i) => { b.classList.toggle("read", i < at); b.classList.toggle("on", i === at); });
    // 還要讀多久：從現在這一段到最後（不算參考文獻、附錄）
    const w = PR.$("#where");
    if (!w || !main()) return;
    const id = PR.readingBlock(), bs = S.paper.blocks || [], from = bs.findIndex((b) => b.id === id);
    let stop = bs.findIndex((b) => b.type === "references" || (b.type === "heading" && b.appendix));
    if (stop < 0) stop = bs.length;
    const en = PR.readingView && PR.readingView() === "original", m = from >= 0 && from < stop ? PR.minutesLeft(bs.slice(from, stop).filter((b) => b.type === "para" || b.type === "list").map((b) => (b.type === "list" ? (b.items || []).map((x) => (x && (en ? x.en : x.zh || x.en)) || "").join(" ") : en ? b.en : b.zh || b.en))) : 0;
    let e = w.querySelector(".wl");
    if (m < 0.8) { if (e) e.remove(); return; }
    const t = PR.t("還要 {n} 分", { n: Math.round(m) });
    if (!e) { e = PR.el("span", { class: "wl" }); w.append(e); }
    if (e.textContent !== t) e.textContent = t;
  }
  rail.addEventListener("click", (e) => { const b = e.target.closest("[data-sp]"); if (b) PR.jumpTo("b-" + b.dataset.sp); });
  PR.on("reading", () => setTimeout(tick, 0));
  window.addEventListener("scroll", PR.debounce(tick, 180), { passive: true });  // 停下來再對一次（換並排、收合之後位置變了，沒有換段的事件）
  new MutationObserver(() => { if (body.dataset.apMain !== String(main())) { body.dataset.apMain = main(); drawGist(); artSkim(); } }).observe(body, { attributes: true, attributeFilter: ["class"] });
  if (PR.store.mode === "server" && st.gist) PR.loadInsight().then(drawGist);
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR);
