/* 筆記和 AI 回答裡的圖：```flow（或 ```mermaid）程式碼區塊畫成圖。
   語法是 Mermaid flowchart 的子集，夠畫流程圖、架構圖（subgraph 分層分組，可巢狀、可指定 direction）、關係圖：
     flowchart LR | TD
     A[方框]  B(圓角)  C([起點／終點])  D{判斷}  E[(資料)]      文字可用 "…" 包起來、<br> 換行、$TeX$
     A --> B   A -->|說明| B   A -.-> B   A ==> B   A <--> B   A --- B   可連寫、可用 & 併排
     subgraph id[標題] … end      組裡可寫 direction LR；可以用組的 id 連線
     A[DRMLP]:::key               最重要的那一兩個，特別標出來
   自己排版、自己畫（節點是 HTML，所以公式照常顯示；線是 SVG），顏色全走 CSS 變數，深色模式不用另外處理。
   不引入 Mermaid 本體（3 MB，而且樣式和這裡不搭）。別的圖種（sequenceDiagram…）不認，照程式碼顯示（markup.js）。
   線走直角、轉角是圓的：同一個出發點分出去的共用一條主幹，不同來源的錯開，不會疊成一條看不出誰接誰；回頭的線繞到旁邊。
   滑到一個方塊：亮出它前後接到哪裡；右上角可以放大看（figzoom.js）。
   PR.flowParse / PR.flowLayout / PR.flowEdges 是純函式（tests/test_flow.cjs）。 */
