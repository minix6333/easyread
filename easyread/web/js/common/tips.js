/* 滑鼠提示：接手整個 App 的 title（樣子在 css/foli.css 的 #tip）。工具列幾乎都是圖示，提示就是它們的名字——
   系統的 title 要等一秒多、字小、不會跟著主題，等於沒有。
   - 停 0.42 秒出現；出現過之後半秒內移到旁邊那顆，立刻換、不再等也不再有動畫（一排鈕掃過去就看完了）。
   - 句尾括號裡的快捷鍵（「搜尋（⌘F）」）畫成鍵帽。
   - 寫法不用改：照舊用 title。滑進去時先把 title 收起來（不然系統的也會跳出來），離開時放回去——別的程式照樣讀得到、改得到。
   - 按下、打字、捲動、視窗失焦就收掉。
   PR.tipParts(text) 是純函式（tests/test_tips.cjs）：回傳 { text, keys }。 */
(function (root) {
  "use strict";
  const PR = (root.PR = root.PR || {});
  /* 句尾括號裡只有鍵的名字才算快捷鍵：「回第 3 頁（從第 9 頁）」那種括號是說明，不能當成鍵 */
  const KEYS = /^(?:[⌘⌃⌥⇧↩⌫⎋]+[A-Za-z0-9[\]\\=\-+,./]?|[A-Z0-9[\]=\-]|Esc|Enter|Tab|Space|空白鍵|(?:Ctrl|Alt|Shift)(?:\+[A-Za-z0-9[\]\\=\-]+)+)$/;  // i18n-ok 鍵的名字
  PR.tipParts = function (s) {
    s = String(s || "").trim();
    const m = /^([\s\S]*?)\s*[（(]([^（()）]{1,24})[)）]$/.exec(s);
    if (!m || !m[1]) return { text: s, keys: [] };
    const keys = m[2].split(/\s*[、,／]\s*/).map((k) => k.trim()).filter(Boolean);
    return keys.length && keys.every((k) => KEYS.test(k)) ? { text: m[1], keys } : { text: s, keys: [] };
  };
  if (typeof document === "undefined" || !document.addEventListener || typeof matchMedia !== "function" || !matchMedia("(hover: hover)").matches) return;

  let tip = null, cur = null, text = "", timer = 0, warm = 0, shown = false;
  function box() {
    if (tip && tip.isConnected) return tip;
    tip = document.createElement("div");
    tip.id = "tip";
    tip.setAttribute("role", "tooltip");
    document.body.append(tip);
    return tip;
  }
  function place(el) {
    const r = el.getBoundingClientRect(), t = box(), w = t.offsetWidth, h = t.offsetHeight, side = el.dataset.tipSide;
    let x = r.left + r.width / 2 - w / 2, y = r.bottom + 7;
    if (side === "left" && r.left - 8 - w > 0) { x = r.left - 8 - w; y = Math.min(innerHeight - h - 6, r.top + r.height / 2 - h / 2); }
    else if (side === "right" && r.right + 8 + w < innerWidth) { x = r.right + 8; y = r.top + r.height / 2 - h / 2; }
    else if (y + h > innerHeight - 6 || side === "top") y = r.top - h - 7;
    t.style.left = Math.round(Math.max(6, Math.min(innerWidth - w - 6, x))) + "px";
    t.style.top = Math.round(Math.max(6, y)) + "px";
  }
  function show(now) {
    if (!cur || !cur.isConnected) return hide();
    const rich = cur.dataset.card && PR.tipCard ? PR.tipCard(cur) : null;  // 分頁：一張小卡（shell.js）
    if (rich === "") return;
    const p = PR.tipParts(text), t = box();
    t.classList.toggle("rich", !!rich);
    t.textContent = "";
    if (rich) { t.innerHTML = rich; t.classList.toggle("now", !!now); place(cur); t.classList.add("on"); shown = true; return; }
    const s = document.createElement("span");
    s.textContent = p.text;
    t.append(s);
    for (const k of p.keys) { const b = document.createElement("kbd"); b.textContent = k; t.append(b); }
    t.classList.toggle("now", !!now);
    place(cur);
    t.classList.add("on");
    shown = true;
  }
  function hide() {
    clearTimeout(timer); timer = 0;
    if (cur) { if (!cur.hasAttribute("title") && text) cur.setAttribute("title", text); cur = null; text = ""; }
    if (shown) { shown = false; warm = Date.now(); if (tip) tip.classList.remove("on"); }
  }
  document.addEventListener("mouseover", (e) => {
    const el = e.target && e.target.closest ? e.target.closest("[title], [data-card]") : null;
    if (cur && (el === cur || (!el && cur.contains(e.target)))) return;
    hide();
    if (!el || el.tagName === "IFRAME" || el.closest(".menu.open")) return;  // 選單裡的字自己就說清楚了
    text = el.getAttribute("title") || "";
    if (el.dataset.card) {  // 小卡：第一次多等一下（只是路過去點分頁的人不想看），看過一張之後移到旁邊立刻換
      cur = el;
      const quick = Date.now() - warm < 600;
      timer = setTimeout(() => show(quick), quick ? 0 : 650);
      return;
    }
    if (!text.trim() || (el.textContent || "").trim() === text.trim() && el.scrollWidth <= el.clientWidth) { text = ""; return; }  // 看得到的字和提示一樣、也沒被截掉：不用再說一次
    cur = el;
    el.removeAttribute("title");
    if (!el.hasAttribute("aria-label") && !(el.textContent || "").trim()) el.setAttribute("aria-label", text);
    const quick = Date.now() - warm < 500;
    timer = setTimeout(() => show(quick), quick ? 0 : 420);
  }, true);
  document.addEventListener("mouseleave", hide);
  for (const t of ["mousedown", "keydown", "wheel", "dragstart"]) document.addEventListener(t, () => { hide(); warm = 0; }, { capture: true, passive: true });
  document.addEventListener("scroll", () => { if (shown) hide(); }, { capture: true, passive: true });
  window.addEventListener("blur", hide);
  /* 停著的時候那顆鈕換了提示（開 ⇄ 關）：跟著換 */
  new MutationObserver((l) => {
    for (const m of l) if (m.target === cur && cur.hasAttribute("title")) { text = cur.getAttribute("title"); cur.removeAttribute("title"); if (shown) show(true); }
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ["title"] });
  PR.hideTip = hide;
})(typeof window !== "undefined" ? window : globalThis);
