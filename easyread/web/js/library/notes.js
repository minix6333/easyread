/* 文獻庫裡的獨立筆記（資料在 notes.py）：側欄「筆記」那一段、主畫面的筆記卡片（「全部筆記」，或點了某個分類時那個分類裡的筆記）、
   每一份筆記的選單（改名、圖示與顏色、收藏、移到分類、複製一份、刪除）。刪除是進回收站，馬上出一顆「復原」。
   L.notes 是清單（/api/notes 的 items），L.catStyle 是分類的圖示顏色（同一個回應的 folders，跟著文獻庫走）。
   筆記可以拖到側欄的分類上（放進去）；在分類裡按「＋」建的筆記直接放在那個分類。 */
(function (PR) {
  "use strict";
  const L = PR.lib;
  L.notes = L.notes || [];
  L.catStyle = L.catStyle || {};
  const ui = { open: false };
  const byId = (id) => L.notes.find((n) => n.id === id);
  const titleOf = (n) => n.title || PR.t("未命名筆記");
  L.noteTitle = titleOf;
  const has = (n) => PR.hasIcon(n);

  let lastKey = "", noteSeq = 0, noteDone = 0;
  L.loadNotes = async function (force) {
    try {
      const seq = ++noteSeq, d = await PR.api("/api/notes");
      if (seq < noteDone) return;  // 比已經拿到的那一份舊：丟掉（不然剛建的筆記會從清單上消失一下）
      noteDone = seq;
      const key = JSON.stringify([d.items, d.folders]);
      L.notes = d.items || [];
      L.catStyle = d.folders || {};
      if (L.tellDocs) L.tellDocs("note", L.notes.map((n) => n.id));  // 外殼的分頁跟著對（library/app.js）
      if (key === lastKey && !force) return;  // 文獻庫每 15 秒輪詢一次：筆記沒變就不重畫（重畫會把正在滑過、正在拖的卡片換掉）
      lastKey = key;
      L.render();
    } catch (e) { /* 取不到就留著上一次的 */ }
  };
  L.catIcon = (name, cls) => PR.tintIcon((L.catStyle[name] || {}).icon, (L.catStyle[name] || {}).color, "folder", cls);
  L.setCatStyle = async function (name, style) {
    L.catStyle[name] = Object.assign({ icon: "", color: "" }, L.catStyle[name], style);
    L.render();
    try { const r = await PR.api("/api/notes-folder", { method: "POST", body: Object.assign({ name }, style) }); L.catStyle = r.folders || {}; } catch (e) { PR.toast(PR.t("保存失败：{msg}", { msg: PR.esc(e.message) })); L.loadNotes(true); }
  };

  /* ---------- 改一份筆記的欄位：先改畫面再存 ---------- */
  async function save(id, fields) {
    const n = byId(id);
    if (n) { Object.assign(n, fields); L.render(); }
    try { await PR.api("/api/notes/" + encodeURIComponent(id), { method: "POST", body: fields }); }
    catch (e) { PR.toast(PR.t("保存失败：{msg}", { msg: PR.esc(e.message) })); L.loadNotes(true); }  // 沒存成：畫面退回伺服器上的樣子
  }
  L.noteSave = save;
  async function create(extra) {
    try {
      const n = await PR.api("/api/notes", { method: "POST", body: Object.assign({}, extra || {}) });
      L.notes.unshift(Object.assign({ preview: "", chars: 0, cover: "" }, n));
      L.render();
      if (PR.navigate) PR.navigate("/note/" + n.id); else location.href = "/note/" + n.id;
    } catch (err) { PR.toast(PR.t("建立失敗：{msg}", { msg: PR.esc(err.message) })); }
  }
  L.newNote = () => create(L.tag ? { folder: L.tag } : null);
  /* ---------- 從範本新增（「新筆記」那張卡片下面的「範本」）：做研究、上課常用的幾種骨架，圖示、顏色、封面都配好，之後都可以改 ---------- */
  const today = () => { const d = new Date(); return d.getFullYear() + "/" + (d.getMonth() + 1) + "/" + d.getDate(); };
  L.NOTE_TEMPLATES = () => [
    { k: "paper", label: PR.t("論文閱讀筆記"), icon: "book-open", color: "blue", banner: "mist", title: "",
      body: ["## " + PR.t("一句話總結"), "", "## " + PR.t("研究問題"), PR.t("說明這篇要解決的問題與重要性。"), "", "## " + PR.t("方法"), "- ", "", "## " + PR.t("主要結果"), "- ", "", "## " + PR.t("限制與疑問"), "- [ ] ", "", "## " + PR.t("我的想法"), ""].join("\n") },
    { k: "class", label: PR.t("課堂筆記"), icon: "graduation-cap", color: "purple", banner: "dusk", title: PR.t("課堂筆記") + " " + today(),
      body: ["## " + PR.t("今天的主題"), "", "## " + PR.t("重點"), "- ", "", "## " + PR.t("例題"), "", "## " + PR.t("還不懂的地方"), "- ", "", "## " + PR.t("要複習／要做的"), "- [ ] "].join("\n") },
    { k: "meeting", label: PR.t("會議記錄"), icon: "users", color: "teal", banner: "sea", title: PR.t("會議記錄") + " " + today(),
      body: ["## " + PR.t("與會者"), "- ", "", "## " + PR.t("討論"), "- ", "", "## " + PR.t("決定"), "- ", "", "## " + PR.t("待辦事項"), "- [ ] "].join("\n") },
    { k: "lab", label: PR.t("實驗紀錄"), icon: "flask-conical", color: "green", banner: "forest", title: PR.t("實驗紀錄") + " " + today(),
      body: ["## " + PR.t("目的"), "", "## " + PR.t("設定"), "- " + PR.t("資料："), "- " + PR.t("模型與參數："), "", "## " + PR.t("結果"), "| " + PR.t("設定") + " | " + PR.t("指標") + " | " + PR.t("備註") + " |", "| --- | --- | --- |", "|  |  |  |", "", "## " + PR.t("觀察"), "", "## " + PR.t("下一步"), "- [ ] "].join("\n") },
    { k: "idea", label: PR.t("研究想法"), icon: "lightbulb", color: "yellow", banner: "sand", title: "",
      body: ["## " + PR.t("想法"), "", "> [!tip] " + PR.t("研究價值"), "", "## " + PR.t("相關的論文"), "- ", "", "## " + PR.t("驗證方式"), "- [ ] "].join("\n") },
    { k: "cornell", label: PR.t("康乃爾筆記"), icon: "school", color: "teal", banner: "sea", title: "",
      body: ["::: cols 1 2.4", "", "### " + PR.t("線索"), "", "- " + PR.t("關鍵字、問題"), "", "::: next", "", "### " + PR.t("筆記"), "", "", "", "::: end", "", "> [!note teal] " + PR.t("總結"), "> " + PR.t("摘要")].join("\n") },
    { k: "thesis", label: PR.t("論文寫作（五頁）"), icon: "feather", color: "purple", banner: "dusk", title: "",
      body: [[PR.t("緒論"), "## " + PR.t("研究背景") + "\n\n\n\n## " + PR.t("研究問題") + "\n\n\n\n## " + PR.t("貢獻") + "\n\n1. "], [PR.t("相關研究"), "| " + [PR.t("論文"), PR.t("做法"), PR.t("差異")].join(" | ") + " |\n| --- | --- | --- |\n|  |  |  |"], [PR.t("方法"), "## " + PR.t("整體架構") + "\n\n\n\n## " + PR.t("細節")], [PR.t("實驗"), "## " + PR.t("設定") + "\n\n\n\n## " + PR.t("主要結果") + "\n\n<!-- table: bar -->\n| " + PR.t("方法") + " | " + PR.t("準確率") + " |\n| --- | --- |\n| Baseline | 80 |\n| Ours | 86 |"], [PR.t("結論"), "\n\n## " + PR.t("未完成") + "\n\n- [ ] "]].map(([h, b]) => "<!-- page: " + h + " -->\n\n" + b).join("\n\n") },
    { k: "review", label: PR.t("考前複習"), icon: "target", color: "red", banner: "rose", title: "",
      body: ["[[progress]]", "", "- [ ] " + PR.t("第一章"), "- [ ] " + PR.t("第二章"), "", "## " + PR.t("注意事項"), "", "<!-- table: cards -->", "| " + PR.t("正面") + " | " + PR.t("背面") + " |", "| --- | --- |", "| " + PR.t("問題一") + " | " + PR.t("答案一") + " |", "", "## " + PR.t("錯題"), ""].join("\n") },
    { k: "week", label: PR.t("這一週"), icon: "calendar", color: "blue", banner: "aurora", title: PR.t("這一週") + " " + today(),
      body: ["<!-- table: kanban -->", "| " + [PR.t("待辦"), PR.t("進行中"), PR.t("完成")].join(" | ") + " |", "| --- | --- | --- |", "| " + PR.t("第一項") + " |  |  |", "", "## " + PR.t("空白筆記"), "- "].join("\n") },
    { k: "slides", label: PR.t("報告（可以放映）"), icon: "presentation", color: "orange", banner: "dawn", title: "",
      body: ["## " + PR.t("研究動機"), "", "- ", "", "---", "", "## " + PR.t("方法"), "", "::: cols 1 1", "", "- " + PR.t("重點"), "", "::: next", "", "> [!note] " + PR.t("插入圖片"), "", "::: end", "", "---", "", "## " + PR.t("結果"), "", "<!-- table: bar -->", "| " + PR.t("方法") + " | " + PR.t("準確率") + " |", "| --- | --- |", "| A | 72 |", "| B | 85 |", "", "---", "", "## " + PR.t("結語"), ""].join("\n") },
  ];
  /* 自己存的範本在筆記頁「更多 → 存成範本」存的，放在偏好 ui.note_templates */
  L.templateMenu = async function (at) {
    let mine = [];
    try { mine = ((await PR.loadPrefs()).ui || {}).note_templates || []; } catch (e) { /* 讀不到就只有內建的 */ }
    const use = (t) => create(Object.assign({ title: t.title || "", body: t.body, icon: t.icon, color: t.color, banner: t.banner }, L.tag ? { folder: L.tag } : {})), ic = (t) => (t.icon && PR.hasIcon("l-" + t.icon) ? "l-" + t.icon : "note");
    PR.menu(at, (mine.length ? [{ head: PR.t("我的範本") }].concat(mine.map((t) => ({ label: t.label, icon: ic(t), fn: () => use(t) })), [{ label: PR.t("整理我的範本"), icon: "trash", sub: mine.map((t) => ({ label: PR.t("刪除「{t}」", { t: t.label }), icon: "trash", danger: true, fn: async () => { await PR.savePrefs("ui", { note_templates: mine.filter((x) => x !== t) }, true); PR.toast(PR.t("已刪除"), null, 1500); } })) }, "-"]) : [])
      .concat(L.NOTE_TEMPLATES().map((t) => ({ label: t.label, icon: ic(t), fn: () => use(t) }))));
  };
  async function duplicate(id) {
    try {
      const n = await PR.api("/api/notes/" + encodeURIComponent(id) + "/duplicate", { method: "POST", body: {} });
      await L.loadNotes();
      PR.toast(PR.t("已複製一份"), { label: PR.t("打開"), fn: () => PR.navigate("/note/" + n.id) }, 5000);
    } catch (e) { PR.toast(PR.t("複製失敗：{msg}", { msg: PR.esc(e.message) })); }
  }
  function undoToast(name, title) {
    PR.toast(PR.t("已把「{t}」移到回收站", { t: PR.esc(title) }), { label: PR.t("復原"), fn: async () => {
      try { await PR.api("/api/trash", { method: "POST", body: { action: "restore", name } }); await L.load(); L.comeBack([name]); }
      catch (e) { PR.toast(PR.esc(e.message)); }
    } }, 8000);
  }
  async function remove(id) {
    const n = byId(id);
    if (!n) return;
    const leave = L.fadeOut('[data-note="' + id + '"]');
    try {
      const r = await PR.api("/api/notes/" + encodeURIComponent(id) + "/delete", { method: "POST", body: {} });
      await leave;
      L.notes = L.notes.filter((x) => x.id !== id);
      L.trashCount = (L.trashCount || 0) + 1;
      L.moveNext = true;  // 後面的卡片滑上來補位
      L.render();
      if (L.docsGone) L.docsGone([id]);  // 它開著的分頁一起關掉
      if (r.trash) undoToast(r.trash, titleOf(n));
    } catch (e) { L.render(); PR.toast(PR.t("刪除失敗：{msg}", { msg: PR.esc(e.message) })); }
  }
  /* 筆記頁自己刪掉的（note/panels.js 記在 sessionStorage）：回到文獻庫時補一顆「復原」 */
  function checkTrashed() {
    try {
      const raw = sessionStorage.getItem("easyread-note-trashed");
      if (!raw) return;
      sessionStorage.removeItem("easyread-note-trashed");
      const d = JSON.parse(raw);
      if (!d || !d.name || Date.now() - d.t > 60000) return;
      if (d.id && byId(d.id)) { L.notes = L.notes.filter((x) => x.id !== d.id); L.render(); }  // 清單先拿掉它
      undoToast(d.name, d.title || PR.t("未命名筆記"));
    } catch (e) { /* 沒有就算了 */ }
  }
  window.addEventListener("message", (e) => {
    if (e.origin !== location.origin || !e.data || !e.data.easyread || e.data.type !== "notes-changed") return;
    checkTrashed();  // 先出「復原」，不等清單重讀（文件多的時候要一會兒）
    L.load().then(checkTrashed).catch(() => {});
  });
  window.addEventListener("pageshow", () => setTimeout(checkTrashed, 300));

  /* ---------- 選單 ---------- */
  function folderItems(n) {
    const cur = n.folder || "";
    return [{ label: PR.t("未分類"), icon: has("inbox") ? "inbox" : "folder", checked: !cur, fn: () => save(n.id, { folder: "" }) }].concat(
      L.cats().length ? ["-"] : [],
      L.cats().map((c) => ({ label: c, icon: (L.catStyle[c] || {}).icon && has("l-" + L.catStyle[c].icon) ? "l-" + L.catStyle[c].icon : "folder", checked: c === cur, fn: () => save(n.id, { folder: c }) })));
  }
  function noteMenu(id, at) {
    const n = byId(id);
    if (!n) return;
    PR.menu(at, [
      { label: PR.t("打開"), icon: has("notes") ? "notes" : "notebook", fn: () => PR.navigate("/note/" + id) },
      { label: PR.t("快速查看"), icon: "eye", fn: () => PR.quickLook && PR.quickLook.open("note", id) },
      "-",
      { label: PR.t("重新命名"), icon: has("rename") ? "rename" : "edit", fn: async () => {
        const t = await PR.promptText({ title: PR.t("重新命名"), value: n.title || "", placeholder: PR.t("未命名筆記"), ok: PR.t("好"), max: 200, at });
        if (t != null && t !== n.title) save(id, { title: t });
      } },
      { label: PR.t("圖示與顏色…"), icon: has("palette") ? "palette" : "accent", fn: () => setTimeout(() => PR.pickIcon(at, { icon: n.icon, color: n.color, onChange: (v) => save(id, v) }), 0) },
      { label: n.star ? PR.t("取消收藏") : PR.t("收藏"), icon: "star", fn: () => save(id, { star: !n.star }) },
      { label: PR.t("移到分類"), icon: has("movefolder") ? "movefolder" : "folder", sub: folderItems(n) },
      { label: PR.t("複製一份"), icon: has("duplicate") ? "duplicate" : "copy", fn: () => duplicate(id) },
      "-",
      { label: PR.t("刪除"), icon: "trash", danger: true, fn: () => remove(id) },
    ]);
  }
  L.noteMenu = noteMenu;

  /* ---------- 側欄「筆記」那一段 ---------- */
  const more = '<span class="more" data-more title="' + PR.t("更多") + '">' + PR.icon("more", "sm") + "</span>";
  function sideRow(n) {
    return '<a class="srow note" href="/note/' + PR.esc(n.id) + '" data-note="' + PR.esc(n.id) + '" draggable="true" title="' + PR.esc(n.preview || "") + '"><span class="sd-i pg"' + (n.color ? ' data-c="' + PR.esc(n.color) + '"' : "") + ">" + PR.icon(n.icon && has("l-" + n.icon) ? "l-" + n.icon : "doc") + "</span>" +
      '<span class="t">' + PR.esc(titleOf(n)) + "</span>" + (n.star ? '<span class="st">' + PR.icon("star", "sm") + "</span>" : "") + more + "</a>";
  }
  L.sideNotesHtml = function (sec) {
    const notes = L.notes.slice().sort((a, b) => (b.star ? 1 : 0) - (a.star ? 1 : 0) || String(b.updated).localeCompare(String(a.updated)));
    const SHORT = 6, shown = notes.slice(0, ui.open ? 40 : SHORT);
    return sec("notes", PR.t("筆記"), shown.map(sideRow).join("") +
      (notes.length > SHORT ? '<button class="srow toggle-more" data-notes-more>' + (ui.open ? PR.t("收合") : PR.t("展开更多（{n}）", { n: Math.min(notes.length, 40) - SHORT })) + "</button>" : ""), '<button class="h-add" data-newnote title="' + PR.t("新筆記") + '">' + PR.icon("plus", "sm") + "</button>");
  };

  /* ---------- 主畫面的筆記卡片 ---------- */
  /* 一份筆記是一本筆記本：封面照筆記的顏色（沒選就照編號分一個），頁數多的比較厚；滑過去封面翻開，看得到第一頁寫什麼 */
  const COVERS = [["#2f4a7c", "#16243f"], ["#2f6b62", "#143430"], ["#7a3346", "#3a141f"], ["#5b4a86", "#29203f"], ["#8a5a2f", "#432813"], ["#3d4450", "#1b1f26"], ["#2b6a86", "#123240"], ["#6d6240", "#322c1a"]];
  function cardHtml(n) {
    const b = PR.bannerAttrs ? PR.bannerAttrs(n.banner, (src) => "/n/" + n.id + "/" + src) : null; let h = 0; for (const ch of n.id) h = (h * 31 + ch.charCodeAt(0)) >>> 0; const c = COVERS[h % COVERS.length];
    const pic = b ? '<div class="nc-banner ' + b.cls + '"' + (b.style ? ' style="' + b.style + '"' : "") + "></div>" : n.cover ? '<div class="nc-cover" style="background-image:url(&quot;/n/' + PR.esc(n.id) + "/" + PR.esc(n.cover) + '&quot;)"></div>' : "";
    const thick = Math.max(1, Math.min(7, Math.round((n.pages || 1) * 0.7 + (n.chars || 0) / 900)));
    return '<a class="ncard nbk' + (pic ? " pic" : "") + '" href="/note/' + PR.esc(n.id) + '" data-note="' + PR.esc(n.id) + '" draggable="true"' + (n.color ? ' data-c="' + PR.esc(n.color) + '"' : "") + ' style="--n0:' + c[0] + ";--n1:" + c[1] + ";--th:" + thick + '"><div class="nbk-b"><i class="nbk-e"></i><div class="nbk-p"><p>' + PR.esc(n.preview || PR.t("空白的筆記")) + "</p></div>" +
      '<div class="nbk-c">' + pic + '<div class="nc-t"><span>' + PR.esc(titleOf(n)) + "</span></div>" + PR.icon(n.icon && PR.hasIcon("l-" + n.icon) ? "l-" + n.icon : has("notes") ? "notes" : "notebook") + (n.star ? '<span class="st">' + PR.icon("star", "sm") + "</span>" : "") + "</div></div>" +
      '<div class="nc-foot"><span class="nc-time" title="' + PR.esc(n.updated || "") + '">' + PR.esc(PR.relTime(n.updated)) + "</span>" +
      (n.pages > 1 ? '<span class="nc-i" title="' + PR.t("{n} 頁", { n: n.pages }) + '">' + PR.icon("pages", "sm") + n.pages + "</span>" : "") + ((n.todo || [0, 0])[1] ? '<span class="nc-i">' + PR.icon("check2", "sm") + n.todo[0] + "/" + n.todo[1] + "</span>" : "") +
      (n.folder && L.tag !== n.folder ? '<span class="chip cat">' + L.catIcon(n.folder) + PR.esc(n.folder) + "</span>" : "") + '<span class="grow"></span>' + more + "</div></a>";
  }
  /* 現在這個畫面該列出哪些筆記（照搜尋字、排序）：「全部筆記」是全部；點了分類是那個分類裡的；其他畫面不列 */
  L.notesShown = function () {
    if (L.view !== "notes" && !L.tag) return [];
    const q = L.q.trim().toLowerCase();
    let list = L.notes.filter((n) => (L.tag ? n.folder === L.tag : !L.noteTag || (n.tags || []).some((x) => x.toLowerCase() === L.noteTag)));
    if (q) list = list.filter((n) => [n.title, n.preview, n.folder, (n.tags || []).join(" ")].join(" ").toLowerCase().includes(q));
    const key = L.sort === "title" ? (n) => titleOf(n) : L.sort === "added" || L.sort === "year" ? (n) => n.created : (n) => n.updated;
    list.sort((a, b) => (L.sort === "title" ? String(key(a)).localeCompare(String(key(b)), "zh") : (b.star ? 1 : 0) - (a.star ? 1 : 0) || String(key(b)).localeCompare(String(key(a)))));
    return list;
  };
  L.noteCardsHtml = function (list, withNew) {
    return (withNew ? '<div class="ncard new"><button type="button" class="nc-new" data-newnote><span class="nc-plus">' + PR.icon("plus") + "</span><span>" + PR.t("新筆記") + "</span></button>" +
      '<button type="button" class="nc-tpl" data-note-tpl>' + PR.icon("template", "sm") + "<span>" + PR.t("從範本…") + "</span></button></div>" : "") + list.map(cardHtml).join("");
  };

  /* ---------- 事件 ---------- */
  document.addEventListener("click", (e) => {
    if (e.target.closest("#side [data-notes-more]")) { ui.open = !ui.open; return PR.renderSide(); }
    const add = e.target.closest("[data-newnote]");
    if (add) { e.preventDefault(); return L.newNote(); }
    const tpl = e.target.closest("[data-note-tpl]");
    if (tpl) { e.preventDefault(); e.stopPropagation(); return L.templateMenu(tpl); }
    const m = e.target.closest("[data-note] [data-more]");
    if (m) { e.preventDefault(); e.stopPropagation(); return noteMenu(m.closest("[data-note]").dataset.note, m); }
  }, true);
  document.addEventListener("contextmenu", (e) => {
    const row = e.target.closest && e.target.closest("[data-note]");
    if (!row || !row.closest("#side, #list")) return;
    e.preventDefault();
    noteMenu(row.dataset.note, { x: e.clientX, y: e.clientY });
  });
  /* 拖筆記到側欄的分類上：放進那個分類（拖到「全部筆記」＝拿出分類） */
  let dragNote = null;
  document.addEventListener("dragstart", (e) => {
    dragNote = null; const r = e.target.closest && e.target.closest("[data-note]");
    if (!r) return;
    L.dragEnd(e, () => { dragNote = null; PR.$("#side").classList.remove("dragging"); PR.$$(".srow.drop, [data-trash].drop", PR.$("#side")).forEach((x) => x.classList.remove("drop")); });
    dragNote = r.dataset.note;
    e.dataTransfer.effectAllowed = "move";
    try { e.dataTransfer.setData("text/plain", location.origin + "/note/" + dragNote); } catch (err) { /* 有些環境不給設 */ }
    PR.$("#side").classList.add("dragging");
    const n = byId(dragNote) || {}, body = (r.innerText || "").trim().split("\n").slice(1).join("\n");
    if (L.lift && !r.closest("#side")) L.lift(e, [{ el: r, img: PR.paperOf(r).img, text: (n.title || PR.t("未命名筆記")) + "\n" + body }]);
  });
  const target = (e) => dragNote && e.target.closest && e.target.closest('#side .srow[data-cat], #side .srow[data-view="notes"], #side [data-trash]');
  document.addEventListener("dragover", (e) => {
    if (!dragNote) return;
    const row = target(e);
    PR.$$(".srow.drop, [data-trash].drop", PR.$("#side")).forEach((x) => x !== row && x.classList.remove("drop"));
    if (!row) return;
    e.preventDefault(); row.classList.add("drop");
  });
  document.addEventListener("drop", (e) => {
    const row = target(e), id = dragNote;
    if (!row || !id) return;
    e.preventDefault(); e.stopPropagation();
    row.classList.remove("drop");
    if (row.dataset.trash !== undefined) { const h = L.inHand && L.inHand(); if (h) { h.drop(row); L.tossed = true; } return remove(id); }  // 丟進垃圾桶（可以復原）
    if (L.inHand && L.inHand()) L.inHand().drop(row.querySelector(".fd, .sd-i, svg.i") || row);
    const to = row.dataset.cat || "", n = byId(id);
    if (!n || (n.folder || "") === to) return;
    save(id, { folder: to });
    PR.toast(to ? PR.t("已加入「{name}」", { name: PR.esc(to) }) : PR.t("已移出分類"));
  }, true);
})(window.PR);
