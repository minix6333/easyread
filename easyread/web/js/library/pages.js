/* 主頁的其他幾面：要做的（所有筆記和文件上的待辦，照期限排）、統計、分類的抬頭、筆記的標籤列。
   L.PAGES：不是一般清單的那幾面，{ title(), render(el) }；app.js 的 L.render 看到就交給它畫。 */
(function (PR) {
  "use strict";
  const L = PR.lib, t = PR.t, esc = PR.esc, ic = (n) => PR.icon(n, "sm"), $ = PR.$;
  const pad = (n) => String(n).padStart(2, "0"), dkey = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const set = (el, h) => { if (el._h !== h || !el.firstChild) { el._h = h; el.innerHTML = h; } };

  /* ---------- 要做的 ---------- */
  function todos(el) {
    if (!L.homeData()) L.loadHome();
    const all = L.allTodos(), now = dkey(new Date()), wk = dkey(new Date(Date.now() + 6 * 864e5)), gs = [[t("過期了"), "late", all.filter((x) => x.due && x.due < now)], [t("今天"), "now", all.filter((x) => x.due === now)], [t("這一週"), "", all.filter((x) => x.due > now && x.due <= wk)], [t("之後"), "", all.filter((x) => x.due > wk)], [t("沒有期限"), "", all.filter((x) => !x.due)]].filter((g) => g[2].length);
    set(el, '<div class="tp">' + (gs.length ? gs.map((g) => '<section class="' + g[1] + '"><h3>' + g[0] + "<em>" + g[2].length + '</em></h3><div class="tds">' + g[2].map(L.todoRow).join("") + "</div></section>").join("") : '<div class="empty-state">' + PR.art("cup") + '<div class="big">' + t("沒有要做的") + '</div><div class="es-hint">' + t("筆記裡的待辦、頁面筆記標成「待辦」的都會收到這裡；後面打 @12/31 就是期限") + "</div></div>") + "</div>");
  }

  /* ---------- 統計 ---------- */
  const hm = (s) => (s >= 3600 ? [(s / 3600).toFixed(s >= 36000 ? 0 : 1).replace(/\.0$/, ""), t("小時")] : [String(Math.round(s / 60)), t("分鐘")]);
  const tile = (icon, v, u, l) => '<div class="sk"><span>' + ic(icon) + l + '</span><b data-count="' + v + '">' + v + (u ? "<small>" + u + "</small>" : "") + "</b></div>";
  function bars(rows, fmt) { const max = Math.max(1, ...rows.map((r) => r[1])); return '<div class="sb">' + rows.map((r) => '<div data-tip="' + esc(r[0] + " · " + fmt(r[1])) + '"><span>' + (r[2] || "") + esc(r[0]) + '</span><i><i style="width:' + Math.max(1.5, r[1] / max * 100).toFixed(1) + '%"></i></i><em>' + fmt(r[1]) + "</em></div>").join("") + "</div>"; }
  const after = (el) => { if (PR.countIn) PR.countIn(el); };
  let stats = function (el) {
    const H = L.homeData(); if (!H) { L.loadHome(); return set(el, PR.skel("tile", 6)); }
    const it = L.items, done = it.filter((i) => i.status === "done").length, reading = it.filter((i) => i.status === "reading").length, words = L.notes.reduce((n, x) => n + (x.chars || 0), 0), now = new Date(), mk = (k) => new Date(now.getFullYear(), now.getMonth() - k, 1);
    const sums = Array.from({ length: 6 }, (_, k) => { const d = mk(5 - k), key = d.getFullYear() + "-" + pad(d.getMonth() + 1); let s = 0; for (const day in H.days) if (day.startsWith(key)) s += H.days[day].sec; return { d, s, added: it.filter((i) => String(i.added).startsWith(key)).length, notes: Object.keys(H.days).filter((x) => x.startsWith(key)).reduce((n, x) => n + H.days[x].acts, 0) }; });
    const cats = L.cats().map((c) => [c, it.filter((i) => (i.tags || []).includes(c)).length, L.catIcon(c)]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]).slice(0, 8), top = H.top.map(([id, s]) => { const p = id.startsWith("n:") ? null : L.byId(id), n = id.startsWith("n:") ? L.notes.find((x) => x.id === id.slice(2)) : null; return p ? [PR.titles(p).short || PR.titles(p).main, s, ""] : n ? [n.title || t("未命名筆記"), s, PR.tintIcon(n.icon, n.color, "notes")] : null; }).filter(Boolean);
    const most = it.slice().sort((a, b) => b.notes + b.highlights - a.notes - a.highlights).filter((i) => i.notes + i.highlights).slice(0, 8).map((i) => [PR.titles(i).short || PR.titles(i).main, i.notes + i.highlights, ""]);
    const mx = Math.max(1, ...sums.map((x) => x.notes)), col = '<div class="st-mon">' + sums.map((x) => '<div data-tip="' + esc((x.d.getMonth() + 1) + "/" + x.d.getFullYear() + " · " + hm(x.s).join(" ") + " · " + t("{n} 筆筆記", { n: x.notes }) + " · " + t("加了 {n} 份", { n: x.added })) + '"><i style="height:' + Math.max(2, x.notes / mx * 100).toFixed(1) + '%"></i><b>' + x.notes + "</b><em>" + t("{n} 月", { n: x.d.getMonth() + 1 }) + "</em></div>").join("") + "</div>";
    const st = it.length ? '<div class="st-sum"><i class="done" style="flex:' + done + '"></i><i class="reading" style="flex:' + reading + '"></i><i class="unread" style="flex:' + (it.length - done - reading) + '"></i></div><div class="st-sum-l"><span><i class="done"></i>' + t("已读") + " " + done + '</span><span><i class="reading"></i>' + t("在读") + " " + reading + '</span><span><i class="unread"></i>' + t("未读") + " " + (it.length - done - reading) + "</span></div>" : "";
    set(el, '<div class="sp"><div class="sks">' + tile("clock", ...hm(H.total_sec), t("一共讀了")) + tile("fire", H.streak, t("天"), t("連續")) + tile("book", it.length, "", t("文件")) + tile("notes", L.notes.length, "", t("筆記")) + tile("words", words >= 10000 ? (words / 10000).toFixed(1) : words, words >= 10000 ? t("萬字") : t("字"), t("筆記寫了")) + tile("highlighter", it.reduce((n, i) => n + i.notes + i.highlights, 0), "", t("畫線和頁面筆記")) + '</div><div class="spg"><section><h3>' + t("讀到哪") + "</h3>" + st + "</section><section><h3>" + t("每個月留下的筆記") + "</h3>" + col + "</section><section><h3>" + t("最近一個月讀最久") + "</h3>" + (top.length ? bars(top, (s) => hm(s).join(" ")) : '<p class="hint">' + t("從這一版開始記時間，讀一陣子就有了") + "</p>") + "</section><section><h3>" + t("筆記最多") + "</h3>" + bars(most, (n) => String(n)) + "</section><section><h3>" + t("分类") + "</h3>" + bars(cats, (n) => String(n)) + "</section></div></div>");
  };
  const render2 = stats; stats = (el) => { render2(el); after(el); };
  L.PAGES = { today: { title: () => t("今天"), render: (el) => L.renderHome(el) }, todos: { title: () => t("要做的"), render: todos }, stats: { title: () => t("統計"), render: (el) => stats(el) } };
  const box = $("#list");
  box.addEventListener("click", (e) => { const b = e.target.closest('.tp [data-h="tick"]'); if (b) { e.preventDefault(); e.stopPropagation(); L.tickTodo(b.closest(".td")); } });

  /* ---------- 分類的抬頭 ---------- */
  L.catHeroHtml = function (c, list, notes) {
    const st = L.catStyle[c] || {}, all = L.items.filter((i) => (i.tags || []).includes(c)), done = all.filter((i) => i.status === "done").length, pr = all.length ? all.reduce((a, i) => a + (i.status === "done" ? 1 : i.progress || 0), 0) / all.length : 0, last = all.map((i) => i.last_opened).filter(Boolean).sort().pop();
    return '<header class="ch1" data-c="' + (st.color || "blue") + '"><button type="button" class="ch1-i" data-cx="icon" title="' + t("圖示與顏色") + '">' + L.catIcon(c) + "</button><div><h2>" + esc(c) + "</h2><p><span>" + t("{n} 份文件", { n: all.length }) + "</span><span>" + t("{n} 份筆記", { n: L.notes.filter((n) => n.folder === c).length }) + "</span>" + (done ? "<span>" + t("讀完 {n}", { n: done }) + "</span>" : "") + (last ? "<span>" + esc(PR.relTime(last)) + "</span>" : "") + '</p><i class="ct-p"><i style="width:' + Math.round(pr * 100) + '%"></i></i></div><span class="grow"></span><div class="ch1-a"><button type="button" data-cx="note" title="' + t("在這裡新增筆記") + '">' + ic("newdoc") + '</button><button type="button" data-cx="import" title="' + t("導入到這個分類") + '">' + ic("plus") + '</button><button type="button" data-cx="exam" title="' + t("從這個分類出一份考卷") + '"' + (all.length ? "" : " disabled") + ">" + ic("todo") + '</button><button type="button" data-cx="matrix" title="' + t("這個分類的比較表…") + '"' + (all.length > 1 ? "" : " disabled") + ">" + ic("table") + '</button><button type="button" data-cx="cite" title="' + t("导出这个分类的引用") + '"' + (all.length ? "" : " disabled") + ">" + ic("quote") + '</button><button type="button" data-cx="more" title="' + t("更多") + '">' + ic("more") + "</button></div></header>";
  };
  box.addEventListener("click", (e) => {
    const b = e.target.closest("[data-cx]"); if (!b || !L.tag) return;
    e.stopPropagation(); const c = L.tag, k = b.dataset.cx, its = L.items.filter((i) => (i.tags || []).includes(c));
    if (k === "icon") return PR.pickIcon(b, { icon: (L.catStyle[c] || {}).icon, color: (L.catStyle[c] || {}).color, onChange: (v) => L.setCatStyle(c, v) });
    if (k === "note") return L.newNote(); if (k === "import") { L.importTo = c; return PR.openImport(); }
    if (k === "matrix") return L.openMatrix && L.openMatrix(its, c); if (k === "cite") return PR.openCiteExport(its, c);
    if (k === "exam") return PR.openExam({ docs: its.map((i) => i.id), title: c });
    if (k === "more") return L.catMenu(c, b);
  });

  /* ---------- 筆記：用過的標籤一排（點了只看那個標籤） ---------- */
  L.noteTag = "";
  L.noteTagsHtml = function () {
    const m = new Map(); for (const n of L.notes) for (const x of n.tags || []) { const k = x.toLowerCase(); m.set(k, [(m.get(k) || [x, 0])[0], (m.get(k) || [x, 0])[1] + 1]); }
    if (L.noteTag && !m.has(L.noteTag)) L.noteTag = "";
    return '<div class="nf">' + (m.size ? Array.from(m.entries()).sort((a, b) => b[1][1] - a[1][1]).slice(0, 18).map(([k, v]) => '<button type="button" data-ntag="' + esc(k) + '" class="' + (L.noteTag === k ? "on" : "") + '">#' + esc(v[0]) + "<em>" + v[1] + "</em></button>").join("") : "") + '<span class="grow"></span><button type="button" data-ngraph>' + ic("graph") + t("關聯圖") + "</button></div>";
  };
  box.addEventListener("click", (e) => { const b = e.target.closest("[data-ntag]"), g = e.target.closest("[data-ngraph]"); if (g) { e.stopPropagation(); return PR.openGraph({}); } if (b) { e.stopPropagation(); L.noteTag = L.noteTag === b.dataset.ntag ? "" : b.dataset.ntag; L.render(); } });
})(window.PR);
