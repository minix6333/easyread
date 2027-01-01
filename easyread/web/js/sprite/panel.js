/* 桌面精靈的面板：上面一排是「對這段字做什麼」，換一個就重做；中間是結果；下面是複製、取代、收起來，和接著問。
   等的時候液體從管子流下來、慢慢淹上來；第一個字到了就退下去，之後不留任何動畫在跑。
   工作從 electron/sprite.cjs 送來（{mode, text, image, how}）；做完的事也告訴角色一聲（mood），他才知道要煮、要講、要開心。 */
(function (PR) {
  "use strict";
  const $ = (s) => document.querySelector(s), t = PR.t, esc = PR.esc, D = window.foliSprite, call = (a, x) => (D ? D.call(a, x) : Promise.resolve(null)), ic = PR.spIcon, mood = (m, o) => call("mood", { m, ...o });
  const S = { mode: "", text: "", image: "", how: "", to: "", a: "", turns: [], busy: false, ctl: null, job: 0, id: "", diff: true, pin: false, wide: false, sized: false, cfg: {}, info: {}, say: null, kind: "en", err: "", sources: [], web: false, model: "" };
  const AI = new Set("translate explain word syntax sum polish write reply short formal check ask look see ocr tex table".split(" ")), FIX = new Set(["polish", "write", "short", "formal"]), LANG = new Set(["translate", "see", "write"]), FREE = new Set(["ask", "history", "find", "paper", "say", "pick"]);
  const act = (op, more) => PR.api("/api/sprite/act", { method: "POST", body: { op, ...more } }), isEn = (s) => { const k = PR.spKind(s); return k === "en" || k === "word"; };
  const btn = (a, icon, tip, cls, more) => '<button type="button" data-a="' + a + '" class="' + (cls || "") + '" title="' + esc(tip) + '" aria-label="' + esc(tip) + '"' + (more || "") + ">" + ic(icon) + "</button>";

  /* ---------- 上面那排、來源、下面那排 ---------- */
  function tabs() {
    const kind = S.image ? "image" : S.kind, set = PR.spTools(kind), mine = (S.cfg.tools || []).map((x) => "u:" + x.id), off = new Set(["shot", "timer", "home", "gear", "hide", "quit", "sheet", "history", "say", "ask"]); let list = set.main.filter((k) => !off.has(k)).slice(0, 5); if (S.mode && !list.includes(S.mode) && !FREE.has(S.mode)) list = list.slice(0, 4).concat(S.mode);
    $("#tabs").innerHTML = (S.text || S.image ? list.map((k) => '<button type="button" data-m="' + esc(k) + '" class="' + (k === S.mode ? "on" : "") + '" title="' + esc(PR.spName(k, S.cfg.tools)) + '" aria-label="' + esc(PR.spName(k, S.cfg.tools)) + '">' + PR.spIco(k, S.cfg.tools) + "</button>").join("") + (set.more.length || mine.length ? btn("more", "more", t("更多"), S.sheet ? "on" : "") : "") : '<b class="ttl">' + esc(PR.spName(S.mode, S.cfg.tools)) + "</b>");
    $("#wins").innerHTML = (S.text && !S.image ? btn("wide", "wide", t("左右並排"), S.wide ? "on" : "") : "") + btn("pin", "pin", S.pin ? t("取消固定") : t("固定在桌面"), S.pin ? "on" : "") + btn("close", "x", t("關閉（Esc）"));
  }
  function source() {
    const el = $("#src"); el.hidden = !(S.text || S.image) || S.mode === "word" || S.mode === "say" || S.mode === "paper"; if (el.hidden) return; if (S.image) { el.className = "pic"; el.innerHTML = '<img alt="" src="' + S.image + '">'; el.firstElementChild.onload = fit; return; }
    el.className = S.open || S.wide ? "open" : ""; if (document.activeElement !== el.firstElementChild) el.innerHTML = '<div class="tx" contenteditable="plaintext-only" spellcheck="false">' + esc(S.text) + '</div><div class="st">' + (isEn(S.text) ? btn("say-src", "say", t("朗讀原文")) : "") + btn("copy-src", "copy", t("複製原文")) + "</div>";
  }
  function foot() {
    const done = !S.busy && !!S.a, img = !!S.image, sel = S.how === "selection" && !img, out = FREE.has(S.mode) && S.mode !== "ask"; const f = $("#foot"); f.hidden = out; if (f.hidden) return;
    const keep = $("#q"), val = keep ? keep.value : "", had = document.activeElement === keep && keep;
    f.innerHTML = '<span class="ac">' + (LANG.has(S.mode) ? '<button type="button" class="lg" data-a="lang" title="' + t("目標語言") + '">' + esc(langName(S.to || S.auto)) + "</button>" : "") + (S.busy ? btn("stop", "stop", t("停止")) : (out ? "" : btn("copy", "copy", t("複製結果"), "", done ? "" : " disabled") + (FIX.has(S.mode) && sel ? btn("swap", "swap", t("取代原文"), "go", done ? "" : " disabled") : "") + (S.mode === "table" ? btn("tsv", "table", t("複製成試算表格式"), "", done ? "" : " disabled") : "") + (S.mode === "word" ? btn("card", "card", S.carded ? t("已在單字卡") : t("加入單字卡"), S.carded ? "on" : "", done ? "" : " disabled") : btn("sheet", "sheet", t("存成快速記事"), "", done ? "" : " disabled")) + (isEn(S.a) && S.mode !== "word" ? btn("say", "say", t("朗讀"), S.say ? "on" : "") : "") + btn("again", "again", t("重新產生"), "", done || S.err ? "" : " disabled"))) + "</span>" +
      (out ? "" : '<form class="askf"><input id="q" autocomplete="off" maxlength="2000" placeholder="' + esc(S.mode === "ask" && !S.turns.length ? t("輸入問題") : S.mode === "reply" && !S.a ? t("想表達的內容") : t("接著提問或要求修改")) + '">' + btn("web", "globe", S.web ? t("已開啟網頁搜尋") : t("網頁搜尋"), S.web ? "on" : "") + '<button type="submit" title="' + t("送出") + '" aria-label="' + t("送出") + '">' + ic("send") + "</button></form>");
    const q = $("#q"); if (q) { q.value = val; if (had) q.focus({ preventScroll: true }); }
  }
  const langName = (c) => ((S.info.langs || []).find((x) => x.id === c) || { name: t("自動") }).name;

  /* ---------- 結果的樣子 ---------- */
  let math = null; const needMath = (s) => { if (window.katex || math || !/\$|\\[([]/.test(s)) return; math = Promise.all(["css", "js"].map((x) => new Promise((ok) => { const e = x === "css" ? Object.assign(document.createElement("link"), { rel: "stylesheet", href: "/web/vendor/katex/katex.min.css" }) : Object.assign(document.createElement("script"), { src: "/web/vendor/katex/katex.min.js" }); e.onload = e.onerror = ok; document.head.append(e); }))).then(() => { math = null; paint(); }); };
  const md = (s, live) => { needMath(s); return PR.mdBlocks(s, { cite: false, xref: false, live }); }, sayB = (w) => '<button type="button" class="sb" data-say="' + esc(w) + '" title="' + t("朗讀（再按一次放慢）") + '" aria-label="' + t("朗讀") + '">' + ic("say") + "</button>";
  const TONE = { 主詞: "a", 動詞: "b", 受詞: "d", 補語: "c", 修飾: "e", 連接: "f", 子句: "g", 主词: "a", 动词: "b", 宾语: "d", 受词: "d", 补语: "c", 修饰: "e", 连接: "f" };
  const VIEW = {
    word() {
      const d = PR.spWord(S.a), w = S.text.trim(); if (S.a && !d.mean.length && !d.ex.length && !S.busy) return md(S.a);
      return '<div class="wd"><div class="h"><b>' + esc(w) + "</b>" + sayB(w) + "</div>" + (S.ph ? '<div class="ph"><span title="KK">' + esc("/" + S.ph.kk + "/") + '</span><span class="ipa" title="IPA">' + esc("/" + S.ph.ipa + "/") + "</span></div>" : "") + (d.mean.length ? '<p class="mean">' + (d.pos ? "<i>" + esc(d.pos) + "</i>" : "") + d.mean.map((m, i) => "<b class='" + (i ? "" : "x") + "'>" + esc(m) + "</b>").join("") + "</p>" : "") + (d.use ? '<p class="use">' + esc(d.use) + "</p>" : "") +
        d.ex.map(([en, zh]) => '<div class="ex"><p>' + tail(mark(en, w), en) + "</p>" + (zh ? "<small>" + esc(zh) + "</small>" : "") + "</div>").join("") + (d.col.length ? '<div class="chips">' + d.col.map((x) => chip(x)).join("") + "</div>" : "") + (d.rel.length ? '<div class="chips r">' + d.rel.map((x) => chip(x)).join("") + "</div>" : "") + "</div>";
    },
    syntax() {
      const d = PR.spSyntax(S.a); if (!d.bits.length) return S.busy ? "" : md(S.a);
      return '<div class="sx">' + d.bits.map(([k, en, zh], i) => '<span class="sb1 t-' + (TONE[k] || "e") + '" style="--i:' + i + '"><em>' + esc(k) + "</em><b>" + esc(en) + "</b><small>" + esc(zh) + "</small></span>").join("") + "</div>" + (d.zh ? '<p class="zh">' + esc(d.zh) + "</p>" : "") + (d.frame ? '<p class="nt">' + esc(d.frame) + "</p>" : "") + (d.gram ? '<div class="gm"><b>' + esc(d.gram[0]) + "</b>" + (d.gram[1] ? "<p>" + tail(esc(d.gram[1]), d.gram[1]) + "</p>" : "") + (d.gram[2] ? "<small>" + esc(d.gram[2]) + "</small>" : "") + "</div>" : "");
    },
    fix() {
      const d = PR.spSplit(S.a), same = S.diff && !S.busy && S.mode !== "write" && S.text && d.main.length < 6000 && PR.diffLike(S.text, d.main) > 0.35;
      return '<div class="fx">' + (same ? '<p class="df">' + PR.diffWords(S.text, d.main).replace(/\n/g, "<br>") + "</p>" : '<p class="pl">' + esc(d.main).replace(/\n/g, "<br>") + "</p>") + (!S.busy && S.mode !== "write" && S.text ? '<button type="button" class="tg" data-a="diff" title="' + (S.diff ? t("隱藏修改標記") : t("顯示修改標記")) + '">' + ic(S.diff ? "hide" : "look") + "</button>" : "") + "</div>" + (d.notes.length ? "<ul class='nts'>" + d.notes.map((n) => "<li>" + PR.md(n, { cite: false, xref: false }) + "</li>").join("") + "</ul>" : "");
    },
    tex: () => '<div class="tx1">' + (S.busy ? "" : md("$$" + S.a.replace(/^\s*\$+|\$+\s*$/g, "").trim() + "$$")) + "</div><pre>" + esc(S.a) + "</pre>", ocr: () => '<p class="pl">' + esc(S.a).replace(/\n/g, "<br>") + "</p>",
    see: () => md(S.a, S.busy), translate() { if (!S.wide && !S.image && S.both && !S.busy) { const a = S.text.split(/\n{2,}|\n(?=\S)/).filter((x) => x.trim()), b = S.a.split(/\n{2,}|\n(?=\S)/).filter((x) => x.trim()); if (a.length === b.length && a.length > 1) return a.map((x, i) => '<div class="bi"><small>' + esc(x) + "</small>" + md(b[i]) + "</div>").join(""); } return md(S.a, S.busy); },
  };
  const mark = (s, w) => { const x = esc(s), r = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/(e|y|es|s|ed|ing)$/i, ""); return r.length < 3 ? x : x.replace(new RegExp("\\b(" + r + "[a-z]*)", "i"), "<mark>$1</mark>"); };
  const tail = (h, say) => { const m = h.match(/^([\s\S]*\s)?(\S+)$/); return m ? (m[1] || "") + '<span class="nb">' + m[2] + sayB(say) + "</span>" : h + sayB(say); };  // 喇叭跟著最後一個字，不會自己掉到下一行
  const chip = (x) => { const m = x.match(/^([A-Za-z][A-Za-z' .\/~-]*[A-Za-z~])\s*(.*)$/); return m ? '<button type="button" data-look="' + esc(m[1]) + '" title="' + t("查詢這個詞") + '"><b>' + esc(m[1]) + "</b>" + (m[2] ? "<small>" + esc(m[2]) + "</small>" : "") + "</button>" : "<span>" + esc(x) + "</span>"; };
  let painted = 0, due = 0;
  function paint(now) {
    clearTimeout(due); due = 0; painted = performance.now(); const el = $("#ans"), stick = el.scrollHeight - el.scrollTop - el.clientHeight < 40; if (FREE.has(S.mode) && S.mode !== "ask") return fit();
    const body = S.a || S.mode === "word" ? (VIEW[FIX.has(S.mode) ? "fix" : S.mode] || (() => md(S.a, S.busy)))() : "";
    el.innerHTML = S.turns.map((x, i) => (i || x.asked ? '<p class="me">' + esc(x.q) + "</p>" : "") + '<div class="turn">' + x.h + "</div>").join("") + (S.asked ? '<p class="me">' + esc(S.asked) + "</p>" : "") + '<div class="now">' + body + "</div>" + (S.err ? '<p class="er">' + esc(S.err) + "</p>" : "") + (S.sources.length ? '<div class="so">' + S.sources.slice(0, 8).map((s) => '<a href="' + esc(s.url) + '" title="' + esc(s.title || s.url) + '">' + esc(s.domain || s.title) + "</a>").join("") + "</div>" : ""); if (stick && S.busy && S.turns.length) el.scrollTop = el.scrollHeight; fit();
  }
  const soon = () => { if (!due) due = setTimeout(paint, Math.max(0, 70 - (performance.now() - painted))); };

  /* ---------- 大小：跟著內容長高，自己拉過就不再動 ---------- */
  let fitT = 0, lastH = 0; function fit() { if (S.sized) return; clearTimeout(fitT); fitT = setTimeout(async () => { const a = $("#ans"), top = a.getBoundingClientRect().top, low = [...a.children].reduce((m, e) => Math.max(m, e.getBoundingClientRect().bottom), top), need = low - top + a.scrollTop + 15, chrome = innerHeight - a.clientHeight, want = Math.min(S.wide ? 460 : 540, Math.max(S.busy && !S.a ? 250 : 168, Math.ceil(chrome + need))), s = $("#sheet"), h = Math.max(want, s.hidden ? 0 : s.scrollHeight + 74); if ((h <= innerHeight && h > innerHeight - 6) || (S.busy && h < innerHeight)) return; lastH = h; await call("size", { h }); }, S.busy ? 90 : 30); }
  $("#grip").addEventListener("pointerdown", (e) => { const g = e.currentTarget, x0 = e.screenX - innerWidth, y0 = e.screenY - innerHeight; g.setPointerCapture(e.pointerId); S.sized = true; let wait = false; g.onpointermove = (m) => { if (wait) return; wait = true; call("size", { w: m.screenX - x0, h: m.screenY - y0 }).then(() => { wait = false; }); }; g.onpointerup = g.onpointercancel = () => { g.onpointermove = null; }; });

  /* ---------- 液體 ---------- */
  const W = (o) => '<svg class="' + o + '" viewBox="0 0 800 40" preserveAspectRatio="none"><path d="M0 20 Q50 2 100 20 T200 20 T300 20 T400 20 T500 20 T600 20 T700 20 T800 20 V40 H0Z"/></svg>'; $("#liq").innerHTML = '<div class="lv"><span>' + W("wb") + W("wa") + '</span><b></b></div><i></i><i></i><i></i><i></i><i></i>';
  const pour = (on) => { document.body.classList.toggle("pour", on); if (on) document.body.classList.remove("drain"); else if (document.body.classList.contains("wet")) { document.body.classList.add("drain"); setTimeout(() => document.body.classList.remove("drain", "wet"), 620); } if (on) document.body.classList.add("wet"); };

  /* ---------- 做事 ---------- */
  function stop() { if (S.ctl) S.ctl.abort(); S.ctl = null; if (S.busy) { S.busy = false; pour(false); mood("idle"); } }
  async function run(more) {
    stop(); hush(); const job = ++S.job, mine = (S.cfg.tools || []).find((x) => "u:" + x.id === S.mode), ask = (more && more.ask) || ""; S.busy = true; S.err = ""; S.sources = []; S.carded = false; if (!more || !more.turn) { S.a = ""; S.turns = []; S.asked = S.mode === "ask" ? ask : ""; }
    S.both = S.mode === "translate" && /\n/.test(S.text); tabs(); source(); foot(); paint(); pour(true); mood("think", { hold: S.mode === "word" || S.image ? "lens" : FIX.has(S.mode) ? "pen" : "" }); if (S.mode === "word") act("say", { text: S.text }).then((d) => { if (job === S.job && d.kk) { S.ph = d; soon(); } }, () => 0); const ctl = (S.ctl = new AbortController()); let first = true;
    const body = { mode: mine ? "custom" : S.mode, text: S.text, to: S.to || S.cfg.to || "", ask, model: S.cfg.model || "", web: S.web, again: !!(more && more.again) }; if (S.image) body.image = S.image; if (mine) Object.assign(body, { want: mine.want, name: mine.name, icon: mine.icon }); if (more && more.turn) body.turns = S.turns.map(({ q, a }) => ({ q, a }));
    try {
      const res = await fetch("/api/sprite", { method: "POST", signal: ctl.signal, headers: { "Content-Type": "application/json", "X-Token": PR.token }, body: JSON.stringify(body) }); if (!res.ok) throw new Error(((await res.json().catch(() => ({}))).error) || "HTTP " + res.status);
      await PR.readLines(res, (m) => { if (job !== S.job) return; if (m.to) S.auto = m.to; if (m.model) S.by = m.model; if (m.source) { if (!S.sources.some((x) => x.url === m.source.url)) S.sources.push(m.source); } if (m.t) { if (first) { first = false; pour(false); foot(); } S.a += m.t; soon(); } if (m.error) S.err = m.error; if (m.done) S.id = m.id || ""; }); if (job !== S.job) return;
      if (!S.a && !S.err) S.err = t("沒有收到回答，請再試一次"); S.busy = false; pour(false); if (S.err) mood("oops", { ms: 2200 }); else mood("done", { ms: 1500, hold: "" }); S.a = S.a.trim(); paint(); foot(); tabs();
    } catch (e) { if (e.name === "AbortError" || job !== S.job) return; S.busy = false; S.err = e.message; pour(false); mood("oops", { ms: 2200, hold: "" }); paint(); foot(); }
  }
  function follow(q) {
    q = q.trim(); if (!q || S.busy) return; if (S.mode === "ask" && !S.a) return run({ ask: q }); if (S.mode === "reply" && !S.a) return run({ ask: q }); if (!AI.has(S.mode) && !/^u:/.test(S.mode)) { S.mode = "ask"; return run({ ask: q }); }
    if (S.a) S.turns.push({ q: S.asked || PR.spName(S.mode, S.cfg.tools), a: S.a, asked: !!S.asked, h: ($("#ans .now") || {}).innerHTML || "" }); const was = S.mode; S.mode = "ask"; S.asked = q; S.a = ""; run({ ask: q, turn: true }); if (was !== "ask") tabs();
  }

  /* ---------- 朗讀：唸到哪個字亮到哪個字，角色的嘴巴跟著動 ---------- */
  function hush() { if (S.say) { const s = S.say; S.say = null; s.stop(); } mood("idle", { hold: "" }); }
  function speak(text, o) {
    o = o || {}; if (S.say) { S.say.stop(); S.say = null; if (o.toggle) { mood("idle", { hold: "" }); foot(); return; } } mood("talk", { hold: "horn" }); const list = o.list || [{ t: text }]; let at = 0;
    const end = () => { S.say = null; mood("idle", { hold: "" }); if (o.end) o.end(); foot(); }; S.say = PR.voice.speak(list, { rate: o.rate || 1, start: o.start, word: (k, i, n) => { const now = performance.now(), d = at ? Math.min(600, now - at) : 280; at = now; mood("word", { n: Math.max(2, Math.round(n / 2.2)), d }); if (o.word) o.word(k, i, n); }, end, error: (m) => { end(); PR.toast(esc(m)); } }); foot();
  }
  function reader() {  // 朗讀整段：一句一行，點哪一句從哪一句唸
    const parts = (S.text.match(/[^.!?。！？\n]+[.!?。！？]*["”』」)]*\s*|\n+/g) || [S.text]).map((x) => x.trim()).filter(Boolean), el = $("#ans"); S.rate = S.rate || 1; S.parts = parts; S.at = S.at || 0;  // i18n-ok 格式的欄位名
    el.innerHTML = '<div class="rd">' + parts.map((p, i) => '<span data-p="' + i + '">' + esc(p) + " </span>").join("") + '</div><div class="rc">' + btn("rd-go", S.say ? "stop" : "say", S.say ? t("停止") : t("播放"), "big") + [0.75, 1, 1.25, 1.5].map((r) => '<button type="button" data-rate="' + r + '" class="rt' + (r === S.rate ? " on" : "") + '">' + r + "×</button>").join("") + '<span class="grow"></span>' + btn("rd-v", "gear", t("選擇聲音")) + "</div>" + (PR.voice.state && PR.voice.state.supported && !PR.voice.state.ready ? '<div class="vd" data-voice-panel>' + PR.voice.html() + "</div>" : ""); fit();
  }
  function readFrom(i) {
    S.at = i; const list = S.parts.slice(i).map((x) => ({ t: x })), mark1 = (k, a, n) => { document.querySelectorAll(".rd .on").forEach((e) => { e.classList.remove("on"); e.textContent = S.parts[+e.dataset.p] + " "; }); const e = document.querySelector('.rd [data-p="' + (i + k) + '"]'); if (!e) return; const s = S.parts[i + k]; e.classList.add("on"); if (n) e.innerHTML = esc(s.slice(0, a)) + "<mark>" + esc(s.slice(a, a + n)) + "</mark>" + esc(s.slice(a + n)) + " "; S.at = i + k; if (!n) e.scrollIntoView({ block: "nearest", behavior: "smooth" }); };
    speak("", { list, rate: S.rate, start: (k) => mark1(k, 0, 0), word: mark1, end: () => { document.querySelectorAll(".rd .on").forEach((e) => e.classList.remove("on")); if (S.at >= S.parts.length - 1) S.at = 0; const b = $('[data-a="rd-go"]'); if (b) b.outerHTML = btn("rd-go", "say", t("播放"), "big"); } }); const b = $('[data-a="rd-go"]'); if (b) b.outerHTML = btn("rd-go", "stop", t("停止"), "big");
  }

  /* ---------- 不是 AI 的：記錄、文獻庫、論文 ---------- */
  const load = async (fn) => { const job = ++S.job; S.a = ""; S.err = ""; S.turns = []; S.asked = ""; $("#ans").innerHTML = ""; pour(true); mood("think", { hold: "lens" }); try { const d = await fn(); if (job !== S.job) return null; pour(false); mood("idle", { hold: "" }); return d; } catch (e) { if (job === S.job) { pour(false); mood("oops", { ms: 2000, hold: "" }); $("#ans").innerHTML = '<p class="er">' + esc(e.message) + "</p>"; fit(); } return null; } };
  async function records() { const d = await load(() => act("history")); if (!d) return; S.rows = d.items; $("#ans").innerHTML = d.items.length ? '<div class="hs">' + d.items.map((x, i) => '<div role="button" tabindex="0" data-h="' + i + '" style="--i:' + Math.min(i, 12) + '">' + (x.mode === "custom" ? ic(x.icon || "wand") : PR.spIco(x.mode)) + "<p><b>" + esc((x.text || x.ask || "").slice(0, 140)) + "</b><small>" + esc(PR.plain ? PR.plain(x.a).slice(0, 120) : x.a.slice(0, 120)) + "</small></p><time>" + esc(PR.relTime(x.t)) + "</time>" + '<button type="button" data-hx="' + esc(x.id) + '" title="' + t("刪除") + '" aria-label="' + t("刪除") + '">' + ic("trash") + "</button></div>").join("") + "</div>" : '<p class="em">' + t("沒有查詢記錄") + "</p>"; fit(); }
  async function search() { const d = await load(() => act("find", { q: S.text.slice(0, 160) })); if (!d) return; const rows = (d.items || []).flatMap((x) => (x.hits && x.hits.length ? x.hits : [{}]).slice(0, 2).map((h) => ({ x, h }))).slice(0, 14); $("#ans").innerHTML = rows.length ? '<div class="fd">' + rows.map(({ x, h }, i) => { const tx = h.snippet || "", [a, z] = h.mark || [0, 0], n = z - a; return '<button type="button" data-go="' + esc(x.kind === "note" ? "/note/" + x.id : x.kind === "sheet" ? "sheet" : "/read/" + x.id + (h.page ? "#page=" + h.page : "")) + '" style="--i:' + i + '"><b>' + esc(x.title || "") + (h.page ? "<i>p." + h.page + "</i>" : "") + "</b>" + (tx ? "<small>" + (n ? esc(tx.slice(0, a)) + "<mark>" + esc(tx.slice(a, a + n)) + "</mark>" + esc(tx.slice(a + n)) : esc(tx)) + "</small>" : "") + "</button>"; }).join("") + "</div>" : '<p class="em">' + t("文獻庫中沒有符合的內容") + "</p>"; fit(); }
  async function paper() {
    if (PR.spKind(S.text) === "url" && !/arxiv\.org|doi\.org/i.test(S.text)) { S.pp = { ref: S.text.trim() }; $("#ans").innerHTML = '<div class="pp"><b>' + esc(S.text.trim()) + '</b><div class="pa"><button type="button" class="bt" data-a="import">' + ic("inbox") + t("加入文獻庫") + "</button></div></div>"; pour(false); return fit(); }
    const d = await load(() => act("paper", { text: S.text })); if (!d) return; const p = d.paper; S.pp = d; $("#ans").innerHTML = '<div class="pp"><b>' + esc(p.t) + "</b><p>" + esc([(p.a || []).join(", "), p.v, p.y].filter(Boolean).join(" · ")) + (p.c ? "<i>" + t("被引用 {n} 次", { n: p.c }) + "</i>" : "") + "</p>" + (p.abs ? '<div class="ab">' + esc(p.abs) + "</div>" : "") + '<div class="pa">' + (d.have ? '<button type="button" class="bt" data-go="/read/' + esc(d.have) + '">' + ic("home") + t("開啟") + "</button>" : d.ref || p.arxiv || p.pdf ? '<button type="button" class="bt" data-a="import">' + ic("inbox") + t("加入文獻庫") + "</button>" : "") + (p.doi ? '<button type="button" class="bt q" data-link="https://doi.org/' + esc(p.doi) + '">' + ic("globe") + t("網頁") + "</button>" : "") + "</div></div>"; fit();
  }
  async function bring() { const d = S.pp || {}, p = d.paper || {}, ref = p.arxiv || d.ref || p.pdf; pour(true); mood("think"); try { const r = await PR.api("/api/import-url", { method: "POST", body: { ref, translate: false } }); pour(false); mood("done", { ms: 1600, say: t("已加入文獻庫") }); d.have = r.id; const b = $('[data-a="import"]'); if (b) b.outerHTML = '<button type="button" class="bt" data-go="/read/' + esc(r.id) + '">' + ic("home") + t("開啟") + "</button>"; } catch (e) { pour(false); mood("oops", { ms: 2200 }); PR.toast(esc(e.message)); } }

  /* ---------- 全部工具、語言（蓋在面板上的一張） ---------- */
  function sheet(kind) {
    const el = $("#sheet"); if (S.sheet === kind || !kind) { S.sheet = ""; el.hidden = true; return tabs(); } S.sheet = kind; el.hidden = false; const set = PR.spTools(S.image ? "image" : S.kind), off = new Set(["shot", "timer", "home", "gear", "hide", "quit", "history"]);
    el.innerHTML = kind === "lang" ? '<div class="ls">' + (S.info.langs || []).map((x) => '<button type="button" data-l="' + x.id + '" class="' + (x.id === (S.to || S.auto) ? "on" : "") + '">' + esc(x.name) + "</button>").join("") + "</div>" : '<div class="gd">' + set.main.concat(set.more, (S.cfg.tools || []).map((x) => "u:" + x.id)).filter((k, i, a) => !off.has(k) && a.indexOf(k) === i).map((k, i) => '<button type="button" data-m="' + esc(k) + '" style="--i:' + i + '">' + PR.spIco(k, S.cfg.tools) + "<span>" + esc(PR.spName(k, S.cfg.tools)) + "</span></button>").join("") + "</div>"; tabs(); fit();
  }

  /* ---------- 換一種、開始一件工作 ---------- */
  function go(mode, more) {
    if (S.sheet) sheet(""); stop(); hush(); S.mode = mode; S.err = ""; S.ph = mode === "word" ? null : S.ph; S.at = 0; document.body.dataset.mode = mode; if (mode === "sheet") { S.mode = "pick"; return keep(S.text); } if (AI.has(mode) && mode !== "ask" && !(mode === "reply" && !more) || /^u:/.test(mode)) return run(more);
    S.a = ""; S.turns = []; S.asked = ""; S.sources = []; S.job++; pour(false); tabs(); source(); foot(); $("#ans").innerHTML = ""; if (mode === "history") return records(); if (mode === "find") return search(); if (mode === "paper") return paper(); if (mode === "say") { PR.voice.refresh().then(() => { reader(); readFrom(0); }); return; } if (mode === "pick") return sheet("all"); fit(); const q = $("#q"); if (q) q.focus();
  }
  function job(j) {
    S.text = String(j.text || "").trim(); S.image = j.image || ""; S.how = j.how || ""; S.to = ""; S.auto = ""; S.open = false; S.sized = S.pin && S.sized; S.kind = PR.spKind(S.text); S.a = ""; S.parts = null; const el = $("#tank"); el.classList.remove("pop"); void el.offsetWidth; el.classList.add("pop");
    let m = j.mode === "auto" ? PR.spFirst(S.image ? "image" : S.kind) : j.mode || "translate"; if (!S.text && !S.image && !["ask", "history"].includes(m)) { S.mode = "ask"; tabs(); source(); foot(); $("#ans").innerHTML = '<p class="em">' + (j.trusted === false ? t("沒有讀取選取文字的權限。請先複製文字，再按快捷鍵。") + '<button type="button" class="bt q" data-a="access">' + t("開啟系統設定") + "</button>" : t("未選取文字")) + "</p>"; fit(); return; }
    if (j.blank) PR.toast(t("FOLI 沒有螢幕錄製權限，擷取的畫面可能只有桌面背景"), { label: t("開啟系統設定"), fn: () => call("screen") }, 9000); go(m);
  }

  /* ---------- 按鈕 ---------- */
  const plain = () => (FIX.has(S.mode) ? PR.spSplit(S.a).main : S.a), copied = (b) => { if (!b) return; const s = b.querySelector(".si"); if (s) { s.outerHTML = ic("ok"); setTimeout(foot, 1100); } };
  async function keep(text) { try { await act("sheet", { text }); mood("done", { ms: 1200, say: t("已存成快速記事") }); PR.toast(t("已存成快速記事")); } catch (e) { PR.toast(esc(e.message)); } }
  const noteText = () => (S.text ? S.text.split("\n").map((l) => "> " + l).join("\n") + "\n\n" : "") + plain();
  const DO = {
    close: () => { stop(); hush(); call("close"); }, pin: async () => { S.pin = !!(await call("pin", !S.pin)); document.body.classList.toggle("pinned", S.pin); tabs(); }, wide: () => { S.wide = !S.wide; document.body.classList.toggle("wide", S.wide); S.sized = false; call("size", { w: S.wide ? 780 : 440, h: S.wide ? 430 : innerHeight }).then(() => { tabs(); source(); paint(); }); }, more: () => sheet("all"), lang: () => sheet("lang"), stop: () => { stop(); paint(); foot(); },
    copy: (b) => { call("copy", plain()); copied(b); }, tsv: (b) => { call("copy", PR.spTsv(S.a)); copied(b); }, "copy-src": () => { call("copy", S.text); PR.toast(t("已複製")); }, swap: async () => { const r = await call("paste", plain()); if (r && r.copied) PR.toast(t("已複製，請手動貼上")); else mood("done", { ms: 1200 }); }, again: () => run({ again: true, ask: S.asked || "", turn: !!S.turns.length }), web: () => { S.web = !S.web; foot(); }, diff: () => { S.diff = !S.diff; paint(); },
    say: () => speak(PR.plain ? PR.plain(plain()) : plain(), { toggle: !!S.say }), "say-src": () => speak(S.text, { toggle: !!S.say }), sheet: () => keep(noteText()), import: bring, access: () => call("access"), "rd-go": () => { if (S.say) { hush(); reader(); } else readFrom(S.at || 0); }, "rd-v": () => PR.voice.setup(),
    card: async () => { const d = PR.spWord(S.a), a = [S.ph ? "/" + S.ph.kk + "/" : "", (d.pos ? "*" + d.pos + "* " : "") + d.mean.join("；"), d.use, ...d.ex.slice(0, 2).map(([e, z]) => "- " + e + (z ? "\n  " + z : ""))].filter(Boolean).join("\n\n"); try { await act("card", { w: S.text.trim(), a }); S.carded = true; mood("love", { ms: 1400 }); PR.toast(t("已加入單字卡")); foot(); } catch (e) { PR.toast(esc(e.message)); } },  // i18n-ok 格式的欄位名
  };
  let slow = { w: "", at: 0 };
  document.addEventListener("click", (e) => {
    const b = e.target.closest("button, a, [data-h], [data-p]"); if (!b) return; const d = b.dataset; if (b.tagName === "A") { e.preventDefault(); return call("link", b.href); }
    if (d.hx) { e.stopPropagation(); return act("forget", { id: d.hx }).then(records, (x) => PR.toast(esc(x.message))); } if (d.h != null) { const x = S.rows[+d.h]; S.text = x.text || ""; S.kind = PR.spKind(S.text); S.image = ""; S.mode = x.mode === "custom" ? "ask" : x.mode; S.a = x.a; S.to = x.to || ""; S.asked = x.mode === "ask" ? x.ask || "" : ""; S.turns = []; S.how = ""; if (S.mode === "word") act("say", { text: S.text }).then((p) => { S.ph = p; paint(); }, () => 0); tabs(); source(); foot(); return paint(); }
    if (d.p != null) return readFrom(+d.p); if (d.rate) { S.rate = +d.rate; const on = !!S.say, k = S.at; hush(); reader(); if (on) readFrom(k); return; } if (d.l) { S.to = d.l; sheet(""); return run(); } if (d.look) { S.text = d.look; S.kind = "word"; return go("word"); } if (d.go) return call("main", d.go); if (d.link) return call("link", d.link); if (d.say) { const s = slow.w === d.say && Date.now() - slow.at < 9000 && !slow.s; slow = { w: d.say, at: Date.now(), s }; return speak(d.say, { rate: s ? 0.62 : 1 }); }
    if (d.m) return go(d.m); if (d.a && DO[d.a]) DO[d.a](b);
  });
  document.addEventListener("submit", (e) => { e.preventDefault(); const q = $("#q"), v = q.value; q.value = ""; follow(v); });
  $("#src").addEventListener("focusin", () => { S.open = true; $("#src").classList.add("open"); fit(); }); $("#src").addEventListener("focusout", () => { const x = $("#src .tx"); if (!x) return; const v = x.innerText.trim(); if (v && v !== S.text) { S.text = v; S.kind = PR.spKind(v); S.how = ""; if (AI.has(S.mode) && S.mode !== "ask") run(); else if (S.mode === "find") search(); } }); $("#src").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); e.target.blur(); } });
  document.addEventListener("keydown", (e) => { const typing = /INPUT|TEXTAREA/.test(e.target.tagName) || e.target.isContentEditable; if (e.key === "Escape") { if (S.sheet) return sheet(""); return DO.close(); } if (typing || e.isComposing) return; if ((e.metaKey || e.ctrlKey) && e.key === "c" && !String(getSelection())) return DO.copy($('[data-a="copy"]')); if (/^[1-6]$/.test(e.key) && !e.metaKey && !e.ctrlKey) { const b = $("#tabs").querySelectorAll("[data-m]")[+e.key - 1]; if (b) b.click(); } else if (e.key === "Enter" && $("#q")) { e.preventDefault(); $("#q").focus(); } else if (e.key === "p" && !e.metaKey && !e.ctrlKey) DO.pin(); });
  if (PR.on) PR.on("voice", () => { if (S.mode === "say" && !S.say) reader(); });

  /* ---------- 開始 ---------- */
  async function start() {
    try { const r = await fetch("/api/sprite"), d = await r.json(); PR.token = d.token; S.info = d; S.web = false; } catch (_) { S.err = t("無法連線到 FOLI"); } S.cfg = (await call("config")) || {}; PR.voice.refresh();
    if (D) D.on((m) => { if (m.k === "job") job(m.job); if (m.k === "away") { stop(); hush(); } if (m.k === "config") { S.cfg = m.cfg; tabs(); } }); call("ready");
  }
  PR._panel = { S, job, go, run, follow, sheet, DO }; start();
})(window.PR);
