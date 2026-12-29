/* 墨水：畫線的時候，顏色真的從第一個字畫到最後一個字（一行畫完接下一行，速度像一支筆），筆尖帶一點濕的亮光；
   換顏色是新的蓋過舊的；刪掉是從頭擦掉。便利貼收起來的時候往旁邊摺回去。
   只看 PR.commit 送出來的操作（"reader" 事件），不管是誰畫的：選字列、快捷鍵、復原、AI 標的都一樣。
   標記隨時會整批重畫（PR.renderPdfMarks、PR.applyMarks 都是換掉整塊），所以動畫不綁在元素上：
   記著哪一條什麼時候開始的，重畫之後接著原本的進度走。
   PR.inkPlan(寬度們) 是純函式（tests/test_inkfx.cjs）：每一行從第幾毫秒畫到第幾毫秒。 */
(function (PR) {
  "use strict";
  /* 一條標記有好幾行：總共多久、每一行幾點開始幾點畫完。太短的不要一閃就過、太長的不要等 */
  PR.inkPlan = function (widths) {
    const sum = widths.reduce((a, b) => a + Math.max(1, b), 0), total = Math.round(Math.max(170, Math.min(560, 110 + sum * 0.36)));
    let at = 0;
    return { total, lines: widths.map((w) => { const t = (Math.max(1, w) / sum) * total, one = [Math.round(at), Math.round(at + t)]; at += t; return one; }) };
  };
  if (!PR.on || typeof document === "undefined" || !document.body || typeof matchMedia !== "function") return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)"), fresh = new Map();  // 筆記代號 → 幾點開始畫的
  const EASE = "cubic-bezier(.35,.05,.3,1)", now = () => performance.now();
  const pdfMarks = (id) => PR.$$('.pv-marks .pv-mark[data-note="' + CSS.escape(id) + '"]').filter((x) => !x.closest(".pv-gone"));
  const artMarks = (id) => PR.$$('#paper mark.hl[data-note="' + CSS.escape(id) + '"]');
  const seen = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.bottom > 0 && r.top < innerHeight; };
  const off = "inset(-3px 100% -3px -3px)", on = "inset(-3px -3px -3px -3px)";

  /* 一條一條畫。at：這條已經畫了多久（重畫過的接著走） */
  function sweep(id, at) {
    const pdf = pdfMarks(id), list = pdf.length ? pdf : artMarks(id);
    if (!list.length) return false;
    const w = list.map((el) => (pdf.length ? el.offsetWidth : Array.from(el.getClientRects()).reduce((a, r) => a + r.width, 0))), plan = PR.inkPlan(w), last = list.length - 1;
    if (at >= plan.total) return false;
    if (list[0]._ink) return true;  // 同一批元素已經在畫了
    list[0]._ink = true;
    list.forEach((el, i) => {
      const [a, b] = plan.lines[i], opt = { duration: Math.max(1, b - a), delay: a, easing: last ? (i === last ? "cubic-bezier(.2,.5,.3,1)" : "linear") : EASE, fill: "backwards" };
      let an;
      if (pdf.length) an = el.animate([{ clipPath: off }, { clipPath: on }], opt);
      else {
        const c = getComputedStyle(el), ink = c.backgroundColor;
        if (/(, 0\)|\/ 0\)|transparent)$/.test(ink)) an = el.animate([{ boxShadow: "inset 0 -2px 0 transparent" }, {}], opt);  // 底線：沒有底色可以掃
        else { const g = "linear-gradient(" + ink + "," + ink + ")"; an = el.animate([{ backgroundColor: "transparent", backgroundImage: g, backgroundRepeat: "no-repeat", backgroundSize: "0% 100%" }, { backgroundColor: "transparent", backgroundImage: g, backgroundRepeat: "no-repeat", backgroundSize: "100% 100%" }], opt); }
      }
      if (at) an.currentTime = at;
    });
    if (pdf.length) nib(pdf, plan, at);
    return true;
  }
  /* 筆尖：跟著正在畫的那一行走，畫完就乾掉 */
  function nib(list, plan, at) {
    const page = list[0].closest(".pv-page");
    if (!page) return;
    PR.$$(".ink-nib", page).forEach((x) => x.remove());
    const f = [], T = plan.total + 170, h = Math.max(...list.map((x) => x.offsetHeight));
    list.forEach((el, i) => {
      const [a, b] = plan.lines[i], y = el.offsetTop + el.offsetHeight / 2 - h / 2;
      f.push({ offset: Math.min(1, a / T), transform: "translate(" + el.offsetLeft + "px," + y + "px)", opacity: 1, easing: list.length > 1 && i < list.length - 1 ? "linear" : list.length > 1 ? "cubic-bezier(.2,.5,.3,1)" : EASE });
      f.push({ offset: Math.min(1, b / T), transform: "translate(" + (el.offsetLeft + el.offsetWidth) + "px," + y + "px)", opacity: 1, easing: "ease-out" });
    });
    f.push({ offset: 1, transform: f[f.length - 1].transform, opacity: 0 });
    const el = PR.el("i", { class: "ink-nib", "aria-hidden": "true" }), c = getComputedStyle(list[0]);
    el.style.height = h + "px"; el.style.setProperty("--ink", /^rgba?\(0, 0, 0, 0\)$/.test(c.backgroundColor) ? c.borderBottomColor : c.backgroundColor);
    page.append(el);
    const an = el.animate(f, { duration: T, fill: "both" });
    if (at) an.currentTime = at;
    an.finished.then(() => el.remove(), () => el.remove());
  }
  /* 舊的留一份影子：擦掉（從頭往後），或等新的蓋過去再拿掉 */
  function ghost(id, wipe) {
    const list = pdfMarks(id).filter(seen), badge = PR.$('.pv-badge[data-note="' + CSS.escape(id) + '"]');
    if (!list.length) return;
    const page = list[0].closest(".pv-page"), box = PR.el("div", { class: "pv-marks pv-gone", "aria-hidden": "true" }), copy = list.map((x) => { const c = x.cloneNode(); c.classList.remove("active"); c.removeAttribute("data-note"); box.append(c); return c; });
    if (wipe && badge && badge.closest(".pv-page") === page) { const b = badge.cloneNode(true); b.removeAttribute("data-note"); box.append(b); b.animate([{ scale: 1, opacity: 1 }, { scale: 0.2, opacity: 0 }], { duration: 170, easing: "ease-in", fill: "forwards" }); }
    page.append(box);
    const plan = PR.inkPlan(copy.map((x) => x.offsetWidth)), k = wipe ? 0.62 : 1;
    const job = wipe ? copy.map((c, i) => c.animate([{ clipPath: on }, { clipPath: "inset(-3px -3px -3px 100%)" }], { duration: Math.max(60, (plan.lines[i][1] - plan.lines[i][0]) * k), delay: plan.lines[i][0] * k, easing: copy.length > 1 ? "linear" : EASE, fill: "both" }).finished) : [new Promise((r) => setTimeout(r, plan.total + 60))];
    Promise.all(job).then(() => box.remove(), () => box.remove());
  }

  PR.on("reader", (op) => {
    if (calm.matches || document.visibilityState === "hidden") return;
    const n = op && (op.note || (op.op === "note_del" && { id: op.id, deleted: true }));
    if (!n || !n.id || (op.op !== "note" && op.op !== "note_del")) return;
    const was = pdfMarks(n.id), art = was.length ? [] : artMarks(n.id), had = was[0] || art[0];
    if (n.deleted) { if (was.length) ghost(n.id, true); return; }
    if (!had) { if (n.quote || n.rects) fresh.set(n.id, now()); return; }  // 新的
    const c = "c-" + (n.color || "yellow"), ul = n.style === "underline";
    if (n.kind !== "question" && (!had.classList.contains(c) || had.classList.contains("s-ul") !== ul)) { if (was.length) ghost(n.id, false); fresh.set(n.id, now()); }  // 換顏色、換樣式
  });
  const run = () => {
    if (!fresh.size) return;
    const t = now();
    for (const [id, t0] of fresh) if (t - t0 > 900) fresh.delete(id); else if (!sweep(id, Math.max(0, t - t0 - 16)) && t - t0 > 60) fresh.delete(id);
  };
  const pdf = PR.renderPdfMarks, art = PR.applyMarks;
  if (pdf) PR.renderPdfMarks = function (only) { pdf(only); run(); };
  if (art) PR.applyMarks = function (only) { art(only); run(); };

  /* 便利貼收起來：摺回它貼著的那一邊 */
  PR.foldAway = function (el) {
    if (!el || calm.matches || !seen(el)) return;
    const r = el.getBoundingClientRect(), g = el.cloneNode(true), ta = el.querySelectorAll("textarea"), gt = g.querySelectorAll("textarea");
    ta.forEach((x, i) => { if (gt[i]) gt[i].value = x.value; });
    g.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
    g.classList.add("st-ghost"); g.setAttribute("aria-hidden", "true"); g.inert = true;
    Object.assign(g.style, { position: "fixed", left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px", margin: 0, right: "auto", bottom: "auto" });
    document.body.append(g);
    g.animate([{ transform: "perspective(900px) none", opacity: 1 }, { transform: "perspective(900px) rotateY(-68deg) scale(.94)", opacity: 0 }], { duration: 190, easing: "cubic-bezier(.4,0,.9,.6)", fill: "forwards" }).finished.then(() => g.remove(), () => g.remove());
  };
})(window.PR = window.PR || {});
