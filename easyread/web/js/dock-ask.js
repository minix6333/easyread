/* 外部 AI 底下那一排（ChatGPT、Claude、Gemini… 開著時才有）：不用打字也問得動，而且看得到它會讀到什麼。
   - 最左邊「第 36 頁」：問問題時會附上正在讀的這一頁——翻頁就跟著變；點一下可以關掉（同迴紋針裡的那個開關）。
     以前這件事藏在迴紋針選單裡，看不出來它到底有沒有讀到。
   - 快速提問：解釋、重點、舉例、考我、翻譯。按下去就把話寫進它的輸入框、附上那一頁、替你送出。在文件裡選了字時，問的是選的那段。
   - 「＋」加自己常用的（可以寫 {頁}、{標題}、{選取}）；在上面按右鍵改、刪、還原。
   - 最右邊「同時問」：同一個問題一次丟給好幾個 AI，切過去就能比較各家怎麼答。
   送出走的是讀者自己按送出那條路（dock-guest.js 的 submit → dock-ai.js 的 autoSend），附檔、等上傳、重試都一樣。
   PR.askText 是純函式（tests/test_dock_ask.cjs）。 */
(function (root) {
  "use strict";
  const PR = (root.PR = root.PR || {});
  /* 提示詞 → 真的要送的話。d：{ title, page, sel }。選了字就問那段字；沒選就問這一頁 */
  PR.askText = function (tpl, d) {
    const sel = String((d && d.sel) || "").replace(/\s+/g, " ").trim(), page = (d && d.page) || 1;
    const quote = sel ? PR.t("「{q}」", { q: sel.length > 1200 ? sel.slice(0, 1200) + "…" : sel }) : "";
    const what = sel ? quote + PR.t("（第 {p} 頁）", { p: page }) : PR.t("第 {p} 頁", { p: page });
    let s = String(tpl || "").replace(/\{(?:對象|what)\}/g, what).replace(/\{(?:頁|page)\}/g, page).replace(/\{(?:標題|title)\}/g, (d && d.title) || "").replace(/\{(?:選取|selection)\}/g, quote || what);  // i18n-ok 使用者寫的代號
    if (sel && !/\{(?:對象|what|選取|selection)\}/.test(tpl)) s += "\n\n" + what;  // i18n-ok
    return s.trim();
  };
  if (typeof document === "undefined" || !document.body || !PR.$ || !PR.dockAI) return;
  const KEY = "easyread-dock-prompts", MULTI = "easyread-dock-multi";
  const DEF = () => [
    { id: "explain", icon: "bulb", name: PR.t("解釋"), text: PR.t("用白話解釋{what}在講什麼：先說結論，再說為什麼，最後舉一個具體的例子。有公式的話，每個符號代表什麼都說清楚。") },
    { id: "points", icon: "list", name: PR.t("重點"), text: PR.t("把{what}整理成 3 到 5 個重點，一點一句話；一定要記住的那幾個標出來。") },
    { id: "example", icon: "flow", name: PR.t("舉例"), text: PR.t("針對{what}舉一個有數字的具體例子，一步一步算給我看。") },
    { id: "quiz", icon: "question", name: PR.t("考我"), text: PR.t("根據{what}出 3 題考我，由易到難。先不要給答案，等我回答之後再批改、講解。") },
    { id: "trans", icon: "en", name: PR.t("翻譯"), text: PR.t("把{what}翻成繁體中文，專有名詞後面括號附上英文。") },
  ];
  const store = () => Object.assign({ mine: [], hide: [], edit: {} }, PR.ls.get(KEY, null) || {});
  const keep = (o) => { PR.ls.set(KEY, o); paint(true); };
  const list = () => { const s = store(); return DEF().filter((p) => !s.hide.includes(p.id)).map((p) => (s.edit[p.id] ? Object.assign({}, p, { text: s.edit[p.id], changed: true }) : p)).concat(s.mine.map((m) => Object.assign({ icon: "sparkle", mine: true }, m))); };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  const bar = PR.el("div", { id: "dockAsk", hidden: "" });
  const mount = () => { const d = PR.$("#dock"); if (d && bar.parentNode !== d) d.append(bar); };
  const app = () => { const a = PR.dock && PR.dock.current && PR.dock.current(); return a && a.kind !== "app" && PR.dockAI.isAI(a.url) ? a : null; };
  let sig = "", running = false;
  function paint(force) {
    mount();
    const a = app();
    bar.hidden = !a;
    if (!a) { sig = ""; return; }
    const d = PR.dockAI.doc(), on = !a.noPage, now = [a.id, d ? d.id + d.page + (d.sel ? "s" : "") : "", on, running].join("|");
    if (!force && now === sig) return;
    sig = now;
    const label = !d ? PR.t("沒開文件") : d.sel ? PR.t("選的字") : PR.t("第 {p} 頁", { p: d.page });
    const tip = !d ? PR.t("在左邊打開一份文件，它才讀得到") : on ? PR.t("問問題時會附上正在讀的這一頁；點一下關掉") : PR.t("現在不會附上這一頁；點一下打開");
    if (!bar.firstElementChild || force || bar._app !== a.id) {
      bar._app = a.id;
      bar.innerHTML = '<button class="da-doc"></button><div class="da-chips">' + list().map((p) => '<button class="da-c" data-ask="' + PR.esc(p.id) + '" title="' + PR.esc(p.text.replace(/\{what\}/g, PR.t("這一頁")).slice(0, 160)) + '">' + PR.icon(p.icon, "sm") + "<span>" + PR.esc(p.name) + "</span></button>").join("") +
        '</div><button class="da-add" title="' + PR.esc(PR.t("加一個自己常用的提問")) + '">' + PR.icon("plus", "sm") + '</button><button class="da-all" title="' + PR.esc(PR.t("同時問好幾個 AI")) + '">' + PR.icon("layers", "sm") + "</button>";
    }
    const doc = bar.querySelector(".da-doc");
    doc.className = "da-doc" + (on && d ? " on" : "");
    doc.title = tip;
    doc.innerHTML = PR.icon("clip", "sm") + "<span>" + PR.esc(label) + "</span>";
    bar.classList.toggle("busy", running);
  }

  /* 問 apps 裡的每一個（一個一個來：切到它、等它載好、寫進輸入框、送出） */
  async function ask(text, apps) {
    if (running || !text) return;
    const first = apps[0], failed = [];
    running = true; paint();
    const cmp = apps.length > 1 && PR.dockWatch ? PR.dockWatch.compare(apps, text) : null;  // 同時問：答案並排看
    try {
      for (const a of apps) {
        if (apps.length > 1) await PR.dock.select(a.id);
        const v = await PR.dock.ready(a.id, 25000);
        if (!v) { failed.push(a.name); continue; }
        if (apps.length > 1) await sleep(180);
        if (!(await PR.dockAI.typeInto(v, text))) { failed.push(a.name); continue; }
        await sleep(120);  // 網站收到字、送出鈕亮起來
        if (PR.dockWatch) await PR.dockWatch.asked(v, a, cmp).catch(() => {});
        await PR.dockAI.submit(v);
        if (apps.length > 1) for (let i = 0; i < 90 && (await PR.dockAI.sending(v)); i++) await sleep(150);  // 附好、送出去了才換下一個
      }
      if (apps.length > 1) { await PR.dock.select(first.id); if (failed.length || !cmp) PR.toast(failed.length ? PR.t("{names} 沒有問成，其他的都送出了", { names: PR.esc(failed.join(PR.t("、"))) }) : PR.t("{n} 個 AI 都問了，點上面的圖示切換比較", { n: apps.length }), null, 4000); }
    } finally { running = false; paint(true); }
  }
  async function edit(p) {
    const text = await PR.promptText({ title: p ? PR.t("改「{name}」要說的話", { name: p.name }) : PR.t("新的快速提問：要說什麼"), value: p ? p.text.replace(/\{what\}/g, "{對象}") : "", ok: PR.t("存起來"), max: 800, at: bar, body: PR.t("可以寫 {對象}（這一頁或選的字）、{頁}、{標題}") });  // i18n-ok 使用者寫的代號
    if (!text || !text.trim()) return;
    const s = store();
    if (p && !p.mine) s.edit[p.id] = text.trim();
    else if (p) s.mine = s.mine.map((m) => (m.id === p.id ? Object.assign({}, m, { text: text.trim() }) : m));
    else {
      const name = await PR.promptText({ title: PR.t("按鈕上寫什麼（幾個字）"), value: text.trim().replace(/\{[^}]*\}/g, "").slice(0, 4), ok: PR.t("加入"), max: 12, at: bar });
      if (!name) return;
      s.mine.push({ id: "m" + Date.now().toString(36), name: name.trim(), text: text.trim() });
    }
    keep(s);
  }

  /* ---------- 同時問：挑哪幾個、打字、送出 ---------- */
  let pop = null;
  const closePop = () => { if (pop) { pop.remove(); pop = null; } };
  function openPop() {
    if (pop) return closePop();
    const all = PR.dock.apps().filter((a) => a.kind !== "app" && PR.dockAI.isAI(a.url)), saved = PR.ls.get(MULTI, null) || [];
    const on = new Set(all.filter((a) => (saved.length ? saved.includes(a.id) : true)).map((a) => a.id)), d = PR.dockAI.doc();
    pop = PR.el("div", { class: "da-pop" });
    pop.innerHTML = '<div class="da-who">' + all.map((a) => '<button data-who="' + PR.esc(a.id) + '" class="' + (on.has(a.id) ? "on" : "") + '">' + PR.dock.icon(a) + "<span>" + PR.esc(a.name) + "</span></button>").join("") + "</div>" +
      (all.length < 2 ? '<p class="da-hint">' + PR.t("先按上面的「＋」多加一個 AI，才能同時問、比較答案。") + "</p>" : "") +
      '<div class="da-box"><textarea rows="2" placeholder="' + PR.esc(d ? PR.t("同一個問題問這幾個，會附上第 {p} 頁…", { p: d.page }) : PR.t("同一個問題問這幾個…")) + '"></textarea><button class="da-send ch-send" title="' + PR.t("送出（Enter）") + '">' + PR.icon("arrowUp", "sm") + "</button></div>";
    bar.append(pop);
    const ta = pop.querySelector("textarea");
    ta.focus();
    const go = () => { const pick = all.filter((a) => on.has(a.id)), text = ta.value.trim(); if (!text || !pick.length) return; PR.ls.set(MULTI, pick.map((a) => a.id)); closePop(); ask(text, pick); };
    ta.addEventListener("input", () => PR.autosize(ta));
    pop.addEventListener("click", (e) => {
      const w = e.target.closest("[data-who]");
      if (w) { on.has(w.dataset.who) ? on.delete(w.dataset.who) : on.add(w.dataset.who); w.classList.toggle("on"); ta.focus(); }
      else if (e.target.closest(".da-send")) go();
    });
    pop.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closePop(); }
      else if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); go(); }
    });
  }
  document.addEventListener("mousedown", (e) => { if (pop && !pop.contains(e.target) && !e.target.closest(".da-all")) closePop(); }, true);

  bar.addEventListener("click", async (e) => {
    const a = app(), c = e.target.closest("[data-ask]");
    if (!a || pop && pop.contains(e.target)) return;
    if (e.target.closest(".da-all")) return openPop();
    if (e.target.closest(".da-add")) return edit(null);
    if (e.target.closest(".da-doc")) {
      if (!PR.dockAI.doc()) return PR.toast(PR.t("先在左邊打開一份文件"));
      const v = await PR.dock.ready(a.id, 8000);
      if (v) await PR.dockAI.auto(v, a, !!a.noPage);
      return paint(true);
    }
    if (!c) return;
    const d = PR.dockAI.doc(), p = list().find((x) => x.id === c.dataset.ask);
    if (!d) return PR.toast(PR.t("先在左邊打開一份文件，才知道要問哪一頁"));
    if (p) ask(PR.askText(p.text, d), [a]);
  });
  bar.addEventListener("contextmenu", (e) => {
    const c = e.target.closest("[data-ask]"), p = c && list().find((x) => x.id === c.dataset.ask);
    if (!p) return;
    e.preventDefault();
    PR.menu({ x: e.clientX, y: e.clientY }, [{ label: PR.t("改要說的話…"), icon: "edit", fn: () => edit(p) },
      p.changed ? { label: PR.t("還原成預設"), icon: "undo", fn: () => { const s = store(); delete s.edit[p.id]; keep(s); } } : null,
      store().hide.length ? { label: PR.t("把藏起來的放回來"), icon: "redo", fn: () => { const s = store(); s.hide = []; keep(s); } } : null, "-",
      { label: p.mine ? PR.t("删除") : PR.t("藏起來"), icon: p.mine ? "trash" : "x", danger: !!p.mine, fn: () => { const s = store(); if (p.mine) s.mine = s.mine.filter((m) => m.id !== p.id); else s.hide.push(p.id); keep(s); } }]);
  });
  // 翻頁、選字、換分頁：標籤跟著（只讀幾個值，沒變就什麼都不畫；欄沒開、視窗沒在看時不做）
  setInterval(() => { if (document.visibilityState === "visible" && PR.dock && PR.dock.isOpen()) paint(); }, 600);
  PR.on("dock-changed", () => { closePop(); paint(true); });
  PR.dockAsk = { ask, paint: () => paint(true) };
})(typeof window !== "undefined" ? window : globalThis);
