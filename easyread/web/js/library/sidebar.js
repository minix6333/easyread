/* 文献库左侧栏，学 Claude / ChatGPT 的侧栏：
   - 置顶：单篇论文和分类都能置顶，放最上面。
   - 分类：“全部”固定；在读 / 未读 / 已读 / 星标是内置分类，可以隐藏；自己建的分类可以改名、删除。
     点“＋”新建；右键或“⋯”打开菜单；把论文拖到分类上就放进去（拖到在读 / 未读 / 已读是改状态，拖到星标是加星标）。一篇论文可以在好几个分类里（存在论文的 tags 里）。
   - 最近阅读：默认 5 篇，展开最多 10 篇；显示短标题。置顶了的论文、分类只出现在“置顶”里，不在下面重复。
   - 侧栏右边缘可以拖动调宽度。
   侧栏的设置（自建分类的顺序、隐藏、置顶）存在 prefs.json 的 library 里。
   分類（資料夾）可以自訂圖示和顏色（選單的「圖示與顏色…」），存在文獻庫裡（L.catStyle，見 library/notes.js、notes.py）；
   分類裡除了論文也可以放獨立筆記（筆記的 folder），數量是兩種加起來。「筆記」那一段在 library/notes.js。 */
(function (PR) {
  "use strict";
  const L = PR.lib;
  const BUILTIN = [
    ["all", PR.t("全部"), "book", () => true],
    ["reading", PR.t("在读"), "book", (i) => i.status === "reading"],
    ["unread", PR.t("未读"), "book", (i) => (i.status || "unread") === "unread"],
    ["done", PR.t("已读"), "check", (i) => i.status === "done"],
    ["starred", PR.t("星标"), "star", (i) => i.starred],
  ];
  const AUTO = [  // 有内容时才出现，不用管理
    ["questions", PR.t("有待回答的问题"), "question", (i) => i.open_questions > 0],
    ["translating", PR.t("翻译中"), "sparkle", (i) => i.job && ["queued", "running"].includes(i.job.state)],
  ];
  L.VIEWS = BUILTIN.concat(AUTO);
  const RECENT_SHORT = 5, RECENT_MAX = 10;
  const ui = { adding: false, renaming: null, recentOpen: false };

  /* ---------- 侧栏设置 ---------- */
  L.side = Object.assign({ cats: [], hidden: [], pinned: [], smart: [] }, PR.ls.get("easyread-lib-side", {}));
  function saveSide() {
    PR.ls.set("easyread-lib-side", L.side);
    PR.savePrefs("library", { cats: L.side.cats, hidden: L.side.hidden, pinned: L.side.pinned });
  }
  L.useServerSide = (p) => { if (p && p.library) { Object.assign(L.side, p.library); PR.ls.set("easyread-lib-side", L.side); L.render(); } };

  /* 全部自建分类：设置里记下的顺序 + 论文上已有但没记下的（旧版的标签） */
  L.cats = function () {
    const out = L.side.cats.slice();
    L.items.forEach((i) => (i.tags || []).forEach((t) => { if (!out.includes(t)) out.push(t); }));
    (L.notes || []).forEach((n) => { if (n.folder && !out.includes(n.folder)) out.push(n.folder); });  // 只有筆記在用的分類
    return out;
  };
  const isPinned = (key) => L.side.pinned.includes(key);
  L.togglePin = (key) => {
    L.side.pinned = isPinned(key) ? L.side.pinned.filter((k) => k !== key) : [key].concat(L.side.pinned);
    saveSide(); L.render();
  };

  async function patchMany(changes) {  // [[id, {字段}]]：先改界面，再逐个存（批量操作 batch.js 也用）
    changes.forEach(([id, f]) => Object.assign(L.byId(id) || {}, f));
    L.render();
    for (const [id, f] of changes) await PR.api("/api/p/" + id + "/item", { method: "POST", body: f }).catch((e) => PR.toast(PR.t("保存失败：{msg}", { msg: PR.esc(e.message) })));
    L.load();
  }
  L.patchMany = patchMany;
  L.addCat = function (name, paperId) {
    name = (name || "").trim().slice(0, 30);
    if (!name) return L.render();
    if (!L.cats().includes(name)) { L.side.cats.push(name); saveSide(); }
    const add = [].concat(paperId || []).map(L.byId).filter((it) => it && !(it.tags || []).includes(name));  // 一篇的 id，或多选拖过来的一组
    if (add.length) return patchMany(add.map((it) => [it.id, { tags: (it.tags || []).concat(name) }]));
    L.render();
  };
  L.renameCat = function (from, to) {
    to = (to || "").trim().slice(0, 30);
    if (!to || to === from) return L.render();
    if (L.cats().includes(to)) { PR.toast(PR.t("已经有叫“{name}”的分类", { name: PR.esc(to) })); return L.render(); }
    L.side.cats = L.cats().map((c) => (c === from ? to : c));
    L.side.pinned = L.side.pinned.map((k) => (k === "c:" + from ? "c:" + to : k));
    L.side.hidden = L.side.hidden.map((k) => (k === "c:" + from ? "c:" + to : k));
    if (L.tag === from) L.tag = to;
    saveSide();
    moveNotes(from, to);
    patchMany(L.items.filter((i) => (i.tags || []).includes(from)).map((i) => [i.id, { tags: i.tags.map((t) => (t === from ? to : t)) }]));
  };
  /* 分類改名／刪掉：放在裡面的筆記、分類的圖示顏色跟著改（伺服器那邊一次做完） */
  function moveNotes(from, to) {
    (L.notes || []).forEach((n) => { if (n.folder === from) n.folder = to; });
    if (L.catStyle && L.catStyle[from]) { if (to) L.catStyle[to] = L.catStyle[from]; delete L.catStyle[from]; }
    PR.api("/api/notes-folder", { method: "POST", body: { from, to } }).then((r) => { if (r.folders) L.catStyle = r.folders; }).catch(() => {});
  }
  L.deleteCat = async function (name, at) {
    const n = L.items.filter((i) => (i.tags || []).includes(name)).length + (L.notes || []).filter((x) => x.folder === name).length;
    if (!(await PR.confirm({ title: PR.t("删除分类“{name}”？", { name }), body: n ? PR.t("裡面的 {n} 份不會刪，只是不再屬於這個分類。", { n }) : "", ok: PR.t("删除"), danger: true, at }))) return;
    L.side.cats = L.cats().filter((c) => c !== name);
    L.side.pinned = L.side.pinned.filter((k) => k !== "c:" + name);
    L.side.hidden = L.side.hidden.filter((k) => k !== "c:" + name);
    if (L.tag === name) L.tag = null;
    saveSide();
    moveNotes(name, "");
    patchMany(L.items.filter((i) => (i.tags || []).includes(name)).map((i) => [i.id, { tags: i.tags.filter((t) => t !== name) }]));
  };
  L.toggleInCat = function (id, name) {
    const it = L.byId(id);
    if (!it) return;
    const has = (it.tags || []).includes(name);
    if (!has && PR.flyTo) {  // 放進分類：封面飛過去
      const card = PR.$('.row[data-id="' + id + '"] .cv') || PR.$("#detail .dt-cover"), row = PR.$$("#side .srow[data-cat]").find((x) => x.dataset.cat === name);
      if (card && row && row.offsetParent) PR.flyTo(card, row, { img: it.cover || it.thumb });
    }
    patchMany([[id, { tags: has ? it.tags.filter((t) => t !== name) : (it.tags || []).concat(name) }]]);
  };
  L.setHidden = function (view, hide) {
    L.side.hidden = hide ? Array.from(new Set(L.side.hidden.concat(view))) : L.side.hidden.filter((v) => v !== view);
    if (hide && L.view === view) L.view = "all";
    saveSide(); L.render();
  };
  L.moveCat = function (name, d) {
    const list = L.cats(), i = list.indexOf(name), j = i + d;
    if (i < 0 || j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    L.side.cats = list; saveSide(); L.render();
  };

  /* ---------- 画面 ---------- */
  const count = (fn) => L.items.filter(fn).length;
  const more = '<span class="more" data-more title="' + PR.t("更多") + '">' + PR.icon("more", "sm") + "</span>";
  function viewRow(v, pinnedRow) {
    const [k, label, icon, fn] = v;
    return '<div class="srow' + (L.view === k && !L.tag ? " on" : "") + '" data-view="' + k + '"' + (pinnedRow ? " data-pinrow" : "") + ">" + PR.icon(icon, "sm") + "<span class=\"t\">" + label +
      '</span><span class="n">' + count(fn) + "</span>" + (k === "all" && !pinnedRow ? "" : more) + "</div>";
  }
  function catRow(c, pinnedRow) {
    if (ui.renaming === c && !pinnedRow) return '<div class="srow editing">' + L.catIcon(c) + '<input class="side-input" data-rename="' + PR.esc(c) + '" value="' + PR.esc(c) + '" maxlength="30"></div>';
    return '<div class="srow' + (L.tag === c ? " on" : "") + '" data-cat="' + PR.esc(c) + '"' + (pinnedRow ? " data-pinrow" : "") + ">" + L.catIcon(c) +
      '<span class="t">' + PR.esc(c) + '</span><span class="n">' + (count((i) => (i.tags || []).includes(c)) + (L.notes || []).filter((n) => n.folder === c).length) + "</span>" + more + "</div>";
  }
  /* 侧栏放短标题（PR.titles 里定：翻译时起的短标题，或主标题冒号前那半句） */
  const shortTitle = (i) => PR.titles(i).short;
  function paperRow(i, pinnedRow) {
    const title = PR.titles(i).main;
    return '<a class="srow paper" href="/read/' + i.id + '" data-paper="' + i.id + '"' + (pinnedRow ? " data-pinrow" : "") + ' title="' + PR.esc(title) + (i.last_opened ? PR.t("（{time}打开）", { time: PR.esc(PR.relTime(i.last_opened)) }) : "") + '">' +
      (pinnedRow ? PR.icon("pin", "sm") : "") + '<span class="t">' + PR.esc(shortTitle(i)) + "</span>" + (i.progress > 0.02 ? "<em>" + Math.round(i.progress * 100) + "%</em>" : "") + more + "</a>";
  }

  PR.renderSide = function () {
    let box = PR.$("#side > .side-in");
    if (!box) { box = PR.el("div", { class: "side-in" }); PR.$("#side").append(box); }
    if (box.contains(document.activeElement) && document.activeElement.matches(".side-input")) return;  // 正在输入分类名
    const cats = L.cats();
    const pinned = L.side.pinned.map((key) => {
      const [t, v] = [key.slice(0, 1), key.slice(2)];
      if (t === "p") { const it = L.byId(v); return it ? paperRow(it, true) : ""; }
      if (t === "c") return cats.includes(v) ? catRow(v, true) : "";
      const view = L.VIEWS.find((x) => x[0] === v);
      return view ? viewRow(view, true) : "";
    }).join("");
    const fold = PR.ls.get("foli-side-fold", { recent: true, notes: true }) || {};  // 收著哪幾段
    const sec = (k, label, body, add) => '<h3 class="' + (fold[k] ? "shut" : "") + '"><button type="button" class="h-t" data-fold="' + k + '">' + label + PR.icon("chevron", "sm") + "</button>" + (add || "") + "</h3>" + (fold[k] ? "" : '<div class="sgroup"' + (k === "cats" ? " data-drop-zone" : k === "notes" ? " data-notes-zone" : "") + ">" + body + "</div>");
    const nav = (k, icon, label, n, cls) => '<button type="button" class="srow nav' + (L.view === k && !L.tag && !L.smart ? " on" : "") + '" data-view="' + k + '">' + PR.icon(icon, "sm") + '<span class="t">' + label + "</span>" + (n ? '<span class="n' + (cls ? " " + cls : "") + '">' + n + "</span>" : "") + "</button>";
    const now = new Date(), today = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0"), td = L.allTodos ? L.allTodos() : [], late = td.filter((x) => x.due && x.due <= today).length;
    let h = '<div class="sgroup side-nav">' + nav("today", "l-home", PR.t("今天")) + nav("all", "book", PR.t("全部文件"), L.items.length) + nav("notes", "notes", PR.t("全部筆記"), (L.notes || []).length) + nav("todos", "checks", PR.t("要做的"), td.length, late ? "due" : "") + (L.sideReviewHtml ? L.sideReviewHtml() : "") + nav("stats", "chart", PR.t("統計")) + "</div>";
    if (pinned) h += sec("pin", PR.t("置顶"), pinned);
    const smart = L.side.smart || [];
    h += sec("cats", PR.t("分类"), BUILTIN.filter(([k]) => k !== "all" && !L.side.hidden.includes(k) && !isPinned("v:" + k)).map((v) => viewRow(v)).join("") +
      AUTO.filter(([k, , , fn]) => count(fn) && !L.side.hidden.includes(k)).map((v) => viewRow(v)).join("") +
      cats.filter((c) => !isPinned("c:" + c) && !L.side.hidden.includes("c:" + c)).map((c) => catRow(c)).join("") +
      (ui.adding ? '<div class="srow editing">' + PR.icon("folder", "sm") + '<input class="side-input" data-new placeholder="' + PR.t("分类名，回车") + '" maxlength="30"></div>' : "") +
      (!ui.adding && !cats.length ? '<button class="srow hint-row" data-add>' + PR.icon("plus", "sm") + '<span class="t">' + PR.t("新建分类") + "</span></button>" : ""), '<button class="h-add" data-add title="' + PR.t("新建分类") + '">' + PR.icon("plus", "sm") + "</button>");
    if (smart.length) h += sec("smart", PR.t("智慧分類"), smart.map((x) => '<div class="srow' + (L.smart === x.id ? " on" : "") + '" data-smart="' + PR.esc(x.id) + '">' + PR.icon("filter", "sm") + '<span class="t">' + PR.esc(x.name) + '</span><span class="n">' + L.items.filter((i) => (!x.tag || (i.tags || []).includes(x.tag)) && L.V.match(i, x.f)).length + "</span>" + more + "</div>").join(""));
    const recent = L.items.filter((i) => i.last_opened && !isPinned("p:" + i.id)).sort((a, b) => String(b.last_opened).localeCompare(String(a.last_opened)));
    if (recent.length) {
      const shown = recent.slice(0, ui.recentOpen ? RECENT_MAX : RECENT_SHORT);
      h += sec("recent", PR.t("最近阅读"), shown.map((i) => paperRow(i)).join("") +
        (recent.length > RECENT_SHORT ? '<button class="srow toggle-more" data-recent>' + (ui.recentOpen ? PR.t("收起") : PR.t("展开更多（{n}）", { n: Math.min(recent.length, RECENT_MAX) - RECENT_SHORT })) + "</button>" : ""));
    }
    h += L.sideNotesHtml(sec);  // 獨立筆記那一段（library/notes.js）
    if (L.trashCount) h += '<div class="sgroup side-trash"><button class="srow" data-trash>' + PR.icon("trash", "sm") + '<span class="t">' + PR.t("回收站") + '</span><span class="n">' + L.trashCount + "</span></button></div>";
    box.innerHTML = h;
    const inp = PR.$(".side-input", box);
    if (inp) { inp.focus(); inp.select(); }
  };

  /* ---------- 菜单 ---------- */
  L.catMenu = (c, at) => rowMenu({ dataset: { cat: c } }, at);
  function rowMenu(row, where) {
    if (row.dataset.smart) return PR.menu(where, [{ label: PR.t("改名"), icon: "edit", fn: async () => { const x = L.side.smart.find((q) => q.id === row.dataset.smart), n = await PR.promptText({ title: PR.t("改名"), value: x.name, ok: PR.t("好"), at: where, max: 30 }); if (n) { x.name = n; PR.ls.set("easyread-lib-side", L.side); PR.savePrefs("library", { smart: L.side.smart }); PR.renderSide(); } } }, { label: PR.t("删除"), icon: "trash", danger: true, fn: () => L.dropSmart(row.dataset.smart) }]);
    if (row.dataset.view) {
      const k = row.dataset.view, key = "v:" + k;
      const items = [{ label: isPinned(key) ? PR.t("取消置顶") : PR.t("置顶"), icon: "pin", fn: () => L.togglePin(key) }];
      if (k !== "all") items.push({ label: PR.t("在侧栏隐藏"), icon: "x", fn: () => { L.setHidden(k, true); PR.toast(PR.t("已隐藏“{name}”，可以在 设置 → 侧边栏 里再打开", { name: row.textContent.trim().replace(/\d+$/, "") })); } });
      return PR.menu(where, items);
    }
    if (row.dataset.cat) {
      const c = row.dataset.cat, key = "c:" + c, i = L.cats().indexOf(c);
      return PR.menu(where, [
        { label: isPinned(key) ? PR.t("取消置顶") : PR.t("置顶"), icon: "pin", fn: () => L.togglePin(key) },
        { label: PR.t("改名"), icon: "edit", fn: () => { ui.renaming = c; L.render(); } },
        { label: PR.t("圖示與顏色…"), icon: PR.hasIcon("palette") ? "palette" : "accent", fn: () => {
          const at = PR.$('#side .srow[data-cat="' + (window.CSS && CSS.escape ? CSS.escape(c) : c) + '"]') || where;
          setTimeout(() => PR.pickIcon(at, { icon: (L.catStyle[c] || {}).icon, color: (L.catStyle[c] || {}).color, onChange: (v) => L.setCatStyle(c, v) }), 0);
        } },
        { label: PR.t("上移"), disabled: i <= 0, fn: () => L.moveCat(c, -1) },
        { label: PR.t("下移"), disabled: i >= L.cats().length - 1, fn: () => L.moveCat(c, 1) },
        { label: PR.t("在侧栏隐藏"), icon: "x", fn: () => { L.setHidden("c:" + c, true); PR.toast(PR.t("已隐藏“{name}”，可以在 设置 → 侧边栏 里再打开", { name: PR.esc(c) })); } },
        "-",
        { label: PR.t("批量操作这个分类的论文"), icon: "check", fn: () => { L.tag = c; L.view = "all"; L.startPick(L.filtered().map((paper) => paper.id)); } },
        { label: PR.t("导出这个分类的引用"), icon: "copy", fn: () => PR.openCiteExport(L.items.filter((paper) => (paper.tags || []).includes(c)), c) },
        ...(L.openMatrix ? [{ label: PR.t("這個分類的比較表…"), icon: "table", fn: () => L.openMatrix(L.items.filter((paper) => (paper.tags || []).includes(c)), c) }] : []),
        { label: PR.t("删除分类"), icon: "trash", fn: () => L.deleteCat(c) },
      ]);
    }
    if (row.dataset.paper) {
      const id = row.dataset.paper, key = "p:" + id;
      return PR.menu(where, [
        { label: PR.t("打开阅读"), icon: "book", fn: () => L.openReader(id) },
        { label: isPinned(key) ? PR.t("取消置顶") : PR.t("置顶"), icon: "pin", fn: () => L.togglePin(key) },
        { label: PR.t("查看详情"), icon: "note", fn: () => L.select(id) },
      ]);
    }
  }
  /* 论文行（列表里、详情里）用的“放进分类”菜单项 */
  L.catMenuItems = function (id) {
    const it = L.byId(id);
    return L.cats().map((c) => ({ label: c, icon: "folder", checked: (it.tags || []).includes(c), fn: () => L.toggleInCat(id, c) }))
      .concat({ label: PR.t("新建分类并放进去…"), icon: "plus", fn: () => { ui.adding = id; L.render(); } });
  };

  /* ---------- 事件 ---------- */
  const side = PR.$("#side");
  side.addEventListener("click", (e) => {
    if (e.target.closest(".side-input")) return;
    const m = e.target.closest("[data-more]");
    const row = e.target.closest(".srow");
    if (m && row) { e.preventDefault(); e.stopPropagation(); return rowMenu(row, m); }
    if (e.target.closest("[data-add]")) { ui.adding = true; return L.render(); }
    const fd = e.target.closest("[data-fold]");
    if (fd) { const f = PR.ls.get("foli-side-fold", { recent: true, notes: true }) || {}; f[fd.dataset.fold] = !f[fd.dataset.fold]; PR.ls.set("foli-side-fold", f); return PR.renderSide(); }
    if (e.target.closest("[data-recent]")) { ui.recentOpen = !ui.recentOpen; return L.render(); }
    if (!row) return;
    if (row.dataset.smart) return L.goSmart(row.dataset.smart);
    if (row.dataset.view) { if (L.smart) { L.smart = null; L.V.f = {}; } L.goView(row.dataset.view); }
    else if (row.dataset.cat) { if (L.smart) L.V.f = {}; L.goCat(row.dataset.cat); }
    // 论文行是链接，直接打开
  });
  side.addEventListener("contextmenu", (e) => {
    const row = e.target.closest(".srow[data-view], .srow[data-cat], .srow[data-paper], .srow[data-smart]");
    if (!row || row.classList.contains("nav") || row.dataset.view === "notes") return;
    e.preventDefault();
    rowMenu(row, { x: e.clientX, y: e.clientY });
  });
  function commitInput(inp, cancel) {
    if (inp.dataset.done) return;
    inp.dataset.done = "1";
    inp.blur();  // 输入框还有焦点时侧栏不重画（见 renderSide），先让它失焦，回车后新分类才会马上出现
    const val = inp.value;
    const forPaper = ui.adding === true ? null : ui.adding;
    if (inp.dataset.new !== undefined) { ui.adding = false; if (!cancel) L.addCat(val, forPaper); else L.render(); }
    else { const from = inp.dataset.rename; ui.renaming = null; if (!cancel) L.renameCat(from, val); else L.render(); }
  }
  side.addEventListener("keydown", (e) => {
    const inp = e.target.closest(".side-input");
    if (!inp) return;
    if (e.key === "Enter") { e.preventDefault(); commitInput(inp); }
    if (e.key === "Escape") { e.preventDefault(); commitInput(inp, true); }
    e.stopPropagation();
  });
  side.addEventListener("focusout", (e) => { const inp = e.target.closest(".side-input"); if (inp && inp.isConnected) setTimeout(() => inp.isConnected && commitInput(inp), 0); });

  /* 分類直接拖著換順序 */
  let sorted = false;
  side.addEventListener("pointerdown", (e) => {
    const row = e.target.closest(".srow[data-cat]:not([data-pinrow])");
    if (!row || e.button !== 0 || e.target.closest("[data-more], input")) return;
    const all = PR.$$(".srow[data-cat]:not([data-pinrow])", side), from = all.indexOf(row), R = all.map((x) => x.getBoundingClientRect()), h = R[from].height;
    let on = false, to = from;
    const mv = (ev) => {
      const d = ev.clientY - e.clientY;
      if (!on) { if (Math.abs(d) < 6) return; on = true; row.classList.add("sorting"); }
      row.style.translate = "0 " + d + "px";
      const c = R[from].top + h / 2 + d;
      to = R.filter((r, i) => i !== from && r.top + r.height / 2 < c).length;
      all.forEach((x, i) => { if (i !== from) x.style.translate = "0 " + (i > from && i <= to ? -h : i < from && i >= to ? h : 0) + "px"; });
    };
    const up = () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up);
      if (!on) return;
      sorted = true; setTimeout(() => { sorted = false; }, 0);
      all.forEach((x) => { x.style.transition = "none"; x.style.translate = ""; });
      row.classList.remove("sorting");
      if (to === from) return;
      const names = all.map((x) => x.dataset.cat), full = L.cats(), [m] = names.splice(from, 1);
      names.splice(to, 0, m);
      let k = 0;
      L.side.cats = full.map((c) => (names.includes(c) ? names[k++] : c));
      saveSide(); L.render();
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  });
  side.addEventListener("click", (e) => { if (sorted) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);

  /* 侧栏宽度：右边缘拖动，记在本机 */
  const lib = PR.$(".lib");
  // --side-open-w：欄自己的寬度（收起來時欄是 0，側欄還是這麼寬，疊在內容上滑出去）
  const setW = (w) => { const v = Math.max(180, Math.min(420, w)) + "px"; lib.style.setProperty("--side-w", v); lib.style.setProperty("--side-open-w", v); };
  setW(PR.ls.get("easyread-side-w", 248));
  const grip = PR.el("div", { class: "side-grip", title: PR.t("拖动调整侧栏宽度（双击恢复）") });
  lib.appendChild(grip);
  grip.addEventListener("mousedown", (e) => {
    e.preventDefault();
    document.body.classList.add("resizing");
    const move = (ev) => setW(ev.clientX);
    const up = () => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseup", up); document.body.classList.remove("resizing"); PR.ls.set("easyread-side-w", parseInt(lib.style.getPropertyValue("--side-w"), 10)); };
    document.addEventListener("mousemove", move); document.addEventListener("mouseup", up);
  });
  grip.addEventListener("dblclick", () => { setW(248); PR.ls.set("easyread-side-w", 248); });

  /* 把论文从列表拖到侧栏的分类上 */
  let dragId = null;
  document.addEventListener("dragstart", (e) => { const r = e.target.closest && e.target.closest(".row[data-id]"); if (r) { dragId = r.dataset.id; e.dataTransfer.setData("text/plain", dragId); e.dataTransfer.effectAllowed = "copy"; side.classList.add("dragging"); } });
  document.addEventListener("dragend", () => { dragId = null; side.classList.remove("dragging"); PR.$$(".srow.drop", side).forEach((x) => x.classList.remove("drop")); });
  /* 能放的地方：自建分类、在读 / 未读 / 已读（改状态）、星标、“新建分类” */
  const STATUS = { reading: PR.t("在读"), unread: PR.t("未读"), done: PR.t("已读") };
  const dropTarget = (e) => dragId && e.target.closest(".srow[data-cat], .srow[data-view='starred'], .srow[data-view='reading'], .srow[data-view='unread'], .srow[data-view='done'], .srow[data-add]");
  side.addEventListener("dragover", (e) => {
    const row = dropTarget(e);
    PR.$$(".srow.drop", side).forEach((x) => x !== row && x.classList.remove("drop"));
    if (!row) return;
    e.preventDefault(); row.classList.add("drop");
  });
  side.addEventListener("drop", (e) => {
    const row = dropTarget(e);
    if (!row) return;
    e.preventDefault();
    if (row.dataset.add !== undefined) { ui.adding = L.picking && L.picked.has(dragId) ? Array.from(L.picked) : dragId; side.classList.remove("dragging"); return L.render(); }  // 拖到“新建分类”：建一个，把这篇放进去
    side.classList.remove("dragging"); row.classList.remove("drop");
    // 多选时拖的是勾着的一篇，就把勾着的全部一起放过去
    const its = (L.picking && L.picked.has(dragId) ? Array.from(L.picked) : [dragId]).map(L.byId).filter(Boolean);
    const v = row.dataset.view, c = row.dataset.cat, n = its.length;
    if (v === "starred") { L.patchMany(its.filter((i) => !i.starred).map((i) => [i.id, { starred: true }])); PR.toast(n > 1 ? PR.t("{n} 篇已加星标", { n }) : PR.t("已加星标")); }
    else if (STATUS[v]) { L.patchMany(its.filter((i) => i.status !== v).map((i) => [i.id, { status: v }])); PR.toast(n > 1 ? PR.t("{n} 篇已标为{status}", { n, status: STATUS[v] }) : PR.t("已标为{status}", { status: STATUS[v] })); }
    else {
      const add = its.filter((i) => !(i.tags || []).includes(c));
      if (add.length) { L.patchMany(add.map((i) => [i.id, { tags: (i.tags || []).concat(c) }])); PR.toast(n > 1 ? PR.t("已把 {n} 篇放进“{name}”", { n, name: PR.esc(c) }) : PR.t("已放进“{name}”", { name: PR.esc(c) })); }
      else PR.toast(PR.t("已经在“{name}”里了", { name: PR.esc(c) }));
    }
  });
})(window.PR);
