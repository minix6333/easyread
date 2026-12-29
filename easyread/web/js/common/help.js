/* 快捷鍵（按 ? 打開；文獻庫、閱讀頁、筆記頁都有）。第四輪重做：
   閱讀頁的單鍵快捷是一張鍵盤——有功能的鍵亮著，滑過去（或直接按實體鍵盤上那一顆）說它做什麼，點了就做；照使用者自己改過的鍵位畫。
   文獻庫、筆記、視窗的組合鍵是一張張小卡，可以搜尋。版本、檢查更新在設定。樣子在 css/dialogs.css。 */
(function (PR) {
  "use strict";
  if (typeof document === "undefined") return;
  const t = PR.t, esc = PR.esc, K = (s) => (PR.kbd ? PR.kbd(s) : s);
  const ROWS = [["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "-", "="], ["q", "w", "e", "r", "t", "y", "u", "i", "o", "p", "[", "]", "\\"], ["a", "s", "d", "f", "g", "h", "j", "k", "l", ";", "'"], ["z", "x", "c", "v", "b", "n", "m", ",", ".", "/"]];
  const SETS = () => ({
    lib: [[t("找和開"), [["/", t("搜尋")], ["↑ ↓", t("上一份、下一份")], ["↵", t("打開")], [t("空格"), t("快速檢視")], ["I", t("詳細資訊")], ["S", t("星標")]]],
      [t("加進來"), [["⌘V", t("貼上連結、DOI、PDF 就匯入")], [t("拖進來"), t("PDF 拖到視窗任何地方")]]],
      [t("一次好幾份"), [["⌘ " + t("點"), t("多選")], ["⇧ " + t("點"), t("選一整段")], ["⌘A", t("全選")]]]],
    note: [[t("打字的時候"), [["/", t("插入任何東西")], ["[[", t("連到文件或筆記")], ["@", t("日期、提到誰")], ["#", t("標籤；# 加空格是標題")], ["⌘↵", t("問 AI")], ["⌘/", t("換成別種段落")]]],
      [t("樣式"), [["⌘B", t("粗體")], ["⌘I", t("斜體")], ["⌘U", t("底線")], ["⌘⇧B", t("螢光")], ["⌘⇧C", t("程式碼")], ["⌘⇧E", t("公式")], ["⌘⇧-", t("刪除線")], ["⌘K", t("連結")]]],
      [t("段落"), [["⌘⌥1–3", t("標題")], ["⌘⇧7", t("編號清單")], ["⌘⇧8", t("項目清單")], ["⌘⇧9", t("待辦")], ["⌘⌥↑ ⌘⌥↓", t("搬這一段")], ["⌘D", t("複製這一段")]]],
      [t("整份"), [["⌘F", t("在這份裡找")], ["⌘⇧F", t("專注模式")], ["⌘⇧P", t("放映")], ["⌘⇧G", t("關聯圖")], ["⌘⇧Y", t("版本")], ["⌘Z", t("復原")]]]],
    win: [[t("到哪裡都能用"), [["⌘K", t("快速開啟：找、做、算")], ["⌘J", t("快速記事：紙散開來寫")], ["⌘⇧A", t("所有分頁")], ["⌘\\", t("並排")]]],
      [t("分頁"), [["⌘T", t("開一個")], ["⌘W", t("關掉")], ["⌘⇧T", t("重新開啟關掉的")], ["⌘1–9", t("第幾個分頁")], ["⌃Tab", t("下一個分頁")]]]],
  });
  let dlg = null, tab = "", q = "";
  const here = () => (/^\/note\//.test(location.pathname) ? "note" : document.querySelector(".pv-scroll") ? "read" : "lib");
  const TABS = () => [["read", "book", t("阅读")], ["lib", "folder", t("文献库")], ["note", "notebook", t("筆記")], ["win", "panel", t("視窗")]];
  const caps = (s) => K(s).split(" ").map((k) => "<kbd>" + esc(k) + "</kbd>").join("");
  const groups = () => { const g = new Map(); (PR.KEY_ACTIONS || []).forEach((a) => { const k = a[3]; if (!g.has(k)) g.set(k, g.size + 1); }); return g; };
  function board() {
    const by = {}, g = groups();
    for (const [id, label, , group, need] of PR.KEY_ACTIONS) { const k = PR.keymap[id]; if (k && !(need && PR.feature && !PR.feature(need))) by[k] = { id, label, c: g.get(group) }; }
    const names = [t("黃"), t("綠"), t("藍"), t("紅"), t("紫"), t("橙"), t("青"), t("灰")];
    const cap = (k) => {
      const a = by[k], n = +k, hl = !a && n >= 1 && n <= 8;
      return '<button type="button" class="kc' + (a ? " on" : hl ? " hl" : "") + '" data-k="' + esc(k) + '"' + (a ? ' data-run="' + a.id + '" data-say="' + esc(a.label) + '" style="--c:var(--ch-' + a.c + ')"' : hl ? ' data-say="' + esc(t("選了字之後：第 {n} 色畫線", { n })) + '" style="--c:var(--nc-' + ((PR.HL_COLORS || [])[n - 1] || ["yellow"])[0] + ')"' : "") + "><b>" + esc(k.toUpperCase()) + "</b>" + (a ? "<small>" + esc(a.label.replace(/[（(].*/, "")) + "</small>" : hl ? "<i></i>" : "") + "</button>";
    };
    return '<div class="kbd">' + ROWS.map((r, i) => '<div class="kr r' + i + '">' + r.map(cap).join("") + "</div>").join("") + '</div><div class="kb-say"><span></span></div><div class="kb-lg">' + Array.from(g).map(([name, n]) => '<span style="--c:var(--ch-' + n + ')">' + esc(name) + "</span>").join("") +
      '<span class="grow"></span>' + (PR.openSettings ? '<button type="button" class="btn sm line" data-hk="edit">' + PR.icon("sliders", "sm") + t("改按鍵") + "</button>" : "") + "</div>";
  }
  function list(secs) {
    const hit = (r) => !q || (r[0] + " " + r[1]).toLowerCase().includes(q.toLowerCase());
    const h = secs.map(([name, rows]) => { const xs = rows.filter(hit); return xs.length ? "<section><h4>" + esc(name) + "</h4>" + xs.map(([k, l]) => "<div><span>" + esc(l) + "</span><em>" + caps(k) + "</em></div>").join("") + "</section>" : ""; }).join("");
    return h ? '<div class="hk-l">' + h + "</div>" : '<div class="hk-0">' + (PR.art ? PR.art("search") : "") + "</div>";
  }
  function paint() {
    const S = SETS();
    let h;
    if (q) h = list([[t("阅读"), (PR.KEY_ACTIONS || []).filter((a) => PR.keymap[a[0]]).map((a) => [PR.keyName(PR.keymap[a[0]]), a[1]])], ...S.lib, ...S.note, ...S.win]);
    else h = tab === "read" ? board() : list(S[tab]);
    dlg.querySelector(".hk-b").innerHTML = h;
    dlg.querySelectorAll("[data-ht]").forEach((b) => b.classList.toggle("on", !q && b.dataset.ht === tab));
  }
  function say(k, press) {
    const el = dlg && Array.from(dlg.querySelectorAll(".kc")).find((x) => x.dataset.k === k), out = dlg && dlg.querySelector(".kb-say span");
    if (!el || !out) return false;
    dlg.querySelectorAll(".kc.hit").forEach((x) => x.classList.remove("hit"));
    el.classList.add("hit");
    if (press && el.animate) el.animate([{ translate: "0 0" }, { translate: "0 4px" }, { translate: "0 0" }], { duration: 190 });
    out.innerHTML = el.dataset.say ? "<kbd>" + esc(k.toUpperCase()) + "</kbd>" + esc(el.dataset.say) : "";
    return true;
  }
  /* 筆記頁平常不載 features.js（單鍵快捷是閱讀頁的）：第一次打開才載 */
  const need = () => (PR.KEY_ACTIONS ? Promise.resolve() : new Promise((ok) => { const s = document.createElement("script"); s.src = "/web/js/common/features.js"; s.onload = s.onerror = ok; document.head.append(s); }));
  PR.openHelp = async function () {
    await need();
    if (!dlg) {
      dlg = PR.el("div", { class: "dialog-backdrop", id: "helpDlg" }, '<div class="dialog" role="dialog" aria-label="' + esc(t("快捷鍵")) + '"></div>');
      document.body.append(dlg);
      dlg.addEventListener("click", (e) => {
        const b = e.target.closest("[data-ht]"), k = e.target.closest("[data-run]"), a = e.target.closest("[data-hk]");
        if (e.target === dlg || (a && a.dataset.hk === "x")) return close();
        if (b) { tab = b.dataset.ht; q = ""; dlg.querySelector(".hk-q input").value = ""; return paint(); }
        if (a && a.dataset.hk === "edit") { close(); return PR.openSettings("keys"); }
        if (k && here() === "read" && PR.runAction) { close(); PR.runAction(k.dataset.run); }
      });
      dlg.addEventListener("pointerover", (e) => { const k = e.target.closest(".kc"); if (k) say(k.dataset.k); });
      dlg.addEventListener("input", (e) => { q = e.target.value.trim(); paint(); });
      document.addEventListener("keydown", (e) => {  // 開著的時候：按實體鍵盤，那一顆就亮（不真的做）
        if (!dlg.classList.contains("open")) return;
        if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); return close(); }
        if (e.target.closest && e.target.closest("#helpDlg input")) { e.stopPropagation(); return; }
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        e.stopImmediatePropagation();
        if (say(e.key.length === 1 ? e.key.toLowerCase() : e.key, true)) e.preventDefault();
      }, true);
    }
    tab = here(); q = "";
    dlg.querySelector(".dialog").innerHTML = '<header class="hk-h">' + (PR.logo ? PR.logo("hero sm") : "") + "<h2>" + t("快捷鍵") + '</h2><div class="hk-t">' + TABS().map(([k, icon, l]) => '<button type="button" data-ht="' + k + '">' + PR.icon(icon, "sm") + l + "</button>").join("") + '</div><label class="hk-q">' + PR.icon("search", "sm") + '<input spellcheck="false" autocomplete="off" placeholder="' + esc(t("找快捷鍵")) + '"></label><button type="button" class="btn icon" data-hk="x" title="' + esc(t("关闭")) + '">' + PR.icon("x", "sm") + '</button></header><div class="hk-b"></div>';
    paint();
    dlg.classList.add("open");
  };
  function close() { if (dlg) dlg.classList.remove("open"); }
  document.addEventListener("keydown", (e) => {
    if (e.key !== "?" || e.metaKey || e.ctrlKey || (e.target.closest && e.target.closest("input, textarea, select, [contenteditable]")) || document.querySelector(".dialog-backdrop.open")) return;
    e.preventDefault();
    PR.openHelp();
  });
})(window.PR);
