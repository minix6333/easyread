/* 講稿的入口：第一次打開才把那幾支和樣式載進來（平常打開文件不用等它）。PR.openTalk({mode})；網址帶 #talk 也會打開（從文獻庫的選單來的）。 */
(function (PR) {
  "use strict";
  if (!PR.$ || !PR.$(".pv-scroll")) return;
  const JS = ["talk-core", "talk-data", "talk-cam", "talk", "talk-side", "talk-quiz", "talk-drill"];
  let ready = null;
  const load = (src, css) => new Promise((ok, no) => { const e = css ? Object.assign(document.createElement("link"), { rel: "stylesheet", href: src }) : Object.assign(document.createElement("script"), { src, async: false }); e.onload = ok; e.onerror = () => no(new Error(src)); document.head.append(e); });
  const get = () => (ready = ready || Promise.all([load("/web/css/talk.css", true)].concat(JS.map((f) => load("/web/js/reader/" + f + ".js")))).then(() => PR.mathReady && PR.mathReady()).catch((e) => { ready = null; throw e; }));
  PR.canTalk = () => PR.store && PR.store.mode === "server" && !!(PR.canChat && PR.canChat()) && PR.feature("chat");
  PR.openTalk = async function (o) {
    if (!PR.canTalk()) return;
    try { await get(); } catch (e) { return PR.toast(PR.t("無法載入講稿")); }
    [PR.closeSticky, PR.hidePopover, PR.closeMenu, PR.stopSpeak, PR.hideLoupe].forEach((f) => f && f());
    return PR.openTalkPage(o);
  };
  const hash = () => { if (!/^#talk\b/.test(location.hash)) return false; history.replaceState(history.state, "", location.pathname + location.search); return true; };
  let want = hash();
  PR.on("rendered", () => { if (want) { want = false; setTimeout(() => PR.openTalk(), 300); } });
  addEventListener("hashchange", () => { if (hash()) PR.openTalk(); });  // 已經開著的分頁：從文獻庫再點一次
})(window.PR);
