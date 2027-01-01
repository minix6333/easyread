/* 被外殼（shell.html）框在裡面時：連到別份文件、回文獻庫的連結交給外殼開分頁，不在這個框裡跳走；
   標題改了、被點到了、按了切分頁的快捷鍵也告訴外殼。沒被框住（直接開 /read/… 或 /library）就什麼都不做。 */
(function (PR) {
  "use strict";
  let framed = false;
  try { framed = window.parent !== window && window.parent.location.origin === location.origin && !!window.parent.document.getElementById("panes"); } catch (e) { framed = false; }
  PR.framed = framed;
  const post = (msg) => window.parent.postMessage(Object.assign({ easyread: true }, msg), location.origin);
  /* 剛才按下去的那一份的封面在哪、是哪張圖：外殼讓它飛過去變成那一頁（shell-fx.js）。不是點封面開的就沒有 */
  let down = null;
  function cover(path) {
    const id = (/^\/read\/([\w-]+)/.exec(path) || [])[1];
    if (!id || !down || performance.now() - down.at > 1500) return null;
    const host = down.el.closest('[data-id="' + id + '"], [data-paper="' + id + '"], a[href^="/read/' + id + '"], #detail'), el = host && (host.matches(".cv, .dt-cover") ? host : host.querySelector(".cv, .dt-cover, .thumb"));
    if (!el) return null;
    const r = PR.paperRect ? PR.paperRect(el) : el.getBoundingClientRect(), im = el.querySelector("img"), src = im ? im.currentSrc || im.src : (/url\(["']?([^"')]+)/.exec(getComputedStyle(el).backgroundImage) || [])[1];
    return src && r.width > 30 && r.bottom > 0 && r.top < innerHeight ? { left: r.left, top: r.top, width: r.width, height: r.height, r: parseFloat(getComputedStyle(el).borderRadius) || 12, src, wide: ((PR.lib && PR.lib.byId && PR.lib.byId(id)) || {}).kind === "slides" } : null;
  }
  if (framed) document.addEventListener("pointerdown", (e) => { down = e.target.closest ? { el: e.target, at: performance.now() } : null; }, true);
  /* 到某個網址：被框住就請外殼開分頁，不然照常跳轉 */
  PR.navigate = function (url, opts) {
    const u = new URL(url, location.href);
    if (framed && u.origin === location.origin && /^\/(read|note)\//.test(u.pathname)) { post({ type: "open", url: u.pathname + u.search + u.hash, beside: !!(opts && opts.beside), hero: cover(u.pathname) }); return true; }
    if (framed && u.origin === location.origin && (u.pathname === "/" || u.pathname === "/library")) { post({ type: "home", url: "/library" + u.search + u.hash }); return true; }
    location.href = url;
    return false;
  };
  /* 筆記的清單變了（改名、換圖示、建副本、刪掉）：請外殼叫文獻庫那一格重新取。closeSelf：把自己這個分頁關掉、回文獻庫 */
  PR.notesChanged = function (closeSelf) {
    if (framed) post({ type: closeSelf ? "close-self" : "notes-changed" });
    else if (closeSelf) location.href = "/library";
  };
  /* 文獻庫裡改了某一份的標題、封面、狀態：分頁上的名字馬上跟上（shell.js 重新問一次） */
  PR.docsChanged = function () { if (framed) post({ type: "docs-changed" }); };
  /* 這一格的 AI 開始回答（true）／答完了（false）：分頁上看得到，在別的分頁讀的時候也知道好了沒 */
  let aiOn = 0;
  PR.tabBusy = function (on) {
    if (!framed) return;
    const was = aiOn;
    aiOn = Math.max(0, aiOn + (on ? 1 : -1));
    if (!was !== !aiOn) post({ type: "busy", on: !!aiOn });
  };
  /* 這一格的文件已經不在文獻庫裡了（開了才發現、或開著的時候被刪）：請外殼把這個分頁收掉、說一聲。沒被框住就什麼都不做（回傳 false，頁面自己顯示） */
  PR.docMissing = function () {
    if (framed) post({ type: "missing" });
    return framed;
  };
  /* 這一格第一次畫好了（主要的內容出來了：閱讀頁的第一張頁面圖、文獻庫的清單、筆記的內容）：告訴外殼，
     它才把這一格換上來——在那之前還是讓原來的分頁蓋著，不會先閃一下只有工具列的空白畫面。載完一秒半還沒說就自己說（保底） */
  let painted = false;
  PR.painted = function () {
    if (painted || !framed) return;
    painted = true;
    requestAnimationFrame(() => requestAnimationFrame(() => post({ type: "painted" })));  // 等真的畫到畫面上
  };
  if (!framed) return;
  window.addEventListener("load", () => setTimeout(PR.painted, 1500));
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || e.defaultPrevented || e.button !== 0 || a.target === "_blank" || a.hasAttribute("download")) return;
    if (e.target.closest("[data-more]")) return;  // 連結裡的「⋯」是開選單，不是開那份文件（這個監聽在捕獲階段，比列上自己的處理早）
    let u;
    try { u = new URL(a.getAttribute("href"), location.href); } catch (err) { return; }
    if (u.origin !== location.origin || !(/^\/(read|note)\//.test(u.pathname) || u.pathname === "/" || u.pathname === "/library")) return;
    e.preventDefault();
    PR.navigate(u.href, { beside: !!a.closest("[data-beside]") });  // 問 AI 回答裡的出處：在旁邊打開，這一份留著
  }, true);
  const sendTitle = () => { if (document.title && document.title !== "EasyRead") post({ type: "title", title: document.title }); };
  const t = document.querySelector("title");
  if (t) new MutationObserver(sendTitle).observe(t, { childList: true, characterData: true, subtree: true });
  window.addEventListener("load", sendTitle);
  sendTitle();
  // 拖著網址、連結經過這一格：告訴外殼（它會在視窗右緣亮出「嵌在右邊」的地方，見 dock.js）。拖檔案不算——那是匯入 PDF、貼圖
  let dragAt = 0;
  document.addEventListener("dragover", (e) => {
    const t = Array.from((e.dataTransfer && e.dataTransfer.types) || []);
    if (!t.includes("text/uri-list") || t.includes("Files") || Date.now() - dragAt < 150) return;
    dragAt = Date.now();
    post({ type: "drag-link" });
  }, true);
  // 拖著 PDF 經過：請外殼把整面變成匯入的入口（問 AI 的輸入框自己收附件，不搶）
  document.addEventListener("dragover", (e) => {
    const it = Array.from((e.dataTransfer && e.dataTransfer.items) || []);
    if (!it.some((i) => i.kind === "file" && i.type === "application/pdf") || (e.target.closest && e.target.closest("#chatpanel, .ca-compose")) || Date.now() - dragAt < 150) return;
    dragAt = Date.now();
    e.preventDefault();
    post({ type: "drag-file" });
  }, true);
  /* 底下那片流體在外殼（flux.js）：這裡打字、捲動就請它停一下（別跟文件搶）；滑鼠在文獻庫上移動，附近的流體被輕輕推開。
     同源，直接叫，不用繞一圈訊息 */
  const flux = () => { try { return window.parent.PR && window.parent.PR.flux; } catch (e) { return null; } };
  const hold = PR.fluxHold = () => { const f = flux(); if (f && f.on) f.hold(700); };
  document.addEventListener("wheel", hold, { passive: true, capture: true });
  document.addEventListener("keydown", hold, true);
  document.addEventListener("scroll", hold, { passive: true, capture: true });
  if (/^\/library/.test(location.pathname)) {
    let at = 0;
    document.addEventListener("pointermove", (e) => {
      const now = performance.now(), f = flux();
      if (now - at < 70 || !f || !f.on || e.pointerType === "touch") return;
      at = now;
      const r = window.frameElement ? window.frameElement.getBoundingClientRect() : { left: 0, top: 0 };
      f.point((r.left + e.clientX) / window.parent.innerWidth, (r.top + e.clientY) / window.parent.innerHeight, 0.13);
    }, { passive: true });
  }
  document.addEventListener("mousedown", () => post({ type: "focus" }), true);
  try { if (window.parent.PR.shell.travel) PR.sideButtons((dir) => post({ type: "travel", dir })); } catch (e) { /* 擴充功能的檢視器：外面沒有分頁可以退，側鍵照瀏覽器原本的（回上一個網頁） */ }
  window.addEventListener("focus", () => post({ type: "focus" }));
  document.addEventListener("keydown", (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const low = e.key.toLowerCase();
    // ⌘W 關分頁、⌘⇧T 重開、⌘T／⌘K 快速開啟。⌘K 在筆記的編輯框裡是「插入連結」（那邊先處理、已經 preventDefault）：這裡就不搶
    // Mac 上要的是 ⌘（⌃W、⌃K、⌃T 是文字框裡刪字、對調的老快捷鍵，不能搶）；其他系統是 Ctrl。⌃Tab 兩邊都是下一個分頁
    const cmd = /Mac|iPhone|iPad/.test(navigator.platform || "") ? e.metaKey && !e.ctrlKey : e.ctrlKey;
    const shellKey = (cmd && ((low === "w" && !e.shiftKey) || low === "t" || ((low === "k" || low === "j") && !e.shiftKey && !e.defaultPrevented))) || (low === "tab" && e.ctrlKey && !e.metaKey) || (cmd && e.shiftKey && low === "a");
    if (/^[1-9]$/.test(e.key) || e.key === "\\" || (e.shiftKey && (e.key === "[" || e.key === "]" || e.key === "{" || e.key === "}")) || shellKey) { e.preventDefault(); post({ type: "key", key: e.key, shift: e.shiftKey }); }
  });
})(window.PR);
