/* 在原本的分頁裡用 FOLI 看 PDF：網址列還是那篇論文自己的網址，旁邊的分頁、書籤、上一頁都照常。
   瀏覽器顯示 PDF 的那一頁其實是一個空的網頁，裡面放它自己的檢視器；這支在畫面出來之前就把檢視器換成 FOLI 的閱讀頁（擴充功能的 /open，會轉到 /read/…）。
   - 「改用瀏覽器原本的檢視器」：記一個記號再重新整理；那時右下角留一顆小的 FOLI，按了換回來。
   - 關掉了自動打開、或這個網站說好不要：什麼都不動，一樣只留那一顆（小按鈕也關掉的話就連那顆都沒有）。
   - 放不進去（網站用沙箱鎖住）：五秒沒有回應，就改在這個分頁打開擴充功能自己的頁面。 */
(function () {
  "use strict";
  if (window !== window.top || document.contentType !== "application/pdf" || window.__foliIn) return;
  window.__foliIn = true;
  const EXT = "chrome-extension://" + chrome.runtime.id, clean = (u) => u.replace(/#.*$/, ""), here = () => clean(location.href), host = location.hostname.replace(/^www\./, "");
  const root = document.documentElement, zh = !/^en/i.test(chrome.i18n.getUILanguage());
  const session = (v) => { try { if (v === undefined) return sessionStorage.getItem("foli-native") || ""; if (v) sessionStorage.setItem("foli-native", v); else sessionStorage.removeItem("foli-native"); } catch (e) { /* 沙箱裡不給用 */ } return ""; };
  let frame = null, alive = false, chip = null;
  root.style.visibility = "hidden";  // 先別畫：不然會閃一下瀏覽器自己的檢視器

  const body = (fn) => { if (document.body) return fn(document.body); const o = new MutationObserver(() => { if (document.body) { o.disconnect(); fn(document.body); } }); o.observe(root, { childList: true, subtree: true }); };
  function take(face) {
    if (frame) return;
    session("");
    if (chip) { chip.remove(); chip = null; }
    body((was) => {
      const bg = (face && face.bg) || (matchMedia("(prefers-color-scheme: dark)").matches ? "#0c0d11" : "#eef0f5");
      // 整個 body 換掉：瀏覽器的檢視器藏在 body 的 shadow root 裡，只清內容它還會在後面繼續下載、排版
      const b = document.createElement("body"); was.replaceWith(b);
      root.style.cssText = "background:" + bg; b.style.cssText = "margin:0;height:100vh;overflow:hidden;background:" + bg;
      frame = document.createElement("iframe");
      frame.src = EXT + "/open?" + location.href;
      frame.allow = "clipboard-read; clipboard-write; fullscreen; microphone";
      frame.style.cssText = "position:fixed;inset:0;width:100%;height:100%;border:0;background:" + bg + ";color-scheme:light dark";  // 跟著電腦的深淺色：裡面那一頁問「電腦是深色嗎」，問到的是這一格的設定
      frame.addEventListener("load", () => frame.focus());
      b.append(frame);
      hold();
      setTimeout(() => { if (!alive) say({ foli: "stuck", url: location.href }); }, 5000);
    });
  }
  /* 別的 PDF 閱讀器（Google 學術的那個也是）會想換掉同一頁：開著自動打開的時候以 FOLI 為準，它放進來的拿掉、把我們的放回去。
     最多搶幾次，不要兩邊一直換；要用它的話，把「PDF 用 FOLI 打開」關掉就好 */
  function hold() {
    let n = 0;
    const o = new MutationObserver(() => {
      const b = document.body; if (!b || !frame) return;
      const others = [...b.children].filter((x) => x !== frame && x.tagName !== "SCRIPT" && x.tagName !== "STYLE");
      if (!others.length && frame.parentNode === b) return;
      if (n++ > 5) return o.disconnect();
      others.forEach((x) => x.remove());
      if (frame.parentNode !== b) { b.style.cssText = "margin:0;height:100vh;overflow:hidden"; b.append(frame); }
      root.style.visibility = "";
    });
    o.observe(document, { childList: true, subtree: true });
    setTimeout(() => o.disconnect(), 15000);
  }
  const say = (m) => { try { return chrome.runtime.sendMessage(m).catch(() => {}); } catch (e) { return Promise.resolve(); } };  // 擴充功能剛更新過：舊的這一份安靜就好
  function native() { session(here()); location.reload(); }
  /* 瀏覽器自己的檢視器上面：右下角一顆小的，按了換成 FOLI */
  function button() {
    body((b) => {
      const box = document.createElement("div"), r = box.attachShadow({ mode: "closed" });
      box.style.cssText = "position:fixed;right:22px;bottom:22px;z-index:2147483647";
      r.innerHTML = '<style>button{all:unset;display:flex;align-items:center;gap:8px;height:38px;padding:0 16px 0 13px;border-radius:20px;cursor:pointer;font:600 13px/1 "Geist",-apple-system,"PingFang TC","Microsoft JhengHei UI",system-ui,sans-serif;color:#06101c;background:linear-gradient(118deg,#7a86ff,#38b4ff 52%,#80f5e4);box-shadow:0 .5px 0 rgba(255,255,255,.6) inset,0 10px 30px -8px rgba(20,80,140,.7);transition:transform .2s cubic-bezier(.2,1.5,.4,1)}button:hover{transform:translateY(-2px) scale(1.03)}svg{width:16px;height:16px;fill:currentColor}</style><button><svg viewBox="0 0 24 24"><path d="M5 3h5.2v18H8a3 3 0 0 1-3-3zM11.8 3H19v3.4a3 3 0 0 1-3 3h-4.200zM11.800 11H17v2.400a3 3 0 0 1-3 3h-2.200z"/></svg>' + (zh ? "以 FOLI 開啟" : "Read in FOLI") + "</button>";  // i18n-ok 放進別人網頁的這一支不帶詞典
      r.querySelector("button").addEventListener("click", () => chrome.storage.local.get("face").then((s) => take(s.face)));
      b.append(box); chip = box;
    });
  }
  const form = Promise.race([say({ foli: "form" }), new Promise((r) => setTimeout(r, 400))]).then((r) => !!(r && r.form));  // 這份是表單送出來的嗎
  chrome.storage.local.get(["auto", "skip", "chips", "once", "face"]).then(async (s) => {
    const once = s.once && s.once.url === here() && Date.now() - s.once.at < 90000 ? s.once.how : "", mine = session() === here();
    if (once) chrome.storage.local.remove("once");
    const go = once === "foli" || (once !== "native" && !mine && s.auto !== false && !(s.skip || []).includes(host));
    if (once === "native") session(here());
    if (go && once !== "foli" && (await form)) {  // 先看得到瀏覽器原本的；照網址抓得到同一份 PDF 才換
      root.style.visibility = "";
      const r = await say({ foli: "try", url: here() });
      if (!r || !r.ok) { if (s.chips !== false) button(); return; }
    }
    if (go) take(s.face); else if (s.chips !== false || mine) button();
    root.style.visibility = "";
  }, () => { root.style.visibility = ""; });

  addEventListener("message", (e) => {
    if (e.origin !== EXT || !frame || e.source !== frame.contentWindow) return;
    const m = e.data || {};
    alive = true;
    if (m.foli === "title" && m.title) document.title = String(m.title).slice(0, 300);
    if (m.foli === "native") native();
    if (m.foli === "reload") location.reload();
    if (m.foli === "go" && /^(https?:|chrome-extension:\/\/)/.test(m.url)) location.href = m.url;
  });
  addEventListener("focus", () => frame && frame.focus());
  try { chrome.runtime.onMessage.addListener((m, from, reply) => { if (m && m.foli === "take") { chrome.storage.local.get("face").then((s) => take(s.face)); reply({ ok: true }); } if (m && m.foli === "native") { native(); reply({ ok: true }); } if (m && m.foli === "inplace") reply({ on: !!frame }); }); } catch (e) { /* 舊的那一份 */ }
})();