(function (PR) {
  "use strict";
  const DIRS = { TD: "TD", TB: "TD", BT: "TD", LR: "LR", RL: "LR" };
  const ID = /^\s*([\wÀ-￿]+)/;
  // 形狀：先試帶引號的（文字裡可以有括號），再試一般的
  const SHAPES = [
    [/^\(\[\s*"([\s\S]*?)"\s*\]\)/, "pill"], [/^\[\(\s*"([\s\S]*?)"\s*\)\]/, "db"], [/^\(\(\s*"([\s\S]*?)"\s*\)\)/, "pill"],
    [/^\{\{\s*"([\s\S]*?)"\s*\}\}/, "decision"], [/^\[\s*"([\s\S]*?)"\s*\]/, "rect"], [/^\(\s*"([\s\S]*?)"\s*\)/, "round"], [/^\{\s*"([\s\S]*?)"\s*\}/, "decision"],
    [/^\(\[([\s\S]*?)\]\)/, "pill"], [/^\[\(([\s\S]*?)\)\]/, "db"], [/^\(\(([\s\S]*?)\)\)/, "pill"], [/^\[\[([\s\S]*?)\]\]/, "rect"],
    [/^\{\{([\s\S]*?)\}\}/, "decision"], [/^\[([\s\S]*?)\]/, "rect"], [/^\(([\s\S]*?)\)/, "round"], [/^\{([\s\S]*?)\}/, "decision"], [/^>([\s\S]*?)\]/, "rect"],
  ];
  const EDGE_TEXT = [  // A -- 說明 --> B 這種把說明寫在線中間的
    [/^\s*--\s+([^-][\s\S]*?)\s+--+>/, ""], [/^\s*-\.\s+([\s\S]*?)\s+\.-+>/, "dotted"], [/^\s*==\s+([\s\S]*?)\s+==+>/, "thick"],
  ];
  const EDGE = /^\s*(<)?(-\.+-|--+|==+)([>xo])?(?:\s*\|([^|]*)\|)?/;

  PR.flowParse = function (src) {
    const g = { dir: "TD", nodes: {}, groups: {}, seq: [], edges: [] };
    const stack = [];
    const top = () => (stack.length ? stack[stack.length - 1] : null);
    const node = (id, text, shape) => {
      let n = g.nodes[id];
      if (!n) { n = g.nodes[id] = { id, text: id, shape: "rect", group: top(), plain: true }; g.seq.push({ kind: "node", id }); }
      if (text != null) { n.text = text.replace(/<br\s*\/?>/gi, "\n").trim() || id; n.shape = shape; n.plain = false; if (top() && !n.group) n.group = top(); }
      return n;
    };
    for (const raw of String(src || "").replace(/\r/g, "").split(/\n|;/)) {
      let s = raw.trim(), m;
      if (!s || s.startsWith("%%")) continue;
      if ((m = /^(?:flowchart|graph)\b\s*(\w+)?/i.exec(s))) { g.dir = DIRS[(m[1] || "TD").toUpperCase()] || "TD"; continue; }
      if ((m = /^subgraph\s+(.+)$/i.exec(s))) {
        const mm = /^([\wÀ-￿]+)\s*\[\s*"?([\s\S]*?)"?\s*\]\s*$/.exec(m[1]);
        const bare = /^[\wÀ-￿]+$/.test(m[1].trim());
        let id = mm ? mm[1] : bare ? m[1].trim() : "__g" + Object.keys(g.groups).length;
        if (g.groups[id] && stack.includes(id)) id = "__g" + Object.keys(g.groups).length;  // 裡面又開一個同名的：當成另外一組，不然會變成自己包著自己
        if (!g.groups[id]) { g.groups[id] = { id, title: mm ? mm[2] : m[1].trim().replace(/^"|"$/g, ""), parent: top(), dir: null }; g.seq.push({ kind: "group", id }); }
        stack.push(id);
        continue;
      }
      if (/^end\b/i.test(s)) { stack.pop(); continue; }
      if ((m = /^direction\s+(\w+)/i.exec(s))) { if (top()) g.groups[top()].dir = DIRS[m[1].toUpperCase()] || null; continue; }
      if (/^(style|classDef|class|linkStyle|click)\b/i.test(s)) continue;
      let prev = null, pending = null;
      for (let guard = 0; s && guard < 50; guard++) {
        const ids = [];
        for (;;) {
          const im = ID.exec(s);
          if (!im) break;
          s = s.slice(im[0].length);
          let text = null, shape = "rect";
          for (const [re, sh] of SHAPES) { const sm = re.exec(s); if (sm) { text = sm[1]; shape = sh; s = s.slice(sm[0].length); break; } }
          const kl = /^:::([\w-]+)/.exec(s); if (kl) s = s.slice(kl[0].length);
          const nd = node(im[1], text, shape); if (kl && /^(key|new|main|core|hot|accent)$/i.test(kl[1])) nd.key = true;
          ids.push(nd.id);
          if (/^\s*&/.test(s)) { s = s.replace(/^\s*&\s*/, ""); continue; }
          break;
        }
        if (!ids.length) break;
        if (prev && pending) for (const a of prev) for (const b of ids) g.edges.push(Object.assign({ from: a, to: b }, pending));
        prev = ids;
        pending = null;
        for (const [re, style] of EDGE_TEXT) { const em = re.exec(s); if (em) { pending = { label: em[1].trim(), style, arrow: true, both: false }; s = s.slice(em[0].length); break; } }
        if (!pending) {
          const em = EDGE.exec(s);
          if (!em || !em[0].trim()) break;
          pending = { label: (em[4] || "").trim().replace(/^"|"$/g, ""), style: em[2][0] === "=" ? "thick" : em[2].includes(".") ? "dotted" : "", arrow: !!em[3], both: !!em[1] };
          s = s.slice(em[0].length);
        }
      }
    }
    // 連線直接指到分組（A --> enc）：那個 id 不是節點
    for (const id of Object.keys(g.nodes)) if (g.groups[id] && g.nodes[id].plain) { delete g.nodes[id]; g.seq = g.seq.filter((x) => !(x.kind === "node" && x.id === id)); }
    // 分組和裡面的節點同名（subgraph encoder 裡有 encoder[Encoder]）：節點留著原本的名字，分組換一個，不然找上一層會繞不出來
    for (const id of Object.keys(g.groups)) if (g.nodes[id]) {
      const to = "__s" + id, x = g.groups[id]; delete g.groups[id]; x.id = to; g.groups[to] = x;
      for (const n of Object.values(g.nodes)) if (n.group === id) n.group = to;
      for (const y of Object.values(g.groups)) if (y.parent === id) y.parent = to;
      for (const y of g.seq) if (y.kind === "group" && y.id === id) y.id = to;
    }
    for (const x of Object.values(g.groups)) { const seen = new Set([x.id]); for (let p = x; p.parent; p = g.groups[p.parent]) { if (!g.groups[p.parent] || seen.has(p.parent)) { p.parent = null; break; } seen.add(p.parent); } }  // 保險：上一層一定走得到最外面
    return g;
  };

  const GAP_MAIN = 46, GAP_CROSS = 24, PAD = 16, TITLE = 44, LANE = 18;
  const textW = (s, wide, narrow) => Array.from(String(s || "")).reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2e80 ? wide : narrow), 0);
  const parentOf = (g, id) => (g.nodes[id] ? g.nodes[id].group : g.groups[id] ? g.groups[id].parent : null) || null;
  /* 兩個東西（節點或分組）最近的共同那一層：回傳 {level, a, b}——level 是分組 id（最外層是 ""），a、b 是它們在那一層各自屬於哪一個。
     同一個、或其中一個包著另一個：null */
  function meet(g, x, y) {
    const chain = (id) => { const c = [id]; for (let p = parentOf(g, id); p; p = parentOf(g, p)) c.push(p); c.push(""); return c; };
    const cx = chain(x), cy = chain(y);
    for (let i = 1; i < cx.length; i++) {
      const j = cy.indexOf(cx[i]);
      if (j > 0) return cx[i - 1] === cy[j - 1] ? null : { level: cx[i], a: cx[i - 1], b: cy[j - 1] };
    }
    return null;
  }
  const dirOf = (g, level) => { for (let cur = level; cur; cur = g.groups[cur].parent) if (g.groups[cur].dir) return g.groups[cur].dir; return g.dir; };

  /* 排版：一層一層來（最外層，和每個分組裡面）。同一層裡把東西（節點、子分組）照連線方向分排，排內盡量對齊上下游；
     跨過好幾排的線在中間每一排留一個位置（不然線會從別的框底下穿過去）。
     sizeOf(id) → {w, h}。回傳 {w, h, nodes: {id: 框}, groups: {id: 框}, routes: {"層|a>b": [途經的點]}}（絕對座標）。 */
  PR.flowLayout = function (g, sizeOf) {
    const out = { nodes: {}, groups: {}, routes: {}, loops: {} };
    function level(parent, dir) {
      const td = dir !== "LR";
      const kids = [];
      for (const it of g.seq) {
        if (parentOf(g, it.id) !== parent) continue;
        if (it.kind === "node") { const s = sizeOf(it.id); kids.push({ id: it.id, w: s.w, h: s.h }); }
        else {
          const inner = level(it.id, g.groups[it.id].dir || dir);
          kids.push({ id: it.id, group: true, inner, w: Math.max(inner.w + PAD * 2, textW(g.groups[it.id].title, 12.5, 7) + 26), h: inner.h + PAD + TITLE });
        }
      }
      const index = {};
      kids.forEach((k, i) => (index[k.id] = i));
      const succ = kids.map(() => []), pred = kids.map(() => []);
      for (const e of g.edges) {
        const m = meet(g, e.from, e.to);
        if (!m || (m.level || null) !== parent || index[m.a] == null || index[m.b] == null) continue;
        const a = index[m.a], b = index[m.b];
        if (!succ[a].includes(b)) { succ[a].push(b); pred[b].push(a); }
      }
      // 分排：最長路徑；有環就把回頭的那條線當作不存在
      const n0 = kids.length;
      const layer = kids.map(() => 0), state = kids.map(() => 0);
      const back = new Set();
      const dfs = (u) => { state[u] = 1; for (const v of succ[u]) { if (state[v] === 1) back.add(u + ">" + v); else if (!state[v]) dfs(v); } state[u] = 2; };
      for (let i = 0; i < n0; i++) if (!state[i]) dfs(i);
      const order = [], seen = kids.map(() => false);
      const topo = (u) => { if (seen[u]) return; seen[u] = true; for (const v of succ[u]) if (!back.has(u + ">" + v)) topo(v); order.unshift(u); };
      for (let i = 0; i < n0; i++) topo(i);
      for (const u of order) for (const v of succ[u]) if (!back.has(u + ">" + v)) layer[v] = Math.max(layer[v], layer[u] + 1);
      // 跨排的線：中間每一排放一個不佔高度的佔位，線就從那裡過。nb[i]：和 i 連著的（不分方向，排版只看誰在上一排、誰在下一排）
      const nb = kids.map((_, i) => succ[i].concat(pred[i]));
      const routes = {};
      for (let u = 0; u < n0; u++) for (const v of succ[u]) {
        const lo = layer[u] < layer[v] ? u : v, hi = lo === u ? v : u;
        if (back.has(u + ">" + v)) { nb[u].splice(nb[u].indexOf(v), 1); nb[v].splice(nb[v].indexOf(u), 1); continue; }  // 回頭的線繞旁邊走，不參與對齊
        if (layer[hi] - layer[lo] < 2) continue;
        nb[u].splice(nb[u].indexOf(v), 1); nb[v].splice(nb[v].indexOf(u), 1);
        const via = [];
        let prev = lo;
        for (let L = layer[lo] + 1; L < layer[hi]; L++) {
          const d = kids.length;
          kids.push({ id: "__via" + d, via: true, w: td ? LANE : 0, h: td ? 0 : LANE });
          layer.push(L); nb.push([prev]); nb[prev].push(d);
          via.push(d); prev = d;
        }
        nb[prev].push(hi); nb[hi].push(prev);
        routes[kids[u].id + ">" + kids[v].id] = (lo === u ? via : via.slice().reverse()).map((i) => kids[i].id);
      }
      const layers = [];
      kids.forEach((_, i) => (layers[layer[i]] = layers[layer[i]] || []).push(i));
      for (let i = 0; i < layers.length; i++) layers[i] = layers[i] || [];
      const main = (k) => (td ? k.h : k.w), cross = (k) => (td ? k.w : k.h);
      const up = kids.map((_, i) => nb[i].filter((j) => layer[j] < layer[i]));
      const down = kids.map((_, i) => nb[i].filter((j) => layer[j] > layer[i]));
      // 排內順序：照上游的位置排（重心法），來回各一次
      const posIn = kids.map(() => 0);
      const reindex = () => layers.forEach((L) => L.forEach((i, p) => (posIn[i] = p)));
      reindex();
      const sortBy = (L, near) => {
        const b = {};
        layers[L].forEach((i) => (b[i] = near[i].length ? near[i].reduce((a, j) => a + posIn[j], 0) / near[i].length : posIn[i]));
        layers[L].sort((x, y) => b[x] - b[y] || x - y);
        reindex();
      };
      for (let L = 1; L < layers.length; L++) sortBy(L, up);
      for (let L = layers.length - 2; L >= 0; L--) sortBy(L, down);
      // 座標：排內先緊排，再往上下游的中心靠（擠到的往旁邊讓，整排再平均挪回來，左右才對稱）
      const start = kids.map(() => 0);
      layers.forEach((L) => { let c = 0; L.forEach((i) => { start[i] = c; c += cross(kids[i]) + GAP_CROSS; }); });
      const center = (i) => start[i] + cross(kids[i]) / 2;
      const align = (L, near) => {
        const ids = layers[L];
        if (!ids.length) return;
        let cursor = -Infinity, shift = 0;
        for (const i of ids) {
          const want = near[i].length ? near[i].reduce((a, j) => a + center(j), 0) / near[i].length - cross(kids[i]) / 2 : start[i];
          start[i] = Math.max(want, cursor);
          cursor = start[i] + cross(kids[i]) + GAP_CROSS;
          shift += start[i] - want;
        }
        shift /= ids.length;
        for (const i of ids) start[i] -= shift;
      };
      for (let pass = 0; pass < 2; pass++) {
        for (let L = 1; L < layers.length; L++) align(L, up);
        for (let L = layers.length - 2; L >= 0; L--) align(L, down);
      }
      const snap = (L, near, other) => layers[L].forEach((i, k) => {
        const only = near[i].filter((j) => !kids[j].via); if (only.length !== 1 || near[i].length !== 1) return;
        const j = only[0], mates = other[j]; if (mates.length !== 1 && mates.length % 2 === 0) return;
        if (mates.length > 1 && mates.slice().sort((a, b) => center(a) - center(b))[(mates.length - 1) / 2] !== i) return;
        const want = center(j) - cross(kids[i]) / 2, prev = layers[L][k - 1], next = layers[L][k + 1];
        if (Math.abs(want - start[i]) < 60 && (prev == null || start[prev] + cross(kids[prev]) + 12 <= want) && (next == null || want + cross(kids[i]) + 12 <= start[next])) start[i] = want;
      });
      for (let L = layers.length - 2; L >= 0; L--) snap(L, down, up);
      for (let L = 1; L < layers.length; L++) snap(L, up, down);
      const minC = kids.length ? Math.min(...start) : 0;
      const pos = {}, wide = [];
      for (const e of g.edges) {
        const m = e.label && meet(g, e.from, e.to); if (!m || (m.level || null) !== parent || index[m.a] == null || index[m.b] == null) continue;
        const at = Math.min(layer[index[m.a]], layer[index[m.b]]); wide[at] = Math.max(wide[at] || 0, td ? 24 : textW(String(e.label).replace(/[$\\{}_^]/g, ""), 12.5, 7) + 22);
      }
      let W = 0, H = 0, acc = 0;
      layers.forEach((L, n) => {
        const band = Math.max(0, ...L.map((i) => main(kids[i])));
        for (const i of L) {
          const k = kids[i], c = start[i] - minC, m = acc + (band - main(k)) / 2;
          pos[k.id] = td ? { x: c, y: m, w: k.w, h: k.h } : { x: m, y: c, w: k.w, h: k.h };
          W = Math.max(W, pos[k.id].x + k.w); H = Math.max(H, pos[k.id].y + k.h);
        }
        acc += band + GAP_MAIN + (wide[n] || 0);
      });
      const loops = {};  // 回頭的線：繞到旁邊（flowEdges 看哪一邊沒有擋到）
      for (const key of back) { const [u, v] = key.split(">").map(Number); if (layer[u] !== layer[v]) loops[kids[u].id + ">" + kids[v].id] = true; }
      return { w: W, h: H, pos, kids, routes, loops, td };
    }
    function place(lv, ox, oy, key) {
      for (const k of lv.kids) {
        if (k.via) continue;
        const p = lv.pos[k.id], box = { x: ox + p.x, y: oy + p.y, w: p.w, h: p.h };
        if (k.group) { out.groups[k.id] = box; place(k.inner, box.x + (box.w - k.inner.w) / 2, box.y + TITLE, k.id); }
        else out.nodes[k.id] = box;
      }
      for (const [pair, c] of Object.entries(lv.loops)) out.loops[key + "|" + pair] = c;
      for (const [pair, ids] of Object.entries(lv.routes)) out.routes[key + "|" + pair] = ids.map((id) => ({ x: ox + lv.pos[id].x + lv.pos[id].w / 2, y: oy + lv.pos[id].y + lv.pos[id].h / 2 }));
    }
    const root = level(null, g.dir);
    place(root, 0, 0, "");
    out.w = Math.ceil(root.w); out.h = Math.ceil(root.h);
    return out;
  };
  PR.flowMeet = meet;

  const R1 = (v) => Math.round(v * 10) / 10;
  /* 一串直角的轉折點 → 路徑，轉角修圓 */
  function rounded(pts, r) {
    const q = pts.filter((p, i) => !i || Math.abs(p.x - pts[i - 1].x) > 0.4 || Math.abs(p.y - pts[i - 1].y) > 0.4);
    let d = "M" + R1(q[0].x) + " " + R1(q[0].y), len = 0;
    for (let i = 1; i < q.length; i++) len += Math.hypot(q[i].x - q[i - 1].x, q[i].y - q[i - 1].y);
    for (let i = 1; i < q.length - 1; i++) {
      const a = q[i - 1], b = q[i], c = q[i + 1], l1 = Math.hypot(b.x - a.x, b.y - a.y), l2 = Math.hypot(c.x - b.x, c.y - b.y), k = Math.min(r, l1 / 2, l2 / 2);
      const p = { x: b.x + ((a.x - b.x) / l1) * k, y: b.y + ((a.y - b.y) / l1) * k }, n = { x: b.x + ((c.x - b.x) / l2) * k, y: b.y + ((c.y - b.y) / l2) * k };
      d += " L" + R1(p.x) + " " + R1(p.y) + " Q" + R1(b.x) + " " + R1(b.y) + " " + R1(n.x) + " " + R1(n.y);
    }
    const z = q[q.length - 1];
    return { d: d + " L" + R1(z.x) + " " + R1(z.y), len: Math.ceil(len) };
  }
  /* 所有的線：[{e, d, mid}]。上下排的從下緣中間出發、到上緣中間；左右排的從右邊到左邊；同一排的走側邊；回頭的繞旁邊。 */
  PR.flowEdges = function (g, L) {
    const jobs = [], rows = [], inside = (id, gid) => { for (let p = id; p; p = parentOf(g, p)) if (p === gid) return true; return false; };
    for (const e of g.edges) {
      const a = L.nodes[e.from] || L.groups[e.from], b = L.nodes[e.to] || L.groups[e.to], m = meet(g, e.from, e.to);
      if (!a || !b || !m) continue;
      const key = m.level + "|" + m.a + ">" + m.b, td = dirOf(g, m.level) !== "LR", via = L.routes[key] || [], loop = (L.loops || {})[key];
      const busy = (id, end) => L.groups[id] && g.edges.some((o) => o !== e && inside(o[end], id) && !inside(o[end === "to" ? "from" : "to"], id));
      const A = { x: a.x + a.w * (td && busy(e.from, "from") ? 0.8 : 0.5), y: a.y + a.h * (!td && busy(e.from, "from") ? 0.8 : 0.5) }, B = { x: b.x + b.w * (td && busy(e.to, "to") ? 0.8 : 0.5), y: b.y + b.h * (!td && busy(e.to, "to") ? 0.8 : 0.5) };
      if (loop) { jobs.push({ e, loop, td, a, b, A, B }); continue; }
      const oa = L.nodes[m.a] || L.groups[m.a], ob = L.nodes[m.b] || L.groups[m.b];  // 在這一層，兩邊各是哪一個框：轉彎的地方要在框和框中間的空隙
      const apart = td ? a.y + a.h <= b.y || b.y + b.h <= a.y : a.x + a.w <= b.x || b.x + b.w <= a.x, v = via.length || apart ? td : !td;  // v：主要是上下走
      const first = via[0] || B, last = via[via.length - 1] || A;
      const p0 = v ? { x: A.x, y: first.y > A.y ? a.y + a.h : a.y } : { x: first.x > A.x ? a.x + a.w : a.x, y: A.y };
      const p1 = v ? { x: B.x, y: last.y > B.y ? b.y + b.h : b.y } : { x: last.x > B.x ? b.x + b.w : b.x, y: B.y };
      const J = { e, v, td, a, b, A, B, pts: [p0].concat(via, [p1]), from: e.from, to: e.to, lanes: [] };
      jobs.push(J);
      for (let i = 1; i < J.pts.length; i++) { const p = J.pts[i - 1], q = J.pts[i]; rows.push({ J, i, v, lo: v ? Math.min(p.x, q.x) : Math.min(p.y, q.y), hi: v ? Math.max(p.x, q.x) : Math.max(p.y, q.y), s: i > 1 ? (v ? p.y : p.x) : v ? (q.y > p.y ? oa.y + oa.h : oa.y) : q.x > p.x ? oa.x + oa.w : oa.x, t: i < J.pts.length - 1 ? (v ? q.y : q.x) : v ? (q.y > p.y ? ob.y : ob.y + ob.h) : q.x > p.x ? ob.x : ob.x + ob.w, src: i === 1 ? e.from : e.from + ">" + e.to, dst: e.to, label: i === J.pts.length - 1 && !!e.label }); }
    }
    // 同一個空隙裡橫著走的那一段：同一個出發點（或同一個終點）共用一條，其他的重疊了就錯開
    const gaps = new Map();
    for (const r of rows) { const k = (r.v ? "v" : "h") + Math.round(Math.min(r.s, r.t) / 14); if (!gaps.has(k)) gaps.set(k, []); gaps.get(k).push(r); }
    for (const list of gaps.values()) {
      const bent = list.filter((r) => r.hi - r.lo > 1), lanes = [];
      const byDst = {}; bent.forEach((r) => { (byDst[r.dst] = byDst[r.dst] || new Set()).add(r.src); });
      const bySrc = {}; bent.forEach((r) => { (bySrc[r.src] = bySrc[r.src] || new Set()).add(r.dst); });
      const bus = (r) => (bySrc[r.src].size === 1 && byDst[r.dst].size > 1 && Array.from(byDst[r.dst]).every((x) => bySrc[x].size === 1) ? "→" + r.dst : r.src);  // 好幾個接到同一個：在終點前併成一條
      const groups = {}; bent.forEach((r) => { const b = bus(r), q = (groups[b] = groups[b] || { lo: Infinity, hi: -Infinity, rows: [] }); q.lo = Math.min(q.lo, r.lo); q.hi = Math.max(q.hi, r.hi); q.rows.push(r); });
      Object.values(groups).sort((x, y) => x.lo + x.hi - y.lo - y.hi).forEach((q) => { let n = lanes.findIndex((l) => l.every((o) => q.lo > o.hi + 6 || q.hi < o.lo - 6)); if (n < 0) n = lanes.push([]) - 1; lanes[n].push(q); q.n = n; });
      const named = list.some((r) => r.label);
      Object.values(groups).forEach((q) => q.rows.forEach((r) => {
        const span = r.t - r.s, dir = Math.sign(span) || 1, room = Math.abs(span), step = Math.min(9, (room * 0.5) / Math.max(1, lanes.length)), at = named ? 15 + q.n * step : room / 2 + (q.n - (lanes.length - 1) / 2) * step;  // 有說明文字：靠近出發點就轉彎，後面留一長段放字
        r.J.lanes[r.i] = r.s + dir * Math.max(8, Math.min(room - 8, at));
      }));
    }
    /* 一串轉折點壓過幾個不相干的方塊 */
    const hits = (pts, e) => Object.entries(L.nodes).filter(([id, n]) => !inside(id, e.from) && !inside(id, e.to) && pts.some((p, i) => { if (!i) return false; const q = pts[i - 1]; return Math.max(p.x, q.x) > n.x - 5 && Math.min(p.x, q.x) < n.x + n.w + 5 && Math.max(p.y, q.y) > n.y - 5 && Math.min(p.y, q.y) < n.y + n.h + 5; })).length;  // 貼著邊走也算
    const all = Object.values(L.nodes).concat(Object.values(L.groups));
    /* 直直走會壓到別的方塊（U-Net 那種跨過去的連線）：從側邊出去，繞到外面再從側邊進來 */
    const around = (J, sign) => {
      const { a, b, A, B, td } = J, k = td ? ["x", "w", "y", "h"] : ["y", "h", "x", "w"], lo = Math.min(a[k[2]], b[k[2]]), hi = Math.max(a[k[2]] + a[k[3]], b[k[2]] + b[k[3]]), near = all.filter((n) => n[k[2]] < hi && n[k[2]] + n[k[3]] > lo);
      const edge = sign > 0 ? Math.max(...near.map((n) => n[k[0]] + n[k[1]])) : Math.min(...near.map((n) => n[k[0]])), out = (n) => (sign > 0 ? n[k[0]] + n[k[1]] : n[k[0]]), c = edge + sign * 16, P = (u, v) => (td ? { x: u, y: v } : { x: v, y: u });
      const ca = a[k[2]] + a[k[3]] / 2, cb = b[k[2]] + b[k[3]] / 2;
      return { c, lo, hi, sign, at: (c2) => [P(out(a), ca), P(c2, ca), P(c2, cb), P(out(b), cb)], A, B };
    };
    const routes = jobs.map((J) => {
      const way = () => [1, -1].map((g1) => around(J, g1)).map((o) => ({ o, n: hits(o.at(o.c), J.e) })).sort((x, y) => x.n - y.n)[0];
      if (J.loop) return { J, side: way().o, loop: true };
      const pts = [J.pts[0]];
      for (let i = 1; i < J.pts.length; i++) { const p = J.pts[i - 1], q = J.pts[i], c = J.lanes[i]; if (c != null) pts.push(J.v ? { x: p.x, y: c } : { x: c, y: p.y }, J.v ? { x: q.x, y: c } : { x: c, y: q.y }); pts.push(q); }
      if (J.pts.length > 2) {  // 跨好幾排的：能只轉一次就不要一路小折角
        const p = J.pts[0], z = J.pts[J.pts.length - 1], [u, w] = J.v ? ["x", "y"] : ["y", "x"], up = Math.sign(z[w] - p[w]) || 1, room = Math.abs(z[w] - p[w]), mk = (at, turn) => [p, { [u]: p[u], [w]: turn }, { [u]: z[u], [w]: turn }, z];
        const clear = (q) => !hits(q, J.e) && !Object.entries(L.groups).some(([id, n]) => !inside(J.e.from, id) && !inside(J.e.to, id) && q.some((a1, i) => i && Math.max(a1.x, q[i - 1].x) > n.x && Math.min(a1.x, q[i - 1].x) < n.x + n.w && Math.max(a1.y, q[i - 1].y) > n.y && Math.min(a1.y, q[i - 1].y) < n.y + n.h));
        const q = Math.abs(p[u] - z[u]) < 1 ? [[p, z]] : [mk(0, z[w] - up * Math.min(24, room / 2)), mk(1, p[w] + up * Math.min(12, room / 2))], hit = q.find(clear); if (hit) { pts.length = 0; pts.push(...hit); }
      }
      const bad = hits(pts, J.e); let side = null;
      if (bad) { const best = way(); if (best.n < bad) side = best.o; }
      const z = pts[pts.length - 1], y = pts[pts.length - 2];
      return { J, pts, side, mid: pts.length > 2 ? { x: (y.x + z.x) / 2 - (J.v ? 0 : 3 * Math.sign(z.x - y.x)), y: (y.y + z.y) / 2 - (J.v ? 3 * Math.sign(z.y - y.y) : 0) } : { x: (y.x + z.x) / 2, y: (y.y + z.y) / 2 } };
    });
    // 繞外面的有好幾條：短的在裡面、長的在外面，一圈一圈
    for (const sign of [1, -1]) {
      const list = routes.filter((r) => r.side && r.side.sign === sign).sort((x, y) => x.side.hi - x.side.lo - y.side.hi + y.side.lo), used = [];
      for (const r of list) { let c = r.side.c; for (const u of used) if (u.lo < r.side.hi && u.hi > r.side.lo && (sign > 0 ? u.c + 13 > c : u.c - 13 < c)) c = u.c + sign * 13; used.push({ c, lo: r.side.lo, hi: r.side.hi }); r.pts = r.side.at(c); const [q1, q2] = [r.pts[1], r.pts[2]], n = Math.hypot(q2.x - q1.x, q2.y - q1.y), k = r.loop ? 0.5 : Math.min(0.5, (r.J.td ? 32 : 56) / (n || 1)); r.mid = { x: q1.x + (q2.x - q1.x) * k, y: q1.y + (q2.y - q1.y) * k }; }  // 說明寫在出發點附近：好幾條並排時才不會疊在一起
    }
    return routes.map((r) => ({ e: r.J.e, ...rounded(r.pts, r.side || r.loop ? 12 : 10), mid: r.mid, pts: r.pts, ...(r.loop ? { loop: true } : {}), ...(r.side ? { side: r.side.sign } : {}) }));
  };

  /* 同一張圖有幾種排法，挑容器放得下的：照原樣 → 主方向對調 → 全部直排（窄的筆記卡片裡，橫的一長串會改成由上到下）。
     所以卡片、便利貼、面板拉寬拉窄時，圖會跟著重排，不是只有縮小。 */
  const VARIANTS = ["", "flip", "tall"];
  function variant(g, v) {
    if (!v) return g;
    const groups = {};
    for (const [id, x] of Object.entries(g.groups)) groups[id] = v === "tall" ? Object.assign({}, x, { dir: null }) : x;
    return Object.assign({}, g, { dir: v === "tall" ? "TD" : g.dir === "LR" ? "TD" : "LR", groups });
  }
  let seq = 0;
  const HUES = 5;
  const hueOf = (g) => { const tops = Object.keys(g.groups).filter((id) => !g.groups[id].parent), h = {}; Object.keys(g.groups).forEach((id) => { let t = id; while (g.groups[t].parent) t = g.groups[t].parent; h[id] = (tops.indexOf(t) % HUES) + 1; }); return h; };  // 每個最外層的分組一種顏色，裡面的方塊跟著
  function build(g, L, md) {
    const hue = hueOf(g), order = Object.keys(L.nodes).sort((x, y) => L.nodes[x].y + L.nodes[x].x * (g.dir === "LR" ? 4 : 0.2) - L.nodes[y].y - L.nodes[y].x * (g.dir === "LR" ? 4 : 0.2)), nth = (id) => order.indexOf(id);
    let h = "", names = "";
    for (const [gid, p] of Object.entries(L.groups)) {
      names += '<b class="mf-name mh' + hue[gid] + '" style="left:' + R1(p.x + 11) + "px;top:" + R1(p.y + 10) + 'px">' + md(g.groups[gid].title || "") + "</b>";
      h += '<div class="mf-group mh' + hue[gid] + (g.groups[gid].parent ? " in" : "") + '" style="left:' + p.x + "px;top:" + p.y + "px;width:" + p.w + "px;height:" + p.h + 'px"></div>';
    }
    const mk = "mfa" + ++seq;
    let paths = "", labels = "";
    const ex = { l: 0, t: 0, r: L.w, b: L.h }, grow = (x, y) => { ex.l = Math.min(ex.l, x); ex.t = Math.min(ex.t, y); ex.r = Math.max(ex.r, x); ex.b = Math.max(ex.b, y); };
    PR.flowEdges(g, L).forEach((x) => {
      const e = x.e, i = Math.max(0, nth(e.to)), at = ' data-a="' + PR.esc(e.from) + '" data-b="' + PR.esc(e.to) + '" style="--i:' + i + ";--l:" + x.len + '"';
      paths += '<path d="' + x.d + '" class="mf-e' + (e.style ? " " + e.style : "") + '"' + at + (e.arrow || e.both ? ' marker-end="url(#' + mk + ')"' : "") + (e.both ? ' marker-start="url(#' + mk + 's)"' : "") + "/>";
      if (e.label) { labels += '<span class="mf-label"' + at.slice(0, -1) + ";left:" + R1(x.mid.x) + "px;top:" + R1(x.mid.y) + 'px">' + md(e.label) + "</span>"; const half = textW(String(e.label).replace(/[$\\{}_^]/g, ""), 6.2, 3.6) + 9; grow(x.mid.x - half, x.mid.y - 10); grow(x.mid.x + half, x.mid.y + 10); }
      x.pts.forEach((q) => grow(q.x, q.y));
    });
    const arrow = (id, rev) => '<marker id="' + id + '" viewBox="0 0 10 10" refX="' + (rev ? 1.4 : 8.6) + '" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto"><path d="' + (rev ? "M8.6 1.6 L2 5 L8.6 8.4 z" : "M1.4 1.6 L8 5 L1.4 8.4 z") + '"/></marker>';
    h += '<svg width="' + L.w + '" height="' + L.h + '"><defs>' + arrow(mk) + arrow(mk + "s", true) + "</defs>" + paths + "</svg>";
    for (const [id, p] of Object.entries(L.nodes)) {
      const n = g.nodes[id], c = n.group && hue[n.group];
      h += '<div class="mf-node mf-' + n.shape + (c ? " mh" + c : "") + (n.key ? " mf-key" : "") + '" data-n="' + PR.esc(id) + '" style="--i:' + nth(id) + ";left:" + p.x + "px;top:" + p.y + "px;width:" + p.w + "px;height:" + p.h + 'px"><span>' + md(n.text) + "</span></div>";
    }
    const W = Math.ceil(ex.r - ex.l), H = Math.ceil(ex.b - ex.t);
    return '<div class="mf" data-w="' + W + '" style="width:' + W + "px;height:" + H + 'px"><div class="mf-in" style="left:' + R1(-ex.l) + "px;top:" + R1(-ex.t) + 'px">' + h + names + labels + "</div></div>";
  }
  /* 第一次畫出來：方塊照順序一個個落下、線跟著畫過去。回答還在寫的時候同一張圖會被重新插進頁面很多次，所以記著畫了多久，從那裡接下去 */
  const BORN = 1500, age = (m) => (m.at ? performance.now() - m.at : Infinity);
  const alive = (m, html) => (age(m) < BORN ? html.replace('class="mf"', 'class="mf born"').replace('style="width:', 'style="--e:' + Math.round(age(m)) + "ms;width:") : html);

  const fresh = (el) => typeof matchMedia === "function" && !matchMedia("(prefers-reduced-motion: reduce)").matches && !el.closest("[data-still]") && !(el.getAnimations && document.hidden);
  const memo = new Map();  // 原始碼 → {g, sizes, layout: {排法: L}, html: {排法: HTML}, last}。回答串流時同一張圖會被重新插進頁面很多次，不能每次重量重排
  PR.flowCached = (src) => { const m = memo.get(src); return m && m.last ? alive(m, m.last) : ""; };  // markup.js 直接把畫好的放進去，不會閃一下
  PR.renderFlow = function (el) {
    const src = el.dataset.flow || "";
    let m = memo.get(src);
    if (!m) {
      if (memo.size > 300) memo.clear();
      memo.set(src, (m = { g: PR.flowParse(src), sizes: null, layout: {}, html: {}, last: "" }));
    }
    const g = m.g, ids = Object.keys(g.nodes);
    if (!ids.length) { el.innerHTML = "<pre><code>" + PR.esc(src) + "</code></pre>"; return; }
    const md = (t) => (PR.md ? PR.md(t, { cite: false, xref: false }) : PR.esc(t).replace(/\n/g, "<br>"));
    let sizes = m.sizes;
    if (!sizes) {  // 量每個節點要多大（一張圖只量一次）
      const box = document.createElement("div");
      box.className = "mf";
      box.innerHTML = ids.map((id) => '<div class="mf-node mf-' + g.nodes[id].shape + (g.nodes[id].key ? " mf-key" : "") + '"><span>' + md(g.nodes[id].text) + "</span></div>").join("");
      el.replaceChildren(box);
      const kids = Array.from(box.children);
      sizes = {};
      if (kids.every((d) => d.offsetWidth > 0)) { ids.forEach((id, i) => (sizes[id] = { w: kids[i].offsetWidth + 1, h: kids[i].offsetHeight })); m.sizes = sizes; }
      else ids.forEach((id) => {  // 藏著的時候量不到：先估一個，不記下來
        const lines = g.nodes[id].text.split("\n");
        sizes[id] = { w: Math.min(200, Math.max(56, Math.max(...lines.map((l) => textW(l, 13, 7.2))) + 26)), h: 20 * lines.length + 16 };
      });
    }
    const avail = el.clientWidth - 32;
    let best = null;
    for (const v of VARIANTS) {
      const gv = variant(g, v);
      const L = (m.sizes && m.layout[v]) || PR.flowLayout(gv, (id) => sizes[id]);
      if (m.sizes) m.layout[v] = L;
      const scale = avail > 0 ? Math.min(1, avail / (L.W || L.w)) : 1;
      if (!best || scale > best.scale + 0.04) best = { v, gv, L, scale };
      if (scale >= (v ? 1 : 0.85)) break;  // 原本的排法只差一點就放得下：稍微縮一下就好，不改排法
    }
    let changed = false;
    if (el.dataset.variant !== best.v || !el.firstElementChild || !el.firstElementChild.dataset.w) {
      const html = (m.sizes && m.html[best.v]) || build(best.gv, best.L, md);
      if (m.sizes) { m.html[best.v] = html; m.last = html; if (!m.at) m.at = fresh(el) ? performance.now() : 1; }
      el.innerHTML = alive(m, html);
      el.dataset.variant = best.v;
      changed = true;
    }
    fit(el);
    return changed;
  };

  /* 還是比容器寬：縮到放得下（最小 62%，再小字就看不清了，改成橫向捲動） */
  function fit(el) {
    const mf = el.firstElementChild;
    if (!mf || !mf.dataset || !mf.dataset.w) return;
    const avail = el.clientWidth - 32;
    if (avail > 0) mf.style.zoom = Math.max(0.62, Math.min(1, avail / +mf.dataset.w)).toFixed(3);
  }

  /* 頁面上哪裡多出了圖，就畫（聊天、卡片、便利貼、筆記面板都走這裡，不用每個地方各自呼叫）；容器寬度變了就重新挑排法 */
  if (typeof MutationObserver !== "undefined" && typeof document !== "undefined" && document.body) {
    const seen = new WeakSet();
    const draw = (el) => { try { return PR.renderFlow(el); } catch (e) { el.innerHTML = "<pre><code>" + PR.esc(el.dataset.flow || "") + "</code></pre>"; return true; } };
    // 圖畫好、或換了排法，高度就變了：告訴外面（卡片要重新疊放、太長的要收起）
    const tell = (els) => { if (els.length && PR.emit) PR.emit("flow-drawn", els); };
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver((list) => tell(list.map((x) => x.target).filter((el) => el.isConnected && draw(el)))) : null;
    let queued = false;
    const run = () => {
      queued = false;
      const drawn = [];
      document.querySelectorAll(".md-flow").forEach((el) => {
        if (seen.has(el)) return;
        seen.add(el);
        const had = el.firstElementChild ? el.offsetHeight : -1;
        el.dataset.variant = "?";  // markup.js 放進來的是上次畫的那一種，這個容器不一定合適：重新挑
        draw(el);
        if (el.offsetHeight !== had) drawn.push(el);
        if (ro) ro.observe(el);
      });
      tell(drawn);
    };
    let hot = null;
    const cool = () => { if (!hot) return; hot.classList.remove("hot"); hot.querySelectorAll(".on").forEach((x) => x.classList.remove("on")); hot = null; };
    document.addEventListener("mouseover", (e) => {
      const n = e.target.closest && e.target.closest(".mf-node[data-n]"); if (!n) return cool();
      const mf = n.closest(".mf"), id = n.dataset.n; if (hot === mf && n.classList.contains("me")) return; cool();
      hot = mf; mf.querySelectorAll(".me").forEach((x) => x.classList.remove("me")); n.classList.add("me", "on");
      const near = new Set([id]); mf.querySelectorAll(".mf-e, .mf-label").forEach((x) => { if (x.dataset.a === id || x.dataset.b === id) { x.classList.add("on"); near.add(x.dataset.a); near.add(x.dataset.b); } });
      if (near.size < 2) { n.classList.remove("on"); hot = null; return; }
      mf.querySelectorAll(".mf-node[data-n]").forEach((x) => { if (near.has(x.dataset.n)) x.classList.add("on"); }); mf.classList.add("hot");
    });
    new MutationObserver(() => { if (!queued) { queued = true; requestAnimationFrame(run); } }).observe(document.body, { childList: true, subtree: true });
    run();
  }
})(window.PR);
