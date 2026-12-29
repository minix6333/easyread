/* 全 App 共用的動態（第四輪）。每一頁都載入，樣子在 css/fx.css。原則和 motion.js 一樣：只在「滑過、按下、換掉」的那一刻動，平常不花力氣；
   系統設了減少動態就全部直接換。
   - 亮塊跟著滑：選單、側欄、⌘K、設定的導覽……滑過去時那一塊底色從上一列滑到這一列（不是一列一列各自亮起來）；
   - 底下的工具列像 Dock：靠近游標的圖示微微放大；
   - PR.countIn(root)：把 [data-count] 的數字從 0 數上來（主頁、統計第一次出現時）；
   - PR.flipList(els, change)：一串東西換了順序，各自從舊位置滑到新位置；
   - 提示（PR.toast）：上一則往上縮、淡出，新的從下面彈出來；有按鈕的那種底下有一條時間線，滑鼠停在上面就不倒數，往下撥可以收掉。
   圖示自己的小動作（齒輪轉、垃圾桶抖、星星跳……）是純 CSS：PR.icon 給每顆圖示掛了 i-<名字>。 */
(function (PR) {
  "use strict";
  if (typeof document === "undefined" || typeof matchMedia !== "function") return;
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
  const fine = matchMedia("(hover: hover)").matches;

  /* ---------- 亮塊跟著滑 ---------- */
  const GLIDE = [
    [".menu-list", ".mi:not([disabled])"], [".side-in", ".srow:not(.editing)"], [".pal-list", ".pal-row"], [".sn-nav", "button"], [".bk-menu", ".bk-mi"],
    [".dp-list", "button"], [".hs-l", "button"], [".no-list", ".no-i"], [".toc-list", "a"], [".ch-list", ".ch-li"],
  ];
  let gl = null;  // { root, el, item }
  function leave() {
    if (!gl) return;
    const g = gl;
    gl = null;
    g.el.classList.remove("on");
    setTimeout(() => { if (!gl || gl.el !== g.el) { g.el.remove(); if (!gl || gl.root !== g.root) g.root.classList.remove("has-gl"); } }, 180);
  }
  function glide(root, item) {
    if (gl && gl.root === root && gl.item === item && gl.el.isConnected) return;
    const a = root.getBoundingClientRect(), b = item.getBoundingClientRect();
    const x = b.left - a.left + root.scrollLeft - root.clientLeft, y = b.top - a.top + root.scrollTop - root.clientTop;
    const fresh = !gl || gl.root !== root || !gl.el.isConnected;
    if (fresh) {
      leave();
      const el = document.createElement("i");
      el.className = "gl-h";
      el.style.transition = "none";
      root.classList.add("has-gl");
      root.prepend(el);
      gl = { root, el, item };
    }
    gl.item = item;
    const s = gl.el.style;
    s.width = b.width + "px"; s.height = b.height + "px"; s.transform = "translate(" + x + "px," + y + "px)";
    s.borderRadius = getComputedStyle(item).borderRadius;
    gl.el.classList.toggle("bad", item.classList.contains("danger"));
    if (fresh) { void gl.el.offsetWidth; s.transition = ""; }
    gl.el.classList.add("on");
  }
  if (fine) {
    document.addEventListener("pointerover", (e) => {
      if (e.pointerType === "touch" || !e.target.closest || document.body.classList.contains("resizing")) return;
      for (const [R, I] of GLIDE) {
        const item = e.target.closest(I), root = item && item.closest(R);
        if (root) return glide(root, item);
      }
      leave();
    }, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    addEventListener("scroll", leave, { passive: true, capture: true });
  }

  /* ---------- 底下的工具列：靠近游標的微微放大（從底邊長大，不推開旁邊的，按的那一顆不會跑掉） ---------- */
  const DOCK = ".bd-tools, .ib-row, .gist-bar, .sl-bar, .ps-bar, #pvbar, .pv-dock, .tk-dock";
  let dock = null, dockRaf = 0, dockX = 0;
  const DR = 92, DK = 0.2;
  function dockPaint() {
    dockRaf = 0;
    if (!dock) return;
    for (const b of dock.items) {
      const k = Math.max(0, 1 - Math.abs(dockX - b.x) / DR);
      b.el.style.scale = k ? (1 + DK * k * k * (3 - 2 * k)).toFixed(3) : "";
    }
  }
  function dockLeave() {
    if (!dock) return;
    const d = dock;
    dock = null;
    d.root.classList.remove("mag");
    d.items.forEach((b) => { b.el.style.scale = ""; });
  }
  if (fine) {
    document.addEventListener("pointermove", (e) => {
      if (e.pointerType === "touch") return;
      const root = e.target.closest && e.target.closest(DOCK);
      if (!root || e.buttons || still()) return dockLeave();
      if (!dock || dock.root !== root) {
        dockLeave();
        dock = { root, items: Array.from(root.querySelectorAll("button")).filter((b) => b.querySelector("svg")).map((el) => { const r = el.getBoundingClientRect(); return { el, x: r.left + r.width / 2 }; }) };
        root.classList.add("mag");
      }
      dockX = e.clientX;
      if (!dockRaf) dockRaf = requestAnimationFrame(dockPaint);
    }, { passive: true });
  }

  /* ---------- 數字數上來 ---------- */
  PR.countIn = function (root) {
    const els = Array.from((root || document).querySelectorAll("[data-count]")).filter((e) => !e._counted);
    els.forEach((el) => {
      el._counted = true;
      const to = parseFloat(el.dataset.count), txt = el.firstChild && el.firstChild.nodeType === 3 ? el.firstChild : null;
      if (!txt || !isFinite(to) || !to || still() || document.visibilityState === "hidden") return;
      const dec = (String(el.dataset.count).split(".")[1] || "").length, t0 = performance.now(), dur = Math.min(1100, 520 + Math.log10(to + 1) * 190), end = txt.nodeValue;
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur), v = to * (1 - Math.pow(1 - p, 4));
        if (!txt.isConnected) return;
        txt.nodeValue = p < 1 ? v.toFixed(dec) : end;
        if (p < 1) requestAnimationFrame(step);
      };
      txt.nodeValue = (0).toFixed(dec);
      requestAnimationFrame(step);
    });
  };

  /* ---------- 換順序：各自滑過去 ---------- */
  PR.flipList = function (els, change) {
    els = Array.from(els);
    const at = new Map(els.map((e) => [e, e.getBoundingClientRect()]));
    change();
    if (still()) return;
    for (const e of els) {
      if (!e.isConnected) continue;
      const a = at.get(e), b = e.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
      if (Math.abs(dx) + Math.abs(dy) > 1) e.animate([{ transform: "translate(" + dx + "px," + dy + "px)" }, { transform: "none" }], { duration: 360, easing: "cubic-bezier(.22,1,.3,1)" });
    }
  };

  /* ---------- 提示 ---------- */
  PR.toast = function (html, action, ms) {
    let t = PR.$("#toast");
    if (!t) { t = PR.el("div", { id: "toast", role: "status" }); document.body.appendChild(t); }
    if (t.classList.contains("open") && !still()) {  // 上一則還在：留一個影子往上縮、淡掉
      const g = t.cloneNode(true);
      g.removeAttribute("id"); g.removeAttribute("role"); g.className = "toast-old";
      const r = t.getBoundingClientRect();
      Object.assign(g.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px" });
      document.body.appendChild(g);
      setTimeout(() => g.remove(), 420);
      t.classList.remove("open"); void t.offsetWidth;
    }
    ms = ms || 4200;
    const acts = Array.isArray(action) ? action.filter(Boolean) : action ? [action] : [];
    t.innerHTML = "<span>" + html + "</span>";
    for (const a of acts) {  // 一顆或幾顆（看看、復原）
      const b = PR.el("button", { text: a.label });
      b.onclick = () => { t.classList.remove("open"); a.fn(); };
      t.appendChild(b);
    }
    if (acts.length) { const bar = PR.el("i", { class: "toast-t" }); bar.style.animationDuration = ms + "ms"; t.appendChild(bar); }
    t.classList.add("open");
    clearTimeout(PR._toastT);
    const shut = () => t.classList.remove("open"), arm = (n) => { clearTimeout(PR._toastT); PR._toastT = setTimeout(shut, n); };
    arm(ms);
    t.onpointerenter = () => { clearTimeout(PR._toastT); t.classList.add("held"); };
    t.onpointerleave = () => { t.classList.remove("held"); arm(1800); };
    t.onpointerdown = (e) => {  // 往下撥：收掉
      if (e.target.closest("button")) return;
      const y0 = e.clientY, mv = (ev) => { t.style.translate = "0 " + Math.max(0, ev.clientY - y0) + "px"; }, up = (ev) => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); if (ev.clientY - y0 > 22) shut(); t.style.translate = ""; };
      addEventListener("pointermove", mv); addEventListener("pointerup", up);
    };
  };

  /* ---------- 按下去的水波：主要的按鈕（從按的那一點散開一圈光） ---------- */
  document.addEventListener("pointerdown", (e) => {
    const b = e.target.closest && e.target.closest(".btn.primary, .btn.accent, .im-go, .hs .ok, .bd-top .ok, .tb header .ok");
    if (!b || b.disabled || still()) return;
    const r = b.getBoundingClientRect(), w = document.createElement("i");
    w.className = "rip";
    w.style.left = e.clientX - r.left + "px"; w.style.top = e.clientY - r.top + "px";
    b.appendChild(w);
    setTimeout(() => w.remove(), 620);
  }, { passive: true });

  /* 揉成一團丟掉（永久刪除用）：卡片的外框一路縮成皺皺的紙球，再掉下去。els：一個或好幾個元素，做完回傳；to：丟進哪裡（垃圾桶），不給就掉出畫面 */
  PR.crumple = function (els, to) {
    const list = Array.from(els.length === undefined ? [els] : els).filter((e) => e && e.isConnected).slice(0, 24); if (!list.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return Promise.resolve();
    if (PR.flight && PR.flight.ok) { const p = PR.flight.crush(list.map((el) => Object.assign({ from: PR.paperRect(el) }, PR.paperOf(el))), to || null); if (p) { list.forEach((el) => (el.style.visibility = "hidden")); return p; } }  // 真的紙（paper3d.js）
    const N = 18, seed = (n) => { const x = Math.sin(n * 127.1) * 43758.5; return x - Math.floor(x); };
    return Promise.all(list.map((el, i) => {
      const r = el.getBoundingClientRect(), R = 27, w = r.width, h = r.height, edge = [], ball = [];
      for (let k = 0; k < N; k++) { const a = (k / N) * Math.PI * 2 - Math.PI * 0.75, c = Math.cos(a), d = Math.sin(a), m = Math.min(w / 2 / Math.abs(c || 1e-6), h / 2 / Math.abs(d || 1e-6)); edge.push([w / 2 + c * m, h / 2 + d * m]); const q = R * (0.82 + seed(k + i * 31) * 0.3); ball.push([w / 2 + c * q, h / 2 + d * q]); }
      const poly = (p) => "polygon(" + p.map(([x, y]) => x.toFixed(1) + "px " + y.toFixed(1) + "px").join(",") + ")", mid = edge.map(([x, y], k) => [x + (ball[k][0] - x) * (0.45 + seed(k * 3 + i) * 0.3), y + (ball[k][1] - y) * (0.4 + seed(k * 5 + i) * 0.3)]);
      const facets = Array.from({ length: 13 }, (_, k) => { const a = seed(k + i * 7) * 6.28, b = a + 0.7 + seed(k * 2) * 0.9, g = Math.round(168 + seed(k * 9 + i) * 80); return '<polygon points="' + [w / 2 + (seed(k * 4) - 0.5) * 18, h / 2 + (seed(k * 6) - 0.5) * 18, w / 2 + Math.cos(a) * 34, h / 2 + Math.sin(a) * 34, w / 2 + Math.cos(b) * 34, h / 2 + Math.sin(b) * 34].map((v) => v.toFixed(1)).join(" ") + '" fill="rgb(' + g + "," + g + "," + (g - 5) + ')"/>'; }).join("");
      const o = PR.el("div", { "aria-hidden": "true", style: "position:fixed;z-index:900;pointer-events:none;left:" + r.left + "px;top:" + r.top + "px;width:" + w + "px;height:" + h + "px;filter:drop-shadow(0 12px 12px rgba(0,0,0,.36))" }, '<div style="position:absolute;inset:0;background:#f4f3ee"><svg width="' + w + '" height="' + h + '" style="position:absolute;inset:0">' + facets + "</svg></div>"); document.body.append(o); el.style.visibility = "hidden";
      const p = o.firstChild, T = 460, D = i * 46, fall = innerHeight - r.top - h / 2 + 60, dx = (seed(i + 3) - 0.5) * 160;
      p.animate([{ clipPath: poly(edge) }, { clipPath: poly(mid), offset: 0.5 }, { clipPath: poly(ball) }], { duration: T, delay: D, easing: "cubic-bezier(.4,.1,.3,1)", fill: "both" }); p.firstChild.animate([{ opacity: 0 }, { opacity: 1, offset: 0.55 }, { opacity: 1 }], { duration: T, delay: D, fill: "both" });
      return o.animate([{ transform: "none", easing: "cubic-bezier(.3,.7,.4,1)" }, { transform: "translate(" + dx * 0.25 + "px,-34px) rotate(" + (dx > 0 ? 70 : -70) + "deg)", offset: 0.46, easing: "cubic-bezier(.5,0,.9,.5)" }, { transform: "translate(" + dx + "px," + fall + "px) rotate(" + (dx > 0 ? 330 : -330) + "deg)" }], { duration: T + 520, delay: D, fill: "both" }).finished.catch(() => {}).then(() => o.remove());
    }));
  };
})(window.PR);
