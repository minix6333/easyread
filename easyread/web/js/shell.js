/* 外殼：一個視窗裡開好幾份文件，上面一排分頁切換；可以分割成兩三格並排看（每格一個分頁），格子之間拖寬度。
   - 第一個分頁永遠是文獻庫（/library）；在文獻庫裡點一篇，就在這裡開成新分頁（frame-bridge.js 把連結轉過來）。
   - 每個分頁是一個 iframe（/read/<id>），切走的只是藏起來，捲到哪、問到哪都還在；關閉分頁才卸掉。開著太多份時，很久沒看的那幾份
     先卸掉省記憶體（分頁還在，點了從原來那一頁接著），正在打字、AI 還在回答的不動。
   - 分頁上的名字、封面、讀到哪裡以文獻庫為準（POST /api/tabs，opentabs.py）：改了名、別台改了名，沒載入的分頁也跟著變；
     標題和文獻庫的卡片同一個（原文標題）。同一個請求把這台開著哪些寫進文獻庫，別台的總覽（overview.js）看得到、點了接著讀。
   - 按下去就切換（不等放開）；左右拖是排順序，旁邊的分頁即時讓位；往下拖出分頁列，放到哪一邊就在那一邊並排。
   - 哪些分頁開著、怎麼分割都記著（localStorage），下次開 App 原樣回來；分頁用到才載入。
   - 快捷鍵：⌘1–9 切分頁，⌘⇧[ ] 上一個／下一個，⌘\ 分割，⌘⇧A 總覽。
   - 右邊可以再開一欄「外部工具」（ChatGPT 之類的網頁，桌面版才有，見 dock.js）：格子會讓出那一欄的寬度。
   PR.shellModel 是純函式（tests/test_shell.cjs）。 */
