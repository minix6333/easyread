/* 卡片上直接翻頁：游標停在封面上，紙從底色裡抬起來、後面兩頁攤開；左右移動就一頁一頁翻過去（往回移就翻回來），
   右下角寫著第幾頁，點下去從那一頁打開。頁面圖要用到才拿，拿好了才換上去。
   PR.riffleAt 是純函式（tests/test_riffle.cjs）：移了多少 → 第幾頁。 */
(function (PR) {
  "use strict";
  /* dx：從停下來的地方往右移了幾格；room：到封面右邊還有多寬；n：總頁數。移到右邊剛好是最後一頁；短的文件一頁最多 34 格 */
  PR.riffleAt = function (dx, room, n) {
    if (dx < 12 || n < 2) return 1; const step = Math.max(1.6, Math.min(34, (Math.max(40, room) - 16) / (n - 1)));
    return Math.max(1, Math.min(n, 2 + Math.floor((dx - 12) / step)));
  };
  const L = PR.lib;
  if (!L || !PR.$ || typeof document === "undefined" || !document.body) return;
  const list = PR.$("#list"), still = () => matchMedia("(prefers-reduced-motion: reduce)").matches, src = (id, n) => "/p/" + id + "/pages/page-" + String(n).padStart(3, "0") + ".webp?w=500&v=2";
  let S = null, wait = 0; const have = new Map();
  const load = (id, n) => { const k = id + "/" + n; if (!have.has(k)) { if (have.size > 400) have.delete(have.keys().next().value); const im = new Image(); im.src = src(id, n); have.set(k, im.decode ? im.decode().then(() => im, () => null) : Promise.resolve(im)); } return have.get(k); };
  function enter(cv, x) {
    const row = cv.closest("[data-id]"), i = row && L.byId(row.dataset.id), sh = cv.querySelector(".cv-sh"); if (!i || !sh || L.picking) return;
    S = { cv, sh, row, id: i.id, n: i.pages || 1, x0: x, r: cv.getBoundingClientRect().right, page: 1, top: null, seq: 0, at: 0 }; const me = S; cv.classList.add("rf");
    [2, 3].filter((p) => p <= S.n).forEach((p) => load(i.id, p).then((im) => { if (S !== me || !im || sh.querySelector('[data-b="' + p + '"]')) return; const b = im.cloneNode(); b.dataset.b = p; b.className = "rf-b"; b.alt = ""; b.draggable = false; sh.prepend(b); void b.offsetWidth; b.classList.add("in"); }));
    if (S.n > 1) { const t = PR.el("span", { class: "rf-n" }, "1<i>/" + S.n + "</i>"); cv.append(t); S.tag = t; }
  }
  async function show(p) {
    const me = S, dir = p > me.page ? 1 : -1; if (p === me.page) return; me.page = p; if (me.tag) me.tag.firstChild.data = p; L.riffled = p > 1 ? { id: me.id, p } : null; const seq = ++me.seq;
    const im = p > 1 ? await load(me.id, p) : null; if (S !== me || seq !== me.seq || (p > 1 && !im)) return; [p + 1, p + 2, p - 1].filter((q) => q > 1 && q <= me.n).forEach((q) => load(me.id, q));
    const old = me.top; let el = null; if (im) { el = im.cloneNode(); el.className = "rf-t"; el.alt = ""; el.draggable = false; me.sh.append(el); } me.top = el;
    const fast = performance.now() - me.at < 80; me.at = performance.now(); if (still() || fast) { if (old) old.remove(); return; }  // 掃得很快：直接換，不要一堆紙同時在飛
    if (dir > 0) { const from = old || me.sh.querySelector("img:not(.rf-b):not(.rf-t)"), g = from.cloneNode(); g.className = "rf-g"; if (el) el.after(g); else me.sh.append(g); if (old) old.remove(); g.animate([{ transform: "none" }, { transform: "translateX(-46%) rotate(-13deg)", opacity: 0 }], { duration: 300, easing: "cubic-bezier(.4,.1,.7,1)" }).onfinish = () => g.remove(); }
    else { const g = el || null; if (g) g.animate([{ transform: "translateX(-46%) rotate(-13deg)", opacity: 0 }, { transform: "none", opacity: 1 }], { duration: 260, easing: "cubic-bezier(.2,.9,.3,1)" }).onfinish = () => old && old.remove(); else if (old) old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160 }).onfinish = () => old.remove(); }
  }
  function leave() { clearTimeout(wait); if (!S) return; const s = S; S = null; L.riffled = null;  // 封面回到第一頁了：之後打開是上次讀的地方，不是剛才翻到的那一頁
    s.cv.classList.remove("rf"); if (s.tag) { s.tag.classList.add("bye"); setTimeout(() => s.tag.remove(), 200); } s.sh.querySelectorAll(".rf-b").forEach((b) => { b.classList.remove("in"); setTimeout(() => b.remove(), 320); }); if (s.top) { const o = s.top; o.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 220, fill: "forwards" }).onfinish = () => o.remove(); } setTimeout(() => { if (L.riffled && L.riffled.id === s.id && !S) L.riffled = null; }, 500); }
  list.addEventListener("pointerover", (e) => { if (e.pointerType === "touch" || !e.target.closest) return; const cv = e.target.closest(".row.gc > .cv, .row.bc > .cv"); if (cv && S && S.cv === cv) return; if (S) leave(); clearTimeout(wait); if (cv && !cv.classList.contains("own")) { const x = e.clientX; wait = setTimeout(() => enter(cv, S_x != null ? S_x : x), 110); } }, { passive: true });
  let S_x = null; list.addEventListener("pointermove", (e) => { S_x = e.clientX; if (!S) return; if (e.buttons) return; if (e.clientX < S.x0) { S.x0 = e.clientX; } show(PR.riffleAt(e.clientX - S.x0, S.r - S.x0, S.n)); }, { passive: true });
  list.addEventListener("pointerleave", leave); list.addEventListener("dragstart", leave, true); list.addEventListener("scroll", leave, { passive: true, capture: true });
  const open = L.openReader; L.openReader = (id) => { const r = L.riffled; if (r && r.id === id && PR.navigate && L.readerUrl) { const u = L.readerUrl(id); L.riffled = null; leave(); return PR.navigate(u + "#page=" + r.p) || (location.href = u + "#page=" + r.p); } return open(id); };
})(window.PR);
