/* 好幾個 AI 的回答並排看（外殼的 dock-watch.js 把右邊各家的回答一直送過來）：一家一欄，寫到哪看到哪。
   頁碼點得回這份文件；每一欄可以存成筆記、複製、打開原本的網頁；上面可以把幾份請 FOLI 的 AI 綜合成一份。 */
(function (PR) {
  "use strict";
  if (!PR.$ || !PR.$("#chatpanel")) return;
  let box = null, data = null;
  PR.answersOpen = () => !!box;
  PR.openAnswers = function (o) {
    if (box) close();
    data = { q: o.q, page: o.page, go: o.go, items: o.items.map((x) => Object.assign({ md: "", state: "wait" }, x)) };
    box = PR.el("div", { class: "ans", role: "dialog", "aria-label": PR.t("回答比較") }, '<div class="an-hd"><p>' + PR.esc(o.q) + '</p><button class="btn accent" data-an="merge" disabled>' + PR.icon("sparkle", "sm") + PR.t("彙整回答") + '</button><button class="btn icon" data-an="notes" title="' + PR.esc(PR.t("全部儲存為筆記")) + '">' + PR.icon("notes", "sm") + '</button><button class="btn icon" data-an="close" title="' + PR.esc(PR.t("關閉（Esc）")) + '">' + PR.icon("x", "sm") + '</button></div><div class="an-cols">' +
      data.items.map((x) => '<section data-id="' + PR.esc(x.id) + '"><header><span class="ai">' + x.icon + "</span><b>" + PR.esc(x.name) + '</b><span class="st"></span><button data-an="note" title="' + PR.esc(PR.t("儲存為筆記")) + '">' + PR.icon("notepen", "sm") + '</button><button data-an="copy" title="' + PR.esc(PR.t("複製")) + '">' + PR.icon("copy", "sm") + '</button><button data-an="open" title="' + PR.esc(PR.t("打開它的網頁")) + '">' + PR.icon("linkout", "sm") + '</button></header><div class="an-b"></div></section>').join("") + "</div>");
    document.body.append(box);
    data.items.forEach(paint);
    requestAnimationFrame(() => box && box.classList.add("open"));
  };
  PR.setAnswer = function (id, x) { const it = data && data.items.find((i) => i.id === id); if (!it) return; const was = it.md + it.state; Object.assign(it, x); if (it.md + it.state !== was) paint(it); };
  function paint(it) {
    const s = box && box.querySelector('section[data-id="' + it.id + '"]');
    if (!s) return;
    const b = s.querySelector(".an-b"), low = b.scrollHeight - b.scrollTop - b.clientHeight < 80;
    b.innerHTML = it.md ? PR.mdBlocks(it.md, it.state === "done" ? null : { live: true }) : '<p class="thinking"><i class="orb busy"></i></p>';
    s.querySelector(".st").className = "st " + it.state;
    if (low && it.state !== "done") b.scrollTop = b.scrollHeight;
    box.querySelector('[data-an="merge"]').disabled = data.items.filter((x) => x.md && x.state === "done").length < 2 || !(PR.canChat && PR.canChat());
  }
  function close() { if (!box) return; const b = box; box = null; b.classList.remove("open"); setTimeout(() => b.remove(), 240); }
  const all = () => data.items.filter((x) => x.md).map((x) => "## " + x.name + "\n\n" + x.md.replace(/^(#{1,4}) /gm, "##$1 ")).join("\n\n");
  document.addEventListener("click", async (e) => {
    const b = box && e.target.closest && e.target.closest("[data-an]");
    if (!b) return;
    e.stopPropagation();
    const k = b.dataset.an, sec = b.closest("section"), it = sec && data.items.find((x) => x.id === sec.dataset.id);
    if (k === "close") return close();
    if (k === "open") { close(); return data.go && data.go(it.id); }
    if (k === "copy" && it.md) return navigator.clipboard.writeText(it.md).then(() => PR.toast(PR.t("已复制"), null, 1200));
    if (k === "note" && it.md) return PR.addAnswerAsNote && PR.addAnswerAsNote({ title: data.q, body: it.md, page: data.page, by: it.name });
    if (k === "notes") {
      const m = (PR.state.paper || {}).meta || {};
      try { const n = await PR.api("/api/notes", { method: "POST", body: { title: PR.plain(data.q).slice(0, 60), body: "> " + data.q.replace(/\n+/g, " ") + " [p." + data.page + "](/read/" + PR.pid + "#page=" + data.page + ")\n\n" + all(), papers: [PR.pid] } }); if (PR.notesChanged) PR.notesChanged(); PR.toast(PR.t("已儲存為獨立筆記"), { label: PR.t("打開"), fn: () => PR.navigate("/note/" + n.id) }, 7000); }
      catch (err) { PR.toast(PR.t("建立失敗：{msg}", { msg: PR.esc(err.message) })); }
      return;
    }
    if (k === "merge") {
      const text = PR.t("同一個問題我問了 {n} 個 AI：「{q}」\n下面是各家的回答。請對照這份文件的原文，告訴我：1. 它們一致的地方；2. 說法不一樣的地方，誰說得對、依據在第幾頁；3. 綜合起來最好的一份回答。", { n: data.items.filter((x) => x.md).length, q: data.q }) + "\n\n" + all().slice(0, 24000);
      close();
      PR.chatAsk({ anchor: "", page: data.page, quote: "", text });
    }
  }, true);
  document.addEventListener("keydown", (e) => { if (box && e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); } }, true);
})(window.PR);
