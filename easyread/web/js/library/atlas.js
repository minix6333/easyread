/* 文獻地圖（後端 atlas.py）：每一份文件是一張小封面，主題相近的靠在一起、連成一塊；拖著看、捲動縮放，
   滑到一份上面，相關的那幾份亮起來，線上寫著共同的主題；拖一份走，相連的會被牽著、放手彈回去。
   PR.atlasLayout 是純函式（tests/test_atlas.cjs）：同樣的資料每次排出來都一樣。 */
(function (PR) {
  "use strict";
  const GOLD = Math.PI * (3 - Math.sqrt(5));
  /* ids：全部文件；links：[[a, b, 多像]]；groups：[{ids}] → {at: {id: [x, y]}, g: [{x, y, r}]}（單位是畫面上的格） */
  PR.atlasLayout = function (ids, links, groups, wide) {
    const gap = 98, own = {}, all = new Set(ids), G = groups.map((g) => ({ ids: g.ids.filter((x) => all.has(x)), of: g })).filter((g) => g.ids.length), at = {}, near = {}; wide = wide || 1.7;
    G.forEach((g, k) => g.ids.forEach((x) => { own[x] = k; })); ids.forEach((x) => { if (own[x] == null) { own[x] = G.length; G.push({ ids: [x], one: true }); } });
    links.forEach(([a, b, s]) => { if (own[a] != null && own[a] === own[b]) { (near[a] = near[a] || []).push([b, s]); (near[b] = near[b] || []).push([a, s]); } });
    for (const g of G) {  // 先把每一群自己排好（連得多的放中間），量出真正有多大，再把一群一群擺開
      const xs = g.ids.slice().sort((a, b) => (near[b] || []).length - (near[a] || []).length || (a < b ? -1 : 1));
      xs.forEach((x, k) => { const d = k ? gap * 0.62 * Math.sqrt(k) : 0; at[x] = [Math.cos(k * GOLD) * d * 1.15, Math.sin(k * GOLD) * d * 0.9]; });
      for (let n = 0; n < 180; n++) {
        for (const x of xs) { at[x][0] *= 0.996; at[x][1] *= 0.99; for (const [y, s] of near[x] || []) { const a = at[x], b = at[y], dx = b[0] - a[0], dy = b[1] - a[1], d = Math.hypot(dx, dy) || 1, f = 0.05 * Math.min(1, s * 3) * Math.max(0, d - gap) / d; a[0] += dx * f; a[1] += dy * f; } }
        for (let i = 0; i < xs.length; i++) for (let j = i + 1; j < xs.length; j++) { const a = at[xs[i]], b = at[xs[j]]; let dx = b[0] - a[0] || 0.01, dy = (b[1] - a[1]) * 0.84; const d = Math.hypot(dx, dy) || 1; if (d >= gap) continue; const f = (gap - d) / d / 2; dx *= f; dy *= f / 0.84; a[0] -= dx; a[1] -= dy; b[0] += dx; b[1] += dy; }
      }
      const n = xs.length, cx = xs.reduce((m, x) => m + at[x][0], 0) / n, cy = xs.reduce((m, x) => m + at[x][1], 0) / n; xs.forEach((x) => { at[x][0] -= cx; at[x][1] -= cy; });
      g.w = Math.max(...xs.map((x) => Math.abs(at[x][0]))) + (g.one ? 44 : 66); g.h = Math.max(...xs.map((x) => Math.abs(at[x][1]))) + (g.one ? 52 : 74);
    }
    G.forEach((g, k) => { const a = k * GOLD, d = k ? 150 * Math.sqrt(k) : 0; g.x = Math.cos(a) * d * wide; g.y = Math.sin(a) * d; });
    const pull = {}; links.forEach(([a, b, s]) => { const i = own[a], j = own[b]; if (i == null || j == null || i === j) return; const k = Math.min(i, j) + "," + Math.max(i, j); pull[k] = (pull[k] || 0) + s; });
    for (let n = 0; n < 420; n++) {
      if (n < 330) { for (const k in pull) { const [i, j] = k.split(",").map(Number), a = G[i], b = G[j], f = Math.min(0.02, pull[k] * 0.012), dx = b.x - a.x, dy = b.y - a.y; a.x += dx * f; a.y += dy * f; b.x -= dx * f; b.y -= dy * f; } for (const g of G) { g.x *= 0.99; g.y *= 1 - 0.01 * wide; } }
      for (let i = 0; i < G.length; i++) for (let j = i + 1; j < G.length; j++) {  // 長方形（上面多留名稱那一行）碰到就往比較省的那一邊推開
        const a = G[i], b = G[j], m = a.one && b.one ? 8 : 24, head = 20, dx = b.x - a.x, dy = b.y - a.y, ox = a.w + b.w + m - Math.abs(dx), oy = a.h + b.h + m + head - Math.abs(dy); if (ox <= 0 || oy <= 0) continue;
        if (ox < oy * 1.05) { const q = (ox / 2) * (dx < 0 ? -1 : 1); a.x -= q; b.x += q; } else { const q = (oy / 2) * (dy < 0 ? -1 : 1); a.y -= q; b.y += q; }
      }
    }
    for (const g of G) { g.ids.forEach((x) => { at[x][0] += g.x; at[x][1] += g.y; }); g.top = Math.min(...g.ids.map((x) => at[x][1])); g.r = Math.hypot(g.w, g.h); }
    return { at, g: G.map((g) => ({ x: g.x, y: g.y, r: g.r, top: g.top, ids: g.ids, one: !!g.one, name: (g.of || {}).name || "" })) };
  };
  /* 每一群的名稱擺哪（畫面座標）：大的先放；預設在上面，碰到別的名稱、或蓋住封面就看下面、左上、右上，都不行就先不顯示（放大之後有位置再出來）。
     gs：[{id, n, x, top, bottom, half, w, h}]；covers：[[x0, y0, x1, y1]] → {id: [dx, dy] 或 null}（離預設位置多遠） */
  PR.atlasTitles = function (gs, covers) {
    const done = [], out = {}, hit = (a, b, m) => a[0] < b[2] + m && a[2] > b[0] - m && a[1] < b[3] + m && a[3] > b[1] - m;
    for (const g of gs.slice().sort((a, b) => b.n - a.n || (a.id < b.id ? -1 : 1))) {
      const up = g.top - g.h / 2 - 3, dn = g.bottom + g.h / 2 + 3, side = Math.max(0, g.half - g.w / 2 + 10); let best = null;
      for (const [cx, cy] of [[g.x, up], [g.x - side, up], [g.x + side, up], [g.x, dn], [g.x - side, dn], [g.x + side, dn]]) {
        const r = [cx - g.w / 2, cy - g.h / 2, cx + g.w / 2, cy + g.h / 2]; if (done.some((d) => hit(r, d, 4))) continue;
        const over = covers.reduce((m, c) => m + (hit(r, c, -3) ? 1 : 0), 0); if (!best || over < best.over) best = { over, r, at: [cx - g.x, cy - up] }; if (!over) break;
      }
      if (best && best.over <= 2) { done.push(best.r); out[g.id] = best.at; } else out[g.id] = null;
    }
    return out;
  };
  const L = PR.lib;
  if (!L || !L.V || !PR.$) return;
  const t = PR.t, esc = PR.esc, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches, HUE = [255, 160, 28, 305, 205, 95, 345, 60, 185, 275], dpr = () => Math.min(2, devicePixelRatio || 1);
  let host = null, cv = null, world = null, D = null, sig = "", Lay = null, view = { x: 0, y: 0, k: 1 }, N = new Map(), hot = null, drag = null, raf = 0, from = null, shown = null, vel = [0, 0], blobs = [], heads = [], rest = 0, dirty = new Set();
  const LEVELS = [0.35, 0.6, 1, 1.6, 2.4, 3.6];  // 一塊畫多細：畫布一格是幾個地圖的點（濾鏡的模糊跟著走，所以分幾級就好）
  const cover = (i) => (i.cover || (i.thumb || "").replace(/page-001\.webp.*/, "page-001.webp?w=300&v=2") || "").replace(/["'()\\]/g, encodeURIComponent);

  /* 換到地圖之前記著每張封面在哪：等一下從那裡飛過去 */
  const set = L.setLayout;
  L.setLayout = function (v) { if (v === "map" && L.V.layout !== "map") { from = new Map(); document.querySelectorAll("#list .row[data-id] .cv").forEach((c) => { const r = c.getBoundingClientRect(); if (r.bottom > 0 && r.top < innerHeight && r.width) from.set(c.closest("[data-id]").dataset.id, r); }); } set(v); };

  function build() {
    host = PR.el("div", { class: "am", tabindex: "-1" }, '<svg width="0" height="0" aria-hidden="true">' + LEVELS.map((v, k) => '<filter id="am-goo' + k + '" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="' + 15 * v + '"/><feColorMatrix values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 26 -11"/></filter>').join("") + '</svg><canvas></canvas><div class="am-w"></div><div class="am-z"><button type="button" data-az="out" title="' + t("縮小") + '">' + PR.icon("zoomOut") + '</button><button type="button" data-az="fit" title="' + t("顯示全部") + '">' + PR.icon("fit") + '</button><button type="button" data-az="in" title="' + t("放大") + '">' + PR.icon("zoomIn") + "</button></div>");
    cv = host.querySelector("canvas"); world = host.querySelector(".am-w");
    new ResizeObserver(() => { if (host.isConnected && host.clientWidth) { size(); if (!view.set) fit(false); draw(); } }).observe(host);
    host.addEventListener("wheel", (e) => { e.preventDefault(); stopFling(); const r = host.getBoundingClientRect(), mouse = e.deltaMode || (Math.abs(e.deltaY) >= 100 && !e.deltaX && Number.isInteger(e.deltaY)); if (e.ctrlKey || e.metaKey || mouse) zoom(Math.exp(-e.deltaY * (mouse && !e.ctrlKey ? 0.0016 : 0.011)), e.clientX - r.left, e.clientY - r.top); else { view.x -= e.deltaX; view.y -= e.deltaY; put(); } }, { passive: false });
    host.addEventListener("pointerdown", down); host.addEventListener("pointerover", (e) => { const n = e.target.closest && e.target.closest(".am-n"); if (!drag) light(n ? n.dataset.id : null); });
    host.addEventListener("pointerleave", () => { if (!drag) light(null); });
    host.addEventListener("click", (e) => { const z = e.target.closest("[data-az]"), g = e.target.closest(".am-g"), n = e.target.closest(".am-n"); if (z) { e.stopPropagation(); if (z.dataset.az === "fit") return fit(true); return glide({ k: view.k * (z.dataset.az === "in" ? 1.5 : 1 / 1.5) }); } if (g) { e.stopPropagation(); return focusGroup(+g.dataset.g); } if (n) { e.preventDefault(); e.stopPropagation(); if (!host._moved) L.select(n.dataset.id); } else if (!host._moved) L.select(null); });
    host.addEventListener("dblclick", (e) => { const n = e.target.closest(".am-n"); if (n) { e.preventDefault(); e.stopPropagation(); if (PR.flyOpen) PR.flyOpen(n); L.openReader(n.dataset.id); } });
    host.addEventListener("contextmenu", (e) => { const n = e.target.closest(".am-n"); if (n) { e.preventDefault(); e.stopPropagation(); PR.rowMenu(n.dataset.id, { x: e.clientX, y: e.clientY }); } });
    host.addEventListener("keydown", (e) => { const n = e.target.closest(".am-n"); if (n && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.key === "Enter" ? L.openReader(n.dataset.id) : L.select(n.dataset.id); } });
  }
  async function load(list) {
    const now = L.items.map((i) => i.id + (i.tags || []).join()).join("|"); if (now === sig && D) return; sig = now;
    try { D = await PR.api("/api/atlas"); } catch (e) { D = { nodes: L.items.map((i) => i.id), links: [], groups: [] }; }
    Lay = PR.atlasLayout(D.nodes.filter((x) => L.byId(x)), D.links, D.groups, host.clientWidth > 300 ? Math.max(1, Math.min(2.2, (host.clientWidth / host.clientHeight) * 1.05)) : 1.7); paint(shown || list);
  }
  /* 每次清單重畫都會叫：地圖本身留著，只放回去、看要不要換資料 */
  L.mountAtlas = function (slot, list) { if (!host) build(); slot.replaceWith(host); shown = list; load(list); if (Lay) mark(); size(); if (view.set) put(); };
  function mark() { const ok = new Set((shown || []).map((i) => i.id)); N.forEach((n, id) => { n.el.classList.toggle("off", !ok.has(id)); n.el.classList.toggle("on", L.selected === id); }); }
  const name = (i) => { const s = PR.titles(i).main || i.id, h = s.split(/:\s/)[0]; return h.length > 2 && h.length < 30 ? h : s; };
  function paint() {
    const first = !N.size; world.innerHTML = Lay.g.map((g, k) => (g.one || !g.name ? "" : '<button type="button" class="am-g" data-g="' + k + '" style="left:' + g.x.toFixed(1) + "px;top:" + g.top.toFixed(1) + "px;--h:" + HUE[k % HUE.length] + '">' + esc(g.name) + "</button>")).join("");
    N = new Map(); let k = 0;
    for (const id in Lay.at) {
      const i = L.byId(id); if (!i) continue; const [x, y] = Lay.at[id], wide = i.kind === "slides" || i.kind === "slide", p = i.status === "done" ? 1 : i.progress || 0, a = PR.el("a", { class: "am-n" + (wide ? " w" : ""), href: "/read/" + id, "data-id": id, tabindex: "0", draggable: "false", style: "left:" + x.toFixed(1) + "px;top:" + y.toFixed(1) + "px;--r:" + ((k * 37) % 7 - 3) + "deg" }, '<i class="hv" style="background-image:url(\'' + cover(i) + '\')">' + (p > 0.02 ? '<u style="--p:' + p.toFixed(2) + '"></u>' : "") + "</i><b>" + esc(name(i)) + "</b>");
      world.append(a); N.set(id, { el: a, b: a.lastElementChild, bs: 1, wide, x, y, hx: x, hy: y, vx: 0, vy: 0, g: 0 }); k++;
    }
    Lay.g.forEach((g, gi) => g.ids.forEach((id) => { const n = N.get(id); if (n) n.g = gi; })); D.near = {}; D.links.forEach(([a, b, s, w]) => { if (!N.has(a) || !N.has(b)) return; (D.near[a] = D.near[a] || []).push([b, s, w]); (D.near[b] = D.near[b] || []).push([a, s, w]); });
    heads = PR.$$(".am-g", world).map((el) => { const g = Lay.g[+el.dataset.g], ys = g.ids.map((x) => (N.get(x) || {}).hy || g.y), xs = g.ids.map((x) => (N.get(x) || {}).hx || g.x); return { el, id: el.dataset.g, n: g.ids.length, w: el.offsetWidth, h: el.offsetHeight, x: g.x, top: Math.min(...ys), bottom: Math.max(...ys), half: (Math.max(...xs) - Math.min(...xs)) / 2 + 60 }; });
    blobs = []; mark(); size(); if (first || !view.set) fit(false); put(); if (first) { settle(); arrive(); }
  }
  /* 飛進來：剛才在清單上看得到的，從那裡飛過來；其他的從中間散開 */
  function arrive() {
    if (still()) { from = null; return; }
    const r0 = host.getBoundingClientRect(), mid = [r0.left + r0.width / 2, r0.top + r0.height / 2]; let k = 0;
    N.forEach((n, id) => { const f = from && from.get(id), a = n.el.querySelector("i"), r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2, dx = (f ? f.left + f.width / 2 : mid[0]) - cx, dy = (f ? f.top + f.height / 2 : mid[1]) - cy, s = f ? f.width / Math.max(1, r.width) : 0.4; if (!f && k > 130) return;  // 文件很多時，沒在清單上看到的直接出現就好
      a.animate([{ transform: "translate(" + dx / view.k + "px," + dy / view.k + "px) scale(" + s + ")", opacity: f ? 1 : 0 }, { transform: "none", opacity: 1 }], { duration: 760, delay: Math.min(420, k++ * 9), easing: "cubic-bezier(.22,1.12,.36,1)", fill: "backwards" }); });
    cv.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, delay: 420, fill: "backwards" }); world.querySelectorAll(host.classList.contains("far") ? ".am-g:not(.hid)" : ".am-g:not(.hid), .am-n b").forEach((x) => x.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 560, fill: "backwards" })); from = null;
  }
  function size() { const w = Math.round(host.clientWidth * dpr()), h = Math.round(host.clientHeight * dpr()); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; } }
  const box = (ids) => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; ids.forEach((id) => { const n = N.get(id); if (!n) return; a = Math.min(a, n.hx - 74); b = Math.min(b, n.hy - 100); c = Math.max(c, n.hx + 74); d = Math.max(d, n.hy + 82); }); return [a, b, c, d]; };
  function aim(b, max) { const w = host.clientWidth, h = host.clientHeight, k = Math.max(0.24, Math.min(max || 1.5, (w - 40) / (b[2] - b[0]), (h - 44) / (b[3] - b[1]))); return { k, x: w / 2 - ((b[0] + b[2]) / 2) * k, y: h / 2 - ((b[1] + b[3]) / 2) * k }; }
  function fit(soft) { if (!N.size || !host.clientWidth) return; const v = aim(box(Array.from(N.keys())), 1.25); if (soft) return glide(v, true); Object.assign(view, v, { set: true }); put(); }
  const focusGroup = (g) => glide(aim(box(Lay.g[g].ids), 1.7), true);
  function glide(to, exact) {
    stopFling(); const a = Object.assign({}, view), w = host.clientWidth / 2, h = host.clientHeight / 2, k = Math.max(0.2, Math.min(3, to.k)), b = exact ? { k, x: to.x, y: to.y } : { k, x: w - (w - a.x) * (k / a.k), y: h - (h - a.y) * (k / a.k) }, t0 = performance.now(), T = still() ? 1 : 520;
    const go = (n) => { const q = Math.min(1, (n - t0) / T), e = 1 - Math.pow(1 - q, 4); view.k = a.k * Math.pow(b.k / a.k, e); const f = a.k === b.k ? e : (view.k - a.k) / (b.k - a.k); view.x = a.x + (b.x - a.x) * f; view.y = a.y + (b.y - a.y) * f; put(); if (q < 1) raf = requestAnimationFrame(go); }; cancelAnimationFrame(raf); raf = requestAnimationFrame(go);
  }
  function zoom(f, x, y) { const k = Math.max(0.2, Math.min(3, view.k * f)); view.x = x - (x - view.x) * (k / view.k); view.y = y - (y - view.y) * (k / view.k); view.k = k; put(); }
  /* 縮放、移動的每一格：整層移過去；名稱和書名的字不跟著無限放大。停下來之後（settle）才重畫變糊的那幾塊、重排名稱 */
  function put() {
    const k = view.k, ts = Math.max(15, Math.min(27, 21 * k)) / (21 * k), bs = Math.min(1, 13 / (11 * k)), w = host.clientWidth, h = host.clientHeight;
    host.classList.add("moving"); world.style.transform = "translate(" + view.x.toFixed(2) + "px," + view.y.toFixed(2) + "px) scale(" + k.toFixed(4) + ")"; host.classList.toggle("far", k < 0.62); host.classList.toggle("near", k > 1.5);
    for (const q of heads) q.el.style.scale = ts.toFixed(3);
    N.forEach((n) => { if (Math.abs(n.bs - bs) < 0.012) return; const x = n.x * k + view.x, y = n.y * k + view.y; if (x < -120 || y < -120 || x > w + 120 || y > h + 120) return; n.bs = bs; n.b.style.scale = bs.toFixed(3); });
    draw(); clearTimeout(rest); rest = setTimeout(settle, 120);
  }
  function settle() {
    if (!host || !host.isConnected || !Lay) return; const k = view.k; host.style.setProperty("--k", k.toFixed(3)); host.classList.remove("moving");  // 拿掉 will-change：瀏覽器照現在的大小重新畫字，不會糊
    N.forEach((n) => { const bs = Math.min(1, 13 / (11 * k)); if (n.bs !== bs) { n.bs = bs; n.b.style.scale = bs.toFixed(3); } });
    const at = PR.atlasTitles(heads.map((q) => { const f = Math.max(15, Math.min(27, 21 * k)) / 21; return { id: q.id, n: q.n, x: q.x * k + view.x, top: (q.top - 70) * k + view.y, bottom: (q.bottom + 78) * k + view.y, half: q.half * k, w: q.w * f, h: q.h * f }; }), Array.from(N.values(), (n) => { const x = n.hx * k + view.x, y = n.hy * k + view.y, a = (n.wide ? 38 : 28) * k, b = (n.wide ? 22 : 37) * k; return [x - a, y - b, x + a, y + b]; }));
    for (const q of heads) { const f = Math.max(15, Math.min(27, 21 * k)) / 21, d = at[q.id], base = -70 - (q.h * f) / 2 / k - 3 / k; q.el.classList.toggle("hid", !d); q.el.style.translate = "calc(-50% + " + ((d ? d[0] : 0) / k).toFixed(1) + "px) calc(-50% + " + (base + (d ? d[1] : 0) / k).toFixed(1) + "px)"; }
    bakeSome();
  }
  const stopFling = () => { vel = [0, 0]; cancelAnimationFrame(raf); };

  /* 底下那一層：每一群一塊、群和群之間的線。拖一份走的時候才重算那一塊 */
  let due = 0;
  function draw() { if (!due) due = requestAnimationFrame(() => { due = 0; if (host.isConnected && Lay) stroke(); }); }
  const dark = () => document.documentElement.dataset.theme === "dark";
  /* 一群一塊：外形和外框各畫在自己的小畫布上，平常只是貼上去（以前每一格都把每一群在整張畫布上重算一次，文件一多縮放就頓） */
  const level = (o, k) => { const want = Math.min(k * dpr(), Math.sqrt(1.5e6 / (o.w * o.h))); let q = 0; while (q < LEVELS.length - 1 && LEVELS[q] < want) q++; while (q && LEVELS[q] * LEVELS[q] * o.w * o.h > 2.6e6) q--; return q; };
  function bake(gi) {
    const g = Lay.g[gi], ns = g.ids.map((x) => N.get(x)).filter(Boolean); if (g.one || ns.length < 2) return; const k = view.k, d = dark(), pad = 112, h = HUE[gi % HUE.length], o = blobs[gi] || { a: document.createElement("canvas"), b: document.createElement("canvas") }; blobs[gi] = o;
    o.x = Math.min(...ns.map((n) => n.x)) - pad; o.y = Math.min(...ns.map((n) => n.y)) - pad; o.w = Math.max(...ns.map((n) => n.x)) + pad - o.x; o.h = Math.max(...ns.map((n) => n.y)) + pad - o.y; o.q = level(o, k); o.k = k; o.d = d;
    const v = LEVELS[o.q], W = Math.ceil(o.w * v), H = Math.ceil(o.h * v), tmp = bake.c || (bake.c = document.createElement("canvas")), x = tmp.getContext("2d"), mine = new Set(g.ids);
    const fill = [g.x - o.x, g.y - o.y, g.r * 0.7], shape = (w) => { tmp.width = W; tmp.height = H; x.setTransform(v, 0, 0, v, 0, 0); x.lineCap = x.lineJoin = "round"; const gr = x.createLinearGradient(fill[0] - fill[2], fill[1] - fill[2], fill[0] + fill[2], fill[1] + fill[2]); gr.addColorStop(0, "oklch(" + (d ? ".62" : ".7") + " .16 " + h + ")"); gr.addColorStop(1, "oklch(" + (d ? ".74" : ".8") + " .13 " + ((h + 52) % 360) + ")"); x.strokeStyle = gr; x.lineWidth = w; x.beginPath();
      ns.forEach((n) => { x.moveTo(n.x - o.x, n.y - o.y); x.lineTo(n.x - o.x + 0.01, n.y - o.y); }); for (const id of mine) for (const [q] of D.near[id] || []) { if (!mine.has(q) || q < id) continue; const u = N.get(id), z = N.get(q); if (Math.hypot(u.hx - z.hx, u.hy - z.hy) < 230) { x.moveTo(u.x - o.x, u.y - o.y); x.lineTo(z.x - o.x, z.y - o.y); } } x.stroke(); };
    const put1 = (cv1, op) => { const c1 = cv1.getContext("2d"); c1.globalCompositeOperation = op; c1.filter = "url(#am-goo" + o.q + ")"; c1.drawImage(tmp, 0, 0); c1.filter = "none"; };
    o.a.width = o.b.width = W; o.a.height = o.b.height = H; shape(146); put1(o.a, "source-over"); o.b.getContext("2d").drawImage(o.a, 0, 0); shape(146 - 3.2 / k); put1(o.b, "destination-out");
  }
  /* 糊了的（縮放差很多）、還沒畫的：看得到的先，一格最多做七毫秒 */
  function bakeSome() {
    if (!host.isConnected || !Lay) return; const k = view.k, w = host.clientWidth, h = host.clientHeight, d = dark(), t0 = performance.now(); let more = false;
    const see = (o) => o.x * k + view.x < w && (o.x + o.w) * k + view.x > 0 && o.y * k + view.y < h && (o.y + o.h) * k + view.y > 0;
    for (let gi = 0; gi < Lay.g.length; gi++) { const o = blobs[gi]; if (Lay.g[gi].one || (o && o.d === d && (!see(o) || (Math.abs(Math.log(k / o.k)) < 0.28 && level(o, k) === o.q)))) continue; if (performance.now() - t0 > 7) { more = true; break; } bake(gi); }
    stroke(); if (more) requestAnimationFrame(() => { if (!host.classList.contains("moving") || blobs.length < Lay.g.length) bakeSome(); });
  }
  function stroke() {
    const c = cv.getContext("2d"), r = dpr(), d = dark(), ids = new Set((shown || []).map((i) => i.id)), W = host.clientWidth, H = host.clientHeight; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); c.setTransform(view.k * r, 0, 0, view.k * r, view.x * r, view.y * r); c.lineCap = c.lineJoin = "round";
    dirty.forEach((gi) => bake(gi)); dirty.clear();
    blobs.forEach((o, gi) => { if (!o) return; const x = o.x * view.k + view.x, y = o.y * view.k + view.y; if (x > W || y > H || x + o.w * view.k < 0 || y + o.h * view.k < 0) return; const on = !hot || N.get(hot).g === gi; c.globalAlpha = (d ? 0.2 : 0.24) * (on ? 1 : 0.35); c.drawImage(o.a, o.x, o.y, o.w, o.h); c.globalAlpha = (d ? 0.75 : 0.9) * (on ? 1 : 0.28); c.drawImage(o.b, o.x, o.y, o.w, o.h); });
    c.globalAlpha = 1;
    const near = hot ? new Map((D.near[hot] || []).map((x) => [x[0], x])) : null, ink = d ? "255,255,255" : "20,22,30", soft = view.k > 1.2 ? 0.6 : 1, out = (n) => { const x = n.x * view.k + view.x, y = n.y * view.k + view.y; return x < -60 || y < -60 || x > W + 60 || y > H + 60; };
    D.links.forEach(([p, q, s]) => { const u = N.get(p), v = N.get(q); if (!u || !v || !ids.has(p) || !ids.has(q)) return; const lit = hot && (p === hot || q === hot); if (hot && !lit) return; if (out(u) && out(v)) return; c.strokeStyle = "rgba(" + ink + "," + (lit ? 0 : soft * Math.min(0.2, 0.05 + s * 0.24)) + ")"; c.lineWidth = (view.k > 1 ? 1.1 / view.k : 1.1 / Math.sqrt(view.k)); if (!lit) { c.beginPath(); c.moveTo(u.x, u.y); c.lineTo(v.x, v.y); c.stroke(); } });
    if (hot) { const u = N.get(hot), time = performance.now() / 1000, acc = getComputedStyle(document.documentElement), A = acc.getPropertyValue("--acc-a").trim() || "#7c8cff", B = acc.getPropertyValue("--acc-c").trim() || "#8df0dc";
      near.forEach(([id, s, w]) => { const v = N.get(id); if (!v || !ids.has(id)) return; const gr = c.createLinearGradient(u.x, u.y, v.x, v.y); gr.addColorStop(0, A); gr.addColorStop(1, B); c.strokeStyle = gr; c.lineWidth = (1.6 + Math.min(3, s * 7)) / Math.sqrt(view.k); c.beginPath(); c.moveTo(u.x, u.y); c.lineTo(v.x, v.y); c.stroke();
        if (!still()) { const f = (time * 0.55 + (id.charCodeAt(0) % 10) / 10) % 1; c.fillStyle = "#fff"; c.beginPath(); c.arc(u.x + (v.x - u.x) * f, u.y + (v.y - u.y) * f, 2.6 / Math.sqrt(view.k), 0, 7); c.fill(); } });
      if (!still() && near.size) { cancelAnimationFrame(stroke.go); stroke.go = requestAnimationFrame(() => hot && host.isConnected && stroke()); } }
  }
  function light(id) {
    if (hot === id) return; hot = id; const near = id ? new Map((D && D.near && D.near[id] || []).map((x) => [x[0], x])) : null; host.classList.toggle("lit", !!id); world.querySelectorAll(".am-w2").forEach((x) => x.remove());
    N.forEach((n, k) => n.el.classList.toggle("lit", !!id && (k === id || near.has(k))));
    if (id) near.forEach(([k, , w]) => { const v = N.get(k); if (v && w && w.length) world.append(PR.el("span", { class: "am-w2", style: "left:" + v.hx.toFixed(1) + "px;top:" + (v.hy + (v.el.classList.contains("w") ? 51 : 64)).toFixed(1) + "px" }, esc(w[0]))); });
    draw();
  }
  /* 拖：空白的地方是整張地圖（放手會滑一下），封面是拉著它，相連的被牽著走，放手一起彈回原來的位置 */
  function down(e) {
    if (e.button || e.target.closest(".am-z")) return; stopFling(); host._moved = false; const el = e.target.closest(".am-n"), n = el && N.get(el.dataset.id), sx = e.clientX, sy = e.clientY, x0 = view.x, y0 = view.y, tr = [[0, 0, performance.now()]]; let on = false; if (n) e.preventDefault();
    const mv = (ev) => { const dx = ev.clientX - sx, dy = ev.clientY - sy; if (!on) { if (Math.hypot(dx, dy) < 4) return; on = host._moved = true; host.setPointerCapture(ev.pointerId); host.classList.add("drag"); if (n) { drag = { n, id: el.dataset.id, x: n.x, y: n.y }; light(el.dataset.id); el.classList.add("held"); tick(); } }
      tr.push([dx, dy, performance.now()]); if (tr.length > 6) tr.shift(); if (n) { drag.x = n.hx + dx / view.k; drag.y = n.hy + dy / view.k; } else { view.x = x0 + dx; view.y = y0 + dy; put(); } };
    const up = () => { host.removeEventListener("pointermove", mv); host.removeEventListener("pointerup", up); host.removeEventListener("pointercancel", up); host.classList.remove("drag"); if (!on) return; setTimeout(() => { host._moved = false; }, 0);
      if (n) { el.classList.remove("held"); drag = { n, id: el.dataset.id, home: true }; return; } const a = tr[0], b = tr[tr.length - 1], dt = Math.max(16, b[2] - a[2]); if (performance.now() - b[2] > 80 || still()) return; vel = [((b[0] - a[0]) / dt) * 16, ((b[1] - a[1]) / dt) * 16]; const go = () => { vel[0] *= 0.94; vel[1] *= 0.94; view.x += vel[0]; view.y += vel[1]; put(); if (Math.hypot(vel[0], vel[1]) > 0.25) raf = requestAnimationFrame(go); }; raf = requestAnimationFrame(go); };
    host.addEventListener("pointermove", mv); host.addEventListener("pointerup", up); host.addEventListener("pointercancel", up);
  }
  function tick() {
    if (!drag || !host.isConnected) return; let busy = !drag.home; const me = drag.n, near = new Map((D.near[drag.id] || []).map((x) => [x[0], x[1]]));
    N.forEach((n, id) => { let tx = n.hx, ty = n.hy; if (n === me && !drag.home) { tx = drag.x; ty = drag.y; } else if (near.has(id) && !drag.home) { const f = 0.26 + Math.min(0.3, near.get(id)); tx += (me.x - me.hx) * f; ty += (me.y - me.hy) * f; }
      const k = n === me && !drag.home ? 0.42 : 0.14, damp = n === me && !drag.home ? 0.5 : 0.78; n.vx = (n.vx + (tx - n.x) * k) * damp; n.vy = (n.vy + (ty - n.y) * k) * damp; if (Math.abs(n.vx) + Math.abs(n.vy) + Math.abs(tx - n.x) + Math.abs(ty - n.y) > 0.06) busy = true; else { n.x = tx; n.y = ty; n.vx = n.vy = 0; } n.x += n.vx; n.y += n.vy;
      if (n.x !== n.lx || n.y !== n.ly) { n.lx = n.x; n.ly = n.y; n.el.style.translate = (n.x - n.hx).toFixed(2) + "px " + (n.y - n.hy).toFixed(2) + "px"; if (!Lay.g[n.g].one) dirty.add(n.g); } });
    stroke(); if (busy) requestAnimationFrame(tick); else { drag = null; light(null); }
  }
  PR.on && PR.on("theme", () => { if (host && host.isConnected) settle(); });
  new MutationObserver(() => { if (host && host.isConnected) settle(); }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-skin", "data-accent"] });
})(window.PR);
