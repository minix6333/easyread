/* 放進 AI 網站（ChatGPT、Gemini、Claude…）裡的一小段：只有被 FOLI 的閱讀頁打開時才動，平常自己開那些網站時什麼都不做。
   真正做事的是 dock-guest.js（和程式裡的外部工具欄同一支：找輸入框、攔送出、認頁碼、讀回答）；這裡負責把它和閱讀頁接起來：
   閱讀頁叫它做事（一個函式名加參數）、它要說的話轉回去、檔案（目前這一頁、整份 PDF）交給網站的上傳欄位。
   兩種開法：嵌在閱讀頁右邊（iframe）、或閱讀頁旁邊的獨立視窗（不給嵌的網站，例如 Claude）。 */
(function () {
  "use strict";
  const EXT = "chrome-extension://" + chrome.runtime.id, TAG = "⁣foli:";
  const inside = window !== window.top && location.ancestorOrigins && location.ancestorOrigins[location.ancestorOrigins.length - 1] === EXT && window.parent.parent === window.top;  // 閱讀頁 → 這個網站，中間沒有別人
  let port = null;
  const debug = console.debug;  // 這個世界自己的 console（網站的不受影響）：dock-guest.js 用它說話
  console.debug = function (m) { if (port && typeof m === "string" && m.startsWith(TAG)) { try { port.postMessage({ ev: "say", m }); } catch (e) { /* 閱讀頁關了 */ } return; } return debug.apply(console, arguments); };

  function connect(name) {
    port = chrome.runtime.connect({ name });
    port.onMessage.addListener(async (q) => {
      if (q.chunk !== undefined) return part(q);
      let r = null, err = "";
      try { r = await run(q.fn, q.args || []); } catch (e) { err = String((e && e.message) || e); }
      try { port.postMessage({ id: q.id, r: r === undefined ? null : r, err }); } catch (e) { /* 關了 */ }
    });
    port.onDisconnect.addListener(() => { port = null; });
    hello();
  }
  const face = () => ({ url: location.href, title: document.title, icon: ((document.querySelector('link[rel~="icon"][href]') || {}).href || "") });
  let last = "";
  function hello() { last = location.href; port.postMessage(Object.assign({ ev: "ready" }, face())); }
  setInterval(() => {  // 這些網站換對話不重新載入：網址、標題變了說一聲
    if (!port) return;
    const f = face(), k = f.url + "\n" + f.title;
    if (k !== last) { const nav = f.url !== last.split("\n")[0]; last = k; port.postMessage(Object.assign({ ev: nav ? "nav" : "title" }, f)); }
  }, 600);

  const sheets = new Map();
  let seq = 0;
  async function run(fn, a) {
    const G = window.__foliGuest;
    if (fn === "path") return location.pathname;
    if (fn === "css") { const s = new CSSStyleSheet(); s.replaceSync(a[0]); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; const k = "s" + ++seq; sheets.set(k, s); return k; }
    if (fn === "uncss") { const s = sheets.get(a[0]); sheets.delete(a[0]); document.adoptedStyleSheets = document.adoptedStyleSheets.filter((x) => x !== s); return true; }
    if (fn === "insert") return insert(a[0]);
    if (fn === "enter") return enter();
    if (fn === "back") { history.back(); return true; }
    if (fn === "reload") { location.reload(); return true; }
    if (fn === "go") { location.href = a[0]; return true; }
    if (!G || typeof G[fn] !== "function") return null;
    return G[fn](...a);
  }
  function insert(text) {
    const e = document.activeElement;
    if (!e) return false;
    if (document.execCommand("insertText", false, text)) return true;
    if ("value" in e) { const s = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), "value"); s.set.call(e, e.value + text); e.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" })); return true; }
    return false;
  }
  function enter() {
    const e = document.activeElement || document.body, o = { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true };
    e.dispatchEvent(new KeyboardEvent("keydown", o)); e.dispatchEvent(new KeyboardEvent("keypress", o)); e.dispatchEvent(new KeyboardEvent("keyup", o));
    return true;
  }

  /* ---------- 檔案 ---------- */
  function give(file) {
    const dt = new DataTransfer();
    dt.items.add(file);
    const kind = /pdf/.test(file.type) ? "pdf" : /^text|markdown/.test(file.type) ? "text" : "image";
    let best = null, score = 0;
    for (const i of document.querySelectorAll("input[type=file]")) {
      if (i.disabled) continue;
      const a = (i.accept || "").toLowerCase();
      let s = !a || a === "*" || a.includes("*/*") ? 2 : kind === "pdf" ? (/pdf|application\//.test(a) ? 3 : 0) : kind === "text" ? (/text|\.md|\.txt/.test(a) ? 3 : 0) : /image|\.jpg|jpeg|\.png/.test(a) ? 3 : 0;
      if (s && i.multiple) s += 0.5;
      if (s > score) { score = s; best = i; }
    }
    if (best) { best.files = dt.files; best.dispatchEvent(new Event("input", { bubbles: true })); best.dispatchEvent(new Event("change", { bubbles: true })); return "input"; }
    const G = window.__foliGuest, c = (G && G.focusComposer && G.focusComposer() && document.activeElement) || document.activeElement || document.body;
    const paste = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: dt });
    if (!c.dispatchEvent(paste)) return "paste";  // 網站自己接走了（預設動作被它取消）
    for (const t of ["dragenter", "dragover", "drop"]) c.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
    return "drop";
  }
  // 嵌在旁邊的：閱讀頁直接把檔案交過來；獨立視窗的：分段傳（訊息不能帶檔案）
  if (inside) window.addEventListener("message", (e) => {
    if (e.origin !== EXT || !e.data || e.data.foli !== "file" || !e.data.file) return;
    e.stopImmediatePropagation();
    let how = "", err = "";
    try { how = give(new File([e.data.file], e.data.name, { type: e.data.file.type })); } catch (x) { err = String(x.message || x); }
    if (port) port.postMessage({ id: e.data.id, r: how, err });
  }, true);
  const parts = new Map();
  function part(q) {
    const p = parts.get(q.id) || [];
    p.push(Uint8Array.from(atob(q.chunk), (c) => c.charCodeAt(0)));
    parts.set(q.id, p);
    if (!q.end) return;
    parts.delete(q.id);
    let how = "", err = "";
    try { how = give(new File(p, q.name, { type: q.type })); } catch (x) { err = String(x.message || x); }
    port.postMessage({ id: q.id, r: how, err });
  }

  if (inside) return connect("foli-guest#" + (/^foli-/.test(window.name) ? window.name : ""));
  if (window === window.top) chrome.runtime.sendMessage({ foli: "guest" }).then((r) => { if (r && r.viewer) connect("foli-guest:" + r.viewer); }, () => {});
})();
