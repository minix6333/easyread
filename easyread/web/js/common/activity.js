/* 閱讀時間：這一頁在畫面上、最近一分鐘有動（滑、捲、打字、放映翻頁），就每分鐘報一次給伺服器（activity.py），主頁的「今天」「統計」用。
   外殼裡沒露出來的分頁不算；電腦睡著、離開座位不算。筆記頁順便報今天多寫了幾個字（note/write.js 叫 PR.addWords）。 */
(function (PR) {
  "use strict";
  const IDLE = 60000;
  let sec = 0, words = 0, last = Date.now(), act = Date.now();
  const doc = () => PR.pid || (PR.note && PR.note.id ? "n:" + PR.note.id : "");
  const day = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const shown = () => { if (document.visibilityState !== "visible") return false; try { const f = window.frameElement; return !f || !f.checkVisibility || f.checkVisibility({ visibilityProperty: true, opacityProperty: true }); } catch (e) { return true; } };
  for (const ev of ["pointermove", "pointerdown", "keydown", "wheel", "scroll", "touchmove"]) addEventListener(ev, () => { act = Date.now(); }, { passive: true, capture: true });
  setInterval(() => { const now = Date.now(), d = now - last; last = now; if (d < 15000 && now - act < IDLE && shown()) sec += d / 1000; if (sec >= 60) send(); }, 5000);
  function send(leaving) {
    if (!PR.token || !doc() || (sec < (leaving ? 10 : 30) && !words)) return;
    const body = JSON.stringify({ doc: doc(), sec: Math.round(sec), words, day: day() });
    sec = 0; words = 0;
    fetch("/api/activity", { method: "POST", keepalive: !!leaving, headers: { "Content-Type": "application/json", "X-Token": PR.token }, body }).catch(() => {});
  }
  PR.addWords = (n) => { if (n > 0) words += n; };
  addEventListener("pagehide", () => send(true));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") send(true); last = Date.now(); });
})(window.PR);
