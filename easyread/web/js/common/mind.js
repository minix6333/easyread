/* 心智圖（閱讀頁的 AI 心智圖、筆記頁「看成心智圖」共用）：一整面可以拖、可以縮放的圖。
   中心往兩邊長，一支一個顏色；點一個節點看它是什麼、講在第幾頁（附那一頁的小圖），點兩下或 Enter 就翻過去。
   方向鍵沿著樹走、空白鍵收合、+ − 0 縮放、⌘F 找；底下一排：看到第幾層、置中、存成圖片、存進筆記。
   PR.mindLayout、PR.mindMarkdown、PR.mindFromMarkdown 是純函式（tests/test_mind.cjs）。 */
(function (PR) {
  "use strict";
  /* 排位置：root = {t, s, p, c}；measure(node, depth) → [寬, 高]；closed：收起來的（路徑字串）。
     回傳 {nodes: [{id, node, depth, side, branch, x, y, w, h, kids, hidden}], edges: [[父, 子]], box: [x0, y0, x1, y1]}。
     id 是從中心一路下來的編號（"0.2.1"）；中心放在 (0, 0)，左右兩邊的高度盡量一樣 */
  PR.mindLayout = function (root, measure, closed, gap) {
    closed = closed || new Set();
    const [gx, gy] = gap || [54, 12], nodes = [], edges = [];
    const make = (n, id, depth, side, branch) => {
      const [w, h] = measure(n, depth), kids = (n.c || []), shut = closed.has(id);
      const me = { id, node: n, depth, side, branch, w, h, kids: kids.length, hidden: shut && kids.length ? count(n) : 0, x: 0, y: 0, sub: [] };
      nodes.push(me);
      if (!shut) kids.forEach((c, i) => { const k = make(c, id + "." + i, depth + 1, side, depth ? branch : i); me.sub.push(k); edges.push([me, k]); });
      const inner = me.sub.reduce((s, k) => s + k.span, 0) + Math.max(0, me.sub.length - 1) * (depth ? gy : gy * 2.2);
      me.span = Math.max(h, inner);
      return me;
    };
    const count = (n) => (n.c || []).reduce((s, c) => s + 1 + count(c), 0);
    const top = make(root, "0", 0, 0, -1);
    // 第一層分兩邊：照順序從右邊開始放，放到一半高就換左邊（看的時候是順時針）
    const all = top.sub.reduce((s, k) => s + k.span, 0);
    let acc = 0;
    top.sub.forEach((k) => { k.side = top.sub.length < 3 || acc + k.span / 2 <= all / 2 ? 1 : -1; acc += k.span; });
    const place = (n, x, cy) => {
      n.x = n.side < 0 ? x - n.w : x; n.y = cy - n.h / 2;
      const total = n.sub.reduce((s, k) => s + k.span, 0) + Math.max(0, n.sub.length - 1) * gy;
      let y = cy - total / 2;
      for (const k of n.sub) { k.side = n.side; place(k, n.side < 0 ? n.x - gx : n.x + n.w + gx, y + k.span / 2); y += k.span + gy; }
    };
    top.x = -top.w / 2; top.y = -top.h / 2;
    for (const side of [1, -1]) {
      const mine = top.sub.filter((k) => k.side === side), total = mine.reduce((s, k) => s + k.span, 0) + Math.max(0, mine.length - 1) * gy * 2.2;
      let y = -total / 2;
      for (const k of side < 0 ? mine.slice().reverse() : mine) { place(k, side < 0 ? top.x - gx * 1.25 : top.x + top.w + gx * 1.25, y + k.span / 2); y += k.span + gy * 2.2; }
    }
    const box = nodes.reduce((b, n) => [Math.min(b[0], n.x), Math.min(b[1], n.y), Math.max(b[2], n.x + n.w), Math.max(b[3], n.y + n.h)], [Infinity, Infinity, -Infinity, -Infinity]);
    return { nodes, edges, box };
  };
  /* 變成一份大綱；link(page) 給頁碼的連結 */
  PR.mindMarkdown = function (root, link) {
    const out = ["# " + root.t], row = (n, d) => { out.push("  ".repeat(d) + "- " + (d ? n.t : "**" + n.t + "**") + (n.s ? "：" + n.s : "") + (n.p ? " " + (link ? link(n.p) : "(p." + n.p + ")") : "")); (n.c || []).forEach((c) => row(c, d + 1)); };  // i18n-ok 標點
    if (root.s) out.push("", root.s);
    out.push("");
    (root.c || []).forEach((c) => row(c, 0));
    return out.join("\n");
  };
  /* 筆記的 Markdown → 樹：標題一層一層，清單照縮排掛在下面；一般段落只留第一句當說明 */
  PR.mindFromMarkdown = function (md, title) {
    const root = { t: title || "", c: [] }, stack = [{ d: -1, n: root }];
    const clean = (s) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/\*\*|__|~~|==|`|<[^>]+>/g, "").replace(/^\[[ xX]\]\s*/, "").trim();
    let fence = false, heads = 0;
    const put = (d, t) => { t = clean(t); if (!t) return; while (stack[stack.length - 1].d >= d) stack.pop(); const n = { t: t.length > 60 ? t.slice(0, 58) + "…" : t }; if (t.length > 60) n.s = t; const p = stack[stack.length - 1].n; (p.c = p.c || []).push(n); stack.push({ d, n }); };
    for (const line of String(md || "").split("\n")) {
      if (/^\s*(```|\$\$)/.test(line)) { fence = !fence && !/^\s*\$\$.+\$\$\s*$/.test(line); continue; }
      if (fence || !line.trim() || /^\s*[|>]/.test(line)) continue;
      const h = /^(#{1,6})\s+(.+)$/.exec(line), li = /^(\s*)(?:[-*+]|\d+[.)])\s+(.+)$/.exec(line);
      if (h) { if (h[1].length === 1 && !root.t) { root.t = clean(h[2]); continue; } heads = h[1].length; put(h[1].length, h[2]); }
      else if (li) put(10 + Math.floor(li[1].replace(/\t/g, "  ").length / 2), li[2]);
      else { const top = stack[stack.length - 1]; if (top.d >= 0 && top.d < 10 && !top.n.s) top.n.s = clean(line).slice(0, 160); else if (top.d < 0 && !heads) root.s = root.s || clean(line).slice(0, 160); }
    }
    const prune = (n) => { if (n.c && !n.c.length) delete n.c; (n.c || []).forEach(prune); };
    prune(root);
    return root;
  };
  if (typeof document === "undefined" || !document.body || !PR.el) return;

  const HUES = ["#7f8cff", "#3ec6b0", "#f0a35c", "#e8718d", "#a58bff", "#5fb4f2", "#d6b84e", "#8bc96a"];
  PR.MIND_HUES = HUES;
  const curve = (a, b) => {
    const s = b.side, x0 = s < 0 ? a.x : a.x + a.w, y0 = a.y + a.h / 2, x1 = s < 0 ? b.x + b.w : b.x, y1 = b.y + b.h / 2, m = (x1 - x0) * 0.5;
    return "M" + (a.depth ? x0 : a.x + a.w / 2 + s * a.w * 0.3).toFixed(1) + " " + y0.toFixed(1) + "C" + (x0 + m).toFixed(1) + " " + y0.toFixed(1) + " " + (x1 - m).toFixed(1) + " " + y1.toFixed(1) + " " + x1.toFixed(1) + " " + y1.toFixed(1);
  };
  /* 面板裡的小預覽：只畫線和點，第一層寫字 */
  PR.mindPreview = function (el, root) {
    if (!el || !root) return;
    const L = PR.mindLayout(root, (n, d) => (d === 0 ? [120, 34] : d === 1 ? [86, 22] : [34, 7]), null, [34, 6]), [x0, y0, x1, y1] = L.box, pad = 14;
    el.innerHTML = '<svg viewBox="' + [x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2].map((v) => v.toFixed(0)).join(" ") + '">' + L.edges.map(([a, b]) => '<path d="' + curve(a, b) + '" stroke="' + HUES[b.branch % 8] + '"/>').join("") +
      L.nodes.map((n) => (n.depth > 1 ? '<rect x="' + n.x.toFixed(0) + '" y="' + n.y.toFixed(0) + '" width="' + n.w + '" height="' + n.h + '" rx="3.500" fill="' + HUES[n.branch % 8] + '" opacity=".55"/>'
        : '<g><rect x="' + n.x.toFixed(0) + '" y="' + n.y.toFixed(0) + '" width="' + n.w + '" height="' + n.h + '" rx="' + n.h / 2 + '" class="' + (n.depth ? "b" : "r") + '"' + (n.depth ? ' stroke="' + HUES[n.branch % 8] + '"' : "") + '/><text x="' + (n.x + n.w / 2).toFixed(0) + '" y="' + (n.y + n.h / 2 + 4).toFixed(0) + '">' + PR.esc([...n.node.t].slice(0, n.depth ? 6 : 8).join("")) + "</text></g>")).join("") + "</svg>";
  };

  /* 打開整面。o：{root, title, here: 現在在第幾頁, thumb(page) → 圖, open(node), more(node, path) → Promise<root>, items: [{icon, label, fn}] 給右上角} */
  let view = null;
  PR.mindOpen = () => !!view;
  PR.closeMind = () => view && view.close();
  PR.openMindView = function (o) {
    if (view) view.close();
    let root = o.root, closed = new Set(), sel = "0", L = null, z = 1, tx = 0, ty = 0, q = "", growing = "";
    const box = PR.el("div", { class: "mind", role: "dialog", "aria-label": PR.t("心智圖") }, '<div class="mi-world"><svg class="mi-lines"></svg><div class="mi-nodes"></div></div><div class="mi-top"><b></b><label class="mi-find">' + PR.icon("search", "sm") + '<input type="text" placeholder="' + PR.esc(PR.t("搜尋節點")) + '"></label><span class="grow"></span><span class="mi-acts"></span></div><div class="mi-card"></div><div class="mi-bar"></div>');
    const world = box.querySelector(".mi-world"), nodesEl = box.querySelector(".mi-nodes"), lines = box.querySelector(".mi-lines"), card = box.querySelector(".mi-card");
    const els = new Map(), ruler = PR.el("div", { class: "mi-ruler" });
    box.append(ruler);
    document.body.append(box);
    document.body.classList.add("mind-open");
    const sizes = new Map();
    const measure = (n, d) => {
      const key = d + "|" + n.t + "|" + (n.p || "");
      if (!sizes.has(key)) { ruler.innerHTML = nodeHtml(n, d); const r = ruler.firstElementChild; sizes.set(key, [Math.ceil(r.offsetWidth), Math.ceil(r.offsetHeight)]); }
      return sizes.get(key);
    };
    const nodeHtml = (n, d) => '<button class="mi-n d' + Math.min(3, d) + '" tabindex="-1"><span class="t">' + PR.md(n.t, { cite: false, xref: false }) + "</span>" + (n.p ? '<em>' + n.p + "</em>" : "") + "</button>";
    const apply = (smooth) => { world.classList.toggle("glide", !!smooth); world.style.transform = "translate(" + tx.toFixed(2) + "px," + ty.toFixed(2) + "px) scale(" + z.toFixed(4) + ")"; };
    function draw(first) {
      L = PR.mindLayout(root, measure, closed);
      const hit = q ? new Set(L.nodes.filter((n) => (n.node.t + " " + (n.node.s || "")).toLowerCase().includes(q)).map((n) => n.id)) : null, seen = new Set();
      L.nodes.forEach((n, i) => {
        let e = els.get(n.id);
        seen.add(n.id);
        const fresh = !e;
        if (fresh) { e = PR.el("div", { class: "mi-w", "data-mi": n.id }); els.set(n.id, e); nodesEl.append(e); }
        const html = nodeHtml(n.node, n.depth) + (n.kids ? '<i class="mi-x' + (n.hidden ? " shut" : "") + '" data-mx="' + n.id + '">' + (n.hidden || "") + "</i>" : "");
        if (e.dataset.sig !== html) { e.dataset.sig = html; e.innerHTML = html; }
        e.className = "mi-w" + (n.side < 0 ? " left" : "") + (n.id === sel ? " sel" : "") + (o.here && n.node.p === o.here ? " here" : "") + (hit ? (hit.has(n.id) ? " hit" : " dim") : "") + (growing === n.id ? " growing" : "") + (fresh && !first ? " pop" : "");
        e.style.setProperty("--bc", n.branch < 0 ? "var(--accent)" : HUES[n.branch % 8]);
        if (first) e.style.setProperty("--i", Math.min(40, i));
        e.style.transform = "translate(" + n.x.toFixed(1) + "px," + n.y.toFixed(1) + "px)";
      });
      els.forEach((e, id) => { if (!seen.has(id)) { e.remove(); els.delete(id); } });
      lines.innerHTML = L.edges.map(([a, b]) => '<path data-e="' + b.id + '" d="' + curve(a, b) + '" style="--bc:' + HUES[b.branch % 8] + ";stroke-width:" + (b.depth === 1 ? 3 : b.depth === 2 ? 2 : 1.4) + '"/>').join("");
      box.classList.toggle("first", !!first);
      if (!first && lines.animate) lines.animate([{ opacity: 0 }, { opacity: 0, offset: 0.55 }, { opacity: 1 }], { duration: 440 });  // 節點滑到新位置之後，線才接上去
      trail();
    }
    const by = (id) => L.nodes.find((n) => n.id === id);
    const trail = () => {  // 選到的節點一路連回中心：那條線亮起來
      PR.$$("path", lines).forEach((p) => p.classList.toggle("on", sel !== "0" && (sel === p.dataset.e || sel.startsWith(p.dataset.e + "."))));
      els.forEach((e, id) => e.classList.toggle("sel", id === sel));
    };
    function fit(smooth) {
      const [x0, y0, x1, y1] = L.box, W = box.clientWidth, H = box.clientHeight - 150;
      z = Math.max(0.3, Math.min(1.15, Math.min((W - 90) / (x1 - x0), H / (y1 - y0))));
      tx = W / 2 - (x0 + x1) / 2 * z; ty = 70 + H / 2 - (y0 + y1) / 2 * z;
      apply(smooth);
    }
    function zoomAt(k, cx, cy, smooth) { const nz = Math.max(0.2, Math.min(3, z * k)); tx = cx - (cx - tx) * nz / z; ty = cy - (cy - ty) * nz / z; z = nz; apply(smooth); }
    function reveal(n) {  // 選到的節點跑出畫面：平移進來
      const x = n.x * z + tx, y = n.y * z + ty, w = n.w * z, h = n.h * z, W = box.clientWidth, H = box.clientHeight;
      const dx = x < 60 ? 60 - x : x + w > W - 60 ? W - 60 - x - w : 0, dy = y < 90 ? 90 - y : y + h > H - 210 ? H - 210 - y - h : 0;
      if (dx || dy) { tx += dx; ty += dy; apply(true); }
    }
    const pathOf = (id) => { const ix = id.split(".").slice(1).map(Number), out = [root.t]; let n = root; for (const i of ix) { n = n.c[i]; out.push(n.t); } return out; };
    function pick(id, quiet) {
      sel = id; trail();
      const n = by(id);
      if (!n) return;
      if (!quiet) reveal(n);
      const x = n.node, b = (k, icon, label, cls) => '<button class="btn sm ' + (cls || "") + '" data-mk="' + k + '">' + PR.icon(icon, "sm") + label + "</button>";
      card.style.setProperty("--bc", n.branch < 0 ? "var(--accent)" : HUES[n.branch % 8]);
      card.innerHTML = (x.p && o.thumb ? '<button class="mi-th" data-mk="open"><img alt="" src="' + PR.esc(o.thumb(x.p)) + '"></button>' : "") + '<div><h3>' + PR.md(x.t, { cite: false, xref: false }) + "</h3>" + (x.s ? "<p>" + PR.md(x.s, { cite: false, xref: false }) + "</p>" : "") +
        '<div class="mi-do">' + (x.p && o.open ? b("open", "page", PR.t("第 {p} 頁", { p: x.p }), "accent") : "") + (o.ask ? b("ask", "sparkle", PR.t("問 AI")) : "") + (o.more ? b("more", "l-git-branch", growing === id ? PR.t("產生中…") : PR.t("展開")) : "") + "</div></div>";
      card.classList.add("on");
    }
    function toggle(id) { const n = by(id); if (!n || !n.kids) return; const e0 = [n.x * z + tx, n.y * z + ty]; closed.has(id) ? closed.delete(id) : closed.add(id); draw(); const m = by(id); tx += e0[0] - (m.x * z + tx); ty += e0[1] - (m.y * z + ty); apply(false); bar(); }  // 點的那個節點留在原地
    function level(d) { closed = new Set(); const walk = (n, id, k) => { if (k >= d && (n.c || []).length) closed.add(id); (n.c || []).forEach((c, i) => walk(c, id + "." + i, k + 1)); }; walk(root, "0", 0); if (!by(sel)) sel = "0"; draw(); if (!by(sel)) sel = "0"; fit(true); trail(); bar(); }
    function bar() {
      const deep = (n) => 1 + Math.max(0, ...(n.c || []).map(deep)), D = deep(root) - 1;
      box.querySelector(".mi-bar").innerHTML = Array.from({ length: Math.min(4, D) }, (_, i) => '<button data-ml="' + (i + 1) + '" title="' + PR.esc(i + 1 === Math.min(4, D) ? PR.t("全部展開") : PR.t("顯示至第 {n} 層", { n: i + 1 })) + '"><b>' + (i + 1) + "</b></button>").join("") + "<s></s>" +
        '<button data-mb="out" title="' + PR.esc(PR.t("縮小（-）")) + '">' + PR.icon("zoomOut", "sm") + '</button><button data-mb="fit" title="' + PR.esc(PR.t("顯示全部（0）")) + '">' + PR.icon("focus", "sm") + '</button><button data-mb="in" title="' + PR.esc(PR.t("放大（+）")) + '">' + PR.icon("zoomIn", "sm") + "</button>";
    }
    function act(k) {
      const n = by(sel);
      if (!n) return;
      if (k === "open") { if (n.node.p && o.open) { close(); o.open(n.node); } else toggle(sel); }
      if (k === "ask") { close(); o.ask(n.node, pathOf(sel)); }
      if (k === "more" && !growing) {
        const id = sel;
        growing = id; closed.delete(id); draw(); pick(id, true);
        o.more(n.node, pathOf(id)).then((r) => { growing = ""; if (r && view === me) { root = r; draw(); pick(id); bar(); } else if (view === me) { draw(); pick(id, true); } });
      }
    }
    /* 存成圖片：照同一份位置重畫在畫布上（不截圖，多大的圖都清楚） */
    function toPng() {
      const [x0, y0, x1, y1] = L.box, pad = 60, k = Math.min(3, 9000 / (x1 - x0 + pad * 2)), c = document.createElement("canvas"), g = c.getContext("2d"), css = getComputedStyle(document.documentElement);
      c.width = (x1 - x0 + pad * 2) * k; c.height = (y1 - y0 + pad * 2) * k;
      const light = document.documentElement.dataset.theme !== "dark", ink = light ? "#1b1d26" : "#eceef6", bg = light ? "#f7f8fb" : "#0e0f14";
      g.scale(k, k); g.translate(pad - x0, pad - y0); g.fillStyle = bg; g.fillRect(x0 - pad, y0 - pad, x1 - x0 + pad * 2, y1 - y0 + pad * 2);
      L.edges.forEach(([a, b]) => { g.strokeStyle = HUES[b.branch % 8]; g.globalAlpha = 0.8; g.lineWidth = b.depth === 1 ? 3 : b.depth === 2 ? 2 : 1.4; g.stroke(new Path2D(curve(a, b))); });
      g.globalAlpha = 1; g.textBaseline = "middle";
      L.nodes.forEach((n) => {
        g.beginPath(); g.roundRect(n.x, n.y, n.w, n.h, n.depth ? 11 : 20);
        g.fillStyle = n.depth === 0 ? (light ? "#1b1d26" : "#e9ebf3") : light ? "#ffffff" : "#1a1c25"; g.fill();
        if (n.depth) { g.strokeStyle = HUES[n.branch % 8]; g.lineWidth = n.depth === 1 ? 2 : 1; g.globalAlpha = n.depth === 1 ? 1 : 0.5; g.stroke(); g.globalAlpha = 1; }
        const fs = [19, 15.5, 14, 13.5][Math.min(3, n.depth)];
        g.font = (n.depth < 2 ? 600 : 500) + " " + fs + "px " + (css.getPropertyValue("--ui") || "sans-serif"); g.fillStyle = n.depth === 0 ? (light ? "#fff" : "#14151b") : ink;
        const t = PR.plain ? PR.plain(n.node.t) : n.node.t;
        g.fillText(t, n.x + (n.depth ? 13 : 22), n.y + n.h / 2, n.w - (n.node.p ? 44 : 20));
        if (n.node.p) { g.font = "500 11px " + (css.getPropertyValue("--mono") || "monospace"); g.globalAlpha = 0.6; g.textAlign = "right"; g.fillText(String(n.node.p), n.x + n.w - 11, n.y + n.h / 2); g.textAlign = "left"; g.globalAlpha = 1; }
      });
      c.toBlob((b) => { const a = PR.el("a", { href: URL.createObjectURL(b), download: (o.title || root.t || "mind").replace(/[\\/:*?"<>|]/g, " ").slice(0, 60) + ".png" }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); PR.toast(PR.t("已存成圖片"), null, 1600); }, "image/png");
    }
    function close() {
      if (view !== me) return;
      view = null;
      document.body.classList.remove("mind-open");
      document.removeEventListener("keydown", onKey, true);
      box.classList.remove("open");
      setTimeout(() => box.remove(), 260);
    }
    const onKey = (e) => {
      const typing = e.target.tagName === "INPUT";
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "f") { e.preventDefault(); e.stopImmediatePropagation(); box.querySelector(".mi-find input").focus(); return; }
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
      if (e.key === "Escape") { if (typing && q) { q = ""; e.target.value = ""; draw(); } else if (typing) e.target.blur(); else close(); }
      else if (typing) { if (e.key === "Enter") { const hits = L.nodes.filter((n) => (n.node.t + " " + (n.node.s || "")).toLowerCase().includes(q)); if (q && hits.length) { const i = hits.findIndex((n) => n.id === sel); pick(hits[(i + 1) % hits.length].id); } } else return; }
      else if (/^Arrow/.test(e.key)) {
        const n = by(sel), side = n.side || 1, out = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        let to = null;
        if (out) { if (!n.depth) to = L.nodes.find((k) => k.depth === 1 && k.side === out); else if (out === side) { if (n.hidden) toggle(sel); to = by(sel).sub[0]; } else to = by(sel.split(".").slice(0, -1).join(".")); }
        else { const same = L.nodes.filter((k) => k.depth === n.depth && k.side === n.side).sort((a, b) => a.y - b.y), i = same.indexOf(n); to = same[i + (e.key === "ArrowDown" ? 1 : -1)]; }
        if (to) pick(to.id);
      }
      else if (e.key === "Enter") act("open");
      else if (e.key === " ") toggle(sel);
      else if (e.key === "=" || e.key === "+") zoomAt(1.25, box.clientWidth / 2, box.clientHeight / 2, true);
      else if (e.key === "-" || e.key === "_") zoomAt(0.8, box.clientWidth / 2, box.clientHeight / 2, true);
      else if (e.key === "0") fit(true);
      else if (/^[1-4]$/.test(e.key)) level(+e.key);
      else { e.stopImmediatePropagation(); return; }
      e.preventDefault(); e.stopImmediatePropagation();
    };
    document.addEventListener("keydown", onKey, true);
    box.addEventListener("wheel", (e) => { if (e.target.closest(".mi-card")) return; e.preventDefault(); if (e.ctrlKey || e.metaKey || (e.deltaMode === 1 || (Math.abs(e.deltaY) >= 100 && !e.deltaX))) zoomAt(Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * (e.ctrlKey ? 0.012 : 0.004)), e.clientX, e.clientY); else { tx -= e.deltaX; ty -= e.deltaY; apply(); } }, { passive: false });
    let pan = null;
    box.addEventListener("pointerdown", (e) => { if (e.button || e.target.closest(".mi-w, .mi-card, .mi-bar, .mi-top")) return; pan = { x: e.clientX, y: e.clientY, tx, ty, moved: false }; box.setPointerCapture(e.pointerId); box.classList.add("panning"); });
    box.addEventListener("pointermove", (e) => { if (!pan) return; tx = pan.tx + e.clientX - pan.x; ty = pan.ty + e.clientY - pan.y; if (Math.hypot(e.clientX - pan.x, e.clientY - pan.y) > 4) pan.moved = true; apply(); });
    box.addEventListener("pointerup", () => { if (pan && !pan.moved) card.classList.remove("on"); pan = null; box.classList.remove("panning"); });
    box.addEventListener("click", (e) => {
      e.stopPropagation();
      const x = e.target.closest("[data-mx]"), n = e.target.closest("[data-mi]"), k = e.target.closest("[data-mk]"), l = e.target.closest("[data-ml]"), b = e.target.closest("[data-mb]"), t = e.target.closest("[data-mt]");
      if (x) return toggle(x.dataset.mx);
      if (n) return pick(n.dataset.mi);
      if (k) return act(k.dataset.mk);
      if (l) return level(+l.dataset.ml);
      if (b) return b.dataset.mb === "fit" ? fit(true) : zoomAt(b.dataset.mb === "in" ? 1.25 : 0.8, box.clientWidth / 2, box.clientHeight / 2, true);
      if (t) { const i = t.dataset.mt; if (i === "close") return close(); if (i === "png") return toPng(); const it = (o.items || [])[+i]; if (it) return it.fn(root, close, t); }
    });
    box.addEventListener("dblclick", (e) => { if (e.target.closest("[data-mi]") && !e.target.closest("[data-mx]")) act("open"); });
    box.querySelector(".mi-find input").addEventListener("input", (e) => { q = e.target.value.trim().toLowerCase(); draw(); const h = q && L.nodes.find((n) => (n.node.t + " " + (n.node.s || "")).toLowerCase().includes(q)); if (h) reveal(h); });
    box.querySelector(".mi-top > b").textContent = o.title || root.t;
    box.querySelector(".mi-acts").innerHTML = (o.items || []).map((it, i) => '<button class="btn icon" data-mt="' + i + '" title="' + PR.esc(it.label) + '">' + PR.icon(it.icon, "sm") + "</button>").join("") + '<button class="btn icon" data-mt="png" title="' + PR.esc(PR.t("儲存為圖片")) + '">' + PR.icon("image", "sm") + '</button><button class="btn icon" data-mt="close" title="' + PR.esc(PR.t("關閉（Esc）")) + '">' + PR.icon("x", "sm") + "</button>";
    const me = view = { close, set(r) { root = r; draw(); bar(); } };
    draw(true); fit(); bar();
    if (o.here) { const h = L.nodes.filter((n) => n.node.p && n.node.p <= o.here).sort((a, b) => b.node.p - a.node.p)[0]; if (h) pick(h.id, true); }
    requestAnimationFrame(() => { box.classList.add("open"); setTimeout(() => box.classList.remove("first"), 1500); });
    window.focus();
    return me;
  };
})(typeof window !== "undefined" && window.PR ? window.PR : globalThis.PR);
