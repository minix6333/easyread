/* 在瀏覽器裡讀的這一頁多出來的東西（閱讀介面本身和程式同一份）：
   - 右上「加入 FOLI」：一按就加，畫的線、寫的筆記、和 AI 的對話一起過去；程式沒開就先記著，打開時自動加。已經在文獻庫：點了在 FOLI 開啟；
   - 左上 FOLI 標誌：看過的論文、這一篇的介紹頁、引用、改用瀏覽器原本的檢視器、這個網站不要用 FOLI 開；
   - 開得慢時的載入畫面、開不了時說清楚為什麼、下一步能做什麼；有密碼的 PDF 就地輸入；
   - AI 要開著 FOLI 才能用：沒連上時面板裡一張卡片，一按打開，連上了自己繼續。
   背景（bg.js）說的話（下載進度、標題查到了、加好了、連上了）從 PR.xt.take 進來。 */
(function (PR) {
  "use strict";
  const X = PR.xt, t = PR.t, $ = PR.$, ic = (n, c) => PR.icon(n, c || "sm"), body = document.body, S = PR.state;
  const api = (act, b) => fetch("/api/ext/" + act, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b || {}) }).then((r) => r.json());
  const key = () => PR.pid || X.key;
  X.api = api;
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch (e) { return ""; } };
  let info = null;

  /* ---------- 上面那一排 ---------- */
  const home = $("#backBtn");
  if (home) {
    const b = PR.el("button", { class: "btn icon xt-home", id: "xtHome", "aria-haspopup": "menu", title: "FOLI" }, '<i class="xt-mark"></i>');
    home.replaceWith(b);
    b.addEventListener("click", (e) => { e.stopPropagation(); homeMenu(b); });
  }
  const add = PR.el("button", { class: "btn xt-add", id: "xtAdd" }, '<i class="xt-ic">' + ic("folderplus") + '</i><span class="xt-tx">' + t("加入 FOLI") + "</span>");
  const dock = PR.el("button", { class: "btn icon", id: "xtDock", title: t("外部 AI：ChatGPT、Claude、Gemini…") }, PR.icon("globe"));
  const group = $(".topbar .bar-group");
  group.before(add);
  group.after(dock);
  const leave = () => (outer() && outer().leave) || { native: (url) => api("native", { key: X.key, url }) }, again = () => window.parent.location.reload();
  const outer = () => { try { return window.parent !== window && window.parent.PR; } catch (e) { return null; } };
  dock.addEventListener("click", () => { const o = outer(); if (o && o.side) o.side.toggle(); });  // 瀏覽器的側邊欄（page/shell.js）
  add.addEventListener("click", (e) => {
    e.stopPropagation();
    if (info && info.where === "library") return PR.menu(add, [
      { label: t("在 FOLI 開啟"), icon: "linkout", fn: () => openApp(key()) },
      { label: t("分類"), icon: "tag", sub: tagItems() },
    ]);
    if (info && info.pending) return PR.menu(add, [{ label: t("開啟 FOLI 並加入"), icon: "linkout", fn: () => launch() }, { label: t("取消加入"), icon: "x", fn: async () => { await api("cancel", { key: key() }); refresh(); } }]);
    doAdd();
  });
  function openApp(id, page) { const a = PR.el("a", { href: "easyread://open?id=" + id + "&page=" + (page || (PR.pdfPage && PR.pdfPage()) || 1) }); document.body.append(a); a.click(); a.remove(); }
  X.openApp = openApp;  // 文獻庫裡的別份文件：在程式裡開（related.js）
  /* 打開 FOLI：連上之後 bg.js 會說一聲（{foli:"app"}） */
  let waiting = 0;
  function launch() {
    const a = PR.el("a", { href: "easyread://show" });
    document.body.append(a); a.click(); a.remove();
    clearInterval(waiting);
    let n = 0;
    waiting = setInterval(async () => { n++; const r = await api("hello").catch(() => ({})); if (r.on || n > 60) { clearInterval(waiting); if (r.on) { gate(true); refresh(); api("flush").then((x) => x.added && refresh()); } } }, 1000);
  }
  X.launch = launch;
  const tagItems = () => {
    const have = new Set((info && info.tags) || []), all = [...new Set([...((info && info.app && info.app.tags) || []), ...have])];
    return all.map((x) => ({ label: x, icon: "folder", checked: have.has(x), fn: async () => { await api("add", { key: key(), tags: [x] }); PR.toast(t("已加入「{x}」", { x: PR.esc(x) })); refresh(); } }));
  };
  async function doAdd(tags) {
    if (add.classList.contains("busy")) return;
    state("busy");
    const page = PR.pageNodes && PR.pageNodes()[(PR.pdfPage ? PR.pdfPage() : 1) - 1], from = page && page.img;
    try {
      if (PR.flush) await PR.flush();  // 剛寫的先存進去
      const fly = from && PR.flyTo ? PR.flyTo(from, add, { copy: true }) : null, r = await api("add", { key: key(), tags });
      await fly;
      if (r.error) throw new Error(r.error);
      await refresh();
      if (r.pending) return PR.toast(t("已排入佇列，FOLI 開啟後自動加入"), { label: t("打開 FOLI"), fn: launch }, 7000);
      if (PR.burst) PR.burst(add);
      const tagsLeft = tagItems();
      const at = PR.pageNodes && PR.pageNodes()[(PR.pdfPage ? PR.pdfPage() : 1) - 1];
      if (at && PR.flyTo) PR.flyTo(at.node, add);  // 眼前這一頁飛進按鈕
      PR.toast(r.new === false ? t("文獻庫已有這份文件，筆記已合併") : t("已加入文獻庫"), { label: tagsLeft.length ? t("加入分類…") : t("在 FOLI 開啟"), fn: () => (tagsLeft.length ? PR.menu(add, tagItems()) : openApp(key())) }, 6000);
    } catch (e) { state(""); PR.toast(t("加入失敗：{msg}", { msg: PR.esc(e.message === "FOLI_OFF" ? t("FOLI 未執行") : e.message) })); refresh(); }
  }
  X.add = doAdd;
  function state(s) {
    const map = { "": ["folderplus", t("加入 FOLI"), t("加入文獻庫（含畫線與筆記）")], busy: ["spin", t("加入中"), ""], library: ["check2", t("在文獻庫"), t("已在 FOLI，變更會同步")], pending: ["clock", t("等待 FOLI"), t("FOLI 開啟後自動加入文獻庫")] }[s];
    add.className = "btn xt-add" + (s ? " " + s : "");
    add.title = map[2];
    add.innerHTML = '<i class="xt-ic">' + (map[0] === "spin" ? '<i class="spin"></i>' : ic(map[0])) + '</i><span class="xt-tx">' + map[1] + "</span>";
  }
  let told = false;
  async function refresh(force) {
    const r = await api("info", { key: key(), force: !!force }).catch(() => null);
    if (!r || r.error) return;
    info = X.info = r;
    X.where = r.where;
    state(r.where === "library" ? "library" : r.pending ? "pending" : "");
    gate(r.on);
    if (r.newer && !told) {  // 網站上換過檔案了：舊的那一份和上面的筆記都還在，要不要換由人決定
      told = true;
      PR.toast(t("網站上的檔案已更新"), { label: t("開啟新版"), fn: async () => { const d = await api("switch", { id: r.id }); if (d.id) window.parent.location.href = "/read/" + d.id; } }, 12000);
    }
  }
  X.refresh = refresh;

  function bib() {
    const m = (info && info.meta) || S.paper.meta || {}, who = String(m.authors || "").split(/,\s*/).filter(Boolean), last = (who[0] || "anon").split(" ").pop().toLowerCase().replace(/[^a-z]/g, ""), word = (String(m.title_en || "").match(/[A-Za-z]{4,}/) || ["paper"])[0].toLowerCase();
    const ax = String(m.arxiv || "").replace(/^arXiv:/i, "").replace(/v\d+$/, ""), rows = [["title", "{" + (m.title_en || "") + "}"], ["author", who.join(" and ")], [ax ? "journal" : "booktitle", ax ? "arXiv preprint arXiv:" + ax : m.venue || ""], ["year", m.year || ""], ["doi", m.doi || ""], ["url", (info && info.landing) || (info && info.url) || ""]];
    return "@" + (ax ? "article" : "inproceedings") + "{" + last + (m.year || "") + word + ",\n" + rows.filter((r) => r[1]).map(([k, v]) => "  " + k + " = {" + v + "}").join(",\n") + "\n}";
  }
  function homeMenu(at) {
    const url = (info && info.url) || "", h = host(url), m = (info && info.meta) || {};
    const copy = (s, say) => navigator.clipboard.writeText(s).then(() => PR.toast(say));
    PR.menu(at, [
      { label: t("瀏覽紀錄"), icon: "history", fn: () => window.open("/", "_blank") },
      info && info.landing && { label: t("論文頁面"), icon: "linkout", fn: () => window.open(info.landing, "_blank", "noopener") },
      "-",
      { label: t("複製連結"), icon: "link", fn: () => copy(url, t("已複製連結")) },
      m.title_en && { label: t("複製 BibTeX"), icon: "quote", fn: () => copy(bib(), t("已複製 BibTeX")) },
      { label: t("下載 PDF"), icon: "download", fn: () => { const a = PR.el("a", { href: "/p/" + key() + "/source.pdf", download: (m.title_en || "paper").replace(/[\\/:*?"<>|]+/g, " ").slice(0, 80) + ".pdf" }); a.click(); } },
      "-",
      { label: t("改用瀏覽器原本的檢視器"), icon: "browser", fn: () => leave().native(url) },
      h && { label: t("不使用 FOLI 開啟 {h} 的 PDF", { h }), icon: "eyeoff", fn: async () => { await api("skip", { host: h, on: true }); PR.toast(t("{h} 的 PDF 將以瀏覽器開啟", { h: PR.esc(h) }), { label: t("还原"), fn: () => api("skip", { host: h, on: false }) }, 6000); } },
      "-",
      { label: info && info.on ? t("前往 FOLI") : t("打開 FOLI"), icon: "home", fn: launch },
    ].filter(Boolean), { align: "left" });
  }

  /* ---------- 載入中、開不了 ---------- */
  let load = null, slow = 0;
  function loader() {
    if (load) return load;
    load = PR.el("div", { id: "xtload" }, '<div class="xt-ld"><svg class="xt-lr" viewBox="0 0 64 64"><circle cx="32" cy="32" r="27"/><circle class="v" cx="32" cy="32" r="27" pathLength="100"/></svg><i class="xt-mark"></i><b></b><small></small></div>');
    body.append(load);
    requestAnimationFrame(() => load && load.classList.add("open"));
    return load;
  }
  const mb = (n) => (n / 1048576).toFixed(n < 10485760 ? 1 : 0) + " MB";
  function progress(got, total, url) {
    const l = loader(), v = l.querySelector(".v");
    l.classList.toggle("any", !total);
    v.style.strokeDasharray = (total ? Math.max(3, Math.min(100, (got / total) * 100)) : 26) + " 200";
    l.querySelector("b").textContent = host(url || "") || t("正在打開");
    l.querySelector("small").textContent = got ? mb(got) + (total ? " / " + mb(total) : "") : t("正在連線");
  }
  const done = () => { clearTimeout(slow); if (load) { const l = load; load = null; l.classList.remove("open"); setTimeout(() => l.remove(), 260); } };
  if (X.key && body.classList.contains("rd-loading")) {
    slow = setTimeout(async () => { const j = await api("job", { key: X.key }).catch(() => ({})); if (body.classList.contains("rd-loading") && !j.error) progress(j.got || 0, j.total || 0, j.url); }, 420);  // 很快就開好的不要閃一下
    PR.on("pages-built", done);
  }
  const WHY = {
    html: ["lock", t("這個網址給的是網頁，不是 PDF"), t("可能需要登入或手動下載。")],
    http: ["alertc", t("網站拒絕存取"), ""], network: ["wifioff", t("無法連線到網站"), t("請檢查網路連線。")],
    format: ["alertc", t("這個檔案不是 PDF"), ""], password: ["lock", t("這份 PDF 需要密碼"), ""], gone: ["alertc", t("找不到這份 PDF"), t("檔案可能已移除。")],
    changed: ["alertc", t("網站已有新版本"), t("目前筆記屬於舊版，請從原連結開啟新版。")], unknown: ["alertc", t("不認得這個網址"), t("請從原網頁重新開啟。")], open: ["alertc", t("無法開啟這份 PDF"), t("檔案可能已損毀。")],
  };
  function fail(code, status, url) {
    done();
    const w = WHY[code] || WHY.open, h = host(url || "");
    const card = PR.el("div", { class: "xt-fail" }, '<div class="xt-bx"><span class="xt-bi">' + PR.icon(PR.hasIcon(w[0]) ? w[0] : "alertc") + "</span><h2>" + w[1] + (status ? " <em>" + status + "</em>" : "") + "</h2><p>" + (w[2] || (h ? PR.esc(h) : "")) + "</p>" +
      (code === "password" ? '<form class="xt-bp"><input class="input" type="password" autocomplete="off" placeholder="' + t("密碼") + '"><button class="btn primary">' + t("打開") + "</button></form>" : "") +
      '<div class="xt-ba"><button class="btn' + (code === "password" ? "" : " primary") + '" data-xf="native">' + t("用瀏覽器打開") + '</button><button class="btn" data-xf="retry">' + t("再試一次") + '</button><button class="btn" data-xf="shelf">' + t("瀏覽紀錄") + "</button></div></div>");
    $("#paper").replaceChildren();
    body.append(card);
    body.classList.add("xt-failed");
    card.addEventListener("click", async (e) => {
      const b = e.target.closest("[data-xf]"); if (!b) return;
      if (b.dataset.xf === "native") return leave().native(url);
      if (b.dataset.xf === "shelf") return void window.open("/", "_blank");
      await api("retry", { key: X.key }); again();
    });
    const f = card.querySelector("form");
    if (f) { f.querySelector("input").focus(); f.addEventListener("submit", async (e) => { e.preventDefault(); const r = await api("password", { key: X.key, password: f.querySelector("input").value }); if (r.ok) return again(); f.classList.remove("no"); void f.offsetWidth; f.classList.add("no"); card.querySelector("p").textContent = t("密碼不正確"); f.querySelector("input").select(); }); }
  }
  /* 閱讀頁自己讀不到時只會寫一行字：換成看得懂的卡片。這支比 main.js 晚跑，可能在這之前就已經失敗了 */
  async function why() {
    const r = await fetch("/api/p/" + X.key + "/state", { cache: "no-store" }).then((x) => x.json()).catch(() => ({})), j = await api("job", { key: X.key }).catch(() => ({}));
    fail(r.code || (j.error && j.error.code) || "open", r.status || (j.error && j.error.status) || 0, j.url || r.url);
  }
  if (PR.loadError) why(); else PR.on("load-failed", why);

  /* ---------- AI 要開著 FOLI ---------- */
  function gate(on) {
    X.on = !!on;
    body.classList.toggle("xt-off", !on);
    for (const id of ["#chatpanel", "#guidepanel"]) {
      const p = $(id), old = p && p.querySelector(":scope > .xt-need");
      if (!p) continue;
      if (on) { if (old) old.remove(); continue; }
      if (old) continue;
      const c = PR.el("div", { class: "xt-need" }, '<i class="xt-mark lg"></i><h3>' + t("AI 位於 FOLI") + "</h3><p>" + t("開啟 FOLI 以使用 AI。") + '</p><button class="btn primary" data-xn="go">' + t("打開 FOLI") + '</button><button class="btn" data-xn="ext">' + ic("globe") + t("使用 ChatGPT、Claude") + "</button>");
      p.append(c);
      if (!p._keep) { p._keep = new MutationObserver(() => { if (!X.on && !p.querySelector(":scope > .xt-need")) p.append(c); }); p._keep.observe(p, { childList: true }); }  // 面板重畫時會把它清掉
      c.addEventListener("click", (e) => { const b = e.target.closest("[data-xn]"); if (!b) return; if (b.dataset.xn === "go") { b.classList.add("busy"); b.innerHTML = '<i class="spin"></i>' + t("等待 FOLI"); launch(); } else { const o = outer(); if (o && o.side) o.side.toggle(true); } });
    }
    if (on && PR.chatModel && PR.chatModel.reload && !X.gated) { X.gated = true; }
  }

  /* ---------- 背景說的話 ---------- */
  function title(meta) {
    if (!S.paper) return;
    Object.assign(S.paper.meta, meta);
    const s = S.paper.meta.title_en || "";
    if (s) { document.title = s + " · FOLI"; $(".bar-title").textContent = s; }
    if (PR.renderDrawer && (body.classList.contains("nav-open") || body.classList.contains("drawer-open"))) PR.renderDrawer();
    if (PR.emit) PR.emit("xt-meta");
  }
  X.take = function (m) {
    if (m.foli === "progress") { if (m.key === X.key && (load || body.classList.contains("rd-loading")) && load) progress(m.got, m.total, load.querySelector("b").textContent && "https://" + load.querySelector("b").textContent); return; }
    if (m.id && m.id !== PR.pid) return;
    if (m.foli === "meta") return title(m.meta);
    if (m.foli === "remote") return PR.poll && PR.poll();
    if (m.foli === "newer") return refresh();
    if (m.foli === "where") { const was = info && info.pending; return refresh().then(() => { if (was && info && info.where === "library") { if (PR.burst) PR.burst(add); PR.toast(t("已加入文獻庫（含筆記）"), { label: t("在 FOLI 開啟"), fn: () => openApp(key()) }, 6000); } }); }  // 先記著的那一份，FOLI 打開後加進去了
    if (m.foli === "app") { gate(m.on); if (m.on) refresh(true); }
  };
  PR.on("pages-built", () => { setTimeout(() => refresh(), 60); });
  X.queue.splice(0).forEach(X.take);

  /* 用不到的：譯文、文章模式、複習卡、術語、錄音（樣式在 viewer.css 收掉；這裡是要動到程式的） */
  if (PR.features) { Object.assign(PR.features, { edit: false, en: false, retranslate: false }); }
  PR.canTranslate = () => false;
  document.addEventListener("keydown", (e) => {  // 只有程式才有的快捷鍵：不要按了沒反應
    if (e.metaKey || e.ctrlKey || e.altKey || (e.target.closest && e.target.closest("input, textarea, [contenteditable]"))) return;
    const a = PR.keyAction && PR.keyAction(e.key.toLowerCase());
    if (["layout", "pages", "mode", "gist", "edit", "redo"].includes(a)) { e.stopImmediatePropagation(); }
  }, true);
})(window.PR);
