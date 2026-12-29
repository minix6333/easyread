/* 外部 AI 答完了會說一聲；同時問好幾個時，答案並排在一起看。
   - 問完就切去看文件、或切到別的 AI：它答完時那顆圖示亮起來、右下角說一聲，點了就過去。正看著它的時候不吵。
   - 同時問：送出去之後打開一整面，一家一欄，邊寫邊看得到；頁碼點得回文件、一欄一欄存成筆記，
     或請 FOLI 自己的 AI 把幾份綜合成一份（哪裡一致、哪裡不同、誰說得對）。畫面在閱讀頁裡（reader/compare-ai.js），公式和表格才畫得出來。
   怎麼知道答完了：最後一則回答的字數四次沒再變（dock-guest.js 的 tail）；不看各家的按鈕長什麼樣，網站改版也不會壞。
   PR.answerDone 是純函式（tests/test_dock_ask.cjs）。 */
(function (root) {
  "use strict";
  const PR = (root.PR = root.PR || {});
  /* w：{base: {count, len}, seen: [最近幾次的 {count, len}]}；是新的一則、夠長、而且最後 4 次都沒變 → 答完了 */
  PR.answerDone = function (w) {
    const s = w.seen, now = s[s.length - 1];
    if (!now || s.length < 4 || now.len < 12) return false;
    if (now.count === w.base.count && now.len === w.base.len) return false;
    return s.slice(-4).every((x) => x.count === now.count && x.len === now.len);
  };
  if (typeof document === "undefined" || !document.body || !PR.dockAI || !PR.dock) return;
  const run = (v, code) => v.executeJavaScript(code).catch(() => null);
  const TAIL = "window.__foliGuest && window.__foliGuest.tail ? window.__foliGuest.tail() : null";
  const watching = new Map();  // app id → {app, v, base, seen, t0, cmp}
  let timer = 0;
  async function asked(v, app, cmp) {
    if (!v || !app || v._float) return;
    const old = watching.get(app.id), base = (await run(v, TAIL)) || { count: 0, len: 0 };
    watching.set(app.id, { app, v, base: old && old.cmp && !cmp ? old.base : base, seen: [], t0: Date.now(), cmp: cmp || (old && old.cmp) || null });
    unmark(app.id);
    if (!timer) timer = setInterval(tick, 900);
  }
  const looking = (id) => { const c = PR.dock.current(); return document.hasFocus() && !!c && c.id === id; };
  const icon = (id) => document.querySelector('#dock .dock-app[data-app="' + id + '"]');
  function unmark(id) { const e = icon(id); if (e) e.classList.remove("done", "writing"); const b = document.querySelector('#tabs [data-act="dock"]'); if (b && !document.querySelector("#dock .dock-app.done")) b.classList.remove("done"); }
  async function tick() {
    for (const [id, w] of watching) {
      if (!w.v.isConnected || Date.now() - w.t0 > 8 * 60000) { finish(id, w, true); continue; }
      const s = await run(w.v, TAIL);
      if (!s) continue;
      w.seen.push(s); if (w.seen.length > 6) w.seen.shift();
      const e = icon(id);
      if (e) e.classList.add("writing");
      if (w.cmp) { const a = await run(w.v, "window.__foliGuest && window.__foliGuest.lastAnswer()"); if (a && a.md && !(s.count === w.base.count && s.len === w.base.len)) w.cmp.set(id, { md: a.md, state: "writing" }); }
      if (PR.answerDone(w)) finish(id, w);
    }
    if (!watching.size) { clearInterval(timer); timer = 0; }
  }
  function finish(id, w, silent) {
    watching.delete(id);
    const e = icon(id);
    if (e) e.classList.remove("writing");
    if (w.cmp) w.cmp.set(id, { state: silent ? "gone" : "done" });
    if (silent || looking(id) || (w.cmp && w.cmp.open())) return;
    if (e) e.classList.add("done");
    const b = document.querySelector('#tabs [data-act="dock"]');
    if (b && !PR.dock.isOpen()) b.classList.add("done");
    if (!w.cmp) PR.toast(PR.t("{name} 已完成回答", { name: PR.esc(w.app.name) }), { label: PR.t("前往"), fn: () => PR.dock.select(id) }, 6000);
  }
  PR.on("dock-changed", () => { const c = PR.dock.current(); if (c) setTimeout(() => unmark(c.id), 60); });

  /* 並排看：在正在讀的那一格裡打開；回傳 {set, open}（沒有文件開著就回 null） */
  function compare(apps, q) {
    const d = PR.dockAI.doc();
    if (!d || !d.P.openAnswers) return null;
    d.P.openAnswers({ q, page: d.page, items: apps.map((a) => ({ id: a.id, name: a.name, icon: PR.dock.icon(a) })), go: (id) => PR.dock.select(id) });
    return { set: (id, x) => d.P.setAnswer && d.P.setAnswer(id, x), open: () => !!(d.P.answersOpen && d.P.answersOpen()) };
  }
  PR.dockWatch = { asked, compare };
})(typeof window !== "undefined" ? window : globalThis);
