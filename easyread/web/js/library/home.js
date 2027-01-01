/* 主頁「今天」：一打開看到的那一面。一塊一塊的磚（繼續讀、要做的、複習、目標、筆記、以前畫過的一句、熱圖、分類、剛加進來的），
   按右上角「排版面」可以拖著換位置、改寬窄、收起來（存在偏好 library.home，跟著帳號走）。
   最上面那個框什麼都能丟：打字按 Enter 記進「隨手記」、「[] 」開頭是待辦、貼 arXiv 或 PDF 的網址就匯入。
   資料：文件和筆記用文獻庫本來就有的 L.items、L.notes；時間、連續天數、文件上的待辦、抽一句是 /api/home（activity.py）。 */
(function (PR) {
  "use strict";
  const L = PR.lib, t = PR.t, esc = PR.esc, ic = (n) => PR.icon(n, "sm"), $ = PR.$;
  let H = null, cards = null, edit = false, loading = 0;
  /* 外殼裡開著的那一份（分頁）的 window；沒開著回 null */
  PR.openFrame = (url) => { try { const s = PR.framed && window.parent.easyreadShell; return s && s.frameOf ? s.frameOf(url) : null; } catch (e) { return null; } };
  const goal = () => PR.ls.get("foli-goal-min", 30), pad = (n) => String(n).padStart(2, "0"), dkey = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const byId = (id) => L.byId(id), noteOf = (id) => L.notes.find((n) => n.id === id), short = (i) => PR.titles(i).short || PR.titles(i).main;
  const mins = (s) => (s >= 3600 ? (s / 3600).toFixed(s >= 36000 ? 0 : 1).replace(/\.0$/, "") + " " + t("小時") : Math.round(s / 60) + " " + t("分鐘"));

  /* ---------- 版面 ---------- */
  const ORDER = ["cont", "goal", "fade", "todo", "review", "quote", "notes", "web", "heat", "week", "cats", "added"], WIDTH = { web: 12, cont: 8, goal: 4, fade: 12, todo: 5, review: 3, quote: 4, notes: 12, heat: 8, week: 4, cats: 12, added: 6 };
  const NAME = () => ({ cont: t("繼續閱讀"), goal: t("今日目標"), todo: t("待辦"), review: t("複習"), fade: t("待複習論文"), notes: t("筆記"), quote: t("過去的畫線"), heat: t("近半年"), week: t("近兩週"), cats: t("分類"), added: t("最近加入"), web: t("瀏覽器紀錄") });
  const conf = () => { const c = L.side.home || {}; return { order: (c.order || []).filter((k) => ORDER.includes(k)).concat(ORDER.filter((k) => !(c.order || []).includes(k))), hide: c.hide || ["added"], w: Object.assign({}, WIDTH, c.w || {}) }; };
  const saveConf = (c) => { L.side.home = c; PR.ls.set("easyread-lib-side", L.side); PR.savePrefs("library", { home: c }); };

  /* ---------- 一塊一塊 ---------- */
  /* 封面：一張浮在底色上的紙（底色照分類的顏色，沒有就照名字分一個），後面露出下一頁的邊 */
  const WK = PR.lang === "en" ? "MTWTFSS" : "一二三四五六日";  // i18n-ok 星期的第一個字
  const HUES = ["blue", "purple", "teal", "orange", "pink", "green", "red", "yellow"];
  L.hueOf = function (i) { for (const c of i.tags || []) { const s = (L.catStyle[c] || {}).color; if (s) return s; } let h = 0; for (const ch of i.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return HUES[h % HUES.length]; };
  L.coverHtml = (i, cls) => '<div' + (L.memos && L.memos[i.id] ? ' style="--mv:' + PR.memoVivid(PR.memoLeft(L.memos[i.id].S, L.memos[i.id].last)).toFixed(2) + '"' : "") + ' class="cv ' + (L.memos && L.memos[i.id] ? "memo " : "") + (cls || "") + (i.kind === "slides" ? " land" : "") + (i.cover_custom ? " own" : "") + '" data-c="' + L.hueOf(i) + '">' + (i.cover_custom && i.cover ? '<div class="cv-img" style="background-image:url(' + i.cover + ')"></div>' : i.thumb ? '<div class="cv-sh"><i class="hv"></i><img alt="" loading="lazy" decoding="async" draggable="false" src="' + i.thumb.replace(/page-001\.webp.*/, "page-001.webp?w=" + (cls === "big" ? 1000 : 500) + "&v=2") + '"></div>' : '<div class="cv-no">' + PR.icon("pdf") + "</div>") + "</div>";
  const page = (i) => Math.max(1, Math.round((i.progress || 0) * (i.pages || 1)));
  function wCont() {
    const list = L.items.filter((i) => i.last_opened && i.status !== "done" && (i.progress || 0) < 0.985).sort((a, b) => String(b.last_opened).localeCompare(String(a.last_opened))).slice(0, 5);
    if (!list.length) return !L.loaded() ? PR.skel("row", 1) : L.items.length ? none("book", t("沒有閱讀中的文件")) : none("plus", t("拖曳 PDF 以開始"));
    const [a, ...rest] = list, left = Math.max(0, (a.pages || 0) - page(a));
    return '<div class="hc"><a class="hc-a" href="/read/' + a.id + '" data-paper="' + a.id + '">' + L.coverHtml(a, "big") + '<div class="hc-t"><em>' + esc(PR.kindName ? PR.kindName(a.kind || "paper") : "") + (a.tags && a.tags[0] ? " · " + esc(a.tags[0]) : "") + "</em><b>" + esc(PR.titles(a).main) + "</b><small>" + esc([a.authors && a.authors.split(",").slice(0, 2).join(","), a.year].filter(Boolean).join(" · ")) + '</small><div class="hc-p"><i style="width:' + Math.max(2, Math.round(a.progress * 100)) + '%"></i></div><span>' + (a.pages ? page(a) + " / " + a.pages + (left ? " · " + t("剩餘 {n} 頁", { n: left }) : "") : "") + "<time>" + esc(PR.relTime(a.last_opened)) + "</time></span></div></a>" +
      (rest.length ? '<div class="hc-r">' + rest.map((i) => '<a href="/read/' + i.id + '" data-paper="' + i.id + '">' + L.coverHtml(i, "sm") + "<div><b>" + esc(short(i)) + '</b><span><i class="mini"><i style="width:' + Math.max(3, Math.round(i.progress * 100)) + '%"></i></i>' + Math.round(i.progress * 100) + "%</span></div></a>").join("") + "</div>" : "") + "</div>";
  }
  function wGoal() {
    const today = (H && H.days[H.today]) || { sec: 0, words: 0 }, m = Math.round(today.sec / 60), g = goal(), p = Math.min(1, m / g), now = new Date(), wd = (now.getDay() + 6) % 7;
    const dots = Array.from({ length: 7 }, (_, k) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - wd + k), v = H && H.days[dkey(d)], ok = v && (v.sec >= g * 60 ? 2 : v.sec >= 60 || v.acts ? 1 : 0); return '<i class="' + (k > wd ? "fut" : ok === 2 ? "full" : ok ? "some" : "") + (k === wd ? " now" : "") + '"><b>' + WK[k] + "</b></i>"; }).join("");
    return '<button type="button" class="hg" data-h="goal"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50"/><circle class="v" cx="60" cy="60" r="50" pathLength="100" stroke-dasharray="' + (p * 100).toFixed(1) + ' 100"/></svg><span class="hg-n"><b data-count="' + m + '">' + m + "</b><small>/ " + g + " " + t("分鐘") + '</small></span></button><div class="hg-r"><div class="hg-s">' + ic("fire") + '<b data-count="' + ((H && H.streak) || 0) + '">' + ((H && H.streak) || 0) + "</b><span>" + t("連續天數") + "</span></div><small>" + t("最長 {n} 天", { n: (H && H.best) || 0 }) + '</small></div><div class="hg-w">' + dots + "</div>";
  }
  const dueRank = (d, now) => (!d ? 3 : d < now ? 0 : d === now ? 1 : 2);
  L.allTodos = function () {
    const out = [];
    for (const n of L.notes) for (const x of n.todos || []) out.push({ k: "n:" + n.id + ":" + x.i, text: x.text, due: x.due, i: x.i, note: n.id, from: n.title || t("未命名筆記"), url: "/note/" + n.id, icon: n.icon, color: n.color });
    for (const x of (H && H.todos) || []) { const p = byId(x.paper); if (p) out.push({ k: "p:" + x.paper + ":" + x.id, text: x.text, due: x.due, paper: x.paper, nid: x.id, from: short(p) + (x.page ? " · p." + x.page : ""), url: "/read/" + x.paper + (x.page ? "#page=" + x.page : "") }); }
    for (const x of (H && H.sheet_todos) || []) out.push({ k: "s:" + x.sheet + ":" + x.i, text: x.text, due: x.due, i: x.i, sheet: x.sheet, from: x.from || t("快速記事"), url: "/sheets#" + x.sheet });
    const now = dkey(new Date());
    return out.sort((a, b) => dueRank(a.due, now) - dueRank(b.due, now) || String(a.due || "9").localeCompare(String(b.due || "9")));
  };
  const gone = new Set();
  L.todoRow = (x) => '<div class="td" data-k="' + esc(x.k) + '"><button type="button" class="td-c" data-h="tick" title="' + t("已完成") + '">' + ic("check") + '</button><a href="' + esc(x.url) + '"' + (x.paper ? ' data-paper="' + x.paper + '"' : "") + (x.sheet ? ' data-sheet="' + x.sheet + '"' : "") + "><b>" + esc(x.text.replace(/\*\*|==|`/g, "")) + "</b><small>" + esc(x.from) + "</small></a>" + (x.due ? PR.dueHtml(x.due) : "") + "</div>";
  function wTodo() {
    const all = L.allTodos().filter((x) => !gone.has(x.k)), show = all.slice(0, 6);
    return (show.length ? '<div class="tds">' + show.map(L.todoRow).join("") + "</div>" : none("checks", t("已全部完成"))) + (all.length > show.length ? '<button type="button" class="hm-more" data-h="todos">' + t("其他 {n} 項", { n: all.length - show.length }) + ic("next") + "</button>" : "");
  }
  function wReview() {
    const exam = PR.openExam ? '<button type="button" class="hr-x" data-exam>' + PR.icon("todo", "sm") + t("測驗") + "</button>" : "";
    if (!cards || !cards.cards) return none("l-brain", t("沒有到期的複習卡")) + exam;
    return '<button type="button" class="hr" data-review><span class="hr-c">' + [2, 1, 0].map((k) => '<i class="hv" style="--k:' + k + '"></i>').join("") + "<b>" + (cards.due || 0) + "</b></span><span>" + (cards.due ? t("張到期") : t("今日沒有到期卡片")) + "</span><small>" + t("一共 {n} 張", { n: cards.cards }) + "</small></button>" + exam;
  }
  function wNotes() {
    const list = L.notes.slice().sort((a, b) => (b.star ? 1 : 0) - (a.star ? 1 : 0) || String(b.updated).localeCompare(String(a.updated))).slice(0, 7);
    return '<div class="hn"><button type="button" class="hn-new" data-newnote>' + PR.icon("plus") + "<span>" + t("新筆記") + '</span></button>' + list.map((n) => L.noteTile(n)).join("") + "</div>";
  }
  L.noteTile = function (n) {
    const b = PR.bannerAttrs ? PR.bannerAttrs(n.banner, (s) => "/n/" + n.id + "/" + s) : null, td = n.todo || [0, 0];
    return '<a class="nt1" href="/note/' + n.id + '" data-note="' + n.id + '" draggable="true"' + (n.color ? ' data-c="' + esc(n.color) + '"' : "") + ">" + (b ? '<div class="nt1-b ' + b.cls + '"' + (b.style ? ' style="' + b.style + '"' : "") + "></div>" : n.cover ? '<div class="nt1-b img" style="background-image:url(&quot;/n/' + n.id + "/" + esc(n.cover) + '&quot;)"></div>' : "") + '<b>' + PR.tintIcon(n.icon, n.color, "notes") + "<span>" + esc(n.title || t("未命名筆記")) + "</span></b><p>" + esc(n.preview || "") + "</p><small>" + esc(PR.relTime(n.updated)) + (n.pages > 1 ? "<i>" + ic("pages") + n.pages + "</i>" : "") + (td[1] ? "<i>" + ic("check2") + td[0] + "/" + td[1] + "</i>" : "") + "</small></a>";
  };
  /* 快忘了：回想過、現在記得不到八成多的，最淡的排前面；都還記得牢的話，問一問讀完還沒講過的 */
  function wFade() {
    const m = L.memos || {}, due = Object.entries(m).map(([id, x]) => [byId(id), PR.memoLeft(x.S, x.last)]).filter(([i, r]) => i && r < (L.memoDue || 0.84)).sort((a, b) => a[1] - b[1]), fresh = L.items.filter((i) => !m[i.id] && (i.kind || "paper") === "paper" && (i.status === "done" || (i.progress || 0) > 0.7)).sort((a, b) => String(b.last_opened).localeCompare(String(a.last_opened)));
    const list = due.concat(fresh.map((i) => [i, null])).slice(0, 6);
    if (!list.length) return none("l-brain", t("目前沒有待複習的論文"));
    return '<div class="fdw">' + list.map(([i, r]) => '<button type="button" data-fade="' + i.id + '">' + L.coverHtml(i, "sm") + "<b>" + esc(PR.titles(i).short) + "</b><span>" + (r == null ? t("尚未複習") : t("記憶 {n}%", { n: Math.round(r * 100) })) + "</span></button>").join("") + "</div>";
  }
  let qi = 0;
  function wQuote() {
    const q = (H && H.quotes) || [], x = q.length ? q[qi % q.length] : null, p = x && byId(x.paper);
    if (!p) return none("quote", t("沒有畫線"));
    return '<a class="hq" href="/read/' + x.paper + (x.page ? "#page=" + x.page : "") + '" data-paper="' + x.paper + '"><p>' + esc(x.quote.length > 190 ? x.quote.slice(0, 188) + "…" : x.quote) + "</p>" + (x.body ? "<em>" + esc(x.body.slice(0, 80)) + "</em>" : "") + "<small>" + esc(short(p)) + (x.page ? " · p." + x.page : "") + "</small></a>" + (q.length > 1 ? '<button type="button" class="hm-ib" data-h="quote" title="' + t("下一則") + '">' + ic("shuffle") + "</button>" : "");
  }
  const heatOf = (v) => (v ? v.sec / 60 + v.acts * 2 + v.words / 40 : 0);
  function wHeat() {
    const now = new Date(), weeks = 27, d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) - (weeks - 1) * 7), days = (H && H.days) || {}, all = Object.values(days).map(heatOf).filter(Boolean).sort((a, b) => a - b), at = (q) => all[Math.min(all.length - 1, Math.floor(all.length * q))] || 1, cut = [0, at(0.25), at(0.5), at(0.75)];
    let cells = "", months = "", lastM = -1;
    for (let w = 0; w < weeks; w++) for (let d = 0; d < 7; d++) {
      const x = new Date(d0.getFullYear(), d0.getMonth(), d0.getDate() + w * 7 + d); if (x > now) continue;
      const k = dkey(x), v = days[k], h = heatOf(v), lv = !h ? 0 : h <= cut[1] ? 1 : h <= cut[2] ? 2 : h <= cut[3] ? 3 : 4;
      if (d === 0 && x.getMonth() !== lastM) { lastM = x.getMonth(); if (w < weeks - 1 && new Date(x.getFullYear(), x.getMonth(), x.getDate() + 14).getMonth() === lastM) months += '<span style="grid-column:' + (w + 1) + '">' + PR.monthName(lastM + 1) + "</span>"; }
      cells += '<i class="l' + lv + '" style="grid-column:' + (w + 1) + ";grid-row:" + (d + 1) + ";--w:" + w + '" data-tip="' + esc((x.getMonth() + 1) + "/" + x.getDate() + (v ? (v.sec >= 60 ? " · " + mins(v.sec) : "") + (v.words ? " · " + t("{n} 字", { n: v.words }) : "") + (v.acts ? " · " + t("{n} 則筆記", { n: v.acts }) : "") : "")) + '"></i>';
    }
    return '<div class="hh"><div class="hh-m" style="--n:' + weeks + '">' + months + '</div><div class="hh-g" style="--n:' + weeks + '">' + cells + '</div></div><div class="hh-f"><span><b>' + ((H && H.active) || 0) + "</b>" + t("天") + "</span>" + (H && H.total_sec >= 60 ? "<span><b>" + mins(H.total_sec).split(" ")[0] + "</b>" + mins(H.total_sec).split(" ")[1] + "</span>" : "") + "<span><b>" + L.items.filter((i) => i.status === "done").length + "</b>" + t("份已讀") + "</span><span><b>" + L.items.reduce((n, i) => n + i.notes + i.highlights, 0) + "</b>" + t("則筆記") + '</span><span class="grow"></span><em>' + [0, 1, 2, 3, 4].map((k) => '<i class="l' + k + '"></i>').join("") + "</em></div>";
  }
  function wWeek() {
    const now = new Date(), g = goal(), ds = Array.from({ length: 14 }, (_, k) => { const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 13 + k), v = (H && H.days[dkey(d)]) || { sec: 0, words: 0 }; return { d, m: v.sec / 60, w: v.words }; }), max = Math.max(g * 1.15, ...ds.map((x) => x.m)), sum = ds.reduce((a, x) => a + x.m, 0);
    return '<div class="hw"><b>' + mins(sum * 60).split(" ")[0] + "<small>" + mins(sum * 60).split(" ")[1] + '</small></b><div class="hw-b"><u style="bottom:calc(20px + (100% - 20px) * ' + (g / max).toFixed(4) + ')"></u>' + ds.map((x, k) => '<span class="' + (k === 13 ? "now" : "") + '" data-tip="' + (x.d.getMonth() + 1) + "/" + x.d.getDate() + " · " + Math.round(x.m) + " " + t("分鐘") + '"><i class="hv" style="height:' + (x.m ? Math.max(3, x.m / max * 100) : 0).toFixed(1) + '%"></i><em>' + (k % 2 ? "" : x.d.getDate()) + "</em></span>").join("") + "</div></div>";
  }
  function wCats() {
    const cats = L.cats().filter((c) => !L.side.hidden.includes("c:" + c));
    if (!cats.length) return none("folder", t("拖曳文件至側欄以建立分類"));
    return '<div class="hs1">' + cats.map((c) => { const its = L.items.filter((i) => (i.tags || []).includes(c)), ns = L.notes.filter((n) => n.folder === c).length, st = L.catStyle[c] || {}, done = its.filter((i) => i.status === "done").length, pr = its.length ? its.reduce((a, i) => a + (i.status === "done" ? 1 : i.progress || 0), 0) / its.length : 0;
      return '<button type="button" class="ct" data-h="cat" data-cat1="' + esc(c) + '" data-c="' + (st.color || "blue") + '"><span class="ct-f">' + its.slice().sort((a, b) => String(b.last_opened).localeCompare(String(a.last_opened))).slice(0, 3).reverse().map((i) => (i.thumb ? '<img alt="" loading="lazy" draggable="false" src="' + i.thumb.replace(/page-001\.webp.*/, "page-001.webp?w=500&v=2") + '">' : "<i></i>")).join("") + "</span><b>" + L.catIcon(c) + "<span>" + esc(c) + "</span></b><small>" + t("{n} 份", { n: its.length + ns }) + (done ? " · " + t("已讀 {n}", { n: done }) : "") + '</small><i class="ct-p"><i style="width:' + Math.round(pr * 100) + '%"></i></i></button>'; }).join("") + "</div>";
  }
  function wAdded() {
    return '<div class="ha">' + L.items.slice().sort((a, b) => String(b.added).localeCompare(String(a.added))).slice(0, 5).map((i) => '<a href="/read/' + i.id + '" data-paper="' + i.id + '">' + L.coverHtml(i, "xs") + "<b>" + esc(PR.titles(i).main) + "</b><time>" + esc(PR.relTime(i.added)) + "</time></a>").join("") + "</div>";
  }
  const none = (icon, s) => '<div class="hm-0">' + PR.art({ book: "docs", plus: "inbox", checks: "done", "l-brain": "cards", quote: "notes", folder: "docs" }[icon] || "docs", "sm") + "<span>" + s + "</span></div>";
  /* 瀏覽器擴充功能裡看過、還沒加進來的：點了在瀏覽器接著看，「＋」加進文獻庫（那邊畫的線、寫的筆記會跟著過來） */
  function wWeb() {
    const list = ((H && H.web) || []).slice(0, 12);
    if (!list.length) return '<div class="hm-0 row">' + PR.art("inbox", "sm") + "<span>" + t("安裝瀏覽器擴充功能後顯示瀏覽紀錄") + '</span><button type="button" class="btn sm" data-h="websetup">' + t("安裝") + "</button></div>";
    return '<div class="hx">' + list.map((d) => '<div class="hx-c" data-web="' + esc(d.id) + '"><a href="' + esc(d.url) + '" target="_blank" rel="noopener"><span class="hx-i">' + (d.thumb ? '<img alt="" loading="lazy" src="/api/web/thumb?id=' + esc(d.id) + '">' : "") + "</span><b>" + esc(d.title || d.url) + "</b><small>" + [esc(String(d.authors || "").split(",")[0]), esc(d.year || "")].filter(Boolean).join(" · ") + "</small></a>" + (d.notes ? '<em>' + ic("note") + d.notes + "</em>" : "") + '<button type="button" data-h="webadd" title="' + t("加入文獻庫") + '">' + ic("folderplus") + "</button></div>").join("") + "</div>";
  }
  const W = { web: wWeb, cont: wCont, goal: wGoal, fade: wFade, todo: wTodo, review: wReview, notes: wNotes, quote: wQuote, heat: wHeat, week: wWeek, cats: wCats, added: wAdded };

  /* ---------- 畫 ---------- */
  L.renderHome = function (el) {
    if (L.loaded() && !L.items.length && !L.notes.length) { const h = L.welcomeHtml(); if (el._w !== h || !el.querySelector(".welcome")) { el._w = h; el.innerHTML = h; } return; }  // 還什麼都沒有：歡迎畫面
    if (el.querySelector(":scope > .welcome")) el.innerHTML = "";
    if (!el.querySelector(".hm")) {
      const d = new Date();
      el.innerHTML = '<div class="hm"><header class="hm-h"><h2>' + esc(d.toLocaleDateString(PR.lang === "en" ? "en" : "zh-TW", { month: "long", day: "numeric" })) + "<small>" + esc(d.toLocaleDateString(PR.lang === "en" ? "en" : "zh-TW", { weekday: "long" })) + '</small></h2><form class="hm-q">' + ic("notepen") + '<input spellcheck="false" autocomplete="off" placeholder="' + t("新增記事、待辦或論文連結…") + '"><kbd>↩</kbd></form><button type="button" class="hm-e" data-h="edit" title="' + t("編輯版面") + '">' + ic("sliders") + '</button><div class="hm-s"></div></header><div class="hm-j"></div><div class="hm-g"></div><footer class="hm-off"></footer></div>';
      wire(el);
      if (PR.stack) PR.stack.mount(el.querySelector(".hm-s"));
      if (!H) load();
    }
    const c = conf(), g = el.querySelector(".hm-g"), names = NAME(), jobs = L.items.filter((i) => i.job && ["queued", "running", "confirm"].includes(i.job.state)), jb = el.querySelector(".hm-j");
    const jh = jobs.slice(0, 6).map((i) => '<a href="/read/' + i.id + '" data-paper="' + i.id + '">' + L.coverHtml(i, "xs") + "<b>" + esc(PR.titles(i).main) + "</b>" + L.jobLine(i) + "</a>").join("");  // 正在匯入、翻譯的：放在最上面
    if (jb._h !== jh) { jb._h = jh; jb.innerHTML = jh; }
    el.querySelector(".hm").classList.toggle("editing", edit);
    el.querySelector(".hm-e").classList.toggle("on", edit);
    const have = new Map(Array.from(g.children).map((s) => [s.dataset.k, s]));
    let ref = g.firstElementChild;
    for (const k of c.order) {
      if (c.hide.includes(k)) continue;
      let s = have.get(k);
      const h = W[k]();
      if (!s) { s = PR.el("section", { class: "hm-w w-" + k, "data-k": k }, '<div class="hm-t"><b>' + names[k] + '</b><span class="hm-ed"><button type="button" data-w="-1">' + ic("minus") + '</button><button type="button" data-w="1">' + ic("plus") + '</button><button type="button" data-w="0" title="' + t("收合") + '">' + ic("eyeoff") + '</button></span></div><div class="hm-b"></div>'); }
      s.style.setProperty("--w", c.w[k]);
      if (s._h !== h) { s._h = h; s.querySelector(".hm-b").innerHTML = h; }
      have.delete(k);
      if (s === ref) ref = ref.nextElementSibling; else g.insertBefore(s, ref);
    }
    have.forEach((s) => s.remove());
    if (PR.countIn) PR.countIn(g);
    const hm = el.querySelector(".hm"); if (!hm._in) { hm._in = 1; setTimeout(() => hm.classList.add("ready"), 1300); }
    el.querySelector(".hm-off").innerHTML = edit && c.hide.length ? c.hide.filter((k) => names[k]).map((k) => '<button type="button" data-on="' + k + '">' + ic("plus") + names[k] + "</button>").join("") : "";
  };
  async function load(force) {
    if (!force && Date.now() - loading < 4000) return;
    loading = Date.now();
    const [a, b] = await Promise.all([PR.api("/api/home").catch(() => null), L.loadCards(force)]);
    if (a) H = a; if (b) cards = b;
    gone.clear();
    if (L.view === "today") L.render();
    PR.renderSide();
  }
  L.loadHome = load;
  L.homeData = () => H;
  addEventListener("focus", () => { if (L.view === "today" || L.view === "todos" || L.view === "stats") load(); });
  document.addEventListener("visibilitychange", () => { if (!document.hidden && (L.view === "today" || L.view === "todos" || L.view === "stats")) load(); });

  /* ---------- 操作 ---------- */
  L.tickTodo = async function (row) {
    const x = L.allTodos().find((q) => q.k === row.dataset.k); if (!x || row.classList.contains("ok")) return;
    row.classList.add("ok");
    let ok = true;
    try {
      if (x.note) { const w = PR.openFrame && PR.openFrame("/note/" + x.note), api = w && w.PR && w.PR.note; if (api && api.tick && api.tick(x.i, x.text)) ok = true; else ok = (await PR.api("/api/notes/" + x.note + "/tick", { method: "POST", body: { i: x.i, text: x.text } })).ok; }
      else if (x.sheet) ok = (await PR.api("/api/sheets/" + x.sheet + "/tick", { method: "POST", body: { i: x.i, text: x.text } })).ok;
      else { const d = await PR.api("/api/p/" + x.paper + "/tick", { method: "POST", body: { id: x.nid } }); ok = d.ok; }
    } catch (e) { ok = false; PR.toast(esc(e.message)); }
    if (!ok) { row.classList.remove("ok"); return; }
    setTimeout(() => { gone.add(x.k); if (x.note) { const n = noteOf(x.note); if (n) n.todos = (n.todos || []).filter((q) => q.i !== x.i || q.text !== x.text); } else if (x.sheet) { if (H) H.sheet_todos = (H.sheet_todos || []).filter((q) => q.sheet !== x.sheet || q.i !== x.i || q.text !== x.text); } else if (H) H.todos = H.todos.filter((q) => q.id !== x.nid); row.style.height = row.offsetHeight + "px"; row.classList.add("bye"); setTimeout(() => { L.render(); PR.renderSide(); }, 260); }, 420);
  };
  /* 隨手記：打字按 Enter 記到今天那張紙上；論文的網址就匯入 */
  async function capture(text) {
    const s = text.trim(); if (!s) return;
    if (/^(https?:\/\/\S+|\d{4}\.\d{4,5}(v\d+)?)$/.test(s) && (/arxiv|openreview|\.pdf($|\?)|doi\.org|aclanthology|biorxiv/i.test(s) || /^\d{4}\./.test(s))) { PR.importRef(s); return; }
    const x = await L.jot(s, $(".hm-q"));  // 記在今天那張「隨手記」紙上（stack.js）；以前是一個月一份筆記
    PR.toast(/^(?:\[ ?\]|【】|［］)/.test(s) ? t("已加入待辦") : t("已儲存"), { label: t("打開"), fn: () => PR.openSheets({ id: x.id }) }, 3600);
    await load(true);
  }
  L.capture = capture;
  function wire(el) {
    const form = el.querySelector(".hm-q"), inp = form.querySelector("input");
    form.addEventListener("submit", async (e) => { e.preventDefault(); const v = inp.value; if (!v.trim()) return; inp.value = ""; form.classList.remove("sent"); void form.offsetWidth; form.classList.add("sent"); try { await capture(v); } catch (err) { inp.value = v; PR.toast(esc(err.message)); } });
    inp.addEventListener("keydown", (e) => { if (e.key === "Escape") inp.blur(); e.stopPropagation(); });
  }
  const box = $("#list");
  box.addEventListener("click", async (e) => {
    if (L.view !== "today" && L.view !== "todos" && L.view !== "stats") return;
    const b = e.target.closest("[data-h]"), w = e.target.closest("[data-w]"), on = e.target.closest("[data-on]");
    if (on) { const c = conf(); c.hide = c.hide.filter((k) => k !== on.dataset.on); saveConf(c); return L.render(); }
    if (w && edit) { const k = w.closest(".hm-w").dataset.k, c = conf(), d = +w.dataset.w, S = [3, 4, 5, 6, 8, 12]; if (!d) c.hide = c.hide.concat(k); else c.w[k] = S[Math.max(0, Math.min(S.length - 1, S.indexOf(c.w[k]) + d))] || 6; saveConf(c); return flip(() => L.render()); }
    const sh = !b && e.target.closest("[data-sheet]"); if (sh) { e.preventDefault(); e.stopPropagation(); return PR.openSheets({ id: sh.dataset.sheet }); }
    if (edit && !b) { e.preventDefault(); return; }
    if (!b) return;
    const k = b.dataset.h;
    if (k === "websetup") { PR.openSettings("web"); return; }
    if (k === "webadd") {
      const c = b.closest("[data-web]"), id = c.dataset.web;
      b.disabled = true; b.innerHTML = '<i class="spin"></i>';
      PR.api("/api/web/take", { method: "POST", body: { id } }).then(async () => { if (PR.flyTo) await PR.flyTo(c.querySelector(".hx-i"), PR.$('#side [data-view="all"]') || PR.$("#side")); await L.load(); await load(true); PR.toast(t("已加入文獻庫")); }, (e) => { b.disabled = false; b.innerHTML = ic("folderplus"); PR.toast(esc(e.message)); });
      return;
    }
    e.preventDefault(); e.stopPropagation();
    if (k === "edit") { edit = !edit; return L.render(); }
    if (k === "tick") return L.tickTodo(b.closest(".td"));
    if (k === "quote") { qi++; return L.render(); }
    if (k === "todos") return L.goView("todos");
    if (k === "cat") return L.goCat(b.dataset.cat1);
    if (k === "goal") return PR.menu(b, [{ head: t("每日閱讀目標") }].concat([15, 20, 30, 45, 60, 90, 120].map((m) => ({ label: m + " " + t("分鐘"), checked: goal() === m, fn: () => { PR.ls.set("foli-goal-min", m); L.render(); } }))));
  });
  /* 主頁上任何一張文件的卡片：右鍵和清單上一樣 */
  box.addEventListener("contextmenu", (e) => { const a = e.target.closest("[data-paper]"); if (!a || e.target.closest(".row")) return; e.preventDefault(); L.selected = a.dataset.paper; if (PR.rowMenu) PR.rowMenu(a.dataset.paper, { x: e.clientX, y: e.clientY }); });
  /* 換版面：每一塊從舊位置滑到新位置 */
  function flip(fn) {
    const g = $(".hm-g"), at = new Map(Array.from(g.children).map((s) => [s, s.getBoundingClientRect()]));
    fn();
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    for (const s of g.children) { const a = at.get(s), b = s.getBoundingClientRect(); if (!a) { s.animate([{ opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1 }], { duration: 260, easing: "ease-out" }); continue; } if (Math.abs(a.left - b.left) + Math.abs(a.top - b.top) > 1 && !s.classList.contains("drag")) s.animate([{ transform: "translate(" + (a.left - b.left) + "px," + (a.top - b.top) + "px)" }, { transform: "none" }], { duration: 380, easing: "cubic-bezier(.22,1,.3,1)" }); }
  }
  box.addEventListener("pointerdown", (e) => {
    const s = edit && L.view === "today" && e.button === 0 && !e.target.closest("button, input") && e.target.closest(".hm-w");
    if (!s) return;
    e.preventDefault();
    const g = s.parentElement, main = $(".main"); let r = s.getBoundingClientRect(), ox = e.clientX - r.left, oy = e.clientY - r.top, on = false, lastSwap = 0;
    const mv = (ev) => {
      if (!on) { if (Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return; on = true; s.classList.add("drag"); }
      s.style.transform = ""; const b = s.getBoundingClientRect(); s.style.transform = "translate(" + (ev.clientX - ox - b.left) + "px," + (ev.clientY - oy - b.top) + "px)";
      if (ev.clientY > innerHeight - 70) main.scrollTop += 14; else if (ev.clientY < 110) main.scrollTop -= 14;
      if (Date.now() - lastSwap < 220) return;
      const o = document.elementsFromPoint(ev.clientX, ev.clientY).map((x) => x.closest && x.closest(".hm-w")).find((x) => x && x !== s); if (!o) return;
      const q = o.getBoundingClientRect(), after = ev.clientX > q.left + q.width / 2 || ev.clientY > q.top + q.height * 0.7, ref = after ? o.nextElementSibling : o; if (ref === s || (ref && ref.previousElementSibling === s)) return;
      lastSwap = Date.now(); flip(() => g.insertBefore(s, ref));
      s.style.transform = ""; const n = s.getBoundingClientRect(); s.style.transform = "translate(" + (ev.clientX - ox - n.left) + "px," + (ev.clientY - oy - n.top) + "px)";
    };
    const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); if (!on) return; const a = s.getBoundingClientRect(); s.style.transform = ""; s.classList.remove("drag"); const b = s.getBoundingClientRect(); s.animate([{ transform: "translate(" + (a.left - b.left) + "px," + (a.top - b.top) + "px)" }, { transform: "none" }], { duration: 300, easing: "cubic-bezier(.22,1,.3,1)" }); const c = conf(), vis = Array.from(g.children).map((x) => x.dataset.k); c.order = vis.concat(c.order.filter((k) => !vis.includes(k))); saveConf(c); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && edit && L.view === "today") { edit = false; L.render(); } });
  /* 小提示：熱圖的一格、長條的一根 */
  let tip = null;
  box.addEventListener("pointermove", (e) => { const x = e.target.closest && e.target.closest("[data-tip]"); if (!x) { if (tip) { tip.remove(); tip = null; } return; } if (!tip) { tip = PR.el("div", { class: "hm-tip" }); document.body.append(tip); } if (tip.textContent !== x.dataset.tip) tip.textContent = x.dataset.tip; const r = x.getBoundingClientRect(); tip.style.transform = "translate(" + Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left + r.width / 2 - tip.offsetWidth / 2)) + "px," + (r.top - 32) + "px)"; });
  box.addEventListener("pointerleave", () => { if (tip) { tip.remove(); tip = null; } });
  /* 每一篇還記得多少、那一句話（memo.py）：封面照它褪色 */
  let memoAt = 0;
  L.loadMemos = async (soon) => {  // soon：剛問過（一秒半內）就不再問
    if (soon && Date.now() - memoAt < 1500) return;
    memoAt = Date.now();
    const d = await PR.api("/api/memos").catch(() => null), k = JSON.stringify(d);
    if (!d || k === L._memos) return;
    L._memos = k; L.memos = d.items; L.ones = d.ones || {}; L.memoDue = d.due; L.render();
  };
  setTimeout(() => L.loadMemos(true), 500); addEventListener("focus", () => L.loadMemos(true));
  document.addEventListener("click", (e) => { const f = e.target.closest && e.target.closest("[data-fade], [data-exam]"); if (!f) return; if (f.dataset.exam !== undefined) { const l = L.items.filter((x) => x.last_opened).sort((a, b) => String(b.last_opened).localeCompare(String(a.last_opened))).slice(0, 4); return PR.openExam({ docs: l.map((x) => x.id), title: t("最近閱讀") }); } const x = byId(f.dataset.fade); if (x) PR.openXray({ doc: x.id, title: PR.titles(x).main, tab: "memo" }); });
})(window.PR);
