/* 寫的時候的幫手：
   - 章節脊：右邊一排短線，一條一個標題，滑過去展開成目錄，點了跳過去（左邊的目錄打開時不出現）。
   - 打字機模式：正在寫的那一行一直停在畫面中間偏上。
   - 字數目標：頂欄那顆小圓環（右鍵或「更多」選單設）；今天寫了幾個字記在本機（foli-wordlog），主頁的統計會用到。
   - 標籤：字裡的 #標籤 點了看還有哪些筆記用它。
   - 資訊面板裡的「提到這份的」「這份連到的」（反向連結）和關聯圖的入口。 */
(function (PR) {
  "use strict";
  const N = PR.note, t = PR.t, ic = (n) => PR.icon(n, "sm"), esc = PR.esc, $ = PR.$;
  if (!N) return;
  PR.tagLinks = true;  // markup.js：這一頁的 #標籤 可以點
  const pref = Object.assign({ typew: false }, PR.ls.get("foli-write", {}) || {}), keep = () => PR.ls.set("foli-write", pref);

  /* ---------- 其他筆記（連結、標籤） ---------- */
  let all = null, allAt = 0;
  const others = async (force) => { if (force || !all || Date.now() - allAt > 20000) { all = (await PR.api("/api/notes")).items || []; allAt = Date.now(); } return all; };
  const row = (n) => '<a class="ni-paper" href="/note/' + n.id + '">' + PR.tintIcon(n.icon, n.color, "notes") + "<span>" + esc(n.title || t("未命名筆記")) + "</span></a>";
  N.relHtml = function () {
    if (!all) { others().then(() => N.fire("rel")).catch(() => {}); return ""; }
    const me = "n:" + N.id, body = PR.notePages.value(), mine = new Set(Array.from(body.matchAll(/\]\(\/note\/([\w-]+)/g)).map((m) => m[1])), back = all.filter((n) => n.id !== N.id && (n.links || []).includes(me)), out = all.filter((n) => mine.has(n.id) && n.id !== N.id);
    const tags = Array.from(new Set(Array.from(body.replace(/```[\s\S]*?```|`[^`\n]*`|\$[^$\n]*\$|\]\([^)]*\)/g, " ").matchAll(/(?:^|[\s（(，、。；：])#([^\s#，。、；：！？（）()[\]{}<>*`~|\\"']{1,30})/gm)).map((m) => m[1]).filter((x) => /[^\d_\W]|[\u4e00-\u9fff]/.test(x))));  // i18n-ok regex
    const sec = (l, h) => (h ? '<div class="ni-sec">' + l + '</div><div class="ni-papers">' + h + "</div>" : "");
    return sec(t("提到這份的筆記"), back.map(row).join("")) + sec(t("這份連到的筆記"), out.map(row).join("")) + (tags.length ? '<div class="ni-sec">' + t("標籤") + '</div><div class="ni-tags">' + tags.map((x) => '<button type="button" class="tagref" data-tag="' + esc(x) + '">#' + esc(x) + "</button>").join("") + "</div>" : "");
  };
  PR.openTag = async function (tag, at) {
    let list = [];
    try { list = await others(true); } catch (e) { return; }
    const k = tag.toLowerCase(), hit = list.filter((n) => (n.tags || []).some((x) => x.toLowerCase() === k || x.toLowerCase().startsWith(k + "/")));
    PR.menu(at, [{ head: "#" + tag }].concat(hit.length ? hit.slice(0, 14).map((n) => ({ label: n.title || t("未命名筆記"), icon: n.icon && PR.hasIcon("l-" + n.icon) ? "l-" + n.icon : "notes", checked: n.id === N.id, fn: () => { if (n.id !== N.id) PR.navigate("/note/" + n.id); } })) : [{ label: t("只有這一份用到"), icon: "tagi", disabled: true }], ["-", { label: t("在關聯圖裡看"), icon: "graph", fn: () => PR.openGraph({ focus: "n:" + N.id }) }]));
  };
  document.addEventListener("click", (e) => { const a = e.target.closest && e.target.closest(".tagref"); if (!a) return; e.preventDefault(); e.stopPropagation(); PR.openTag(a.dataset.tag, a); }, true);

  /* ---------- 章節脊 ---------- */
  const spine = PR.el("nav", { class: "nsp", "aria-label": t("目錄") });
  let key = "", raf = 0;
  function paintSpine() {
    if (!N.ed) return;
    const hs = N.ed.outline(), k = hs.map((h) => h.id + h.level + h.text).join("|");
    if (k !== key) { key = k; spine.innerHTML = hs.length < 3 ? "" : hs.map((h) => '<button type="button" class="l' + h.level + '" data-id="' + h.id + '"><i></i><span>' + esc(h.text || "–") + "</span></button>").join(""); spine.hidden = hs.length < 3; }
    let cur = null; for (const b of spine.children) { const el = N.ed.elOf(b.dataset.id); if (el && el.getBoundingClientRect().top <= innerHeight * 0.36) cur = b; }
    Array.from(spine.children).forEach((b) => b.classList.toggle("on", b === (cur || spine.firstChild)));
  }
  const spineSoon = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paintSpine(); }); };
  spine.addEventListener("mousedown", (e) => e.preventDefault());
  spine.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) N.ed.reveal(b.dataset.id); });

  /* ---------- 打字機模式 ---------- */
  function center() {
    if (!pref.typew) return;
    const sel = getSelection(), a = document.activeElement;
    if (!a || !a.closest || !a.closest(".bk-b.editing")) return;
    let r = null;
    if (a.tagName === "TEXTAREA") r = a.getBoundingClientRect(); else if (sel.rangeCount) { const q = sel.getRangeAt(0).cloneRange(); q.collapse(false); r = q.getClientRects()[0] || a.getBoundingClientRect(); }
    if (!r) return;
    const pane = a.closest(".pg-two .pg-pane"), want = innerHeight * 0.44, d = r.top - want;
    if (Math.abs(d) > 10) (pane || window).scrollBy({ top: d, behavior: "smooth" });
  }
  N.setTypewriter = (on) => { pref.typew = on; keep(); document.body.classList.toggle("typew", on); if (on) center(); };
  N.typewriter = () => pref.typew;

  /* ---------- 字數、目標、今天寫了多少 ---------- */
  const goals = () => PR.ls.get("foli-goals", {}) || {}, ring = PR.el("button", { type: "button", class: "wgoal", hidden: "" });
  let base = null, done = false;
  const total = () => { const md = PR.notePages.value().replace(/^(?:<!--.*-->|:::.*|\[\[\w+\]\])$/gm, " ").replace(/```[\s\S]*?```|\$\$[\s\S]*?\$\$|!?\[[^\]]*\]\([^)]*\)/g, (m) => (/^\[/.test(m) ? m.replace(/\]\(.*$/, "") : " ")).replace(/[#>*_~=`|\-[\]{}$]/g, " "); return (md.match(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff]/g) || []).length + (md.replace(/[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff]/g, " ").match(/[A-Za-z0-9\u00c0-\u024f]+(?:['’.-][A-Za-z0-9]+)*/g) || []).length; };  // i18n-ok regex
  function count() {
    const w = total();
    if (base == null) base = w;
    if (w > base) { const log = PR.ls.get("foli-wordlog", {}) || {}, d = new Date(), k = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); log[k] = (log[k] || 0) + w - base; const ks = Object.keys(log).sort(); if (ks.length > 400) delete log[ks[0]]; PR.ls.set("foli-wordlog", log); if (PR.addWords) PR.addWords(w - base); }
    base = w;
    const g = goals()[N.id];
    ring.hidden = !g;
    if (!g) return;
    const p = Math.min(1, w / g);
    ring.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><circle class="v" cx="12" cy="12" r="9" pathLength="100" stroke-dasharray="' + p * 100 + ' 100"/></svg><span>' + w + " / " + g + "</span>";
    ring.classList.toggle("full", p >= 1);
    if (p >= 1 && !done) { done = true; ring.classList.add("party"); setTimeout(() => ring.classList.remove("party"), 1600); PR.toast(t("寫到目標了：{n} 字", { n: w }), null, 3000); } else if (p < 1) done = false;
  }
  N.askGoal = async function (at) {
    const cur = goals()[N.id] || "", v = await PR.promptText({ title: t("這份要寫幾個字？"), value: String(cur), ok: t("設定"), at: at || $("#noteMore"), empty: true });
    if (v == null) return;
    const g = goals(), n = Math.round(+String(v).replace(/[^\d.]/g, "")); if (n > 0) g[N.id] = Math.min(n, 1e6); else delete g[N.id];
    PR.ls.set("foli-goals", g); done = n > 0 && total() >= n; count();
  };
  ring.addEventListener("click", () => N.askGoal(ring));

  /* 主頁勾掉這份筆記的第 i 個待辦（這份正開著：由編輯器改，才不會被下一次自動存檔蓋回去） */
  N.tick = function (i, text) {
    const v = PR.notePages.value(), re = /^(\s*[-*+]\s+\[)([ xX])(\]\s+)(.*)$/gm, plain = (s) => s.replace(/\s*@20\d\d-\d\d-\d\d(?!\d)/g, "").replace(/\*\*|==|~~|\+\+|`|\*/g, "").trim(), all = Array.from(v.matchAll(re)), hit = all[i] && all[i][2] === " " ? all[i] : all.find((m) => m[2] === " " && plain(m[4]).slice(0, 40) === String(text).slice(0, 40));
    if (!hit) return false;
    const at = hit.index + hit[1].length;
    PR.notePages.load(v.slice(0, at) + "x" + v.slice(at + 1));
    return true;
  };

  /* ---------- 我的範本 ---------- */
  N.saveTemplate = async function () {
    const n = N.st.note, name = await PR.promptText({ title: t("存成範本"), value: n.title || "", ok: t("存起來"), at: $("#noteMore"), max: 40 });
    if (!name) return;
    try {
      const p = await PR.loadPrefs(), list = ((p.ui || {}).note_templates || []).filter((x) => x.label !== name);
      list.unshift({ label: name, icon: n.icon || "", color: n.color || "", banner: /^clips\//.test(n.banner || "") ? "" : n.banner || "", body: PR.notePages.value().replace(/!\[[^\]]*\]\(clips\/[^)]+\)\n?/g, "").replace(/^(\s*- )\[[xX]\] /gm, "$1[ ] ").slice(0, 60000) });  // 圖不帶、勾過的待辦清掉
      await PR.savePrefs("ui", { note_templates: list.slice(0, 24) });
      PR.toast(t("存好了。在文獻庫按「從範本新增」就看得到"), null, 4200);
    } catch (e) { PR.toast(t("保存失败：{msg}", { msg: esc(e.message) })); }
  };

  N.ready.then((ok) => {
    if (!ok) return;
    document.body.append(spine);
    $("#noteState").after(ring);
    document.body.classList.toggle("typew", !!pref.typew);
    const hooked = new WeakSet(), hook = (ed) => { if (!ed || hooked.has(ed)) return; hooked.add(ed); ed.on("change", () => { spineSoon(); count(); }); ed.on("render", spineSoon); };
    hook(N.ed); N.on("ed", (ed) => { hook(ed); key = ""; spineSoon(); }); N.on("mount", hook);
    addEventListener("scroll", spineSoon, { passive: true });
    document.addEventListener("input", () => requestAnimationFrame(center)); document.addEventListener("keyup", (e) => { if (/^(Arrow|Enter|Backspace)/.test(e.key)) center(); });
    count(); spineSoon();
    setTimeout(() => others().then(() => N.fire("rel")).catch(() => {}), 1500);
    addEventListener("focus", () => { if (all && Date.now() - allAt > 30000) others(true).then(() => N.fire("rel")).catch(() => {}); });
  });
  document.addEventListener("keydown", (e) => {
    const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
    if (!mod || e.isComposing) return;
    // ⌘Z：沒在打字、也沒選區塊的時候（剛拖完圖、換完圖表）也能退回去
    if ((k === "z" || (k === "y" && !e.shiftKey)) && !e.altKey && !e.defaultPrevented && N.ed && (!document.activeElement || document.activeElement === document.body) && !document.querySelector(".bk-b.sel, .bk-b.editing, .bd, .gb, .hs, .ng, .sl")) { e.preventDefault(); if (k === "y" || e.shiftKey) N.ed.redo(); else N.ed.undo(); return; }
    if (e.shiftKey && !e.altKey && k === "p") { e.preventDefault(); PR.presentNote(PR.notePages.cur); }
    else if (e.shiftKey && !e.altKey && k === "g") { e.preventDefault(); PR.openGraph({ focus: "n:" + N.id }); }
    else if (e.shiftKey && !e.altKey && k === "y") { e.preventDefault(); PR.openNoteHistory(); }
  });
})(window.PR);
