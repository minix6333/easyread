/* 講稿：把這一篇改寫成報給教授和同學聽的講法。工具盤的「講稿」，或按 `；第一次用到才載（talk-open.js）。
   三個畫面：講稿、模擬提問（talk-quiz.js）、計時練習（talk-drill.js）。
   講稿：左邊是時間軸，每一段的高度就是它的時間，拖著可以換順序；中間直接打字改；滑到一句，旁邊的工具滑過來（朗讀、改寫、討論、插入、刪除）；
   右邊：討論、常用說法、發音、論文頁面、校對結果（talk-side.js）。英文稿每一句底下是中文，可以藏起來；停頓和重讀也可以打開來看。
   關掉的時候如果還在寫，就在後面繼續寫，好了會說。存檔：改完半秒自己存（talk.py 的 save，別的視窗、另一台改過就一句一句合併）。
   PR.tlk：給另外幾支用的（S 現在的狀態、改講稿、朗讀、加字卡…）。純函式在 talk-core.js。 */
(function (PR) {
  "use strict";
  const t = PR.t, esc = PR.esc, ic = (n) => PR.icon(n, "sm"), url = "/api/p/" + PR.pid + "/talk", KEY = "foli-talk", still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pref = () => PR.ls.get(KEY, null) || {}, keep = (o) => PR.ls.set(KEY, Object.assign(pref(), o));
  const server = () => PR.store.mode === "server";
  let el = null, S = null, synthQ = null;
  const q = (s) => el && el.querySelector(s), qa = (s) => (el ? Array.from(el.querySelectorAll(s)) : []);
  const cur = () => S && S.cur, en = () => !!(cur() && cur().lang === "en"), model = () => (PR.chatModel ? PR.chatModel.id() : "");
  const KINDS = () => [["", t("自動判斷")], ["method", t("方法")], ["study", t("實證分析")], ["theory", t("理論")], ["data", t("資料集")], ["survey", t("綜述")], ["system", t("系統")]];
  /* 還沒寫之前先看得到時間怎麼分：每一種論文的段落和比例（和 talk_prompts.py 的 OUTLINES 一樣） */
  const PLAN = () => ({
    method: [[t("主要結果"), 5], [t("現有方法的瓶頸"), 15], [t("核心想法"), 10], [t("整體流程與新的部分"), 30], [t("實驗驗證"), 25], [t("個人判斷"), 10], [t("總結與討論"), 5]],
    study: [[t("研究問題"), 15], [t("結論"), 5], [t("測試方式"), 20], [t("關鍵發現"), 35], [t("其他解釋"), 15], [t("後續做法"), 10]],
    theory: [[t("問題與小例子"), 20], [t("已知的結果"), 10], [t("定理內容"), 20], [t("證明主幹"), 25], [t("關鍵引理"), 10], [t("假設與討論"), 15]],
    data: [[t("現有評測的缺口"), 15], [t("資料範例"), 10], [t("收集與標註"), 25], [t("評測的能力"), 15], [t("模型表現"), 20], [t("漏洞"), 10], [t("採用與否"), 5]],
    survey: [[t("領域與背景"), 10], [t("分類方式"), 20], [t("各類代表作"), 35], [t("橫向比較"), 15], [t("待解問題"), 10], [t("個人判斷"), 10]],
    system: [[t("瓶頸"), 15], [t("目標與限制"), 10], [t("整體運作"), 20], [t("關鍵決定"), 25], [t("效能評估"), 20], [t("實際採用"), 10]],
  });
  const name = (x) => (x.lang === "en" ? "English" : t("中文")) + " · " + t("{n} 分鐘", { n: x.min });

  /* ---------- 開、關 ---------- */
  PR.talkIsOpen = () => !!(el && el.classList.contains("on"));
  async function open(o) {
    if (!server()) return;
    if (el) { el.hidden = false; document.body.classList.add("talk-on"); requestAnimationFrame(() => el && el.classList.add("on")); return; }
    const p = pref();
    S = { list: null, cur: null, mode: "script", side: p.side == null ? "chat" : p.side, zh: p.zh !== false, marks: !!p.marks, at: "", hist: [], redo: [], edit: null, jobs: {}, warn: {}, making: null };
    el = PR.el("div", { id: "talk", class: "tlk", role: "dialog", "aria-modal": "true", "aria-label": t("講稿") },
      '<header class="tlk-h"><div class="tlk-hl"></div><nav class="tlk-nav"><i></i>' + [["script", "talk", t("講稿")], ["quiz", "l-graduation-cap", t("模擬提問")], ["drill", "timer", t("計時練習")]].map(([k, i, l]) => '<button type="button" data-tm="' + k + '" title="' + l + '" aria-label="' + l + '">' + PR.icon(i) + "</button>").join("") + '</nav><div class="tlk-hr"></div></header><div class="tlk-b"></div>');
    document.body.append(el); document.body.classList.add("talk-on");
    requestAnimationFrame(() => el && el.classList.add("on"));
    const mine = S;
    try { const [d] = await Promise.all([PR.api(url), PR.chatModel ? PR.chatModel.load() : 0]); if (S !== mine) return; S.list = d.talks || []; revive(); } catch (e) { if (S !== mine) return; S.list = []; PR.toast(esc(e.message)); }
    const last = (pref().last || {})[PR.pid];
    use(S.list.find((x) => x.id === last) || S.list[S.list.length - 1] || null);
    if (o && o.mode && S.cur) mode(o.mode);
  }
  PR.openTalkPage = open;
  function close() {
    if (!el) return;
    stopSay(); leave(); flush();
    if (PR.tlk.drill && S.mode === "drill") PR.tlk.drill.stop();
    const e = el, busy = Object.keys(S.jobs).length > 0;
    document.body.classList.remove("talk-on"); e.classList.remove("on");
    if (busy) setTimeout(() => { if (!e.classList.contains("on")) e.hidden = true; }, still() ? 0 : 240);  // 還在寫：藏起來就好，寫完會說
    else { el = null; S = null; setTimeout(() => e.remove(), still() ? 0 : 240); }
  }
  PR.closeTalk = close;
  function use(x) {
    if (x) snap(x);
    S.cur = x; S.at = ""; S.hist = []; S.redo = []; S.warn = {}; S.setup = !x; S.fixAt = "";
    if (x) { const p = pref(); keep({ last: Object.assign({}, p.last, { [PR.pid]: x.id }) }); }
    if (!x && S.mode !== "script") S.mode = "script";
    draw();
  }
  function mode(m) {
    if (!S || S.mode === m || (m !== "script" && !cur())) return;
    leave(); stopSay(); if (S.mode === "drill" && PR.tlk.drill) PR.tlk.drill.stop();
    S.mode = m; draw();
  }

  /* ---------- 改講稿：先記一筆可以復原的，改完存 ---------- */
  function note() { S.hist.push(JSON.stringify(cur().parts)); if (S.hist.length > 80) S.hist.shift(); S.redo = []; }
  function step(from, to) { if (!from.length || !cur()) return; leave(); to.push(JSON.stringify(cur().parts)); cur().parts = JSON.parse(from.pop()); changed(); script(); }
  let saveT = 0, saving = null;
  const DRAFT = "foli-talk-draft", snap = (x) => { if (!x._base) x._base = JSON.stringify(x.parts); return x; };  // _base：伺服器上那一份的內容，合併時當底
  function changed() {
    const x = snap(cur()); x.parts.forEach((p) => { p.sec = PR.talkPartSec(p, en()); });
    S.dirty = x.id; PR.ls.set(DRAFT, { doc: PR.pid, id: x.id, base: x._base, parts: x.parts });  // 還沒存進去之前先留一份：剛好關掉、沒存成，下次打開接回來
    clearTimeout(saveT); saveT = setTimeout(flush, 600); rail(); head();
  }
  async function flush(tries) {
    clearTimeout(saveT); if (saving) await saving;
    const mine = S, x = mine && mine.dirty && (mine.cur && mine.cur.id === mine.dirty ? mine.cur : (mine.list || []).find((y) => y.id === mine.dirty)); if (!x) return;
    mine.dirty = ""; const sent = JSON.stringify(x.parts); let again = false;
    saving = PR.api(url, { method: "POST", body: { op: "save", id: x.id, base: x.updated, talk: { parts: x.parts, one: x.one, ex: x.ex, words: x.words, fixes: (x.fixes || []).map((f) => f.id) } } }).then((r) => {
      if (r.conflict) { const t0 = r.talk; x.parts = PR.talkMerge(JSON.parse(x._base || sent), x.parts, t0.parts); x._base = JSON.stringify(t0.parts); Object.assign(x, { updated: t0.updated, fixes: t0.fixes, checked: t0.checked, chat: t0.chat, quiz: t0.quiz }); mine.dirty = x.id; again = true; if (S === mine && cur() === x && S.mode === "script") { if (S.edit) S.stale = true; else script(); } return; }
      x.updated = r.talk.updated; x._base = sent; const d = PR.ls.get(DRAFT, null); if (d && d.id === x.id && !mine.dirty) PR.ls.del ? PR.ls.del(DRAFT) : PR.ls.set(DRAFT, null);
    }, (e) => { mine.dirty = x.id; PR.toast(t("無法儲存：{msg}", { msg: esc(e.message) })); }).finally(() => { saving = null; });
    await saving; if (again && (tries || 0) < 3) return flush((tries || 0) + 1);  // 合併好的再存一次
  }
  function revive() {  // 上次沒存進去的：和伺服器上的合起來
    const d = PR.ls.get(DRAFT, null); if (!d || d.doc !== PR.pid) return; const x = S.list.find((y) => y.id === d.id); PR.ls.set(DRAFT, null); if (!x) return;
    snap(x); try { const m = PR.talkMerge(JSON.parse(d.base), d.parts, x.parts); if (JSON.stringify(m) !== x._base) { x.parts = m; S.dirty = x.id; setTimeout(flush, 400); } } catch (e) { /* 草稿壞了：用伺服器上的 */ }
  }
  const find = (id) => { const p = PR.talkFind(cur().parts, id); return p ? cur().parts[p[0]].lines[p[1]] : null; };
  const partOf = (id) => { const p = PR.talkFind(cur().parts, id); return p ? cur().parts[p[0]] : cur().parts.find((x) => x.id === id) || null; };
  /* 討論、改寫、常用說法都從這裡進來：改、重畫、那幾句亮一下 */
  function apply(op, quiet) {
    const parts = cur().parts; note();
    const r = PR.talkApply(parts, op);
    if (!r) { S.hist.pop(); PR.toast(t("原本的句子已不在講稿中")); return null; }
    changed(); if (S.mode !== "script") { S.mode = "script"; draw(); } else script();
    if (r.ids.length) { S.at = r.ids[0]; if (!quiet) shine(r.ids); }
    return r;
  }
  function shine(ids) {
    const ls = ids.map((id) => q('[data-l="' + id + '"]')).filter(Boolean);
    if (!ls.length) return;
    const doc = q(".tlk-doc"), r = ls[0].getBoundingClientRect(), d = doc.getBoundingClientRect();
    if (r.top < d.top + 60 || r.bottom > d.bottom - 80) ls[0].scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" });
    ls.forEach((l, i) => { l.classList.add("new"); l.style.setProperty("--i", i); setTimeout(() => l.classList.remove("new"), 1700 + i * 90); });
  }

  /* ---------- 畫 ---------- */
  function draw() {
    if (!el) return;
    const b = q('[data-tm="' + S.mode + '"]'), k = q(".tlk-nav > i");
    qa("[data-tm]").forEach((x) => { x.classList.toggle("on", x === b); x.disabled = !cur() && x.dataset.tm !== "script"; });
    k.style.transform = "translateX(" + b.offsetLeft + "px)"; k.style.width = b.offsetWidth + "px";
    el.dataset.mode = S.mode; el.classList.toggle("tlk-en", en());
    head();
    const box = q(".tlk-b");
    if (!S.list) { box.innerHTML = '<div class="tlk-wait"><i class="orb busy"></i></div>'; return; }
    if (S.mode === "quiz") return PR.tlk.quiz.draw(box);
    if (S.mode === "drill") return PR.tlk.drill.draw(box);
    if (S.setup && !S.making) return setup(box);
    box.innerHTML = '<aside class="tlk-rail" aria-label="' + t("時間分配") + '"></aside><main class="tlk-doc"><div class="tlk-in"></div></main><aside class="tlk-side"></aside>';
    rail(); script(); side();
    q(".tlk-doc").addEventListener("scroll", PR.throttle(spy, 80), { passive: true }); spy();
  }
  function head() {
    const x = cur(), m = S.making, on = (v) => (v ? ' class="on"' : ""), b = (k, icon, title, now, extra) => '<button type="button" data-ta="' + k + '" title="' + esc(title) + '" aria-label="' + esc(title) + '"' + on(now) + ">" + PR.icon(icon) + (extra || "") + "</button>";
    q(".tlk-hl").innerHTML = m ? '<span class="tlk-now"><i class="orb busy"></i>' + esc(m.step === "read" ? t("閱讀論文") : t("撰寫中")) + (m.model ? "<em>" + esc(m.model) + "</em>" : "") + "</span>"
      : (S.list && S.list.length ? '<button type="button" class="tlk-pick" data-ta="pick" title="' + t("切換講稿") + '"><b>' + (x ? esc(name(x)) : t("新增講稿")) + "</b>" + ic("chevron") + "</button>" : '<b class="tlk-ttl">' + esc(PR.titles((PR.state.paper || {}).meta || {}).main) + "</b>") + (x && S.jobs.check ? '<span class="tlk-now"><i class="orb busy"></i>' + t("校對中") + "</span>" : "");
    const n = x && x.fixes ? x.fixes.length : 0;
    q(".tlk-hr").innerHTML = (m ? b("stop", "stop", t("停止")) : x && S.mode === "script" ? (en() ? b("zh", "l-languages", t("中文翻譯"), S.zh) + b("marks", "waves", t("停頓與重讀標記"), S.marks) : "") + b("say", synthQ ? "stop" : "speak", synthQ ? t("停止朗讀") : t("朗讀"), !!synthQ) + b("check", "check2", t("校對"), S.side === "fix", n ? "<em>" + n + "</em>" : "") + b("more", "more", t("更多")) : "") +
      (x && !m && S.mode === "script" ? b("side", "sidebar", t("側邊欄"), !!S.side) : "") + '<button type="button" class="x" data-ta="x" title="' + t("關閉（Esc）") + '" aria-label="' + t("關閉（Esc）") + '">' + PR.icon("x") + "</button>";
  }

  /* 時間軸：高度＝時間；捲到哪一段那一段就亮，裡面的水位是讀到這一段的哪裡 */
  function rail() {
    const r = q(".tlk-rail"); if (!r) return;
    const parts = S.making ? S.making.parts : cur().parts, sum = parts.reduce((a, p) => a + p.sec, 0), min = S.making ? S.making.min : cur().min;
    r.innerHTML = '<div class="tlk-rs">' + parts.map((p, i) => '<button type="button" class="tlk-r' + (p.id === S.part ? " on" : "") + '" data-r="' + p.id + '" style="--s:' + p.sec + ";--i:" + i + '" title="' + esc(p.ask || p.t) + '"><u></u><em>' + PR.talkTime(p.sec) + "</em><b>" + esc(en() && S.zh && p.z ? p.z : p.t) + "</b>" + (p.cut ? '<s title="' + t("時間不足時可省略") + '">' + ic("cut") + "</s>" : "") + "</button>").join("") + '</div><footer class="' + (sum > min * 60 + 30 ? "over" : "") + '"><b>' + PR.talkTime(sum) + "</b> / " + PR.talkTime(min * 60) + "</footer>";
  }
  function spy() {
    const doc = q(".tlk-doc"); if (!doc) return;
    const top = doc.getBoundingClientRect().top + 150; let now = null;
    qa(".tlk-p").forEach((p) => { if (p.getBoundingClientRect().top <= top) now = p; });
    now = now || q(".tlk-p"); if (!now) return;
    const r = now.getBoundingClientRect(), f = Math.max(0, Math.min(1, (top - r.top) / Math.max(1, r.height)));
    if (S.part !== now.dataset.p) { S.part = now.dataset.p; if (S.side === "page" && PR.tlk.side) PR.tlk.side.part(S.part); }
    qa(".tlk-r").forEach((x) => { const on = x.dataset.r === S.part; x.classList.toggle("on", on); if (on) x.style.setProperty("--f", f.toFixed(3)); });
  }

  /* 一句。編輯中看到的是原本的字；平常數學、重讀要畫出來 */
  const show = (x) => (en() ? (S.marks ? PR.talkMarks(x.t) : esc(PR.talkPlain(x.t))) : /\$/.test(x.t) && PR.md ? PR.md(x.t, { cite: false, xref: false }) : esc(x.t));
  const edit = (f) => (S.making ? "" : ' contenteditable="plaintext-only" spellcheck="false" data-f="' + f + '"');
  function lineHtml(x) {
    const w = S.warn[x.id], L = { authors: ["l-quote", t("作者的說法")], me: ["l-user", t("個人觀點")] }[x.src];
    return '<div class="tlk-l' + (x.id === S.at ? " at" : "") + '" data-l="' + x.id + '"><span class="tlk-g">' + (L ? '<i title="' + L[1] + '">' + ic(L[0]) + "</i>" : "") + '</span><div class="tlk-x"><p class="tlk-t"' + edit("t") + (en() ? ' lang="en"' : "") + ">" + show(x) + "</p>" +
      (en() ? '<p class="tlk-z"' + edit("z") + ' data-ph="' + t("中文翻譯") + '">' + esc(x.z || "") + "</p>" : "") + (w && w.length ? warnHtml(w) : "") + "</div><span class=\"tlk-e\">" + (x.tip ? '<button type="button" data-tip="' + esc(x.tip) + '" title="' + esc(x.tip) + '">' + ic("l-lightbulb") + "</button>" : "") + (x.page ? '<button type="button" class="pg" data-tp="' + x.page + '" title="' + t("查看第 {n} 頁", { n: x.page }) + '">p.' + x.page + "</button>" : "") + "</span></div>";
  }
  const warnHtml = (w) => '<div class="tlk-w">' + w.map((x, i) => '<p><i></i><span>' + (x.to ? "<s>" + esc(x.was) + "</s><b>" + esc(x.to) + "</b>" : "") + "<em>" + esc(x.why === "long" ? t("這一句有 {n} 個字，建議拆成兩句", { n: x.n }) : t(x.why)) + "</em></span>" + (x.to ? '<button type="button" data-tw="' + i + '" title="' + t("套用") + '">' + ic("check2") + "</button>" : "") + '<button type="button" data-twx="' + i + '" title="' + t("忽略") + '">' + ic("x") + "</button></p>").join("") + "</div>";
  /* 圖：第一次提到它的那一句旁邊，一路跟到下一張圖 */
  const spans = (p) => {  // 每張圖從第幾列到第幾列（結尾要寫實際的列數：列是自動長出來的，寫 -1 會算錯）
    const out = [];
    p.lines.forEach((x, i) => { if (x.fig && !(out.length && out[out.length - 1].key === x.fig.p + x.fig.r.join())) out.push({ key: x.fig.p + x.fig.r.join(), f: x.fig, at: i + 1 }); });
    return out.map((o, i) => Object.assign(o, { row: o.at + " / " + (out[i + 1] ? out[i + 1].at : p.lines.length + 1) }));
  };
  function figs(p) {
    return spans(p).map((o) => '<figure class="tlk-f" data-tp="' + o.f.p + '" data-rect="' + o.f.r.join() + '" style="grid-row:' + o.row + '">' + figImg(o.f, 700) + "<figcaption>" + esc(o.f.l || "p." + o.f.p) + "</figcaption></figure>").join("");
  }
  function figImg(f, w) {
    const m = (((PR.state.paper || {}).meta || {}).pages || [])[f.p - 1] || { w: 612, h: 792 }, [a, b, c, d] = f.r;
    return '<img alt="" decoding="async" loading="lazy" draggable="false" src="' + esc(PR.pageImg(f.p, w > 900 ? 1600 : 1000)) + '" style="object-view-box:inset(' + (b * 100).toFixed(2) + "% " + ((1 - c) * 100).toFixed(2) + "% " + ((1 - d) * 100).toFixed(2) + "% " + (a * 100).toFixed(2) + "%);aspect-ratio:" + (((c - a) * m.w) / ((d - b) * m.h)).toFixed(4) + '">';
  }
  function partHtml(p, i) {
    return '<section class="tlk-p" data-p="' + p.id + '"><header><b class="n">' + (i + 1) + '</b><div><h2' + edit("pt") + (en() ? ' lang="en"' : "") + ">" + esc(p.t) + "</h2>" + (en() ? '<h3' + edit("pz") + ">" + esc(p.z || "") + "</h3>" : "") + (p.ask ? '<p class="tlk-ask">' + ic("l-user") + esc(p.ask) + "</p>" : "") + '</div><span class="tlk-pt">' + PR.talkTime(p.sec) + "</span></header>" +
      '<div class="tlk-ls' + (p.lines.some((x) => x.fig) ? " two" : "") + '">' + p.lines.map(lineHtml).join("") + figs(p) + "</div>" + nextHtml(p) + "</section>";
  }
  const nextHtml = (p) => (p.next ? '<div class="tlk-n" data-l="' + p.id + ':next">' + ic("down") + '<div class="tlk-x"><p class="tlk-t"' + edit("nt") + (en() ? ' lang="en"' : "") + ">" + show(p.next) + "</p>" + (en() ? '<p class="tlk-z"' + edit("nz") + ">" + esc(p.next.z || "") + "</p>" : "") + "</div></div>" : "");
  const topHtml = (x) => '<header class="tlk-top"><h1>' + esc(x.one || "") + "</h1>" + (x.ex ? '<p title="' + t("貫穿全篇的例子") + '">' + ic("target") + esc(x.ex) + "</p>" : "") + "</header>";
  function script() {
    const box = q(".tlk-in"); if (!box) return;
    const doc = q(".tlk-doc"), y = doc.scrollTop, x = S.making || cur();
    el.classList.toggle("nozh", !S.zh); el.classList.toggle("marks", S.marks);
    box.innerHTML = topHtml(x) + x.parts.map(partHtml).join("") + (S.making ? '<div class="tlk-more"><i class="orb busy"></i></div>' : x.partial ? '<p class="tlk-part">' + t("產生過程中斷，以上為已完成的部分") + "</p>" : "");
    doc.scrollTop = y; tools(null); spy();
  }

  /* ---------- 滑到一句：工具列滑過去 ---------- */
  let bar = null, barAt = "";
  function tools(l) {
    if (!l || S.making || S.marks) { if (bar) bar.classList.remove("on"); barAt = ""; return; }
    const box = q(".tlk-in");
    if (!bar || !bar.isConnected) {
      const b = (k, icon, title) => '<button type="button" data-tl="' + k + '" title="' + title + '" aria-label="' + title + '">' + ic(icon) + "</button>";
      bar = PR.el("div", { class: "tlk-tools", role: "toolbar" }, b("say", "speak", t("朗讀")) + b("wand", "wand", t("改寫")) + b("ask", "chats", t("討論這一句")) + b("add", "plus", t("插入一句")) + b("del", "trash", t("刪除")));
      box.append(bar);
    }
    const id = l.dataset.l; if (id === barAt) return;
    const jump = !barAt, r = l.getBoundingClientRect(), b = box.getBoundingClientRect();
    barAt = id; bar.dataset.for = id; bar.classList.toggle("tn", /:next$/.test(id));
    if (jump) bar.style.transition = "none";
    bar.style.transform = "translateY(" + (r.top - b.top - 24).toFixed(0) + "px)";
    if (jump) { bar.offsetWidth; bar.style.transition = ""; }
    bar.classList.add("on");
  }

  /* ---------- 直接打字改 ---------- */
  const raw = (n) => n.innerText.replace(/\u00a0/g, " ").replace(/\s*\n\s*/g, " ").trim();
  function enter(n) {  // 游標進到一句：有公式、重讀的先換成原本的字
    const l = n.closest("[data-l]"), f = n.dataset.f; S.edit = { n, f, id: l ? l.dataset.l : n.closest("[data-p]").dataset.p, was: raw(n) };
    if (l) { qa(".tlk-l.at").forEach((x) => x.classList.remove("at")); l.classList.add("at"); if (!/:/.test(l.dataset.l)) S.at = l.dataset.l; if (PR.tlk.side) PR.tlk.side.here(); }
    if (f === "t" && !en()) { const x = find(S.edit.id); if (x && /\$/.test(x.t)) { n.textContent = x.t; S.edit.was = x.t.trim(); } }
  }
  function leave() {
    const e = S && S.edit; if (!e || !e.n.isConnected) { if (S) S.edit = null; return; }
    S.edit = null;
    const v = raw(e.n), p = partOf(String(e.id).split(":")[0]), stale = S.stale; S.stale = false; if (stale) setTimeout(() => { if (S && !S.edit && S.mode === "script") script(); }, 0);
    if (p && !v && e.f === "t" && !/:/.test(e.id) && v === e.was) { const x = find(e.id); if (x) { p.lines.splice(p.lines.indexOf(x), 1); changed(); script(); } return; }
    if (!p || v === e.was) { if (e.f === "t" && !en() && /\$/.test(v)) { const x = find(e.id); if (x) e.n.innerHTML = show(x); } return; }
    note();
    if (e.f === "pt") p.t = v || p.t; else if (e.f === "pz") p.z = v; else if (e.f === "nt") { if (v) p.next.t = v; else delete p.next; } else if (e.f === "nz") p.next.z = v;
    else {
      const x = find(e.id); if (!x) return;
      if (e.f === "z") x.z = v;
      else if (!v) { p.lines.splice(p.lines.indexOf(x), 1); changed(); script(); return; }
      else { x.t = v; if (en()) { S.warn[x.id] = PR.talkLint(v); later(x.id); } }
    }
    changed();
    const l = q('[data-l="' + e.id + '"]'), x = !/:/.test(e.id) && find(e.id);
    if (l && x) { const h = document.createElement("div"); h.innerHTML = lineHtml(x); const at = document.activeElement; if (!l.contains(at)) l.replaceWith(h.firstElementChild); }  // 游標已經移到同一句的中文：先別換掉
  }
  /* 英文自己改過的句子：停下來一會兒就請 AI 看一遍，有問題才在那一句底下說 */
  let laterT = 0; const waiting = new Set();
  function later(id) { waiting.add(id); clearTimeout(laterT); laterT = setTimeout(review, 2600); }
  async function review() {
    if (!S || !waiting.size || !cur() || S.jobs.check) return waiting.clear();
    const ids = Array.from(waiting).filter((id) => find(id)); waiting.clear(); if (!ids.length) return;
    await flush(); if (!S || !cur()) return; const mine = S, x = cur();
    try {
      const d = await PR.aiJob(url + "/check", { id: x.id, only: ids, model: model(), same: true }, {});
      if (S !== mine || cur() !== x) return;
      for (const f of d.fixes || []) { const l = find(f.id); if (!l || PR.talkPlain(l.t) !== PR.talkPlain(f.was)) continue; S.warn[f.id] = [{ was: PR.talkPlain(f.was), to: PR.talkPlain(f.t), z: f.z, why: f.why, ai: true }]; const n = q('[data-l="' + f.id + '"]'); if (n && !n.contains(document.activeElement)) { const h = document.createElement("div"); h.innerHTML = lineHtml(l); n.replaceWith(h.firstElementChild); } }
    } catch (e) { /* 順手看一遍而已：沒看成不用說 */ }
  }
  function fix(id, i, ok) {
    const w = S.warn[id], x = find(id); if (!w || !x) return;
    const f = w[i];
    if (ok) { note(); const s = PR.talkPlain(x.t), at = s.indexOf(f.was); if (f.ai) { x.t = f.to; if (f.z) x.z = f.z; } else if (at >= 0) x.t = (s.slice(0, at) + f.to + s.slice(at + f.was.length)).replace(/\s{2,}/g, " "); changed(); S.warn[id] = f.ai ? [] : PR.talkLint(x.t); } else w.splice(i, 1);
    const l = q('[data-l="' + id + '"]'), h = document.createElement("div"); h.innerHTML = lineHtml(x); if (l) l.replaceWith(h.firstElementChild);
    if (ok) shine([id]);
  }
  function add(id, text, z) {  // 在這一句後面加一句：給字就是現成的說法，沒給就是空的等著打
    const p = id ? partOf(id) : cur().parts.find((x) => x.id === S.part) || cur().parts[0], at = PR.talkFind(cur().parts, id), x = Object.assign({ id: PR.talkId("l"), t: text || "", src: "paper" }, en() ? { z: z || "" } : {});
    note(); p.lines.splice(at ? at[1] + 1 : p.lines.length, 0, x); S.at = x.id;
    if (text) { changed(); script(); shine([x.id]); } else { script(); const n = q('[data-l="' + x.id + '"] .tlk-t'); if (n) n.focus(); }
    return x.id;
  }
  function remove(id) {
    const p = partOf(id); if (!p) return;
    if (/:next$/.test(id)) { note(); delete p.next; changed(); script(); return; }
    const l = q('[data-l="' + id + '"]'), done = () => { const at = PR.talkFind(cur().parts, id); if (!at) return; note(); cur().parts[at[0]].lines.splice(at[1], 1); changed(); script(); };
    if (!l || still()) return done();
    tools(null);  // 從頭擦掉，空出來的地方合起來
    const h = l.offsetHeight; l.style.overflow = "hidden";
    l.querySelector(".tlk-x").animate([{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(0 0 0 100%)" }], { duration: 230, easing: "ease-in", fill: "forwards" });
    l.animate([{ height: h + "px", marginBottom: getComputedStyle(l).marginBottom }, { height: "0px", marginBottom: "0px", paddingTop: 0, paddingBottom: 0 }], { duration: 240, delay: 170, easing: "cubic-bezier(.3,.7,.3,1)", fill: "forwards" }).finished.then(done, done);
  }

  /* ---------- 改寫 ---------- */
  function wand(at, ids) {
    const H = [["plain", "l-smile", t("更白話")], ["short", "shrink", t("縮短")], ["example", "l-lightbulb", t("加入例子")], ["why", "qmark", t("補充原因")], ["figure", "l-image", t("改成看圖說明")], ["link", "l-link", t("銜接前一段")]].concat(en() ? [["simple", "caseaa", t("簡化英文")]] : [], [["again", "shuffle", t("換一種說法")]]);
    PR.menu(at, H.map(([k, icon, label]) => ({ label, icon, fn: () => rewrite(ids, k) })).concat(["-", { label: t("自訂修改…"), icon: "pen", fn: async () => { const v = await PR.promptText({ title: t("自訂修改"), value: "", ok: t("修改"), placeholder: t("例如：先說這一步的輸入"), max: 400, at }); if (v && v.trim()) rewrite(ids, "", v.trim()); } }]));
  }
  async function rewrite(ids, how, text) {
    if (S.jobs.edit) return PR.toast(t("正在修改中"));
    await flush();
    const mine = S, x = cur(), c = new AbortController(), ls = ids.map((id) => q('[data-l="' + id + '"]')).filter(Boolean); S.jobs.edit = c;
    ls.forEach((l) => l.classList.add("busy")); tools(null);
    try {
      const d = await PR.aiJob(url + "/edit", { id: x.id, lines: ids, how, text, model: model() }, { signal: c.signal });
      if (S !== mine || cur() !== x) return;
      delete S.jobs.edit;
      note(); ids.slice(1).forEach((id) => PR.talkApply(x.parts, { op: "delete", at: id, lines: [] }));
      const r = PR.talkApply(x.parts, { op: "replace", at: ids[0], lines: d.lines.map((l) => { const o = Object.assign({}, l); delete o.id; return o; }) });
      if (!r) { S.hist.pop(); return; }
      changed(); script(); shine(r.ids); PR.toast(t("已修改"), { label: t("復原"), fn: () => step(S.hist, S.redo) }, 4200);
    } catch (e) { if (e.name !== "AbortError") PR.toast(esc(e.message)); } finally { delete mine.jobs.edit; ls.forEach((l) => l.classList.remove("busy")); }
  }

  /* ---------- 產生 ---------- */
  function setup(box) {
    const p = Object.assign({ lang: "zh", min: 15, read: false, kind: "", extra: "" }, pref().set || {}), M = PR.chatModel && PR.chatModel.list ? PR.chatModel.list() : [];
    const seg = (k, rows, v) => '<div class="tlk-c" data-tc="' + k + '">' + rows.map(([id, l]) => '<button type="button" data-v="' + esc(String(id)) + '" class="' + (String(id) === String(v) ? "on" : "") + '">' + esc(l) + "</button>").join("") + "</div>";
    S.form = p;
    box.innerHTML = '<div class="tlk-new"><div class="tlk-plan" aria-hidden="true"></div><form class="tlk-form"><h1>' + t("新增講稿") + "</h1>" +
      '<label>' + t("語言") + "</label>" + seg("lang", [["zh", t("中文")], ["en", "English"]], p.lang) + "<label>" + t("時間") + "</label>" + seg("min", [5, 10, 15, 20, 30, 45].map((n) => [n, t("{n} 分鐘", { n })]), p.min) + "<label>" + t("聽眾") + "</label>" + seg("read", [["false", t("未讀過這篇")], ["true", t("已讀過這篇")]], p.read) + "<label>" + t("論文類型") + "</label>" + seg("kind", KINDS(), p.kind) +
      (M.length ? "<label>" + t("模型") + "</label>" + seg("model", M.filter((m) => m.ready !== false).slice(0, 7).map((m) => [m.id, m.label]), model()) : "") + "<label>" + t("補充要求") + '</label><textarea maxlength="600" rows="2" placeholder="' + esc(t("例如：著重消融實驗，實驗設定簡短帶過")) + '">' + esc(p.extra) + "</textarea>" +
      '<footer><button type="submit" class="btn accent">' + ic("talk") + t("產生講稿") + "</button></footer></form></div>";
    plan();
  }
  function plan() {
    const box = q(".tlk-plan"); if (!box) return;
    const rows = PLAN()[S.form.kind || "method"], sec = S.form.min * 60, was = Array.from(box.children);
    rows.forEach(([l, pc], i) => { let b = was[i]; if (!b) { b = PR.el("div", { class: "tlk-pb" }, "<em></em><b></b>"); b.style.setProperty("--i", i); box.append(b); } b.style.setProperty("--s", pc); b.firstChild.textContent = PR.talkTime(Math.round((sec * pc) / 500) * 5); b.lastChild.textContent = l; });
    was.slice(rows.length).forEach((b) => b.remove());
  }
  async function make(o) {
    if (S.jobs.make) return;
    const c = new AbortController(), mine = S, m = S.making = { parts: [], words: [], lang: o.lang, min: o.min, one: "", ex: "", step: "read", model: "" };
    S.jobs.make = c; S.setup = false; const old = S.cur; S.cur = m; S.part = ""; draw();
    try {
      const d = await PR.aiJob(url + "/make", Object.assign({ model: model() }, o), { signal: c.signal, on: (ev) => { if (S === mine) grow(m, ev); } });
      if (S !== mine) return;
      S.making = null; delete S.jobs.make; S.list.push(d); S.cur = null; use(d);
      if (!PR.talkIsOpen()) PR.toast(t("講稿已完成"), { label: t("開啟"), fn: () => open() }, 9000);
      check(true);
    } catch (e) {
      if (S !== mine) return;
      S.making = null; delete S.jobs.make; use(old && old.id ? old : S.list[S.list.length - 1] || null);
      if (e.name !== "AbortError") PR.toast(esc(e.message), null, 9000);
    }
  }
  /* 寫好一句就放上來：段落像一張紙落下來，字從左邊顯出來 */
  function grow(m, ev) {
    if (ev.step) { m.step = ev.step; if (ev.model) m.model = ev.model; head(); }
    if (ev.meta) { Object.assign(m, ev.meta); const h = q(".tlk-top"); if (h) h.outerHTML = topHtml(m); }
    const box = q(".tlk-in"), more = q(".tlk-more"), doc = q(".tlk-doc");
    const add_ = (html, to, cls) => { if (!box) return; const h = document.createElement("div"); h.innerHTML = html; const n = h.firstElementChild; n.classList.add(cls); to(n); return n; };
    if (ev.part) { m.parts.push(ev.part); add_(partHtml(ev.part, m.parts.length - 1), (n) => box.insertBefore(n, more), "fall"); rail(); }
    if (ev.line) {
      const p = m.parts.find((x) => x.id === ev.in); if (!p) return;
      p.lines.push(ev.line); const ls = q('[data-p="' + p.id + '"] .tlk-ls');
      if (ls) { const f = ls.querySelectorAll(".tlk-f").length, last = add_(lineHtml(ev.line), (n) => ls.append(n), "ink"); const all_ = spans(p); if (last && all_.length > f) { ls.classList.add("two"); const h = document.createElement("div"); h.innerHTML = figs(p); const nf = h.lastElementChild; nf.classList.add("fall"); ls.append(nf); } ls.querySelectorAll(".tlk-f").forEach((x, i) => { if (all_[i]) x.style.gridRow = all_[i].row; }); }
      p.sec = PR.talkPartSec(p, m.lang === "en"); rail();
    }
    if (ev.next) { const p = m.parts.find((x) => x.id === ev.in); if (p) { p.next = ev.next; const s = q('[data-p="' + p.id + '"]'); if (s) add_(nextHtml(p), (n) => s.append(n), "ink"); } }
    if (ev.word) m.words.push(ev.word);
    if (m.follow !== false && doc) doc.scrollTo({ top: doc.scrollHeight, behavior: still() ? "auto" : "smooth" });
  }

  /* ---------- 校對 ---------- */
  async function check(auto) {
    if (!cur() || S.jobs.check) return;
    leave(); await flush();
    const c = new AbortController(), mine = S, x = cur(); S.jobs.check = c; head();
    try {
      const d = await PR.aiJob(url + "/check", { id: x.id, model: model() }, { signal: c.signal });
      if (S !== mine) return;
      delete S.jobs.check; const hit = [];
      for (const f of d.fixes) { const nx = /:next$/.test(f.id), l = nx ? (x.parts.find((p) => p.id === f.id.split(":")[0]) || {}).next : x.parts.flatMap((p) => p.lines).find((y) => y.id === f.id); if (l && l.t === f.was) { l.t = f.t; if (f.z) l.z = f.z; hit.push(f.id); } }  // 校對的時候自己又改過的，用自己的
      Object.assign(x, { fixes: d.fixes, checked: d.checked, updated: d.updated, _base: JSON.stringify(d.parts) }); if (JSON.stringify(x.parts) !== x._base) { S.dirty = x.id; clearTimeout(saveT); saveT = setTimeout(flush, 600); }
      if (cur() === x) { if (S.mode === "script") { if (S.edit) S.stale = true; else script(); rail(); if (hit.length && !auto) shine(hit.slice(0, 1)); } if (!auto || (d.fixes.length && S.side)) { S.side = "fix"; keep({ side: "fix" }); } side(); }
      if (auto && (!PR.talkIsOpen() || !d.fixes.length)) { /* 自動校對：沒事不用說 */ } else if (!d.fixes.length) PR.toast(t("校對完成，沒有需要修改的句子")); else if (!S.side || S.side !== "fix") PR.toast(t("校對完成，已修改 {n} 句", { n: d.fixes.length }), { label: t("查看"), fn: () => { S.side = "fix"; side(); head(); } }, 6000);
    } catch (e) { if (S === mine && e.name !== "AbortError") PR.toast(t("無法完成校對：{msg}", { msg: esc(e.message) })); } finally { delete mine.jobs.check; if (S === mine) head(); }
  }
  function unfix(i) {
    const x = cur(), f = x.fixes[i]; if (!f) return;
    const p = /:next$/.test(f.id) ? partOf(f.id.split(":")[0]) : null, l = p ? p.next : find(f.id);
    if (l) { note(); l.t = f.was; if (f.was_z) l.z = f.was_z; }
    x.fixes.splice(i, 1); changed(); script(); side(); if (l && !p) shine([f.id]);
  }

  /* ---------- 朗讀 ---------- */
  const rate = () => pref().rate || (en() ? 0.92 : 1);
  function sayList(list, o) {  // [{id, t, en}]
    stopSay(); const synth = window.speechSynthesis; o = o || {};
    if (!synth || !list.length) return PR.toast(t("這台電腦沒有可用的語音"));
    const me = synthQ = { i: -1, list, end: o.end };
    const next = () => {
      if (synthQ !== me) return;
      qa(".saying").forEach((x) => x.classList.remove("saying"));
      const s = me.list[++me.i]; if (!s) { synthQ = null; if (S) head(); if (me.end) me.end(); return; }
      const v = PR.voiceFor ? PR.voiceFor(s.en ? "en" : "zh") : null, u = new SpeechSynthesisUtterance(PR.talkPlain(s.t).replace(/\$/g, "")), n = s.id && q('[data-l="' + s.id + '"]');
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = s.en ? "en-US" : "zh-TW";
      u.rate = o.rate || rate(); u.onend = next; u.onerror = (e) => { if (synthQ === me && !/interrupted|canceled/.test(e.error || "")) { synthQ = null; if (S) head(); PR.toast(t("無法使用此語音")); } };
      if (n) { n.classList.add("saying"); const r = n.getBoundingClientRect(), d = q(".tlk-doc").getBoundingClientRect(); if (r.top < d.top + 40 || r.bottom > d.bottom - 60) n.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" }); }
      synth.speak(u);
    };
    if (S) head(); next();
  }
  function stopSay() { if (!synthQ) return; synthQ = null; if (window.speechSynthesis) speechSynthesis.cancel(); qa(".saying").forEach((x) => x.classList.remove("saying")); if (S && el) head(); }
  const all = (from) => { const out = []; let on = !from; for (const p of cur().parts) { for (const x of p.lines) { if (x.id === from) on = true; if (on) out.push({ id: x.id, t: x.t, en: en() }); } if (on && p.next) out.push({ id: p.id + ":next", t: p.next.t, en: en() }); } return out; };

  /* ---------- 帶走：筆記、複製、字卡 ---------- */
  const mdOf = () => PR.talkMd(cur(), { zh: S.zh, id: PR.pid, words: t("發音"), head: [t("單字"), t("音標"), t("念法"), t("意思")] });
  async function toNote(at) {
    leave(); await flush();
    const m = (PR.state.paper || {}).meta || {}, r = at && at.getBoundingClientRect();
    try {
      const n = await PR.api("/api/notes", { method: "POST", body: { title: t("{t} 的講稿", { t: m.short_zh || m.title_zh || m.title_en || "" }) + (en() ? " · English" : ""), body: mdOf(), papers: [PR.pid] } });
      if (r && PR.flyTo) PR.flyTo({ left: r.left - 80, top: r.top + 40, width: 170, height: 210 }, "note:" + n.id, { text: (cur().one || "") + "\n" + PR.talkPlain(cur().parts[0].lines[0].t), title: true });
      if (PR.notesChanged) PR.notesChanged();
      PR.toast(t("已存成筆記"), { label: t("開啟"), fn: () => PR.navigate("/note/" + n.id) }, 6000);
    } catch (e) { PR.toast(t("無法儲存：{msg}", { msg: esc(e.message) })); }
  }
  /* 單字、句子做成字卡：正面是英文（或要記的詞），背面是意思、念法、例句 */
  async function toCards(rows, from) {
    try {
      await PR.api("/api/p/" + PR.pid + "/cards", { method: "POST", body: { op: "add", cards: rows.map((x) => ({ q: x.q, a: x.a, page: x.page || 0 })) } });
      if (PR.cardsPanel && PR.cardsPanel.reload) PR.cardsPanel.reload();
      const to = el && (q(".tlk-h [data-ta='x']")); if (from && PR.flyTo && to) PR.flyTo(from, "library", { text: rows[0].q + "\n" + rows[0].a, title: true });
      PR.toast(rows.length > 1 ? t("已加入 {n} 張字卡", { n: rows.length }) : t("已加入字卡"), null, 2000);
    } catch (e) { PR.toast(t("無法儲存：{msg}", { msg: esc(e.message) })); }
  }
  function more(at) {
    const x = cur();
    PR.menu(at, [{ label: t("存成筆記"), icon: "notepen", fn: () => toNote(at) }, { label: t("複製講稿"), icon: "copy", fn: async () => { leave(); await navigator.clipboard.writeText(PR.talkMd(x, { zh: S.zh }).replace(/^#+ /gm, "")); PR.toast(t("已複製"), null, 1500); } },
      { label: t("朗讀語音"), icon: "volume", fn: () => voices(at) }, "-", { head: t("朗讀速度") }].concat([0.8, 0.92, 1, 1.15].map((r) => ({ label: r + "×", checked: rate() === r, fn: () => keep({ rate: r }) })), ["-", { label: t("新增講稿"), icon: "plus", fn: () => { leave(); flush().then(() => use(null)); } }, { label: t("刪除這份講稿"), icon: "trash", danger: true, fn: () => drop(x) }]));
  }
  function voices(at) {  // 系統裡有的聲音；換了馬上念一句聽聽看
    const l = en() ? "en" : "zh", now = PR.voiceFor && PR.voiceFor(l), list = PR.voicesOf ? PR.voicesOf(l).slice(0, 12) : [];
    if (!list.length) return PR.toast(t("這台電腦沒有可用的語音"));
    PR.menu(at, list.map((v) => ({ label: v.name.replace(/\s*\(.*?\)\s*$/, ""), hint: v.lang, checked: v === now, fn: () => { PR.setVoice(l, v.voiceURI); sayList([{ t: cur().parts[0].lines[0].t, en: en() }]); } })));
  }
  function pick(at) {
    PR.menu(at, S.list.map((x) => ({ label: name(x), icon: x.lang === "en" ? "l-languages" : "talk", checked: x === cur(), hint: new Date(x.created).toLocaleDateString(PR.lang === "en" ? "en" : "zh-TW", { month: "numeric", day: "numeric" }), fn: () => { leave(); flush().then(() => use(x)); } })).concat(["-", { label: t("新增講稿"), icon: "plus", fn: () => { leave(); flush().then(() => use(null)); } }]));
  }
  async function drop(x) {
    leave(); await flush();
    const sheets = qa(".tlk-p").filter((p) => { const r = p.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
    try { await PR.api(url, { method: "POST", body: { op: "delete", id: x.id } }); } catch (e) { return PR.toast(esc(e.message)); }
    const gone = PR.crumple && sheets.length ? PR.crumple(sheets) : null; if (gone) await Promise.race([gone, new Promise((r) => setTimeout(r, 420))]);
    S.list = S.list.filter((y) => y !== x); use(S.list[S.list.length - 1] || null);
    PR.toast(t("已刪除講稿"), { label: t("復原"), fn: async () => { try { const d = await PR.api(url, { method: "POST", body: { op: "restore", talk: x } }); if (!S) return; S.list = d.talks; use(S.list.find((y) => y.id === x.id) || null); } catch (e) { PR.toast(esc(e.message)); } } }, 7000);
  }
  function side() { const b = q(".tlk-side"); if (!b) return; el.classList.toggle("noside", !S.side || !!S.making); if (S.side && !S.making && PR.tlk.side) PR.tlk.side.draw(b); head(); }
  const goLine = (id) => { if (S.mode !== "script") { S.mode = "script"; draw(); } S.at = id; const l = q('[data-l="' + id + '"]'); if (l) { qa(".tlk-l.at").forEach((x) => x.classList.remove("at")); l.classList.add("at"); shine([id]); } };

  PR.tlk = { get S() { return S; }, get el() { return el; }, get box() { return q(".tlk-b"); }, url, q, qa, cur, en, model, t, esc, ic, still, keep, pref, note, changed, flush, leave, apply, add, find, partOf, script, side: null, side_: side, check: () => check(), head, draw, goLine, shine, unfix, sayList, stopSay, toCards, figImg, mode, open };

  /* ---------- 滑鼠、鍵盤 ---------- */
  const inside = (e) => el && el.contains(e.target) && e.target.closest;
  document.addEventListener("mouseover", (e) => {
    if (!inside(e) || S.mode !== "script" || e.buttons) return;
    const l = e.target.closest(".tlk-l, .tlk-n"); if (l && !(S.edit && S.edit.n.isConnected && document.activeElement === S.edit.n && !l.contains(S.edit.n))) tools(l); else if (!l && !e.target.closest(".tlk-tools, .tlk-ls")) tools(null);
  });
  document.addEventListener("wheel", (e) => { if (S && S.making && inside(e) && e.target.closest(".tlk-doc")) { const d = q(".tlk-doc"); S.making.follow = e.deltaY > 0 && d.scrollHeight - d.scrollTop - d.clientHeight < 60; } }, { passive: true });  // 自己捲了就不再跟；捲回最底下再繼續跟
  document.addEventListener("focusin", (e) => { if (inside(e) && e.target.dataset && e.target.dataset.f) { if (S.edit && S.edit.n !== e.target) leave(); enter(e.target); } });
  document.addEventListener("focusout", (e) => { if (inside(e) && S && S.edit && S.edit.n === e.target) setTimeout(() => { if (S && S.edit && S.edit.n === e.target && document.activeElement !== e.target) leave(); }, 0); });
  document.addEventListener("submit", (e) => { if (!inside(e) || !e.target.closest(".tlk-form")) return; e.preventDefault(); const p = S.form; p.extra = q(".tlk-form textarea").value.trim(); keep({ set: p }); make({ lang: p.lang, min: p.min, read: p.read, kind: p.kind, extra: p.extra }); });
  document.addEventListener("click", (e) => {
    if (!inside(e)) return;
    const c = (s) => e.target.closest(s), a = c("[data-ta]"), m = c("[data-tm]"), l = c("[data-tl]"), r = c("[data-r]"), p = c("[data-tp]"), f = c("[data-tc] [data-v]"), w = c("[data-tw]"), wx = c("[data-twx]"), tip = c("[data-tip]");
    if (m) return mode(m.dataset.tm);
    if (f) {
      const k = f.parentElement.dataset.tc, v = f.dataset.v; f.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === f));
      if (k === "model") { if (PR.chatModel) PR.chatModel.set(v); } else { S.form[k] = k === "min" ? +v : k === "read" ? v === "true" : v; plan(); }
      return;
    }
    if (a) {
      const k = a.dataset.ta;
      if (k === "x") return close(); if (k === "pick") return pick(a); if (k === "more") return more(a); if (k === "stop") { if (S.jobs.make) S.jobs.make.abort(); return; }
      if (k === "zh") { S.zh = !S.zh; keep({ zh: S.zh }); el.classList.toggle("nozh", !S.zh); rail(); return head(); }
      if (k === "marks") { leave(); S.marks = !S.marks; keep({ marks: S.marks }); script(); return head(); }
      if (k === "say") return synthQ ? stopSay() : sayList(all(S.at && find(S.at) ? S.at : ""));
      if (k === "check") { if (S.jobs.check) return; if (S.side !== "fix" && cur().checked) { S.side = "fix"; keep({ side: "fix" }); return side(); } return check(); }
      if (k === "side") { S.side = S.side ? "" : pref().tab || "chat"; keep({ side: S.side }); return side(); }
    }
    if (l) {
      const id = l.closest(".tlk-tools").dataset.for, k = l.dataset.tl, nx = /:next$/.test(id);
      if (k === "say") { const x = nx ? partOf(id.split(":")[0]).next : find(id); return sayList([{ id, t: x.t, en: en() }]); }
      if (k === "del") return remove(id);
      if (k === "add") return add(nx ? "" : id);
      if (nx) return; leave();
      if (k === "wand") return wand(l, [id]);
      if (k === "ask") { S.at = id; qa(".tlk-l.at").forEach((x) => x.classList.remove("at")); q('[data-l="' + id + '"]').classList.add("at"); S.side = "chat"; side(); return PR.tlk.side.focus(); }
    }
    if (r && !r._drag) { const s = q('[data-p="' + r.dataset.r + '"]'); if (s) q(".tlk-doc").scrollTo({ top: s.offsetTop - 18, behavior: still() ? "auto" : "smooth" }); return; }
    if (p) { S.side = "page"; keep({ side: "page" }); side(); return PR.tlk.side.page(+p.dataset.tp, p.dataset.rect ? p.dataset.rect.split(",").map(Number) : null); }
    if (w || wx) { const id = (w || wx).closest("[data-l]").dataset.l; return fix(id, +(w ? w.dataset.tw : wx.dataset.twx), !!w); }
    if (tip) { const [s, why] = tip.dataset.tip.split(/[：:]\s*/); return PR.menu(tip, [{ head: tip.dataset.tip }, { label: t("加入字卡"), icon: "cards", fn: () => toCards([{ q: s.trim(), a: (why || tip.dataset.tip) + "\n\n" + PR.talkPlain(find(tip.closest("[data-l]").dataset.l).t) }], tip) }]); }
  });
  /* 拖時間軸換順序：那一塊跟著手走，別的讓開 */
  document.addEventListener("pointerdown", (e) => {
    const r = inside(e) && e.button === 0 && e.target.closest(".tlk-r"); if (!r || S.making) return;
    const all_ = qa(".tlk-r"), from = all_.indexOf(r), y0 = e.clientY, tops = all_.map((x) => x.offsetTop), hs = all_.map((x) => x.offsetHeight); let to = from, on = false;
    const mv = (ev) => {
      const d = ev.clientY - y0; if (!on && Math.abs(d) < 6) return; if (!on) { on = true; r._drag = true; r.classList.add("drag"); }
      const mid = tops[from] + hs[from] / 2 + d; to = 0; tops.forEach((y, i) => { if (i !== from && mid > y + hs[i] / 2) to++; });
      r.style.translate = "0 " + d + "px";
      all_.forEach((x, i) => { if (i === from) return; const up = i > from && i <= to, dn = i < from && i >= to; x.style.translate = "0 " + (up ? -hs[from] - 6 : dn ? hs[from] + 6 : 0) + "px"; });
    };
    const up = () => {
      removeEventListener("pointermove", mv); removeEventListener("pointerup", up); if (!on) return;
      all_.forEach((x) => { x.style.translate = ""; }); r.classList.remove("drag"); setTimeout(() => { r._drag = false; }, 0);
      if (to === from) return; note(); const [p] = cur().parts.splice(from, 1); cur().parts.splice(to, 0, p); changed(); script(); const s = q('[data-p="' + p.id + '"]'); if (s) q(".tlk-doc").scrollTo({ top: s.offsetTop - 18, behavior: "smooth" });
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  });
  document.addEventListener("keydown", (e) => {
    if (!PR.talkIsOpen() || document.querySelector(".dialog-backdrop.open, .rv-wrap.open")) return;
    const f = e.target.dataset && e.target.dataset.f, typing = f || (e.target.matches && e.target.matches("textarea, input")), M = e.metaKey || e.ctrlKey;
    if (e.key === "Escape") {
      e.preventDefault(); e.stopImmediatePropagation(); if (PR.menuOpen && PR.menuOpen()) return PR.closeMenu();
      if (typing) return e.target.blur(); if (synthQ) return stopSay(); return close();
    }
    if (M && !e.altKey && e.key.toLowerCase() === "z") {
      if (typing && (!f || (S.edit && raw(S.edit.n) !== S.edit.was))) { e.stopPropagation(); return; }  // 正在打的字：瀏覽器自己的復原
      e.preventDefault(); e.stopImmediatePropagation(); return e.shiftKey ? step(S.redo, S.hist) : step(S.hist, S.redo);
    }
    if (f) {
      e.stopPropagation(); if (e.isComposing) return;
      if (e.key === "Enter") { e.preventDefault(); const id = S.edit && S.edit.id; if (f !== "t") return e.target.blur(); leave(); return add(id); }
      if (e.key === "Backspace" && f === "t" && !raw(e.target)) { e.preventDefault(); const id = S.edit.id; S.edit = null; const at = PR.talkFind(cur().parts, id); if (at) { cur().parts[at[0]].lines.splice(at[1], 1); changed(); script(); const pv = cur().parts[at[0]].lines[at[1] - 1], n = pv && q('[data-l="' + pv.id + '"] .tlk-t'); if (n) { n.focus(); getSelection().selectAllChildren(n); getSelection().collapseToEnd(); } } }
      return;
    }
    if (typing) { e.stopPropagation(); return; }
    if (S.mode === "quiz" && PR.tlk.quiz.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (S.mode === "drill" && PR.tlk.drill.key(e)) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    if (M || e.altKey) return;
    e.stopImmediatePropagation();
    if (/^[1-3]$/.test(e.key)) { e.preventDefault(); mode(["script", "quiz", "drill"][+e.key - 1]); } else if (e.key === " " && S.mode === "script" && cur() && !S.making) { e.preventDefault(); if (synthQ) stopSay(); else sayList(all(S.at && find(S.at) ? S.at : "")); }
  }, true);
  PR.on("chat-model", () => { if (el && S && S.setup) { const b = q('[data-tc="model"]'); if (b) b.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x.dataset.v === model())); } });
  addEventListener("pagehide", () => { if (S) { leave(); flush(); } stopSay(); });  // 來不及送出去的有草稿（changed 寫的）
})(window.PR);
