/* 關聯圖：筆記、文件、標籤之間的連線（資料是 /api/notes 每一份的 links、tags、papers，見 notes.py 的 facts）。
   PR.openGraph({ focus })：滿版的圖，可以拖、縮放、找；滑過一個點亮出和它相連的，點了打開。focus 是現在這份筆記（"n:id"），「附近」只看和它有關的。
   點會自己散開（力學模擬），穩下來就停止計算，不會一直吃電。
   PR.noteGraphData(notes, papers, opts) 是純函式（tests/test_notegraph.cjs）。 */
(function (PR) {
  "use strict";
  /* → { nodes: [{id, kind: "note"|"paper"|"tag", label, color, deg}], edges: [[i, j]] }；連不到任何東西的筆記也在（孤島），沒被連到的文件不放 */
  PR.noteGraphData = function (notes, papers, o) {
    o = o || {};
    const nodes = [], at = new Map(), edges = [], seen = new Set(), P = new Map((papers || []).map((p) => [p.id, p]));
    const add = (id, kind, label, color) => { if (!at.has(id)) { at.set(id, nodes.length); nodes.push({ id, kind, label, color: color || "", deg: 0 }); } return at.get(id); };
    const link = (a, b) => { if (a === b) return; const k = Math.min(a, b) + "-" + Math.max(a, b); if (seen.has(k)) return; seen.add(k); edges.push([a, b]); nodes[a].deg++; nodes[b].deg++; };
    for (const n of notes) add("n:" + n.id, "note", n.title || "", n.color);
    for (const n of notes) {
      const me = at.get("n:" + n.id);
      for (const l of (n.links || []).concat((n.papers || []).map((p) => "p:" + p))) {
        if (l[0] === "n") { if (at.has(l)) link(me, at.get(l)); continue; }
        if (o.papers === false) continue;
        const p = P.get(l.slice(2)); if (p) link(me, add(l, "paper", p.label));
      }
      if (o.tags) for (const t of n.tags || []) link(me, add("t:" + t.toLowerCase(), "tag", "#" + t));
    }
    if (o.near && at.has(o.near)) {  // 只看附近：兩步以內
      const nb = nodes.map(() => []); edges.forEach(([a, b]) => { nb[a].push(b); nb[b].push(a); });
      let ring = new Set([at.get(o.near)]); const keep = new Set(ring);
      for (let k = 0; k < 2; k++) { const nx = new Set(); ring.forEach((i) => nb[i].forEach((j) => { if (!keep.has(j)) { keep.add(j); nx.add(j); } })); ring = nx; }
      const map = new Map(); const ns = nodes.filter((_, i) => { if (!keep.has(i)) return false; map.set(i, map.size); return true; });
      return { nodes: ns, edges: edges.filter(([a, b]) => keep.has(a) && keep.has(b)).map(([a, b]) => [map.get(a), map.get(b)]) };
    }
    return { nodes, edges };
  };
  if (typeof document === "undefined" || !document.body || !PR.el) return;

  PR.openGraph = async function (o) {
    o = o || {};
    const t = PR.t, ic = (n) => PR.icon(n, "sm");
    let notes = [], papers = [];
    try { const [a, b] = await Promise.all([PR.api("/api/notes"), PR.api("/api/library").catch(() => ({ items: [] }))]); notes = a.items || []; papers = (b.items || []).map((p) => ({ id: p.id, label: (PR.titles ? PR.titles(p).main : p.title_zh || p.title_en) || p.id })); } catch (e) { return PR.toast(PR.esc(e.message)); }
    const pref = Object.assign({ papers: true, tags: true, near: !!o.focus }, PR.ls.get("foli-graph", {}) || {}); if (!o.focus) pref.near = false;
    const box = PR.el("div", { class: "ng", role: "dialog", "aria-label": t("關聯圖") }, '<canvas></canvas><div class="ng-top"><b>' + ic("graph") + t("關聯圖") + '</b><label class="ng-q">' + ic("search") + '<input spellcheck="false" placeholder="' + t("搜尋") + '"></label><span class="grow"></span>' +
      (o.focus ? '<button type="button" data-g="near">' + t("附近") + "</button>" : "") + '<button type="button" data-g="papers">' + ic("pdf") + t("文件") + '</button><button type="button" data-g="tags">' + ic("tagi") + t("標籤") + '</button><s></s><button type="button" data-g="fit" title="' + t("顯示全部") + '">' + ic("fit") + '</button><button type="button" data-g="x" title="' + t("關閉（Esc）") + '">' + ic("x") + '</button></div><div class="ng-tip"></div>');
    document.body.append(box);
    const cv = box.querySelector("canvas"), x = cv.getContext("2d"), tip = box.querySelector(".ng-tip"), q = box.querySelector("input"), dpr = Math.min(2, devicePixelRatio || 1);
    let G = { nodes: [], edges: [] }, nb = [], view = { x: 0, y: 0, z: 1 }, hot = -1, heat = 0, raf = 0, drag = null, W = 0, H = 0, first = true;
    const cs = () => { const c = getComputedStyle(document.documentElement), v = (n, d) => c.getPropertyValue(n).trim() || d; return { ink: v("--ink", "#eee"), ink3: v("--ink-3", "#888"), acc: v("--accent", "#80a0ff"), paper: v("--sheet", "#16171b"), rule: v("--rule-2", "#444"), tint: (k) => v("--nc-" + k, "") }; };
    let C = cs();
    const rad = (n) => (n.kind === "tag" ? 4 : 5.5) + Math.min(11, Math.sqrt(n.deg) * 2.5);
    const color = (n) => (n.kind === "paper" ? C.tint("orange") : n.kind === "tag" ? C.ink3 : C.tint(n.color) || C.acc);
    function build() {
      const old = new Map(G.nodes.map((n) => [n.id, n]));
      G = PR.noteGraphData(notes, papers, { papers: pref.papers, tags: pref.tags, near: pref.near ? o.focus : "" });
      nb = G.nodes.map(() => new Set()); G.edges.forEach(([a, b]) => { nb[a].add(b); nb[b].add(a); });
      G.nodes.forEach((n, i) => { const w = old.get(n.id), a = i * 2.399963, r = 26 * Math.sqrt(i + 1); n.x = w ? w.x : r * Math.cos(a); n.y = w ? w.y : r * Math.sin(a); n.vx = n.vy = 0; n.a = w ? 1 : 0; });
      hot = -1; heat = 1; box.querySelectorAll("[data-g]").forEach((b) => { if (b.dataset.g in pref) b.classList.toggle("on", !!pref[b.dataset.g]); });
      kick();
    }
    function step() {  // 一步：互斥、連線拉近、往中間靠
      const N = G.nodes, n = N.length, k = heat;
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { const a = N[i], b = N[j]; let dx = a.x - b.x, dy = a.y - b.y, d2 = dx * dx + dy * dy; if (d2 > 160000) continue; if (d2 < 1) { dx = Math.random() - 0.5; dy = Math.random() - 0.5; d2 = 1; } const f = 2300 / d2 * k, d = Math.sqrt(d2); a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f; }
      for (const [i, j] of G.edges) { const a = N[i], b = N[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - 86) * 0.045 * k / Math.max(1, Math.min(a.deg, b.deg) * 0.5); a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f; }
      for (const a of N) { const g = a.deg ? 0.008 : 0.016; a.vx -= a.x * g * k; a.vy -= a.y * g * k; if (drag && drag.n === a) { a.vx = a.vy = 0; continue; } a.vx *= 0.78; a.vy *= 0.78; a.x += Math.max(-26, Math.min(26, a.vx)); a.y += Math.max(-26, Math.min(26, a.vy)); }
      heat *= 0.985;
    }
    const kick = () => { if (!raf) raf = requestAnimationFrame(frame); };
    function frame() {
      raf = 0;
      if (heat > 0.02) { const m = G.nodes.length > 260 ? 1 : 2; for (let i = 0; i < m; i++) step(); if (first && heat < 0.7) { first = false; fit(true); } }
      let more = heat > 0.02;
      for (const n of G.nodes) if (n.a < 1) { n.a = Math.min(1, n.a + 0.07); more = true; }
      if (glide()) more = true;
      draw();
      if (more) kick();
    }
    function draw() {
      const words = q.value.trim().toLowerCase(), hit = (n) => words && n.label.toLowerCase().includes(words), lit = hot >= 0 ? nb[hot] : null;
      x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H); x.translate(view.x, view.y); x.scale(view.z, view.z);
      for (const [i, j] of G.edges) { const a = G.nodes[i], b = G.nodes[j], on = hot >= 0 && (i === hot || j === hot); x.globalAlpha = (hot >= 0 ? (on ? 0.95 : 0.1) : 0.42) * Math.min(a.a, b.a); x.strokeStyle = on ? C.acc : C.ink3; x.lineWidth = (on ? 1.8 : 0.9) / Math.sqrt(view.z); x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke(); }
      const big = view.z > 0.72;
      G.nodes.forEach((n, i) => {
        const r = rad(n) * n.a, dim = (hot >= 0 && i !== hot && !lit.has(i)) || (words && !hit(n)), me = n.id === o.focus, c = color(n);
        x.globalAlpha = dim ? 0.16 : n.a;
        if (!dim && (me || i === hot || hit(n))) { const g = x.createRadialGradient(n.x, n.y, r, n.x, n.y, r * 3.4); g.addColorStop(0, c); g.addColorStop(1, "rgba(0,0,0,0)"); const ga = x.globalAlpha; x.globalAlpha = 0.42; x.fillStyle = g; x.beginPath(); x.arc(n.x, n.y, r * 3.4, 0, 7); x.fill(); x.globalAlpha = ga; }
        x.fillStyle = c; x.beginPath(); if (n.kind === "paper") x.roundRect(n.x - r * 0.86, n.y - r, r * 1.72, r * 2, r * 0.36); else x.arc(n.x, n.y, r, 0, 7); x.fill();
        if (me) { x.lineWidth = 2; x.strokeStyle = C.ink; x.beginPath(); x.arc(n.x, n.y, r + 4, 0, 7); x.stroke(); }
        if (i === hot || (lit && lit.has(i)) || hit(n) || me || (big && hot < 0 && !words) || n.deg > 5) { x.globalAlpha = dim ? 0.2 : (i === hot || me ? 1 : 0.82) * n.a; const fs = (n.kind === "tag" ? 11 : 12) / Math.max(0.8, Math.min(1.5, view.z)); x.font = (i === hot || me ? "600 " : "500 ") + fs + "px Geist, 'IBM Plex Sans TC', system-ui"; x.textAlign = "center"; const s = n.label.length > 22 && i !== hot ? n.label.slice(0, 21) + "…" : n.label || t("未命名筆記"); x.lineWidth = 3.5; x.strokeStyle = C.paper; x.lineJoin = "round"; x.strokeText(s, n.x, n.y + r + fs + 3); x.fillStyle = C.ink; x.fillText(s, n.x, n.y + r + fs + 3); }
      });
      x.globalAlpha = 1;
    }
    let goal = null;
    const glide = () => { if (!goal) return false; for (const k of ["x", "y", "z"]) view[k] += (goal[k] - view[k]) * 0.18; if (Math.abs(goal.x - view.x) + Math.abs(goal.y - view.y) < 0.6 && Math.abs(goal.z - view.z) < 0.002) { Object.assign(view, goal); goal = null; } return true; };
    function fit(soft) { if (!G.nodes.length) return; let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const n of G.nodes) { a = Math.min(a, n.x); b = Math.min(b, n.y); c = Math.max(c, n.x); d = Math.max(d, n.y); } const z = Math.max(0.2, Math.min(2.1, (W - 160) / Math.max(60, c - a), (H - 190) / Math.max(60, d - b))); goal = { z, x: W / 2 - (a + c) / 2 * z, y: H / 2 + 14 - (b + d) / 2 * z }; kick(); }
    const size = () => { W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; if (!view.x && !view.y) { view.x = W / 2; view.y = H / 2; } kick(); };
    const pick = (e) => { const px = (e.clientX - view.x) / view.z, py = (e.clientY - view.y) / view.z; let best = -1, bd = 15 / view.z; G.nodes.forEach((n, i) => { const d = Math.hypot(n.x - px, n.y - py) - rad(n); if (d < bd) { bd = d; best = i; } }); return best; };
    const close = () => { cancelAnimationFrame(raf); removeEventListener("resize", size); document.removeEventListener("keydown", kd, true); box.classList.remove("open"); setTimeout(() => box.remove(), 240); };
    const go = (n) => { if (n.kind === "tag") { q.value = n.label; kick(); return; } close(); if (n.id === o.focus) return; const u = (n.kind === "paper" ? "/read/" : "/note/") + n.id.slice(2); if (PR.navigate) PR.navigate(u); else location.href = u; };
    const kd = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); if (q.value) { q.value = ""; kick(); } else close(); } else if (e.target !== q && !e.metaKey && !e.ctrlKey && e.key.length === 1) { q.focus(); } };
    cv.addEventListener("pointerdown", (e) => { goal = null; const i = pick(e); try { cv.setPointerCapture(e.pointerId); } catch (err) { /* 合成的事件 */ } drag = { i, n: i >= 0 ? G.nodes[i] : null, sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, m: false }; });
    cv.addEventListener("pointermove", (e) => {
      if (drag) { if (!drag.m && Math.hypot(e.clientX - drag.sx, e.clientY - drag.sy) < 4) return; drag.m = true; if (drag.n) { drag.n.x = (e.clientX - view.x) / view.z; drag.n.y = (e.clientY - view.y) / view.z; heat = Math.max(heat, 0.35); } else { view.x = drag.vx + e.clientX - drag.sx; view.y = drag.vy + e.clientY - drag.sy; } kick(); return; }
      const i = pick(e); cv.style.cursor = i >= 0 ? "pointer" : "grab"; if (i !== hot) { hot = i; kick(); }
      if (i >= 0) { const n = G.nodes[i]; tip.innerHTML = "<b>" + PR.esc(n.label || t("未命名筆記")) + "</b><span>" + ({ note: t("筆記"), paper: t("文件"), tag: t("標籤") })[n.kind] + " · " + t("{n} 條連線", { n: n.deg }) + "</span>"; tip.classList.add("on"); tip.style.transform = "translate(" + Math.min(W - 270, e.clientX + 16) + "px," + (e.clientY + 14) + "px)"; } else tip.classList.remove("on");
    });
    cv.addEventListener("pointerup", () => { const d = drag; drag = null; if (d && !d.m && d.n) go(d.n); });
    cv.addEventListener("wheel", (e) => { e.preventDefault(); goal = null; if (e.ctrlKey || e.metaKey || !e.deltaX && Math.abs(e.deltaY) >= 40) { const z = Math.max(0.12, Math.min(5, view.z * Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.009))); view.x = e.clientX - (e.clientX - view.x) * z / view.z; view.y = e.clientY - (e.clientY - view.y) * z / view.z; view.z = z; } else { view.x -= e.deltaX; view.y -= e.deltaY; } kick(); }, { passive: false });
    q.addEventListener("input", kick); q.addEventListener("keydown", (e) => { if (e.key === "Enter") { const w = q.value.trim().toLowerCase(), n = G.nodes.find((m) => m.label.toLowerCase().includes(w)); if (n && w) go(n); } });
    box.querySelector(".ng-top").addEventListener("click", (e) => { const b = e.target.closest("[data-g]"); if (!b) return; const k = b.dataset.g; if (k === "x") return close(); if (k === "fit") return fit(); pref[k] = !pref[k]; PR.ls.set("foli-graph", pref); first = true; build(); });
    document.addEventListener("keydown", kd, true); addEventListener("resize", size);
    size(); build(); requestAnimationFrame(() => box.classList.add("open"));
    box._g = { get data() { return G; }, close };  // 測試用
    return box;
  };
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR || (globalThis.PR = {}));