(function (PR) {
  "use strict";
  const KEY = "easyread-shell";
  const LIB = "lib";
  const paperOf = (url) => { const m = /^\/(?:read|note)\/([^/?#]+)/.exec(url || ""); return m ? m[1] : null; };  // 論文（/read/）和獨立筆記（/note/）都是一個分頁
  const kindOf = (url) => (/^\/note\//.test(url || "") ? "note" : "paper");

  /* ---------- 狀態的純操作：st = {tabs:[{id, kind, url, title}], panes:[{tab, w}], focus, seq} ---------- */
  const M = (PR.shellModel = {
    blank: () => ({ tabs: [{ id: LIB, kind: "library", url: "/library", title: "" }], panes: [{ tab: LIB, w: 1 }], focus: 0, seq: 0 }),
    paneOf: (st, tabId) => st.panes.findIndex((p) => p.tab === tabId),
    focused: (st) => st.panes[st.focus] || st.panes[0],
    /* 開一份：已經開著（同一篇）就切過去；不然加在目前分頁後面。在文獻庫那一格點的、而且還有別格 → 開到別格（文獻庫留著看） */
    open(st, url, title) {
      const pid = paperOf(url);
      let tab = pid ? st.tabs.find((t) => paperOf(t.url) === pid) : null;
      if (!tab) {
        tab = { id: "t" + ++st.seq, kind: kindOf(url), url, title: title || "" };
        const cur = M.focused(st).tab, at = st.tabs.findIndex((t) => t.id === cur);
        st.tabs.splice(at < 0 ? st.tabs.length : at + 1, 0, tab);
      } else if (url && (url.includes("#") || url.length > tab.url.length) && tab.url !== url) tab.url = url;  // 帶了段落錨點：換成新的
      let pane = st.focus;
      const shownAt = M.paneOf(st, tab.id);
      if (shownAt >= 0) pane = shownAt;
      else if (M.focused(st).tab === LIB && st.panes.length > 1) pane = st.panes.findIndex((p) => p.tab !== LIB);
      if (pane < 0) pane = st.focus;
      st.panes[pane].tab = tab.id;
      st.focus = pane;
      return tab;
    },
    show(st, tabId, pane) {
      if (!st.tabs.some((t) => t.id === tabId)) return;
      const at = M.paneOf(st, tabId);
      if (at >= 0) { st.focus = at; return; }  // 已經在某一格：只是把焦點移過去
      const i = pane == null ? st.focus : pane;
      st.panes[i].tab = tabId;
      st.focus = i;
    },
    close(st, tabId) {
      if (tabId === LIB) return;
      const i = st.tabs.findIndex((t) => t.id === tabId);
      if (i < 0) return;
      st.tabs.splice(i, 1);
      st.panes.forEach((p) => {
        if (p.tab !== tabId) return;
        // 這一格改顯示鄰近的、而且沒在別格顯示的分頁；沒有就文獻庫
        const shown = new Set(st.panes.filter((x) => x !== p).map((x) => x.tab));
        const pick = [st.tabs[i - 1], st.tabs[i]].concat(st.tabs).find((t) => t && !shown.has(t.id));
        p.tab = pick ? pick.id : LIB;
      });
      // 兩格顯示同一個分頁沒意義：多的那格收掉
      for (let k = st.panes.length - 1; k > 0 && st.panes.length > 1; k--) if (st.panes.slice(0, k).some((p) => p.tab === st.panes[k].tab)) M.closePane(st, k);
    },
    /* 文件不在了（刪掉、別台刪了同步過來）：指到它的分頁全部關掉——同一份可能並排開了兩個。回傳關掉的分頁 id */
    closeDocs(st, ids) {
      const set = new Set(ids);
      const gone = st.tabs.filter((t) => t.kind !== "library" && set.has(paperOf(t.url))).map((t) => t.id);
      gone.forEach((id) => M.close(st, id));
      return gone;
    },
    /* 分頁的右鍵選單：只留這一個（文獻庫永遠在）、關掉它右邊的。回傳關掉的分頁（{id, url, title, kind}，重開用） */
    closeOthers(st, keep) {
      const gone = st.tabs.filter((t) => t.kind !== "library" && !t.pin && t.id !== keep).map((t) => Object.assign({}, t));
      gone.forEach((t) => M.close(st, t.id));
      if (st.tabs.some((t) => t.id === keep)) M.show(st, keep);
      return gone;
    },
    closeRight(st, id) {
      const at = st.tabs.findIndex((t) => t.id === id);
      if (at < 0) return [];
      const gone = st.tabs.slice(at + 1).filter((t) => t.kind !== "library" && !t.pin).map((t) => Object.assign({}, t));
      gone.forEach((t) => M.close(st, t.id));
      return gone;
    },
    /* 把一個還沒顯示的分頁擺到目前這一格旁邊的新格子（最多三格） */
    beside(st, tabId) {
      if (st.panes.length >= 3 || M.paneOf(st, tabId) >= 0 || !st.tabs.some((t) => t.id === tabId)) return false;
      st.panes.splice(st.focus + 1, 0, { tab: tabId, w: 1 });
      st.panes.forEach((p) => (p.w = 1 / st.panes.length));
      st.focus += 1;
      return true;
    },
    split(st) {
      if (st.panes.length >= 3) return null;
      const shown = new Set(st.panes.map((p) => p.tab));
      const cur = M.focused(st), at = st.tabs.findIndex((t) => t.id === cur.tab);
      const order = st.tabs.slice(at + 1).concat(st.tabs.slice(0, at));
      let tab = order.find((t) => !shown.has(t.id) && t.id !== LIB) || order.find((t) => !shown.has(t.id));  // 先找別的文件，最後才輪到文獻庫
      if (!tab) {  // 全都顯示著：把目前這份再開一份並排
        const src = st.tabs[at] || st.tabs[0];
        tab = { id: "t" + ++st.seq, kind: src.kind, url: src.url, title: src.title };
        st.tabs.splice(at + 1, 0, tab);
      }
      st.panes.splice(st.focus + 1, 0, { tab: tab.id, w: 1 });
      st.panes.forEach((p) => (p.w = 1 / st.panes.length));
      st.focus += 1;
      return tab;
    },
    closePane(st, i) {
      if (st.panes.length <= 1) return;
      st.panes.splice(i, 1);
      const total = st.panes.reduce((a, p) => a + p.w, 0) || 1;
      st.panes.forEach((p) => (p.w = p.w / total));
      st.focus = Math.max(0, Math.min(st.focus >= i ? st.focus - 1 : st.focus, st.panes.length - 1));
    },
    move(st, tabId, before) {  // 拖排順序：放到 before 這個分頁前面（null＝最後）；文獻庫永遠第一個，釘選的永遠在沒釘的前面
      if (tabId === LIB || tabId === before) return;
      const t = st.tabs.find((x) => x.id === tabId);
      if (!t) return;
      st.tabs = st.tabs.filter((x) => x.id !== tabId);
      let i = before ? st.tabs.findIndex((x) => x.id === before) : st.tabs.length;
      const pins = 1 + st.tabs.filter((x) => x.pin).length;
      i = t.pin ? Math.min(Math.max(i, 1), pins) : Math.max(i, pins);
      st.tabs.splice(i, 0, t);
    },
    pin(st, tabId, on) {  // 釘選：只剩封面、靠最左邊；「關閉其他」「關閉右邊」不會關到它
      const t = st.tabs.find((x) => x.id === tabId);
      if (!t || t.id === LIB) return;
      if (on) t.pin = true; else delete t.pin;
      st.tabs = st.tabs.filter((x) => x.id !== tabId);
      st.tabs.splice(1 + st.tabs.filter((x) => x.pin).length, 0, t);
    },
    /* 把分頁拖到第 i 格的 side（"left"／"right"＝在那一邊多開一格；"center"＝就在那一格看）。
       已經顯示在別格的：移過去（中間＝兩格對調）；那一格只有它自己時，原來的位置補上旁邊的分頁。做不到（已經三格）回 false */
    place(st, tabId, i, side) {
      if (!st.tabs.some((t) => t.id === tabId) || !st.panes[i]) return false;
      const from = M.paneOf(st, tabId), target = st.panes[i];
      if (side === "center") {
        if (from >= 0 && from !== i) st.panes[from].tab = target.tab;
        target.tab = tabId;
        st.focus = i;
        return true;
      }
      if (from < 0 && st.panes.length >= 3) return false;
      if (from >= 0 && st.panes.length > 1) {
        if (from === i) return false;
        st.panes.splice(from, 1);
      } else if (from >= 0) {
        const at = st.tabs.findIndex((t) => t.id === tabId), near = [st.tabs[at - 1], st.tabs[at + 1]].concat(st.tabs).find((t) => t && t.id !== tabId && t.id !== LIB) || st.tabs[0];
        if (near.id === tabId) return false;
        target.tab = near.id;
      }
      const to = st.panes.indexOf(target) + (side === "right" ? 1 : 0);
      st.panes.splice(to, 0, { tab: tabId, w: 1 });
      st.panes.forEach((p) => (p.w = 1 / st.panes.length));
      st.focus = to;
      return true;
    },
    step(st, dir) {  // 上一個／下一個分頁（在目前這一格）
      const cur = M.focused(st).tab, at = st.tabs.findIndex((t) => t.id === cur);
      const n = st.tabs.length;
      for (let k = 1; k < n; k++) {
        const t = st.tabs[((at + dir * k) % n + n) % n];
        if (M.paneOf(st, t.id) < 0) { st.panes[st.focus].tab = t.id; return t; }
      }
      return null;
    },
  });
  if (typeof document === "undefined" || !document.getElementById("tabs")) return;

  /* ---------- 存取 ---------- */
  function load() {
    const saved = PR.ls.get(KEY, null);
    const st = M.blank();
    if (saved && Array.isArray(saved.tabs)) {
      const tabs = saved.tabs.filter((t) => t && t.id && (t.kind === "paper" || t.kind === "note") && paperOf(t.url)).map((t) => Object.assign({ id: String(t.id), kind: kindOf(t.url), url: String(t.url), title: String(t.title || "") }, t.pin ? { pin: true } : {}));
      st.tabs = st.tabs.concat(tabs);
      st.seq = Number(saved.seq) || tabs.length;
      const ids = new Set(st.tabs.map((t) => t.id));
      const panes = (Array.isArray(saved.panes) ? saved.panes : []).filter((p) => p && ids.has(p.tab)).map((p) => ({ tab: p.tab, w: Number(p.w) > 0 ? Number(p.w) : 1 }));
      const seen = new Set();
      st.panes = panes.filter((p) => !seen.has(p.tab) && seen.add(p.tab)).slice(0, 3);
      if (!st.panes.length) st.panes = [{ tab: LIB, w: 1 }];
      st.focus = Math.max(0, Math.min(Number(saved.focus) || 0, st.panes.length - 1));
    }
    return st;
  }
  const st = load();
  const restored = new Set(st.tabs.filter((t) => t.kind !== "library").map((t) => t.id));  // 上次留下來的分頁（還沒對過它們的文件還在不在）
  const save = () => PR.ls.set(KEY, { tabs: st.tabs.filter((t) => t.kind !== "library"), panes: st.panes, focus: st.focus, seq: st.seq });

  /* ---------- iframe ---------- */
  const frames = {};  // tab id → iframe
  const framesBox = PR.$("#frames");
  /* 新開的分頁：iframe 先透明地排在那一格上載入，等它說「畫好了」（frame-bridge.js 的 PR.painted）才淡入換上來；
     這段時間原來顯示在那一格的分頁繼續蓋著——不會先閃一下只有工具列、還沒有內容的空白頁。最多等 0.9 秒。
     那一格本來是空的（剛開 App、並排多開一格）就直接露出來。已經載好的分頁切過去不受影響（一樣是立刻換）。 */
  const warm = new Map();  // 還沒畫好、先不露出來的分頁 id → 保底的計時器
  let lastIn = [];         // 每一格現在看得到的是哪個分頁（換新分頁的那一下，舊的先留著蓋住）
  const busy = new Map();  // 分頁 id → "ai"（AI 正在回答）／"fresh"（在背景回答好了，還沒去看）
  const seen = new Map();  // 分頁 id → 最後一次看得到的時間（太久沒看的先卸掉，見 sweep）
  function revealed(id) {
    if (!warm.has(id)) return;
    clearTimeout(warm.get(id));
    warm.delete(id);
    const f = frames[id];
    if (f) f.classList.remove("warming");
    const el = f && strip.querySelector('.tab[data-tab="' + id + '"]');
    if (el) el.classList.remove("loading");
    PR.emit("tab-revealed", id);
    setTimeout(layout, 190);  // 淡入（shell.css，.16 秒）做完才把底下原來那個藏起來
  }
  function frame(tab) {
    let f = frames[tab.id];
    if (f) return f;
    f = document.createElement("iframe");
    f.src = tab.url + (tab.jump ? "#" + tab.jump : "");  // jump：這次要直接看哪裡（見 openUrl），只用一次
    delete tab.jump;
    f.title = tab.title || tab.id;
    f.className = "hidden warming";
    warm.set(tab.id, setTimeout(() => revealed(tab.id), 900));
    framesBox.append(f);
    frames[tab.id] = f;
    return f;
  }
  function tabOfSource(src) {
    return st.tabs.find((t) => frames[t.id] && frames[t.id].contentWindow === src) || null;
  }

  /* ---------- 分頁上的名字、封面、讀到哪（以文獻庫為準） ---------- */
  const meta = new Map();   // 文件 id → opentabs.py 給的那幾樣
  let far = [];             // 別台電腦開著的 [{id, name, at, tabs}]
  const docOf = (t) => paperOf(t.url);
  const info = (t) => meta.get(docOf(t)) || null;
  const titleOf = (d, full) => (d.kind === "note" ? d.title || PR.t("未命名筆記") : PR.titles(d)[full ? "main" : "short"]);
  const tabTitle = (t, full) => (t.kind === "library" ? PR.t("文獻庫") : info(t) ? titleOf(info(t), full) : t.title || docOf(t) || "");
  const pageOf = (id) => { const p = PR.ls.get("easyread-last-page:" + id, null); return (p && p.page) || (meta.get(id) || {}).page || 0; };
  let asking = false, askAgain = false, askT = 0, askedAt = 0;
  async function pull() {
    if (asking) { askAgain = true; return; }
    asking = true; askedAt = Date.now();
    try {
      if (!PR.token) PR.token = (await (await fetch("/api/notes", { cache: "no-store" })).json()).token || "";
      const cur = st.tabs.find((t) => t.id === M.focused(st).tab);
      const r = await PR.api("/api/tabs", { method: "POST", body: {
        tabs: st.tabs.filter((t) => t.kind !== "library").map((t) => ({ kind: t.kind, id: docOf(t), title: tabTitle(t), page: pageOf(docOf(t)) || undefined, pin: t.pin || undefined })),
        active: cur && cur.kind !== "library" ? docOf(cur) : "", want: closed.map((t) => paperOf(t.url)) } });
      meta.clear();
      for (const id in r.docs || {}) meta.set(id, r.docs[id]);
      far = r.others || [];
      for (const t of st.tabs) if (info(t)) t.title = tabTitle(t);  // 記著：下次一開場、還沒問到之前就是對的名字
      if ((r.missing || []).length) closeDocs(r.missing.filter((id) => !st.tabs.some((t) => docOf(t) === id && frames[t.id])));  // 沒載入的分頁，文件已經不在了；載入中的那一格自己會說
      renderTabs(); save();
      PR.emit("tabs-meta");
    } catch (e) { if (e.status === 403 || e.status === 401) PR.token = ""; /* 連不上就留著原來的，下一輪再問 */ }
    asking = false;
    if (askAgain) { askAgain = false; pullSoon(); }
  }
  const pullSoon = (ms) => { clearTimeout(askT); askT = setTimeout(pull, ms == null ? 500 : ms); };
  const pullStale = (age) => { if (Date.now() - askedAt > age) pullSoon(0); };
  setInterval(() => { if (document.visibilityState === "visible") pullStale(20000); }, 5000);
  window.addEventListener("focus", () => pullStale(3000));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") pullStale(3000); });

  /* ---------- 畫 ---------- */
  const tabsEl = PR.$("#tabs"), panesEl = PR.$("#panes");
  /* 分頁列不整排重畫：照 id 對上已經有的元素，只改它的樣子。整排換掉的話滑鼠正停著的那顆會閃一下，
     新開的、關掉的也沒辦法單獨做「長出來／縮回去」（shell.css 的 @starting-style 和 .tab.out）。 */
  const strip = PR.el("div", { class: "tabs-strip" }), tabsEnd = PR.el("div", { class: "tabs-end" });
  tabsEl.append(strip, tabsEnd);
  const plus = PR.el("button", { class: "tab-new", "data-act": "new", title: PR.t("開啟文件（⌘T）") }, PR.icon("plus", "sm"));
  strip.append(plus);
  /* 目前分頁底下那片亮的金屬是同一塊，換分頁時像果凍一樣拉過去：前緣的彈簧硬、後緣的軟，所以會先伸長再收回來。
     分頁自己的寬度也會動（新開、關掉、變擠），每一格都照當下的位置追，停了就不再算 */
  const knob = PR.el("i", { class: "tab-knob", "aria-hidden": "true" });
  strip.append(knob);
  const calm = matchMedia("(prefers-reduced-motion: reduce)");
  let kn = null, knRaf = 0;
  function moveKnob(now) {
    const on = strip.querySelector(".tab.on:not(.out)");
    strip.classList.toggle("knobbed", !!on);
    if (!on) { kn = null; return; }
    if (!kn || now || calm.matches || document.visibilityState === "hidden") { const l = on.offsetLeft; kn = { l, r: l + on.offsetWidth, vl: 0, vr: 0 }; paintKnob(); if (now || calm.matches) return; }
    if (!knRaf) { let last = 0, quiet = 0; const step = (t) => {
      const el = strip.querySelector(".tab.on:not(.out)");
      if (!el || !kn) { knRaf = 0; return; }
      const dt = Math.min(0.032, last ? (t - last) / 1000 : 0.016); last = t;
      const L = el.offsetLeft, R = L + el.offsetWidth, right = L > kn.l;
      for (let i = 0; i < 2; i++) {  // 一格算兩步：彈簧硬的時候才不會抖
        const h = dt / 2, kl = right ? 260 : 620, kr = right ? 620 : 260;
        kn.vl += ((L - kn.l) * kl - kn.vl * 2 * Math.sqrt(kl) * 0.86) * h; kn.vr += ((R - kn.r) * kr - kn.vr * 2 * Math.sqrt(kr) * 0.86) * h;
        kn.l += kn.vl * h; kn.r += kn.vr * h;
      }
      if (Math.abs(L - kn.l) + Math.abs(R - kn.r) < 0.4 && Math.abs(kn.vl) + Math.abs(kn.vr) < 6) { kn.l = L; kn.r = R; kn.vl = kn.vr = 0; quiet++; } else quiet = 0;
      paintKnob();
      knRaf = quiet > 18 ? 0 : requestAnimationFrame(step);
    }; knRaf = requestAnimationFrame(step); }
  }
  function paintKnob() { knob.style.transform = "translateX(" + kn.l.toFixed(2) + "px)"; knob.style.width = Math.max(8, kn.r - kn.l).toFixed(2) + "px"; }
  addEventListener("resize", () => moveKnob(true));
  function makeTab(t) {
    const el = document.createElement("div");
    el.dataset.tab = t.id;
    el.setAttribute("role", "tab");
    el.innerHTML = t.kind === "library" ? '<i class="foli-mark flat"></i><span class="tt"></span>'
      : '<i class="tc"></i><span class="tt"></span><button class="x" data-x="' + PR.esc(t.id) + '" aria-label="' + PR.t("关闭") + '">' + PR.icon("x", "sm") + '</button><i class="tp"></i>';
    return el;
  }
  const NOTE_ICON = (d) => (d && d.icon && PR.hasIcon(d.icon) ? d.icon : "notebook");
  let lastTab = null;
  function renderTabs() {
    const shown = new Set(st.panes.map((p) => p.tab)), cur = M.focused(st).tab, many = st.panes.length > 1;
    const have = new Map(PR.$$(".tab[data-tab]:not(.out)", strip).map((el) => [el.dataset.tab, el]));
    let prev = null;
    for (const t of st.tabs) {
      let el = have.get(t.id);
      if (el) have.delete(t.id); else el = makeTab(t);
      const d = info(t), keep = ["dragging", "fresh"].filter((c) => el.classList.contains(c)).map((c) => " " + c).join("");
      const cls = "tab " + t.kind + (t.id === cur ? " on" : "") + (many && shown.has(t.id) ? " shown" : "") + (t.kind === "library" ? " lib" : "") + (t.pin ? " pin" : "") + (warm.has(t.id) ? " loading" : "") + (busy.get(t.id) ? " " + busy.get(t.id) : "") + keep;
      if (el.className !== cls) el.className = cls;
      el.setAttribute("aria-selected", String(t.id === cur));
      const title = tabTitle(t), full = tabTitle(t, true), tt = el.querySelector(".tt");
      if (el.getAttribute("aria-label") !== full) el.setAttribute("aria-label", full);
      if (t.kind !== "library") el.dataset.card = "tab";  // 滑過去是一張預覽卡（tips.js → PR.tipCard）
      if (tt.textContent !== title) tt.textContent = title;
      const face = el.querySelector(".tc");
      if (face) {
        const pic = d && d.cover ? "url(" + d.cover + ")" : "", mark = pic ? "" : d && d.kind === "note" || t.kind === "note" ? NOTE_ICON(d) : "book", key = pic + mark + ((d && d.color) || "");
        if (face._key !== key) { face._key = key; face.style.backgroundImage = pic; face.innerHTML = mark ? PR.icon(mark, "sm") : ""; face.classList.toggle("pic", !!pic); if (d && d.color) face.dataset.c = d.color; else delete face.dataset.c; }
        const p = d && d.kind === "paper" ? Math.round((d.progress || 0) * 100) : 0;
        if (el._p !== p) { el._p = p; el.style.setProperty("--p", p + "%"); }
      }
      let want = prev ? prev.nextSibling : strip.firstChild;
      while (want && want !== el && want.classList && want.classList.contains("out")) want = want.nextSibling;  // 正在縮回去的不算位置
      if (want !== el) strip.insertBefore(el, want);
      prev = el;
    }
    for (const el of have.values()) {  // 關掉的：縮回去再拿掉（動畫關著時 transitionend 不會來，用計時器保底）
      el.style.maxWidth = el.offsetWidth + "px";  // 從現在的寬度縮回去（從 max-width 的上限開始縮的話，前三分之一看起來沒動）
      el.style.flexBasis = el.offsetWidth + "px";
      void el.offsetWidth;
      el.classList.add("out");
      setTimeout(() => el.remove(), 220);
    }
    if (strip.lastChild !== plus) strip.append(plus);
    const end = (many ? '<button class="btn icon" data-act="closepane" title="' + PR.t("關閉此窗格") + '">' + PR.icon("x", "sm") + "</button>" : "") +
      (PR.sheets1 ? PR.sheets1.button() : "") + '<button class="btn icon" data-act="split" title="' + PR.t("並排再開一格（⌘\\）") + '"' + (st.panes.length >= 3 ? " disabled" : "") + ">" + PR.icon("panel", "sm") + "</button>" +
      (PR.overview ? '<button class="btn icon" data-act="overview" title="' + PR.t("所有分頁（⌘⇧A）") + '">' + PR.icon("layers", "sm") + (far.length ? '<i class="far-dot"></i>' : "") + "</button>" : "") +
      (PR.stylePicker ? '<button class="btn icon" data-act="style" title="' + PR.t("風格") + '"><i class="style-dot"></i></button>' : "") + (PR.dock ? PR.dock.button() : "");
    if (tabsEnd._html !== end) { tabsEnd._html = end; tabsEnd.innerHTML = end; }
    const on = strip.querySelector(".tab.on");
    if (on && strip.scrollWidth > strip.clientWidth + 2) on.scrollIntoView({ block: "nearest", inline: "nearest" });  // 分頁多到要捲：目前這個一定看得到
    moveKnob(tabsEl.classList.contains("booting"));
    if (PR.flux) PR.flux.busy(Array.from(busy.values()).includes("ai"));  // AI 在回答：底下那片慢慢地流
    if (PR.flux && cur !== lastTab) { if (lastTab) PR.flux.kick(0.6); lastTab = cur; }
    document.title = (cur === LIB ? "" : tabTitle(st.tabs.find((t) => t.id === cur) || {}) + " · ") + "FOLI";
  }
  /* 分頁的預覽卡：封面、全名、讀到第幾頁、幾則筆記（tips.js 滑過去時來要） */
  PR.tipCard = function (el) {
    const t = st.tabs.find((x) => x.id === el.dataset.tab), d = t && info(t);
    if (!t || PR.$(".tab.dragging", strip)) return "";
    const bits = !d ? [] : d.kind === "note" ? [d.chars ? PR.t("{n} 字", { n: d.chars }) : PR.t("空白筆記"), PR.relTime(d.updated)]
      : [d.pages ? PR.t("第 {p} / {n} 頁", { p: pageOf(docOf(t)) || 1, n: d.pages }) : "", d.notes ? PR.t("{n} 則筆記", { n: d.notes }) : ""];
    const who = d && d.kind === "paper" ? [String(d.authors || "").split(/[,，;]/)[0], d.year].filter(Boolean).join(" · ") : "";
    return (d && d.cover ? '<img src="' + PR.esc(d.cover) + '" alt="">' : "") + "<b>" + PR.esc(tabTitle(t, true)) + "</b>" + (who ? "<em>" + PR.esc(who) + "</em>" : "") +
      (bits.filter(Boolean).length ? "<em>" + bits.filter(Boolean).map(PR.esc).join('<i class="sep"></i>') + "</em>" : "") + (d && d.kind === "paper" && d.progress ? '<u style="--p:' + Math.round(d.progress * 100) + '%"></u>' : "");
  };
  function renderPanes() {
    document.body.classList.toggle("split", st.panes.length > 1);
    panesEl.innerHTML = st.panes.map((p, i) => (i ? '<div class="gap" data-gap="' + i + '"></div>' : "") +
      '<div class="pane' + (i === st.focus ? " on" : "") + '" data-pane="' + i + '" style="flex-grow:' + (p.w * 1000).toFixed(0) + '"></div>').join("");
    layout();
  }
  /* 把每一格的 iframe 蓋到格子上；其他的藏起來（尺寸跟著目前那一格，裡面的排版才不會亂） */
  function layout() {
    const slots = PR.$$(".pane", panesEl).map((el) => el.getBoundingClientRect());
    const cur = slots[st.focus] || slots[0];
    // 還沒畫好的新分頁：那一格原來顯示的分頁先留著蓋住；原來是空的就不用等，直接露出來
    const cover = new Map(), now = [];
    st.panes.forEach((p, i) => {
      const was = lastIn[i];
      if (warm.has(p.tab) && was && was !== p.tab && frames[was] && !warm.has(was) && M.paneOf(st, was) < 0) cover.set(was, i);
      else if (warm.has(p.tab)) revealed(p.tab);
      now[i] = cover.has(was) && cover.get(was) === i ? was : p.tab;
    });
    for (const t of st.tabs) {
      const f = frames[t.id];
      if (!f) continue;
      let i = M.paneOf(st, t.id);
      if (i < 0 && cover.has(t.id)) i = cover.get(t.id);
      const r = i >= 0 ? slots[i] : cur;
      if (!r) continue;
      Object.assign(f.style, { left: Math.round(r.left) + "px", top: Math.round(r.top) + "px", width: Math.round(r.width) + "px", height: Math.round(r.height) + "px" });
      if (i >= 0 && f.classList.contains("hidden")) { try { const w = f.contentWindow.PR; w.freshLook(); if (w.emit) setTimeout(() => w.emit("shown"), 0); } catch (e) { /* 還在載 */ } }  // 藏著的時候換過主題：先換好再出來
      f.classList.toggle("hidden", i < 0);
      rest(t.id, i < 0);
    }
    lastIn = now;
    for (const p of st.panes) { seen.set(p.tab, Date.now()); if (busy.get(p.tab) === "fresh") busy.delete(p.tab); }
  }
  function render() {
    for (const p of st.panes) frame(st.tabs.find((t) => t.id === p.tab));  // 顯示中的才載入
    layoutOnly();
    save();
    pullSoon();
  }
  const layoutOnly = () => { renderPanes(); renderTabs(); mark(); };

  /* ---------- 上一頁、下一頁 ----------
     滑鼠側邊的鍵、⌘[ ⌘]（Windows 是 Alt+← →）、觸控板三指左右滑。先問目前這一格自己有沒有可以退的（閱讀頁跳轉之前的位置），
     沒有才回到前一個地方：前一個分頁，或文獻庫的前一個畫面；那個分頁已經關掉就重新打開。
     不用瀏覽器自己的歷史：它只認得網址，會一路退到啟動時的載入畫面，停在那裡出不來 */
  const trail = { list: [], at: -1, moving: false, t: 0 };
  /* 文件、筆記刪掉了：退回去也沒有東西，從記著的地方拿掉（不然每按一次上一頁都停在那裡） */
  function forget(ids) {
    const gone = new Set(ids.map(String)), dead = (u) => gone.has(paperOf(u));
    for (let i = closed.length; i--;) if (dead(closed[i].url)) closed.splice(i, 1);
    const keep = []; let at = trail.at; trail.list.forEach((p, i) => { if (p.id === LIB || !dead(p.url)) keep.push(p); else if (i <= trail.at) at--; });
    trail.list = keep; trail.at = Math.max(keep.length ? 0 : -1, at);
  }
  const libHere = () => { try { const L = frames[LIB].contentWindow.PR.lib; return L && L.view ? { view: L.view, tag: L.tag || "" } : null; } catch (e) { return null; } };
  const here = () => { const t = st.tabs.find((x) => x.id === M.focused(st).tab); return !t ? null : t.id === LIB ? { id: LIB, lib: libHere() } : { id: t.id, url: t.url.split("#")[0], title: t.title }; };
  const sameSpot = (a, b) => !!a && !!b && a.id === b.id && (a.id !== LIB || !a.lib || !b.lib || (a.lib.view === b.lib.view && a.lib.tag === b.lib.tag));
  function mark() {
    if (trail.moving) return;
    const h = here(), cur = trail.list[trail.at]; if (!h) return;
    if (sameSpot(cur, h)) { if (h.lib) cur.lib = h.lib; return; }
    trail.list.splice(trail.at + 1); trail.list.push(h); if (trail.list.length > 80) trail.list.shift(); trail.at = trail.list.length - 1;
  }
  function reach(p) {  // 回到記著的那個地方；回不去（文件已經不在）就說 false
    if (p.id === LIB) {
      let L = null; try { L = frames[LIB].contentWindow.PR.lib; } catch (e) { /* 還沒載好：先切過去就好 */ }
      if (p.lib && p.lib.tag && L && L.cats && !L.cats().includes(p.lib.tag)) return false;  // 那個分類改名、刪掉了
      M.show(st, LIB); render(); focusFrame(LIB); const now = libHere();
      if (p.lib && L && !(now && now.view === p.lib.view && now.tag === (p.lib.tag || ""))) { try { if (p.lib.tag) L.goCat(p.lib.tag); else L.goView(p.lib.view); } catch (e) { /* 同上 */ } }  // 本來就在那個畫面：不動，捲到哪裡還在哪裡
      return true;
    }
    const t = st.tabs.find((x) => x.id === p.id) || st.tabs.find((x) => x.url.split("#")[0] === p.url);
    if (t) { p.id = t.id; M.show(st, t.id); render(); focusFrame(t.id); return true; }
    if (meta.size && !meta.has(paperOf(p.url)) && !closed.some((c) => c.url.split("#")[0] === p.url)) return false;
    openUrl(p.url, p.title); p.id = M.focused(st).tab; return true;
  }
  function travel(dir) {
    const now = performance.now(); if (now - trail.t < 120) return true; trail.t = now;  // Windows 上按一下側鍵可能來兩次（頁面的事件、系統的命令）
    const f = frames[M.focused(st).tab];
    try { const P = f.contentWindow.PR; if (dir < 0 && P.stepBack && P.stepBack()) return true; if (dir > 0 && P.stepForth && P.stepForth()) return true; } catch (e) { /* 還在載 */ }
    mark();
    for (let i = trail.at + dir; trail.list[i]; i += dir) {
      if (sameSpot(trail.list[i], trail.list[trail.at])) continue;
      trail.moving = true; let ok = false; try { ok = reach(trail.list[i]); } finally { trail.moving = false; }
      if (ok) { trail.at = i; return true; }
    }
    return false;
  }
  window.addEventListener("resize", layout);
  PR.shellLayout = layout;  // 右邊的外部工具欄開關、改寬度後叫（dock.js）
  PR.on("dock-changed", () => { renderTabs(); layout(); });

  /* ---------- 動作 ---------- */
  function openUrl(url, title, beside, hero, source) {
    if (/^https?:/.test(url)) { try { const u = new URL(url); if (u.origin !== location.origin) return; url = u.pathname + u.search + u.hash; } catch (e) { return; } }
    if (url.startsWith("/open")) {  // 桌面版的 easyread:// 連結：請伺服器找出是哪一篇
      fetch(url).then((r) => { const o = new URL(r.url).searchParams.get("open"); if (o) openUrl(o); }).catch(() => {});
      return;
    }
    if (!paperOf(url)) return;
    // #page=12、#find=詞：只是「這次開到哪裡」（全文搜尋的結果、筆記裡的出處），不是這個分頁的位址——不記在分頁上，
    // 不然下次開 App 又被帶回那一頁，而不是接著上次讀到的地方（#talk 也是：只有這次要打開講稿）。#b-…（段落）照舊記著
    const hash = url.includes("#") ? url.slice(url.indexOf("#") + 1) : "", jump = /(^|&)(page|find)=|^talk$/.test(hash);
    const tab = beside ? addBeside(jump ? url.split("#")[0] : url, title) : M.open(st, jump ? url.split("#")[0] : url, title);
    if (!tab) return;
    const f = frames[tab.id];
    if (hero) PR.emit("tab-opening", { id: tab.id, url, hero, beside: !!beside, fresh: !f, source });
    if (f && hash && f.contentWindow) { try { f.contentWindow.location.hash = hash; } catch (e) { /* 不同來源不會發生 */ } }
    else if (!f && jump) tab.jump = hash;
    render();
    focusFrame(tab.id);
  }
  /* 在旁邊並排打開（快速開啟的 ⌘Enter）：目前這一格不動，新的一格擺它；已經三格了就照平常開 */
  function addBeside(url, title) {
    const pid = paperOf(url);
    let tab = st.tabs.find((t) => paperOf(t.url) === pid);
    if (!tab) {
      tab = { id: "t" + ++st.seq, kind: kindOf(url), url, title: title || "" };
      st.tabs.splice(st.tabs.findIndex((t) => t.id === M.focused(st).tab) + 1, 0, tab);
    }
    if (!M.beside(st, tab.id)) M.show(st, tab.id);
    return tab;
  }
  window.easyreadOpen = openUrl;
  function focusFrame(id) { const f = frames[id]; if (f && f.contentWindow) setTimeout(() => f.contentWindow.focus(), 0); }
  /* 剛關掉的分頁（最多記 12 個，只在這次開著的期間）：⌘⇧T、分頁的右鍵選單可以開回來。文件被刪掉而收掉的不記 */
  const closed = [];
  const remember = (t) => { if (t && t.kind !== "library") { closed.push({ url: t.url, title: t.title }); if (closed.length > 12) closed.shift(); } };
  function dropFrame(id) { const f = frames[id]; if (f) { f.remove(); delete frames[id]; } restored.delete(id); busy.delete(id); seen.delete(id); if (warm.has(id)) { clearTimeout(warm.get(id)); warm.delete(id); } }  // 卸掉前 iframe 裡的 pagehide 會把進度送出去
  /* 同時載著的文件太多：每一份都是一整頁（文字層、頁面圖、卡片），開一整天記憶體越吃越多、整個 App 越來越鈍。
     超過 LIVE 份時，最久沒看、而且看不到超過 IDLE 的先卸掉；分頁留著，點了重新載入、接著上次那一頁。
     正在打字、AI 還在回答、有東西還沒存上去的不動（那一頁自己說：PR.canSleep） */
  const LIVE = 6, IDLE = 12 * 60000;
  function sweep(force) {
    const ids = st.tabs.filter((t) => t.kind !== "library" && frames[t.id]).map((t) => t.id);
    const old = ids.filter((id) => M.paneOf(st, id) < 0 && !warm.has(id) && !busy.get(id) && (force || Date.now() - (seen.get(id) || 0) > IDLE)).sort((a, b) => (seen.get(a) || 0) - (seen.get(b) || 0));
    let over = ids.length - LIVE;
    const slept = [];
    for (const id of old) {
      if (over <= 0) break;
      let ok = true;
      try { const P = frames[id].contentWindow.PR; ok = !P || !P.canSleep || P.canSleep(); } catch (e) { ok = false; }
      if (!ok) continue;
      frames[id].remove(); delete frames[id]; over--; slept.push(id);
    }
    return slept;
  }
  setInterval(sweep, 60000);
  function closeTab(id) {
    if (id === LIB) return;
    const gone = st.tabs.find((t) => t.id === id);
    remember(gone);
    if (gone && frames[id]) PR.emit("tab-closing", { id, frame: frames[id], shown: M.paneOf(st, id) >= 0, path: gone.url.split(/[?#]/)[0], title: tabTitle(gone, true) });
    dropFrame(id);
    M.close(st, id);
    render();
    focusFrame(M.focused(st).tab);
  }
  function reopen() {
    const t = closed.pop();
    if (t) openUrl(t.url, t.title);
    return !!t;
  }
  PR.shellClosed = () => closed.length;
  function goHome(url) {
    const lib = frames[LIB];
    // 文獻庫那一格一直開著，停在離開時的分類和位置：直接切過去就好。以前每次都帶著「回到哪個分類」重新載入，會閃一下、捲動位置也沒了
    if (!lib && url && url.includes("?")) st.tabs[0].url = url;
    M.show(st, LIB);
    render();
    focusFrame(LIB);
  }

  /* 文件、筆記不在了：開著它的分頁跟著收（iframe 卸掉、狀態存好）。回傳收了幾個 */
  function closeDocs(ids) {
    const gone = M.closeDocs(st, ids); forget(ids);
    gone.forEach(dropFrame);
    if (gone.length) { render(); focusFrame(M.focused(st).tab); }
    return gone.length;
  }
  function tellLibrary(except) {
    const lib = frames[LIB];
    if (lib && lib.contentWindow && lib.contentWindow !== except) lib.contentWindow.postMessage({ easyread: true, type: "notes-changed" }, location.origin);
  }
  window.addEventListener("message", (e) => {
    if (e.origin !== location.origin || !e.data || !e.data.easyread) return;
    const from = tabOfSource(e.source), d = e.data;
    if (d.type === "open") openUrl(String(d.url || ""), "", !!d.beside, d.hero, e.source);
    else if (d.type === "home") goHome(String(d.url || ""));
    else if (d.type === "title" && from) {  // 筆記改標題時一邊打一邊跟上；文件的名字以文獻庫為準（還沒問到之前先用這個）
      const title = String(d.title || "").replace(/\s*·\s*FOLI$/, ""), m = info(from);
      if (m && m.kind === "note") m.title = title;
      if (!m || m.kind === "note") from.title = title;
      renderTabs(); save();
    }
    else if (d.type === "busy" && from) {  // 這一格的 AI 開始回答／答完了：分頁上看得到，不用一直切回去看
      if (d.on) busy.set(from.id, "ai");
      else if (busy.get(from.id) === "ai") { if (M.paneOf(st, from.id) >= 0) busy.delete(from.id); else busy.set(from.id, "fresh"); }
      renderTabs();
    }
    else if (d.type === "docs-changed") pullSoon(120);  // 文獻庫改了標題、封面、狀態
    else if (d.type === "focus" && from) {
      if (PR.dockFloat) PR.dockFloat.outside();  // 點到閱讀頁、文獻庫：沒釘選的漂浮小視窗收起來
      const i = M.paneOf(st, from.id); if (i >= 0 && i !== st.focus) { st.focus = i; renderTabs(); renderPanes(); save(); }
    }
    else if (d.type === "key") key(String(d.key), !!d.shift);
    else if (d.type === "travel") {
      const i = from ? M.paneOf(st, from.id) : -1; if (i >= 0 && i !== st.focus) { st.focus = i; renderTabs(); renderPanes(); }  // 並排時：滑鼠在哪一格，就是那一格退
      travel(d.dir < 0 ? -1 : 1);
    }
    else if (d.type === "lib-view") mark();  // 文獻庫換了畫面：記一筆，上一頁才回得去
    else if (d.type === "painted" && from) { PR.emit("tab-painted", from.id); revealed(from.id); }  // 新開的分頁畫好了：淡入換上來
    else if (d.type === "drag-file") { if (PR.fileDragHint) PR.fileDragHint(); }  // 有人拖著 PDF 經過某一格：整面變成匯入的入口（shell-fx.js）
    else if (d.type === "drag-link") { if (PR.dockDragHint) PR.dockDragHint(); }  // 有人拖著連結經過某一格：右緣亮出可以放下的地方
    else if (d.type === "close-self" && from) { const id = paperOf(from.url); closeTab(from.id); forget([id]); goHome(""); tellLibrary(); }  // 筆記把自己刪了：關掉那個分頁、回文獻庫（那邊會出「復原」）
    else if (d.type === "notes-changed") { tellLibrary(e.source); pullSoon(300); }  // 筆記改了名字、圖示、建了副本…：文獻庫的清單馬上跟上
    else if (d.type === "gone" && Array.isArray(d.ids)) closeDocs(d.ids.map(String));  // 文獻庫說這幾份刪掉了（在那裡刪的、或清單裡不見了）
    else if (d.type === "docs" && Array.isArray(d.ids)) {
      // 文獻庫第一次拿到清單：上次留下來的分頁裡，文件已經不在的收掉（上次關掉 App 之後刪的、在別台刪的）。
      // 清單整個是空的不動手——文獻庫的資料夾暫時讀不到（雲端硬碟還沒掛上）時也會是空的；之後才開的分頁也不管（由 gone 處理）
      const have = new Set(d.ids.map(String)), kind = d.kind === "note" ? "note" : "paper";
      if (have.size) closeDocs(st.tabs.filter((t) => t.kind === kind && restored.has(t.id) && !have.has(paperOf(t.url))).map((t) => paperOf(t.url)));
      st.tabs.forEach((t) => { if (t.kind === kind) restored.delete(t.id); });
    }
    else if (d.type === "missing" && from) {  // 這一格打開才發現自己的文件已經不在了：收掉，說一聲
      const name = from.title;
      closeDocs([paperOf(from.url)]);
      PR.toast(name ? PR.t("「{t}」已從文獻庫移除，分頁已關閉", { t: PR.esc(name) }) : PR.t("文件已從文獻庫移除，分頁已關閉"), null, 5200);
    }
    else if (d.type === "close-papers") {  // 文獻庫要換位置了：論文分頁全部收掉（它們開著時後端不讓換）
      for (const t of st.tabs.filter((x) => x.kind === "paper")) { dropFrame(t.id); M.close(st, t.id); }
      render();
    }
    // 主題不靠這裡傳了：每一格、外殼自己都收得到 localStorage 的 storage 事件（util.js）。以前某一格主題一變就通知外殼、
    // 外殼再套到其他格——有一格記著舊主題時兩邊互相蓋，是 2.1.0-tw.5 換主題閃個不停的那條路
  });
  /* 鍵盤（外殼自己收到的、每一格轉過來的、桌面版選單送來的都走這裡）：
     ⌘W 關目前這個分頁（文獻庫關不掉；只剩文獻庫時桌面版照舊是關視窗）、⌘⇧T 把剛關掉的開回來、⌘K／⌘T 快速開啟（palette.js） */
  function key(k, shift, m) {
    const low = String(k).toLowerCase();
    if (low === "back" || low === "forward") return void travel(low === "back" ? -1 : 1);  // 滑鼠側鍵、觸控板手勢（electron/main.cjs 送來的）
    if (low === "settings") { if (PR.settingsFrom) PR.settingsFrom((m && m.tab) || ""); return; }  // 桌面精靈按了「精靈設定」
    if (low === "sheets") { if (PR.sheets1) PR.sheets1.open(m && m.id ? { id: m.id } : {}); return; }  // 浮著的那張按了「回桌面」（electron/sheet-float.cjs）
    if (low === "w" && !shift) {
      const cur = M.focused(st).tab;
      if (cur !== LIB) closeTab(cur);
      else if (st.tabs.length === 1 && window.easyreadDesktop) window.close();
      return;
    }
    if (low === "t" && shift) { reopen(); return; }
    if (low === "a" && shift) { if (PR.overview) PR.overview.toggle(); return; }
    if (low === "j" && !shift) { if (PR.sheets1) PR.sheets1.toggle(); return; }  // 快速記事（shell-sheets.js）
    if ((low === "k" || low === "t") && !shift) { if (PR.palette) PR.palette.toggle(); return; }
    if (low === "tab") { const t = M.step(st, shift ? -1 : 1); if (t) { render(); focusFrame(t.id); } return; }  // ⌃Tab／⌃⇧Tab：下一個／上一個分頁（和瀏覽器一樣）
    if (k === "\\") { if (M.split(st)) { render(); focusFrame(M.focused(st).tab); } return; }
    if (/^[1-9]$/.test(k)) { const t = st.tabs[+k - 1]; if (t) { M.show(st, t.id); render(); focusFrame(t.id); } return; }
    if (shift && (k === "[" || k === "{" || k === "]" || k === "}")) { const t = M.step(st, k === "[" || k === "{" ? -1 : 1); if (t) { render(); focusFrame(t.id); } }
  }
  document.addEventListener("keydown", (e) => {
    if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
    const low = e.key.toLowerCase();
    // Mac 上要的是 ⌘（⌃W、⌃K、⌃T 是文字框裡刪字、對調的老快捷鍵，不能搶）；其他系統是 Ctrl。⌃Tab 兩邊都是下一個分頁
    const cmd = /Mac|iPhone|iPad/.test(navigator.platform || "") ? e.metaKey && !e.ctrlKey : e.ctrlKey;
    const mine = (cmd && (low === "w" || low === "t" || ((low === "k" || low === "j") && !e.shiftKey))) || (low === "tab" && e.ctrlKey && !e.metaKey) || (cmd && e.shiftKey && low === "a");
    if (/^[1-9]$/.test(e.key) || e.key === "\\" || (e.shiftKey && "[]{}".includes(e.key)) || mine) { e.preventDefault(); key(e.key, e.shiftKey); }
  });
  PR.sideButtons((dir) => travel(dir));  // 游標在分頁列、外部 AI 那一邊的時候
  // 桌面版（macOS）：⌘W、⌘⇧T 是選單上的項目（不然 ⌘W 是系統的「關視窗」，整個視窗就沒了），按了由主程式送過來
  try { if (window.easyreadDesktop && window.easyreadDesktop.onShellKey) window.easyreadDesktop.onShellKey((m) => key(String((m && m.key) || ""), !!(m && m.shift), m)); } catch (e) { /* 不是桌面版 */ }
  /* 按下去就切換（不等放開，和瀏覽器一樣——等放開才換，每一次都慢個一百毫秒）。downOn：這一下已經由 pointerdown 處理過了 */
  const activate = (id) => { if (M.focused(st).tab === id && frames[id]) { focusFrame(id); return; } M.show(st, id); render(); focusFrame(id); };
  let downOn = "";
  tabsEl.addEventListener("click", (e) => {
    const was = downOn;
    downOn = "";
    const x = e.target.closest("[data-x]");
    if (x) { closeTab(x.dataset.x); return; }
    const act = e.target.closest("[data-act]");
    if (act && act.dataset.act === "new") { if (PR.palette) PR.palette.toggle(); return; }
    if (act && act.dataset.act === "overview") { if (PR.overview) PR.overview.toggle(); return; }
    if (act && act.dataset.act === "sheets") { if (PR.sheets1) PR.sheets1.toggle(); return; }
    if (act && act.dataset.act === "split") { if (M.split(st)) { render(); focusFrame(M.focused(st).tab); } return; }
    if (act && act.dataset.act === "style") { PR.stylePicker(act, () => { goHome(""); let n = 0; const t = setInterval(() => { const w = libWin(); if (w && w.PR && w.PR.openSettings) { clearInterval(t); w.PR.openSettings("look"); } else if (++n > 40) clearInterval(t); }, 80); }); return; }
    if (act && act.dataset.act === "dock") { PR.dock.toggle(); return; }
    if (act && act.dataset.act === "closepane") { M.closePane(st, st.focus); render(); focusFrame(M.focused(st).tab); return; }
    const tab = e.target.closest(".tab[data-tab]");
    if (tab && tab.dataset.tab !== was) activate(tab.dataset.tab);
  });
  tabsEl.addEventListener("auxclick", (e) => { const tab = e.target.closest(".tab[data-tab]"); if (tab && e.button === 1 && tab.dataset.tab !== LIB) { e.preventDefault(); closeTab(tab.dataset.tab); } });
  /* 分頁的右鍵選單 */
  tabsEl.addEventListener("contextmenu", (e) => {
    const el = e.target.closest(".tab[data-tab]:not(.out)");
    if (!el || !PR.menu) return;
    e.preventDefault();
    if (PR.hideTip) PR.hideTip();
    const id = el.dataset.tab, lib = id === LIB, at = st.tabs.findIndex((t) => t.id === id), t = st.tabs[at];
    const others = st.tabs.filter((x) => x.kind !== "library" && !x.pin && x.id !== id).length, right = st.tabs.slice(at + 1).filter((x) => x.kind !== "library" && !x.pin).length;
    const drop = (gone) => { gone.forEach((x) => { remember(x); dropFrame(x.id); }); render(); focusFrame(M.focused(st).tab); };
    PR.menu({ x: e.clientX, y: e.clientY }, [
      lib ? null : { label: t.pin ? PR.t("取消釘選") : PR.t("釘選分頁"), icon: "pin", fn: () => { M.pin(st, id, !t.pin); render(); } },
      M.paneOf(st, id) >= 0 && st.panes.length === 1 ? null : { label: PR.t("在旁邊並排打開"), icon: "panel", disabled: st.panes.length >= 3 || M.paneOf(st, id) >= 0, fn: () => { if (M.beside(st, id)) { render(); focusFrame(id); } } },
      lib || !frames[id] ? null : { label: PR.t("重新載入這一份"), icon: "redo", fn: () => { dropFrame(id); render(); } },
      "-",
      lib ? null : { label: PR.t("關閉分頁"), icon: "x", kbd: "⌘W", fn: () => closeTab(id) },
      { label: PR.t("關閉其他分頁"), disabled: !others, fn: () => drop(M.closeOthers(st, id)) },
      lib ? null : { label: PR.t("關閉右邊的分頁"), disabled: !right, fn: () => drop(M.closeRight(st, id)) },
      "-",
      { label: PR.t("重新開啟關閉的分頁"), icon: "undo", kbd: "⌘⇧T", disabled: !closed.length, fn: reopen },
    ].filter(Boolean));
  });
  // 選單開著時點進某一格（iframe 裡的點擊外殼收不到）：焦點一離開外殼就收掉
  window.addEventListener("blur", () => { if (PR.closeMenu && PR.menuOpen && PR.menuOpen()) PR.closeMenu(); });

  /* 拖分頁。左右拖＝排順序：拖著的那顆跟著滑鼠，旁邊的即時讓位，放開就是看到的樣子（以前是系統的拖放：拖著一張半透明的截圖、
     放開才知道排到哪裡）。往下拖出分頁列＝並排：下面亮出會落在哪一邊，放開就在那一邊打開；沒拖出去就還是排順序。Esc 取消。 */
  const zone = PR.el("div", { id: "dropzone", hidden: "" }, "<span></span>");
  document.body.append(zone);
  strip.addEventListener("pointerdown", (e) => {
    const el = e.target.closest(".tab[data-tab]:not(.out)");
    if (!el || e.button !== 0 || e.target.closest(".x")) return;
    const id = el.dataset.tab, x0 = e.clientX, y0 = e.clientY, before = st.panes.map((p) => p.tab), wasFocus = st.focus;
    downOn = id;
    activate(id);
    if (id === LIB) return;
    const me = st.tabs.find((t) => t.id === id);
    let live = null, spot = null;  // live：排順序中；spot：要落在哪一格的哪一邊
    const begin = () => {
      const group = PR.$$(".tab[data-tab]:not(.out):not(.lib)", strip).filter((x) => { const t = st.tabs.find((q) => q.id === x.dataset.tab); return t && !!t.pin === !!me.pin; });
      live = { group, at: group.indexOf(el), rects: group.map((x) => x.getBoundingClientRect()), to: group.indexOf(el), gap: 4 };
      el.classList.add("dragging");
      document.body.classList.add("dragging-tab");
      if (PR.hideTip) PR.hideTip();
      try { strip.setPointerCapture(e.pointerId); } catch (err) { /* 合成的事件沒有真的指標 */ }
    };
    const sort = (x) => {
      const { group, at, rects, gap } = live, r = rects[at], dx = Math.max(rects[0].left - r.left, Math.min(rects[rects.length - 1].right - r.right, x - x0));
      el.style.transform = "translateX(" + dx + "px)";
      const mid = r.left + dx + r.width / 2;
      let to = 0;
      rects.forEach((q, i) => { if (i !== at && mid > q.left + q.width / 2) to++; });
      live.to = to;
      group.forEach((g, i) => { if (i !== at) g.style.transform = i > at && i <= to ? "translateX(" + -(r.width + gap) + "px)" : i < at && i >= to ? "translateX(" + (r.width + gap) + "px)" : ""; });
    };
    const aim = (x, y) => {  // 滑鼠在哪一格的左邊、右邊、中間
      const slots = PR.$$(".pane", panesEl).map((p) => p.getBoundingClientRect()), i = slots.findIndex((r) => x >= r.left && x <= r.right && y >= r.top);
      if (i < 0) return null;
      const r = slots[i], k = (x - r.left) / r.width, room = st.panes.length < 3 || before.includes(id);
      return { i, side: !room ? "center" : k < 0.34 ? "left" : k > 0.66 ? "right" : st.panes.length > 1 ? "center" : k < 0.5 ? "left" : "right", r };
    };
    const show = (sp) => {
      zone.hidden = !sp;
      if (!sp) return;
      const { r, side } = sp, w = side === "center" ? r.width : r.width / 2;
      Object.assign(zone.style, { left: Math.round(r.left + (side === "right" ? r.width - w : 0) + 8) + "px", top: Math.round(r.top + 8) + "px", width: Math.round(w - 16) + "px", height: Math.round(r.height - 16) + "px" });
      zone.firstElementChild.textContent = side === "center" ? PR.t("在這一格打開") : side === "left" ? PR.t("放在左邊並排") : PR.t("放在右邊並排");
    };
    const back = () => { live.group.forEach((g) => (g.style.transform = "")); };
    const move = (ev) => {
      if (!live) { if (Math.abs(ev.clientX - x0) < 5 && Math.abs(ev.clientY - y0) < 8) return; begin(); }
      const out = ev.clientY > tabsEl.getBoundingClientRect().bottom + 26;
      if (out) {
        if (!spot) {  // 剛拖出來：下面換回拖之前看的那一份（按下去時已經切成這一份了），才看得出是要和誰並排
          back(); el.classList.add("torn");
          before.forEach((t, k) => { if (st.panes[k] && st.tabs.some((q) => q.id === t)) st.panes[k].tab = t; });
          st.focus = Math.min(wasFocus, st.panes.length - 1);
          layoutOnly();
        }
        spot = aim(ev.clientX, ev.clientY);
        show(spot);
        spot = spot || { i: -1 };
      } else {
        if (spot) { spot = null; show(null); el.classList.remove("torn"); }
        sort(ev.clientX);
      }
    };
    const done = (cancel) => {
      window.removeEventListener("pointermove", move, true); window.removeEventListener("pointerup", up, true); window.removeEventListener("pointercancel", stop, true); window.removeEventListener("keydown", esc, true);
      if (!live) return;
      const { group, at, to } = live, sp = spot;
      document.body.classList.remove("dragging-tab");
      show(null);
      strip.classList.add("settling");  // 放開那一下：位置已經對了，不要再從原位滑一次
      back(); el.classList.remove("dragging", "torn");
      if (!cancel && sp && sp.i >= 0) { if (!M.place(st, id, sp.i, sp.side)) M.show(st, id); }
      else if (!cancel && !sp && to !== at) {
        const rest = group.filter((g) => g !== el), nx = rest[to], last = rest[rest.length - 1];
        const after = !nx && last ? st.tabs[st.tabs.findIndex((t) => t.id === last.dataset.tab) + 1] : null;
        M.move(st, id, nx ? nx.dataset.tab : after ? after.id : null);
      }
      render();
      focusFrame(M.focused(st).tab);
      requestAnimationFrame(() => requestAnimationFrame(() => strip.classList.remove("settling")));
    };
    const up = () => done(false), stop = () => done(true), esc = (ev) => { if (ev.key === "Escape" && live) { ev.preventDefault(); ev.stopPropagation(); done(true); } };
    window.addEventListener("pointermove", move, true); window.addEventListener("pointerup", up, true); window.addEventListener("pointercancel", stop, true); window.addEventListener("keydown", esc, true);
  });
  // 分頁多到要捲：滾輪上下也能左右捲
  strip.addEventListener("wheel", (e) => { if (strip.scrollWidth > strip.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); strip.scrollLeft += e.deltaY; } }, { passive: false });

  /* 拖格子之間的分隔線。拖的時候只移動那條線（和一層淡淡的預覽），放開才真的改兩邊 iframe 的大小：
     兩份文件（幾千個絕對定位的文字塊）每一幀都重排會卡 */
  panesEl.addEventListener("mousedown", (e) => {
    const gap = e.target.closest(".gap");
    if (!gap || e.button !== 0) return;
    e.preventDefault();
    const i = +gap.dataset.gap, a = st.panes[i - 1], b = st.panes[i];
    const total = panesEl.clientWidth || 1, x0 = e.clientX, wa = a.w, wb = b.w, min = 180 / total;
    document.body.classList.add("sizing");
    const ghost = document.createElement("div");
    ghost.className = "gap-ghost";
    document.body.append(ghost);
    const slots = PR.$$(".pane", panesEl);
    const place = () => {
      slots.forEach((el, k) => (el.style.flexGrow = (st.panes[k].w * 1000).toFixed(0)));
      const r = slots[i].getBoundingClientRect();  // 新的分隔位置：右邊那格的左緣
      Object.assign(ghost.style, { left: Math.round(r.left) + "px", top: Math.round(r.top) + "px", height: Math.round(r.height) + "px" });
    };
    let raf = 0;
    const move = (ev) => {
      const d = Math.max(-(wa - min), Math.min(wb - min, (ev.clientX - x0) / total));
      a.w = wa + d; b.w = wb - d;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; place(); });
    };
    const up = () => {
      document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up);
      cancelAnimationFrame(raf); raf = 0;
      ghost.remove();
      document.body.classList.remove("sizing");
      place(); layout(); save();
    };
    place();
    document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
  });
  window.addEventListener("blur", () => setTimeout(() => {  // 點進某一格的 iframe：焦點跟過去
    const el = document.activeElement, t = el && el.tagName === "IFRAME" && st.tabs.find((x) => frames[x.id] === el);
    const i = t ? M.paneOf(st, t.id) : -1;
    if (i >= 0 && i !== st.focus) { st.focus = i; renderTabs(); renderPanes(); save(); }
  }, 0));

  /* 給別的地方用的入口（都是同一個來源，iframe 裡可以直接叫）：
     PR.shell.open(url, title)、PR.shell.tabs()（開著的分頁）、PR.shell.frameOf("/note/<id>")（那一份開著的話，它那一格的 window）、
     PR.shell.lib()（文獻庫那一格的 window，沒載入就先載入）、PR.shell.act(名字) */
  const libWin = () => { const t = st.tabs[0]; const f = frame(t); return f.contentWindow; };
  PR.shell = {
    open: openUrl,
    home: () => goHome(""),
    tabs: () => st.tabs.map((t) => ({ id: t.id, kind: t.kind, url: t.url, title: tabTitle(t), doc: paperOf(t.url), on: t.id === M.focused(st).tab, pin: !!t.pin, live: !!frames[t.id] })),
    show: (id) => { M.show(st, id); render(); focusFrame(id); },
    frameOf: (path) => { const t = st.tabs.find((x) => x.url.split(/[?#]/)[0] === path && frames[x.id]); return t ? frames[t.id].contentWindow : null; },
    lib: libWin,
    /* 主頁那一疊紙：每一張在哪裡（外殼的座標）；沒在看主頁就沒有（library/stack.js） */
    homeRects: () => { try { const w = libWin(), f = frames[LIB]; if (!w || !f || !st.panes.some((p) => p.tab === LIB) || !w.PR || !w.PR.stack) return null; const r = w.PR.stack.rects(), o = f.getBoundingClientRect(); return r && r.map((q) => Object.assign({}, q, { x: q.x + o.left, y: q.y + o.top })); } catch (e) { return null; } },
    split: () => key("\\"), travel, trail: () => ({ at: trail.at, list: trail.list.map((p) => Object.assign({}, p)) }),
    reopen, closed: () => closed.length,
    refocus: () => focusFrame(M.focused(st).tab),
    close: (id) => closeTab(id),
    pin: (id, on) => { M.pin(st, id, on); render(); },
    openAt: (id, page, kind) => openUrl((kind === "note" ? "/note/" : "/read/") + id + (page ? "#page=" + page : "")),
    far: () => far, meta: (id) => meta.get(id) || null, titleOf, pageOf, recent: () => closed.slice().reverse(),  // 總覽（overview.js）用
    sync: pull, sweep,
    changed: () => tellLibrary(),  // 筆記的清單變了（外殼自己建了一份）：文獻庫那一格跟上
  };
  window.easyreadShell = PR.shell;

  /* ---------- 藏著的分頁：一陣子沒看就把頁面的圖放掉（pageview.js），回來那一格馬上接上 ---------- */
  const restT = {};
  function rest(id, away) {
    if (!away) { clearTimeout(restT[id]); delete restT[id]; call(id, "wakePages"); return; }
    if (!restT[id]) restT[id] = setTimeout(() => call(id, "restPages"), 40000);
  }
  function call(id, fn) { try { const w = frames[id].contentWindow; if (w.PR && w.PR[fn]) w.PR[fn](); } catch (e) { /* 還在載、已經關掉 */ } }

  /* ---------- 底下那片流體（common/flux.js） ---------- */
  if (PR.flux) {
    const root = document.documentElement;
    PR.flux.mount(document.body);
    const sync = (first) => { const k = PR.look(); PR.flux.mode(k.flow); PR.flux.tune(root.dataset.tune ? k.tune : null); PR.flux.set(root.dataset.flux || "", root.dataset.theme === "dark", { instant: first === true || !PR.vtFree() }); };
    sync(true);
    new MutationObserver(() => sync()).observe(root, { attributes: true, attributeFilter: ["data-theme", "data-flux", "data-tune"] }); new MutationObserver(() => PR.flux.veil()).observe(root, { attributes: true, attributeFilter: ["data-surface"] });  // 材質換了：紗的濃淡跟著變。換主題、換深淺：不管是哪一格改的，最後都落在 <html> 上
    addEventListener("storage", (e) => { if (e.key === "easyread-prefs") PR.flux.mode(PR.look().flow); });
    const setLook = PR.setLook;
    PR.setLook = function (key) { setLook.apply(PR, arguments); if (key === "flow") sync(); };
    tabsEl.addEventListener("pointermove", (e) => { if (e.pointerType !== "touch") PR.flux.point(e.clientX / innerWidth, e.clientY / innerHeight, 0.12); }, { passive: true });
  }

  if (PR.flux && PR.flux.warmFlood) setTimeout(() => (window.requestIdleCallback || setTimeout)(() => PR.flux.warmFlood()), 4000);

  /* ---------- 開場 ---------- */
  tabsEl.classList.add("booting");  // 上次留下來的分頁一開場就在那裡，不用一顆一顆長出來
  render();
  requestAnimationFrame(() => requestAnimationFrame(() => tabsEl.classList.remove("booting")));
  pullSoon(0);  // 名字、封面、進度、別台開著的；文件已經不在的分頁也在這裡收掉
  const want = new URLSearchParams(location.search).get("open");
  if (want) { history.replaceState(null, "", "/"); openUrl(want); }
})(window.PR);
