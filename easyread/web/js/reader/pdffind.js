/* 在文件裡找字（⌘F）：Enter 下一個、Shift+Enter 上一個、Esc 關掉。PDF 和文章都能找，看現在讀的是哪一邊。
   文章：找排好的字（譯文、原文都找，畫面上看不到的那一種不找），用 CSS Highlight 標出來，不動 DOM。
   用的是抽取的字元（和文字層同一份）：每一頁按閱讀順序串成文字再比對（不分大小寫、行尾斷字接回去），
   找到的地方按字元框畫出來。各頁的字元資料第一次搜尋時才載入，之後留著。 */
(function (PR) {
  "use strict";
  const S = PR.state;
  const SKIP = "svg, script, style, button, textarea, input, .katex", BOX = "p, li, td, th, h1, h2, h3, h4, h5, figcaption, summary, .zh, .en, .caption, .sub, .paper-head > *";
  const marks = typeof window !== "undefined" && window.CSS && CSS.highlights && typeof Highlight !== "undefined";
  const index = {};  // 頁碼 → { low: 小寫文字, map: [字元編號 | -1], seg: [第幾行], chars }
  let bar = null, hits = [], cur = -1, token = 0, side = "pdf", seen = null;

  /* 一串字接起來找：parts 是 [第幾段, 文字]，換段就隔開（不會把兩段接成一個不存在的詞）。回傳每一處的 [哪一節, 從哪, 哪一節, 到哪] */
  PR.findText = function (parts, q) {
    let text = "", last = null;
    const at = [], out = [];
    parts.forEach(([box, s], k) => { if (last !== null && box !== last) text += "\n"; last = box; at.push([text.length, k]); text += s; });
    let low = text.toLowerCase();
    if (low.length !== text.length) low = text;
    const where = (i, end) => { let a = 0, b = at.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (end ? at[m][0] < i : at[m][0] <= i) a = m; else b = m - 1; } return [at[a][1], i - at[a][0]]; };
    for (let i = low.indexOf(q); i >= 0 && out.length < 2000; i = low.indexOf(q, i + Math.max(1, q.length))) { const x = where(i), y = where(i + q.length, true); out.push([x[0], x[1], y[0], y[1]]); }
    return out;
  };
  const pageCount = () => ((S.paper.meta || {}).pages || []).length;
  const SOFT = /[\u0002­]/;

  async function pageIndex(n) {
    if (index[n]) return index[n];
    const { chars, segs } = await PR.pageSegs(n);
    let low = "";
    const map = [], seg = [];
    const push = (ch, i, k) => { for (const u of ch) { const l = u.toLowerCase(); low += l.length === u.length ? l : u; for (let j = 0; j < u.length; j++) { map.push(i); seg.push(k); } } };
    segs.forEach((s, k) => {
      s.items.forEach((i) => (i < 0 ? push(" ", -1, k) : SOFT.test(chars[i][0]) ? null : push(chars[i][0], i, k)));
      const last = s.items[s.items.length - 1];
      const lastCh = last >= 0 ? chars[last][0] : "";
      const next = segs[k + 1], nextCh = next && next.items[0] >= 0 ? chars[next.items[0]][0] : "";
      if (SOFT.test(lastCh) || (lastCh === "-" && /[a-z]/.test(nextCh))) return;  // 行尾斷字：直接接下一行
      push(" ", -1, k);
    });
    return (index[n] = { low, map, seg, chars });
  }

  /* 文章裡每一處：一段一段看，藏著的（只看譯文時的原文、收合的圖內文字）跳過 */
  function inArticle(q) {
    const out = [], shown = new Map(), see = (el) => { if (!shown.has(el)) shown.set(el, !el.checkVisibility || el.checkVisibility()); return shown.get(el); };
    PR.$$("#paper > *").forEach((blk, k) => {
      const nodes = [], w = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT, { acceptNode: (n) => { const p = n.parentElement; return p.closest(SKIP) || !see(p.closest(BOX) || blk) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
      for (let n = w.nextNode(); n; n = w.nextNode()) nodes.push(n);
      for (const [a, i, b, j] of PR.findText(nodes.map((n) => [n.parentElement.closest(BOX) || blk, n.nodeValue]), q)) { const r = document.createRange(); r.setStart(nodes[a], i); r.setEnd(nodes[b], j); out.push({ blk: k, range: r }); }
    });
    return out;
  }
  function count() { const n = bar && bar.querySelector(".n"); if (n) n.textContent = hits.length ? cur + 1 + " / " + hits.length : bar.querySelector("input").value.trim() ? PR.t("找不到") : ""; }
  function wipe() { if (marks) { CSS.highlights.delete("art-find"); CSS.highlights.delete("art-find-cur"); } (PR.pageNodes ? PR.pageNodes() : []).forEach((entry) => { if (entry.find) entry.find.innerHTML = ""; }); }

  function paint() {
    if (side === "text") {
      CSS.highlights.set("art-find", new Highlight(...hits.map((h) => h.range)));
      if (hits[cur]) CSS.highlights.set("art-find-cur", new Highlight(hits[cur].range)); else CSS.highlights.delete("art-find-cur");
      return count();
    }
    const nodes = PR.pageNodes ? PR.pageNodes() : [];
    const by = {};
    hits.forEach((h, i) => (by[h.page] = by[h.page] || []).push(i));
    nodes.forEach((entry, k) => {
      const list = by[k + 1];
      if (!list) { if (entry.find) entry.find.innerHTML = ""; return; }
      if (!entry.find) { entry.find = document.createElement("div"); entry.find.className = "pv-find"; entry.node.append(entry.find); }
      entry.find.innerHTML = list.map((i) => hits[i].rects.map(([x0, y0, x1, y1]) => '<div class="pv-hit' + (i === cur ? " cur" : "") + '" style="left:' + (x0 * 100).toFixed(3) + "%;top:" + (y0 * 100).toFixed(3) +
        "%;width:" + ((x1 - x0) * 100).toFixed(3) + "%;height:" + ((y1 - y0) * 100).toFixed(3) + '%"></div>').join("")).join("");
    });
    count();
  }
  /* 文章捲到那一處。還沒捲到的段落瀏覽器先不排版，位置是估的：到了再對一次 */
  function reach(range, again) {
    const r = range.getBoundingClientRect(), top = 96, low = innerHeight - 110;
    if (r.top < top || r.bottom > low) window.scrollBy(0, r.top - innerHeight * 0.38);
    if (again) requestAnimationFrame(() => requestAnimationFrame(() => { if (hits[cur] && hits[cur].range === range) reach(range, again - 1); }));
  }
  function go(d) {
    if (!hits.length) return;
    cur = (cur + d + hits.length) % hits.length;
    paint();
    if (side === "text") return reach(hits[cur].range, 2);
    const el = PR.$(".pv-hit.cur");
    if (el) el.scrollIntoView({ block: "center", behavior: "auto" });
  }
  async function search(text) {
    const mine = ++token;
    const q = text.trim().toLowerCase();
    hits = []; cur = -1;
    if (!q) return paint();
    if (side === "text") {
      const kids = PR.$$("#paper > *"), from = kids.findIndex((b) => b.getBoundingClientRect().bottom > 90);
      hits = inArticle(q);
      const first = hits.findIndex((h) => h.blk >= from);
      cur = (first >= 0 ? first : 0) - 1;
      if (hits.length) go(1); else paint();
      return;
    }
    const n = bar.querySelector(".n");
    if (n) n.innerHTML = '<span class="spin"></span>';
    const found = [];
    for (let p = 1; p <= pageCount(); p++) {
      const ix = await pageIndex(p);
      if (mine !== token) return;
      for (let at = ix.low.indexOf(q); at >= 0 && found.length < 2000; at = ix.low.indexOf(q, at + Math.max(1, q.length))) {
        const rects = [];
        let line = -1, box = null;
        for (let j = at; j < at + q.length; j++) {
          const i = ix.map[j];
          if (i < 0) continue;
          const c = ix.chars[i];
          if (ix.seg[j] !== line || !box) { box = [c[1], c[2], c[3], c[4]]; rects.push(box); line = ix.seg[j]; }
          else { box[0] = Math.min(box[0], c[1]); box[1] = Math.min(box[1], c[2]); box[2] = Math.max(box[2], c[3]); box[3] = Math.max(box[3], c[4]); }
        }
        if (rects.length) found.push({ page: p, rects });
      }
    }
    hits = found;
    // 從現在看的這一頁開始往後找第一個
    const here = PR.pdfPage ? PR.pdfPage() : 1;
    const first = hits.findIndex((h) => h.page >= here);
    cur = (first >= 0 ? first : 0) - 1;
    if (hits.length) go(1); else paint();
  }
  const searchSoon = PR.debounce((v) => search(v), 220);

  PR.findOpen = () => !!bar;
  /* 現在該找哪一邊：只看得到一邊就是那一邊；兩邊都開著，看選取的字、或最後點的是哪一邊。指定了詞（從頁碼跳過來的）以 PDF 為主 */
  function whichSide(given) {
    const main = !!(PR.pdfMain && PR.pdfMain()), pdf = main || (PR.side === "pages" && PR.pageNodes && PR.pageNodes().length > 0), text = marks && (!main || !!(PR.articleOpen && PR.articleOpen())) && !!PR.$("#paper > *");
    if (!pdf || !text) return pdf ? "pdf" : text ? "text" : "";
    if (given) return "pdf";
    const s = window.getSelection(), n = s && !s.isCollapsed ? s.anchorNode : null, el = n && (n.nodeType === 1 ? n : n.parentElement);
    if (el && el.closest("#pageview")) return "pdf";
    if (el && el.closest("#paper")) return "text";
    return PR.pdfFocus ? "pdf" : main ? "pdf" : "text";
  }
  /* text：直接找這個詞（從別處跳過來的：全文搜尋的結果、筆記裡的出處連結）；不給就是平常的 ⌘F */
  PR.openFind = function (text) {
    const to = whichSide(typeof text === "string" && text.trim());
    if (!to) return false;
    if (bar && to !== side) PR.closeFind();
    side = to;
    if (!bar) {
      bar = PR.el("div", { id: "findbar" }, PR.icon("search", "sm") + '<input placeholder="' + PR.esc(PR.t("搜尋這份文件")) + '"><span class="n"></span>' +
        '<button data-f="prev" title="' + PR.esc(PR.t("上一個（Shift+Enter）")) + '">' + PR.icon("back", "sm") + '</button><button data-f="next" title="' + PR.esc(PR.t("下一個（Enter）")) + '">' + PR.icon("next", "sm") +
        '</button><button data-f="close" title="' + PR.esc(PR.t("关闭")) + '">' + PR.icon("x", "sm") + "</button>");
      if (side === "text") {  // 文章的搜尋列對齊頂欄的右邊（右邊的面板開著時跟著往左）
        bar.classList.add("at-text"); document.body.append(bar);
        const top = PR.$("#bar") || PR.$("#stage"), put = () => { if (bar) bar.style.right = Math.max(14, innerWidth - top.getBoundingClientRect().right + 14) + "px"; };
        const redo = PR.debounce(() => { if (!bar || side !== "text") return; const q = bar.querySelector("input").value.trim().toLowerCase(), k = cur; if (!q) return; hits = inArticle(q); cur = Math.min(k, hits.length - 1); paint(); }, 160);
        put();
        const mo = new MutationObserver(redo), ro = new ResizeObserver(put);  // 換成只看譯文、畫了線、改了字：重找一次，停在原來那一處
        mo.observe(PR.$("#paper"), { childList: true, subtree: true, characterData: true }); mo.observe(document.body, { attributes: true, attributeFilter: ["class"] }); ro.observe(top); ro.observe(PR.$("#stage"));
        seen = () => { mo.disconnect(); ro.disconnect(); };
      } else PR.$("#pageview").append(bar);
      bar.addEventListener("input", (e) => searchSoon(e.target.value));
      bar.addEventListener("click", (e) => { const b = e.target.closest("[data-f]"); if (!b) return; b.dataset.f === "close" ? PR.closeFind() : go(b.dataset.f === "next" ? 1 : -1); });
      bar.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { e.preventDefault(); if (e.isComposing) return; hits.length ? go(e.shiftKey ? -1 : 1) : search(e.target.value); }
        if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); PR.closeFind(); }
      });
    }
    const input = bar.querySelector("input");
    const sel = String(window.getSelection() || "").trim();
    if (typeof text === "string" && text.trim()) {  // 不搶焦點：人是來看那一頁的，不是來改搜尋字；這一份裡找不到那個詞就把搜尋列收掉，不留一個「找不到」
      input.value = text.trim();
      search(input.value).then(() => { if (bar && !hits.length && bar.querySelector("input").value === text.trim()) PR.closeFind(); });
      return true;
    }
    if (sel && sel.length < 80 && !/\n/.test(sel)) { input.value = sel; search(sel); }  // 選著字按 ⌘F：直接找那個詞
    input.focus(); input.select();
    return true;
  };
  PR.closeFind = function () {
    if (!bar) return;
    token++;
    bar.remove(); bar = null;
    if (seen) { seen(); seen = null; }
    hits = []; cur = -1;
    wipe();
  };
  PR.on("pages-built", () => { if (side === "pdf") { hits = []; cur = -1; } });
  document.addEventListener("keydown", (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const k = e.key.toLowerCase();
    if (k === "f" && !e.shiftKey && PR.openFind()) e.preventDefault();
    else if (k === "g" && bar) { e.preventDefault(); go(e.shiftKey ? -1 : 1); }
  });
})(window.PR);
