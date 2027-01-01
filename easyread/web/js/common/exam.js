/* 考卷：AI 從一份、好幾份或整個分類的文件出題（後端 exam.py），像真的考卷一樣在紙上寫，交卷後一支紅筆一題一題改下來，最後把分數寫在右上角。
   - PR.openExam({docs: [id], title})：先挑幾題、哪些題型、多難；下面一疊是以前考過的，點了打開。
   - 作答：點選項，那個字母用鉛筆寫進題目前面的括號；是非寫 ○ ✕；簡答寫在橫線上。數字鍵 1–4、O、X 也行，↑↓ 換題。邊寫邊存，關掉再開接著寫。
   - 改完：每一題看得到為什麼、在第幾頁（點了跳過去）；錯的可以做成複習卡、單獨再考一次。
   一筆一筆的字是自己畫的路徑（GLYPH），用 stroke-dash 寫出來。PR.examKey 是純函式（tests/test_exam.cjs）。 */
(function (PR) {
  "use strict";
  /* 一題按了什麼鍵 → 作答變成什麼（不認得的鍵回 undefined） */
  PR.examKey = function (q, now, key) {
    const k = String(key).toLowerCase(), i = "1234567890".includes(k) ? +k - 1 : k.length === 1 ? k.charCodeAt(0) - 97 : -1;
    if (q.k === "tf") return { o: true, 1: true, t: true, x: false, 2: false, f: false }[k];
    if (q.k === "short" || i < 0 || i >= (q.opts || []).length) return undefined;
    if (q.k === "choice") return i;
    const set = new Set(Array.isArray(now) ? now : []); if (set.has(i)) set.delete(i); else set.add(i);
    return Array.from(set).sort((a, b) => a - b);
  };
  if (!PR.$ || !document.body) return;
  const t = PR.t, esc = PR.esc, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const GLYPH = { A: "M4.500 20.500C7 14 9.500 8 12 3.500c2.300 5 4.500 11 7 17M7.500 14.500c3-.6 6-.7 9-.4", B: "M6 4c-.3 5.500-.3 11 0 16.500M6 4.500c5-1.800 10-.5 9.600 3.500-.3 3-4.600 4-9 4.200 6-.4 11 .6 10.900 4.300-.1 4-6.500 5-11.500 4.200", C: "M18.500 6.500C15 2.800 8 3.500 5.800 9.500 3.600 15.500 7.500 21 13 20.500c2.500-.2 4.500-1.200 6-2.900", D: "M6 4c-.4 5.500-.4 11 0 16.500M5.500 4.300C13 2.500 19.500 6 19.300 12.500 19 18.800 12.500 21.500 5.800 20.300", E: "M17.500 4.300C13.500 3.800 9.500 4 6 4.300c-.4 5.300-.4 10.800 0 16.200 4 .4 8 .3 12-.3M6 12c3.500-.3 6.500-.4 10-.2", F: "M17.500 4.300C13.500 3.800 9.500 4 6 4.300c-.4 5.300-.4 10.800 0 16.200M6 12c3.500-.3 6.500-.4 10-.2",
    O: "M12 3.500C6.500 3.300 3.300 8 3.600 12.600c.3 4.800 4 8 8.600 7.900 5-.1 8.500-4 8.300-8.700C20.300 7 16.800 3.200 11.500 3.900", X: "M5 5c4.800 4.500 9.500 9.500 14.200 14.700M19 4.500C14.300 9.300 9.500 14.300 4.800 19.700", ok: "M3.500 13c2.200 2 4 4.200 5.600 6.800C12.500 13 16.500 7.500 21.500 3.500", half: "M12 4.500C9.500 9.500 6.500 14.500 3.500 19.500c5.500.5 11.500.4 17.300-.2C18 14 15 9 11.800 4.500",
    0: "M20 5C9 5 5 18 5.500 31c.5 14 6 24 15 24 10 0 15-11 14.600-26C34.700 14 30 4 19 6", 1: "M12 14C17 11 20 8 23 4c-1 17-1.500 34-1.500 51", 2: "M7 16C9 6 17 3 24 5c9 3 10 12 4 21C22 35 13 45 6 54c9-1.500 19-2 30-1", 3: "M8 9C15 3 28 3 31 11c2.500 8-5 14-14 16 10-.5 19 4 18 14-1 11-17 17-29 10", 4: "M24 5C17 17 10 28 4 38c10 .5 21 .5 33-.5M28 22c-1 11-1.500 22-1.500 34", 5: "M33 6C25 6.500 18 6.500 11 6.500 10 14 9 20 8 27c9-5 25-4 26.500 10C36 52 18 60 5 50", 6: "M29 6C16 10 6 24 6 38c0 13 8 18 16 17 9-1 14-8 13-16C34 30 24 27 16 31 11 33 8 38 7 42", 7: "M5 8c10 .5 20 .5 30-.5C27 22 20 38 16 56", 8: "M30 13C27 4 12 3 10 13c-2 10 23 14 24 27 1 14-22 19-27 7C3 36 24 30 29 20c2-3 2-5 1-7", 9: "M32 20C32 8 22 3 14 7 5 12 5 25 14 28c9 3 17-3 18-11 1 14-1 27-8 39" };
  const md = (x) => (PR.md ? PR.md(x || "", { cite: false, xref: false }) : esc(x || "")), mathy = () => (PR.mathReady ? PR.mathReady() : Promise.resolve());  // 文獻庫那一頁平常不載公式，要考的時候才載
  const ink = (g, cls, box, delay) => '<svg class="xi ' + (cls || "") + '" viewBox="' + (box || "0 0 24 24") + '" aria-hidden="true">' + GLYPH[g].split(/(?=M)/).map((d, i) => '<path pathLength="1" d="' + d + '" style="--d:' + ((delay || 0) + i * 0.16).toFixed(2) + 's"/>').join("") + "</svg>";
  const L = "ABCDEF", KIND = { choice: t("單選"), multi: t("多選"), tf: t("是非"), short: t("簡答") }, LEVEL = { easy: t("基礎"), mid: t("中等"), hard: t("進階") };
  let el = null, S = null;  // S：{docs, title, d: 考卷, at: 第幾題, t0, ctrl, saved}
  const O = PR.ls.get("foli-exam", { n: 10, kinds: ["choice", "tf", "short"], level: "mid" });

  PR.examOpen = () => !!el;
  PR.openExam = function (o) {
    if (el || PR.store && PR.store.mode === "static") return;
    S = { docs: (o && o.docs) || [], title: (o && o.title) || "", d: null, at: 0, ctrl: null };
    el = PR.el("div", { id: "exam", class: "xm", role: "dialog", "aria-modal": "true", "aria-label": t("測驗") }, '<div class="xm-s"></div>');
    document.body.append(el); document.body.classList.add("exam-on");
    requestAnimationFrame(() => el && el.classList.add("on"));
    if (o && o.id) load(o.id); else setup();
  };
  async function close() {
    if (!el) return;
    if (S.ctrl) S.ctrl.abort();
    clearInterval(S.tick); await save(true);
    const e = el; el = null; S = null; document.body.classList.remove("exam-on"); e.classList.remove("on"); setTimeout(() => e.remove(), still() ? 0 : 260);
    if (PR.emit) PR.emit("exam");
  }
  const X = '<button type="button" class="xm-x" data-xm="x" title="' + t("关闭") + '">' + PR.icon("x") + "</button>";

  /* ---------- 出題之前 ---------- */
  async function setup() {
    const seg = (k, list) => '<div class="seg">' + list.map(([v, l]) => '<button type="button" data-xo="' + k + '" data-v="' + v + '" class="' + (String(O[k]) === String(v) ? "on" : "") + '">' + l + "</button>").join("") + "</div>";
    el.firstChild.innerHTML = X + '<section class="xm-new"><div class="xm-pile"></div><h2>' + esc(S.title || t("建立測驗")) + "</h2>" +
      '<div class="xm-r"><span>' + t("題數") + "</span>" + seg("n", [[5, 5], [10, 10], [15, 15], [20, 20]]) + "</div>" +
      '<div class="xm-r"><span>' + t("題型") + '</span><div class="xm-k">' + Object.entries(KIND).map(([k, l]) => '<button type="button" data-xk="' + k + '" class="' + (O.kinds.includes(k) ? "on" : "") + '">' + l + "</button>").join("") + "</div></div>" +
      '<div class="xm-r"><span>' + t("難度") + "</span>" + seg("level", Object.entries(LEVEL)) + "</div>" +
      '<input class="input xm-f" placeholder="' + t("指定範圍（選填）") + '" maxlength="200"><button type="button" class="btn accent xm-go" data-xm="make">' + PR.icon("wand", "sm") + t("產生題目") + "</button></section>" + '<section class="xm-old"></section>';
    try {
      const all = (await PR.api("/api/exams")).items || [], mine = S.docs.length ? all.filter((x) => (x.docs || []).some((d) => S.docs.includes(d))) : all;
      if (!el || !mine.length || S.d) return;
      el.querySelector(".xm-old").innerHTML = mine.slice(0, 24).map((x, i) => '<div class="xo" data-xe="' + x.id + '" role="button" tabindex="0" style="--r:' + ((i * 53) % 7 - 3) + 'deg"><i>' + (x.graded ? score(x.score) : '<em>' + t("已作答 {a}/{b}", { a: x.done, b: x.n }) + "</em>") + "</i><b>" + esc(x.title) + "</b><small>" + t("{n} 題", { n: x.n }) + "　" + esc(PR.relTime(x.created)) + '</small><button type="button" class="hv" data-xd="' + x.id + '" title="' + t("删除") + '">' + PR.icon("trash", "sm") + "</button></div>").join("");
    } catch (e) { /* 沒有以前的：不顯示 */ }
  }
  const score = (n) => '<span class="xs">' + String(n).split("").map((c, i) => ink(c, "red", "0 0 40 60", i * 0.22)).join("") + '<svg class="xi red xu" viewBox="0 0 124 14"><path pathLength="1" style="--d:' + String(n).length * 0.22 + 's" d="M2 4c40-3 80-3 120 0"/><path pathLength="1" style="--d:' + (String(n).length * 0.22 + 0.16) + 's" d="M8 11c35-3 70-3 108-.5"/></svg></span>';

  async function make() {
    const focus = el.querySelector(".xm-f").value.trim(); S.ctrl = new AbortController();
    el.firstChild.innerHTML = X + '<div class="xm-print"><div class="xm-p"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div></div><p class="xm-w">' + t("產生題目中") + '</p>';
    const ready = mathy();
    try { S.d = await PR.aiJob("/api/exams", { docs: S.docs, n: O.n, kinds: O.kinds, level: O.level, focus }, { signal: S.ctrl.signal, on: (e) => { const w = el && el.querySelector(".xm-w"); if (w && e.model) w.textContent = t("{m} 產生題目中", { m: e.model }); } }); await ready; if (el) sheet(true); }
    catch (e) { if (e.name !== "AbortError" && el) { PR.toast(t("無法產生題目：{msg}", { msg: esc(e.message) })); setup(); } }
  }
  async function load(id) { try { const [d] = await Promise.all([PR.api("/api/exams/" + id), mathy()]); if (!el) return; S.d = d; sheet(); } catch (e) { PR.toast(esc(e.message)); setup(); } }

  /* ---------- 考卷 ---------- */
  const got = (i) => (S.d.answers || {})[i], open = () => !S.d.graded;
  const brack = (q, i, anim) => { const a = got(i), g = q.k === "tf" ? (a === true ? "O" : a === false ? "X" : "") : q.k === "choice" ? (Number.isInteger(a) ? L[a] : "") : q.k === "multi" ? (a || []).map((k) => L[k]).join("") : ""; return '<span class="xb">（<span class="xg' + (anim ? " an" : "") + '">' + g.split("").map((c, k) => ink(c, "pencil", null, anim ? k * 0.1 : 0)).join("") + "</span>）</span>"; };  // i18n-ok 標點
  function body(q, i) {
    const r = (S.d.result || {})[i], a = got(i);
    if (q.k === "short") return (open() ? '<textarea class="xt" rows="3" data-xa="' + i + '" placeholder="">' + esc(a || "") + "</textarea>" : '<div class="xt done">' + (esc(a || "") || "　") + "</div>");
    const opts = q.k === "tf" ? [] : q.opts;
    return opts.length ? '<div class="xp">' + opts.map((o, k) => { const on = q.k === "choice" ? a === k : (a || []).includes(k), right = q.k === "choice" ? q.a === k : q.a.includes(k); return '<button type="button" data-xi="' + i + '" data-v="' + k + '" class="' + (on ? "on" : "") + (r ? (right ? " right" : on ? " wrong" : "") : "") + '"' + (open() ? "" : " disabled") + '><i>' + L[k] + "</i><span>" + md(o) + "</span></button>"; }).join("") + "</div>"
      : '<div class="xp tf">' + [[true, "O"], [false, "X"]].map(([v, g]) => '<button type="button" data-xi="' + i + '" data-v="' + v + '" class="' + (a === v ? "on" : "") + (r ? (q.a === v ? " right" : a === v ? " wrong" : "") : "") + '"' + (open() ? "" : " disabled") + ">" + ink(g, "now") + "</button>").join("") + "</div>";
  }
  const why = (q, i) => { const r = (S.d.result || {})[i]; return !r ? "" : '<div class="xw">' + (r.say ? '<p class="say">' + md(r.say) + "</p>" : "") + (q.k === "short" ? "<p><b>" + t("參考答案") + "</b>" + md(q.a) + "</p>" : "") + (q.why ? "<p>" + md(q.why) + "</p>" : "") + (q.p ? '<a href="/read/' + q.d + "#page=" + q.p + '" data-xg="' + q.d + "|" + q.p + '">' + PR.icon("doc", "sm") + t("第 {page} 頁", { page: q.p }) + "</a>" : "") + "</div>"; };
  const tick = (s) => (s >= 1 ? "ok" : s > 0 ? "half" : "X");
  function item(q, i) { const r = (S.d.result || {})[i]; return '<li class="xq' + (i === S.at ? " at" : "") + (r ? (r.s >= 1 ? " xgood" : " xbad") : "") + '" data-q="' + i + '"><span class="xm-m">' + (r ? ink(tick(r.s), "red") : "") + '</span><div class="xh">' + (q.k === "short" ? "" : brack(q, i)) + "<b>" + (i + 1) + ".</b><div>" + md(q.q) + (q.k === "multi" ? "<em>" + t("（多選）") + "</em>" : "") + "</div></div>" + body(q, i) + why(q, i) + "</li>"; }
  function sheet(fresh) {
    const d = S.d; S.t0 = Date.now() - (d.secs || 0) * 1000; S.at = Math.max(0, d.items.findIndex((_, i) => got(i) === undefined || got(i) === "")); if (!open()) S.at = -1;
    el.firstChild.innerHTML = X + '<div class="xm-desk"><article class="xm-p' + (fresh && !still() ? " fresh" : "") + '"><header><div><h1>' + esc(d.title) + "</h1><p>" + t("{n} 題", { n: d.items.length }) + "　" + (LEVEL[d.level] || "") + '</p></div><div class="xm-sc">' + (d.graded ? score(d.score) : "") + '</div></header><ol class="xl">' + d.items.map(item).join("") + '</ol></article></div><footer class="xm-bar"></footer>';
    bar(); clearInterval(S.tick); if (open()) S.tick = setInterval(() => { if (!document.hidden) clock(); }, 1000);
    if (fresh) { const f = el.querySelector(".xq"); if (f) setTimeout(() => el && focusQ(0, true), 700); }
  }
  const secs = () => Math.round((Date.now() - S.t0) / 1000), mmss = (s) => Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0");
  const clock = () => { const c = el && el.querySelector(".xm-t"); if (c) c.textContent = mmss(secs()); };
  const done = () => S.d.items.filter((_, i) => { const a = got(i); return a !== undefined && a !== "" && !(Array.isArray(a) && !a.length); }).length;
  function bar() {
    const b = el.querySelector(".xm-bar"), d = S.d, n = d.items.length; if (!b) return;
    const wrong = d.graded ? d.items.filter((_, i) => ((d.result || {})[i] || {}).s < 1).length : 0;
    b.innerHTML = open() ? '<span class="xm-n">' + d.items.map((q, i) => '<i data-xj="' + i + '" class="' + (got(i) === undefined || got(i) === "" ? "" : "on") + (i === S.at ? " at" : "") + '" title="' + (i + 1) + '"></i>').join("") + '</span><span class="xm-t">' + mmss(secs()) + '</span><button type="button" class="btn accent" data-xm="hand">' + PR.icon("send", "sm") + t("提交") + "</button>"
      : '<span class="xm-t">' + mmss(d.secs || 0) + "</span>" + (wrong ? '<button type="button" class="btn line" data-xm="cards">' + PR.icon("l-brain", "sm") + t("錯題加入複習卡") + '</button><button type="button" class="btn line" data-xm="wrong">' + PR.icon("restore", "sm") + t("重做錯題") + "</button>" : "") + '<button type="button" class="btn line" data-xm="again">' + PR.icon("redo", "sm") + t("重新作答") + '</button><button type="button" class="btn accent" data-xm="new">' + PR.icon("plus", "sm") + t("建立新測驗") + "</button>";
  }
  function focusQ(i, quiet) {
    const n = S.d.items.length; if (i < 0 || i >= n) return; S.at = i;
    el.querySelectorAll(".xq").forEach((x) => x.classList.toggle("at", +x.dataset.q === i));
    const q = el.querySelector('.xq[data-q="' + i + '"]'), r = q.getBoundingClientRect(), v = el.querySelector(".xm-desk"); if (r.top < 90 || r.bottom > innerHeight - 110) v.scrollTo({ top: v.scrollTop + r.top - Math.max(100, (innerHeight - r.height) / 2 - 20), behavior: still() ? "auto" : "smooth" });
    const ta = q.querySelector("textarea"); if (ta && !quiet) ta.focus({ preventScroll: true }); else if (document.activeElement && document.activeElement.matches("textarea")) document.activeElement.blur();
    bar();
  }
  let timer = 0;
  function set(i, v) { S.d.answers = S.d.answers || {}; if (v === undefined) delete S.d.answers[i]; else S.d.answers[i] = v; clearTimeout(timer); timer = setTimeout(save, 700); }
  async function save(now) { clearTimeout(timer); if (!S || !S.d || !open() || !S.d.id) return; const d = S.d; await PR.api("/api/exams/" + d.id, { method: "POST", body: { answers: d.answers || {}, secs: secs() } }).catch((e) => { if (!now) PR.toast(esc(e.message)); }); }
  function pick(i, v) {
    const q = S.d.items[i], now = got(i), next = q.k === "multi" ? PR.examKey(q, now, String(v + 1)) : now === v ? undefined : v;
    set(i, next); S.at = i;
    const li = el.querySelector('.xq[data-q="' + i + '"]'); li.querySelector(".xp").outerHTML = body(q, i); li.querySelector(".xb").outerHTML = brack(q, i, true);
    el.querySelectorAll(".xq").forEach((x) => x.classList.toggle("at", x === li)); bar();
    if (q.k !== "multi" && next !== undefined && i + 1 < S.d.items.length && got(i + 1) === undefined) setTimeout(() => el && S && S.at === i && focusQ(i + 1, S.d.items[i + 1].k !== "short"), 420);
  }

  /* ---------- 交卷、批改 ---------- */
  async function hand() {
    const left = S.d.items.length - done();
    if (left && !(await PR.confirm({ title: t("尚有 {n} 題未作答", { n: left }), body: "", ok: t("提交"), at: el.querySelector('[data-xm="hand"]') }))) return;
    clearInterval(S.tick); clearTimeout(timer); S.ctrl = new AbortController(); el.classList.add("grading"); el.querySelector(".xm-bar").innerHTML = '<span class="xm-t">' + t("批改中") + '</span><i class="orb busy"></i>';
    const d = S.d, marked = {}; let queue = Promise.resolve();
    const draw = (res) => { for (const k of Object.keys(res).sort((a, b) => a - b)) if (!marked[k]) { marked[k] = res[k]; queue = queue.then(() => mark(+k, res[k])); } };
    try {
      const out = await PR.aiJob("/api/exams/" + d.id + "/grade", { answers: d.answers || {}, secs: secs() }, { signal: S.ctrl.signal, on: (e) => { if (e.part) draw(e.part); } });
      if (!el) return;
      draw(out.result); await queue; if (!el) return;
      S.d = out; S.at = -1; await write(out.score); pen(null); el.classList.remove("grading");
      el.querySelectorAll(".xq").forEach((li) => { const i = +li.dataset.q, h = document.createElement("div"); h.innerHTML = item(out.items[i], i); const n = h.firstChild; li.className = n.className; li.querySelector(".xp, .xt").replaceWith(n.querySelector(".xp, .xt")); const w = n.querySelector(".xw"); if (w) li.append(w); });
      bar(); if (out.score >= 90 && PR.burst) PR.burst(el.querySelector(".xm-sc").getBoundingClientRect(), { n: 26 });
    } catch (e) { if (e.name !== "AbortError" && el) { PR.toast(t("批改失敗：{msg}", { msg: esc(e.message) })); pen(null); el.classList.remove("grading"); sheet(); } }
  }
  function pen(at) {
    let p = el.querySelector(".xm-pen"); if (!at) { if (p) p.remove(); return Promise.resolve(); }
    const v = el.querySelector(".xm-desk"), o = v.getBoundingClientRect();
    if (!p) { p = PR.el("div", { class: "xm-pen" }, '<svg viewBox="0 0 60 150"><path class="b" d="M22 12h16l3 96-11 34-11-34z"/><path class="t" d="m19 108 11 34 11-34z"/><path class="n" d="m27 133 3 9 3-9z"/><path class="c" d="M21 12a9 9 0 0 1 18 0v16H21z"/></svg>'); v.append(p); p._x = o.width; p._y = v.scrollTop; }
    const x = at.x - o.left, y = at.y - o.top + v.scrollTop, a = p.animate([{ transform: "translate(" + p._x + "px," + p._y + "px)" }, { transform: "translate(" + x + "px," + y + "px)" }], { duration: still() ? 0 : 150, easing: "cubic-bezier(.4,0,.3,1)", fill: "forwards" });
    p._x = x; p._y = y; return a.finished.catch(() => {});
  }
  const nap = (ms) => new Promise((r) => setTimeout(r, still() ? 0 : ms));
  async function mark(i, r) {
    if (!el) return;
    const li = el.querySelector('.xq[data-q="' + i + '"]'), v = el.querySelector(".xm-desk"); let b = li.getBoundingClientRect();
    if (b.top < 90 || b.top > innerHeight - 220) { v.scrollTo({ top: v.scrollTop + b.top - innerHeight * 0.3, behavior: still() ? "auto" : "smooth" }); await nap(200); b = li.getBoundingClientRect(); }
    const m = li.querySelector(".xm-m"), q = m.getBoundingClientRect(); await pen({ x: q.left + 4, y: q.top + 16 });
    m.innerHTML = ink(tick(r.s), "red"); li.classList.remove("at"); li.classList.add(r.s >= 1 ? "xgood" : "xbad"); pen({ x: q.left + 30, y: q.top + 4 }); await nap(150);
  }
  async function write(n) { const v = el.querySelector(".xm-desk"); v.scrollTo({ top: 0, behavior: still() ? "auto" : "smooth" }); await nap(420); if (!el) return; const s = el.querySelector(".xm-sc"), q = s.getBoundingClientRect(); await pen({ x: q.right - 92, y: q.top + 20 }); s.innerHTML = score(n); pen({ x: q.right - 6, y: q.top + 60 }); await nap(String(n).length * 220 + 420); }
  async function toCards() {
    const d = S.d, by = {}; d.items.forEach((q, i) => { if (((d.result || {})[i] || {}).s < 1) (by[q.d || d.docs[0]] = by[q.d || d.docs[0]] || []).push({ q: q.k === "tf" ? t("是非題：{q}", { q: q.q }) : q.q + (q.opts ? "\n\n" + q.opts.map((o, k) => "- " + L[k] + ". " + o).join("\n") : ""), a: (q.k === "tf" ? (q.a ? t("對") : t("錯")) : q.k === "choice" ? L[q.a] + ". " + q.opts[q.a] : q.k === "multi" ? q.a.map((k) => L[k] + ". " + q.opts[k]).join("\n") : q.a) + (q.why ? "\n\n" + q.why : ""), page: q.p }); });
    let n = 0;
    for (const [id, list] of Object.entries(by)) { try { await PR.api("/api/p/" + id + "/cards", { method: "POST", body: { op: "add", cards: list } }); n += list.length; } catch (e) { PR.toast(esc(e.message)); } }
    if (n) PR.toast(t("已新增 {n} 張複習卡", { n })); const b = el && el.querySelector('[data-xm="cards"]'); if (b && n) b.remove(); if (PR.lib && PR.lib.loadCards) PR.lib.loadCards();
  }
  const redo = async (how) => { try { S.d = await PR.api("/api/exams/" + S.d.id, { method: "POST", body: { again: how } }); sheet(true); } catch (e) { PR.toast(esc(e.message)); } };

  document.addEventListener("click", async (e) => {
    if (!el || !e.target.closest || !el.contains(e.target)) return;
    const q = (s) => e.target.closest(s), o = q("[data-xo]"), k = q("[data-xk]"), m = q("[data-xm]"), i = q("[data-xi]"), j = q("[data-xj]"), dl = q("[data-xd]"), old = q("[data-xe]"), g = q("[data-xg]"), li = q(".xq");
    if (g) { e.preventDefault(); e.stopPropagation(); const [d, p] = g.dataset.xg.split("|"); if (PR.pid === d && PR.pdfGoto) { close(); PR.goToPage ? PR.goToPage(+p) : PR.pdfGoto(+p); } else if (PR.navigate) PR.navigate("/read/" + d + "#page=" + p); else location.href = g.href; return; }
    if (o) { O[o.dataset.xo] = o.dataset.xo === "n" ? +o.dataset.v : o.dataset.v; PR.ls.set("foli-exam", O); o.parentNode.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === o)); }
    else if (k) { const s = new Set(O.kinds); if (s.has(k.dataset.xk) && s.size > 1) s.delete(k.dataset.xk); else s.add(k.dataset.xk); O.kinds = Array.from(s); PR.ls.set("foli-exam", O); el.querySelectorAll("[data-xk]").forEach((x) => x.classList.toggle("on", s.has(x.dataset.xk))); }
    else if (dl) { e.stopPropagation(); if (await PR.confirm({ title: t("刪除這份測驗"), body: "", ok: t("删除"), danger: true, at: dl })) { await PR.api("/api/exams/" + dl.dataset.xd + "/delete", { method: "POST", body: {} }).catch(() => {}); const c = dl.closest(".xo"); if (c) c.remove(); } }
    else if (old) load(old.dataset.xe); else if (i) pick(+i.dataset.xi, i.dataset.v === "true" ? true : i.dataset.v === "false" ? false : +i.dataset.v); else if (j) focusQ(+j.dataset.xj);
    else if (m) ({ x: close, make, hand, again: () => redo("all"), wrong: () => redo("wrong"), new: () => { S.d = null; if (!S.docs.length) S.docs = []; setup(); }, cards: toCards }[m.dataset.xm] || (() => {}))();
    else if (li && open() && +li.dataset.q !== S.at && !q("textarea")) focusQ(+li.dataset.q, true);
  });
  document.addEventListener("input", (e) => { const a = el && e.target.dataset && e.target.dataset.xa; if (a == null || !el.contains(e.target)) return; PR.autosize(e.target); set(+a, e.target.value); bar(); });
  document.addEventListener("focusin", (e) => { const a = el && S.d && e.target.dataset && e.target.dataset.xa; if (a != null && a !== undefined && +a !== S.at) { S.at = +a; el.querySelectorAll(".xq").forEach((x) => x.classList.toggle("at", +x.dataset.q === +a)); bar(); } });
  document.addEventListener("keydown", (e) => {
    if (!el || document.querySelector(".confirm") || e.isComposing || e.keyCode === 229) return;  // 注音還在選字：Enter 是選字，不是送出
    const ta = e.target.matches && e.target.matches("textarea, input");
    if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); if (ta) e.target.blur(); else close(); return; }
    if (!S.d && e.key === "Enter" && ta) { e.preventDefault(); make(); return; }
    if (S.d && open() && (e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); hand(); return; }
    if (ta || e.metaKey || e.ctrlKey || e.altKey) { e.stopPropagation(); return; }
    e.stopImmediatePropagation();
    if (!S.d || !open()) return;
    if (e.key === "ArrowDown" || e.key === "Enter") { e.preventDefault(); focusQ(S.at + 1); } else if (e.key === "ArrowUp") { e.preventDefault(); focusQ(S.at - 1); }
    else { const q = S.d.items[S.at], v = q && PR.examKey(q, got(S.at), e.key); if (v === undefined) return; e.preventDefault(); if (q.k === "multi") pick(S.at, "abcdef".indexOf(e.key.toLowerCase()) >= 0 ? "abcdef".indexOf(e.key.toLowerCase()) : +e.key - 1); else pick(S.at, v); }
  }, true);
})(window.PR);
