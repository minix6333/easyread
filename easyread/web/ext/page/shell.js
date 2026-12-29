/* 擴充功能的外殼：閱讀頁在左邊一格（iframe），外部 AI 在右邊一欄，底下是同一片流體——和程式的外殼一樣的結構，
   所以 dock.js、dock-ai.js、frame-bridge.js 照原樣用。這裡只有一份文件，沒有分頁列（分頁是瀏覽器的）。 */
(function (PR) {
  "use strict";
  const key = decodeURIComponent((location.pathname.match(/\/read\/([^/]+)/) || [])[1] || ""), root = document.documentElement;
  root.classList.add("is-web");
  const box = PR.$("#frames"), fr = PR.el("iframe", { id: "xframe", title: "FOLI", allow: "clipboard-read; clipboard-write; fullscreen" });
  fr.src = "/read/" + encodeURIComponent(key) + "?in=1" + location.hash;
  box.append(fr);
  const win = () => fr.contentWindow, inner = () => (win() && win().PR) || null, pid = () => (inner() && inner().pid) || key;
  let title = "";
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
    if (m.type === "title") { title = String(m.title || "").replace(/ · FOLI$/, ""); if (title && title !== "FOLI" && title !== "論文") document.title = m.title; const p = pid(); if (p && p !== key && !location.pathname.endsWith("/" + p)) history.replaceState(null, "", "/read/" + p + location.hash); }  // i18n-ok 比對
    else if (m.type === "open") open(m.url);
    else if (m.type === "home") newTab("/");
    else if (m.type === "busy") { if (PR.flux) PR.flux.busy(!!m.on); }
    else if (m.type === "drag-link" && PR.dockDragHint) PR.dockDragHint();
  });
  if (PR.dock && PR.on) PR.on("dock-changed", () => { const b = win() && win().document && win().document.getElementById("xtDock"); if (b) b.classList.toggle("on", PR.dock.isOpen()); });
  if (PR.flux) {
    PR.flux.mount(document.body);
    const sync = (first) => { const k = PR.look(); PR.flux.mode(k.flow); PR.flux.tune(root.dataset.tune ? k.tune : null); PR.flux.set(root.dataset.flux || "", root.dataset.theme === "dark", { instant: !!first }); };
    sync(true);
    new MutationObserver(() => sync()).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-flux", "data-tune"] });
  }
  fr.addEventListener("load", () => setTimeout(() => fr.focus(), 0));
})(window.PR);
