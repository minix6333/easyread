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
  const I = { read: '<path d="M10 22h4c2.83 0 4.24 0 5.12-.88S20 18.82 20 16V8c0-2.83 0-4.24-.88-5.12S16.82 2 14 2h-4c-2.83 0-4.24 0-5.12.88S4 5.18 4 8v8c0 2.83 0 4.24.88 5.12S7.18 22 10 22Z"/><path d="M20 16H7.9c-.93 0-1.4 0-1.78.1a2.9 2.9 0 0 0-2.1 2.06M8 7h8M8 10.5h5M19.92 19H8"/>', plus: '<path d="M4 12h16M12.02 4v16"/>', ok: '<path d="m5 13 4 4L19 7"/>', wait: '<circle cx="12" cy="12" r="10"/><path d="M12 8v4l2.5 2.5"/>', x: '<path d="M19 5 5 19M19 19 5 5"/>' };  // Solar（480 Design，CC BY 4.0）
  const ic = (n) => '<svg viewBox="0 0 24 24" class="i">' + I[n] + "</svg>";
  const CSS = `:host{all:initial}*{box-sizing:border-box}
.c{position:fixed;z-index:2147483646;display:flex;align-items:center;gap:1px;height:32px;padding:3px;border-radius:17px;font:600 12.5px/1 "Geist",-apple-system,"PingFang TC","Microsoft JhengHei UI",system-ui,sans-serif;color:#f4f5fa;background:linear-gradient(180deg,rgba(40,42,54,.9),rgba(18,19,26,.94));box-shadow:inset 0 .5px 0 rgba(255,255,255,.28),0 0 0 .5px rgba(255,255,255,.1),0 10px 30px -8px rgba(0,0,0,.6);-webkit-backdrop-filter:blur(18px) saturate(1.6);backdrop-filter:blur(18px) saturate(1.6);opacity:0;scale:.86;translate:0 4px;transform-origin:0 100%;transition:opacity .14s,scale .26s cubic-bezier(.3,1.5,.5,1),translate .26s cubic-bezier(.3,1.5,.5,1);pointer-events:none}
.c.on{opacity:1;scale:1;translate:0 0;pointer-events:auto}
button{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;height:26px;padding:0 10px;border-radius:13px;cursor:pointer;color:inherit;white-space:nowrap;transition:background .15s,color .15s}
button:hover{background:rgba(255,255,255,.13)}button:active{scale:.96}
.r{background:linear-gradient(118deg,#7a86ff,#38b4ff 52%,#80f5e4);color:#06101c;box-shadow:inset 0 .5px 0 rgba(255,255,255,.5)}.r:hover{background:linear-gradient(118deg,#95a0ff,#5cc4ff 52%,#a0fbee)}
.m{width:13px;height:13px;fill:currentColor}.i{width:15px;height:15px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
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
  const addBtn = (st) => '<button class="a' + (st && st.where === "library" ? " ok" : "") + '" data-a="add" title="' + (st && st.where === "library" ? T("已在文獻庫", "In your library") : st && st.where === "pending" ? T("FOLI 開啟後加入", "Will be added when FOLI opens") : T("加入 FOLI 文獻庫", "Add to FOLI library")) + '">' + ic(st && st.where === "library" ? "ok" : st && st.where === "pending" ? "wait" : "plus") + "</button>";
  async function act(b, url, meta) {
    if (b.dataset.a === "read") { say({ foli: "open", url, meta }); return hide(0); }
    if (b.dataset.a !== "add" || b.classList.contains("go") || b.classList.contains("ok")) return;
    b.className = "a go"; b.innerHTML = ic("wait");
    const r = await say({ foli: "add", url, meta });
    if (r && !r.error && (r.where === "library" || r.pending)) { b.className = "a" + (r.pending ? "" : " ok"); b.innerHTML = ic(r.pending ? "wait" : "ok"); b.title = r.pending ? T("已排入佇列", "Saved: added when FOLI opens") : T("已加入文獻庫", "Added"); cache.delete(url); paintDots(); }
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
    chip.innerHTML = '<button class="r" data-a="read">' + MARK + (st && st.where === "seen" && st.ratio > 0.02 ? T("繼續閱讀", "Continue") : T("開啟", "Read")) + "</button>" + addBtn(st);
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
  let big = null, moved = null, moveT = 0;
  async function page() {
    const h = here();
    if (big && (!h || big._url !== h.url)) { big.remove(); big = null; }  // 不重新載入就換頁的網站：按鈕要跟著換成現在這一篇
    if (!h || big || (sessionStorage.getItem("foli-off") || "") === location.pathname) return;
    mount();
    say({ foli: "hint", url: h.url, meta: h.meta });
    const st = (await known([h.url]))[h.url];
    if (big || !here() || here().url !== h.url) return;  // 查的時候又換頁了
    big = document.createElement("div"); big._url = h.url;
    big.className = "p";
    big.innerHTML = '<button class="r" data-a="read">' + MARK + (st && st.ratio > 0.02 ? T("繼續閱讀", "Continue reading") : T("以 FOLI 開啟", "Read in FOLI")) + "</button>" + addBtn(st) + '<button class="x" data-a="x" title="' + T("收合", "Hide") + '">' + ic("x") + "</button>";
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
      d.title = st.where === "library" ? T("已在 FOLI 文獻庫", "In your FOLI library") : T("曾以 FOLI 開啟", "Seen in FOLI") + (st.notes ? T(`，${st.notes} 則筆記`, `, ${st.notes} notes`) : "");
      d.style.cssText = "display:inline-block;width:8px;height:8px;margin:0 0 1px 6px;border-radius:50%;vertical-align:middle;" + (st.where === "library" ? "background:linear-gradient(135deg,#9a8cff,#3fb8ff);box-shadow:0 0 6px rgba(110,130,255,.7)" : "background:transparent;box-shadow:inset 0 0 0 2px #8b90ff");
      a.after(d);
    }
  }
  function begin() {
    document.addEventListener("pointerover", over, { passive: true });
    page(); paintDots();
    if (window.navigation && !moved) { moved = () => { clearTimeout(moveT); moveT = setTimeout(page, 900); }; navigation.addEventListener("currententrychange", moved); }  // 等新的內容和標題寫好
    if (!watch && LISTS.test(location.hostname)) { watch = new MutationObserver((ms) => { if (!ms.some((m) => [...m.addedNodes].some((n) => n.nodeType === 1 && !n.matches("foli-dot, foli-chip")))) return; clearTimeout(dotT); dotT = setTimeout(() => { page(); paintDots(); }, 800); }); watch.observe(document.body, { childList: true, subtree: true }); }
  }
  function end() {
    document.removeEventListener("pointerover", over);
    if (moved) { navigation.removeEventListener("currententrychange", moved); moved = null; }
    if (big) { big.remove(); big = null; }
    hide(0);
    document.querySelectorAll("foli-dot").forEach((d) => d.remove());
    if (watch) { watch.disconnect(); watch = null; }
  }
})();
