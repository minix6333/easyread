/* 模擬提問（講稿的第二個畫面，talk.js 的 PR.tlk）：教授針對這一篇和這份講稿會問的問題，一次一張。
   題目可以看文字，也可以只用聽的（字先藏起來）；建議回答有三種——簡短、完整（指出頁碼）、不確定時怎麼說——平常收著，按空白鍵打開。
   自己打一段回答，可以取得評語：哪裡答得好、少了什麼、改寫後的版本、英文哪裡要改，還有教授接著會追問的一句。
   ← → 換題，換題時舊的那張甩出去（和複習卡同一種手感）。 */
(function (PR) {
  "use strict";
  const K = PR.tlk, { t, esc, ic, url, still } = K, KIND = () => ({ point: t("動機與貢獻"), assume: t("假設"), choice: t("方法選擇"), fair: t("比較公平性"), credit: t("效果來源"), stats: t("數據可靠度"), read: t("圖表判讀"), limit: t("限制"), use: t("應用"), grasp: t("基本理解") });
  const ANS = () => ({ short: t("簡短"), full: t("完整"), unsure: t("不確定時") });
  let Q = null, box = null;
  const st = () => { const c = K.cur(); if (!Q || Q.id !== c.id) { const p = K.pref(); Q = { id: c.id, i: 0, hear: !!p.hear, open: false, tab: "short", text: {}, n: p.qn || 8, focus: "", see: false }; } return Q; };
  const list = () => K.cur().quiz || [];
  const bt = (k, i, l, x) => '<button type="button" data-qz="' + k + '" title="' + esc(l) + '" aria-label="' + esc(l) + '"' + (x || "") + ">" + PR.icon(i) + "</button>";
  const lang = () => (K.en() ? ' lang="en"' : "");

  function draw(b) {
    box = b; const s = st(), l = list(), busy = K.S.jobs.quiz;
    if (!l.length) { b.innerHTML = '<div class="tlk-qz none">' + (busy ? wait() : start()) + "</div>"; return; }
    s.i = Math.max(0, Math.min(l.length - 1, s.i));
    b.innerHTML = '<div class="tlk-qz"><div class="tlk-qb"><div class="tlk-dt">' + l.map((x, i) => '<button type="button" data-qi="' + i + '" class="' + (i === s.i ? "on" : "") + (x.mine ? " done" : "") + '"' + (x.mine ? ' style="--v:' + x.mine.score + '"' : "") + ' title="' + esc(x.q.slice(0, 90)) + '">' + (i + 1) + "</button>").join("") + (busy ? '<i class="orb busy"></i>' : "") + '</div><span class="grow"></span>' +
      '<div class="seg"><button type="button" data-qh="0" class="' + (s.hear ? "" : "on") + '" title="' + t("顯示題目文字") + '">' + ic("textsize") + '</button><button type="button" data-qh="1" class="' + (s.hear ? "on" : "") + '" title="' + t("聆聽題目，先不顯示文字") + '">' + ic("volume") + "</button></div>" + bt("more", "listplus", t("增加題目")) + bt("redo", "redo", t("重新產生題目")) + '</div><div class="tlk-qw">' + bt("prev", "back", t("上一題（←）"), s.i ? "" : " disabled") + '<div class="tlk-qs2">' + card(l[s.i]) + "</div>" + bt("next", "next", t("下一題（→）"), s.i < l.length - 1 ? "" : " disabled") + "</div></div>";
    if (s.hear && !s.see) play();
  }
  function start() {
    const s = st();
    return '<div class="tlk-qn"><i class="tlk-prof">' + PR.icon("l-graduation-cap") + "</i><h1>" + t("模擬提問") + '</h1><label>' + t("題數") + '</label><div class="tlk-c" data-qc="n">' + [5, 8, 12].map((n) => '<button type="button" data-v="' + n + '" class="' + (n === s.n ? "on" : "") + '">' + n + "</button>").join("") + "</div><label>" + t("方向") + '</label><div class="tlk-c" data-qc="focus">' + [["", t("全部")]].concat(Object.entries(KIND())).map(([k, l]) => '<button type="button" data-v="' + k + '" class="' + (k === s.focus ? "on" : "") + '">' + l + "</button>").join("") + '</div><button type="button" class="btn accent" data-qz="make">' + ic("l-graduation-cap") + t("產生題目") + "</button></div>";
  }
  const wait = () => '<div class="tlk-qn"><i class="tlk-prof busy">' + PR.icon("l-graduation-cap") + "</i><p>" + t("正在依據論文與講稿準備題目") + "</p></div>";
  function card(x) {
    const s = st(), hid = s.hear && !s.see, mine = x.mine, a = x.a.find((y) => y.k === s.tab) || x.a[0];
    return '<article class="tlk-q" data-q="' + x.id + '"><header><span>' + esc(KIND()[x.kind] || t("提問")) + "</span>" + (x.page ? '<button type="button" class="pg" data-qp="' + x.page + '">p.' + x.page + "</button>" : "") + '<span class="grow"></span>' + '<button type="button" data-qz="play" title="' + t("朗讀題目（P）") + '">' + ic("speak") + "</button>" + '<button type="button" data-qz="card" title="' + t("加入字卡") + '">' + ic("cards") + "</button></header>" +
      (hid ? '<button type="button" class="tlk-hear" data-qz="see" title="' + t("顯示題目文字") + '"><i></i><i></i><i></i><b>' + PR.icon("volume") + "</b></button>" : "<h2" + lang() + ">" + esc(x.q) + "</h2>" + (K.en() && x.z && K.S.zh ? '<p class="z">' + esc(x.z) + "</p>" : "")) +
      '<div class="tlk-my"><textarea rows="2" maxlength="4000" placeholder="' + t("輸入回答後可取得評語") + '">' + esc(s.text[x.id] != null ? s.text[x.id] : mine ? mine.text : "") + '</textarea><button type="button" class="go" data-qz="judge" title="' + t("取得評語") + '">' + (K.S.jobs.judge ? '<i class="orb busy"></i>' : ic("send")) + "</button></div>" + (mine ? note(mine) : "") +
      '<div class="tlk-ans' + (s.open ? " open" : "") + '"><button type="button" class="h" data-qz="open">' + ic(s.open ? "eyeoff" : "eye") + (s.open ? t("隱藏建議回答") : t("顯示建議回答")) + "<kbd>" + t("空白鍵") + "</kbd></button>" + (s.open ? '<div class="seg">' + x.a.map((y) => '<button type="button" data-qa="' + y.k + '" class="' + (y === a ? "on" : "") + '">' + ANS()[y.k] + "</button>").join("") + '</div><div class="b"><p' + lang() + ">" + (K.en() ? PR.talkMarks(a.t) : md(a.t)) + "</p>" + (a.z && K.S.zh ? '<p class="z">' + esc(a.z) + "</p>" : "") + "<nav>" + bt("asay", "speak", t("朗讀")) + bt("acard", "cards", t("加入字卡")) + (K.en() ? bt("zh", "l-languages", t("中文翻譯"), K.S.zh ? ' class="on"' : "") : "") + '</nav></div><p class="why">' + ic("target") + esc(x.why || "") + "</p>" : "") + "</div></article>";
  }
  const md = (s) => (/\$/.test(s) && PR.md ? PR.md(s, { cite: false, xref: false }) : esc(s));
  const note = (m) => '<div class="tlk-nt"><i class="sc" style="--v:' + m.score + '"><b>' + m.score + "</b></i><div>" + (m.good ? '<p class="g">' + ic("check2") + esc(m.good) + "</p>" : "") + (m.miss ? '<p class="m">' + ic("alertc") + esc(m.miss) + "</p>" : "") + (m.fix && m.fix.length ? '<ul>' + m.fix.map((f) => "<li><s>" + esc(f.from) + "</s><b>" + esc(f.to) + "</b><em>" + esc(f.why) + "</em></li>").join("") + "</ul>" : "") + (m.better ? '<div class="be"><p' + lang() + ">" + (K.en() ? PR.talkMarks(m.better) : md(m.better)) + "</p>" + (m.better_z && K.S.zh ? '<p class="z">' + esc(m.better_z) + "</p>" : "") + "</div>" : "") + (m.next ? '<button type="button" class="nx" data-qz="follow">' + ic("next") + "<span" + lang() + ">" + esc(PR.talkPlain(m.next)) + "</span>" + (m.next_z && K.S.zh ? "<small>" + esc(m.next_z) + "</small>" : "") + "</button>" : "") + "</div></div>";
  const now = () => list()[st().i];
  const redraw = () => { if (box && box.isConnected && K.S && K.S.mode === "quiz") draw(box); };
  const swap = () => {  // 只換這張卡；正在打的回答，游標留在原地
    const w = box.querySelector(".tlk-qs2"), a = document.activeElement, at = w && a && w.contains(a) && a.tagName === "TEXTAREA" ? [a.selectionStart, a.selectionEnd] : null; if (!w || !now()) return; w.innerHTML = card(now());
    const n = w.querySelector(".tlk-my textarea"); if (n && n.value) PR.autosize(n); if (at && n) { n.focus({ preventScroll: true }); n.setSelectionRange(at[0], at[1]); }
  };

  function play() { const x = now(); if (x) K.sayList([{ t: x.q, en: K.en() }]); }
  function go(i, dir) {
    const l = list(), s = st(); if (i < 0 || i >= l.length || i === s.i) return;
    const old = box.querySelector(".tlk-q"), c = old && !still() ? old.cloneNode(true) : null, w = old && old.offsetWidth, h = old && old.offsetHeight; dir = dir || (i > s.i ? 1 : -1);
    K.stopSay(); s.i = i; s.open = false; s.see = false; draw(box);
    const host = box.querySelector(".tlk-qs2"), p = "perspective(1500px) "; if (!c || !host) return;
    c.classList.add("bye"); c.inert = true; Object.assign(c.style, { width: w + "px", height: h + "px" }); host.append(c);
    c.animate([{ transform: p + "none", opacity: 1, easing: "cubic-bezier(.35,0,.8,.55)" }, { transform: p + "translate3d(" + -dir * innerWidth * 0.62 + "px,-40px,110px) rotateY(" + dir * 36 + "deg) rotateZ(" + -dir * 12 + "deg)", opacity: 0.9, offset: 0.92 }, { transform: p + "translate3d(" + -dir * innerWidth * 0.68 + "px,-36px,110px) rotateY(" + dir * 40 + "deg) rotateZ(" + -dir * 14 + "deg)", opacity: 0 }], { duration: 440, fill: "forwards" }).finished.then(() => c.remove(), () => c.remove());
  }
  async function make(more) {
    if (K.S.jobs.quiz) return; const S = K.S, x = K.cur(), s = st(), c = new AbortController(); let fresh = false; S.jobs.quiz = c; if (!more) x.quiz = []; const n0 = list().length; redraw();
    try {
      await K.flush();
      const d = await PR.aiJob(url + "/quiz", { id: x.id, n: more ? 5 : s.n, focus: s.focus, more: !!more, model: K.model() }, { signal: c.signal, on: (ev) => { if (!ev.q || K.S !== S) return; x.quiz = (x.quiz || []).concat(ev.q); if (x.quiz.length === 1 || !box.querySelector(".tlk-dt")) redraw(); else dots(); } });
      x.quiz = d; fresh = !!more;
    } catch (e) { if (e.name !== "AbortError") PR.toast(esc(e.message)); }
    delete S.jobs.quiz; if (K.S !== S || K.cur() !== x) return; const n = box.querySelector(".tlk-my textarea");
    if (n && document.activeElement === n) return dots(); if (fresh) { s.i = n0; s.open = s.see = false; } redraw();  // 正在這一題打回答：不要換題
  }
  function dots() { const d = box.querySelector(".tlk-dt"), h = document.createElement("div"); if (!d) return; const keep = st(); h.innerHTML = list().map((x, i) => '<button type="button" data-qi="' + i + '" class="' + (i === keep.i ? "on" : "") + (x.mine ? " done" : "") + '"' + (x.mine ? ' style="--v:' + x.mine.score + '"' : "") + ">" + (i + 1) + "</button>").join("") + (K.S.jobs.quiz ? '<i class="orb busy"></i>' : ""); d.replaceChildren(...h.childNodes); const n = box.querySelector('[data-qz="next"]'); if (n) n.disabled = keep.i >= list().length - 1; }
  async function judge() {
    const x = now(), s = st(), n = box.querySelector(".tlk-my textarea"), v = ((n && n.value) || "").trim(); if (!x || !n) return; if (v.length < 2) return PR.toast(t("請先輸入回答")); if (K.S.jobs.judge) return;
    const S = K.S, c = new AbortController(); s.text[x.id] = v; S.jobs.judge = c; swap();
    try { const d = await PR.aiJob(url + "/judge", { id: K.cur().id, q: x.id, text: v, model: K.model() }, { signal: c.signal }), y = list().find((z) => z.id === x.id) || x; x.mine = y.mine = d; if (d.score >= 85 && PR.burst) setTimeout(() => { const n = box.querySelector(".tlk-nt .sc"); if (n) PR.burst(n); }, 260); } catch (e) { if (e.name !== "AbortError") PR.toast(esc(e.message)); }
    delete S.jobs.judge; if (K.S === S && S.mode === "quiz" && now() && now().id === x.id) { swap(); dots(); }
  }
  function toggle() { const s = st(); s.open = !s.open; if (s.open) s.see = true; swap(); const a = box.querySelector(".tlk-ans"); if (s.open && a) a.scrollIntoView({ block: "nearest", behavior: still() ? "auto" : "smooth" }); }
  const rect = (n) => { const r = n.getBoundingClientRect(); return { left: r.left + r.width / 2 - 100, top: r.top - 20, width: 200, height: 120 }; };

  K.quiz = {
    draw, judge,
    key(e) {
      if (!list().length || e.metaKey || e.ctrlKey || e.altKey) return false;
      if (e.key === "ArrowRight") go(st().i + 1); else if (e.key === "ArrowLeft") go(st().i - 1); else if (e.key === " ") toggle(); else if (e.key.toLowerCase() === "p") play(); else return false;
      return true;
    },
  };
  document.addEventListener("input", (e) => { if (box && box.contains(e.target) && e.target.matches(".tlk-my textarea")) { PR.autosize(e.target); st().text[e.target.closest(".tlk-q").dataset.q] = e.target.value; } });
  document.addEventListener("click", (e) => {
    if (!box || !box.contains(e.target) || !K.S || K.S.mode !== "quiz") return;
    const c = (s) => e.target.closest(s), a = c("[data-qz]"), i = c("[data-qi]"), h = c("[data-qh]"), an = c("[data-qa]"), v = c("[data-qc] [data-v]"), p = c("[data-qp]"), s = st();
    if (i) return go(+i.dataset.qi);
    if (h) { s.hear = h.dataset.qh === "1"; s.see = false; K.keep({ hear: s.hear }); K.stopSay(); return draw(box); }
    if (an) { s.tab = an.dataset.qa; return swap(); }
    if (v) { const k = v.parentElement.dataset.qc; s[k] = k === "n" ? +v.dataset.v : v.dataset.v; if (k === "n") K.keep({ qn: s.n }); v.parentElement.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === v)); return; }
    if (p) { K.S.side = "page"; K.mode("script"); return K.side.page(+p.dataset.qp, null); }
    if (!a) return; const k = a.dataset.qz, x = now();
    if (k === "make") return make(); if (k === "more") return make(true);
    if (k === "redo") return PR.confirm({ title: t("重新產生題目"), body: t("目前的題目與回答會被取代。"), ok: t("重新產生"), at: a }).then((ok) => { if (ok) { if (K.S.jobs.quiz) K.S.jobs.quiz.abort(); K.cur().quiz = []; s.i = 0; s.text = {}; draw(box); } });
    if (k === "prev") return go(s.i - 1); if (k === "next") return go(s.i + 1);
    if (k === "play") return play(); if (k === "see") { s.see = true; return swap(); } if (k === "open") return toggle(); if (k === "judge") return judge();
    const A = x.a.find((y) => y.k === s.tab) || x.a[0];
    if (k === "asay") return K.sayList([{ t: A.t, en: K.en() }]); if (k === "zh") { K.S.zh = !K.S.zh; K.keep({ zh: K.S.zh }); return swap(); }
    if (k === "card" || k === "acard") { const y = k === "acard" ? A : x.a.find((z) => z.k === "short") || x.a[0]; return K.toCards([{ q: x.q + (x.z ? "\n\n" + x.z : ""), a: PR.talkPlain(y.t) + (y.z ? "\n\n" + y.z : ""), page: x.page }], rect(a)); }
    if (k === "follow") { const m = x.mine, y = { id: PR.talkId("q"), q: PR.talkPlain(m.next), z: m.next_z || "", kind: x.kind, why: "", a: [{ k: "short", t: m.better, z: m.better_z || "" }], page: x.page, follow: true }; K.S.side = "chat"; K.mode("script"); K.side_(); return K.side.ask(t("教授追問：{q}\n請提供可以直接回答的說法。", { q: y.q })); }
  });
})(window.PR);
