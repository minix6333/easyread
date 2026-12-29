/* 文獻星圖：正在讀的這一篇在中間，左邊是它引用的（越舊越左）、右邊是引用它的、周圍是內容相近的；星星越大被引用越多，文獻庫裡已經有的外面有一圈光。
   - 拖著移動、滾輪縮放；滑過去看是哪一篇，點了右邊有摘要；點兩下（或按「以它為中心」）整片星空移過去，一路逛下去，左上角可以退回來。
   - 加進文獻庫、在瀏覽器看（裝了擴充功能就在那邊用 FOLI 讀）、文獻庫有的直接打開。
   資料是後端 starmap.py（OpenAlex）。PR.starLayout 是純函式（tests/test_stars.cjs）：節點 → 位置，不重疊、同樣的資料每次都排一樣。 */
(function (PR) {
  "use strict";
  /* 回傳 [{…節點, k: "me"|"ref"|"cite"|"near", x, y, r}]，中心在 (0, 0)，左右大約 ±900 */
  PR.starLayout = function (d) {
    const crowd = (k, y) => (k === "ref" ? d.refs : d.cites).filter((q) => (q.y || me) === y).length, me = d.center.y || 2020;
    const all = [Object.assign({ k: "me" }, d.center)].concat(d.refs.map((n) => Object.assign({ k: "ref" }, n)), d.cites.map((n) => Object.assign({ k: "cite" }, n)), d.near.map((n) => Object.assign({ k: "near" }, n)));
    const hash = (s) => { let h = 2166136261; for (const c of String(s)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return ((h >>> 0) % 10007) / 10007; };
    const ys = d.refs.map((n) => n.y || me), old = Math.min(me - 4, ...ys), next = Math.max(me + 1, ...d.cites.map((n) => n.y || me));
    for (const n of all) {
      n.r = n.k === "me" ? 30 : Math.max(4.5, Math.min(24, 3.2 + Math.log10((n.c || 0) + 1) * 4.6));
      const h = hash(n.id), h2 = hash(n.id + "y"), y = n.y || me, side = h2 < 0.5 ? -1 : 1;
      if (n.k === "me") { n.x = 0; n.y0 = 0; } else if (n.k === "near") { const a = h * 6.283; n.x = Math.cos(a) * 190; n.y0 = Math.sin(a) * 190; }
      else { const t = n.k === "ref" ? Math.pow(Math.max(0, me - y) / Math.max(1, me - old), 0.62) : Math.pow(Math.max(0, y - me) / Math.max(1, next - me), 0.8), many = Math.min(1, crowd(n.k, y) / 34), dist = 190 + t * (640 - many * 210) + h * (70 + many * 430); n.x = (n.k === "ref" ? -1 : 1) * dist; n.y0 = side * (26 + (((h2 * 7.31) % 1) * 0.55 + 0.45 * ((h * 13.7) % 1)) * 390 * (0.6 + t * 0.5)); }
      n.py = n.y0; delete n.y0;
    }
    for (let it = 0; it < 150; it++) for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {  // 推開：不要疊在一起
      const a = all[i], b = all[j], dx = b.x - a.x, dy = b.py - a.py, need = a.r + b.r + 13, dd = Math.hypot(dx, dy) || 0.01;
      if (dd >= need) continue;
      const p = (need - dd) / 2, ux = dx / dd, uy = dy / dd, wa = a.k === "me" ? 0 : 1, wb = b.k === "me" ? 0 : 1;
      a.x -= ux * p * wa * 0.7; a.py -= uy * p * wa * 1.3; b.x += ux * p * wb * 0.7; b.py += uy * p * wb * 1.3;
    }
    return all.map((n) => { const o = Object.assign({}, n, { x: +n.x.toFixed(2), py: +n.py.toFixed(2) }); return o; });
  };
  if (!PR.$ || !document.body) return;
  const t = PR.t, esc = PR.esc, still = () => matchMedia("(prefers-reduced-motion: reduce)").matches, KIND = { ref: t("參考文獻"), cite: t("被引用"), near: t("相關文獻") };
  let el = null, S = null;
  const col = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();

  PR.starsOpen = () => !!el;
  PR.openStars = function (o) {  // o：{doc: 文件 id, title}
    if (el) return;
    el = PR.el("div", { id: "stars", role: "dialog", "aria-modal": "true", "aria-label": t("引用關係") }, '<canvas></canvas><div class="st-top"><button type="button" data-st="back" title="' + t("上一篇") + '" hidden>' + PR.icon("back") + '</button><b></b><span class="st-f"></span></div><button type="button" class="st-x" data-st="x" title="' + t("关闭") + '">' + PR.icon("x") + '</button><aside class="st-c"></aside><i class="orb busy st-w"></i><span class="st-tip"></span>');
    document.body.append(el); document.body.classList.add("stars-on");
    S = { hist: [], off: new Set(), only: false, nodes: [], v: { x: 0, y: 0, k: 1 }, to: null, hot: null, pick: null, t0: 0, raf: 0, dust: [], doc: o.doc, seq: 0, shift: 0 };
    for (let i = 0; i < 260; i++) S.dust.push([Math.random(), Math.random(), 0.4 + Math.random() * 1.3, Math.random()]);
    size(); requestAnimationFrame(() => el && el.classList.add("on"));
    go("/api/p/" + o.doc + "/stars", o.title);
  };
  function close() { if (!el) return; cancelAnimationFrame(S.raf); const e = el; el = S = null; document.body.classList.remove("stars-on"); e.classList.remove("on"); setTimeout(() => e.remove(), still() ? 0 : 240); }
  async function go(url, title, from) {
    const my = ++S.seq; el.classList.add("busy"); if (title) el.querySelector(".st-top b").textContent = title;
    try {
      const d = await PR.api(url); if (!el || my !== S.seq) return;
      const old = new Map(S.nodes.map((n) => [n.id, n])), born = from || { x: 0, py: 0 };
      S.data = d; S.url = url; S.nodes = PR.starLayout(d);
      S.nodes.forEach((n, i) => { const o = old.get(n.id); n.sx = o ? o.cx : born.cx || 0; n.sy = o ? o.cy : born.cy || 0; n.cx = n.sx; n.cy = n.sy; n.dl = o ? 0 : 60 + Math.min(620, i * 7) ; n.ph = i * 1.7; });
      S.t0 = performance.now(); S.pick = null; const far = Math.max(420, ...S.nodes.map((n) => Math.abs(n.x) + 90)), tall = Math.max(260, ...S.nodes.map((n) => Math.abs(n.py) + 46)); S.to = { x: 0, y: 0, k: Math.min(1.15, el.clientWidth / 2 / far, (el.clientHeight - 130) / 2 / tall) }; if (!from) S.v = Object.assign({}, S.to, { k: S.to.k * 0.7 });
      el.querySelector(".st-top b").textContent = d.center.t; el.querySelector('[data-st="back"]').hidden = !S.hist.length; filters(); card(null); kick();
    } catch (e) { if (!el || my !== S.seq) return; PR.toast(esc(e.message)); if (!S.data) close(); else S.hist.pop(); }
    if (el) el.classList.remove("busy");
  }
  const count = (k) => S.nodes.filter((n) => n.k === k).length, seen = (n) => n.k === "me" || (!S.off.has(n.k) && (!S.only || n.lib));
  function filters() { el.querySelector(".st-f").innerHTML = ["ref", "near", "cite"].map((k) => '<button type="button" data-sf="' + k + '" class="f-' + k + (S.off.has(k) ? "" : " on") + '"><i></i>' + KIND[k] + "<em>" + (k === "ref" && S.data.nref > count("ref") ? count("ref") + "/" + S.data.nref : count(k)) + "</em></button>").join("") + '<button type="button" data-sf="lib" class="f-lib' + (S.only ? " on" : "") + '"><i></i>' + t("已收藏") + "<em>" + S.nodes.filter((n) => n.lib && n.k !== "me").length + "</em></button>"; }

  /* ---------- 畫 ---------- */
  function size() { const c = el.querySelector("canvas"), d = Math.min(2, devicePixelRatio || 1); S.W = el.clientWidth; S.H = el.clientHeight; c.width = S.W * d; c.height = S.H * d; S.g = c.getContext("2d"); S.g.setTransform(d, 0, 0, d, 0, 0); }
  const kick = () => { if (el && !S.raf) S.raf = requestAnimationFrame(draw); };
  const ease = (p) => 1 + 2.2 * Math.pow(p - 1, 3) + 1.2 * Math.pow(p - 1, 2);
  const away = () => { try { return !!(window.frameElement && window.frameElement.classList.contains("hidden")); } catch (e) { return false; } };  // 這個分頁在背景
  function draw(now) {
    if (!el) return; S.raf = 0;
    if (away()) { setTimeout(kick, 700); return; }  // 看不到就不畫
    const g = S.g, { W, H, v } = S, dark = document.documentElement.dataset.theme === "dark", C = { me: col("--acc-b"), ref: col("--acc-a"), cite: col("--acc-c"), near: dark ? "#9aa3b8" : "#8a91a3", lib: col("--accent"), ink: col("--ink") };
    if (S.to) { const f = still() ? 1 : 0.14; for (const k of ["x", "y", "k"]) v[k] += (S.to[k] - v[k]) * f; if (Math.abs(S.to.x - v.x) + Math.abs(S.to.y - v.y) < 0.3 && Math.abs(S.to.k - v.k) < 0.002) { Object.assign(v, S.to); S.to = null; } }
    g.clearRect(0, 0, W, H);
    g.fillStyle = dark ? "#fff" : "#4a5268"; for (const [x, y, r, p] of S.dust) { g.globalAlpha = (dark ? 0.16 : 0.13) + 0.14 * Math.sin(now / 1400 + p * 40) * (still() ? 0 : 1); const q = 0.05 + r * 0.05, px = ((x * W + v.x * q) % W + W) % W, py = ((y * H + v.y * q) % H + H) % H; g.fillRect(px, py, r, r); }
    const X = (n) => W * 0.5 - (S.pick ? 150 : 0) * S.shift + v.x + n.cx * v.k, Y = (n) => H * 0.52 + v.y + n.cy * v.k; S.shift += ((S.pick ? 1 : 0) - S.shift) * (still() ? 1 : 0.16); S.X = X; S.Y = Y;
    let busy = !!S.to || Math.abs((S.pick ? 1 : 0) - S.shift) > 0.004;
    for (const n of S.nodes) { const p = still() ? 1 : Math.max(0, Math.min(1, (now - S.t0 - n.dl) / 760)), e = p >= 1 ? 1 : ease(p); if (p < 1) busy = true; const w = still() || n.k === "me" ? 0 : 1; n.cx = n.sx + (n.x - n.sx) * e + Math.sin(now / 2300 + n.ph) * 3 * w; n.cy = n.sy + (n.py - n.sy) * e + Math.cos(now / 2700 + n.ph) * 3 * w; n.al = p; }
    const me = S.nodes[0], hot = S.hot || S.pick; if (!me) return;
    for (const n of S.nodes) if (n !== me && seen(n) && n.k !== "near") { const x0 = X(me), y0 = Y(me), x1 = X(n), y1 = Y(n), on = n === hot; g.globalAlpha = n.al * (on ? 0.95 : hot ? 0.09 : 0.2); g.strokeStyle = C[n.k]; g.lineWidth = on ? 2 : 1; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2, y0 + (y1 - y0) * 0.12, x1, y1); g.stroke(); if (on && !still()) { const p = (now / 900) % 1, q = n.k === "ref" ? p : 1 - p, u = 1 - q, mx = (x0 + x1) / 2, my = y0 + (y1 - y0) * 0.12; g.globalAlpha = 1; g.fillStyle = C[n.k]; g.beginPath(); g.arc(u * u * x0 + 2 * u * q * mx + q * q * x1, u * u * y0 + 2 * u * q * my + q * q * y1, 3.4, 0, 7); g.fill(); } }
    for (const n of S.nodes) {
      if (!seen(n)) continue;
      const x = X(n), y = Y(n), r = Math.max(2.4, n.r * Math.pow(v.k, 0.72)) * (n === hot ? 1.22 : 1), c = C[n.k], far = hot && n !== hot && n !== me ? 0.4 : 1;
      if (x < -60 || x > W + 60 || y < -60 || y > H + 60) continue;
      g.globalAlpha = n.al * far * (dark ? 0.5 : 0.24); const gl = g.createRadialGradient(x, y, r * 0.5, x, y, r * 2.8); gl.addColorStop(0, c); gl.addColorStop(1, "color-mix(in srgb, " + c + " 1%, transparent)"); g.fillStyle = gl; g.beginPath(); g.arc(x, y, r * 2.8, 0, 7); g.fill();
      g.globalAlpha = n.al * far; const b = g.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r); b.addColorStop(0, "#fff"); b.addColorStop(0.32, "color-mix(in oklab, " + c + " 70%, #fff)"); b.addColorStop(1, c); g.fillStyle = b; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
      if (n.lib && n !== me) { g.strokeStyle = C.lib; g.lineWidth = 1.8; g.beginPath(); g.arc(x, y, r + 4.5, 0, 7); g.stroke(); }
      if (n === me) { g.strokeStyle = C.me; g.lineWidth = 1.6; for (const k of [0, 0.5]) { const p = still() ? k : (now / 2600 + k) % 1; g.globalAlpha = (1 - p) * 0.6; g.beginPath(); g.arc(x, y, r + 6 + p * 30, 0, 7); g.stroke(); } }
    }
    /* 名字：大的、滑到的才寫，不疊在一起 */
    g.font = '560 12.5px "Geist", "Plex TC", system-ui, sans-serif'; g.textBaseline = "middle"; const boxes = S.nodes.filter(seen).map((n) => { const r = Math.max(2.4, n.r * Math.pow(v.k, 0.72)) * 0.8; return [X(n) - r, Y(n) - r, X(n) + r, Y(n) + r]; });  // 星星也佔位置：字不壓在別顆上面
    for (const n of S.nodes.slice().sort((a, b) => (b === hot) - (a === hot) || (b === me) - (a === me) || (b.lib ? 1 : 0) - (a.lib ? 1 : 0) || b.r - a.r)) {
      if (!seen(n) || n.al < 0.8 || (n.r * v.k < 9 && n !== hot && n !== me)) continue;
      const x = X(n), y = Y(n), s = n.t.length > 38 ? n.t.slice(0, 36) + "…" : n.t, w = g.measureText(s).width, r = Math.max(2.4, n.r * Math.pow(v.k, 0.72)), bx = [x - w / 2 - 5, y + r + 4, x + w / 2 + 5, y + r + 24];
      if (n !== hot && boxes.some((q) => bx[0] < q[2] && bx[2] > q[0] && bx[1] < q[3] && bx[3] > q[1])) continue;
      boxes.push(bx); g.globalAlpha = (hot && n !== hot && n !== me ? 0.35 : 0.92) * n.al; g.fillStyle = C.ink; g.textAlign = "center"; g.fillText(s, x, y + r + 14);
    }
    g.globalAlpha = 1;
    if (!still() || busy) S.raf = requestAnimationFrame(draw);
  }

  /* ---------- 右邊那張 ---------- */
  function card(n) {
    const c = el.querySelector(".st-c"); S.pick = n; if (S.shift === undefined) S.shift = 0; c.classList.toggle("on", !!n); kick(); if (!n) return;
    const has = n.lib && n.k !== "me";
    c.innerHTML = '<span class="st-k k-' + n.k + '">' + (n.k === "me" ? t("本篇") : KIND[n.k]) + "</span><h3>" + esc(n.t) + "</h3><p>" + esc((n.a || []).join(", ").replace(", …", " …")) + '</p><p class="m">' + [n.y, n.v, t("被引用 {n} 次", { n: (n.c || 0).toLocaleString() })].filter(Boolean).map((x) => "<span>" + esc(String(x)) + "</span>").join("") + "</p>" + (n.abs ? '<div class="ab" lang="en">' + esc(n.abs) + "</div>" : "") + "<footer>" +
      (has ? '<button type="button" class="btn accent" data-st="open">' + PR.icon("book", "sm") + t("打開") + "</button>" : n.k === "me" ? "" : '<button type="button" class="btn accent" data-st="add"' + (n.arxiv || n.doi || n.pdf ? "" : " disabled") + ">" + PR.icon("plus", "sm") + t("加入文獻庫") + "</button>") +
      (n.k === "me" ? "" : '<button type="button" class="btn line" data-st="center">' + PR.icon("target", "sm") + t("設為中心") + "</button>") + (n.arxiv || n.pdf || n.doi ? '<button type="button" class="btn line ic" data-st="web" title="' + t("在瀏覽器開啟") + '">' + PR.icon("browser", "sm") + "</button>" : "") + "</footer>";
  }
  const link = (n) => (n.arxiv ? "https://arxiv.org/pdf/" + n.arxiv : n.pdf || "https://doi.org/" + n.doi);
  const center = (n) => { S.hist.push({ url: S.url, title: S.data.center.t }); go(n.k === "me" ? S.url : "/api/stars?work=" + n.id, n.t, n); };
  async function add(n, b) {
    b.disabled = true; b.innerHTML = '<i class="orb busy"></i>' + t("下載中");
    try { const r = await PR.api("/api/import-url", { method: "POST", body: { ref: n.arxiv || n.doi || n.pdf, translate: false } }); n.lib = r.id; if (el) { filters(); if (S.pick === n) card(n); } PR.toast(t("已加入文獻庫")); if (PR.burst && el) PR.burst({ left: S.X(n), top: S.Y(n), width: 1, height: 1 }, { n: 14 }); if (PR.lib && PR.lib.load) PR.lib.load(); else if (PR.docsChanged) PR.docsChanged(); }
    catch (e) { if (el && S.pick === n) card(n); PR.toast(esc(e.message)); }
  }
  /* ---------- 滑鼠 ---------- */
  const at = (e) => { const r = el.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top; let best = null, bd = 1e9; for (const n of S.nodes) { if (!seen(n)) continue; const d = Math.hypot(S.X(n) - x, S.Y(n) - y) - Math.max(6, n.r * Math.pow(S.v.k, 0.72)); if (d < 9 && d < bd) { bd = d; best = n; } } return best; };
  document.addEventListener("pointerdown", (e) => {
    if (!el || e.target !== el.querySelector("canvas") || e.button) return;
    const o = { x: S.v.x, y: S.v.y }, sx = e.clientX, sy = e.clientY; let moved = false, vx = 0, vy = 0; e.target.setPointerCapture(e.pointerId); S.to = null;
    const mv = (ev) => { const dx = ev.clientX - sx, dy = ev.clientY - sy; if (!moved && Math.hypot(dx, dy) < 5) return; moved = true; el.classList.add("grab"); vx = o.x + dx - S.v.x; vy = o.y + dy - S.v.y; S.v.x = o.x + dx; S.v.y = o.y + dy; kick(); };
    const up = (ev) => { e.target.removeEventListener("pointermove", mv); if (!el) return; el.classList.remove("grab"); if (moved) { S.to = { x: S.v.x + vx * 9, y: S.v.y + vy * 9, k: S.v.k }; kick(); return; } const n = at(ev); if (n && S.last && S.last.n === n && Date.now() - S.last.t < 360 && n.k !== "me") { S.last = null; return center(n); } S.last = { n, t: Date.now() }; card(n && n !== S.pick ? n : n || null); };
    e.target.addEventListener("pointermove", mv); e.target.addEventListener("pointerup", up, { once: true });
  });
  document.addEventListener("pointermove", (e) => { if (!el || e.target !== el.querySelector("canvas") || e.buttons || !S.X) return; const n = at(e); if (n !== S.hot) { S.hot = n; el.querySelector("canvas").style.cursor = n ? "pointer" : ""; const tip = el.querySelector(".st-tip"); tip.textContent = n ? n.t : ""; tip.classList.toggle("on", !!n); kick(); } if (n) { const tip = el.querySelector(".st-tip"); tip.style.transform = "translate(" + Math.min(innerWidth - tip.offsetWidth - 16, e.clientX + 16) + "px," + (e.clientY + 18) + "px)"; } }, { passive: true });
  document.addEventListener("wheel", (e) => { if (!el || !el.contains(e.target) || e.target.closest(".st-c")) return; e.preventDefault(); const r = el.getBoundingClientRect(), k = Math.max(0.28, Math.min(4, S.v.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.011 : 0.0021)))), f = k / S.v.k, ox = e.clientX - r.left - S.W * 0.5 + (S.pick ? 150 : 0), oy = e.clientY - r.top - S.H * 0.52; S.to = null; S.v.x = ox - (ox - S.v.x) * f; S.v.y = oy - (oy - S.v.y) * f; S.v.k = k; kick(); }, { passive: false });
  document.addEventListener("click", (e) => {
    if (!el || !e.target.closest) return; const b = e.target.closest("[data-st], [data-sf]"); if (!b || !el.contains(b)) return; const k = b.dataset.st, f = b.dataset.sf, n = S.pick;
    if (f) { if (f === "lib") S.only = !S.only; else if (S.off.has(f)) S.off.delete(f); else S.off.add(f); filters(); kick(); }
    else if (k === "x") close(); else if (k === "back") { const h = S.hist.pop(); if (h) go(h.url, h.title, S.nodes[0]); } else if (k === "center") center(n); else if (k === "add") add(n, b);
    else if (k === "open") { const id = n.lib; close(); if (PR.navigate) PR.navigate("/read/" + id); else location.href = "/read/" + id; } else if (k === "web") { if (PR.openOutside) PR.openOutside(link(n)); else window.open(link(n), "_blank", "noopener"); }
  });
  document.addEventListener("keydown", (e) => { if (!el) return; if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); if (S.pick) card(null); else close(); } else if (!e.metaKey && !e.ctrlKey) e.stopImmediatePropagation(); }, true);
  addEventListener("resize", () => { if (el) { size(); kick(); } });
})(window.PR);
