/* 文件清單的各種看法：格子（大小可以拉）、清單、表格、看板；分組、排序方向、篩選，篩好的可以存成「智慧分類」放在側欄。
   「檢視」和「篩選」兩顆鈕各開一個小框，其他的都不佔版面；篩了什麼在清單上面一排小標籤，按 × 拿掉。
   格子的封面：滑鼠左右移動就翻頁看（不用打開）。
   L.V 是現在的看法（本機 foli-lib-view）；L.side.smart 是智慧分類（偏好 library.smart）。
   L.V 的 match、groups 是純函式（tests/test_libviews.cjs）。 */
(function (PR) {
  "use strict";
  const V = {};
  const ST = ["reading", "unread", "done"];
  V.empty = (f) => !f || !["status", "kind", "year", "has"].some((k) => (f[k] || []).length);
  /* 一份文件合不合篩選：同一類裡是「或」，不同類之間是「且」 */
  V.match = function (i, f) {
    if (V.empty(f)) return true;
    const any = (k, v) => !(f[k] || []).length || f[k].includes(v);
    if (!any("status", i.status || "unread") || !any("kind", i.kind || "paper") || !any("year", String(i.year || ""))) return false;
    return (f.has || []).every((h) => (h === "notes" ? i.notes + i.highlights > 0 : h === "nonotes" ? !(i.notes + i.highlights) : h === "star" ? !!i.starred : h === "zh" ? i.done_pages - (i.en_pages || 0) > 0 : h === "q" ? i.open_questions > 0 : h === "nocat" ? !(i.tags || []).length : true));
  };
  const month = (iso) => String(iso || "").slice(0, 7);
  /* 分組：[{ key, items }]，照組的順序；一份在好幾個分類裡就出現好幾次 */
  V.groups = function (list, by, cats) {
    if (!by) return [{ key: "", items: list }];
    const m = new Map(), put = (k, i) => { if (!m.has(k)) m.set(k, []); m.get(k).push(i); };
    for (const i of list) {
      if (by === "cat") { const t = i.tags || []; if (!t.length) put("", i); t.forEach((c) => put(c, i)); }
      else put(by === "status" ? i.status || "unread" : by === "kind" ? i.kind || "paper" : by === "year" ? String(i.year || "") : by === "month" ? month(i.last_opened || i.added) : "", i);
    }
    const keys = Array.from(m.keys()), rank = by === "status" ? (k) => ST.indexOf(k) : by === "cat" ? (k) => (k ? (cats || []).indexOf(k) : 1e9) : null;
    keys.sort((a, b) => (rank ? rank(a) - rank(b) : (a === "") - (b === "") || (by === "kind" ? String(a).localeCompare(String(b)) : String(b).localeCompare(String(a)))));
    return keys.map((k) => ({ key: k, items: m.get(k) }));
  };
  if (typeof document === "undefined" || !PR.lib) { PR.libViews = V; return; }

  const L = PR.lib, t = PR.t, esc = PR.esc, ic = (n) => PR.icon(n, "sm"), $ = PR.$;
  Object.assign(V, { layout: "grid", size: 236, group: "", desc: true, f: {} }, PR.ls.get("foli-lib-view", null) || { layout: PR.ls.get("easyread-lib-view", "grid") });
  if (!PR.ls.get("foli-lib-view", null)) V.desc = !/^(title|author|kind|cat)$/.test(L.sort);
  L.V = V;
  const keep = () => { PR.ls.set("foli-lib-view", { layout: V.layout, size: V.size, group: V.group, desc: V.desc, f: V.f }); PR.ls.set("easyread-lib-view", V.layout === "list" ? "list" : "grid"); };
  const STATUS = () => ({ reading: t("在读"), unread: t("未读"), done: t("已读") });
  const NAMES = { status: (k) => STATUS()[k], kind: (k) => (PR.kindName ? PR.kindName(k) : k), year: (k) => k || t("無年份"), has: (k) => ({ notes: t("有筆記"), nonotes: t("沒有筆記"), star: t("星标"), zh: t("有譯文"), q: t("有待回答的问题"), nocat: t("未分類") })[k] };
  L.groupName = (by, k) => (by === "cat" ? k || t("未分類") : by === "month" ? (k ? t("{y} 年 {m} 月", { y: k.slice(0, 4), m: +k.slice(5, 7) }) : "–") : by === "year" ? NAMES.year(k) : by ? NAMES[by](k) : "");
  const change = (o) => { Object.assign(V, o); keep(); L.moveNext = true; L.render(); };
  L.setLayout = (v) => { if (V.layout !== v) change({ layout: v }); };

  /* ---------- 一份文件 ---------- */
  const thumb = (i, w) => (i.thumb ? i.thumb.replace(/page-001\.webp.*/, "page-001.webp?w=" + w + "&v=2") : "");
  const people = (i) => (i.authors ? i.authors.split(",").slice(0, 2).map((s) => s.trim()).join(", ") + (i.authors.split(",").length > 2 ? t(" 等") : "") : "");
  const ring = (i) => { const p = i.status === "done" ? 100 : Math.round((i.progress || 0) * 100); return i.status === "done" ? '<span class="gp done" title="' + t("已读") + '">' + ic("check2") + "</span>" : p ? '<span class="gp" title="' + t("阅读进度 {p}%", { p }) + '"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.5"/><circle class="v" cx="10" cy="10" r="7.5" pathLength="100" stroke-dasharray="' + p + ' 100"/></svg>' + p + "%</span>" : '<span class="gp new">' + t("未读") + "</span>"; };
  const job = (i) => { const h = L.jobLine(i); return /class="stat (job|err)"/.test(h) || (i.job && i.job.state === "confirm") ? h : ""; };
  function card(i) {
    const n = i.notes + i.highlights, on = L.picked.has(i.id);
    return '<div class="row gc' + (L.selected === i.id ? " on" : "") + (on ? " picked" : "") + '" data-id="' + i.id + '" role="option" draggable="true"' + (L.picking ? ' aria-selected="' + on + '"' : "") + '><span class="pick" data-pick title="' + t("勾选（批量操作）") + '">' + ic("check") + "</span>" + L.coverHtml(i) +
      (i.kind && i.kind !== "paper" ? '<span class="gc-k">' + esc(NAMES.kind(i.kind)) + "</span>" : "") + (i.starred ? '<span class="gc-s">' + PR.icon("star", "sm") + "</span>" : "") +
      '<div class="gc-t"><b>' + esc(PR.titles(i).main) + "</b><small>" + (esc([people(i), i.year].filter(Boolean).join(" · ")) || (i.pages ? t("{n} 页", { n: i.pages }) : "")) + '</small></div><div class="gc-f">' + (job(i) || ring(i)) + '<span class="grow"></span>' + (n ? '<span class="gn">' + ic("note") + n + "</span>" : "") + "</div></div>";
  }
  const catChips = (i) => (i.tags || []).map((c) => '<span class="lc" data-c="' + ((L.catStyle[c] || {}).color || "") + '">' + esc(c) + "</span>").join("");
  function row(i) {
    const n = i.notes + i.highlights, on = L.picked.has(i.id);
    return '<div class="row lr' + (L.selected === i.id ? " on" : "") + (on ? " picked" : "") + '" data-id="' + i.id + '" role="option" draggable="true"><span class="pick" data-pick>' + ic("check") + "</span>" + L.coverHtml(i, "xs") + '<div class="lr-t"><b>' + (i.starred ? '<span class="star">' + PR.icon("star") + "</span>" : "") + esc(PR.titles(i).main) + "</b><small>" + esc([people(i), i.year, i.venue || (i.arxiv ? "arXiv" : "")].filter(Boolean).join(" · ") || t("{n} 页", { n: i.pages })) + "</small></div>" + catChips(i) + (n ? '<span class="gn">' + ic("note") + n + "</span>" : "") + (job(i) || ring(i)) + "<time>" + esc(PR.relTime(i.last_opened || i.added)) + "</time></div>";
  }
  const COLS = () => [["title", t("标题")], ["author", t("作者")], ["year", t("年份")], ["kind", t("類型")], ["status", t("狀態")], ["progress", t("進度")], ["notes", t("筆記")], ["cat", t("分类")], ["opened", t("最近打开")], ["added", t("加入")]];
  function table(groups) {
    const s = L.sort, th = COLS().map(([k, l]) => '<th data-sort="' + k + '" class="c-' + k + (s === k ? " on" + (V.desc ? " desc" : "") : "") + '">' + l + ic("sortv") + "</th>").join("");
    const tr = (i) => '<tr class="row tr' + (L.selected === i.id ? " on" : "") + (L.picked.has(i.id) ? " picked" : "") + '" data-id="' + i.id + '" draggable="true"><td class="c-title"><span class="pick" data-pick>' + ic("check") + '</span><button type="button" class="ts' + (i.starred ? " on" : "") + '" data-v="star" title="' + t("星标") + '">' + PR.icon("star", "sm") + "</button><b>" + esc(PR.titles(i).main) + "</b></td><td class=\"c-author\">" + esc(people(i)) + '</td><td class="num">' + esc(i.year || "") + '</td><td class="c-kind">' + esc(NAMES.kind(i.kind || "paper")) + '</td><td><button type="button" class="tst s-' + (i.status || "unread") + '" data-v="status">' + STATUS()[i.status || "unread"] + '</button></td><td><i class="mini"><i style="width:' + Math.round((i.status === "done" ? 1 : i.progress || 0) * 100) + '%"></i></i></td><td class="num">' + (i.notes + i.highlights || "") + '</td><td class="c-cat"><button type="button" class="tcat" data-v="cat">' + (catChips(i) || ic("plus")) + "</button></td><td class=\"c-opened\">" + esc(i.last_opened ? PR.relTime(i.last_opened) : "") + "</td><td class=\"c-added\">" + esc(PR.relTime(i.added)) + "</td></tr>";
    return '<div class="lt-w"><table class="lt"><thead><tr>' + th + "</tr></thead>" + groups.map((g) => "<tbody>" + (V.group ? '<tr class="lt-g"><td colspan="10"><b>' + esc(L.groupName(V.group, g.key)) + "</b><em>" + g.items.length + "</em></td></tr>" : "") + g.items.map(tr).join("") + "</tbody>").join("") + "</table></div>";
  }
  function board(list) {
    const by = ["status", "kind", "cat"].includes(V.group) ? V.group : "status", gs = V.groups(list, by, L.cats()), keys = by === "status" ? ["unread", "reading", "done"] : by === "cat" ? L.cats().concat("") : gs.map((g) => g.key), of = new Map(gs.map((g) => [g.key, g.items]));
    return '<div class="lb" data-by="' + by + '">' + keys.filter((k) => by !== "cat" || k || (of.get("") || []).length).map((k) => { const its = of.get(k) || []; return '<section data-key="' + esc(k) + '"><header>' + (by === "cat" && k ? L.catIcon(k) : '<i class="s-' + esc(by === "status" ? k : "") + '"></i>') + "<b>" + esc(L.groupName(by, k)) + "</b><em>" + its.length + '</em></header><div class="lb-l">' + its.map((i) => '<div class="row bc' + (L.selected === i.id ? " on" : "") + (L.picked.has(i.id) ? " picked" : "") + '" data-id="' + i.id + '" draggable="true"><span class="pick" data-pick>' + ic("check") + "</span>" + L.coverHtml(i, "xs") + "<div><b>" + esc(PR.titles(i).main) + "</b><small>" + esc([people(i), i.year].filter(Boolean).join(" · ")) + "</small></div>" + (i.progress && i.status !== "done" ? '<i class="mini"><i style="width:' + Math.round(i.progress * 100) + '%"></i></i>' : "") + "</div>").join("") + "</div></section>"; }).join("") + "</div>";
  }
  L.papersHtml = function (list) {
    if (V.layout === "board") return board(list);
    if (V.layout === "map" && L.mountAtlas) return '<div class="am-slot"></div>';
    const gs = V.groups(list, V.group, L.cats());
    if (V.layout === "table") return table(gs);
    const one = V.layout === "list" ? row : card;
    return gs.map((g) => (V.group ? '<h3 class="lg-h">' + (V.group === "cat" && g.key ? L.catIcon(g.key) : "") + "<span>" + esc(L.groupName(V.group, g.key)) + "</span><em>" + g.items.length + "</em></h3>" : "") + '<div class="lg-g">' + g.items.map(one).join("") + "</div>").join("");
  };
  L.sortKeys = { opened: (i) => i.last_opened || i.added, added: (i) => i.added, year: (i) => String(i.year || ""), title: (i) => PR.titles(i).main, author: (i) => people(i), kind: (i) => i.kind || "", status: (i) => ["done", "unread", "reading"].indexOf(i.status || "unread"), progress: (i) => (i.status === "done" ? 1 : i.progress || 0), notes: (i) => i.notes + i.highlights, cat: (i) => (i.tags || [])[0] || "\uffff" };
  L.sortList = function (list) {
    const k = L.sortKeys[L.sort] || L.sortKeys.opened, text = /^(title|author|kind|cat)$/.test(L.sort), dir = V.desc ? -1 : 1;
    return list.sort((a, b) => { const x = k(a), y = k(b); return dir * (text ? String(x).localeCompare(String(y), "zh-Hant", { numeric: true }) : typeof x === "number" ? x - y : String(x).localeCompare(String(y))) || String(b.added).localeCompare(String(a.added)); });
  };
  L.setSort = function (k) { V.desc = L.sort === k ? !V.desc : !/^(title|author|kind|cat)$/.test(k); L.sort = k; PR.ls.set("easyread-sort", k); const s = $("#sort"); if (s && s.querySelector('option[value="' + k + '"]')) s.value = k; keep(); L.moveNext = true; L.render(); };

  /* ---------- 篩選、檢視 兩個小框 ---------- */
  let pop = null, popFor = "";
  const base = () => L.items.filter((L.VIEWS.find((v) => v[0] === L.view) || L.VIEWS[0])[3]).filter((i) => !L.tag || (i.tags || []).includes(L.tag));
  function paintPop() {
    if (!pop) return;
    if (popFor === "filter") {
      const all = base(), count = (k, v) => all.filter((i) => V.match(i, Object.assign({}, V.f, { [k]: [v] }))).length, kinds = Array.from(new Set(all.map((i) => i.kind || "paper"))), years = Array.from(new Set(all.map((i) => String(i.year || "")))).filter(Boolean).sort().reverse().slice(0, 10);
      const sec = (k, label, vs) => (vs.length > 1 || k === "has" ? "<h4>" + label + '</h4><div class="lf-c">' + vs.map((v) => { const n = count(k, v), on = (V.f[k] || []).includes(v); return n || on ? '<button type="button" data-fk="' + k + '" data-fv="' + esc(v) + '" class="' + (on ? "on" : "") + '">' + esc(NAMES[k](v)) + "<em>" + n + "</em></button>" : ""; }).join("") + "</div>" : "");
      pop.innerHTML = sec("status", t("狀態"), ST) + sec("kind", t("類型"), kinds) + sec("year", t("年份"), years) + sec("has", t("剩餘"), ["star", "notes", "nonotes", "zh", "q", "nocat"]) + '<div class="lf-b"><button type="button" data-fd="clear"' + (V.empty(V.f) ? " disabled" : "") + ">" + t("清除") + '</button><span class="grow"></span><button type="button" data-fd="save" class="ok"' + (V.empty(V.f) ? " disabled" : "") + ">" + ic("folderplus") + t("儲存為智慧分類") + "</button></div>";
    } else {
      const seg = (attr, now, vs) => '<div class="lv-s">' + vs.map(([v, icon, l]) => '<button type="button" data-' + attr + '="' + v + '" class="' + (now === v ? "on" : "") + '">' + ic(icon) + "<span>" + l + "</span></button>").join("") + "</div>";
      pop.innerHTML = seg("vl", V.layout, [["grid", "grid", t("格子")], ["list", "rows", t("清單")], ["table", "table", t("表格")], ["board", "kanban", t("看板")], ["map", "graph", t("地圖")]]) + (V.layout === "grid" ? '<label class="lv-r">' + ic("image") + '<input type="range" min="150" max="380" step="2" value="' + V.size + '" aria-label="' + t("卡片大小") + '">' + PR.icon("image") + "</label>" : "") +
        "<h4>" + t("分組") + '</h4><div class="lf-c">' + [["", t("不分組")], ["cat", t("分类")], ["status", t("狀態")], ["kind", t("類型")], ["year", t("年份")], ["month", t("月份")]].map(([v, l]) => '<button type="button" data-vg="' + v + '" class="' + (V.group === v ? "on" : "") + '">' + l + "</button>").join("") + "</div><h4>" + t("排序") + '<button type="button" class="lv-d" data-vd title="' + t("反向排序") + '">' + ic(V.desc ? "down" : "up") + '</button></h4><div class="lf-c">' + [["opened", t("最近打开")], ["added", t("最近添加")], ["title", t("标题")], ["year", t("年份")], ["progress", t("進度")], ["notes", t("筆記")], ["author", t("作者")]].map(([v, l]) => '<button type="button" data-vs="' + v + '" class="' + (L.sort === v ? "on" : "") + '">' + l + "</button>").join("") + "</div>";
    }
  }
  const shut = () => { if (!pop) return; const p = pop; pop = null; popFor = ""; p.classList.remove("open"); setTimeout(() => p.remove(), 200); document.querySelectorAll(".lv-btn.on").forEach((b) => b.classList.remove("on")); };
  L.openViewPop = function (kind, at) {
    if (pop && popFor === kind) return shut();
    shut(); popFor = kind; pop = PR.el("div", { class: "popover lv-pop k-" + kind }); document.body.append(pop); paintPop();
    const r = at.getBoundingClientRect(), w = pop.offsetWidth; pop.style.left = Math.max(10, Math.min(innerWidth - w - 10, r.right - w)) + "px"; pop.style.top = r.bottom + 8 + "px"; if (PR.growFrom) PR.growFrom(pop, r);
    at.classList.add("on"); requestAnimationFrame(() => pop && pop.classList.add("open"));
    const me = pop;
    pop.addEventListener("input", (e) => { if (e.target.type !== "range") return; V.size = +e.target.value; $("#list").style.setProperty("--cw", V.size + "px"); keep(); });
    pop.addEventListener("click", async (e) => {
      const b = e.target.closest("button"); if (!b) return; const d = b.dataset;
      if (d.fk) { const cur = V.f[d.fk] || [], f = Object.assign({}, V.f, { [d.fk]: cur.includes(d.fv) ? cur.filter((x) => x !== d.fv) : cur.concat(d.fv) }); change({ f }); return paintPop(); }
      if (d.fd === "clear") { change({ f: {} }); return paintPop(); }
      if (d.fd === "save") { const f = JSON.parse(JSON.stringify(V.f)), guess = ["status", "kind", "year", "has"].flatMap((k) => (f[k] || []).map((v) => NAMES[k](v))).slice(0, 3).join(" "); shut(); const name = await PR.promptText({ title: t("智慧分類名稱"), value: guess, ok: t("儲存"), at, max: 30 }); if (!name) return; const s = { id: "s" + Date.now().toString(36), name, f, tag: L.tag || "" }; L.side.smart = (L.side.smart || []).filter((x) => x.name !== name).concat(s); PR.ls.set("easyread-lib-side", L.side); PR.savePrefs("library", { smart: L.side.smart }); L.goSmart(s.id); return; }
      if (d.vl) { L.setLayout(d.vl); return paintPop(); } if (d.vg != null) { change({ group: d.vg }); return paintPop(); } if (d.vd != null) { change({ desc: !V.desc }); return paintPop(); }
      if (d.vs) { if (L.sort !== d.vs) L.setSort(d.vs); return paintPop(); }
    });
    const out = (e) => { if (!me.isConnected) { document.removeEventListener("mousedown", out, true); return; } if (me.contains(e.target) || at.contains(e.target)) return; document.removeEventListener("mousedown", out, true); if (pop === me) shut(); };
    document.addEventListener("mousedown", out, true);
  };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && pop) { e.preventDefault(); e.stopImmediatePropagation(); shut(); } }, true);
  /* 篩了什麼：清單上面一排 */
  L.filterChips = () => (V.empty(V.f) ? "" : '<div class="lf-on">' + ic("filter") + ["status", "kind", "year", "has"].flatMap((k) => (V.f[k] || []).map((v) => '<button type="button" data-off="' + k + '" data-v="' + esc(v) + '">' + esc(NAMES[k](v)) + ic("x") + "</button>")).join("") + '<button type="button" class="all" data-off="*">' + t("清除") + "</button></div>");
  L.goSmart = function (id) { const s = (L.side.smart || []).find((x) => x.id === id); if (!s) return; L.view = "all"; L.tag = s.tag || null; L.smart = id; change({ f: JSON.parse(JSON.stringify(s.f)) }); L.listIn && L.listIn(); };
  L.dropSmart = (id) => { L.side.smart = (L.side.smart || []).filter((x) => x.id !== id); if (L.smart === id) { L.smart = null; V.f = {}; keep(); } PR.ls.set("easyread-lib-side", L.side); PR.savePrefs("library", { smart: L.side.smart }); L.render(); };

  /* ---------- 清單上的操作 ---------- */
  const box = $("#list");
  box.addEventListener("click", (e) => {
    const off = e.target.closest("[data-off]"), th = e.target.closest("th[data-sort]"), v = e.target.closest(".tr [data-v]");
    if (off) { e.stopPropagation(); if (off.dataset.off === "*") return change({ f: {} }); const k = off.dataset.off; return change({ f: Object.assign({}, V.f, { [k]: V.f[k].filter((x) => x !== off.dataset.v) }) }); }
    if (th) { e.stopPropagation(); return L.setSort(th.dataset.sort); }
    if (v) {
      e.stopPropagation(); const id = v.closest(".row").dataset.id, it = L.byId(id);
      if (v.dataset.v === "star") return L.patch(id, { starred: !it.starred });
      if (v.dataset.v === "status") return PR.menu(v, ["unread", "reading", "done"].map((s) => ({ label: STATUS()[s], checked: (it.status || "unread") === s, fn: () => L.patch(id, { status: s }) })), { align: "left" });
      if (v.dataset.v === "cat") return PR.menu(v, L.catMenuItems(id), { align: "left" });
    }
  }, true);
  /* 封面上左右移動：翻頁看 */
  let sc = null;
  box.addEventListener("pointermove", (e) => {
    const cv = e.target.closest && e.target.closest(".gc .cv"), id = cv && cv.closest(".row").dataset.id, it = id && L.byId(id);
    if (sc && (!it || sc.id !== id)) { const s = sc; sc = null; clearTimeout(s.t); if (s.img) s.img.src = s.src; if (s.bar) s.bar.remove(); s.cv.classList.remove("scrub"); }
    if (!it || !it.thumb || (it.pages || 0) < 2 || it.cover_custom || e.buttons) return;
    const r = cv.getBoundingClientRect(), n = Math.min(it.pages, Math.floor((e.clientX - r.left) / r.width * it.pages) + 1);
    if (!sc) { const img = cv.querySelector("img"); if (!img) return; sc = { id, cv, img, src: img.src, n: 0, x: e.clientX }; return; }
    if (!sc.on) { if (Math.abs(e.clientX - sc.x) < 9) return; sc.on = true; cv.classList.add("scrub"); sc.bar = PR.el("span", { class: "cv-n" }); cv.append(sc.bar); }
    if (n === sc.n) return;
    sc.n = n; sc.bar.textContent = n + " / " + it.pages; sc.bar.style.setProperty("--p", n / it.pages * 100 + "%");
    const s = sc, url = "/p/" + id + "/pages/page-" + String(n).padStart(3, "0") + ".webp?w=500&v=2"; clearTimeout(s.t);
    s.t = setTimeout(() => { const im = new Image(); im.src = url; im.decode().then(() => { if (sc === s && s.n === n) s.img.src = url; }).catch(() => {}); }, 40);
  });
  box.addEventListener("pointerleave", () => { if (!sc) return; const s = sc; sc = null; clearTimeout(s.t); if (s.img) s.img.src = s.src; if (s.bar) s.bar.remove(); s.cv.classList.remove("scrub"); });
  /* 看板：拖到別欄就改狀態、類型、分類 */
  let dragId = null;
  box.addEventListener("dragstart", (e) => { const r = e.target.closest && e.target.closest(".lb .row"); dragId = r ? r.dataset.id : null; if (r) setTimeout(() => r.classList.add("moving"), 0); });
  box.addEventListener("dragend", () => { dragId = null; PR.$$(".lb .moving, .lb .into").forEach((x) => x.classList.remove("moving", "into")); });
  box.addEventListener("dragover", (e) => { const s = dragId && e.target.closest && e.target.closest(".lb section"); if (!s) return; e.preventDefault(); PR.$$(".lb .into").forEach((x) => x !== s && x.classList.remove("into")); s.classList.add("into"); });
  box.addEventListener("drop", (e) => {
    const s = dragId && e.target.closest && e.target.closest(".lb section"); if (!s) return;
    e.preventDefault(); const it = L.byId(dragId), by = s.closest(".lb").dataset.by, k = s.dataset.key, from = e.target.ownerDocument.querySelector('.lb .row.moving'), old = from ? from.closest("section").dataset.key : ""; dragId = null;
    if (!it || old === k) return; L.moveNext = true;
    if (by === "status") L.patchMany([[it.id, { status: k }]]); else if (by === "cat") L.patchMany([[it.id, { tags: (it.tags || []).filter((x) => x !== old).concat(k || []) }]]); else L.patch(it.id, { meta_override: Object.assign({}, it.meta_override, { kind: k }) });
  });
  $("#list").style.setProperty("--cw", V.size + "px");
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR || (globalThis.PR = {}));
