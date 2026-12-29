/* 在網頁上：滑過論文的連結，旁邊冒出一顆小膠囊——「讀」馬上用 FOLI 打開、「＋」不離開這一頁就加進文獻庫；
   停在連結上的時候就先在背景抓那份 PDF，點下去已經好了。論文的介紹頁（arXiv、OpenReview、ACL……）右下角有一顆 FOLI。
   列論文的頁面，已經在文獻庫、看過的，連結後面有一個小點。
   放在自己的 shadow root 裡，不動網站的樣式；沒滑到論文連結時什麼都不做。sites.js 由打包器接在前面（isPdfUrl、arxivId……）。 */
(function () {
  "use strict";
  if (window !== window.top || document.contentType === "application/pdf" || !document.body) return;
  const say = (m) => { try { return chrome.runtime.sendMessage(m).catch(() => ({})); } catch (e) { return Promise.resolve({}); } };  // 擴充功能剛更新過：舊的這一份就安靜
  const zh = !/^en/i.test(chrome.i18n.getUILanguage()), T = (a, b) => (zh ? a : b);
  const paper = (u) => isPdfUrl(u) || (arxivId(u) && /\/(abs|pdf|html)\//.test(u)) || /openreview\.net\/forum\?/.test(u);
  let on = { chips: true };
  say({ foli: "settings" }).then((s) => { if (s && s.chips !== undefined) on = s; if (on.chips) begin(); });
  try { chrome.storage.onChanged.addListener((c) => { if (c.chips) { on.chips = c.chips.newValue !== false; if (on.chips) begin(); else end(); } }); } catch (e) { /* 舊的那一份 */ }

  const MARK = '<svg viewBox="0 0 24 24" class="m"><path d="M5 3h5.2v18H8a3 3 0 0 1-3-3zM11.800 3H19v3.400a3 3 0 0 1-3 3h-4.200zM11.800 11H17v2.400a3 3 0 0 1-3 3h-2.200z"/></svg>';
  const I = { read: '<path d="M4 5.500A2.500 2.500 0 0 1 6.500 3H11v17H6.500A2.500 2.500 0 0 0 4 21.500zM20 5.500A2.500 2.500 0 0 0 17.500 3H13v17h4.500a2.500 2.500 0 0 1 2.500 1.500z"/>', plus: '<path d="M12 5v14M5 12h14"/>', ok: '<path d="M5 12.500l4.500 4.500L19 7.500"/>', wait: '<path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8.500"/>', x: '<path d="M7 7l10 10M17 7L7 17"/>' };
  const ic = (n) => '<svg viewBox="0 0 24 24" class="i">' + I[n] + "</svg>";
  const CSS = `:host{all:initial}*{box-sizing:border-box}
.c{position:fixed;z-index:2147483646;display:flex;align-items:center;gap:1px;height:32px;padding:3px;border-radius:17px;font:600 12.5px/1 "Geist",-apple-system,"PingFang TC","Microsoft JhengHei UI",system-ui,sans-serif;color:#f4f5fa;background:linear-gradient(180deg,rgba(40,42,54,.9),rgba(18,19,26,.94));box-shadow:inset 0 .5px 0 rgba(255,255,255,.28),0 0 0 .5px rgba(255,255,255,.1),0 10px 30px -8px rgba(0,0,0,.6);-webkit-backdrop-filter:blur(18px) saturate(1.6);backdrop-filter:blur(18px) saturate(1.6);opacity:0;scale:.86;translate:0 4px;transform-origin:0 100%;transition:opacity .14s,scale .26s cubic-bezier(.3,1.5,.5,1),translate .26s cubic-bezier(.3,1.5,.5,1);pointer-events:none}
.c.on{opacity:1;scale:1;translate:0 0;pointer-events:auto}
button{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:13px;cursor:pointer;color:inherit;white-space:nowrap;transition:background .15s,color .15s}
button:hover{background:rgba(255,255,255,.13)}button:active{scale:.96}
.r{background:linear-gradient(120deg,#8f8bff,#5e7bff 55%,#37b6ff);color:#fff;box-shadow:inset 0 .5px 0 rgba(255,255,255,.5)}.r:hover{background:linear-gradient(120deg,#a39fff,#7590ff 55%,#54c4ff)}
.m{width:13px;height:13px;fill:currentColor}.i{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.a{padding:0 8px}.a.ok{color:#58d69a}.a.no{color:#ff8f8f}
.a.go .i{animation:s .8s linear infinite}@keyframes s{to{rotate:1turn}}
.p{position:fixed;right:20px;bottom:20px;z-index:2147483645;display:flex;align-items:center;gap:2px;height:46px;padding:5px;border-radius:24px;font:600 13.5px/1 "Geist",-apple-system,"PingFang TC","Microsoft JhengHei UI",system-ui,sans-serif;color:#f4f5fa;background:linear-gradient(180deg,rgba(40,42,54,.9),rgba(18,19,26,.95));box-shadow:inset 0 .5px 0 rgba(255,255,255,.3),0 0 0 .5px rgba(255,255,255,.1),0 16px 44px -10px rgba(0,0,0,.55);-webkit-backdrop-filter:blur(20px) saturate(1.6);backdrop-filter:blur(20px) saturate(1.6);animation:in .5s cubic-bezier(.3,1.4,.5,1) both}
@keyframes in{from{opacity:0;translate:0 16px;scale:.9}}
.p button{height:36px;padding:0 14px;border-radius:18px;gap:8px}.p .m{width:16px;height:16px}.p .i{width:17px;height:17px}.p .a{padding:0 11px}.p .x{padding:0 8px;opacity:0;width:0;overflow:hidden;padding:0;transition:opacity .2s,width .2s}.p:hover .x{opacity:.6;width:30px;padding:0 7px}
@media (prefers-reduced-motion:reduce){.c,.p{transition:opacity .1s;animation:none}}`;
  let host = null, root = null, chip = null, now = null, showT = 0, hideT = 0;
  function mount() {
    if (host) return;
    host = document.createElement("foli-chip");
    root = host.attachShadow({ mode: "closed" });
    root.innerHTML = "<style>" + CSS + "</style>";
    document.documentElement.append(host);
    chip = document.createElement("div");
    chip.className = "c";
    root.append(chip);
    chip.addEventListener("pointerenter", () => clearTimeout(hideT));
    chip.addEventListener("pointerleave", () => hide(260));
    chip.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && now) act(b, now.url, now.meta); });
  }
  const addBtn = (st) => '<button class="a' + (st && st.where === "library" ? " ok" : "") + '" data-a="add" title="' + (st && st.where === "library" ? T("已經在文獻庫", "In your library") : st && st.where === "pending" ? T("等 FOLI 打開就加入", "Will be added when FOLI opens") : T("加進 FOLI 文獻庫", "Add to FOLI library")) + '">' + ic(st && st.where === "library" ? "ok" : st && st.where === "pending" ? "wait" : "plus") + "</button>";
  async function act(b, url, meta) {
    if (b.dataset.a === "read") { say({ foli: "open", url, meta }); return hide(0); }
    if (b.dataset.a !== "add" || b.classList.contains("go") || b.classList.contains("ok")) return;
    b.className = "a go"; b.innerHTML = ic("wait");
    const r = await say({ foli: "add", url, meta });
    if (r && !r.error && (r.where === "library" || r.pending)) { b.className = "a" + (r.pending ? "" : " ok"); b.innerHTML = ic(r.pending ? "wait" : "ok"); b.title = r.pending ? T("記著了：FOLI 打開就加入", "Saved: added when FOLI opens") : T("加進文獻庫了", "Added"); cache.delete(url); paintDots(); }
    else { b.className = "a no"; b.innerHTML = ic("x"); b.title = (r && r.error) || ""; setTimeout(() => { b.className = "a"; b.innerHTML = ic("plus"); }, 2200); }
  }
  const cache = new Map();
  async function known(urls) {
    const ask = urls.filter((u) => !cache.has(u));
    if (ask.length) { const r = await say({ foli: "known", urls: ask }); for (const u of ask) cache.set(u, (r && r[u]) || null); setTimeout(() => ask.forEach((u) => cache.delete(u)), 90000); }
    return Object.fromEntries(urls.map((u) => [u, cache.get(u)]));
  }
  async function show(a) {
    const url = a.href;
    mount();
    const st = (await known([url]))[url];
    if (!a.isConnected || !a.matches(":hover")) return;
    now = { a, url, meta: null };
    chip.innerHTML = '<button class="r" data-a="read">' + MARK + (st && st.where === "seen" && st.ratio > 0.02 ? T("接著讀", "Continue") : T("讀", "Read")) + "</button>" + addBtn(st);
    const rs = [...a.getClientRects()], r = rs[rs.length - 1] || a.getBoundingClientRect(), w = chip.offsetWidth || 100;
    chip.style.left = Math.max(6, Math.min(innerWidth - w - 8, r.right - 10)) + "px";
    chip.style.top = (r.top > 44 ? r.top - 34 : r.bottom + 4) + "px";
    chip.classList.add("on");
  }
  function hide(ms) { clearTimeout(hideT); hideT = setTimeout(() => { if (chip) chip.classList.remove("on"); now = null; }, ms); }
  const over = (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || !paper(a.href)) return;
    clearTimeout(showT); clearTimeout(hideT);
    if (now && now.a === a) return;
    const url = a.href;
    showT = setTimeout(() => { say({ foli: "prefetch", url }); show(a); }, 170);
    a.addEventListener("pointerleave", () => { clearTimeout(showT); hide(320); }, { once: true });
  };

  /* 論文的介紹頁：右下角一顆 */
  function here() {
    const metas = document.querySelectorAll('meta[name^="citation_"]');
    if (metas.length < 2 && !arxivId(location.href)) return null;
    const m = parseMeta([...metas].map((x) => x.outerHTML).join(""), location.href), url = arxivId(location.href) || /openreview\.net\/forum/.test(location.href) ? pdfUrl(location.href) : m.pdf;
    return url && url !== location.href ? { url, meta: m } : null;
  }
  let big = null;
  async function page() {
    const h = here();
    if (!h || big || (sessionStorage.getItem("foli-off") || "") === location.pathname) return;
    mount();
    say({ foli: "hint", url: h.url, meta: h.meta });
    const st = (await known([h.url]))[h.url];
    big = document.createElement("div");
    big.className = "p";
    big.innerHTML = '<button class="r" data-a="read">' + MARK + (st && st.ratio > 0.02 ? T("接著讀", "Continue reading") : T("用 FOLI 讀", "Read in FOLI")) + "</button>" + addBtn(st) + '<button class="x" data-a="x" title="' + T("收起來", "Hide") + '">' + ic("x") + "</button>";
    big.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.a === "x") { sessionStorage.setItem("foli-off", location.pathname); big.remove(); big = null; return; } act(b, h.url, h.meta); });
    big.addEventListener("pointerenter", () => say({ foli: "prefetch", url: h.url, meta: h.meta }), { once: true });
    root.append(big);
  }

  /* 列論文的頁面：在文獻庫裡的、看過的，連結後面一個小點 */
  const LISTS = /(^|\.)(arxiv\.org|semanticscholar\.org|openreview\.net|huggingface\.co|aclanthology\.org|paperswithcode\.com|openaccess\.thecvf\.com|proceedings\.mlr\.press|alphaxiv\.org)$|(^|\.)scholar\.google\./;
  let dotT = 0, watch = null;
  async function paintDots() {
    if (!LISTS.test(location.hostname) || !on.chips) return;
    const links = [...document.querySelectorAll("a[href]")].filter((a) => paper(a.href) && !a.querySelector("img")).slice(0, 200), got = await known([...new Set(links.map((a) => a.href))]);
    const done = new Set();
    for (const a of links) {
      const st = got[a.href], id = arxivId(a.href).replace(/v\d+$/, "") || a.href;
      if (!st || done.has(id)) continue;
      done.add(id);
      if (a.nextElementSibling && a.nextElementSibling.matches("foli-dot")) a.nextElementSibling.remove();
      const d = document.createElement("foli-dot");
      d.title = st.where === "library" ? T("在 FOLI 文獻庫", "In your FOLI library") : T("在 FOLI 看過", "Seen in FOLI") + (st.notes ? T(`，${st.notes} 則筆記`, `, ${st.notes} notes`) : "");
      d.style.cssText = "display:inline-block;width:8px;height:8px;margin:0 0 1px 6px;border-radius:50%;vertical-align:middle;" + (st.where === "library" ? "background:linear-gradient(135deg,#9a8cff,#3fb8ff);box-shadow:0 0 6px rgba(110,130,255,.7)" : "background:transparent;box-shadow:inset 0 0 0 2px #8b90ff");
      a.after(d);
    }
  }
  function begin() {
    document.addEventListener("pointerover", over, { passive: true });
    page(); paintDots();
    if (!watch && LISTS.test(location.hostname)) { watch = new MutationObserver((ms) => { if (!ms.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && !n.matches("foli-dot, foli-chip")))) return; clearTimeout(dotT); dotT = setTimeout(() => { page(); paintDots(); }, 800); }); watch.observe(document.body, { childList: true, subtree: true }); }
  }
  function end() {
    document.removeEventListener("pointerover", over);
    if (big) { big.remove(); big = null; }
    hide(0);
    document.querySelectorAll("foli-dot").forEach((d) => d.remove());
    if (watch) { watch.disconnect(); watch = null; }
  }
})();
