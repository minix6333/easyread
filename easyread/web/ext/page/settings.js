/* 設定 →「瀏覽器」（在擴充功能裡看到的那一頁；程式裡的是 js/common/settings-web.js）：
   連線、什麼時候用 FOLI 開、哪些網站不要、外部 AI 欄裡加過的網站、佔了多少空間。改了馬上算數，不用按儲存。
   同時把只有文章模式才用得到的快捷鍵、功能從清單裡拿掉（這裡沒有文章模式）。 */
(function (PR) {
  "use strict";
  const t = PR.t, esc = PR.esc, ic = (n) => PR.icon(n, "sm"), state = () => PR.settingsState;
  const ARTICLE = new Set(["mode", "fontUp", "fontDown", "fontReset", "pages", "layout", "gist", "edit", "redo", "page", "circle"]);
  const ONPDF = { next: t("下一頁"), prev: t("上一頁"), note: t("本頁筆記"), question: t("詢問 AI"), copy: t("圈選"), en: t("相關段落") };  // 這幾個在 PDF 上做的是別的事（keys.js 的 runAction）
  PR.KEY_ACTIONS = PR.KEY_ACTIONS.filter(([id]) => !ARTICLE.has(id)).map((x) => (ONPDF[x[0]] ? [x[0], ONPDF[x[0]], x[2], t("工具")] : x));
  PR.FEATURES = PR.FEATURES.filter(([id]) => id === "chat");
  delete PR.settingsTabs.reading;  // 字級、版心那些只管文章；面板裡（Aa）留著頁面筆記、深淺色、夜間頁面
  const api = (act, b) => fetch("/api/ext/" + act, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b || {}) }).then((r) => r.json());
  const redraw = () => { if (state().tab === "web" && PR.$("#settingsDlg").classList.contains("open")) PR.settingsRender(); };
  const host = (s) => { try { return new URL(/^https?:/.test(s) ? s : "https://" + s).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  const mb = (n) => (n > 1e9 ? (n / 1e9).toFixed(1) + " GB" : Math.round(n / 1e6) + " MB");
  let d = null, at = 0;
  async function load() {
    at = Date.now();
    const [s, h, r, e] = await Promise.all([api("settings"), api("hello"), api("recent"), navigator.storage && navigator.storage.estimate ? navigator.storage.estimate() : {}]);
    d = { s, h, n: (r.items || []).length, notes: (r.items || []).reduce((a, x) => a + (x.notes || 0), 0), used: e.usage || 0 };
    redraw();
  }
  const sw = (k, title, sub, on) => '<label class="switch-row"><span><b>' + title + "</b><small>" + sub + '</small></span><input type="checkbox" class="switch" data-xs="' + k + '"' + (on ? " checked" : "") + "></label>";
  const chips = (list, k) => (list.length ? '<div class="xs-l">' + list.map((h) => '<span class="xs-c">' + esc(h) + '<button type="button" data-xrm="' + k + '" data-h="' + esc(h) + '" title="' + t("移除") + '">' + ic("x") + "</button></span>").join("") + "</div>" : "");
  PR.settingsTabs.web = {
    render() {
      if (!d) { load(); return '<div class="wx"></div>'; }
      if (Date.now() - at > 3000) load();  // 每次打開都重新看一次（先畫上次的，不閃）
      const on = d.h.on, a = d.h.app || {};
      return '<div class="wx"><div class="wx-s' + (on ? " on" : "") + '"><i></i><b>' + (on ? t("已連線到 FOLI") : t("FOLI 未執行")) + "</b><span>" + (on ? t("版本 {v}，文獻庫裡 {n} 份", { v: esc(a.version || ""), n: a.docs || 0 }) : t("使用 AI 與加入文獻庫需開啟 FOLI。")) + "</span>" +
        (on ? "" : '<div class="wx-a"><button type="button" class="btn sm accent" data-xo="launch">' + t("打開 FOLI") + "</button></div>") + "</div>" +
        '<div class="switch-list xs-g">' + sw("auto", t("PDF 用 FOLI 打開"), t("點選 PDF 連結時以 FOLI 開啟。"), d.s.auto) + sw("chips", t("連結旁的按鈕"), t("在 PDF 與 arXiv 連結旁顯示按鈕。"), d.s.chips) + "</div>" +
        '<h4 class="set-h">' + t("排除的網站") + '</h4><form class="xs-f" data-xf="skip"><input class="input" placeholder="example.com" spellcheck="false"><button class="btn sm">' + ic("plus") + t("加入") + "</button></form>" + chips(d.s.skip || [], "skip") +
        ((d.s.embed || []).length ? '<h4 class="set-h">' + t("外部 AI 網站") + "</h4>" + chips(d.s.embed, "embed") : "") +
        '<h4 class="set-h">' + t("儲存於此瀏覽器") + '</h4><div class="xs-u"><span><b>' + d.n + "</b>" + t("份論文") + "</span><span><b>" + d.notes + "</b>" + t("則筆記") + "</span><span><b>" + mb(d.used) + '</b></span><i></i><button type="button" class="btn sm" data-xo="clean">' + t("清除 PDF 檔") + "</button></div>" +
        '<p class="hint">' + t("清除後會在開啟時重新下載，筆記不受影響。") + "</p></div>";
    },
    click(e) {
      const rm = e.target.closest("[data-xrm]"), o = e.target.closest("[data-xo]");
      if (rm) { const k = rm.dataset.xrm; api("settings", { set: { [k]: (d.s[k] || []).filter((h) => h !== rm.dataset.h) } }).then((s) => { d.s = s; redraw(); }); return false; }
      if (o && o.dataset.xo === "launch") { PR.xt.launch(); setTimeout(load, 4000); return false; }
      if (o && o.dataset.xo === "clean") { o.disabled = true; api("clean").then((r) => { PR.toast(t("已清除 {n} 個 PDF 檔", { n: r.n || 0 })); load(); }); return false; }
      return false;
    },
    change(e) { const k = e.target.dataset && e.target.dataset.xs; if (k) api("settings", { set: { [k]: e.target.checked } }).then((s) => { d.s = s; }); return false; },
  };
  document.addEventListener("submit", (e) => {
    const f = e.target.closest && e.target.closest("[data-xf=skip]"); if (!f) return;
    e.preventDefault(); e.stopPropagation();
    const h = host(f.querySelector("input").value.trim()); if (!h) return PR.toast(t("網址格式不正確"));
    api("skip", { host: h, on: true }).then((s) => { d.s = s; redraw(); });
  }, true);
})(window.PR);
