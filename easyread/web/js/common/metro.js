/* 領域地鐵圖（透視的「領域」）：每條線是一種解這個問題的想法，站是真的論文、由左到右是年份，同一篇在兩條線上就是轉乘站；你正在讀的這一篇是「你在這裡」。
   - 滑過一條線只看那條線，點一站看它做了什麼；文獻庫有的站是實心的。小列車一直往右開。拖著移動、滾輪縮放。
   - 下面是該照什麼順序讀、還沒解決的問題。
   PR.metroLayout（資料 → 位置）、PR.metroPath（一串站 → 轉彎圓圓的路線）是純函式（tests/test_xray.cjs）。 */
(function (PR) {
  "use strict";
  const GAP = 112;
  PR.metroLayout = function (f) {
    const works = f.works || {}, year = (id) => (id === "me" ? f.me.y || 9999 : works[id].y || 0), here = f.here || [];
    /* 線的上下順序：這一篇接的那幾條放中間 */
    const order = f.lines.map((_, i) => i).filter((i) => !here.includes(i)), mid = Math.floor(order.length / 2); order.splice(mid, 0, ...here);
    const row = {}; order.forEach((i, k) => { row[i] = k; });
    const seq = f.lines.map((ln, i) => { const ids = ln.st.map((s) => s.id); if (here.includes(i)) { const at = ids.findIndex((id) => year(id) > year("me")); ids.splice(at < 0 ? ids.length : at, 0, "me"); } return ids; });
    const st = {}; seq.forEach((ids, i) => ids.forEach((id) => { (st[id] = st[id] || { id, lines: [] }).lines.push(i); }));
    /* 年份 → 橫的位置：隔得久的寬一點；同一年擠在一條線上的往右錯開 */
    const ys = Array.from(new Set(Object.keys(st).map(year))).sort((a, b) => a - b), room = {}, X = {}; let x = 0;
    for (const y of ys) { let most = 1; seq.forEach((ids) => { most = Math.max(most, ids.filter((id) => year(id) === y).length); }); room[y] = most; }
    ys.forEach((y, k) => { if (k) x += 118 + Math.min(3, y - ys[k - 1] - 1) * 22 + (room[ys[k - 1]] - 1) * 104; X[y] = x; });
    const slot = {};
    for (const s of Object.values(st)) { const y = year(s.id); let k = 0; seq.forEach((ids) => { const same = ids.filter((id) => year(id) === y), i = same.indexOf(s.id); if (i > k) k = i; }); slot[s.id] = k; s.x = X[y] + k * 104; s.y = Math.round(s.id === "me" ? s.lines.reduce((a, i) => a + row[i], 0) / s.lines.length * GAP : row[s.lines[0]] * GAP); s.year = y; }
    /* 換列的地方要夠寬才轉得過去（四十五度）：不夠就把後面的整個往右推 */
    for (let it = 0; it < 6; it++) { let ok = true; for (const ids of seq) for (let k = 1; k < ids.length; k++) { const a = st[ids[k - 1]], b = st[ids[k]], need = Math.abs(b.y - a.y) + (b.y === a.y ? 0 : 54), lack = need - (b.x - a.x); if (lack > 0) { ok = false; const from = b.x; for (const s of Object.values(st)) if (s.x >= from) s.x += lack; for (const y of ys) if (X[y] >= from) X[y] += lack; } } if (ok) break; }
    const max = Math.max(...Object.values(st).map((s) => s.x));
    const lines = seq.map((ids, i) => { const pts = ids.map((id) => [st[id].x, st[id].y]), r = row[i] * GAP; const a = pts[0], b = pts[pts.length - 1]; return { i, y: r, pts: [[Math.min(a[0] - 64, a[0]), r]].concat(a[1] !== r ? [[a[0] - 40, r]] : [], pts, [[b[0] + 58, b[1] === r ? r : r]]).filter((p, k, all) => !k || p[0] !== all[k - 1][0] || p[1] !== all[k - 1][1]) }; });
    return { w: max, h: (f.lines.length - 1) * GAP, st: Object.values(st), lines, years: ys.filter((y) => y > 0 && y < 9999).map((y) => ({ y, x: X[y] })) };  // 不知道年份的（0、9999）只用來排位置，不標
  };
  PR.metroPath = function (pts, r) {
    r = r || 16; const P = [pts[0]];
    for (let i = 1; i < pts.length; i++) { const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], dy = Math.abs(y1 - y0), dx = x1 - x0; if (dy > 0.5) { const d = Math.min(dy, Math.max(8, dx - 12)), a = x0 + (dx - d) / 2; P.push([a, y0], [a + d, y1]); } P.push([x1, y1]); }
    let d = "M" + P[0].map((v) => +v.toFixed(1)).join(" ");
    for (let i = 1; i < P.length - 1; i++) { const [ax, ay] = P[i - 1], [bx, by] = P[i], [cx, cy] = P[i + 1], l1 = Math.hypot(bx - ax, by - ay), l2 = Math.hypot(cx - bx, cy - by); if (l1 < 0.5 || l2 < 0.5 || Math.abs((bx - ax) * (cy - by) - (by - ay) * (cx - bx)) < 0.5) { d += "L" + bx.toFixed(1) + " " + by.toFixed(1); continue; } const k = Math.min(r, l1 / 2, l2 / 2); d += "L" + (bx - ((bx - ax) / l1) * k).toFixed(1) + " " + (by - ((by - ay) / l1) * k).toFixed(1) + "Q" + bx.toFixed(1) + " " + by.toFixed(1) + " " + (bx + ((cx - bx) / l2) * k).toFixed(1) + " " + (by + ((cy - by) / l2) * k).toFixed(1); }
    const e = P[P.length - 1]; return d + "L" + e[0].toFixed(1) + " " + e[1].toFixed(1);
  };
  /* 站名放上面還是下面：先放本篇，再一站一站挑「撞到別的字、壓到線」最少的那一邊；兩邊都擠就只留名稱、不寫第二行。
     st：[{x, y, w, w2, me}]（w、w2 是兩行字的寬），ink：線上取的點 [[x, y]]。回傳 [{up, sub}]。 */
  PR.metroLabels = function (st, ink) {
    const out = [], put = [], box = (s, up, sub) => { const w = Math.max(s.w, sub ? s.w2 : 0) / 2 + 5; return up ? [s.x - w, s.y - (sub ? 48 : 33), s.x + w, s.y - 13] : [s.x - w, s.y + 15, s.x + w, s.y + (sub ? 50 : 34)]; };
    const hit = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])), dots = st.map((s) => [s.x - 12, s.y - 12, s.x + 12, s.y + 12]);
    st.map((s, i) => i).sort((a, b) => (st[b].me ? 1 : 0) - (st[a].me ? 1 : 0) || st[a].x - st[b].x).forEach((i) => {
      const s = st[i]; if (s.me) { put.push([s.x - 30, s.y - 46, s.x + 30, s.y - 18], [s.x - s.w / 2 - 5, s.y + 20, s.x + s.w / 2 + 5, s.y + 44]); out[i] = { up: false, sub: false }; return; }
      let best = null;
      for (const up of [i % 2 === 0, i % 2 !== 0]) for (const sub of [true, false]) {
        const b = box(s, up, sub), cost = put.reduce((n, o) => n + hit(b, o) * 3, 0) + dots.reduce((n, o, k) => n + (k === i ? 0 : hit(b, o) * 2), 0) + ink.reduce((n, q) => n + (q[0] > b[0] && q[0] < b[2] && q[1] > b[1] && q[1] < b[3] ? 60 : 0), 0) + (sub ? 0 : 130) + (up === (i % 2 === 0) ? 0 : 8);
        if (!best || cost < best.cost) best = { cost, up, sub, b };
      }
      put.push(best.b); out[i] = { up: best.up, sub: best.sub };
    });
    return out;
  };
  if (!PR.$ || !document.body) return;
  const t = PR.t, esc = PR.esc, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches, short = (s, n) => (s.length > n ? s.slice(0, n - 1) + "…" : s), HUE = [262, 158, 38, 322, 205];
  let M = null;
  const name = (n) => { const h = String(n.t).split(/:\s/)[0]; return short(h.length <= 26 && h.length > 1 ? h : n.t, 24); };
  PR.metro = function (box, f, S) {
    const L = PR.metroLayout(f), w = {}; f.lines.forEach((ln) => ln.st.forEach((s) => { w[s.id] = w[s.id] || s.w; })); S.works = f.works;
    const pad = 96, W = L.w + pad * 2 + 90, H = L.h + 190;
    const st = L.st.map((s) => { const me = s.id === "me", n = me ? null : f.works[s.id], ys = s.lines.map((i) => L.lines[i].y), up = (s.lines[0] + Math.round(s.x / 104)) % 2 === 0; return '<g class="ms' + (me ? " me" : "") + (n && n.lib ? " have" : "") + (s.lines.length > 1 ? " x2" : "") + '" data-ms="' + s.id + '" data-l="' + s.lines.join(" ") + '" transform="translate(' + s.x + " " + s.y + ')" style="--h:' + HUE[s.lines[0]] + '" tabindex="0" role="button" aria-label="' + esc(me ? S.title : n.t) + '">' + (me ? '<circle class="pl" r="17"/><circle class="pl b" r="17"/><rect class="hv" x="-15" y="-15" width="30" height="30" rx="15"/><circle class="in" r="6"/>' : s.lines.length > 1 ? '<rect class="hv" x="-10" y="-10" width="20" height="20" rx="10"/>' : '<circle class="hv" r="9"/>') + (me ? '<text y="-30" class="mh">' + t("本篇") + '</text><text y="38" class="mt">' + esc(short(S.title.split(/:\s/)[0], 24)) + '</text>' : '<text y="' + (up ? -34 : 29) + '" class="mt">' + esc(name(n)) + '</text><text y="' + (up ? -19 : 45) + '" class="mw">' + esc(w[s.id] || "") + "</text>") + "</g>"; }).join("");
    box.innerHTML = '<section class="mt-s"><h1>' + PR.md(f.q || "") + '</h1><div class="mt-m"><svg viewBox="0 0 ' + W + " " + H + '"><g class="mv"><g transform="translate(' + pad + ' 96)"><g class="my">' + L.years.map((y) => '<line x1="' + y.x + '" x2="' + y.x + '" y1="-74" y2="' + (L.h + 62) + '"/><text x="' + y.x + '" y="' + (L.h + 82) + '">' + y.y + "</text>").join("") + "</g>" + L.lines.map((l) => { const d = PR.metroPath(l.pts, 18); return '<g class="ml" data-ml="' + l.i + '" style="--h:' + HUE[l.i] + '"><path class="hit" d="' + d + '"/><path class="ln" pathLength="1" d="' + d + '"/>' + (still() ? "" : '<circle class="tr" r="4.5"><animateMotion dur="' + (9 + l.i * 1.7) + 's" repeatCount="indefinite" path="' + d + '"/></circle>') + "</g>"; }).join("") + st + "</g></g></svg></div>" +
      '<div class="mt-l">' + f.lines.map((l, i) => '<button type="button" data-ml="' + i + '" style="--h:' + HUE[i] + '"><i></i><b>' + esc(l.n) + "</b><span>" + PR.md(l.s) + "</span></button>").join("") + "</div>" +
      (f.path.length ? '<div class="mt-p"><h4>' + t("建議閱讀順序") + '</h4><div class="mt-r">' + f.path.map((p, i) => PR.workRow(f.works[p.id], '<p class="wy"><em>' + (i + 1) + "</em>" + esc(p.why) + "</p>")).join("") + "</div></div>" : "") + (f.open.length ? '<div class="mt-o"><h4>' + t("待解問題") + "</h4>" + f.open.map((o) => "<p>" + PR.md(o) + "</p>").join("") + "</div>" : "") + "</section>";
    const svg = box.querySelector("svg"), ink = [], gs = Array.from(svg.querySelectorAll(".ms")), len = (g, k) => { const x = g.querySelector(k); return x && x.textContent ? x.getComputedTextLength() : 0; };
    svg.querySelectorAll(".ml .ln").forEach((l) => { const n = l.getTotalLength(); for (let i = 0; i <= n; i += 13) { const q = l.getPointAtLength(i); ink.push([q.x, q.y]); } });
    PR.metroLabels(L.st.map((s, i) => ({ x: s.x, y: s.y, w: len(gs[i], ".mt"), w2: len(gs[i], ".mw"), me: s.id === "me" })), ink).forEach((a, i) => {
      if (L.st[i].id === "me") return; const g = gs[i], a1 = g.querySelector(".mt"), a2 = g.querySelector(".mw"); a1.setAttribute("y", a.up ? (a.sub ? -34 : -19) : 29); a2.setAttribute("y", a.up ? -19 : 45); if (!a.sub) a2.remove(); });
    M = { svg, g: svg.querySelector(".mv"), k: 1, x: 0, y: 0, W, H, S, f }; const vis = box.querySelector(".mt-m").clientWidth, h = Math.min(560, Math.max(300, (H / W) * vis)); box.querySelector(".mt-m").style.height = h + "px";
    if (W * (h / H) > vis * 1.35) { const me = L.st.find((s) => s.id === "me"); M.k = Math.min(1.8, (vis / W) ? (h / H) / (vis / W) : 1); M.x = me ? Math.max(W - W * M.k, Math.min(0, W / 2 - (me.x + pad) * M.k)) : 0; put(); }
  };
  const put = () => M.g.setAttribute("transform", "translate(" + M.x.toFixed(1) + " " + M.y.toFixed(1) + ") scale(" + M.k.toFixed(3) + ")");
  const lit = (i) => { if (!M || !M.svg.isConnected) return; M.svg.classList.toggle("lit", i != null); M.svg.querySelectorAll(".ml").forEach((g) => g.classList.toggle("on", i != null && +g.dataset.ml === i)); M.svg.querySelectorAll(".ms").forEach((g) => g.classList.toggle("on", i != null && g.dataset.l.split(" ").includes(String(i)))); M.svg.closest(".mt-s").querySelectorAll(".mt-l button").forEach((b) => b.classList.toggle("on", i != null && +b.dataset.ml === i)); };
  function pop(g) {
    const old = document.querySelector(".mt-c"); if (old) old.remove(); if (!g) return; const id = g.dataset.ms; if (id === "me") return;
    const n = M.f.works[id], host = M.svg.closest(".mt-m"), r = g.getBoundingClientRect(), b = host.getBoundingClientRect(), c = PR.el("div", { class: "mt-c" }, PR.workRow(n) + (n.abs ? '<p class="ab" lang="en">' + esc(n.abs) + "</p>" : "")); host.append(c);
    const x = Math.max(10, Math.min(b.width - c.offsetWidth - 10, r.left - b.left + r.width / 2 - c.offsetWidth / 2)), below = r.bottom - b.top + 12; c.style.left = x + "px"; c.style.top = (below + c.offsetHeight < b.height - 6 ? below : Math.max(8, r.top - b.top - c.offsetHeight - 12)) + "px";
  }
  document.addEventListener("pointerover", (e) => { if (!M || !e.target.closest) return; const l = e.target.closest("[data-ml]"), s = e.target.closest(".ms"); if (e.target.closest(".mt-m, .mt-l")) lit(l ? +l.dataset.ml : s ? +s.dataset.l.split(" ")[0] : null); }, { passive: true });
  document.addEventListener("click", (e) => { if (!M || !M.svg.isConnected || !e.target.closest || M.moved) return; const s = e.target.closest(".ms"); if (s && M.svg.contains(s)) { e.stopPropagation(); pop(s); } else if (e.target.closest(".mt-m") && !e.target.closest(".mt-c")) pop(null); }, true);
  document.addEventListener("pointerdown", (e) => {
    if (!M || !M.svg.isConnected || e.button || !e.target.closest || !e.target.closest(".mt-m svg")) return; const k = M.W / M.svg.clientWidth, sx = e.clientX, sy = e.clientY, ox = M.x, oy = M.y; M.moved = false;
    const mv = (ev) => { if (!M.moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return; if (!M.moved) { M.moved = true; pop(null); } M.x = ox + (ev.clientX - sx) * k; M.y = oy + (ev.clientY - sy) * k; put(); }, up = () => { removeEventListener("pointermove", mv); setTimeout(() => { if (M) M.moved = false; }, 0); };
    addEventListener("pointermove", mv); addEventListener("pointerup", up, { once: true });
  });
  document.addEventListener("wheel", (e) => { if (!M || !M.svg.isConnected || !(e.ctrlKey || e.metaKey) || !e.target.closest || !e.target.closest(".mt-m")) return; e.preventDefault(); const r = M.svg.getBoundingClientRect(), s = M.W / r.width, px = (e.clientX - r.left) * s, py = (e.clientY - r.top) * s, k = Math.max(0.7, Math.min(4, M.k * Math.exp(-e.deltaY * 0.01))), f = k / M.k; M.x = px - (px - M.x) * f; M.y = py - (py - M.y) * f; M.k = k; put(); }, { passive: false });
})(window.PR);
