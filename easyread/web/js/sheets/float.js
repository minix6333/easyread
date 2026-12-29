/* 浮在最上面的一張紙（/sheets?float=編號，或 new）：整個小視窗就是一張紙。桌面版由 electron/sheet-float.cjs 開；瀏覽器裡是一個小視窗。
   抓上面那條拖著走；滑過去右上角一排小圖示：換一種紙、待辦、記時間、再一張、釘住、回桌面、收起來。字一樣停筆就存，桌面上那張同時跟著變。 */
(function (PR) {
  "use strict";
  const X = PR.sheets, m = /[?&]float=([a-z0-9]+)/.exec(location.search);
  if (!X || !m) return;
  const { store, Sheet } = X, t = PR.t, ic = (n) => PR.icon(n, "sm"), box = PR.$("#float"), D = window.easyreadDesktop, act = (a, v) => (D && D.sheetAct ? D.sheetAct(a, v).catch(() => null) : null);
  document.body.classList.add("float"); box.hidden = false;
  let q = null, pin = true;
  const kb = (s) => (PR.kbd ? PR.kbd(s) : s);
  function bar() {
    const b = PR.el("div", { class: "fl-t" }, [["paper", "palette", t("換一種紙")], ["todo", "todo", t("待辦（打「[] 」也行）")], ["clock", "clock", t("開會：每一段記下時間")], ["new", "plus", t("再一張（⌘↩）")]].concat(D ? [["pin", "pin", t("一直在最上面")]] : [], [["home", "sheets", t("回桌面")], ["close", "x", t("收起來（Esc）")]])
      .map(([a, i, l]) => '<button type="button" class="btn icon" data-a="' + a + '" title="' + kb(l) + '">' + ic(i) + "</button>").join(""));
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", (e) => { const x = e.target.closest("[data-a]"); if (x) run(x.dataset.a, x); });
    q.el.append(b); lit();
  }
  function lit() { const c = q.el.querySelector("[data-a=clock]"), p = q.el.querySelector("[data-a=pin]"); if (c) c.classList.toggle("lit", !!q.s.clock); if (p) p.classList.toggle("lit", pin); }
  function paint() { if (!q) return; q.w = innerWidth; q.h = innerHeight; q.bgKey = ""; q.paper(Math.min(2, devicePixelRatio || 1)); q.times(); }
  function dress() { const k = q.ed && q.ed.isEditing && q.ed.isEditing(); q.restyle(); paint(); lit(); if (k) q.ed.focus("end"); }
  async function run(a) {
    const s = q.s;
    if (a === "paper") { const L = PR.paper.IDS; s.style = L[(L.indexOf(s.style || "") + 1) % L.length]; PR.ls.set("foli-sheet-style", s.style); store.patch(s, { style: s.style }); dress(); }
    else if (a === "todo") { q.ed.focus("end"); const c = q.ed.current ? q.ed.current() : {}; q.ed.convert(c.kind === "todo" ? "p" : "todo"); }
    else if (a === "clock") { s.clock = !s.clock; if (s.clock) q.stamp(); store.patch(s, { clock: s.clock }); q.head(); q.times(); lit(); q.ed.focus("end"); }
    else if (a === "new") { if (D && D.sheetAct) act("new"); else window.open("/sheets?float=new", "", "popup,width=" + innerWidth + ",height=" + innerHeight); }
    else if (a === "pin") { pin = !pin; await act("pin", pin); lit(); }
    else if (a === "home") { await store.flush(); if (D && D.sheetAct) act("home"); else { if (window.opener && window.opener.PR && window.opener.PR.sheets1) window.opener.PR.sheets1.open({ id: s.id }); window.close(); } }
    else if (a === "close") { await store.flush(); if (D && D.sheetAct) act("close"); else window.close(); }
  }
  async function start() {
    await store.load().catch(() => {});
    const saved = m[1] === "new" ? null : store.all.get(m[1]), text = new URLSearchParams(location.search).get("text") || "";
    const s = saved || store.create({ style: PR.ls.get("foli-sheet-style", ""), text });
    q = new Sheet(s); box.replaceChildren(q.el); q.measure = () => q.h; q.restyle();
    q.edit({ quiet: true }); bar(); paint(); q.ed.focus("end");
    if (text && s._new) { store.touch(s); }
    if (!saved) { const w = setInterval(() => { if (!s._new) { clearInterval(w); act("id", s.id); history.replaceState(null, "", "/sheets?float=" + s.id); } }, 400); }
    document.title = t("快速記事");
  }
  store.on((ev, id) => {  // 桌面上、另一台改了同一張：沒在打字就換上新的
    if (!q || id !== q.id) return;
    const s = store.all.get(id);
    if (ev === "gone" || (s && s.deleted)) { act("close"); return; }
    if (ev === "sheet" && s && q.ed && q.ed.getValue() !== s.text && !s._dirty) { q.ed.setValue(s.text); q.shown = s.text; }
    dress();
  });
  addEventListener("resize", () => paint());
  addEventListener("blur", () => store.flush());
  addEventListener("keydown", (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const cmd = e.metaKey || e.ctrlKey, k = e.key.toLowerCase(), stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === "Escape" && !PR.menuOpen() && !document.querySelector(".popover.open, .bk-menu.open, .bk-pop.open")) { stop(); return run("close"); }
    if (cmd && k === "w") { stop(); return run("close"); }
    if (cmd && (k === "enter" || k === "n")) { stop(); return run("new"); }
    if (cmd && k === "j") { stop(); return run("home"); }
  }, true);
  new MutationObserver(() => q && dress()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  setInterval(() => { if (!document.hidden) store.load().catch(() => {}); }, 6000);
  start();
})(window.PR);
