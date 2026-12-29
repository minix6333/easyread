/* 點兩下選詞、點三下選句子（程式裡所有的文字：文章、AI 回答、筆記、面板；PDF 頁面上的在 reader/pdfpick.js）。
   瀏覽器自己的判斷看的是游標靠近哪個縫隙，不是指著哪個字：點在字的右半邊，算成下一個位置——中文就選到隔壁的詞，
   英文字尾只選到後面的空格；點三下會一路選進下一段。這裡照字的框找出指著的那個字，再用斷詞找它所在的詞。
   點兩下：詞；按著拖就一個詞一個詞加。點三下：句子（正在寫的筆記是整段）。點四下：整段。公式整個一起選。
   純函式 PR.textPick.word／sentence：tests/test_textpick.cjs */
(function (PR) {
  "use strict";
  const CJK = /[\u2e80-\u2fdf\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/, WORD = /[\p{L}\p{N}_]/u;
  const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("zh-Hant", { granularity: "word" }) : null;
  function word(t, i) {
    if (seg) { const w = seg.segment(t).containing(i); if (w) return [w.index, w.index + w.segment.length]; }
    if (!WORD.test(t[i] || "") || CJK.test(t[i])) return [i, i + 1];
    let a = i, b = i + 1;
    while (a > 0 && WORD.test(t[a - 1]) && !CJK.test(t[a - 1])) a--;
    while (b < t.length && WORD.test(t[b]) && !CJK.test(t[b])) b++;
    return [a, b];
  }
  const ABBR = /(?:\b(?:e\.g|i\.e|cf|vs|al|etc|Fig|Figs|Eq|Eqs|Sec|Secs|Tab|Tabs|Ref|Refs|No|Nos|Dr|Mr|Ms|Mrs|Prof|St|Jr|resp|approx|Thm|Def|Prop|Lem|Alg|App|Ch|Vol|pp|ed|eds|w\.r\.t|i\.i\.d|a\.k\.a)|(?:^|[\s(])[A-Z])\.$/;
  /* 第 i 個字所在的句子 [起, 訖)：頭尾的空白不算 */
  function sentence(t, i) {
    let a = 0, b = t.length;
    for (let k = 0; k < t.length; k++) {
      if (!/[.!?。！？\n]/.test(t[k])) continue;
      let j = k + 1;
      while (j < t.length && /[.!?。！？"')\]”’」』）]/.test(t[j])) j++;
      if (!/[。！？\n]/.test(t[k])) {
        if (j < t.length && !/\s/.test(t[j]) && !CJK.test(t[j])) continue;
        const next = /\S/.exec(t.slice(j, j + 40));
        if (next && !/[A-Z0-9“"‘(\[\u3400-\u9fff\u00c0-\u00de]/.test(next[0])) continue;
        if (t[k] === "." && ABBR.test(t.slice(Math.max(a, k - 14), k + 1))) continue;
      }
      if (i < j) { b = j; break; }
      a = j; k = j - 1;
    }
    while (a < b && /\s/.test(t[a])) a++;
    while (b > a && /\s/.test(t[b - 1])) b--;
    return [a, b];
  }
  PR.textPick = { word, sentence };
  if (typeof document === "undefined" || !document.addEventListener || typeof document.createTreeWalker !== "function") return;

  const NO = "input, textarea, select, button, svg, canvas, video, webview, .pv-page, .pv-text, [data-nopick]";
  const inline = (el) => /^(inline|contents|ruby|ruby-base)$/.test(getComputedStyle(el).display);
  const blockOf = (node) => { let el = node.nodeType === 1 ? node : node.parentElement; while (el && el !== document.body && inline(el)) el = el.parentElement; return el || document.body; };
  /* 這一段的字（接成一串）和每一截在哪裡；公式、按鈕、內嵌的方塊算一個字（不會和旁邊的字接成同一個詞） */
  function flow(block) {
    const parts = []; let t = "";
    const walk = (el) => {
      for (let n = el.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 3) { if (n.data) { parts.push({ n, at: t.length }); t += n.data; } }
        else if (n.nodeType === 1) {
          if (n.tagName === "BR") t += "\n";
          else if (n.matches(".katex, button, [contenteditable='false'], svg, img, canvas") || !inline(n)) { parts.push({ el: n, at: t.length, math: n.matches(".katex, .katex-display") || !!n.querySelector(":scope > .katex") }); t += "\uFFFC"; }
          else if (n.tagName === "SUP") { t += "\uFFFC"; walk(n); t += "\uFFFC"; }  // 上標（註腳的編號）和前面的詞分開
          else walk(n);
        }
      }
    };
    walk(block);
    return { t, parts };
  }
  const len = (p) => (p.el ? 1 : p.n.data.length);
  const place = (f, i, end) => {  // 字串的第 i 個位置 → [文字節點, 位移]；end：當作結尾（留在前一截的尾巴）
    let hit = null;
    for (const p of f.parts) { const a = p.at, b = a + len(p); if (end ? i > a && i <= b : i >= a && i < b) { hit = p; break; } }
    if (hit && hit.el) { const q = hit.el.parentNode, k = Array.prototype.indexOf.call(q.childNodes, hit.el); return [q, k + (end ? 1 : 0)]; }  // 公式：整塊選起來
    return hit ? [hit.n, i - hit.at] : null;
  };
  /* 指著的那個字：{n 文字節點, i 第幾個}；公式回 {el}；空白的地方回 null */
  function glyph(x, y) {
    const p = document.caretPositionFromPoint ? document.caretPositionFromPoint(x, y) : null, range = !p && document.caretRangeFromPoint ? document.caretRangeFromPoint(x, y) : null;
    const node = p ? p.offsetNode : range && range.startContainer, off = p ? p.offset : range && range.startOffset;
    if (!node) return null;
    const el = node.nodeType === 1 ? node : node.parentElement, math = el && el.closest && el.closest(".katex");
    if (math) return { el: math.closest(".katex-display") || math };
    if (node.nodeType !== 3) return null;
    const r = document.createRange(), t = node.data, near = [];
    for (const i of [off, off - 1, off + 1, off - 2]) {
      if (i < 0 || i >= t.length || /[\udc00-\udfff]/.test(t[i])) continue;
      const w = /[\ud800-\udbff]/.test(t[i]) ? 2 : 1;
      r.setStart(node, i); r.setEnd(node, i + w);
      for (const b of r.getClientRects()) {
        const tol = Math.max(3, b.height * 0.4), dy = Math.max(b.top - y, y - b.bottom, 0), dx = Math.max(b.left - x, x - b.right, 0);
        if (dy <= tol && dx <= b.height * 0.3 && b.width) near.push([dx * 4 + dy + (/\s/.test(t[i]) ? 2 : 0), i]);
      }
    }
    near.sort((a, b) => a[0] - b[0]);
    return near.length ? { n: node, i: near[0][1] } : null;
  }
  /* 那個字所在的詞／句子／整段：{a: [節點, 位移], b: [節點, 位移]} */
  function unit(g, mode) {
    if (g.el) { const p = g.el.parentNode, i = Array.prototype.indexOf.call(p.childNodes, g.el); return { a: [p, i], b: [p, i + 1] }; }
    const block = blockOf(g.n), f = flow(block), part = f.parts.find((p) => p.n === g.n);
    if (!part) return null;
    const at = part.at + g.i;
    let r = null;
    if (mode === "para") { const skip = (i) => /\s/.test(f.t[i]) || (f.t[i] === "\uFFFC" && !f.parts.some((p) => p.el && p.at === i && p.math)); r = [0, f.t.length]; while (r[0] < r[1] && skip(r[0])) r[0]++; while (r[1] > r[0] && skip(r[1] - 1)) r[1]--; }  // 頭尾的空白、按鈕、圖不算，公式算
    else if (mode === "sent") {
      const snt = g.n.parentElement.closest(".snt");  // 文章的原文、譯文已經一句一句對好
      if (snt && block.contains(snt)) { const inside = f.parts.filter((p) => snt.contains(p.n || p.el)); if (inside.length) { const last = inside[inside.length - 1]; r = [inside[0].at, last.at + len(last)]; } }
      r = r || sentence(f.t, at);
    } else r = word(f.t, at);
    const a = place(f, r[0]), b = place(f, r[1], true);
    return a && b ? { a, b } : null;
  }
  const before = (p, q) => { const r = document.createRange(); r.setStart(p[0], p[1]); return r.comparePoint(q[0], q[1]) > 0; };  // p 在 q 前面

  let drag = null, raf = 0;
  document.addEventListener("mousedown", (e) => {
    if (e.button !== 0 || e.detail < 2 || e.defaultPrevented || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (!t.closest || t.closest(NO) || getComputedStyle(t).userSelect === "none") return;
    const edit = !!t.closest("[contenteditable]:not([contenteditable='false'])"), mode = e.detail === 2 ? "word" : e.detail === 3 && !edit ? "sent" : "para", g = glyph(e.clientX, e.clientY);
    if (!g) { if (!edit) { e.preventDefault(); getSelection().removeAllRanges(); } return; }  // 空白的地方：不選
    const u = unit(g, mode);
    if (!u) return;
    e.preventDefault();
    getSelection().setBaseAndExtent(u.a[0], u.a[1], u.b[0], u.b[1]);
    drag = { mode, u, x: e.clientX, y: e.clientY, sc: scroller(t) };
    window.addEventListener("mousemove", move, true);
    window.addEventListener("mouseup", up, true);
  });
  const scroller = (el) => { for (let p = el; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowY; if (/(auto|scroll)/.test(o) && p.scrollHeight > p.clientHeight + 4) return p; } return document.scrollingElement; };
  function move(e) {
    if (!drag) return;
    if (!(e.buttons & 1)) { up(); return; }
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3 && !drag.on) return;
    drag.on = true; drag.cx = e.clientX; drag.cy = e.clientY;
    e.preventDefault();
    if (!raf) raf = requestAnimationFrame(extend);
  }
  function extend() {
    raf = 0;
    if (!drag || !drag.on) return;
    const { cx, cy, sc, u, mode } = drag, g = glyph(cx, cy);
    let v = g && unit(g, mode);
    if (!v) { const p = document.caretPositionFromPoint && document.caretPositionFromPoint(cx, cy); if (p && p.offsetNode.nodeType === 3) v = { a: [p.offsetNode, p.offset], b: [p.offsetNode, p.offset] }; }
    if (v && !(v.a[0].parentElement || v.a[0]).closest(".pv-page")) {
      if (before(v.a, u.a)) getSelection().setBaseAndExtent(u.b[0], u.b[1], v.a[0], v.a[1]);
      else { const end = before(u.b, v.b) ? v.b : u.b; getSelection().setBaseAndExtent(u.a[0], u.a[1], end[0], end[1]); }
    }
    const r = sc === document.scrollingElement ? { top: 0, bottom: innerHeight } : sc.getBoundingClientRect(), d = cy < r.top + 30 ? cy - r.top - 30 : cy > r.bottom - 30 ? cy - r.bottom + 30 : 0;
    if (d) { sc.scrollTop += Math.max(-20, Math.min(20, d * 0.4)); raf = requestAnimationFrame(extend); }
  }
  function up(e) { if (e && e.type === "mouseup") e.preventDefault();  // 第一下點在選起來的字上時，瀏覽器會在放開的時候把選取收掉
    drag = null; window.removeEventListener("mousemove", move, true); window.removeEventListener("mouseup", up, true); }
})(window.PR);
