/* 小動作（每一頁共用）：都是「滑過、換掉的那一下」才動，平常不花任何力氣；系統設了減少動態就全部直接換。
   - 邊框跟著滑鼠亮：滑過一張卡片，靠近滑鼠的那一段邊亮起來（css/flux.css 的 .lit-edge，只掛在滑鼠下的那一張）；
   - PR.roll(el, 字)：頁碼、百分比換了，只有變的那幾位數字捲一下，往前往後方向不同；
   - PR.focusIn(el, 字)：標題換成另一個，一個字一個字從模糊對焦出來（一次不到 0.35 秒）。 */
(function (PR) {
  "use strict";
  if (typeof document === "undefined" || typeof matchMedia !== "function") return;
  const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

  const EDGE = ".gc > .cv, .hm-w, .nt1, .ct, .sk, .spg section, .tb-c, .row.bc, .hc-a .cv, .im-doc, .kb-c, .iz, .mdl, .ncard, .dt-cover, .ov-card .ov-pic, .skin-card .sk-prev, .ch-empty .chips button, .mc-cards .mc, .engine-cards button, .cloud-card, .ai-app, .trash-row, .pc, .fl";
  const SPEC = ".btn.primary, .btn.accent, .im-go";  // 主要的按鈕：滑鼠底下一點反光跟著走（css/fx.css 的 .lit-sp）
  const TILT = ".dt-cover, .hc-a .cv, .hc-hero .cv, .skin-card .sk-prev, .dock-ais button, .scn";  // 大的卡片：跟著滑鼠微微傾斜（css/fx.css 的 .tilt）
  let lit = null, sp = null, tl = null, raf = 0, ev = null;
  function edge() {
    raf = 0;
    const el = ev.target && ev.target.closest ? ev.target.closest(EDGE) : null, b = ev.target && ev.target.closest ? ev.target.closest(SPEC) : null;
    if (b !== sp) { if (sp) sp.classList.remove("lit-sp"); sp = b; if (b) b.classList.add("lit-sp"); }
    if (b) { const q = b.getBoundingClientRect(); b.style.setProperty("--gx", Math.round(ev.clientX - q.left) + "px"); b.style.setProperty("--gy", Math.round(ev.clientY - q.top) + "px"); }
    if (el !== lit) {
      if (lit) lit.classList.remove("lit-edge");
      lit = el;
      if (el) el.classList.add("lit-edge");
    }
    const c = ev.target && ev.target.closest ? ev.target.closest(TILT) : null;
    if (c !== tl) { if (tl) { tl.classList.remove("tilt"); tl.style.removeProperty("--rx"); tl.style.removeProperty("--ry"); } tl = c; if (c && !still()) c.classList.add("tilt"); }
    if (c) { const q = c.getBoundingClientRect(); c.style.setProperty("--ry", (((ev.clientX - q.left) / q.width - 0.5) * 9).toFixed(2) + "deg"); c.style.setProperty("--rx", (((ev.clientY - q.top) / q.height - 0.5) * -8).toFixed(2) + "deg"); }
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--gx", Math.round(ev.clientX - r.left) + "px");
    el.style.setProperty("--gy", Math.round(ev.clientY - r.top) + "px");
  }
  if (matchMedia("(hover: hover)").matches) {
    document.addEventListener("pointermove", (e) => { if (e.pointerType === "touch") return; ev = e; if (!raf) raf = requestAnimationFrame(edge); }, { passive: true });
    document.documentElement.addEventListener("pointerleave", () => { if (lit) { lit.classList.remove("lit-edge"); lit = null; } if (tl) { tl.classList.remove("tilt"); tl = null; } if (sp) { sp.classList.remove("lit-sp"); sp = null; } });
  }

  /* 頂欄底下那段淡出只蓋在紙上（flux.css 的 --pl／--pr）：紙離頂欄兩邊多遠。紙變寬變窄、視窗變了才量 */
  addEventListener("DOMContentLoaded", () => {
    const bar = document.querySelector("#bar, .note-page .topbar"), paper = document.querySelector("#paper, .note-page .note-main");
    if (!bar || !paper || typeof ResizeObserver !== "function") return;
    const fit = () => {
      const a = bar.getBoundingClientRect(), b = paper.getBoundingClientRect();
      if (!b.width) return;
      bar.style.setProperty("--pl", Math.round(b.left - a.left) + "px");
      bar.style.setProperty("--pr", Math.round(a.right - b.right) + "px");
    };
    let r = 0;
    const soon = () => { if (!r) r = requestAnimationFrame(() => { r = 0; fit(); }); };
    const ro = new ResizeObserver(soon);
    ro.observe(paper); ro.observe(document.body); ro.observe(bar);
    fit();
  });

  const digits = (s) => Number((String(s).match(/\d+/) || [0])[0]);
  PR.roll = function (el, text) {
    text = String(text);
    const was = el._roll != null ? el._roll : el.textContent;
    if (was === text) return;
    el._roll = text;
    if (!was || still() || document.visibilityState === "hidden") { el.textContent = text; return; }
    const up = digits(text) >= digits(was), a = was.padStart(text.length, "\u2007"), off = a.length - text.length;
    el.innerHTML = Array.from(text).map((c, i) => (/\d/.test(c) && a[i + off] !== c ? '<i class="dg' + (up ? "" : " dn") + '">' + c + "</i>" : c === "&" ? "&amp;" : c === "<" ? "&lt;" : c)).join("");
  };

  PR.focusIn = function (el, text) {
    text = String(text);
    if (el._focus === text) return;
    const first = el._focus == null;
    el._focus = text;
    if (first || still() || text.length > 28) { el.textContent = text; return; }
    el.textContent = "";
    Array.from(text).forEach((c, i) => {
      const s = document.createElement("i");
      s.className = "fo";
      s.style.animationDelay = Math.min(i * 16, 190) + "ms";
      s.textContent = c;
      el.append(s);
    });
    clearTimeout(el._foT);
    el._foT = setTimeout(() => { if (el._focus === text) el.textContent = text; }, 620);  // 動完換回一般的字（選取、複製都正常）
  };
})(window.PR);
