/* 計時練習（講稿的第三個畫面，talk.js 的 PR.tlk）：大字、一次亮一句，上面一條時間軸寫著每一段預計多久、現在用掉多少。
   空白鍵或 → 下一句，← 上一句，P 暫停。練熟了換成「提示詞」：只剩每段的關鍵詞和帶到下一段的那一句。
   自動捲動：照這份講稿算好的速度往下走。講完列出每一段預計和實際的時間。 */
(function (PR) {
  "use strict";
  const K = PR.tlk, { t, esc, ic, still } = K, T = PR.talkTime;
  let D = null, box = null, raf = 0, auto = 0;
  const sig = () => JSON.stringify(K.cur().parts.map((p) => [p.id, p.lines.map((x) => [x.id, x.t, x.z]), p.next && [p.next.t, p.next.z]]));
  const fresh = () => { const c = K.cur(), rows = []; c.parts.forEach((p, i) => { p.lines.forEach((x) => rows.push({ i, id: x.id, t: x.t, z: x.z, f: x.fig, s: PR.talkSec(x.t, K.en()) })); if (p.next) rows.push({ i, id: p.id + ":next", t: p.next.t, z: p.next.z, s: PR.talkSec(p.next.t, K.en()), nx: true }); }); return { id: c.id, sig: sig(), ids: c.parts.map((p) => p.id), rows, at: 0, used: c.parts.map(() => 0), run: false, last: 0, cue: !!K.pref().cue, auto: !!K.pref().auto, done: false, beat: 0 }; };
  const sum = (a) => a.reduce((x, y) => x + y, 0), total = () => sum(D.used), plan = () => K.cur().parts.map((p) => p.sec);
  const bt = (k, i, l, on) => '<button type="button" data-dr="' + k + '" title="' + esc(l) + '" aria-label="' + esc(l) + '"' + (on ? ' class="on"' : "") + ">" + PR.icon(i) + "</button>";

  function renew() {  // 講稿改過了：換成新的句子，還有的段落用掉的時間、讀到哪一句都接著算
    const was = D, at = was.rows[was.at] || {}; D = Object.assign(fresh(), { cue: was.cue, auto: was.auto, done: was.done }); D.used = D.ids.map((id) => was.used[was.ids.indexOf(id)] || 0);
    const same = D.rows.findIndex((x) => x.id === at.id), part = D.rows.findIndex((x) => D.ids[x.i] === was.ids[at.i]); D.at = Math.max(0, same >= 0 ? same : part);
  }
  function draw(b) {
    box = b; if (!D || D.id !== K.cur().id || D.done === "left") D = fresh(); else if (D.sig !== sig()) renew();
    if (D.done) return report();
    const P = K.cur().parts, r = D.rows[D.at], p = P[r.i];
    b.innerHTML = '<div class="tlk-dr"><div class="tlk-tl">' + P.map((x, i) => '<button type="button" data-dp="' + i + '" class="' + (i === r.i ? "on" : i < r.i ? "past" : "") + '" style="--s:' + x.sec + '" title="' + esc(x.t) + " · " + T(x.sec) + '"><i></i><b>' + (i + 1) + "</b></button>").join("") + "</div>" +
      '<div class="tlk-dm' + (!D.cue && shot() ? " fig" : "") + '"><header><b>' + (r.i + 1) + "</b><h2>" + esc(p.t) + "</h2><em></em></header>" + (D.cue ? '<div class="tlk-cue">' + (p.cue.length ? p.cue : [p.t]).map((c, i) => '<span style="--i:' + i + '">' + esc(c) + "</span>").join("") + "</div>" + (p.next ? '<p class="tlk-dn"' + (K.en() ? ' lang="en"' : "") + ">" + ic("down") + (K.en() ? PR.talkMarks(p.next.t) : esc(p.next.t)) + "</p>" : "")
        : '<div class="tlk-dmb"><div class="tlk-dl">' + D.rows.map((x, i) => (x.i !== r.i ? "" : '<p data-di="' + i + '" class="' + (i === D.at ? "on" : i < D.at ? "past" : "") + (x.nx ? " nx" : "") + '"' + (K.en() ? ' lang="en"' : "") + ">" + (K.en() ? PR.talkMarks(x.t) : /\$/.test(x.t) && PR.md ? PR.md(x.t, { cite: false, xref: false }) : esc(x.t)) + (K.en() && x.z && K.S.zh ? "<small>" + esc(x.z) + "</small>" : "") + "</p>")).join("") + "</div>" + (shot() ? '<div class="tlk-st"></div>' : "") + "</div>") + "</div>" +
      '<footer class="tlk-df"><span class="c"><b></b> / ' + T(sum(plan())) + '</span><nav>' + bt("prev", "back", D.cue ? t("上一段（←）") : t("上一句（←）")) + '<button type="button" class="go" data-dr="run" title="' + (D.run ? t("暫停（P）") : t("開始計時（P）")) + '">' + PR.icon(D.run ? "pause" : "play") + "</button>" + bt("next", "next", D.cue ? t("下一段（空白鍵）") : t("下一句（空白鍵）")) + '</nav><span class="r">' + '<span class="seg"><button type="button" data-dc="0" class="' + (D.cue ? "" : "on") + '" title="' + t("全文") + '">' + ic("textsize") + '</button><button type="button" data-dc="1" class="' + (D.cue ? "on" : "") + '" title="' + t("只顯示提示詞") + '">' + ic("bullets") + "</button></span>" + (K.en() && !D.cue ? bt("zh", "l-languages", t("中文翻譯"), K.S.zh) : "") + (D.cue ? "" : bt("auto", "down", t("自動捲動"), D.auto)) + bt("reset", "redo", t("重新開始")) + "</span></footer></div>";
    time(); center(true); stage();
  }
  /* 現在該看哪一張圖：這一句有就是它的，沒有就沿用這一段前面的；開頭幾句還沒提到圖，先放這一段的第一張 */
  function shot(at) {
    const n = at == null ? D.at : at, i = D.rows[n].i, mine = D.rows.filter((x) => x.i === i && x.f); if (!mine.length) return null;
    for (let k = n; k >= 0 && D.rows[k].i === i; k--) if (D.rows[k].f) return k === n ? D.rows[k].f : Object.assign({}, D.rows[k].f, { b: null });
    return Object.assign({}, mine[0].f, { b: null });
  }
  function stage() {
    const st = box.querySelector(".tlk-st"), f = st && shot(); if (!f) return;
    let c = st.querySelector("figure:not(.out) .tlk-cam");
    if (!c || c.dataset.k !== PR.talkCam.key(f)) {
      const old = c && c.closest("figure"); if (old) { old.classList.add("out"); setTimeout(() => old.remove(), still() ? 0 : 260); }
      st.insertAdjacentHTML("beforeend", '<figure class="in" style="--ar:' + PR.talkCam.ratio(f).toFixed(4) + '">' + PR.talkCam.html(f) + "<figcaption>" + esc(f.l || "p." + f.p) + "</figcaption></figure>"); c = st.lastElementChild.querySelector(".tlk-cam");
    }
    PR.talkCam.aim(c, f, 2.4);
  }
  const center = (now) => { const l = box.querySelector(".tlk-dl"), n = l && l.querySelector(".on"); if (n) l.scrollTo({ top: n.offsetTop - l.clientHeight * 0.36, behavior: now || still() ? "auto" : "smooth" }); };
  function time() {
    if (!box || !box.isConnected || !D || D.done) return;
    const c = box.querySelector(".tlk-df .c b"), i = D.rows[D.at].i, s = plan(), e = box.querySelector(".tlk-dm em"); if (!c) return;
    c.textContent = T(total()); e.textContent = T(D.used[i]) + " / " + T(s[i]); e.classList.toggle("over", D.used[i] > s[i] * 1.12);
    box.querySelectorAll(".tlk-tl button").forEach((b, k) => { b.style.setProperty("--f", Math.min(1, D.used[k] / Math.max(1, s[k])).toFixed(3)); b.classList.toggle("over", D.used[k] > s[k] * 1.12); });
  }
  function tick(n) {
    raf = 0; if (!D || !D.run || !box || !box.isConnected) return;
    const d = D.last ? Math.min(1, (n - D.last) / 1000) : 0; D.last = n; D.used[D.rows[D.at].i] += d; D.beat += d; if (D.beat >= 0.25) { D.beat = 0; time(); }
    if (D.auto && !D.cue) { auto += d; if (auto >= D.rows[D.at].s + 0.6) { auto = 0; move(1); } }
    raf = requestAnimationFrame(tick);
  }
  function run(on) { D.run = on == null ? !D.run : on; D.last = 0; if (D.run && !raf) raf = requestAnimationFrame(tick); const b = box.querySelector('[data-dr="run"]'); if (b) { b.innerHTML = PR.icon(D.run ? "pause" : "play"); b.title = D.run ? t("暫停（P）") : t("開始計時（P）"); } }
  function move(d) {
    const was = D.rows[D.at].i; let n = D.at;
    if (D.cue) { n = d > 0 ? D.rows.findIndex((x) => x.i > was) : D.rows.findIndex((x) => x.i === Math.max(...D.rows.filter((y) => y.i < was).map((y) => y.i))); if (n < 0) { if (d > 0) end(); return; } } else n += d;
    if (n >= D.rows.length) return end(); if (n < 0) return;
    auto = 0; D.at = n; if (!D.run && d > 0) run(true);
    if (D.rows[n].i !== was || D.cue) { draw(box); const m = box.querySelector(".tlk-dm"); if (m && !still()) m.animate([{ opacity: 0, transform: "perspective(1400px) translateY(" + d * 46 + "px) rotateX(" + d * -9 + "deg)" }, { opacity: 1, transform: "none" }], { duration: 420, easing: "cubic-bezier(.2,.9,.25,1)" }); return; }
    box.querySelectorAll("[data-di]").forEach((x) => { const i = +x.dataset.di; x.classList.toggle("on", i === n); x.classList.toggle("past", i < n); }); center(); stage();
  }
  function end() { run(false); D.done = true; report(); }
  function report() {
    const s = plan(), P = K.cur().parts, max = Math.max(...s, ...D.used), all = total(), goal = K.cur().min * 60;
    box.innerHTML = '<div class="tlk-dr rep"><h1>' + T(all) + "<small> / " + T(goal) + "</small></h1><p>" + (all < goal * 0.3 ? "" : all > goal + 20 ? t("超過 {s}，可以先縮短超時最多的段落", { s: T(all - goal) }) : all < goal * 0.8 ? t("比預計少 {s}，語速可以再慢一些", { s: T(goal - all) }) : t("時間控制在預計範圍內")) + "</p><div class=\"tlk-rp\">" + P.map((p, i) => '<div class="' + (D.used[i] > s[i] * 1.12 ? "over" : "") + '" style="--i:' + i + '"><b>' + esc(p.t) + '</b><span><i class="a" style="--w:' + (s[i] / max) * 100 + '%"></i><i class="b" style="--w:' + (D.used[i] / max) * 100 + '%"></i></span><em>' + T(D.used[i]) + "</em><small>" + T(s[i]) + "</small></div>").join("") + '</div><button type="button" class="btn accent" data-dr="reset">' + ic("redo") + t("再練習一次") + "</button></div>";
  }
  K.drill = {
    draw, stop() { if (D) { D.run = false; if (D.done) D.done = "left"; } },
    key(e) {
      if (!D || e.metaKey || e.ctrlKey || e.altKey) return false; if (D.done) return false;
      if (e.key === " " || e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown") move(1); else if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp") move(-1); else if (e.key.toLowerCase() === "p") run(); else return false;
      return true;
    },
  };
  document.addEventListener("click", (e) => {
    if (!box || !box.contains(e.target) || !K.S || K.S.mode !== "drill") return;
    const a = e.target.closest("[data-dr]"), p = e.target.closest("[data-dp]"), l = e.target.closest("[data-di]"), c = e.target.closest("[data-dc]");
    if (p) { const i = D.rows.findIndex((x) => x.i === +p.dataset.dp); if (i < 0) return; D.at = i; auto = 0; return draw(box); }  // 沒有句子的那一段：不用理
    if (l) { D.at = +l.dataset.di; auto = 0; box.querySelectorAll("[data-di]").forEach((x) => { const i = +x.dataset.di; x.classList.toggle("on", i === D.at); x.classList.toggle("past", i < D.at); }); stage(); return center(); }
    if (c) { D.cue = c.dataset.dc === "1"; K.keep({ cue: D.cue }); return draw(box); }
    if (!a) return; const k = a.dataset.dr;
    if (k === "run") run(); else if (k === "next") move(1); else if (k === "prev") move(-1); else if (k === "reset") { D = fresh(); draw(box); } else if (k === "auto") { D.auto = !D.auto; auto = 0; K.keep({ auto: D.auto }); a.classList.toggle("on", D.auto); if (D.auto && !D.run) run(true); } else if (k === "zh") { K.S.zh = !K.S.zh; K.keep({ zh: K.S.zh }); draw(box); }
  });
})(window.PR);
