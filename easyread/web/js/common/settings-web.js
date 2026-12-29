/* 設定 →「瀏覽器」：把 FOLI 裝進 Chrome、Edge。擴充功能跟著程式走（webext.py 把它放到這台的一個資料夾），
   瀏覽器從那個資料夾載入；程式更新時資料夾裡的也換新，擴充功能自己會重新載入。
   三步：準備好資料夾 → 打開瀏覽器的擴充功能頁、開「開發人員模式」→ 按「載入未封裝項目」選那個資料夾。裝好它會自己來連，這一頁馬上知道。
   擴充功能頁的網址瀏覽器只准自己打（從外面打開會被擋），所以按下去是：網址放進剪貼簿、瀏覽器開一個新視窗，貼上就到。 */
(function (PR) {
  "use strict";
  const state = () => PR.settingsState, t = PR.t, ic = (n) => PR.icon(n, "sm");
  const redraw = () => { if (state().tab === "web" && PR.$("#settingsDlg").classList.contains("open")) PR.settingsRender(); };
  let timer = 0;
  async function load(s, quiet) {
    try { const d = await PR.api("/api/web/status"), was = JSON.stringify(s.webx); s.webx = d; if (!quiet || JSON.stringify(d) !== was) redraw(); } catch (e) { s.webx = { error: e.message }; redraw(); }
    clearTimeout(timer);
    timer = setTimeout(() => { if (state().tab === "web" && PR.$("#settingsDlg").classList.contains("open")) load(s, true); }, 2500);  // 裝好的那一刻這裡就亮起來
  }
  /* 每一步旁邊的小圖：瀏覽器上要按的地方長什麼樣 */
  const pic = {
    folder: '<svg viewBox="0 0 132 78"><path class="s" d="M26 24a7 7 0 0 1 7-7h17l8 8h41a7 7 0 0 1 7 7v26a7 7 0 0 1-7 7H33a7 7 0 0 1-7-7z"/><path class="g" d="M60 36h9v18h-4a5 5 0 0 1-5-5zM71 36h11v5a4 4 0 0 1-4 4h-7zM71 47h8v3a4 4 0 0 1-4 4h-4z"/></svg>',
    dev: '<svg viewBox="0 0 132 78"><rect class="s" x="10" y="12" width="112" height="54" rx="9"/><path class="l" d="M10 28h112"/><circle class="l" cx="19" cy="20" r="1.6"/><circle class="l" cx="26" cy="20" r="1.6"/><path class="l" d="M22 41h38M22 51h26"/><rect class="a" x="86" y="36" width="26" height="14" rx="7"/><circle class="k" cx="105" cy="43" r="5"/></svg>',
    load: '<svg viewBox="0 0 132 78"><rect class="s" x="10" y="12" width="112" height="54" rx="9"/><path class="l" d="M10 28h112"/><rect class="a" x="20" y="36" width="48" height="16" rx="6"/><path class="w" d="M29 44h30"/><rect class="s2" x="76" y="36" width="34" height="16" rx="6"/><path class="cur" d="M60 50l3 13 3-5 6-1z"/></svg>',
  };
  PR.settingsTabs.web = {
    render(s) {
      if (!s.webx) load(s); else if (!timer) load(s, true);
      const d = s.webx || {}, on = d.seen && Date.now() / 1000 - d.seen < 86400 * 3, ready = !!d.have, br = /Edg\//.test(navigator.userAgent) ? "Edge" : d.browser || "Chrome";
      const step = (n, done, art, title, sub, acts) => '<li class="' + (done ? "done" : "") + '"><i class="n">' + (done ? ic("check") : n) + '</i><div class="wx-p">' + pic[art] + '</div><div class="wx-t"><b>' + title + "</b><small>" + sub + '</small><div class="wx-a">' + acts + "</div></div></li>";
      return '<div class="wx">' +
        '<div class="wx-s' + (on ? " on" : "") + '"><i></i><b>' + (d.error ? PR.esc(d.error) : on ? t("{b} 已連線", { b: PR.esc(d.browser || "Chrome") }) : t("未安裝")) + "</b><span>" + (on ? t("網頁上的 PDF 會以 FOLI 開啟，加入文獻庫時保留畫線與筆記。") : t("以 FOLI 開啟網頁上的 PDF，支援畫線、筆記、AI 與加入文獻庫。")) + "</span></div>" +
        '<ol class="wx-l">' +
        step(1, ready, "folder", t("準備擴充功能"), ready ? PR.esc(d.path) : t("準備擴充功能資料夾"), ready ? '<button class="btn sm" data-wx="show">' + ic("folder") + t("打開資料夾") + '</button><button class="btn sm" data-wx="copy">' + ic("copy") + t("複製路徑") + "</button>" : '<button class="btn sm accent" data-wx="build">' + t("建立資料夾") + "</button>") +
        step(2, on, "dev", t("打開瀏覽器的「擴充功能」頁"), t("貼到網址列並開啟，再啟用右上角的「開發人員模式」"), '<button class="btn sm" data-wx="chrome">' + ic("browser") + "Chrome</button><button class=\"btn sm\" data-wx=\"edge\">" + ic("browser") + "Edge</button>") +
        step(3, on, "load", t("按「載入未封裝項目」"), t("選擇步驟一的資料夾"), "") + "</ol>" +
        (d.have && d.have !== d.version ? '<p class="wx-n">' + t("已安裝 {a}，可更新至 {b}。", { a: d.have, b: d.version }) + ' <button class="btn sm" data-wx="build">' + t("更新") + "</button></p>" : "") + "</div>";
    },
    click(e, s) {
      const b = e.target.closest("[data-wx]");
      if (!b) return false;
      const k = b.dataset.wx, d = s.webx || {};
      if (k === "copy") { navigator.clipboard.writeText(d.path).then(() => PR.toast(t("已複製路徑"))); return false; }
      if (k === "build") { b.disabled = true; b.innerHTML = '<i class="spin"></i>' + t("準備中"); PR.api("/api/web/build", { method: "POST", body: {} }).then((r) => { s.webx = r; redraw(); PR.toast(t("已就緒")); }, (err) => { PR.toast(PR.esc(err.message)); redraw(); }); return false; }
      const url = k === "edge" ? "edge://extensions" : k === "chrome" ? "chrome://extensions" : "";
      (url ? navigator.clipboard.writeText(url).catch(() => {}) : Promise.resolve()).then(() => PR.api("/api/web/show", { method: "POST", body: { what: k } })).then((r) => {
        if (url) PR.toast(r.ok ? t("已複製 {url}，請貼到網址列", { url }) : t("找不到瀏覽器，已複製 {url}", { url }), null, 9000);
      }, (err) => PR.toast(PR.esc(err.message)));
      return false;
    },
  };
})(window.PR);
