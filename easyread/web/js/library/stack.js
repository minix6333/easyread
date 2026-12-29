/* 主頁右上角那一疊紙（快速記事）：最近的五張照真的樣子疊著，滑過去像扇子一樣散開一點，點了整疊飛出去（外殼的 shell-sheets.js、sheets/desk.js）。
   PR.stack.rects()：每一張現在在哪裡（飛出去、飛回來都從這裡）；state("out"|"in"|"changed")；L.sheets：全部的紙（要做的、搜尋也用）。
   主頁最上面那個框打的字也記成紙：一天一張「隨手記」，寫進去的那一行會飛到這疊上。 */
(function (PR) {
  "use strict";
  const L = PR.lib, t = PR.t, P = PR.paper, K = 0.2, SIZE = { "": [420, 540], s: [272, 272], l: [580, 700] };
  let el = null, away = false, list = [], version = "", hot = false;
  const dark = () => document.documentElement.dataset.theme === "dark", outer = () => { try { return PR.framed && window.parent.PR && window.parent.PR.sheets1; } catch (e) { return null; } };
  const hash = (s) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
  const plain = (s) => s.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\*\*|==|~~|`/g, "");
  L.sheets = [];
  let asking = null;
  L.loadSheets = (again) => (again && asking ? asking.then(() => L.loadSheets()) : asking || (asking = readSheets().finally(() => { asking = null; })));  // 剛打開時好幾處同時來問：同一次就好。again：剛改過，要改完之後的
  async function readSheets() {
    const d = await PR.api("/api/sheets" + (version ? "?v=" + encodeURIComponent(version) : "")).catch(() => null);
    if (!d || d.same) return;
    version = d.version; L.sheets = d.items || [];
    list = L.sheets.filter((s) => !s.archived && !s.deleted);
    draw();
  }
  /* 疊起來的角度：最上面那張幾乎是正的，下面的一張一張歪出來 */
  const lean = (i, id) => (i ? (i % 2 ? 1 : -1) * (3 + i * 2.1) + (hash(id) % 5) - 2 : -2.4);
  const spot = (i, n) => (hot ? { x: (i - (n - 1) / 2) * -30, y: Math.abs(i - (n - 1) / 2) * 3 - 6, r: (i - (n - 1) / 2) * -8 } : { x: i * -2.4, y: i * 1.6, r: null });
  function draw() {
    if (!el) return;
    const show = list.slice(0, 5), blank = Math.max(0, 3 - show.length), items = show.concat(Array.from({ length: blank }, (_, i) => ({ id: "blank" + i, text: "", style: i ? "ruled" : "", blank: true })));
    const have = new Map([...el.children].map((c) => [c.dataset.id, c]));
    items.forEach((s, i) => {
      let c = have.get(s.id); have.delete(s.id);
      const [w0, h] = s.style === "receipt" ? [300, 440] : SIZE[s.size] || SIZE[""], k = (420 * K) / w0 * (s.size === "s" ? 0.8 : 1), key = [s.text, s.style, s.size, dark()].join("\u0001");
      if (!c) { c = PR.el("div", { class: "stk-p", "data-id": s.id }, "<canvas></canvas><div></div>"); el.append(c); }
      if (c._key !== key) {
        c._key = key; const look = P.look(s.style, dark());
        c.style.cssText = P.vars(look) + ";width:" + w0 + "px;height:" + h + "px;";
        P.paint(c.firstChild, s.style, w0, h, K * 2.2 * (devicePixelRatio > 1 ? 1 : 0.6), dark());
        c.lastChild.innerHTML = plain(s.text).split("\n").filter((x) => x.trim()).slice(0, 14).map((x) => { const m = /^(#+)\s+(.*)$/.exec(x), d = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(x), b = /^\s*[-*+]\s+(.*)$/.exec(x); return m ? "<h4>" + PR.esc(m[2]) + "</h4>" : d ? '<p class="td' + (d[1] === " " ? "" : " ok") + '">' + PR.esc(d[2]) + "</p>" : b ? '<p class="li">' + PR.esc(b[1]) + "</p>" : "<p>" + PR.esc(x) + "</p>"; }).join("");
        c.classList.toggle("lined", !!look.margin);
      }
      c._k = k; c._lean = lean(i, s.id); c._i = i; c.style.zIndex = 9 - i;
    });
    have.forEach((c) => c.remove());
    el.title = PR.kbd(t("快速記事（⌘J）")); el.dataset.n = list.length || "";
    pose();
  }
  function pose() { const cs = [...el.children], n = cs.length; for (const c of cs) { const p = spot(c._i, n), r = p.r == null ? c._lean : p.r; c._r = r; c.style.transform = "translate(-50%,-50%) translate(" + p.x.toFixed(1) + "px," + p.y.toFixed(1) + "px) rotate(" + r.toFixed(2) + "deg) scale(" + (c._k * (hot ? 1.07 : 1)).toFixed(4) + ")"; } }
  PR.stack = {
    mount(host) {
      if (host.querySelector(".stk")) return;
      el = PR.el("button", { type: "button", class: "stk" }); host.append(el);
      el.addEventListener("pointerenter", () => { hot = true; pose(); const s = outer(); if (s) s.warm(); });
      el.addEventListener("pointerleave", () => { hot = false; pose(); });
      el.addEventListener("click", (e) => { const p = e.target.closest(".stk-p"), id = hot && p && !/^blank/.test(p.dataset.id) && e.detail && p._i ? p.dataset.id : ""; PR.openSheets(id ? { id } : {}); });
      draw(); L.loadSheets();
    },
    rects() {
      if (!el || !el.isConnected || !el.offsetParent) return null;
      const w = el.closest(".hm"); if (!w) return null;
      return [...el.children].sort((a, b) => a._i - b._i).map((c) => { const r = c.getBoundingClientRect(); return { id: c.dataset.id, x: r.left + r.width / 2, y: r.top + r.height / 2, r: c._r, s: (420 * K * (hot ? 1.07 : 1)) / 420 }; });
    },
    state(s) {
      if (s === "changed") { L.loadSheets(true); if (L.loadHome) L.loadHome(true); return; }
      away = s === "out"; if (el) el.classList.toggle("away", away);
      if (!away) { hot = false; L.loadSheets().then(() => el && pose()); if (L.loadHome) L.loadHome(true); }
    },
  };
  /* 打開桌面：有外殼就從這疊飛出去；沒有（單獨開文獻庫）就開那一頁 */
  PR.openSheets = function (o) { const s = outer(); if (s) return s.open(o || {}); location.href = "/sheets?open=1" + (o && o.id ? "&id=" + o.id : ""); };
  /* 隨手記一行：今天那張「隨手記」的最後面；沒有就開一張。from：打字的那個框，字從那裡飛過去 */
  L.jot = async function (text, from) {
    const d = new Date(), head = t("快速記事") + " " + (d.getMonth() + 1) + "/" + d.getDate(), todo = /^(?:\[ ?\]|【】|［］)\s*(.+)$/.exec(text), line = todo ? "- [ ] " + todo[1] : text;
    let s = L.sheets.find((x) => !x.archived && !x.deleted && x.text.startsWith("# " + head));
    const at = String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    if (s) { const n = PR.blocksParse ? PR.blocksParse(s.text).length : (s.text.match(/\S.*(\n|$)/g) || []).length; const times = (s.times || []).slice(); while (times.length < n) times.push(""); times[n] = at; s = Object.assign({}, s, { text: s.text.replace(/\s+$/, "") + (todo && /\n\s*- \[.\][^\n]*$/.test(s.text) ? "\n" : "\n\n") + line, times }); }
    else { const a = crypto.getRandomValues(new Uint8Array(6)); s = { id: Array.from(a, (x) => x.toString(16).padStart(2, "0")).join(""), text: "# " + head + "\n\n" + line, times: ["", at], clock: true, style: "legal", x: -1, y: -1 }; }
    const base = (L.sheets.find((x) => x.id === s.id) || {}).updated;
    if (from && el) flyText(from, text);
    await PR.api("/api/sheets", { method: "POST", body: { sheet: s, base } });
    await L.loadSheets(true);
    if (el && el.firstElementChild) el.animate([{ scale: 1 }, { scale: 1.07 }, { scale: 1 }], { duration: 340, easing: "cubic-bezier(.3,1.5,.5,1)" });
    return s;
  };
  function flyText(from, text) {
    const a = from.getBoundingClientRect(), b = el.getBoundingClientRect(), g = PR.el("div", { class: "stk-fly" }, PR.esc(text.slice(0, 60)));
    document.body.append(g); g.style.left = a.left + 44 + "px"; g.style.top = a.top + a.height / 2 - 10 + "px";
    const dx = b.left + b.width / 2 - (a.left + 44) - g.offsetWidth * 0.12, dy = b.top + b.height / 2 - (a.top + a.height / 2);
    g.animate([{ transform: "none", opacity: 1 }, { transform: "translate(" + dx * 0.5 + "px," + (dy * 0.5 - 46) + "px) rotate(-5deg) scale(.7)", opacity: 1, offset: 0.5 }, { transform: "translate(" + dx + "px," + dy + "px) rotate(-2deg) scale(.2)", opacity: 0.2 }], { duration: 520, easing: "cubic-bezier(.4,.1,.3,1)" }).onfinish = () => g.remove();
  }
  new MutationObserver(() => draw()).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  if (window.BroadcastChannel) new BroadcastChannel("foli-sheets").addEventListener("message", PR.debounce(() => L.loadSheets(), 500));
  addEventListener("focus", () => L.loadSheets());
})(window.PR);
