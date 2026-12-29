/* 線條插圖和回饋的小動作（第四輪；每一頁都載入，樣子在 css/fx.css 第九、十段）。
   - PR.art(name)：空白的地方放的插圖——同一種線條、同一道光，出現時自己一筆一筆畫出來（畫完就不動）；
   - PR.burst(el 或 rect, {hue})：做完一件事的那一下噴出幾顆小光點（待辦勾起來、加星標、書籤、複習答對）；
   - PR.flyTo(from, to, {img})：東西飛到它去的地方（封面飛進分類、垃圾桶、分頁），到了的時候那裡會吞一下；
   - PR.skel(kind, n)：還沒載好時的樣子（灰塊上有一道光掃過）。
   全部只在發生的那一刻跑，系統設了減少動態就直接到最後的樣子。 */
(function (PR) {
  "use strict";
  if (typeof document === "undefined") return;
  const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* 一筆一筆的：p＝線（依序畫）、f＝底（紙、面，先淡淡地出現）、s＝閃一下的小星、m＝會輕輕動的那一組 */
  const p = (d, w) => '<path class="p" pathLength="1" d="' + d + '"' + (w ? ' stroke-width="' + w + '"' : "") + "/>";
  const c = (x, y, r) => '<circle class="p" pathLength="1" cx="' + x + '" cy="' + y + '" r="' + r + '"/>';
  const box = (x, y, w, h, r, turn) => '<rect class="f" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + r + '"' + (turn ? ' transform="rotate(' + turn + " " + (x + w / 2) + " " + (y + h / 2) + ')"' : "") + '/><rect class="p" pathLength="1" x="' + x + '" y="' + y + '" width="' + w + '" height="' + h + '" rx="' + r + '"' + (turn ? ' transform="rotate(' + turn + " " + (x + w / 2) + " " + (y + h / 2) + ')"' : "") + "/>";
  const star = (x, y, r) => '<path class="s" style="--x:' + x + "px;--y:" + y + 'px" d="M' + x + " " + (y - r) + "Q" + x + " " + y + " " + (x + r) + " " + y + "Q" + x + " " + y + " " + x + " " + (y + r) + "Q" + x + " " + y + " " + (x - r) + " " + y + "Q" + x + " " + y + " " + x + " " + (y - r) + 'Z"/>';
  const lines = (x, y, ws, gap) => ws.map((w, i) => p("M" + x + " " + (y + i * (gap || 11)) + "h" + w, 3)).join("");
  const ART = {
    docs: box(52, 34, 62, 82, 11, -12) + box(88, 34, 62, 82, 11, 11) + '<g class="m">' + box(68, 26, 64, 88, 12) + lines(82, 48, [28, 37, 37, 22]) + "</g>" + star(152, 30, 9) + star(44, 44, 5),
    search: box(56, 26, 66, 88, 12, -5) + lines(71, 50, [30, 22]) + '<g class="m">' + '<circle class="f" cx="116" cy="78" r="25"/>' + c(116, 78, 25) + p("M134 97l18 18", 7) + p("M104 72a14 14 0 0 1 11-9", 3) + "</g>" + star(154, 42, 8),
    notes: box(58, 24, 78, 94, 13) + p("M74 24v94", 3) + [40, 58, 76, 94].map((y) => p("M52 " + y + "h13", 4)).join("") + lines(88, 48, [32, 32, 20]) + '<g class="m">' + p("M118 112l5-15 32-36 10 9-32 36z") + p("M148 69l10 9", 3) + "</g>" + star(152, 34, 8),
    todo: box(54, 24, 92, 96, 14) + [46, 70, 94].map((y, i) => c(74, y, 8) + (i < 2 ? '<g class="m">' + p("M70 " + y + "l3 3.4 6-7", 3) + "</g>" : "") + p("M92 " + y + "h" + [38, 30, 34][i], 3)).join("") + star(158, 34, 8),
    cup: '<path class="f" d="M62 62h64v26a26 26 0 0 1-26 26H88a26 26 0 0 1-26-26z"/>' + p("M62 62h64v26a26 26 0 0 1-26 26H88a26 26 0 0 1-26-26z") + p("M126 70h9a13 13 0 0 1 0 26h-11") + p("M52 124h84", 4) + '<g class="m">' + p("M80 48c-6-8 6-11 0-20", 3) + p("M95 48c-6-8 6-11 0-20", 3) + p("M110 48c-6-8 6-11 0-20", 3) + "</g>" + star(150, 40, 8),
    trash: '<path class="f" d="M68 54h64l-5 60a9 9 0 0 1-9 8H82a9 9 0 0 1-9-8z"/>' + p("M68 54h64l-5 60a9 9 0 0 1-9 8H82a9 9 0 0 1-9-8z") + p("M88 70l2 36M112 70l-2 36", 3) + '<g class="m">' + p("M58 42l82-9", 4) + p("M88 38l-1-9 22-3 1 10") + "</g>" + star(154, 60, 9) + star(48, 72, 6) + star(148, 98, 5),
    chat: '<path class="f" d="M60 32h72a15 15 0 0 1 15 15v32a15 15 0 0 1-15 15H94l-19 18V94H60a15 15 0 0 1-15-15V47a15 15 0 0 1 15-15z"/>' + p("M60 32h72a15 15 0 0 1 15 15v32a15 15 0 0 1-15 15H94l-19 18V94H60a15 15 0 0 1-15-15V47a15 15 0 0 1 15-15z") + '<g class="m">' + star(96, 63, 17) + "</g>" + star(154, 28, 7) + star(126, 50, 5),
    cards: box(50, 36, 62, 78, 12, -14) + box(88, 36, 62, 78, 12, 13) + '<g class="m">' + box(68, 28, 64, 84, 13) + c(100, 70, 17) + p("M92 70l6 6 11-12", 4) + "</g>" + star(154, 28, 8),
    clock: '<circle class="f" cx="100" cy="72" r="43"/>' + c(100, 72, 43) + '<g class="m">' + p("M100 46v27l18 11", 4) + "</g>" + [0, 90, 180, 270].map((a) => '<g transform="rotate(' + a + ' 100 72)">' + p("M100 35v5", 3) + "</g>").join("") + star(152, 32, 8),
    graph: p("M74 52l30 22M104 74l38-26M104 74l-12 34M104 74l34 28", 3) + '<g class="m">' + [[70, 48, 11], [104, 74, 16], [145, 46, 9], [90, 112, 10], [142, 105, 12]].map((q) => '<circle class="f" cx="' + q[0] + '" cy="' + q[1] + '" r="' + q[2] + '"/>' + c(...q)).join("") + "</g>" + star(110, 26, 7),
    image: box(48, 30, 104, 82, 14) + p("M52 98l28-30 21 21 13-12 34 28") + '<g class="m">' + c(122, 54, 8) + "</g>" + star(158, 26, 8),
    inbox: '<path class="f" d="M50 78l15-38h70l15 38v26a10 10 0 0 1-10 10H60a10 10 0 0 1-10-10z"/>' + p("M50 78l15-38h70l15 38v26a10 10 0 0 1-10 10H60a10 10 0 0 1-10-10z") + p("M50 78h28l7 13h30l7-13h28") + '<g class="m">' + p("M100 18v38M86 43l14 14 14-14", 4) + "</g>",
    done: '<circle class="f" cx="100" cy="72" r="38"/>' + c(100, 72, 38) + '<g class="m">' + p("M83 73l12 12 23-26", 6) + "</g>" + p("M100 18v9M46 72h9M145 72h9M62 34l6 6M138 34l-6 6", 3) + star(156, 104, 7) + star(44, 106, 6),
    offline: '<path class="f" d="M72 104a22 22 0 0 1-2-44 32 32 0 0 1 61-6 25 25 0 0 1 1 50z"/>' + p("M72 104a22 22 0 0 1-2-44 32 32 0 0 1 61-6 25 25 0 0 1 1 50z") + '<g class="m">' + p("M88 72l24 20M112 72l-24 20", 4) + "</g>",
  };
  PR.art = function (name, cls) {  // id 固定：同樣的內容每次都一樣（主頁靠比對內容決定要不要重畫）
    const id = "ag-" + name + (cls ? "-" + cls : "");
    return '<svg class="art art-' + name + (cls ? " " + cls : "") + '" viewBox="0 0 200 142" aria-hidden="true" style="--ag:url(#' + id + ')"><defs><linearGradient id="' + id + '" gradientUnits="userSpaceOnUse" x1="50" y1="16" x2="150" y2="126"><stop offset="0" style="stop-color:var(--ink)"/><stop offset=".5" style="stop-color:var(--accent)"/><stop offset="1" style="stop-color:var(--ink-3)"/></linearGradient></defs><ellipse class="g" cx="100" cy="132" rx="58" ry="5"/>' +
      (ART[name] || ART.docs).replace(/class="p"/g, () => 'class="p" style="--d:' + (n2++ * 45) + 'ms"') + "</svg>";
  };
  let n2 = 0;
  const art = PR.art;
  PR.art = function (name, cls) { n2 = 0; return art(name, cls); };
  PR.hasArt = (name) => !!ART[name];

  /* ---------- 噴一下 ---------- */
  PR.burst = function (at, o) {
    if (still() || !at) return;
    o = o || {};
    const r = at.getBoundingClientRect ? at.getBoundingClientRect() : at;
    if (!r.width && !r.height) return;
    const b = document.createElement("i"), k = o.n || 12, far = o.far || 26 + Math.max(r.width, r.height) * 0.6;
    b.className = "bst" + (o.big ? " big" : "");
    b.style.cssText = "left:" + (r.left + r.width / 2) + "px;top:" + (r.top + r.height / 2) + "px" + (o.hue ? ";--bh:" + o.hue : "");
    for (let i = 0; i < k; i++) b.innerHTML += '<b style="--a:' + Math.round((360 / k) * i + (i % 2) * 11 - 6) + "deg;--r:" + Math.round(far * (0.72 + ((i * 37) % 10) / 24)) + "px;--s:" + (3 + ((i * 53) % 4)) + "px;--w:" + ((i * 29) % 90) + 'ms"></b>';
    document.body.append(b);
    setTimeout(() => b.remove(), 900);
  };
  /* 哪些按下去要噴：[選擇器, 按之前是不是已經開著（關掉就不噴）] */
  const SPARK = [
    ['[data-v="star"], .ts', (e) => e.classList.contains("on"), "var(--gold, #ffc84a)"], ['[data-d="star"]', (e) => e.classList.contains("starred") || e.classList.contains("on"), "var(--gold, #ffc84a)"],
    [".bk-mark.todo", (e) => e.classList.contains("on")], ["[data-nt-done]", (e) => e.classList.contains("done")], ['[data-h="tick"]', (e) => e.closest(".td") && e.closest(".td").classList.contains("done")],
    ['.rv-g.g3, .rv-g.g4', () => false],
  ];
  document.addEventListener("click", (e) => {
    if (!e.target.closest || !e.isTrusted) return;
    for (const [s, was, hue] of SPARK) { const b = e.target.closest(s); if (b) { if (!was(b)) PR.burst(b.getBoundingClientRect(), { hue }); return; } }
  }, true);

  /* ---------- 飛過去 ---------- */
  /* 一個元素（卡片、封面）畫成紙的時候用哪張圖、寫什麼字 */
  const face = (el) => (el.matches(".cv, .dt-cover") ? el : el.querySelector(".cv, .dt-cover, .thumb") || el);
  const pic = (c, any) => Array.from(c.querySelectorAll("img")).filter((x) => x.offsetWidth > 24 && x.offsetHeight > 24 && (any || (x.naturalWidth > 40 && getComputedStyle(x).opacity !== "0"))).sort((a, b) => b.offsetWidth * b.offsetHeight - a.offsetWidth * a.offsetHeight)[0];
  PR.paperOf = function (el) {
    if (!el || !el.querySelector) return {};
    const c = face(el), im = pic(c), bg = /url\(["']?([^"')]+)/.exec(getComputedStyle(c).backgroundImage);
    const img = im ? im.currentSrc || im.src : bg && !/^data:/.test(bg[1]) ? bg[1] : "";
    return img ? { img } : { text: (el.innerText || "").trim().slice(0, 200), title: true };
  };
  /* 卡片裡那張紙在哪裡：封面圖通常只占卡片的中間一塊，起飛、落地都要對準它 */
  PR.paperRect = function (el) {
    if (!el) return null;
    const c = face(el);
    const a = (pic(c) || pic(c, true) || c).getBoundingClientRect(), b = c.getBoundingClientRect(), left = Math.max(a.left, b.left), top = Math.max(a.top, b.top);  // 卡片只露出紙的上半截：算露出來的那一塊
    const right = Math.min(a.right, b.right), bottom = Math.min(a.bottom, b.bottom); return { left, top, right, bottom, width: right - left, height: bottom - top };
  };
  const gulp = (to) => { if (to && to.animate) to.animate([{ scale: 1 }, { scale: 1.07 }, { scale: 0.985 }, { scale: 1 }], { duration: 380, easing: "ease-out" }); };
  /* 目的地在外殼的分頁列上："library"（文獻庫）、"note:代號"（那份筆記開著的分頁，沒開就是文獻庫）。回 [那顆, 換算成這一格座標的位置] */
  function tabSpot(name) {
    try {
      let t = window; while (t.parent !== t && t.parent.document && t.parent.PR) t = t.parent;
      if (!t.PR.shell) return null;
      const [kind, id] = name.split(":"), all = t.PR.shell.tabs(), tab = (id && all.find((x) => x.kind === kind && x.doc === id)) || all.find((x) => x.kind === "library"), el = tab && t.document.querySelector('.tab[data-tab="' + CSS.escape(tab.id) + '"]');
      if (!el) return null;
      const r = el.getBoundingClientRect(), k = PR.flightOff ? PR.flightOff() : { x: 0, y: 0 };
      return [el, { left: r.left - k.x, top: r.top - k.y, width: r.width, height: r.height }];
    } catch (e) { return null; }
  }
  PR.flyTo = function (from, to, o) {
    o = o || {};
    if (typeof to === "string") { const s = tabSpot(to); if (!s || !PR.flight || !PR.flight.ok) return Promise.resolve(); return PR.flyTo(from, s[1], o).then(() => gulp(s[0])); }
    const rect = (x) => (x && x.getBoundingClientRect ? x.getBoundingClientRect() : x), a = rect(from), b = rect(to);
    if (still() || !a || !b || !a.width || !b.width || document.visibilityState === "hidden") return Promise.resolve();
    // 真的紙（paper3d.js）：會彎、會飄。太大的從中間那一塊開始，不要整頁飛
    const k0 = Math.min(1, 190 / a.width), w0 = a.width * k0, h0 = Math.min(a.height * k0, 240), p3 = PR.flight && PR.flight.ok ? PR.flight.fly(Object.assign({ swallow: true, from: { left: a.left + (a.width - w0) / 2, top: a.top + Math.max(0, (Math.min(a.height, innerHeight) - h0) / 2), width: w0, height: h0 }, to: b, push: 0.72 }, o.img || o.text ? { img: o.img, text: o.text, color: o.color, title: o.title } : PR.paperOf(from))) : null;
    if (p3) return p3.land.then(() => gulp(to));
    const g = document.createElement("i"), k = Math.min(1, 150 / a.width), w = a.width * k, h = Math.min(a.height * k, 190), x0 = a.left + (a.width - w) / 2, y0 = a.top + (a.height - h) / 2;
    const end = Math.min(0.24, 30 / w), x1 = b.left + Math.min(b.width / 2, 26) - (w * end) / 2, y1 = b.top + b.height / 2 - (h * end) / 2, up = Math.min(130, 46 + Math.abs(x1 - x0) * 0.12);
    g.className = "flyer";
    g.style.cssText = "width:" + w + "px;height:" + h + "px" + (o.img ? ";background-image:url('" + String(o.img).replace(/'/g, "%27") + "')" : "");
    document.body.append(g);
    const f = [];
    for (let i = 0; i <= 14; i++) {  // 一道弧線：先往上，再落進去，越來越小
      const q = i / 14, e = q < 0.5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2, s = 1 - (1 - end) * Math.pow(e, 0.8);
      f.push({ transform: "translate(" + (x0 + (x1 - x0) * e).toFixed(1) + "px," + (y0 + (y1 - y0) * e - Math.sin(q * Math.PI) * up).toFixed(1) + "px) scale(" + s.toFixed(3) + ") rotate(" + (Math.sin(q * Math.PI) * -7).toFixed(1) + "deg)", opacity: q > 0.86 ? 0.55 : 1 });
    }
    return g.animate(f, { duration: o.ms || 560, easing: "linear" }).finished.catch(() => {}).then(() => {
      g.remove();
      gulp(to);
    });
  };

  /* ---------- 還沒載好 ---------- */
  PR.skel = function (kind, n) {
    const one = { card: '<div class="skl-card"><i class="skl"></i><b class="skl"></b><b class="skl s"></b></div>', row: '<div class="skl-row"><i class="skl"></i><span><b class="skl"></b><b class="skl s"></b></span></div>', tile: '<i class="skl skl-tile"></i>', text: '<b class="skl skl-t"></b>' }[kind] || "";
    return '<div class="skls k-' + kind + '" aria-hidden="true">' + Array.from({ length: n || 6 }, () => one).join("") + "</div>";
  };
})(window.PR);
