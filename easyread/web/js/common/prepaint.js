/* 每一頁最先跑的一小段（放在 <head> 裡、樣式之後）：把外觀掛上 <html>，第一次畫出來就是對的顏色，不會先閃一下別的。
   只讀 localStorage；之後真正的套用在 common/util.js（PR.applyLook）。四頁共用這一支——以前是同一段複製四份，改一處要改四處。 */
(function (d) {
  try {
    var p = JSON.parse(localStorage.getItem("easyread-prefs") || localStorage.getItem("coread-prefs") || "{}"), s = d.dataset, hr = new Date().getHours(), dark = p.theme === "dark" || (p.theme === "clock" ? hr >= 19 || hr < 7 : p.theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
    s.theme = dark ? "dark" : "light";
    var skin = p.lookV ? p.skin : p.skin || "flux-metal", accent = p.lookV || p.skin ? p.accent : "";  // 還沒換過 3.0 外觀的：預設是液態鉻（util.js 的 PR.adoptLook）
    if (p.pair) { var side = dark ? p.skinD : p.skinL; if (side != null) skin = side; }
    if (accent && accent !== "violet") s.accent = accent;
    if (p.surface && p.surface !== "glass") s.surface = p.surface;
    if (p.corner && p.corner !== "squircle") s.corner = p.corner;
    if (p.tex && p.tex !== "none") s.tex = p.tex;
    if (p.tune && (p.tune.h || (p.tune.s != null && p.tune.s !== 100))) { s.tune = "1"; d.style.setProperty("--acc-h", p.tune.h || 0); d.style.setProperty("--acc-s", Math.max(.35, Math.min(1.3, (p.tune.s == null ? 100 : p.tune.s) / 100))); }
    d.style.setProperty("--clear", p.clear != null ? p.clear : 75);  // 這三個一定要先寫好：等頁面畫出來 util.js、glass.js 再寫的話，整頁的樣式要全部重算一次
    if (p.paper && p.paper !== "white") s.paper = p.paper;
    d.style.setProperty("--tint", p.tint || 0);
    d.style.setProperty("--hl-k", (p.hl || 100) / 100);
    if (p.uifont && p.uifont !== "tech") s.type = p.uifont;
    if (skin && !/^flux-/.test(skin)) skin = "flux-metal";  // 拿掉的舊主題
    if (skin) s.skin = skin;
    var b = p.backdrop || "auto";
    if ((b === "image" && location.protocol === "file:") || (b !== "image" && b !== "none")) b = "auto";
    if (b !== "none") {
      s.backdrop = b;
      if (b === "auto" && /^flux-/.test(skin || "")) s.flux = skin.slice(5);
      if (b === "image") {
        var u = "?v=" + (p.backdropV || 0);
        d.style.setProperty("--bd", 'url("/backdrop.jpg' + u + '") center / cover no-repeat');
        d.style.setProperty("--bd-s", 'url("/backdrop-s.jpg' + u + '") center / cover no-repeat');
      }
    }
  } catch (e) { /* 讀不到偏好：用樣式表的預設 */ }
  if (/Electron/i.test(navigator.userAgent) && /Mac/i.test(navigator.userAgent)) d.classList.add("desktop");
  try { if (window.parent !== window) d.classList.add("framed"); } catch (e) { /* 別的網站框的 */ }
  if (/[?&]chat=1(&|$)/.test(location.search)) d.classList.add("chat-only");    // 問 AI 的獨立視窗
  if (/[?&]notes=1(&|$)/.test(location.search)) d.classList.add("notes-only");  // 筆記的獨立視窗
})(document.documentElement);
