/* 垃圾桶：側欄最下面（有東西才出現），打開是一整面（L.PAGES.trash）——一張張卡片，寫著什麼時候刪的；
   可以搜尋、勾幾個一起拿回來或徹底刪掉、全部清空。以前是一個小視窗，東西一多很難找。
   PR.restoreTrash(name)：剛刪完的「復原」用。 */
(function (PR) {
  "use strict";
  const L = PR.lib, t = PR.t, esc = PR.esc, ic = (n) => PR.icon(n, "sm"), $ = PR.$;
  let items = null, q = "", busy = false;
  const pick = new Set();
  const nameOf = (x) => (x.kind === "note" ? x.title || t("未命名筆記") : PR.titles(x).main || x.name);
  const ago = (iso) => { const d = Math.floor((Date.now() - new Date(iso)) / 864e5); return d < 1 ? t("今天") : d < 2 ? t("昨天") : d < 60 ? t("{n} 天前", { n: d }) : new Date(iso).toLocaleDateString(PR.lang === "en" ? "en" : "zh-TW"); };
  async function load() { try { items = (await PR.api("/api/trash")).items; } catch (e) { items = items || []; PR.toast(esc(e.message)); } for (const k of Array.from(pick)) if (!items.some((x) => x.name === k)) pick.delete(k); if (L.view === "trash") L.render(); }
  const found = () => items.filter((x) => !q || (nameOf(x) + " " + (x.authors || "")).toLowerCase().includes(q.toLowerCase()));  // 搜尋到的
  function render(el) {
    if (!items) { load(); el.innerHTML = PR.skel("row", 8); el._h = ""; return; }
    const list = found(), n = pick.size;
    const h = '<div class="tb"><header><label class="tb-q">' + ic("search") + '<input spellcheck="false" placeholder="' + t("搜尋垃圾桶") + '" value="' + esc(q) + '"></label><span class="grow"></span>' + (n ? '<button type="button" data-tr="restore-many" class="ok">' + ic("restore") + t("還原（{n}）", { n }) + '</button><button type="button" data-tr="purge-many" class="bad">' + ic("trash") + t("永久刪除（{n}）", { n }) + '</button><button type="button" data-tr="none" title="' + t("取消選取") + '">' + ic("x") + "</button>" : items.length ? '<button type="button" data-tr="all">' + ic("checks") + t("全選") + '</button><button type="button" data-tr="empty" class="bad">' + ic("trash") + t("清空") + "</button>" : "") + "</header>" +
      (list.length ? '<div class="tb-g">' + list.map((x) => '<div class="tb-c' + (pick.has(x.name) ? " on" : "") + '" data-name="' + esc(x.name) + '"' + (x.color ? ' data-c="' + esc(x.color) + '"' : "") + '><button type="button" class="tb-k" data-tr="pick">' + ic("check") + "</button><span class=\"tb-i\">" + (x.kind === "note" ? PR.tintIcon(x.icon, x.color, "notes") : PR.icon("pdf")) + "</span><div><b>" + esc(nameOf(x)) + "</b><small>" + esc([x.kind === "note" ? t("筆記") : (x.authors || "").split(",")[0] || t("文件"), ago(x.deleted)].join(" · ")) + '</small></div><span class="tb-a"><button type="button" data-tr="restore" title="' + t("還原") + '">' + ic("restore") + '</button><button type="button" data-tr="purge" title="' + t("永久刪除") + '">' + ic("trash") + "</button></span></div>").join("") + "</div>" : '<div class="empty-state">' + PR.art(q ? "search" : "trash") + '<div class="big">' + (q ? t("沒有找到") : t("垃圾桶是空的")) + "</div></div>") + "</div>";
    if (el._h === h && el.firstChild) return;
    const f = document.activeElement && document.activeElement.closest && document.activeElement.closest(".tb-q"), at = f ? document.activeElement.selectionStart : 0;
    el._h = h; el.innerHTML = h;
    if (f) { const i = el.querySelector(".tb-q input"); i.focus(); i.setSelectionRange(at, at); }
  }
  async function act(action, names, at) {
    if (busy) return;
    const one = items.find((x) => x.name === names[0]), many = names.length > 1;
    if (action === "purge" && !(await PR.confirm(many ? { title: t("永久刪除 {n} 項", { n: names.length }), body: t("刪除後無法復原。"), ok: t("永久刪除"), danger: true, at } : one && one.kind === "note" ? { title: t("永久刪除這份筆記"), body: t("內容與圖片將永久刪除，無法復原。"), ok: t("永久刪除"), danger: true, at } : { title: t("永久刪除這篇"), body: t("論文、譯文與筆記將永久刪除，無法復原。"), ok: t("永久刪除"), danger: true, at }))) return;
    if (action === "empty" && !(await PR.confirm({ title: t("清空垃圾桶"), body: t("{n} 項會被徹底刪除，不能復原。", { n: items.length }), ok: t("清空"), danger: true, at }))) return;
    busy = true;
    const els = action === "empty" ? PR.$$(".tb-c") : names.map((n) => PR.$$(".tb-c").find((x) => x.dataset.name === n)).filter(Boolean);
    const gone = action !== "restore" && PR.crumple ? PR.crumple(els) : null; if (!gone) els.forEach((x) => { const to = PR.$('#side [data-view="' + (one && one.kind === "note" ? "notes" : "all") + '"]'); if (PR.flyTo && to && els.length < 9) PR.flyTo(x, to); x.classList.add("bye"); });
    let locked = 0, err = "";
    try {
      if (action === "empty") { const r = await PR.api("/api/trash", { method: "POST", body: { action: "empty" } }); locked = (r && r.busy) || 0; items = []; }
      else for (const name of names) { try { const r = await PR.api("/api/trash", { method: "POST", body: { action, name } }); locked += (r && r.busy) || 0; items = items.filter((x) => x.name !== name); pick.delete(name); } catch (e) { err = e.message; } }
    } catch (e) { err = e.message; }
    if (gone) await Promise.race([gone, new Promise((r) => setTimeout(r, 430))]); busy = false;  // 揉成團就可以重畫清單了，往下掉的那一段自己演完
    if (err) PR.toast(esc(err)); else if (action === "restore") PR.toast(many ? t("已還原 {n} 項", { n: names.length }) : t("已恢复"), many || !one ? null : { label: t("打開"), fn: () => PR.navigate((one.kind === "note" ? "/note/" : "/read/") + one.id) }, 4000);
    else if (locked) PR.toast(t("已刪除。{n} 個檔案仍被其他程式使用，將於釋放後清除", { n: locked }), null, 5200);
    setTimeout(async () => { if (L.view === "trash") L.render(); await L.load(); if (action === "restore" && !err && L.view !== "trash") L.comeBack(names); }, action === "restore" && L.view !== "trash" ? 0 : 200);
  }
  PR.restoreTrash = async (name) => { if (!items) await load(); return act("restore", [name]); };
  L.PAGES.trash = { title: () => t("回收站"), render };
  L.openTrash = () => { q = ""; pick.clear(); items = null; L.goView("trash"); };
  const box = $("#list");
  box.addEventListener("click", (e) => {
    if (L.view !== "trash") return;
    const b = e.target.closest("[data-tr]"), c = e.target.closest(".tb-c"); if (!b && !c) return;
    e.stopPropagation(); const k = b ? b.dataset.tr : "pick", name = c && c.dataset.name;
    if (k === "pick") { if (pick.has(name)) pick.delete(name); else pick.add(name); return L.render(); }
    if (k === "all") { found().forEach((x) => pick.add(x.name));  // 只選看得到的：搜尋時全選，不會連沒列出來的一起刪掉
      return L.render(); } if (k === "none") { pick.clear(); return L.render(); }
    if (k === "empty") return act("empty", [], b); if (k === "restore-many") return act("restore", Array.from(pick), b); if (k === "purge-many") return act("purge", Array.from(pick), b);
    act(k, [name], b);
  }, true);
  box.addEventListener("input", (e) => { if (L.view === "trash" && e.target.closest(".tb-q")) { q = e.target.value; L.render(); } });
  $("#side").addEventListener("click", (e) => { if (e.target.closest("[data-trash]")) L.openTrash(); });
})(window.PR);
