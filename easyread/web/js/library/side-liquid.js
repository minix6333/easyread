/* 文獻庫側欄的互動（畫面在 library/sidebar.js，樣子在 css/side.css）：
   - 選取塊：一滴會流動的液體。四個邊各自是一根彈簧，往哪邊去，那一邊先到、後面那一邊慢慢跟上，中間就拉長、收窄；
   - 最近讀的：一架封面，滑鼠帶過去一張張轉正；
   - 資料夾：點圖示，裡面的封面沿著一道弧線攤開，點哪一張就開哪一張；拖文件上去，它張開嘴吃進去；
   - 欄寬：拖右邊；拖到很窄就收成一條只有圖示的（雙擊回到原來的寬度）；
   - 垃圾桶：滑過去蓋子會開，文件可以直接拖進來。 */
(function (PR) {
  "use strict";
  const L = PR.lib, side = PR.$("#side"), lib = PR.$(".lib"), still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!side) return;
  side.dataset.liquid = "";

  /* ---------- 會流動的選取塊 ---------- */
  const blob = PR.el("i", { class: "sd-blob" });
  side.prepend(blob);
  let P = null, V = [0, 0, 0, 0], T = null, K = null, raf = 0, last = 0, seen = null;  // P、T：左、上、右、下
  function place(p) {
    const w = p[2] - p[0], h = p[3] - p[1], tw = T[2] - T[0], th = T[3] - T[1];
    const dx = Math.min(10, Math.max(0, h - th) * 0.07), dy = Math.min(8, Math.max(0, w - tw) * 0.07);  // 拉長的時候中間收窄：看起來是同一滴
    blob.style.transform = "translate(" + (p[0] + dx).toFixed(2) + "px," + (p[1] + dy).toFixed(2) + "px)";
    blob.style.width = Math.max(4, w - dx * 2).toFixed(2) + "px"; blob.style.height = Math.max(4, h - dy * 2).toFixed(2) + "px";
  }
  function step(now) {
    const dt = Math.min(0.032, (now - last) / 1000 || 0.016); last = now;
    let busy = false;
    for (let n = 0; n < 2; n++) for (let i = 0; i < 4; i++) {  // 一格算兩次：快的那一邊才不會抖
      const d = P[i] - T[i], c = 2 * 0.74 * Math.sqrt(K[i]);
      V[i] += (-K[i] * d - c * V[i]) * dt / 2; P[i] += V[i] * dt / 2;
      if (Math.abs(d) > 0.15 || Math.abs(V[i]) > 4) busy = true;
    }
    if (!busy) { P = T.slice(); V = [0, 0, 0, 0]; }
    place(P);
    raf = busy ? requestAnimationFrame(step) : 0;
  }
  const rectOf = (on) => { let x = 0, y = 0, el = on; while (el && el !== side) { x += el.offsetLeft; y += el.offsetTop; el = el.offsetParent; } return [x, y, x + on.offsetWidth, y + on.offsetHeight]; };
  L.sideMoved = function (on) {
    if (!on || !on.offsetWidth || on.closest(".side-foot")) { blob.classList.remove("on"); P = null; seen = null; return; }
    const t = rectOf(on), id = on.dataset.view || on.dataset.cat || on.dataset.smart;
    if (T && P && seen === id && t.every((v, i) => Math.abs(v - T[i]) < 0.5)) return;
    const first = !P;
    T = t; blob.classList.add("on"); blob.classList.toggle("big", on.classList.contains("nav"));
    if (first || still() || document.hidden) { P = t.slice(); V = [0, 0, 0, 0]; seen = id; cancelAnimationFrame(raf); raf = 0; place(P); return; }
    seen = id;
    const lead = 620, lag = 250;
    K = [t[0] < P[0] ? lead : lag, t[1] < P[1] ? lead : lag, t[2] > P[2] ? lead : lag, t[3] > P[3] ? lead : lag];
    if (!raf) { last = performance.now(); raf = requestAnimationFrame(step); }
  };
  const snap = () => { const on = PR.$(".side-in .on:is([data-view], [data-cat], [data-smart])", side); if (!on || !P) return; cancelAnimationFrame(raf); raf = 0; T = rectOf(on); P = T.slice(); V = [0, 0, 0, 0]; place(P); };
  new ResizeObserver(() => { if (!raf) snap(); }).observe(side);
  if (document.fonts) document.fonts.ready.then(() => !raf && snap());

  /* ---------- 欄寬、收成一條 ---------- */
  const RAIL = 78, W0 = 256;
  const setW = (w, live) => {
    const rail = w < 132, v = (rail ? RAIL : Math.max(204, Math.min(420, w))) + "px";
    document.body.classList.toggle("side-rail", rail);
    lib.style.setProperty("--side-w", v); lib.style.setProperty("--side-open-w", v);
    if (!live) snap();
    return rail ? RAIL : parseInt(v, 10);
  };
  setW(PR.ls.get("easyread-side-w", W0));
  L.sideRail = (on) => { const w = setW(on ? 0 : PR.ls.get("foli-side-w0", W0)); PR.ls.set("easyread-side-w", w); };
  const grip = PR.el("div", { class: "side-grip", title: PR.t("拖动调整侧栏宽度（双击恢复）") });
  lib.appendChild(grip);
  grip.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    e.preventDefault(); grip.setPointerCapture(e.pointerId);
    document.body.classList.add("resizing");
    let w = 0;
    const move = (ev) => { w = setW(ev.clientX, true); if (!raf) snap(); };
    const up = (ev) => { if (w && ev && ev.type === "pointerup") move(ev); grip.removeEventListener("pointermove", move); document.body.classList.remove("resizing"); if (w) { PR.ls.set("easyread-side-w", w); if (w > RAIL) PR.ls.set("foli-side-w0", w); } snap(); };
    grip.addEventListener("pointermove", move); grip.addEventListener("pointerup", up, { once: true }); grip.addEventListener("pointercancel", up, { once: true });
  });
  grip.addEventListener("dblclick", () => { PR.ls.set("foli-side-w0", W0); L.sideRail(false); });

  /* ---------- 最近讀的：翻封面 ---------- */
  let cr = null;
  function paint() {
    if (!cr) return;
    cr.raf = 0;
    const goal = cr.over ? cr.to : 0;
    cr.f += (goal - cr.f) * (still() ? 1 : 0.24);
    if (Math.abs(goal - cr.f) < 0.004) cr.f = goal;
    const n = cr.items.length, step = n > 1 ? (cr.w - cr.cw) / (n - 1) : 0;
    cr.items.forEach((el, i) => {
      const d = i - cr.f, s = Math.max(-1, Math.min(1, d)), a = Math.abs(s);
      el.style.transform = "translate3d(" + (i * step + s * 17).toFixed(1) + "px," + (-(1 - a) * 7).toFixed(1) + "px," + (-a * 40).toFixed(1) + "px) rotateY(" + (-s * 50).toFixed(1) + "deg)";
      el.style.zIndex = 60 - Math.round(Math.abs(d) * 4); el.style.setProperty("--dim", (a * 0.34).toFixed(2));
    });
    const k = Math.round(cr.f);
    if (k !== cr.k) { cr.k = k; const it = cr.items[k], t = cr.box.nextElementSibling; if (it && t) { t.firstChild.textContent = it.dataset.t; t.lastChild.textContent = it.dataset.p; } }
    if (cr.f !== goal) cr.raf = requestAnimationFrame(paint);
    else if (!cr.over && cr.box !== PR.$(".crate", side)) cr = null;
  }
  const kick = () => { if (cr && !cr.raf) cr.raf = requestAnimationFrame(paint); };
  function rack(box) {
    if (!box || !box.offsetWidth) return;
    cr = { box, items: Array.from(box.children), w: box.offsetWidth, cw: box.firstChild.offsetWidth, f: 0, to: 0, k: -1, over: false, raf: 0 };
    paint();
  }
  side.addEventListener("pointermove", (e) => {
    const box = e.target.closest(".crate");
    if (!box) { if (cr && cr.over) { cr.over = false; kick(); } return; }
    if (!cr || cr.box !== box) rack(box);
    if (!cr) return;
    const r = box.getBoundingClientRect();
    cr.over = true; cr.to = Math.max(0, Math.min(cr.items.length - 1, (e.clientX - r.left - cr.cw * 0.4) / Math.max(1, cr.w - cr.cw * 0.8) * (cr.items.length - 1)));
    kick();
  }, { passive: true });
  side.addEventListener("pointerleave", () => { if (cr && cr.over) { cr.over = false; kick(); } });
  side.addEventListener("click", (e) => {  // 點的是現在正對著你的那一張（旁邊的疊在一起，點到哪一條邊都算）
    const box = e.target.closest(".crate");
    if (!box || !cr || cr.box !== box || e.metaKey || e.ctrlKey) return;
    const it = cr.items[Math.round(cr.to)];
    if (it && it !== e.target.closest(".cr")) { e.preventDefault(); e.stopImmediatePropagation(); it.click(); }
  }, true);
  L.sideDrawn = (box) => { cr = null; rack(PR.$(".crate", box)); };
  L.sideUnfold = (k) => {  // 打開一段：裡面的一列列落下來
    if (still()) return;
    PR.$$(".g-" + k + " > *", side).slice(0, 14).forEach((el, i) => el.animate([{ opacity: 0, translate: "0 -9px" }, { opacity: 1, translate: "0 0" }], { duration: 300, delay: i * 22, easing: "cubic-bezier(.2,.9,.3,1)", fill: "backwards" }));
  };
  addEventListener("resize", () => { const b = PR.$(".crate", side); if (b) rack(b); });

  /* ---------- 攤開資料夾 ---------- */
  let fan = null;
  function fold(now) {
    if (!fan) return;
    const f = fan; fan = null;
    document.removeEventListener("keydown", f.key, true); removeEventListener("resize", fold); f.fd.classList.remove("open");
    if (now === true || still()) return f.el.remove();
    f.el.classList.add("out");
    f.items.forEach((el, i) => el.animate([{ transform: getComputedStyle(el).transform, opacity: 1 }, { transform: f.from(i), opacity: 0 }], { duration: 230, delay: (f.items.length - 1 - i) * 12, easing: "cubic-bezier(.5,0,.8,.4)", fill: "both" }));
    setTimeout(() => f.el.remove(), 330);
  }
  L.fan = function (row) {
    const c = row.dataset.cat, fd = row.querySelector(".fd");
    if (!c || !fd) return false;
    if (fan && fan.cat === c) { fold(); return true; }
    fold(true);
    const its = L.inCat(c), ns = (L.notes || []).filter((n) => n.folder === c).slice(0, Math.max(0, 8 - its.length)), show = its.slice(0, 8), all = its.length + (L.notes || []).filter((n) => n.folder === c).length;
    if (!all) return false;
    const o = fd.getBoundingClientRect(), ox = o.left + o.width / 2, oy = o.top + o.height / 2, n = show.length + ns.length + 1, gap = Math.min(66, (innerHeight - 120) / n), H = gap * (n - 1);
    const y0 = Math.max(64 + gap / 2, Math.min(innerHeight - 44 - H, oy - H * 0.55)), x0 = Math.max(o.right + 26, side.getBoundingClientRect().right + 14);
    const el = PR.el("div", { class: "fan", role: "menu" });
    el.innerHTML = show.map((i) => '<a role="menuitem" href="/read/' + i.id + '" data-paper="' + i.id + '"><i class="pg" style="background-image:url(\'' + String(i.cover || i.thumb || "").replace(/["'()\\]/g, encodeURIComponent) + '\')"></i><span class="hv"><b>' + PR.esc(PR.titles(i).short) + "</b>" + (i.progress > 0.02 ? "<em>" + Math.round(i.progress * 100) + "%</em>" : "") + "</span></a>").join("") +
      ns.map((x) => '<a role="menuitem" href="/note/' + PR.esc(x.id) + '"><i class="pg nt">' + PR.icon("doc") + '</i><span class="hv"><b>' + PR.esc(L.noteTitle ? L.noteTitle(x) : x.title || "") + "</b></span></a>").join("") +
      '<button type="button" role="menuitem" class="all"><span class="hv"><b>' + PR.t("全部 {n} 份", { n: all }) + "</b>" + PR.icon("next", "sm") + "</span></button>";
    el.style.setProperty("--sx", side.getBoundingClientRect().right + "px");
    document.body.append(el);
    const items = Array.from(el.children), mid = (n - 1) / 2;
    const from = (i) => "translate(" + (ox - x0 - 26).toFixed(0) + "px," + (oy - (y0 + gap * i)).toFixed(0) + "px) scale(.3) rotate(" + ((i - mid) * 5).toFixed(0) + "deg)";
    items.forEach((it, i) => {
      const k = (i - mid) / Math.max(1, mid), bow = (1 - k * k) * Math.min(64, n * 9), to = "translate(" + bow.toFixed(1) + "px,0) rotate(" + (k * 5).toFixed(1) + "deg)";
      it.style.left = x0 + "px"; it.style.top = (y0 + gap * i) + "px"; it.style.transform = to; it.style.zIndex = n - i;
      if (!still()) it.animate([{ transform: from(i), opacity: 0 }, { opacity: 1, offset: 0.3 }, { transform: "translate(" + (bow * 1.12 + 7).toFixed(1) + "px,0) rotate(" + (k * 7).toFixed(1) + "deg) scale(1.03)", offset: 0.66 }, { transform: to, opacity: 1 }], { duration: 460, delay: Math.abs(i - (oy - y0) / gap) * 20, easing: "cubic-bezier(.2,.8,.3,1)", fill: "backwards" });
    });
    fd.classList.add("open");
    let at = -1;
    const key = (e) => {
      if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fold(); } else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); e.stopPropagation(); at = (at + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length; items[at].focus(); }
    };
    document.addEventListener("keydown", key, true); addEventListener("resize", fold);
    el.addEventListener("click", (e) => {
      const it = e.target.closest("a, button");
      if (!it) return fold();
      if (it.classList.contains("all")) { fold(); L.goCat(c); return; }
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      const href = it.getAttribute("href");
      if (!still()) it.animate([{ scale: 1 }, { scale: 1.12, opacity: 1 }, { scale: 1.3, opacity: 0 }], { duration: 240, easing: "ease-out", fill: "forwards" });
      setTimeout(() => { fold(true); if (it.dataset.paper) L.openReader(it.dataset.paper); else PR.navigate ? PR.navigate(href) : (location.href = href); }, still() ? 0 : 130);
    });
    fan = { el, items, cat: c, fd, from, key };
    return true;
  };
  side.addEventListener("scroll", () => fold(), { passive: true });

  /* ---------- 吃進去 ---------- */
  let dropAt = { x: 0, y: 0 };
  document.addEventListener("dragover", (e) => { dropAt = { x: e.clientX, y: e.clientY }; }, { passive: true, capture: true });
  L.swallow = function (row, its) {
    const fd = row.querySelector(".fd, .sd-i, svg.i") || row;
    fd.classList.add("eat"); setTimeout(() => fd.classList.remove("eat"), 900);
    if (PR.flyTo) its.slice(0, 5).forEach((i, k) => setTimeout(() => PR.flyTo({ left: dropAt.x - 45, top: dropAt.y - 55, width: 90, height: 110 }, fd, { img: i.cover || i.thumb, ms: 480 }), k * 70));
  };

  /* ---------- 垃圾桶 ---------- */
  const bin = PR.$(".sd-bin", side);
  if (bin) {
    bin.innerHTML = '<svg class="i bin" viewBox="0 0 24 24" aria-hidden="true"><g class="b-p"><path d="m8.6 9.4 1-3.2 2.1 1.2L13.6 5l1.8 4.4z"/></g><g class="b-b"><path d="m5.8 8.6.72 9.1c.13 1.6.2 2.4.72 2.88.53.5 1.34.5 2.96.5h3.6c1.62 0 2.43 0 2.96-.5.52-.48.59-1.28.72-2.88l.72-9.1"/><path d="m10 12.2.3 4.6M14 12.2l-.3 4.6"/></g><g class="b-l"><path d="M4 6h16"/><path d="M8.9 6l.42-1.12C9.72 3.7 10.1 3.1 11.2 3.1h1.6c1.1 0 1.48.6 1.88 1.78L15.1 6"/></g></svg>';
    bin.title = PR.t("回收站");
    L.binState = (n) => { bin.classList.toggle("full", n > 0); bin.dataset.n = n || ""; };
  }
})(window.PR);
