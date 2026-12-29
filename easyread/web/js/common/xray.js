/* 透視：一篇論文到底在做什麼、有沒有人做過、在整個領域的哪裡、記住了沒（後端 xray.py、memo.py）。
   - 看懂：一句話、一個比喻；「以前怎麼做」和「這篇怎麼做」兩排積木，換掉的那幾塊掉下去、新的那幾塊落進來；換來多少、代價是什麼；整篇的故事線。
   - 新不新：它說的每個貢獻，指針指在「全新 ↔ 有人做過」的哪裡，旁邊是真的查到、比它早的論文，寫著哪裡一樣、哪裡不一樣。
   - 領域：地鐵圖（metro.js）。 記住：憑記憶講一遍（memo.js）。
   PR.openIdea：自己的點子也能這樣查。
   PR.stepDiff 是純函式（tests/test_xray.cjs）：兩排步驟 → 哪些留著、哪些拿掉、哪些是新的。 */
(function (PR) {
  "use strict";
  const flat = (s) => String(s || "").replace(/[\s（）()「」、，,.·\-—]/g, "").toLowerCase();
  PR.stepDiff = function (old, now) {
    const used = new Set(), out = { keep: [], gone: [], fresh: [] };
    now.forEach((n, j) => { const i = old.findIndex((o, k) => !used.has(k) && flat(o.t) === flat(n.t)); if (i >= 0 && !n.new) { used.add(i); out.keep.push([i, j]); } else out.fresh.push(j); });
    old.forEach((_, i) => { if (!used.has(i)) out.gone.push(i); });
    return out;
  };
  if (!PR.$ || !document.body) return;
  const t = PR.t, esc = PR.esc, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const TABS = [["see", "xray", t("看懂")], ["new", "idea", t("新不新")], ["field", "metro", t("領域")], ["memo", "l-brain", t("記住")]];
  let el = null, S = null;
  const pane = () => el.querySelector(".xr-p");

  /* o：{doc, title, tab, page} */
  PR.xrayOpen = () => !!el;
  PR.openXray = async function (o) {
    if (el || (PR.store && PR.store.mode === "static")) return;
    S = { doc: o.doc, title: o.title || "", tab: o.tab || PR.ls.get("foli-xray-tab", "see"), d: {}, run: {}, idea: false };
    shell(TABS.map(([k, i, l]) => '<button type="button" data-xt="' + k + '" title="' + l + '">' + PR.icon(i) + "<span>" + l + "</span></button>").join(""));
    try { const [d, m] = await Promise.all([PR.api("/api/p/" + S.doc + "/xray"), PR.api("/api/p/" + S.doc + "/memo"), PR.mathReady ? PR.mathReady() : 0]); if (!el) return; S.d = d; S.memo = m; } catch (e) { if (el) PR.toast(esc(e.message)); }
    if (el) go(S.tab, true);
  };
  function shell(tabs) {
    el = PR.el("div", { id: "xray", class: "xr", role: "dialog", "aria-modal": "true", "aria-label": t("透視") }, '<header class="xr-h"><b>' + esc(S.title) + '</b><nav class="xr-t"><i></i>' + tabs + '</nav><span class="grow"></span><button type="button" data-xr="redo" title="' + t("重新看一次") + '" hidden>' + PR.icon("redo") + '</button><button type="button" class="x" data-xr="x" title="' + t("关闭") + '">' + PR.icon("x") + '</button></header><div class="xr-s"><div class="xr-p"></div></div>');
    document.body.append(el); document.body.classList.add("xray-on"); requestAnimationFrame(() => el && el.classList.add("on"));
  }
  function close() { if (!el) return; for (const c of Object.values(S.run)) c.abort(); if (PR.memoLeave) PR.memoLeave(); const e = el; el = S = null; document.body.classList.remove("xray-on"); e.classList.remove("on"); setTimeout(() => e.remove(), still() ? 0 : 260); PR.emit && PR.emit("xray"); }
  PR.closeXray = close;
  function go(tab, first) {
    if (PR.memoLeave) PR.memoLeave();
    S.tab = tab; if (!S.idea) PR.ls.set("foli-xray-tab", tab);
    const b = el.querySelector('[data-xt="' + tab + '"]'), k = el.querySelector(".xr-t > i"); el.querySelectorAll("[data-xt]").forEach((x) => x.classList.toggle("on", x === b)); if (b) { k.style.transform = "translateX(" + b.offsetLeft + "px)"; k.style.width = b.offsetWidth + "px"; if (first) { k.style.transition = "none"; k.offsetWidth; k.style.transition = ""; } }
    el.querySelector('[data-xr="redo"]').hidden = !S.d[tab]; el.querySelector(".xr-s").scrollTop = 0;
    if (tab === "memo") return PR.memoPane(pane(), S);
    if (S.d[tab]) return show(tab); if (S.run[tab]) return waiting(tab); run(tab);
  }
  /* ---------- 請 AI 做：中間每一步都看得到 ---------- */
  const STEP = { read: t("正在讀"), claims: t("先找出它說自己新在哪"), search: t("拿去學術資料庫查"), judge: t("一篇一篇比"), stars: t("找出前後相關的論文"), lines: t("分成幾條路線") };
  function waiting(tab) {
    const r = S.run[tab] || {}, ev = r.ev || {}; if (S.tab !== tab) return;
    pane().innerHTML = '<div class="xr-w"><div class="scan">' + "<i></i>".repeat(5) + '<u></u></div><p class="xr-st">' + (STEP[ev.step] || STEP.read) + (ev.n ? "<em>" + t("{n} 篇", { n: ev.n }) + "</em>" : "") + "</p>" + (r.claims ? '<ol class="xr-cl">' + r.claims.map((c, i) => '<li style="--i:' + i + '">' + esc(c) + "</li>").join("") + "</ol>" : "") + (r.q && ev.step === "search" ? '<div class="xr-q">' + r.q.map((q, i) => '<span style="--i:' + i + '">' + PR.icon("search", "sm") + esc(q) + "</span>").join("") + "</div>" : "") + "</div>";
  }
  function run(tab, redo) {
    const c = new AbortController(), mine = S; S.run[tab] = c; waiting(tab);
    PR.aiJob("/api/p/" + S.doc + "/xray/" + tab, { redo: !!redo }, { signal: c.signal, on: (ev) => { if (S !== mine) return; if (ev.claims) c.claims = ev.claims; if (ev.q) c.q = ev.q; if (ev.step) c.ev = ev; waiting(tab); } })
      .then((d) => { if (S !== mine) return; delete S.run[tab]; S.d[tab] = d; if (S.tab === tab) { el.querySelector('[data-xr="redo"]').hidden = false; show(tab, true); } PR.emit && PR.emit("xray-data", { doc: S.doc, tab, d }); })
      .catch((e) => { if (S !== mine || e.name === "AbortError") return; delete S.run[tab]; if (S.tab === tab) pane().innerHTML = '<div class="xr-w"><p class="xr-er">' + esc(e.message) + '</p><button type="button" class="btn line" data-xr="again">' + PR.icon("redo", "sm") + t("再試一次") + "</button></div>"; });
  }
  function show(tab, fresh) { if (tab === "see") see(S.d.see, fresh); else if (tab === "new") fresh_(S.d.new); else if (tab === "field") PR.metro(pane(), S.d.field, S); }

  /* ---------- 看懂 ---------- */
  const page = (p) => (p ? '<button type="button" class="pg" data-xp="' + p + '">p.' + p + "</button>" : "");
  function see(d, fresh) {
    const num = (n) => (Number.isInteger(n) ? n : +n.toFixed(2));
    pane().innerHTML = '<section class="xv"><h1>' + PR.md(d.one) + "</h1>" + (d.like ? '<p class="xv-l">' + PR.icon("bulb") + "<span>" + PR.md(d.like) + "</span></p>" : "") + "</section>" +
      '<section class="xf"><div class="xf-h"><div class="seg xf-s"><button type="button" data-xw="old">' + t("以前") + '</button><button type="button" data-xw="now" class="on">' + t("這篇") + '</button></div><p class="xf-w"></p></div><div class="xf-b"></div></section>' +
      '<section class="xk"><div class="xk-k"><b>' + t("為什麼這樣就有用") + "</b><p>" + PR.md(d.key) + "</p></div>" + (d.got.length ? '<div class="xk-g">' + d.got.map((g) => { const hi = Math.max(Math.abs(g.from), Math.abs(g.to)) || 1, good = g.up ? g.to >= g.from : g.to <= g.from; return '<div class="xg-r"><span>' + esc(g.t) + page(g.p) + '</span><div class="xg-t"><i class="a" style="--w:' + (Math.abs(g.from) / hi * 100).toFixed(1) + '%"></i><i class="b' + (good ? "" : " no") + '" style="--w:' + (Math.abs(g.to) / hi * 100).toFixed(1) + '%"></i></div><b><small>' + num(g.from) + "</small>" + PR.icon("next", "sm") + num(g.to) + "<small>" + esc(g.unit || "") + "</small></b></div>"; }).join("") + "</div>" : "") + (d.cost.length ? '<div class="xk-c"><b>' + t("代價") + "</b><ul>" + d.cost.map((c) => "<li>" + PR.md(c) + "</li>").join("") + "</ul></div>" : "") + "</section>" +
      (d.beats.length ? '<section class="xb"><div class="xb-l">' + d.beats.map((b, i) => '<button type="button" data-xp="' + b.p + '" style="--i:' + i + '"><i></i><b>' + esc(b.t) + "</b><span>" + PR.md(b.s) + "</span><em>p." + b.p + "</em></button>").join("") + "</div></section>" : "");
    S.way = fresh && !still() ? "old" : "now"; flow(true); if (fresh && !still()) setTimeout(() => S && S.tab === "see" && S.way === "old" && way("now"), 2300);
  }
  function way(w) { S.way = w; el.querySelectorAll("[data-xw]").forEach((b) => b.classList.toggle("on", b.dataset.xw === w)); flow(false); }
  /* 一排積木：留著的滑到新位置、拿掉的掉下去、新的從上面落進來 */
  function flow(first) {
    const d = S.d.see, box = el.querySelector(".xf-b"), steps = S.way === "old" ? d.old : d.now, df = PR.stepDiff(d.old, d.now), was = {};
    el.querySelector(".xf-w").innerHTML = S.way === "old" ? (d.stuck ? '<span class="bad">' + t("卡在") + "</span>" + PR.md(d.stuck) : "") : "";
    el.querySelectorAll("[data-xw]").forEach((b) => b.classList.toggle("on", b.dataset.xw === S.way));
    box.querySelectorAll(".xb-k").forEach((k) => { was[k.dataset.k] = k.getBoundingClientRect(); });
    const key = (j) => (S.way === "old" ? "o" + j : (df.keep.find(([, b]) => b === j) || []).length ? "o" + df.keep.find(([, b]) => b === j)[0] : "n" + j), ghosts = Array.from(box.querySelectorAll(".xb-k")).filter((k) => !steps.some((_, j) => key(j) === k.dataset.k)), base = box.getBoundingClientRect();
    const dead = ghosts.map((g) => { const r = g.getBoundingClientRect(), c = g.cloneNode(true); c.classList.add("dead"); Object.assign(c.style, { left: r.left - base.left + "px", top: r.top - base.top + "px", width: r.width + "px", height: r.height + "px" }); return c; });
    box.innerHTML = steps.map((s, j) => (j ? '<i class="xb-a"></i>' : "") + '<div class="xb-k' + (S.way === "now" && df.fresh.includes(j) ? " fresh" : "") + (S.way === "old" && df.gone.includes(j) ? " weak" : "") + '" data-k="' + key(j) + '" tabindex="0"><b>' + esc(s.t) + "</b><span>" + PR.md(s.s) + "</span>" + page(s.p) + "</div>").join("");
    if (still()) return;
    box.append(...dead); dead.forEach((c, i) => c.animate([{ transform: "none", opacity: 1 }, { transform: "translateY(150px) rotate(" + (i % 2 ? 13 : -15) + "deg)", opacity: 0 }], { duration: 560, delay: i * 60, easing: "cubic-bezier(.5,0,.9,.6)", fill: "forwards" }).finished.then(() => c.remove(), () => c.remove()));
    box.querySelectorAll(".xb-k:not(.dead)").forEach((k, i) => { const a = was[k.dataset.k], r = k.getBoundingClientRect(); if (a) k.animate([{ transform: "translate(" + (a.left - r.left) + "px," + (a.top - r.top) + "px)" }, { transform: "none" }], { duration: 620, easing: "cubic-bezier(.3,1.3,.4,1)" }); else k.animate([{ transform: "translateY(" + (first ? 24 : -110) + "px) rotate(" + (first ? 0 : i % 2 ? -7 : 6) + "deg)", opacity: 0 }, { opacity: 1, offset: 0.4 }, { transform: "none", opacity: 1 }], { duration: first ? 480 : 640, delay: first ? i * 70 : 260 + i * 60, easing: "cubic-bezier(.3,1.45,.45,1)", fill: "backwards" }); });
    box.querySelectorAll(".xb-a").forEach((a, i) => a.animate([{ scale: "0 1", opacity: 0 }, { scale: "1 1", opacity: 1 }], { duration: 300, delay: (first ? 120 : 420) + i * 70, easing: "ease-out", fill: "backwards" }));
  }

  /* ---------- 新不新 ---------- */
  const LV = { new: [t("沒查到有人這樣做"), 8], part: [t("有人做過一部分"), 50], known: [t("已經有人做過"), 92] };
  PR.workRow = (n, extra) => '<div class="wk" data-w="' + n.id + '"><span class="y">' + (n.y || "?") + '</span><div><b>' + esc(n.t) + "</b><small>" + esc((n.a || []).slice(0, 2).join(", ")) + (n.c ? "　" + t("被引用 {n} 次", { n: n.c.toLocaleString() }) : "") + "</small>" + (extra || "") + '</div><span class="wk-a">' + (n.lib ? '<button type="button" data-wk="open" title="' + t("打開") + '">' + PR.icon("book", "sm") + "</button>" : (n.arxiv || n.doi || n.pdf ? '<button type="button" data-wk="add" title="' + t("加入文獻庫") + '">' + PR.icon("plus", "sm") + "</button>" : "")) + (n.arxiv || n.doi || n.pdf ? '<button type="button" data-wk="web" title="' + t("在瀏覽器看") + '">' + PR.icon("browser", "sm") + "</button>" : "") + "</span></div>";
  function fresh_(d) {
    S.works = d.works || {};
    pane().innerHTML = '<section class="xn"><h1>' + PR.md(d.verdict || "") + '</h1><p class="xn-n">' + t("比過 {n} 篇更早的論文", { n: d.n }) + "</p>" + d.claims.map((c, i) => '<article class="xc lv-' + c.lv + '" style="--i:' + i + '"><header><h3>' + PR.md(c.c) + '</h3><div class="gg" title="' + LV[c.lv][0] + '"><i style="--g:' + LV[c.lv][1] + '%"></i><span>' + t("全新") + "</span><span>" + t("有人做過") + "</span></div></header><p>" + PR.md(c.why) + "</p>" + c.near.map((x) => PR.workRow(d.works[x.id], '<p class="sd">' + (x.same ? '<span class="sm">' + PR.icon("check", "sm") + esc(x.same) + "</span>" : "") + (x.diff ? '<span class="df">' + PR.icon("swap", "sm") + esc(x.diff) + "</span>" : "") + "</p>")).join("") + "</article>").join("") +
      (d.line.length ? '<div class="xl-h">' + t("這個點子一路怎麼長出來的") + '</div><div class="xl-n">' + d.line.map((x, i) => { const w = d.works[x.id]; return '<button type="button" data-w="' + x.id + '" style="--i:' + i + '"><em>' + (w.y || "?") + "</em><i></i><b>" + esc(w.t) + "</b><span>" + esc(x.w) + "</span></button>"; }).join("") + (S.idea ? "" : '<div class="me"><em></em><i></i><b>' + esc(S.title) + "</b></div>") + "</div>" : "") + "</section>";
  }

  /* ---------- 點子檢查 ---------- */
  PR.openIdea = async function (text) {
    if (el) return; S = { idea: true, title: t("點子檢查"), tab: "new", d: {}, run: {}, works: {} }; shell("");
    pane().innerHTML = '<section class="xi-n"><div class="xi-p"><textarea placeholder="' + t("想做什麼、打算怎麼做？寫兩三句就好") + '" maxlength="3000">' + esc(text || "") + '</textarea><footer><span></span><button type="button" class="btn accent" data-xr="idea">' + PR.icon("search", "sm") + t("有沒有人做過？") + '</button></footer></div><div class="xi-l"></div></section>';
    const ta = pane().querySelector("textarea"); ta.focus();
    try { const [d] = await Promise.all([PR.api("/api/ideas"), PR.mathReady ? PR.mathReady() : 0]); if (!el || !S.idea) return; S.ideas = d.items; const l = pane().querySelector(".xi-l"); if (l) l.innerHTML = d.items.map((x) => '<div class="xi-i" data-xi="' + x.id + '" role="button" tabindex="0"><b>' + esc(x.text.slice(0, 90)) + "</b><span>" + (x.got.claims || []).map((c) => '<i class="lv-' + c.lv + '" title="' + LV[c.lv][0] + '"></i>').join("") + esc(PR.relTime(x.at)) + '</span><button type="button" data-xid="' + x.id + '" title="' + t("删除") + '">' + PR.icon("trash", "sm") + "</button></div>").join(""); } catch (e) { /* 沒有以前的 */ }
  };
  function idea() {
    const text = pane().querySelector("textarea").value.trim(), c = new AbortController(), mine = S; if (text.length < 8) return PR.toast(t("再多寫幾個字：想做什麼、打算怎麼做"));
    S.run.new = c; S.text = text; waiting("new");
    PR.aiJob("/api/ideas", { text }, { signal: c.signal, on: (ev) => { if (S !== mine) return; if (ev.claims) c.claims = ev.claims; if (ev.q) c.q = ev.q; if (ev.step) c.ev = ev; waiting("new"); } }).then((d) => { if (S !== mine) return; S.title = t("這個點子"); fresh_(d.got); }).catch((e) => { if (S !== mine || e.name === "AbortError") return; PR.toast(esc(e.message)); close(); PR.openIdea(text); });
  }

  /* ---------- 論文的小動作（三個畫面共用） ---------- */
  const link = (n) => (n.arxiv ? "https://arxiv.org/pdf/" + n.arxiv : n.pdf || "https://doi.org/" + n.doi);
  PR.workAct = async function (k, n, b, done) {
    if (k === "web") return window.open(link(n), "_blank", "noopener");
    if (k === "open") { close(); PR.navigate ? PR.navigate("/read/" + n.lib) : (location.href = "/read/" + n.lib); return; }
    b.disabled = true; b.innerHTML = '<i class="orb busy"></i>';
    try { const r = await PR.api("/api/import-url", { method: "POST", body: { ref: n.arxiv || n.doi || n.pdf, translate: false } }); n.lib = r.id; PR.toast(t("已加入文獻庫")); if (done) done(); if (PR.lib && PR.lib.load) PR.lib.load(); else if (PR.docsChanged) PR.docsChanged(); } catch (e) { b.disabled = false; b.innerHTML = PR.icon("plus", "sm"); PR.toast(esc(e.message)); }
  };
  const jump = (p) => { const d = S.doc; close(); if (PR.pid === d) { if (PR.rememberPdfSpot) PR.rememberPdfSpot(); PR.goToPage(p); } else if (PR.navigate) PR.navigate("/read/" + d + "#page=" + p); else location.href = "/read/" + d + "#page=" + p; };

  document.addEventListener("click", async (e) => {
    if (!el || !e.target.closest || !el.contains(e.target)) return;
    const q = (s) => e.target.closest(s), a = q("[data-xr]"), tb = q("[data-xt]"), p = q("[data-xp]"), w = q("[data-xw]"), k = q("[data-wk]"), n = q("[data-w]"), del = q("[data-xid]"), old = q("[data-xi]");
    if (a) { const v = a.dataset.xr; if (v === "x") close(); else if (v === "redo") { delete S.d[S.tab]; run(S.tab, true); a.hidden = true; } else if (v === "again") run(S.tab); else if (v === "idea") idea(); }
    else if (tb) { if (tb.dataset.xt !== S.tab) go(tb.dataset.xt); } else if (p) jump(+p.dataset.xp); else if (w) way(w.dataset.xw);
    else if (k) { const x = S.works[k.closest("[data-w]").dataset.w]; PR.workAct(k.dataset.wk, x, k, () => { const h = k.closest(".wk"); if (h) { const c = document.createElement("div"); c.innerHTML = PR.workRow(x); h.querySelector(".wk-a").replaceWith(c.querySelector(".wk-a")); } }); }
    else if (del) { e.stopPropagation(); PR.api("/api/ideas", { method: "POST", body: { op: "delete", id: del.dataset.xid } }).catch(() => {}); del.closest(".xi-i").remove(); }
    else if (old) { const x = S.ideas.find((y) => y.id === old.dataset.xi); S.text = x.text; fresh_(x.got); }
    else if (n && S.tab === "new") { const x = S.works[n.dataset.w], h = n.querySelector(".ab"); if (h) h.remove(); else if (x && x.abs && n.classList.contains("wk")) n.querySelector("div").insertAdjacentHTML("beforeend", '<p class="ab" lang="en">' + esc(x.abs) + "</p>"); }
  });
  document.addEventListener("keydown", (e) => {
    if (!el) return; const ta = e.target.matches && e.target.matches("textarea, input");
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); if (ta && e.target.value) e.target.blur(); else close(); return; }
    if (ta) { if (S.idea && (e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); idea(); } e.stopPropagation(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return; e.stopImmediatePropagation();
    const i = TABS.findIndex((x) => x[0] === S.tab); if (S.idea) return;
    if (/^[1-4]$/.test(e.key)) go(TABS[+e.key - 1][0]); else if (e.key === "ArrowRight" && TABS[i + 1]) go(TABS[i + 1][0]); else if (e.key === "ArrowLeft" && i > 0) go(TABS[i - 1][0]); else if (e.key === " " && S.tab === "see" && S.d.see) { e.preventDefault(); way(S.way === "old" ? "now" : "old"); }
  }, true);
})(window.PR);
