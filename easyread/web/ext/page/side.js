/* 瀏覽器側邊欄裡的外部 AI（side.html）：和程式右邊那一欄同一套（dock.js、dock-ai.js…），整個面板就是那一欄。
   切到別的分頁它還在；上面一條寫著正在看哪一篇、第幾頁，問的時候附上的就是它。切到別的網頁時記著剛才那一篇；點那一條回到那個分頁。
   閱讀頁在別的分頁裡，用一條頻道說話（shell.js）：這裡做一個「看起來像閱讀頁」的替身給 dock-ai.js 用。 */
(function (PR) {
  "use strict";
  const ch = new BroadcastChannel("foli-side"), docs = new Map(), t = PR.t;
  let wid = 0, cur = 0, seq = 0;
  const wait = new Map();
  const D = () => (docs.get(cur) || {}).d || null;
  const call = (fn, ...args) => new Promise((ok, no) => { if (!D()) return no(new Error("no doc")); const n = ++seq, h = setTimeout(() => { wait.delete(n); ok(null); }, 8000); wait.set(n, (m) => { clearTimeout(h); m.err ? no(new Error(m.err)) : ok(m.r); }); ch.postMessage({ k: "call", tab: cur, n, fn, args }); });
  const quiet = (p) => { p.catch(() => {}); return p; };
  const fake = { getSelection: () => (D() || {}).sel || "", PR: {
    get state() { return { paper: { meta: { pages: { length: (D() || {}).pages || 0 } } } }; }, pdfMain: () => true, pdfPage: () => (D() || {}).page || 1,
    goToPage: (n) => { front(); quiet(call("goToPage", n)); }, poll: () => quiet(call("poll")), goToNote: (id) => { front(); quiet(call("goToNote", id)); }, openFind: (s) => { front(); quiet(call("openFind", s)); },
    addAnswerAsNote: (o) => call("addAnswerAsNote", o), openAnswers: (o) => { const { go, ...rest } = o; PR._pick = go; quiet(call("openAnswers", rest)); }, setAnswer: (id, x) => quiet(call("setAnswer", id, x)), answersOpen: () => !!(D() || {}).open,
  } };
  /* 那一篇的分頁不在前面：先叫到前面，翻頁才看得到 */
  function front() { if (cur) chrome.tabs.get(cur).then((x) => { if (x && !x.active) chrome.tabs.update(cur, { active: true }); }).catch(() => {}); }
  PR.shell = { tabs: () => { const d = D(); return d ? [{ id: "x1", kind: "read", on: true, url: "/read/" + d.id, doc: d.id, title: d.title, live: true }] : []; }, frameOf: () => fake, open: (u) => window.open(u, "_blank", "noopener"), home() {}, show() {}, close() {}, refocus() {}, lib: () => null, reopen() {}, closed: () => 0, split() {}, pin() {}, openAt() {}, changed() {}, sync() {}, meta: () => null, far: () => [] };
  window.easyreadShell = PR.shell;
  PR.shellLayout = () => {};

  /* ---------- 上面那一條：正在看哪一篇 ---------- */
  const bar = PR.el("button", { type: "button", id: "sdoc" }); document.body.prepend(bar);
  function paint() {
    const d = D(), key = d ? d.id + d.page + d.title : "-"; if (bar._k === key) return; bar._k = key;
    bar.classList.toggle("none", !d);
    bar.innerHTML = d ? '<img src="/p/' + d.id + '/cover.webp" alt=""><span><b>' + PR.esc(d.title || t("這一份")) + "</b><small>" + t("第 {p} / {n} 頁", { p: d.page, n: d.pages || "?" }) + "</small></span>" : PR.icon("l-book-open", "sm") + "<span><b>" + t("還沒有開著的論文") + "</b><small>" + t("打開一份 PDF，問的時候就會附上那一頁") + "</small></span>";
    bar.title = d ? d.title : "";
  }
  bar.addEventListener("click", front);
  async function look() {  // 現在看的那個分頁：是論文就換成它；不是就留著剛才那一篇
    const [x] = await chrome.tabs.query({ active: true, windowId: wid }).catch(() => []);
    if (x && docs.has(x.id)) cur = x.id;
    paint();
  }
  ch.addEventListener("message", (e) => {
    const m = e.data || {};
    if (m.k === "doc") { if (m.win !== wid) return; docs.set(m.tab, m); if (!cur || !docs.has(cur)) cur = m.tab; look(); }
    if (m.k === "ret" && wait.has(m.n)) { const f = wait.get(m.n); wait.delete(m.n); f(m); }
    if (m.k === "pick" && m.win === wid && PR._pick) PR._pick(m.id);
    if (m.k === "close" && m.win === wid) window.close();
    if (m.k === "ping") say(true);
    if (m.k === "do" && m.win === wid) run(m);
  });
  /* 閱讀頁叫的：把選的字貼進去、把框起來的圖交給它 */
  async function run(m) { for (let i = 0; i < 60 && !(PR.dockAI && PR.dockAI.target && PR.dockAI.target()); i++) await new Promise((f) => setTimeout(f, 200)); if (PR.dockAI && typeof PR.dockAI[m.fn] === "function") PR.dockAI[m.fn](...(m.args || [])); }
  const say = (on) => { const a = PR.dock && PR.dock.current && PR.dock.current(); ch.postMessage({ k: "side", win: wid, on, app: a ? a.name : "" }); };
  chrome.tabs.onActivated.addListener((x) => { if (x.windowId === wid) { if (docs.has(x.tabId)) cur = x.tabId; paint(); } });
  chrome.tabs.onRemoved.addListener((id) => { docs.delete(id); if (cur === id) { cur = [...docs.keys()].pop() || 0; look(); } });
  chrome.tabs.onUpdated.addListener((id, c) => { if (c.url || c.status === "loading") { const was = docs.get(id); if (was && c.url && !/^chrome-extension:/.test(c.url)) { docs.delete(id); if (cur === id) cur = [...docs.keys()].pop() || 0; setTimeout(() => ch.postMessage({ k: "who", win: wid }), 900); paint(); } } });
  window.addEventListener("pagehide", () => say(false));
  document.addEventListener("visibilitychange", () => say(!document.hidden));
  const given = +new URLSearchParams(location.search).get("win");  // 檢查腳本：沒有側邊欄的環境裡當一般分頁開，指定跟著哪個視窗
  (given ? Promise.resolve({ id: given }) : chrome.windows.getCurrent()).then((w) => { wid = w.id; PR.sideId = "s" + w.id; say(true); ch.postMessage({ k: "who", win: wid }); setTimeout(look, 300); });
  if (PR.on) PR.on("dock-changed", () => say(true));
  setTimeout(() => { if (PR.dock && !PR.dock.isOpen()) PR.dock.toggle(true); }, 0);
  if (PR.flux) {
    const root = document.documentElement; PR.flux.mount(document.body);
    const sync = (first) => { const k = PR.look(); PR.flux.mode(k.flow); PR.flux.tune(root.dataset.tune ? k.tune : null); PR.flux.set(root.dataset.flux || "", root.dataset.theme === "dark", { instant: !!first }); };
    sync(true); new MutationObserver(() => sync()).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-flux", "data-tune"] });
  }
  paint();
})(window.PR);
