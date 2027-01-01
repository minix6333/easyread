/* 統計頁：上面一排數字；閱讀時間軸（每一天讀的那幾份立在架子上，讀得越久越高，後面的水波是那天的總量，
   游標經過的地方會隆起來，左右拖著看）；未讀、在讀、已讀三疊紙；每月筆記、最常讀的。
   PR.timelineLayout 是純函式（tests/test_stats.cjs）：哪一天放在哪、中間沒讀的日子縮成多寬。 */
(function (PR) {
  "use strict";
  /* days：{日期: [[id, 秒, 則數]]} → {w, cols: [{d, x, w, items: [{id, sec, n, h}]}], months: [{x, y, m}]}。連續的日子靠著，隔很久的縮成一小段 */
  PR.timelineLayout = function (days, today) {
    const keys = Object.keys(days).filter((d) => days[d].length).sort(), cols = [], months = []; let x = 26, last = null, mon = "";
    const n = (a, b) => Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8))) / 864e5);
    for (const d of keys) {
      if (last) x += Math.min(64, 12 + (n(last, d) - 1) * 9);
      const items = days[d].map(([id, sec, acts]) => ({ id, sec, n: acts, h: Math.round(74 + Math.min(52, Math.sqrt(sec / 60) * 9 + Math.sqrt(acts) * 7)) })), w = Math.max(56, 56 + (items.length - 1) * 34);
      if (d.slice(0, 7) !== mon) { mon = d.slice(0, 7); months.push({ x, y: +mon.slice(0, 4), m: +mon.slice(5) }); }
      cols.push({ d, x, w, now: d === today, items, sum: days[d].reduce((s, r) => s + r[1] + r[2] * 90, 0) }); x += w; last = d;
    }
    return { w: x + 26, cols, months };
  };
  /* 水波：每一天中間一個高度，中間用圓滑的曲線接起來；兩頭落到底 */
  PR.waveLine = function (pts, base) {
    if (!pts.length) return ""; let d = "M" + (pts[0][0] - 40) + " " + base; const P = [[pts[0][0] - 40, base]].concat(pts, [[pts[pts.length - 1][0] + 40, base]]);
    for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], m = (a[0] + b[0]) / 2; d += "C" + m.toFixed(1) + " " + a[1].toFixed(1) + " " + m.toFixed(1) + " " + b[1].toFixed(1) + " " + b[0].toFixed(1) + " " + b[1].toFixed(1); }
    return d;
  };
  const L = PR.lib;
  if (!L || !L.PAGES || !PR.$) return;
  const t = PR.t, esc = PR.esc, ic = (n) => PR.icon(n, "sm"), still = () => matchMedia("(prefers-reduced-motion: reduce)").matches, pad = (n) => String(n).padStart(2, "0");
  const today = () => { const d = new Date(); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); };
  const hm = (s) => (s >= 3600 ? [(s / 3600).toFixed(s >= 36000 ? 0 : 1).replace(/\.0$/, ""), t("小時")] : [String(Math.round(s / 60)), t("分鐘")]);
  const pic = (i, w) => (i.cover || i.thumb || "").replace(/page-001\.webp.*/, "page-001.webp?w=" + (w || 300) + "&v=2").replace(/["'()\\]/g, encodeURIComponent);
  let T = null, loading = false, at = 0, sigs = "";
  /* 打開這一面就看一次有沒有新的（最多一分鐘一次）；先顯示手上的，真的變了才重畫 */
  async function load() { if (loading) return; loading = true; at = Date.now(); let d; try { d = (await PR.api("/api/timeline")).days; } catch (e) { d = T || {}; } loading = false; const same = T && JSON.stringify(T) === JSON.stringify(d); T = d; if (!same && L.view === "stats") L.render(); }

  const num = (icon, v, u, l) => '<div><b data-count="' + v + '">' + v + (u ? "<small>" + u + "</small>" : "") + "</b><span>" + ic(icon) + l + "</span></div>";
  function shelf() {
    if (!T || Date.now() - at > 60000) load(); if (!T) { return '<div class="tml sk-load"></div>'; }
    const A = PR.timelineLayout(Object.fromEntries(Object.entries(T).map(([d, r]) => [d, r.filter((x) => L.byId(x[0]))])), today()); if (!A.cols.length) return '<div class="tml none">' + PR.art("clock") + "<p>" + t("尚無閱讀紀錄") + "</p></div>";
    const H = 196, top = Math.max(...A.cols.map((c) => c.sum), 60), pts = A.cols.map((c) => [c.x + c.w / 2, 172 - Math.sqrt(c.sum / top) * 158]), line = PR.waveLine(pts, 176);
    return '<div class="tml" tabindex="-1"><div class="tml-in" style="width:' + A.w + 'px"><svg class="tml-v" width="' + A.w + '" height="' + H + '" aria-hidden="true"><defs><linearGradient id="tml-g" x1="0" x2="1"><stop offset="0" stop-color="var(--acc-a)"/><stop offset=".55" stop-color="var(--acc-b)"/><stop offset="1" stop-color="var(--acc-c)"/></linearGradient><linearGradient id="tml-f" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><mask id="tml-m"><rect width="100%" height="176" fill="url(#tml-f)"/></mask></defs><path d="' + line + 'Z" fill="url(#tml-g)" mask="url(#tml-m)"/><path class="ln" pathLength="1" d="' + line + '" fill="none" stroke="url(#tml-g)" stroke-width="2.2"/></svg>' +
      A.months.map((m) => '<span class="tml-mo" style="left:' + m.x + 'px">' + PR.monthName(m.m) + "</span>").join("") + A.cols.map((c) => '<div class="tml-d' + (c.now ? " now" : "") + '" style="left:' + c.x + "px;width:" + c.w + 'px">' + c.items.map((x, k) => { const i = L.byId(x.id), wide = i.kind === "slides"; return '<a class="tml-b' + (wide ? " w" : "") + '" href="/read/' + x.id + '" data-tl="' + x.id + '" draggable="false" style="--h:' + (wide ? Math.round(x.h * 0.72) : x.h) + "px;left:" + k * 34 + "px;z-index:" + (20 - k) + '" data-tip="' + esc((PR.titles(i).short || PR.titles(i).main) + " · " + [x.sec >= 30 ? hm(x.sec).join(" ") : "", x.n ? t("{n} 則筆記", { n: x.n }) : ""].filter(Boolean).join(" · ")).replace(/ · $/, "") + '"><img src="' + pic(i, 200) + '" alt="" loading="lazy" draggable="false"></a>'; }).join("") + "<time>" + (c.now ? t("今天") : +c.d.slice(8)) + "</time></div>").join("") + "</div></div>";
  }
  /* 一疊紙：張數照比例，最上面是最近讀的那一份 */
  function piles(it) {
    const g = [["unread", t("未读")], ["reading", t("在读")], ["done", t("已读")]].map(([k, l]) => [k, l, it.filter((i) => (i.status || "unread") === k)]), max = Math.max(1, ...g.map((x) => x[2].length));
    return '<div class="plz">' + g.map(([k, l, list]) => { const n = list.length ? Math.max(1, Math.round((list.length / max) * 13)) : 0, first = list.slice().sort((a, b) => String(b.last_opened || b.added).localeCompare(String(a.last_opened || a.added)))[0]; return '<button type="button" data-pl="' + k + '"><span class="plz-s" style="--n:' + n + '">' + Array.from({ length: n }, (_, i) => '<i class="hv" style="--i:' + i + ";--r:" + (((i * 37 + k.length * 11) % 9) - 4) * 0.5 + "deg" + (i === n - 1 && first ? ";background-image:url('" + pic(first, 300) + "')" : "") + '"></i>').join("") + '</span><b data-count="' + list.length + '">' + list.length + "</b><em>" + l + "</em></button>"; }).join("") + "</div>";
  }
  const bars = (rows, fmt) => { const max = Math.max(1, ...rows.map((r) => r[1])); return '<div class="brz">' + rows.map((r, k) => '<div style="--i:' + k + '"' + (r[3] ? ' data-tl="' + r[3] + '"' : "") + ">" + (r[2] || "") + "<span>" + esc(r[0]) + '</span><i><i style="--w:' + (r[1] / max).toFixed(3) + '"></i></i><em>' + fmt(r[1]) + "</em></div>").join("") + "</div>"; };
  const mini = (i) => '<u class="brz-c" style="background-image:url(\'' + pic(i, 200) + '\')"></u>';
  function render(el) {
    const H = L.homeData(); if (!H) { L.loadHome(); if (!el.firstChild) el.innerHTML = PR.skel("tile", 6); return; }
    const it = L.items, words = L.notes.reduce((n, x) => n + (x.chars || 0), 0), now = new Date(), mon = Array.from({ length: 6 }, (_, k) => { const d = new Date(now.getFullYear(), now.getMonth() - 5 + k, 1), key = d.getFullYear() + "-" + pad(d.getMonth() + 1); return [d.getMonth() + 1, Object.keys(H.days).filter((x) => x.startsWith(key)).reduce((n, x) => n + H.days[x].acts, 0)]; }), mx = Math.max(1, ...mon.map((m) => m[1]));
    const top = H.top.map(([id, s]) => { const note = id.startsWith("n:"), p = note ? null : L.byId(id), n = note ? L.notes.find((x) => x.id === id.slice(2)) : null; return s < 60 ? null : p ? [PR.titles(p).short || PR.titles(p).main, s, mini(p), p.id] : n ? [n.title || t("未命名筆記"), s, PR.tintIcon(n.icon, n.color, "notes")] : null; }).filter(Boolean).slice(0, 7);
    const most = it.slice().sort((a, b) => b.notes + b.highlights - a.notes - a.highlights).filter((i) => i.notes + i.highlights).slice(0, 7).map((i) => [PR.titles(i).short || PR.titles(i).main, i.notes + i.highlights, mini(i), i.id]);
    const h = '<div class="stz"><div class="stz-n">' + num("clock", ...hm(H.total_sec), t("累計閱讀")) + num("fire", H.streak, t("天"), t("連續")) + num("book", it.length, "", t("文件")) + num("notes", L.notes.length, "", t("筆記")) + num("words", ...(words < 10000 ? [words, t("字")] : PR.lang === "en" ? [(words / 1000).toFixed(0) + "k", t("字")] : [(words / 10000).toFixed(1), t("萬字")]), t("筆記字數")) + num("highlighter", it.reduce((n, i) => n + i.notes + i.highlights, 0), "", t("畫線和頁面筆記")) + '</div><section class="full"><h3>' + t("閱讀時間軸") + "</h3>" + shelf() + '</section><div class="stz-g"><section><h3>' + t("閱讀進度") + "</h3>" + piles(it) + "</section><section><h3>" + t("每月筆記數") + '</h3><div class="mnz">' + mon.map(([m, n], k) => '<div style="--i:' + k + '"><b>' + (n || "") + '</b><i' + (n ? "" : ' class="nil"') + ' style="--v:' + (n / mx).toFixed(3) + '"></i><em>' + PR.monthName(m) + "</em></div>").join("") + "</div></section>" + (top.length ? "<section><h3>" + t("近一個月閱讀最久") + "</h3>" + bars(top, (s) => hm(s).join(" ")) + "</section>" : "") + (most.length ? "<section><h3>" + t("筆記最多") + "</h3>" + bars(most, String) + "</section>" : "") + "</div></div>";
    if (sigs === h && el.querySelector(".stz")) return; const keep = el.querySelector(".tml"), sx = keep ? keep.scrollLeft : null, fresh = !el.querySelector(".stz"); sigs = h; el.innerHTML = h; if (fresh) { el.firstChild.classList.add("rise"); if (PR.countIn) PR.countIn(el); }
    const s = el.querySelector(".tml:not(.none)"); if (s && s.firstChild) { s.scrollLeft = sx != null && keep.firstChild ? sx : 1e6; }
  }
  L.PAGES.stats.render = render;

  /* 時間軸：游標附近的隆起來（像 Dock）；拖著左右看，放手會滑一下 */
  let raf = 0, mx = null;
  const list = PR.$("#list");
  const swell = () => { raf = 0; const s = list.querySelector(".tml"); if (!s) return; const r = s.getBoundingClientRect(); s.querySelectorAll(".tml-b").forEach((b) => { const d = b.parentNode, x = r.left - s.scrollLeft + d.offsetLeft + b.offsetLeft + b.offsetWidth / 2; if (x < r.left - 80 || x > r.right + 80) return; const k = mx == null || still() ? 1 : 1 + 0.42 * Math.exp(-((x - mx) * (x - mx)) / 5200); b.style.setProperty("--k", k.toFixed(3)); }); };
  list.addEventListener("pointermove", (e) => { const s = e.target.closest && e.target.closest(".tml"); if (!s && mx == null) return; mx = s ? e.clientX : null; if (!raf) raf = requestAnimationFrame(swell); }, { passive: true });
  list.addEventListener("pointerleave", () => { mx = null; if (!raf) raf = requestAnimationFrame(swell); });
  list.addEventListener("pointerdown", (e) => {
    const s = e.button === 0 && e.target.closest && e.target.closest(".tml"); if (!s) return; const x0 = e.clientX, l0 = s.scrollLeft, tr = [[x0, performance.now()]]; let on = false, v = 0; s._stop && s._stop(); e.preventDefault();
    const mv = (ev) => { if (!on) { if (Math.abs(ev.clientX - x0) < 4) return; on = true; s.setPointerCapture(ev.pointerId); s.classList.add("drag"); } s.scrollLeft = l0 - (ev.clientX - x0); tr.push([ev.clientX, performance.now()]); if (tr.length > 6) tr.shift(); };
    const up = () => { s.removeEventListener("pointermove", mv); s.removeEventListener("pointerup", up); s.removeEventListener("pointercancel", up); s.classList.remove("drag"); if (!on) return; s._dragged = true; setTimeout(() => (s._dragged = false), 0); const a = tr[0], b = tr[tr.length - 1]; v = ((b[0] - a[0]) / Math.max(16, b[1] - a[1])) * 16; if (performance.now() - b[1] > 80 || still()) return; let go = true; s._stop = () => (go = false); const step = () => { if (!go || Math.abs(v) < 0.3) return; s.scrollLeft -= v; v *= 0.95; requestAnimationFrame(step); }; requestAnimationFrame(step); };
    s.addEventListener("pointermove", mv); s.addEventListener("pointerup", up); s.addEventListener("pointercancel", up);
  });
  list.addEventListener("click", (e) => {
    if (L.view !== "stats" || !e.target.closest) return; const b = e.target.closest("[data-tl]"), p = e.target.closest("[data-pl]"), s = e.target.closest(".tml"); if (s && s._dragged) { e.preventDefault(); e.stopPropagation(); return; }
    if (b) { e.preventDefault(); e.stopPropagation(); L.openReader(b.dataset.tl); } else if (p) { L.view = "all"; L.tag = null; L.V.f = { status: [p.dataset.pl] }; L.render(); L.listIn && L.listIn(); }
  }, true);
})(window.PR);
