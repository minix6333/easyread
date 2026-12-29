/* 閱讀頁的外框（frame.html）：底下一片流體，上面一格是閱讀頁（reader.html）。可能放在原本的 PDF 分頁裡（inplace.js），也可能自己是一個分頁。
   外部 AI 在瀏覽器的側邊欄（side.html），切到別的分頁它還在；這裡負責和它說話：正在看哪一份、第幾頁、選了什麼字，
   它要翻頁、要把回答存成筆記，也從這裡交給閱讀頁做。PR.side：toggle()、ask()、isOpen()。 */
(function (PR) {
  "use strict";
  const key = decodeURIComponent((location.pathname.match(/\/read\/([^/]+)/) || [])[1] || ""), root = document.documentElement, held = window.parent !== window;
  root.classList.add("is-web");
  const box = PR.$("#frames"), fr = PR.el("iframe", { id: "xframe", title: "FOLI", allow: "clipboard-read; clipboard-write; fullscreen; microphone" });
  fr.src = "/read/" + encodeURIComponent(key) + "?in=1" + location.hash;
  box.append(fr);
  const win = () => fr.contentWindow, inner = () => (win() && win().PR) || null, pid = () => (inner() && inner().pid) || key;
  /* 對外面那一頁說話（inplace.js 會看來源是不是擴充功能）。標題只說給 PDF 自己那個網站聽：別的網站也能把這一頁嵌進去，
     那樣它就能叫擴充功能帶著登入去開別處的 PDF，再把標題聽走 */
  const host = held && location.ancestorOrigins ? location.ancestorOrigins[0] || "" : "";
  let title = "", ours = false;
  const up = (m) => { if (held && (ours || m.foli !== "title")) window.parent.postMessage(m, m.foli === "title" ? host : "*"); };
  up({ foli: "hello" });
  if (held) fetch("/api/ext/info?key=" + encodeURIComponent(key)).then((r) => r.json()).then((d) => { ours = (d.urls || []).some((u) => { try { return new URL(u).origin === host; } catch (e) { return false; } }); if (ours && title) up({ foli: "title", title }); }).catch(() => {});
  const newTab = (url) => window.open(url, "_blank", "noopener");
  /* 連到別的地方：別的論文在新分頁用擴充功能開（文獻庫裡的也行，內容向程式要），筆記、文獻庫帶去程式 */
  function open(url) {
    const m = /^\/(read|note)\/([\w-]+)/.exec(url);
    if (m && m[1] === "read" && m[2] === pid()) { const h = url.split("#")[1]; if (h) win().location.hash = h; return; }
    newTab(url);
  }
  PR.shell = {
    tabs: () => [{ id: "x1", kind: "read", on: true, url: "/read/" + pid(), doc: pid(), title: title || document.title, live: true }],
    frameOf: () => win(), open, home: () => newTab("/"), show() {}, close: () => window.close(), refocus: () => win().focus(), lib: () => null, reopen() {}, closed: () => 0, split() {}, pin() {},
    openAt: (id, page, kind) => open((kind === "note" ? "/note/" : "/read/") + id + (page ? "#page=" + page : "")), changed() {}, sync() {}, meta: () => null, far: () => [],
  };
  window.easyreadShell = PR.shell;
  PR.shellLayout = () => {};
  window.addEventListener("message", (e) => {
    const m = e.data;
    if (e.origin !== location.origin || !m || !m.easyread) return;
    if (m.type === "title") {
      title = String(m.title || "").replace(/ · FOLI$/, "");
      if (title && title !== "FOLI" && title !== "論文") { document.title = m.title; up({ foli: "title", title }); }  // i18n-ok
      const p = pid(); if (p && p !== key && !location.pathname.endsWith("/" + p)) history.replaceState(null, "", "/read/" + p + location.search + location.hash);
      tellSoon();
    }
    else if (m.type === "open") open(m.url);
    else if (m.type === "home") newTab("/");
    else if (m.type === "busy") { if (PR.flux) PR.flux.busy(!!m.on); }
  });
  /* 閱讀頁上的按鈕叫的：用瀏覽器原本的檢視器、重新整理、去別的網址 */
  PR.leave = { held, native: (url) => (held ? up({ foli: "native" }) : fetch("/api/ext/native", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ url, key }) })), reload: () => (held ? up({ foli: "reload" }) : location.reload()), go: (url) => (held ? up({ foli: "go", url: new URL(url, location.href).href }) : (location.href = url)) };

  /* ---------- 側邊欄（side.html） ---------- */
  const ch = new BroadcastChannel("foli-side");
  let tab = null, wid = 0, live = "", app = "", last = "", asked = null;
  chrome.tabs.getCurrent().then((t) => { tab = t || null; wid = (t && t.windowId) || 0; tellSoon(); });
  const where = async () => { const t = await chrome.tabs.getCurrent().catch(() => null); if (t) { tab = t; wid = t.windowId; } return wid; };
  function now() {
    const P = inner(); if (!P || !P.state || !P.state.paper) return null;
    let sel = ""; try { sel = String(win().getSelection() || "").trim().slice(0, 4000); } catch (e) { sel = ""; }
    const m = P.state.paper.meta || {};
    return { id: P.pid, title: m.title_en || title || "", page: P.pdfPage ? P.pdfPage() : 1, pages: (m.pages || []).length, sel, open: !!(P.answersOpen && P.answersOpen()) };
  }
  function tell(force) { const d = now(); if (!d || !tab) return; const s = JSON.stringify(d); if (s === last && !force) return; last = s; ch.postMessage({ k: "doc", tab: tab.id, win: wid, d }); }
  let tT = 0; const tellSoon = () => { clearTimeout(tT); tT = setTimeout(tell, 160); };
  setInterval(() => { if (live && !document.hidden) tell(); }, 350);
  const CALLS = ["goToPage", "poll", "goToNote", "openFind", "addAnswerAsNote", "setAnswer"];
  ch.addEventListener("message", async (e) => {
    const m = e.data || {};
    if (m.k === "side" && m.win === wid) { live = m.on ? "on" : ""; app = m.app || ""; lit(); if (m.on) tell(true); if (m.on && asked) { const a = asked; asked = null; setTimeout(() => ch.postMessage(Object.assign({ k: "do", win: wid }, a)), 60); } }
    if (m.k === "who") { await where(); if (m.win === wid) tell(true); }
    if (m.k === "call" && tab && m.tab === tab.id) {
      const P = inner(); let r = null, err = "";
      try {
        if (m.fn === "openAnswers") P.openAnswers(Object.assign({}, m.args[0], { go: (id) => ch.postMessage({ k: "pick", win: wid, id }) }));
        else if (CALLS.includes(m.fn) && typeof P[m.fn] === "function") r = await P[m.fn](...(m.args || []));
      } catch (x) { err = String((x && x.message) || x); }
      let safe = null; try { safe = JSON.parse(JSON.stringify(r === undefined ? null : r)); } catch (x) { safe = null; }
      ch.postMessage({ k: "ret", n: m.n, r: safe, err });
      if (m.fn === "goToPage") window.focus();
    }
  });
  function lit() { const b = win() && win().document && win().document.getElementById("xtDock"); if (b) b.classList.toggle("on", !!live); }
  /* 打開要在使用者按下去的那一刻叫（瀏覽器規定），所以 windowId 要先記著 */
  PR.side = {
    isOpen: () => !!live,
    toggle(force) {
      if (live && force !== true) { ch.postMessage({ k: "close", win: wid }); return; }
      if (!live) chrome.sidePanel.open(wid ? { windowId: wid } : { tabId: tab && tab.id }).catch((e) => PR.toast && PR.toast(PR.esc(e.message)));
    },
    send(o) { if (live) return ch.postMessage(Object.assign({ k: "do", win: wid }, o)); asked = o; PR.side.toggle(true); },
  };
  /* 閱讀頁裡「問外部 AI」用的（reader/anchor.js、gallery.js 向外殼要） */
  PR.dockAI = { target: () => app || PR.t("外部 AI"), ask: (text, page) => PR.side.send({ fn: "ask", args: [text, page] }), giveClip: (page, rect, text) => PR.side.send({ fn: "giveClip", args: [page, rect, text] }) };
  ch.postMessage({ k: "ping" });

  if (PR.flux) {
    PR.flux.mount(document.body);
    const sync = (first) => { const k = PR.look(); PR.flux.mode(k.flow); PR.flux.tune(root.dataset.tune ? k.tune : null); PR.flux.set(root.dataset.flux || "", root.dataset.theme === "dark", { instant: !!first }); };
    sync(true);
    new MutationObserver(() => { sync(); face(); }).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-flux", "data-tune"] });
  }
  /* 底色記下來：下一次打開，還沒載好的那一瞬間就是對的顏色（inplace.js） */
  function face() { const dark = root.dataset.theme === "dark", c = getComputedStyle(document.body), bg = [c.getPropertyValue("--canvas-c"), c.getPropertyValue("--bg")].map((x) => x.trim()).find((x) => /^#|^rgb/.test(x)) || (dark ? "#0c0d11" : "#eef0f5"); chrome.storage.local.set({ face: { dark, bg } }).catch(() => {}); }
  setTimeout(face, 1200);
  fr.addEventListener("load", () => setTimeout(() => { fr.focus(); lit(); }, 0));
  window.addEventListener("focus", () => fr.focus());
})(window.PR);
