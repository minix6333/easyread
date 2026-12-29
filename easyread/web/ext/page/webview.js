/* 程式裡的外部工具欄用的是桌面版才有的 <webview>。瀏覽器裡沒有，這裡做一個用起來一樣的：dock.js、dock-ai.js 那幾支照原樣跑。
   裡面是一個 iframe（嵌得進來的網站），或一張卡片加旁邊的獨立視窗（不給嵌的，例如 Claude——它的網頁說要開在自己的分頁）。
   和網站裡的 guest.js 用一條連線說話：叫它做一件事（dock-guest.js 的某個函式）、它說的話變成 console-message 事件。 */
(function (PR) {
  "use strict";
  const make = document.createElement.bind(document), views = new Map();
  const ALONE = /(^|\.)claude\.ai$/i;  // 不給嵌、要開在自己的視窗的
  const OUT = /(^|\.)(accounts\.google\.com|auth\.openai\.com|login\.|auth\.)/i;  // 登入頁：在一般的分頁登入，不放在欄裡
  let ids = 0;
  const me = () => PR.sideId || "";  // 側邊欄的編號（side.js）：旁邊開出去的視窗靠它連得回來
  const api = (act, b) => fetch("/api/ext/" + act, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b || {}) }).then((r) => r.json());
  const hostOf = (u) => { try { return new URL(u).hostname; } catch (e) { return ""; } };

  /* 「window.__foliGuest.skinCss({...})」這種字串 → 函式名和參數（擴充功能不能執行字串） */
  function parse(code) {
    if (/^\s*location\.pathname\s*$/.test(code)) return ["path", []];
    const all = [...code.matchAll(/__foliGuest\.(\w+)\(/g)], m = all[all.length - 1];
    if (!m) return null;
    let i = m.index + m[0].length, n = 1, q = "";
    const from = i;
    for (; i < code.length && n; i++) { const c = code[i]; if (q) { if (c === "\\") i++; else if (c === q) q = ""; } else if (c === '"' || c === "'") q = c; else if (c === "(") n++; else if (c === ")") n--; }
    const raw = code.slice(from, i - 1).trim();
    return [m[1], raw ? JSON.parse("[" + raw.replace(/^'([^']*)'$/, (x, s) => JSON.stringify(s)) + "]") : []];
  }

  function view() {
    const el = make("div"), id = ++ids, wait = new Map();
    let frame = null, url = "", port = null, n = 0, loads = 0, win = 0, silent = 0;
    const emit = (type, x) => el.dispatchEvent(Object.assign(new Event(type), x || {}));
    const host = () => hostOf(url), alone = () => ALONE.test(host()) || el._alone || host() === localStorage.getItem("easyread-xt-alone");  // 最後一個是檢查腳本用的
    el._id = id;
    views.set(id, el);

    function call(fn, args, ms) {
      if (!port) return Promise.reject(new Error("no guest"));
      return new Promise((ok, no) => {
        const k = ++n, t = setTimeout(() => { wait.delete(k); no(new Error("timeout " + fn)); }, ms || 20000);
        wait.set(k, (m) => { clearTimeout(t); m.err ? no(new Error(m.err)) : ok(m.r); });
        port.postMessage({ id: k, fn, args });
      });
    }
    el._take = function (p) {  // guest.js 連上了
      port = p;
      clearTimeout(silent);
      el.classList.add("live");
      if (win) el.classList.add("out");
      slim();
      p.onMessage.addListener((m) => {
        if (m.id) { const f = wait.get(m.id); wait.delete(m.id); if (f) f(m); return; }
        if (m.ev === "say") return emit("console-message", { message: m.m });
        if (m.url) url = m.url;
        if (m.ev === "ready") { loads++; emit("did-stop-loading"); emit("did-navigate"); emit("dom-ready"); }
        if (m.ev === "nav") emit("did-navigate-in-page", { isMainFrame: true });
        if (m.title) emit("page-title-updated", { title: m.title });
        if (m.icon && m.ev === "ready") emit("page-favicon-updated", { favicons: [m.icon] });
      });
      p.onDisconnect.addListener(() => { if (port !== p) return; port = null; el._foli = false; el.classList.remove("live"); wait.clear(); if (win) setTimeout(async () => { if (!port && !(await chrome.tabs.get(win).catch(() => null))) { win = 0; el.classList.remove("out"); card(); slim(); } }, 400); });
    };
    el._tab = () => win;
    el._front = async () => { const t = win && (await chrome.tabs.get(win).catch(() => null)); if (t) chrome.windows.update(t.windowId, { focused: true }); };

    function load(u) {
      url = u;
      emit("did-start-loading");
      if (alone()) { if (win && port) return call("go", [u]).catch(() => {}); if (frame) { frame.remove(); frame = null; } setTimeout(() => { card(); emit("did-stop-loading"); }, 0); return Promise.resolve(); }  // 等 dock.js 把名字接上（_app）再畫
      if (!frame) { frame = make("iframe"); frame.name = "foli-" + id + "-" + Math.random().toString(36).slice(2, 9); frame.setAttribute("allow", "clipboard-read; clipboard-write; microphone; fullscreen"); frame.addEventListener("load", () => { emit("did-stop-loading"); clearTimeout(silent); if (AI.test(host())) silent = setTimeout(() => { if (!port) refused(); }, 7000); }); el.replaceChildren(frame); }
      api("embed", { host: host() }).catch(() => {}).then(() => { frame.src = u; });
      return Promise.resolve();
    }
    const AI = /(^|\.)(chatgpt\.com|claude\.ai|gemini\.google\.com|aistudio\.google\.com|notebooklm\.google\.com|perplexity\.ai|copilot\.microsoft\.com|chat\.deepseek\.com|grok\.com|poe\.com|chat\.mistral\.ai|kimi\.com|chat\.qwen\.ai)$/i;
    function refused() { el._alone = true; el.classList.add("no"); if (frame) { frame.remove(); frame = null; } card(true); }
    /* 開在旁邊的那張卡片 */
    function card(tried) {
      const name = (el._app && el._app.name) || host().replace(/^www\./, "").split(".")[0], on = !!win;
      const c = make("div");
      c.className = "xv-card" + (on ? " on" : "");
      c.innerHTML = (PR.brand && PR.brand(url) ? '<span class="xv-ic">' + PR.brand(url) + "</span>" : "") + "<h3>" + PR.esc(on ? PR.t("{name} 開在旁邊了", { name }) : PR.t("{name} 要開在自己的視窗", { name })) + "</h3><p>" +
        PR.esc(on ? PR.t("在那邊問就會附上這一頁；回答裡的頁碼點得回來。") : tried ? PR.t("這個網站沒有放進這一欄。貼在旁邊開，一樣讀得到你正在看的這一頁。") : PR.t("會貼在這個視窗右邊，一樣讀得到你正在看的這一頁。")) + '</p><button class="btn primary">' + PR.esc(on ? PR.t("叫到前面") : PR.t("貼在旁邊打開")) + "</button>";
      c.querySelector("button").addEventListener("click", async () => {
        if (win) { const t = await chrome.tabs.get(win).catch(() => null); if (t) return chrome.windows.update(t.windowId, { focused: true }); }
        const r = await api("aiwindow", { url, viewer: me(), win: +String(me()).slice(1) || 0, screen: { l: screen.availLeft || 0, t: screen.availTop || 0, w: screen.availWidth, h: screen.availHeight } });
        if (!r.tab) return PR.toast ? PR.toast(PR.t("開不了旁邊的視窗：{msg}", { msg: PR.esc(r.error || "") })) : null;
        win = r.tab;
        el.classList.add("out");
        card();
        slim();
      });
      el.replaceChildren(c);
    }

    const attr = el.setAttribute.bind(el);
    el.setAttribute = (k, v) => { if (k === "src") { load(v); return; } if (k === "partition" || k === "allowpopups") return; attr(k, v); };
    el.loadURL = (u) => load(u);
    el.getURL = () => url;
    el.reload = () => (port ? call("reload", []).catch(() => {}) : load(url));
    el.canGoBack = () => loads > 1 && !!port;
    el.goBack = () => call("back", []).catch(() => {});
    el.getWebContentsId = () => id;
    el.executeJavaScript = async (code) => { const p = parse(code); return p ? call(p[0], p[1]) : null; };
    el.insertCSS = (css) => call("css", [css]);
    el.removeInsertedCSS = (k) => call("uncss", [k]);
    el.insertText = (t) => call("insert", [t]);
    el.sendInputEvent = (e) => { if (e.type === "keyDown" && e.keyCode === "Return") call("enter", []).catch(() => {}); };
    el.focus = () => { if (frame) { frame.focus(); try { frame.contentWindow.focus(); } catch (e) { /* 別的網站 */ } } };
    el._frame = () => frame;
    /* 把一個檔案交給它 */
    el._give = async function (file) {
      if (!port) throw new Error(PR.t("還沒連上"));
      const k = ++n, done = new Promise((ok, no) => { const t = setTimeout(() => { wait.delete(k); no(new Error("timeout")); }, 60000); wait.set(k, (m) => { clearTimeout(t); m.err ? no(new Error(m.err)) : ok(m.r); }); });
      if (frame) frame.contentWindow.postMessage({ foli: "file", id: k, name: file.name, file }, new URL(url).origin);
      else {
        const b = new Uint8Array(await file.arrayBuffer()), STEP = 3 * 262144;
        for (let i = 0; i < b.length; i += STEP) { let s = ""; const c = b.subarray(i, i + STEP); for (let j = 0; j < c.length; j += 8192) s += String.fromCharCode.apply(null, c.subarray(j, j + 8192)); port.postMessage({ id: k, chunk: btoa(s), end: i + STEP >= b.length, name: file.name, type: file.type }); }
      }
      return done;
    };
    el.classList.add("xv");
    const obs = new MutationObserver(() => { if (!el.classList.contains("xv")) el.classList.add("xv"); });
    obs.observe(el, { attributes: true, attributeFilter: ["class"] });  // dock.js 會整個換掉 class
    return el;
  }
  /* 現在這個 AI 開在旁邊的視窗：右欄不用再佔一半，縮成一條，只留換哪個 AI、附上第幾頁、常用的提問；點它的圖示把視窗叫到前面 */
  function slim() {
    if (document.body.classList.contains("xside")) return;  // 瀏覽器的側邊欄有最窄的寬度，縮不成一條
    const v = [...views.values()].find((x) => x.isConnected && x.classList.contains("on")), on = !!(v && v._tab() && PR.dock && PR.dock.isOpen());
    if (document.body.classList.contains("xv-slim") === on) return;
    document.body.classList.toggle("xv-slim", on);
    if (PR.shellLayout) PR.shellLayout();
  }
  document.addEventListener("click", (e) => {
    const b = document.body.classList.contains("xv-slim") && e.target.closest(".dock-app.on"); if (!b || e.target.closest("[data-x]")) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const v = [...views.values()].find((x) => x.classList.contains("on")); if (v) v._front();
  }, true);
  setTimeout(() => { if (PR.on) PR.on("dock-changed", slim); }, 0);
  document.createElement = function (tag, o) { return String(tag).toLowerCase() === "webview" ? view() : make(tag, o); };

  /* 網站裡的 guest.js 連過來：嵌在這一頁裡的（同一個分頁），或這一頁開出去的視窗 */
  chrome.runtime.onConnect.addListener((p) => {
    if (!/^foli-guest/.test(p.name) || !p.sender) return;
    if (p.name.startsWith("foli-guest#")) {  // 嵌在這一頁裡的
      const v = [...views.values()].find((x) => x.isConnected && x._frame() && x._frame().name === p.name.slice(11));
      if (v) v._take(p);
    } else if (p.sender.tab && p.name === "foli-guest:" + me()) {
      const v = [...views.values()].find((x) => x._tab() === p.sender.tab.id);
      if (v) v._take(p); else setTimeout(() => { const w = [...views.values()].find((x) => x._tab() === p.sender.tab.id); if (w) w._take(p); }, 600);
    }
  });
  /* 這個視窗移動、改大小：貼在旁邊的那個跟著走 */
  if (chrome.windows.onBoundsChanged) chrome.windows.onBoundsChanged.addListener(async (w) => {
    const out = [...views.values()].map((v) => v._tab()).filter(Boolean);
    if (!out.length || w.type !== "normal" || "s" + w.id !== me()) return;
    for (const t of out) { const x = await chrome.tabs.get(t).catch(() => null); if (x) chrome.windows.update(x.windowId, { left: w.left + w.width, top: w.top, height: w.height }).catch(() => {}); }
  });

  /* 桌面版主程序做的那幾件：檔案交給網站、清資料。dock-ai.js 看到 isElectron 才會接上 */
  window.easyreadDesktop = {
    isElectron: true, platform: "web",
    async embedFiles(id, paths) {
      const v = views.get(id);
      if (!v) return { ok: false, error: "gone" };
      try {
        for (const p of paths) { const [path, name] = p.split("\n"), b = await (await fetch(path)).blob(); await v._give(new File([b], name || "file", { type: b.type })); }
        return { ok: true };
      } catch (e) { return { ok: false, error: String(e.message || e) }; }
    },
  };
  PR.xviews = views;
  void OUT;
})(window.PR);
