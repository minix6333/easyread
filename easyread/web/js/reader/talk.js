/* 講稿：把這一篇改寫成報給教授和同學聽的講法。工具盤的「講稿」，或按 `；第一次用到才載（talk-open.js）。
   三個畫面：講稿、模擬提問（talk-quiz.js）、計時練習（talk-drill.js）。
   講稿：左邊是時間軸，每一段的高度就是它的時間，拖著可以換順序；中間直接打字改；滑到一句，旁邊的工具滑過來（朗讀、改寫、討論、插入、刪除）；
   右邊：討論、常用說法、發音、論文頁面、校對結果（talk-side.js）。Enter 從游標的地方分成兩句，句首按退格合起來，↑↓ 走到邊上換句；段名右邊的「⋯」（或在時間軸按右鍵）管一整段。英文稿每一句底下是中文，可以藏起來；停頓和重讀也可以打開來看。
   關掉的時候如果還在寫，就在後面繼續寫，好了會說。存檔：改完半秒自己存（talk.py 的 save，別的視窗、另一台改過就一句一句合併）。
   PR.tlk：給另外幾支用的（S 現在的狀態、改講稿、朗讀、加字卡…）。純函式在 talk-core.js。 */
(function (PR) {
  "use strict";
  const t = PR.t, esc = PR.esc, ic = (n) => PR.icon(n, "sm"), url = "/api/p/" + PR.pid + "/talk", KEY = "foli-talk", still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pref = () => PR.ls.get(KEY, null) || {}, keep = (o) => PR.ls.set(KEY, Object.assign(pref(), o));
  const server = () => PR.store.mode === "server";
  let el = null, S = null, synthQ = null;
  const q = (s) => el && el.querySelector(s), qa = (s) => (el ? Array.from(el.querySelectorAll(s)) : []);
  const cur = () => S && S.cur, ready = () => !!cur() && !S.making, en = () => !!(cur() && cur().lang === "en"), model = () => (PR.chatModel ? PR.chatModel.id() : "");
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
  const name = (x) => (x.lang === "en" ? "English" : t("中文")) + " · " + t("{n} 分鐘", { n: x.min }), lines = (ps) => ps.flatMap((p) => p.lines);
  /* 按著滑鼠的時候，先不重畫按著的那一塊：放開之前把按鈕換掉，這一下就點不到了（打完字直接去按別的按鈕就會這樣） */
  let held = null; const late = [];
  const calm = (n, fn) => { if (held && n && n.contains(held)) late.push(fn); else fn(); };
  const put = (n, html) => calm(n, () => { if (!n || n._h === html || !n.isConnected) return; n._h = html; n.innerHTML = html; });  // 一樣的就不重畫
  const free = () => { held = null; for (const fn of late.splice(0)) fn(); };

  /* ---------- 開、關 ---------- */
  PR.talkIsOpen = () => !!(el && el.classList.contains("on"));
  async function open(o) {
    if (!server()) return;
    if (el) { el.hidden = false; document.body.classList.add("talk-on"); requestAnimationFrame(() => el && el.classList.add("on")); return; }
    const p = pref();
    S = { list: null, cur: null, mode: "script", side: p.side == null ? "chat" : p.side, zh: p.zh !== false, marks: !!p.marks, at: "", hist: [], redo: [], edit: null, jobs: {}, warn: {}, making: null, dirty: new Set(), busy: new Set(), typed: "", quote: "" };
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
    if (!S || S.mode === m || (m !== "script" && !(ready() && lines(cur().parts).length))) return;
    leave(); stopSay(); if (S.mode === "drill" && PR.tlk.drill) PR.tlk.drill.stop();
    S.mode = m; draw();
  }

  /* ---------- 改講稿：先記一筆可以復原的，改完存 ---------- */
  function note() { S.hist.push(JSON.stringify(cur().parts)); if (S.hist.length > 80) S.hist.shift(); S.redo = []; }
  function step(back) {  // 復原、重做；改到哪幾句，那幾句亮一下
    if (!S || !ready() || S.mode !== "script") return; leave(); const [from, to] = back ? [S.hist, S.redo] : [S.redo, S.hist]; if (!from.length) return;
    const old = cur().parts, was = new Map(lines(old).map((x) => [x.id, x.t + "\n" + (x.z || "")])); to.push(JSON.stringify(old)); cur().parts = JSON.parse(from.pop()); changed(); script();
    shine(lines(cur().parts).filter((x) => was.get(x.id) !== x.t + "\n" + (x.z || "")).slice(0, 4).map((x) => x.id));
  }
  /* 存檔：改完半秒存，一次一份、排隊存。還沒存進去之前先在這台電腦留一份草稿：剛好關掉、存不進去，下次打開接回來。
     _base 是伺服器上那一份的內容：別的視窗、另一台、校對也改了的時候，用它當底一句一句合併，再存一次 */
  const DRAFT = "foli-talk-draft-" + PR.pid, drafts = () => PR.ls.get(DRAFT, null) || {}, snap = (x) => { if (!x._base) x._base = JSON.stringify(x.parts); return x; };
  const draft = (x) => { const d = drafts(); d[x.id] = { base: x._base, parts: x.parts }; PR.ls.set(DRAFT, d); }, undraft = (id) => { const d = drafts(); if (!d[id]) return; delete d[id]; if (Object.keys(d).length) PR.ls.set(DRAFT, d); else PR.ls.del(DRAFT); };
  let saveT = 0, queue = Promise.resolve();
  function changed() {
    const x = snap(cur()); x.parts.forEach((p) => { p.sec = PR.talkPartSec(p, en()); const n = q('[data-p="' + p.id + '"] .tlk-pt'); if (n) n.textContent = PR.talkTime(p.sec); });
    S.dirty.add(x.id); draft(x); clearTimeout(saveT); saveT = setTimeout(flush, 600); rail(); head(); if (PR.tlk.side) PR.tlk.side.ops();
  }
  function flush() { clearTimeout(saveT); const mine = S; if (mine && mine.dirty.size) queue = queue.then(() => store(mine)); return queue; }
  async function store(mine) { for (const id of Array.from(mine.dirty)) for (let i = 0; i < 4 && mine.dirty.has(id); i++) if (!(await send(mine, id))) break; }
  async function send(mine, id) {
    const x = mine.cur && mine.cur.id === id ? mine.cur : (mine.list || []).find((y) => y.id === id); mine.dirty.delete(id); if (!x) return false;
    const sent = JSON.stringify(x.parts);
    try {
      const r = await PR.api(url, { method: "POST", body: { op: "save", id, base: x.updated, talk: { parts: x.parts, one: x.one, ex: x.ex, words: x.words, fixes: (x.fixes || []).map((f) => f.id) } } }), n = r.talk;
      if (r.conflict) { join(x, n.parts); Object.assign(x, { updated: n.updated, fixes: n.fixes, checked: n.checked, chat: n.chat, quiz: n.quiz }); mine.dirty.add(id); if (S === mine && cur() === x) { repaint(); rail(); side(); } return true; }  // 合併好的再存一次
      x.updated = n.updated; x._base = sent; mine.bad = false; if (!mine.dirty.has(id)) undraft(id); return true;
    } catch (e) {
      if (e.status >= 400 && e.status < 500) {  // 別的視窗、另一台把這份刪了，這裡還在改：留著改的，放回去
        try { const y = (await PR.api(url, { method: "POST", body: { op: "restore", talk: x } })).talks.find((z) => z.id === id); if (y) { x.updated = y.updated; x._base = sent; mine.bad = false; if (!mine.dirty.has(id)) undraft(id); return true; } } catch (_) { /* 放不回去：照下面的說 */ }
      }
      mine.dirty.add(id); if (!mine.bad) PR.toast(t("無法儲存：{msg}", { msg: esc(e.message) })); mine.bad = true;
      if (S === mine && !(e.status >= 400 && e.status < 500)) { clearTimeout(saveT); saveT = setTimeout(flush, 8000); } return false;  // 連不上：過一會兒再試
    }
  }
  /* 伺服器上換成 now 了：手上的、可以復原的都接到新的上面——復原只退自己改的，不會連別處改的一起退掉 */
  function join(x, now) {
    const base = JSON.parse(snap(x)._base), on = (ps) => { const r = PR.talkMerge(base, ps, now); r.forEach((p) => { p.sec = PR.talkPartSec(p, x.lang === "en"); }); return r; };
    x.parts = on(x.parts); if (S && cur() === x) [S.hist, S.redo].forEach((h) => h.forEach((v, i) => { h[i] = JSON.stringify(on(JSON.parse(v))); }));
    x._base = JSON.stringify(now);
  }
  function revive() {  // 上次沒存進去的：和伺服器上的合起來
    const d = drafts();
    for (const id in d) {
      const x = S.list.find((y) => y.id === id); if (!x) { undraft(id); continue; } snap(x);
      try { const m = PR.talkMerge(JSON.parse(d[id].base), d[id].parts, x.parts); if (JSON.stringify(m) === x._base) undraft(id); else { x.parts = m; S.dirty.add(id); } } catch (e) { undraft(id); }  // 草稿壞了：用伺服器上的
    }
    if (S.dirty.size) saveT = setTimeout(flush, 400);
  }
  const textOf = (id, x) => { const ps = (x || cur()).parts; if (/:next$/.test(id)) return (ps.find((p) => p.id === id.split(":")[0]) || {}).next || null; const at = PR.talkFind(ps, id); return at ? ps[at[0]].lines[at[1]] : null; };  // 一句，或帶到下一段的那一句
  const find = (id) => { const p = PR.talkFind(cur().parts, id); return p ? cur().parts[p[0]].lines[p[1]] : null; };
  const partOf = (id) => { const p = PR.talkFind(cur().parts, id); return p ? cur().parts[p[0]] : cur().parts.find((x) => x.id === id) || null; };
  /* 討論、改寫、常用說法都從這裡進來：改、重畫、那幾句亮一下 */
  function apply(op, quiet) {
    leave(); const parts = cur().parts; note();
    const r = PR.talkApply(parts, op);
    if (!r) { S.hist.pop(); PR.toast(t("原本的句子已不在講稿中")); return null; }
    delete S.warn[op.at]; changed(); if (S.mode !== "script") { S.mode = "script"; draw(); } else script();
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
    qa("[data-tm]").forEach((x) => { x.classList.toggle("on", x === b); x.disabled = !(ready() && lines(cur().parts).length) && x.dataset.tm !== "script"; });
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
    put(q(".tlk-hl"), m ? '<span class="tlk-now"><i class="orb busy"></i>' + esc(m.step === "read" ? t("閱讀論文") : t("撰寫中")) + (m.model ? "<em>" + esc(m.model) + "</em>" : "") + "</span>"
      : (S.list && S.list.length ? '<button type="button" class="tlk-pick" data-ta="pick" title="' + t("切換講稿") + '"><b>' + (x ? esc(name(x)) : t("新增講稿")) + "</b>" + ic("chevron") + "</button>" : '<b class="tlk-ttl">' + esc(PR.titles((PR.state.paper || {}).meta || {}).main) + "</b>") + (x && S.jobs.check ? '<span class="tlk-now"><i class="orb busy"></i>' + t("校對中") + "</span>" : ""));
    const n = x ? fixed(x).length : 0;
    put(q(".tlk-hr"), (m ? b("stop", "stop", t("停止")) : x && S.mode === "script" ? (en() ? b("zh", "l-languages", t("中文翻譯"), S.zh) + b("marks", "waves", t("停頓與重讀標記"), S.marks) : "") + b("say", synthQ ? "stop" : "speak", synthQ ? t("停止朗讀") : t("朗讀"), !!synthQ) + b("check", "check2", t("校對"), S.side === "fix", n ? "<em>" + n + "</em>" : "") + b("more", "more", t("更多")) : "") +
      (x && !m && S.mode === "script" ? b("side", "sidebar", t("側邊欄"), !!S.side) : "") + '<button type="button" class="x" data-ta="x" title="' + t("關閉（Esc）") + '" aria-label="' + t("關閉（Esc）") + '">' + PR.icon("x") + "</button>");
  }
  const fixed = (x) => (x.fixes || []).filter((f) => textOf(f.id, x));  // 校對改過的（那一句已經刪掉的不列）

  /* 時間軸：高度＝時間；捲到哪一段那一段就亮，裡面的水位是讀到這一段的哪裡 */
  function rail() {
    const r = q(".tlk-rail"); if (!r) return;
    const parts = S.making ? S.making.parts : cur().parts, sum = parts.reduce((a, p) => a + p.sec, 0), min = S.making ? S.making.min : cur().min;
    put(r, '<div class="tlk-rs">' + parts.map((p, i) => '<button type="button" class="tlk-r' + (p.id === S.part ? " on" : "") + '" data-r="' + p.id + '" style="--s:' + p.sec + ";--i:" + i + '" title="' + esc(p.ask || p.t) + '"><u></u><em>' + PR.talkTime(p.sec) + "</em><b>" + esc(en() && S.zh && p.z ? p.z : p.t) + "</b>" + (p.cut ? '<s title="' + t("時間不足時可省略") + '">' + ic("cut") + "</s>" : "") + "</button>").join("") + '</div><footer class="' + (sum > min * 60 + 30 ? "over" : "") + '"><b>' + PR.talkTime(sum) + "</b> / " + PR.talkTime(min * 60) + "</footer>");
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
    const w = warns(x), busy = S.busy.has(x.id), L = { authors: ["l-quote", t("作者的說法")], me: ["l-user", t("個人觀點")] }[x.src];
    return '<div class="tlk-l' + (x.id === S.at ? " at" : "") + (busy ? " busy" : "") + '" data-l="' + x.id + '"' + (busy ? " inert" : "") + '><span class="tlk-g">' + (L ? '<i title="' + L[1] + '">' + ic(L[0]) + "</i>" : "") + '</span><div class="tlk-x"><p class="tlk-t"' + edit("t") + (en() ? ' lang="en"' : "") + ">" + show(x) + "</p>" +
      (en() ? '<p class="tlk-z"' + edit("z") + ' data-ph="' + t("中文翻譯") + '">' + esc(x.z || "") + "</p>" : "") + (w && w.length ? warnHtml(w) : "") + "</div><span class=\"tlk-e\">" + (x.tip ? '<button type="button" data-tip="' + esc(x.tip) + '" title="' + esc(x.tip) + '">' + ic("l-lightbulb") + "</button>" : "") + (x.page ? '<button type="button" class="pg" data-tp="' + x.page + '" title="' + t("查看第 {n} 頁", { n: x.page }) + '">p.' + x.page + "</button>" : "") + "</span></div>";
  }
  const lineNode = (x) => { const h = document.createElement("div"); h.innerHTML = lineHtml(x); return h.firstElementChild; };
  const warns = (x) => { const s = S.warn[x.id] ? PR.talkPlain(x.t) : ""; return s ? (S.warn[x.id] = S.warn[x.id].filter((f) => (f.ai ? s === f.was : s.includes(f.was)))) : []; };  // 那一句後來又改了：舊的建議不算
  const warnHtml = (w) => '<div class="tlk-w">' + w.map((x, i) => '<p><i></i><span>' + (x.to ? "<s>" + esc(x.was) + "</s><b>" + esc(x.to) + "</b>" : "") + "<em>" + esc(x.why === "long" ? t("這一句有 {n} 個字，建議拆成兩句", { n: x.n }) : t(x.why)) + "</em></span>" + (x.to ? '<button type="button" data-tw="' + i + '" title="' + t("套用") + '">' + ic("check2") + "</button>" : "") + '<button type="button" data-twx="' + i + '" title="' + t("忽略") + '">' + ic("x") + "</button></p>").join("") + "</div>";
  /* 圖：第一次提到它的那一句旁邊，一路跟到下一張圖 */
  const spans = (p) => {  // 每張圖從第幾列到第幾列（結尾要寫實際的列數：列是自動長出來的，寫 -1 會算錯）
    const out = [];
    p.lines.forEach((x, i) => { if (x.fig && !(out.length && out[out.length - 1].key === x.fig.p + x.fig.r.join())) out.push({ key: x.fig.p + x.fig.r.join(), f: x.fig, at: i + 1 }); });
    return out.map((o, i) => Object.assign(o, { row: o.at + " / " + (out[i + 1] ? out[i + 1].at : p.lines.length + 1) }));
  };
  function figs(p) {
    return spans(p).map((o) => '<div class="tlk-fw" style="grid-row:' + o.row + '"><figure class="tlk-f" data-tp="' + o.f.p + '" data-rect="' + o.f.r.join() + '">' + PR.talkCam.html(o.f) + "<figcaption>" + esc(o.f.l || "p." + o.f.p) + "</figcaption></figure></div>").join("");  // 外面那一層佔住它的那幾列：跟著捲的時候才不會越過去蓋到下一張
  }
  /* 看著哪一句（滑過去、游標在裡面、正在朗讀），旁邊那張圖就移到那一塊。滑鼠離開那一段：看回整張 */
  function look(l) {
    const id = l && l.dataset.l, x = id && (S.making || cur()).parts.flatMap((p) => p.lines).find((y) => y.id === id); if (!x || !x.fig) return;
    const f = Array.from(l.parentElement.querySelectorAll(".tlk-cam")).find((c) => c.dataset.k === PR.talkCam.key(x.fig)); PR.talkCam.aim(f, x.fig);
  }
  const unlook = (box) => box.querySelectorAll(".tlk-cam.on").forEach((c) => PR.talkCam.aim(c, null));
  function partHtml(p, i) {
    return '<section class="tlk-p" data-p="' + p.id + '"><header><b class="n">' + (i + 1) + '</b><div><h2' + edit("pt") + (en() ? ' lang="en"' : "") + ">" + esc(p.t) + "</h2>" + (en() ? '<h3' + edit("pz") + ">" + esc(p.z || "") + "</h3>" : "") + (p.ask ? '<p class="tlk-ask">' + ic("l-user") + esc(p.ask) + "</p>" : "") + '</div><div class="tlk-pr">' + (S.making ? "" : '<button type="button" data-pm="' + p.id + '" title="' + t("這一段") + '" aria-label="' + t("這一段") + '">' + ic("more") + "</button>") + '<span class="tlk-pt">' + PR.talkTime(p.sec) + "</span></div></header>" +
      '<div class="tlk-ls' + (p.lines.some((x) => x.fig) ? " two" : "") + '">' + p.lines.map(lineHtml).join("") + figs(p) + "</div>" + (p.lines.length || S.making ? "" : '<button type="button" class="tlk-none" data-pa="' + p.id + '" title="' + t("插入一句") + '" aria-label="' + t("插入一句") + '">' + ic("plus") + "</button>") + nextHtml(p) + "</section>";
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
  const repaint = () => { if (!S || S.mode !== "script" || !el) return; if (S.edit) S.stale = true; else script(); };  // 正在打字：打完再畫，不搶游標
  const soon = () => calm(el, () => setTimeout(repaint, 0));
  const renew = (x) => { const l = q('[data-l="' + x.id + '"]'); if (l) calm(l, () => { if (l.isConnected && !l.contains(document.activeElement)) l.replaceWith(lineNode(x)); }); };  // 只換那一句；游標已經移到同一句的中文就先不換
  function refig(p) {  // 句子增減之後，圖要跟到哪一列重算
    const ls = q('[data-p="' + p.id + '"] .tlk-ls'); if (!ls) return; const at = spans(p), old = Array.from(ls.querySelectorAll(".tlk-fw"));
    if (old.length === at.length) return old.forEach((f, i) => { f.style.gridRow = at[i].row; });
    old.forEach((f) => f.remove()); ls.classList.toggle("two", at.length > 0); ls.insertAdjacentHTML("beforeend", figs(p));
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
    bar.style.transform = "translate(" + Math.round(Math.min(0, r.right - b.right + 14)) + "px," + (r.top - b.top - 24).toFixed(0) + "px)";  // 靠在文字那一欄的右上角，不蓋到旁邊的圖
    if (jump) { bar.offsetWidth; bar.style.transition = ""; }
    bar.classList.add("on");
  }

  /* ---------- 直接打字改 ----------
     data-f：t 要講的、z 中文，nt／nz 是帶到下一段的那一句，pt／pz 是段名 */
  const raw = (n) => n.innerText.replace(/\u00a0/g, " ").replace(/\s*\n\s*/g, " ").trim();
  function enter(n) {  // 游標進到一句：有公式的先換成原本的字
    const l = n.closest("[data-l]"), f = n.dataset.f, p = n.closest("[data-p]").dataset.p; S.edit = { n, f, doc: cur().id, part: p, id: l ? l.dataset.l : p, was: raw(n) };
    if (l) { qa(".tlk-l.at").forEach((x) => x.classList.remove("at")); l.classList.add("at"); if (!/:/.test(l.dataset.l)) { if (S.at !== l.dataset.l) S.quote = ""; S.at = l.dataset.l; } if (PR.tlk.side) PR.tlk.side.here(); look(l); }
    if (/^n?t$/.test(f) && !en()) { const x = textOf(S.edit.id); if (x && /\$/.test(x.t)) { n.textContent = x.t; S.edit.was = x.t.trim(); } }
  }
  /* 講稿裡現在記的是什麼字（和畫面上顯示的同一種寫法） */
  const kept = (n) => { const f = n.dataset.f, l = n.closest("[data-l]"), o = f[0] === "p" ? cur().parts.find((x) => x.id === n.closest("[data-p]").dataset.p) : textOf(l.dataset.l), v = (o && o[f.slice(-1)]) || ""; return en() && /^n?t$/.test(f) ? PR.talkPlain(v) : v.replace(/\s+/g, " ").trim(); };
  function leave(force) {  // 游標離開：改過的收進講稿。force：空的那一句一定要拿掉（在空的地方再按一次退格）
    if (!S) return; const e = S.edit; S.edit = null; if (S.stale) { S.stale = false; soon(); }
    if (!e || !cur() || cur().id !== e.doc) return;
    const x = cur(), p = x.parts.find((y) => y.id === e.part) || partOf(e.id) || x.parts[0]; if (!p) return;
    const eng = en() && /^n?t$/.test(e.f), typed = raw(e.n), v = eng && !S.marks ? typed.replace(/\s+\/\s+/g, "/") : typed, same = v === e.was;  // 「 / 」是停頓的記號：自己打的斜線收成 a/b
    if (e.f[0] === "p") { if (same) return; if (!v && e.f === "pt") { e.n.textContent = p.t; return; } note(); p[e.f[1]] = v; return changed(); }
    const next = e.f[0] === "n", f = next ? e.f[1] : e.f, o = textOf(e.id), l = e.n.closest("[data-l]"), into = !force && l && l.contains(document.activeElement) && document.activeElement !== e.n;  // into：移到同一句的中文（或英文）
    if (!o) {  // 打字的時候，別的地方把這一句刪了：打的字留著
      if (!v || same) return; note(); const y = Object.assign({ t: "", z: "" }, { [f]: v }); if (next) p.next = y; else p.lines.push(Object.assign({ id: e.id, src: "paper" }, y)); changed(); return soon();
    }
    const drop = () => {
      if (next) delete p.next; else p.lines.splice(p.lines.indexOf(o), 1);
      if (S.hist[S.hist.length - 1] === JSON.stringify(x.parts)) S.hist.pop();  // 加了一句又沒寫：沒有東西好復原
      changed(); calm(l, () => l.remove()); if (!next) refig(p); if (!p.lines.length) soon();
    };
    if (f === "t") {
      if (!v) {
        if (into) { if (!same) { note(); o.t = ""; S.gone = e.id; changed(); } return; }  // 清空英文、接著去改中文：先留著
        if (same && o.z && !force) return; if (!same || o.z) note(); return drop();
      }
      if (same) { if (!en() && /\$/.test(v)) e.n.innerHTML = show(o); return; }
      note(); o.t = eng ? PR.talkKeep(o.t, v) : v; if (eng && !next) { S.warn[o.id] = PR.talkLint(v); later(o.id); }
    } else {
      if (S.gone === e.id && !o.t && !into && (same || !v)) { S.gone = ""; return drop(); }
      if (same) return; note(); o.z = v;
    }
    S.gone = ""; changed(); if (!next) renew(o); else if (!en() && /\$/.test(o.t)) e.n.innerHTML = show(o);
  }
  /* 游標：放到第幾個字（沒給就是最後面）；游標後面的字；上下鍵走到邊上時換到上一格、下一格 */
  function caret(n, pos) { const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT), g = getSelection(); let k = pos == null ? Infinity : pos, x, last = null; while ((x = w.nextNode())) { last = x; if (k <= x.length) return g.collapse(x, k); k -= x.length; } if (last) g.collapse(last, last.length); else g.collapse(n, 0); }
  const spot = (id, pos) => { const n = q('[data-l="' + id + '"] .tlk-t'); if (n) { n.focus(); caret(n, pos); } };
  function halves(n) { const g = getSelection(); if (!g.rangeCount || !n.contains(g.anchorNode)) return [raw(n), ""]; const r = g.getRangeAt(0).cloneRange(); r.selectNodeContents(n); r.setEnd(g.anchorNode, g.anchorOffset); const a = r.toString(); return [a, n.textContent.slice(a.length)]; }
  function hop(n, d) {
    const g = getSelection(); if (!g.isCollapsed || !g.rangeCount) return false;
    const b = n.getBoundingClientRect(), c = g.getRangeAt(0).getClientRects()[0] || b, lh = parseFloat(getComputedStyle(n).lineHeight) || 26; if (d < 0 ? c.top - b.top > lh * 0.7 : b.bottom - c.bottom > lh * 0.7) return false;
    const all_ = qa(".tlk-in .tlk-t, .tlk-in .tlk-z").filter((x) => x.offsetParent), to = all_[all_.indexOf(n) + d]; if (!to) return false;
    to.focus(); to.scrollIntoView({ block: "nearest" }); const r = to.getBoundingClientRect(), h = parseFloat(getComputedStyle(to).lineHeight) || 26, at = document.caretRangeFromPoint(Math.max(r.left + 1, Math.min(r.right - 1, c.left)), d < 0 ? r.bottom - h / 2 : r.top + h / 2);
    if (at && to.contains(at.startContainer)) g.collapse(at.startContainer, at.startOffset); else caret(to, d < 0 ? null : 0); return true;
  }
  function split() {  // Enter：在游標的地方分成兩句；在最後面就是加一句空的，在最前面就加在上面
    const e = S.edit; if (!e) return; if (!getSelection().isCollapsed) document.execCommand("delete");
    const [a, b] = halves(e.n), o = find(e.id), was = o && o.t, keep_ = o ? Object.assign({ src: o.src }, o.page ? { page: o.page } : {}) : {};
    if (!a.trim() && !b.trim()) return;  // 本來就是空的一句：等著打字
    if (!a.trim()) return add(e.id, "", "", { before: true });
    if (!b.trim()) return add(e.id);
    e.n.textContent = a.trim(); const id = add(e.id, en() ? PR.talkKeep(was, b.trim()) : b.trim(), "", { more: keep_ }); spot(id, 0);
  }
  function merge() {  // 句首按退格：和上一句合成一句
    const e = S.edit, at = PR.talkFind(cur().parts, e.id); if (!at || !at[1]) return false; leave(); const p = cur().parts[at[0]], x = p.lines[at[1]], pv = p.lines[at[1] - 1]; if (!x || !pv) return false;
    const gap = en() || /[A-Za-z0-9.,;:!?]$/.test(pv.t) ? " " : "", n = (en() ? PR.talkPlain(pv.t) : pv.t).length + gap.length; note(); pv.t += gap + x.t; if (x.z) pv.z = (pv.z || "") + x.z; if (x.fig && !pv.fig) pv.fig = x.fig; p.lines.splice(at[1], 1); changed(); script(); spot(pv.id, n); return true;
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
      for (const f of d.fixes || []) { const l = find(f.id); if (!l || PR.talkPlain(l.t) !== PR.talkPlain(f.was)) continue; S.warn[f.id] = [{ was: PR.talkPlain(f.was), to: PR.talkPlain(f.t), raw: f.t, z: f.z, why: f.why, ai: true }]; renew(l); }
    } catch (e) { /* 順手看一遍而已：沒看成不用說 */ }
  }
  function fix(id, i, ok) {
    const x = find(id), w = x && warns(x), f = w && w[i]; if (!f) return;
    if (ok) {
      note(); const s = PR.talkPlain(x.t), at = s.indexOf(f.was);
      if (f.ai) { x.t = /\*\*|\s\/\s/.test(f.raw) ? f.raw : PR.talkKeep(x.t, f.to); if (f.z) x.z = f.z; } else x.t = PR.talkKeep(x.t, (s.slice(0, at) + f.to + s.slice(at + f.was.length)).replace(/\s{2,}/g, " "));
      changed(); S.warn[id] = f.ai ? [] : PR.talkLint(PR.talkPlain(x.t));
    } else w.splice(i, 1);
    const l = q('[data-l="' + id + '"]'); if (l) l.replaceWith(lineNode(x)); if (ok) shine([id]);
  }
  /* 在這一句後面加一句：給字就是現成的說法，沒給就是空的等著打。id 也可以是段落、「段落:next」：加在那一段最後。o：{before 加在前面, more 多帶的欄位} */
  function add(id, text, z, o) {
    leave(); o = o || {}; const ps = cur().parts, key = String(id || ""), p = ps.find((x) => x.id === key.split(":")[0]) || partOf(key) || ps.find((x) => x.id === S.part) || ps[0], j = p.lines.findIndex((x) => x.id === key), x = Object.assign({ id: PR.talkId("l"), t: text || "", src: "paper" }, en() ? { z: z || "" } : {}, o.more);
    note(); p.lines.splice(j < 0 ? p.lines.length : j + (o.before ? 0 : 1), 0, x); S.at = x.id; S.quote = "";
    if (text) { changed(); script(); shine([x.id]); } else { script(); spot(x.id); }
    return x.id;
  }
  function remove(id) {
    leave(); const nx = /:next$/.test(id), p = partOf(String(id).split(":")[0]); if (!p || (nx ? !p.next : !find(id))) return;
    const l = q('[data-l="' + id + '"]'); note(); if (nx) delete p.next; else p.lines.splice(p.lines.findIndex((x) => x.id === id), 1); changed(); tools(null);
    if (!l || still()) return repaint();
    const h = l.offsetHeight; l.style.overflow = "hidden"; l.inert = true;  // 從頭擦掉，空出來的地方合起來
    l.querySelector(".tlk-x").animate([{ clipPath: "inset(0 0 0 0)" }, { clipPath: "inset(0 0 0 100%)" }], { duration: 230, easing: "ease-in", fill: "forwards" });
    l.animate([{ height: h + "px", marginBottom: getComputedStyle(l).marginBottom }, { height: "0px", marginBottom: "0px", paddingTop: 0, paddingBottom: 0 }], { duration: 240, delay: 170, easing: "cubic-bezier(.3,.7,.3,1)", fill: "forwards" }).finished.then(repaint, repaint);
  }
  /* 一整段：朗讀、改寫、在後面加一段、刪掉 */
  function partMenu(at, pid) {
    const p = cur() && !S.making && cur().parts.find((x) => x.id === pid); if (!p) return; leave(); const ids = p.lines.map((x) => x.id), none = !ids.length;
    PR.menu(at, [{ label: t("朗讀這一段"), icon: "speak", disabled: none, fn: () => sayList(all("", pid)) }, { label: t("改寫這一段"), icon: "wand", disabled: none, fn: () => wand(at, ids) }, { label: t("在後面新增一段"), icon: "plus", fn: () => addPart(pid) }, "-", { label: t("刪除這一段"), icon: "trash", danger: true, disabled: cur().parts.length < 2, fn: () => dropPart(pid) }]);
  }
  function addPart(pid) {
    const ps = cur().parts, x = { id: PR.talkId("p"), t: t("未命名"), ask: "", sec: 5, pages: [], cue: [], lines: [] }; note(); ps.splice(ps.findIndex((y) => y.id === pid) + 1, 0, x); changed(); script();
    const n = q('[data-p="' + x.id + '"] h2'); if (n) { n.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" }); n.focus({ preventScroll: true }); getSelection().selectAllChildren(n); }
  }
  async function dropPart(pid) {
    const x = cur(), n = q('[data-p="' + pid + '"]'); if (x.parts.length < 2) return; note(); x.parts = x.parts.filter((y) => y.id !== pid); changed();
    const r = n && n.getBoundingClientRect(), gone = r && r.bottom > 0 && r.top < innerHeight && PR.crumple ? PR.crumple([n]) : null; if (gone) await Promise.race([gone, new Promise((k) => setTimeout(k, 420))]);
    repaint(); PR.toast(t("已刪除這一段"), { label: t("復原"), fn: () => S && cur() === x && step(true) }, 5000);
  }

  /* ---------- 改寫 ---------- */
  function wand(at, ids) {
    const H = [["plain", "l-smile", t("更白話")], ["short", "shrink", t("縮短")], ["example", "l-lightbulb", t("加入例子")], ["why", "qmark", t("補充原因")], ["figure", "l-image", t("改成看圖說明")], ["link", "l-link", t("銜接前一段")]].concat(en() ? [["simple", "caseaa", t("簡化英文")]] : [], [["again", "shuffle", t("換一種說法")]]);
    PR.menu(at, H.map(([k, icon, label]) => ({ label, icon, fn: () => rewrite(ids, k) })).concat(["-", { label: t("自訂修改…"), icon: "pen", fn: async () => { const v = await PR.promptText({ title: t("自訂修改"), value: "", ok: t("修改"), placeholder: t("例如：先說這一步的輸入"), max: 400, at }); if (v && v.trim()) rewrite(ids, "", v.trim()); } }]));
  }
  const mark = () => qa(".tlk-l").forEach((l) => { const on = S.busy.has(l.dataset.l); l.classList.toggle("busy", on); l.inert = on; });  // 正在改寫的那幾句先不能打字
  async function rewrite(ids, how, text) {
    if (S.jobs.edit) return PR.toast(t("正在修改中"));
    leave(); await flush(); if (!S || !ready()) return;
    const mine = S, x = cur(), c = S.jobs.edit = new AbortController(); ids.forEach((id) => S.busy.add(id)); mark(); tools(null);
    try {
      const d = await PR.aiJob(url + "/edit", { id: x.id, lines: ids, how, text, model: model() }, { signal: c.signal });
      mine.busy.clear(); if (S !== mine || cur() !== x) return;
      const live = ids.filter((id) => find(id)); if (!live.length) return PR.toast(t("原本的句子已不在講稿中"));
      note(); live.slice(1).forEach((id) => PR.talkApply(x.parts, { op: "delete", at: id, lines: [] }));
      const p = partOf(live[0]), r = PR.talkApply(x.parts, { op: "replace", at: live[0], lines: d.lines.map((l) => { const o = Object.assign({}, l); delete o.id; return o; }) }); live.forEach((id) => { delete S.warn[id]; }); changed();
      if (S.edit && S.mode === "script") { const old = live.map((id) => q('[data-l="' + id + '"]')).filter(Boolean); if (old[0]) old[0].before(...r.ids.map((id) => lineNode(find(id)))); old.forEach((l) => l.remove()); refig(p); } else script();  // 別的句子正在打字：只換這幾句
      shine(r.ids); PR.toast(t("已修改"), { label: t("復原"), fn: () => S === mine && cur() === x && step(true) }, 4200);
    } catch (e) { if (e.name !== "AbortError") PR.toast(esc(e.message)); } finally { delete mine.jobs.edit; mine.busy.clear(); if (S === mine) mark(); }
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
      if (ls) { const f = ls.querySelectorAll(".tlk-fw").length, last = add_(lineHtml(ev.line), (n) => ls.append(n), "ink"); const all_ = spans(p); if (last && all_.length > f) { ls.classList.add("two"); const h = document.createElement("div"); h.innerHTML = figs(p); const nf = h.lastElementChild; nf.firstElementChild.classList.add("fall"); ls.append(nf); } ls.querySelectorAll(".tlk-fw").forEach((x, i) => { if (all_[i]) x.style.gridRow = all_[i].row; }); if (last) look(last); }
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
      delete S.jobs.check; join(x, d.parts); Object.assign(x, { fixes: d.fixes.filter((f) => (textOf(f.id, x) || {}).t === f.t), checked: d.checked, updated: d.updated }); const n = fixed(x).length;  // 校對的時候自己又改過的，用自己的
      if (JSON.stringify(x.parts) !== x._base) { S.dirty.add(x.id); draft(x); clearTimeout(saveT); saveT = setTimeout(flush, 600); }
      if (cur() === x) { repaint(); rail(); if (!auto && S.mode === "script") { S.side = "fix"; keep({ side: "fix" }); } side(); if (n && !auto && !S.edit) shine(fixed(x).slice(0, 1).map((f) => f.id)); }  // 自動校對：右邊正在看什麼就留著
      if (auto ? n && PR.talkIsOpen() && S.side !== "fix" : !n || S.side !== "fix") PR.toast(n ? t("校對完成，已修改 {n} 句", { n }) : t("校對完成，沒有需要修改的句子"), n ? { label: t("查看"), fn: () => { if (S === mine && cur() === x) { if (S.mode !== "script") mode("script"); S.side = "fix"; side(); } } } : null, 6000);
    } catch (e) { if (S === mine && e.name !== "AbortError") PR.toast(t("無法完成校對：{msg}", { msg: esc(e.message) })); } finally { delete mine.jobs.check; if (S === mine) head(); }
  }
  function unfix(id) {
    leave(); const x = cur(), i = (x.fixes || []).findIndex((f) => f.id === id), f = x.fixes[i], l = f && textOf(id); if (!f) return;
    if (l && l.t === f.t) { note(); l.t = f.was; if (f.was_z) l.z = f.was_z; }
    x.fixes.splice(i, 1); changed(); script(); side(); if (l) shine([id]);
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
      if (n) { n.classList.add("saying"); look(n); const r = n.getBoundingClientRect(), d = q(".tlk-doc").getBoundingClientRect(); if (r.top < d.top + 40 || r.bottom > d.bottom - 60) n.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" }); }
      synth.speak(u);
    };
    if (S) head(); next();
  }
  function stopSay() { if (!synthQ) return; synthQ = null; if (window.speechSynthesis) speechSynthesis.cancel(); qa(".saying").forEach((x) => x.classList.remove("saying")); if (S && el) head(); }
  const all = (from, only) => { const out = []; let on = !from; for (const p of cur().parts) { if (only && p.id !== only) continue; for (const x of p.lines) { if (x.id === from) on = true; if (on) out.push({ id: x.id, t: x.t, en: en() }); } if (on && p.next) out.push({ id: p.id + ":next", t: p.next.t, en: en() }); } return out; };

  /* ---------- 帶走：筆記、複製、字卡 ---------- */
  const mdOf = () => PR.talkMd(cur(), { zh: S.zh, id: PR.pid, words: t("發音"), head: [t("單字"), t("音標"), t("念法"), t("意思")] });
  const first = () => (lines(cur().parts)[0] || {}).t || "";
  async function toNote(at) {
    leave(); await flush();
    const m = (PR.state.paper || {}).meta || {}, r = at && at.getBoundingClientRect();
    try {
      const n = await PR.api("/api/notes", { method: "POST", body: { title: t("{t} 的講稿", { t: m.short_zh || m.title_zh || m.title_en || "" }) + (en() ? " · English" : ""), body: mdOf(), papers: [PR.pid] } });
      if (r && PR.flyTo) PR.flyTo({ left: r.left - 80, top: r.top + 40, width: 170, height: 210 }, "note:" + n.id, { text: (cur().one || "") + "\n" + PR.talkPlain(first()), title: true });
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
    PR.menu(at, [{ label: t("存成筆記"), icon: "notepen", fn: () => toNote(at) }, { label: t("複製講稿"), icon: "copy", fn: async () => { leave(); await navigator.clipboard.writeText(PR.talkText(x, { zh: S.zh })); PR.toast(t("已複製"), null, 1500); } },
      { label: t("朗讀語音"), icon: "volume", fn: () => voices(at) }, "-", { head: t("朗讀速度") }].concat([0.8, 0.92, 1, 1.15].map((r) => ({ label: r + "×", checked: rate() === r, fn: () => keep({ rate: r }) })), ["-", { label: t("新增講稿"), icon: "plus", fn: () => { leave(); flush().then(() => use(null)); } }, { label: t("刪除這份講稿"), icon: "trash", danger: true, fn: () => drop(x) }]));
  }
  function voices(at) {  // 系統裡有的聲音；換了馬上念一句聽聽看
    const l = en() ? "en" : "zh", now = PR.voiceFor && PR.voiceFor(l), list = PR.voicesOf ? PR.voicesOf(l).slice(0, 12) : [];
    if (!list.length) return PR.toast(t("這台電腦沒有可用的語音"));
    PR.menu(at, list.map((v) => ({ label: v.name.replace(/\s*\(.*?\)\s*$/, ""), count: esc(v.lang), checked: v === now, fn: () => { PR.setVoice(l, v.voiceURI); sayList([{ t: first() || (en() ? "This is the voice." : t("朗讀語音")), en: en() }]); } })));
  }
  function pick(at) {
    PR.menu(at, S.list.map((x) => ({ label: name(x), icon: x.lang === "en" ? "l-languages" : "talk", checked: x === cur(), count: esc(new Date(x.created).toLocaleString(PR.lang === "en" ? "en" : "zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false })), fn: () => { leave(); flush().then(() => use(x)); } })).concat(["-", { label: t("新增講稿"), icon: "plus", fn: () => { leave(); flush().then(() => use(null)); } }]));
  }
  async function drop(x) {
    Object.values(S.jobs).forEach((c) => c.abort()); leave(); await flush(); if (!S) return;
    const sheets = qa(".tlk-p").filter((p) => { const r = p.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; });
    try { await PR.api(url, { method: "POST", body: { op: "delete", id: x.id } }); } catch (e) { return PR.toast(esc(e.message)); }
    const gone = PR.crumple && sheets.length ? PR.crumple(sheets) : null; if (gone) await Promise.race([gone, new Promise((r) => setTimeout(r, 420))]);
    if (!S) return; undraft(x.id); S.list = S.list.filter((y) => y !== x); use(S.list[S.list.length - 1] || null);
    PR.toast(t("已刪除講稿"), { label: t("復原"), fn: async () => { try { const d = await PR.api(url, { method: "POST", body: { op: "restore", talk: x } }); if (!S) return; S.list = d.talks; use(S.list.find((y) => y.id === x.id) || null); } catch (e) { PR.toast(esc(e.message)); } } }, 7000);
  }
  function side() { if (!S) return; const b = q(".tlk-side"); if (!b) return; el.classList.toggle("noside", !S.side || !!S.making); if (S.side && !S.making && PR.tlk.side) PR.tlk.side.draw(b); head(); }
  const goLine = (id) => { if (S.mode !== "script") { S.mode = "script"; draw(); } S.at = id; const l = q('[data-l="' + id + '"]'); if (l) { qa(".tlk-l.at").forEach((x) => x.classList.remove("at")); l.classList.add("at"); shine([id]); } };

  PR.tlk = { get S() { return S; }, get el() { return el; }, get box() { return q(".tlk-b"); }, url, q, qa, cur, ready, lines, textOf, fixed, put, en, model, t, esc, ic, still, keep, pref, note, changed, flush, leave, apply, add, find, partOf, script, side: null, side_: side, check: () => check(), head, draw, goLine, shine, unfix, sayList, stopSay, toCards, mode, open };

  /* ---------- 滑鼠、鍵盤 ---------- */
  const inside = (e) => el && el.contains(e.target) && e.target.closest;
  document.addEventListener("pointerdown", (e) => { if (held || late.length) free(); if (inside(e)) held = e.target; }, true);
  for (const k of ["pointerup", "pointercancel", "blur"]) addEventListener(k, (e) => { if (k !== "blur" || e.target === window) setTimeout(free, 0); }, true);  // 放開之後的 click 先跑完
  let seen = null;
  document.addEventListener("mouseover", (e) => {
    if (!inside(e) || S.mode !== "script" || e.buttons) return;
    const l = e.target.closest(".tlk-l, .tlk-n"), ls = e.target.closest(".tlk-ls"); if (l && !S.making) look(l); if (seen !== ls) { if (seen && !synthQ) unlook(seen); seen = ls; }
    if (l && !(S.edit && S.edit.n.isConnected && document.activeElement === S.edit.n && !l.contains(S.edit.n))) tools(l); else if (!l && !e.target.closest(".tlk-tools, .tlk-ls")) tools(null);
  });
  document.addEventListener("wheel", (e) => { if (S && S.making && inside(e) && e.target.closest(".tlk-doc")) { const d = q(".tlk-doc"); S.making.follow = e.deltaY > 0 && d.scrollHeight - d.scrollTop - d.clientHeight < 60; } }, { passive: true });  // 自己捲了就不再跟；捲回最底下再繼續跟
  document.addEventListener("focusin", (e) => { if (inside(e) && e.target.dataset && e.target.dataset.f) { if (S.edit && S.edit.n !== e.target) leave(); enter(e.target); } });
  document.addEventListener("input", (e) => { if (!inside(e) || !e.target.dataset || !e.target.dataset.f || !ready() || (S.edit && S.edit.n === e.target)) return; enter(e.target); S.edit.was = kept(e.target); }, true);  // 保險：正在打字卻沒記著在改哪一句（剛存過檔、游標沒離開）
  document.addEventListener("focusout", (e) => { if (inside(e) && S && S.edit && S.edit.n === e.target) setTimeout(() => { if (S && S.edit && S.edit.n === e.target && document.activeElement !== e.target) leave(); }, 0); });
  document.addEventListener("submit", (e) => { if (!inside(e) || !e.target.closest(".tlk-form")) return; e.preventDefault(); const p = S.form; p.extra = q(".tlk-form textarea").value.trim(); keep({ set: p }); make({ lang: p.lang, min: p.min, read: p.read, kind: p.kind, extra: p.extra }); });
  document.addEventListener("click", (e) => {
    if (!inside(e)) return;
    const c = (s) => e.target.closest(s), a = c("[data-ta]"), m = c("[data-tm]"), l = c("[data-tl]"), r = c("[data-r]"), p = c("[data-tp]"), f = c("[data-tc] [data-v]"), w = c("[data-tw]"), wx = c("[data-twx]"), tip = c("[data-tip]"), pm = c("[data-pm]"), pa = c("[data-pa]");
    if (pm) return partMenu(pm, pm.dataset.pm); if (pa) return add(pa.dataset.pa);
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
    if ((l || p || w || wx || tip) && !ready() && !(p && S.making)) return;
    if (l) {
      const id = l.closest(".tlk-tools").dataset.for, k = l.dataset.tl, nx = /:next$/.test(id);
      if (k === "say") { const x = textOf(id); return x && sayList([{ id, t: x.t, en: en() }]); }
      if (k === "del") return remove(id);
      if (k === "add") return add(id);
      if (nx) return; leave();
      if (k === "wand") return wand(l, [id]);
      if (k === "ask") { S.at = id; S.quote = ""; qa(".tlk-l.at").forEach((x) => x.classList.remove("at")); q('[data-l="' + id + '"]').classList.add("at"); S.side = "chat"; side(); return PR.tlk.side.focus(); }
    }
    if (r && !r._drag) { const s = q('[data-p="' + r.dataset.r + '"]'); if (s) q(".tlk-doc").scrollTo({ top: s.offsetTop - 18, behavior: still() ? "auto" : "smooth" }); return; }
    if (p) { S.side = "page"; keep({ side: "page" }); side(); return PR.tlk.side.page(+p.dataset.tp, p.dataset.rect ? p.dataset.rect.split(",").map(Number) : null); }
    if (w || wx) { const id = (w || wx).closest("[data-l]").dataset.l; return fix(id, +(w ? w.dataset.tw : wx.dataset.twx), !!w); }
    if (tip) { const [s, why] = tip.dataset.tip.split(/[：:]\s*/); return PR.menu(tip, [{ head: tip.dataset.tip }, { label: t("加入字卡"), icon: "cards", fn: () => toCards([{ q: s.trim(), a: (why || tip.dataset.tip) + "\n\n" + PR.talkPlain((find(tip.closest("[data-l]").dataset.l) || {}).t) }], tip) }]); }
  });
  document.addEventListener("contextmenu", (e) => { if (!inside(e) || e.target.closest("[data-f]")) return; const r = e.target.closest(".tlk-r, .tlk-p > header"); if (!r) return; e.preventDefault(); partMenu({ x: e.clientX, y: e.clientY }, r.dataset.r || r.parentElement.dataset.p); });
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
      free(); all_.forEach((x) => { x.style.translate = ""; }); r.classList.remove("drag"); setTimeout(() => { r._drag = false; }, 0);
      if (to === from) return; leave(); note(); const [p] = cur().parts.splice(from, 1); cur().parts.splice(to, 0, p); changed(); script(); const s = q('[data-p="' + p.id + '"]'); if (s) q(".tlk-doc").scrollTo({ top: s.offsetTop - 18, behavior: "smooth" });
    };
    addEventListener("pointermove", mv); addEventListener("pointerup", up);
  });
  addEventListener("keydown", (e) => {
    if (!PR.talkIsOpen() || document.querySelector(".dialog-backdrop.open, .rv-wrap.open")) return;
    const own = () => e.stopImmediatePropagation(), done = () => { e.preventDefault(); own(); }, k = String(e.key).toLowerCase(), n = e.target, f = n.dataset && n.dataset.f, typing = !!(f || (n.matches && n.matches("textarea, input"))), M = e.metaKey || e.ctrlKey;
    if (PR.fluxHold) PR.fluxHold();
    if (e.isComposing || e.keyCode === 229) return own();  // 注音選字中：Esc、Enter、空白鍵都是輸入法的
    if ((PR.menuOpen && PR.menuOpen()) || document.querySelector(".confirm.open")) { if (!/^(escape|enter|tab|arrow\w+)$/.test(k)) own(); return; }  // 選單、確認框自己收這幾個鍵
    if (k === "escape") { done(); if (PR.tlk.side.hide() || !S) return; if (typing) return n.blur(); if (synthQ) return stopSay(); return close(); }
    if (M && !e.altKey && (k === "z" || (k === "y" && !e.metaKey))) {
      if (typing && (!f || (S.edit && raw(S.edit.n) !== S.edit.was))) return own();  // 正在打的字：瀏覽器自己的復原
      done(); return step(k === "z" && !e.shiftKey);
    }
    if (M && !e.altKey && !e.shiftKey && k === "s") { done(); leave(); if (f && n.isConnected && document.activeElement === n) enter(n); return void flush().then(() => S && !S.dirty.size && PR.toast(t("已儲存"), null, 1200)); }
    if (f && !M && !e.altKey) {
      own();
      if (k === "enter") {
        e.preventDefault(); if (f === "t" && !e.shiftKey) return split();
        const pid = f[0] === "p" && S.edit && S.edit.part; n.blur(); leave(); if (!pid) return;
        const l = (cur().parts.find((x) => x.id === pid) || { lines: [] }).lines[0]; return l ? spot(l.id) : void add(pid);  // 段名打完：接著寫第一句
      }
      if (k === "backspace" && f === "t" && getSelection().isCollapsed) {
        const at = PR.talkFind(cur().parts, S.edit && S.edit.id); if (!at) return;
        if (!raw(n)) { e.preventDefault(); const pv = cur().parts[at[0]].lines[at[1] - 1]; leave(true); if (pv) spot(pv.id); return; }
        if (!halves(n)[0] && merge()) return e.preventDefault();
      }
      if ((k === "arrowup" || k === "arrowdown") && !e.shiftKey && hop(n, k === "arrowup" ? -1 : 1)) e.preventDefault();
      return;
    }
    if (typing && k === "enter" && n.closest(".tlk-qf") && !e.shiftKey) { done(); return n.form.requestSubmit(); }
    if (typing && k === "enter" && M && n.closest(".tlk-my")) { done(); return PR.tlk.quiz.judge(); }
    if (typing && !M) return own();
    if (M) { if (!(/^[1-9wtkj,\\]$/.test(k) || k === "tab" || (e.shiftKey && /^[a[\]{}]$/.test(k)))) own(); return; }  // 分頁、⌘K、快速記事是外殼的；別的不往下傳（剪貼簿那幾個是瀏覽器自己做，不受影響）
    own(); if (e.altKey) return;
    if ((S.mode === "quiz" && PR.tlk.quiz.key(e)) || (S.mode === "drill" && PR.tlk.drill.key(e))) return e.preventDefault();
    if (/^[1-3]$/.test(k)) { e.preventDefault(); mode(["script", "quiz", "drill"][+k - 1]); } else if (k === " " && S.mode === "script" && ready()) { e.preventDefault(); if (synthQ) stopSay(); else sayList(all(S.at && find(S.at) ? S.at : "")); }
  }, true);
  PR.on("chat-model", () => { if (el && S && S.setup) { const b = q('[data-tc="model"]'); if (b) b.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x.dataset.v === model())); } });
  addEventListener("pagehide", () => { if (S) { leave(); flush(); } stopSay(); });  // 來不及送出去的有草稿（changed 寫的）
})(window.PR);
