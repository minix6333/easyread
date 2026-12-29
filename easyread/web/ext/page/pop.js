/* 擴充功能的門面：工具列按下去的小面板（popup.html）和整頁的「看過的論文」（shelf.html）。
   小面板：有沒有連上 FOLI、這一頁的論文（讀、加入）、最近看的幾篇、兩個開關。
   整頁：全部看過的，可以找、篩選、勾好幾篇一起加進文獻庫；上面那一格貼網址或 arXiv 編號就打開。 */
(function (PR) {
  "use strict";
  const t = PR.t, $ = PR.$, esc = PR.esc, ic = (n) => PR.icon(n, "sm"), body = document.body, pop = body.classList.contains("pop"), shelf = !!$("#grid");
  if (PR.translateDom) PR.translateDom(body);
  const api = (act, b) => fetch("/api/ext/" + act, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b || {}) }).then((r) => r.json());
  const ask = (m) => chrome.runtime.sendMessage(m);
  const away = $("#go");
  if (away) {  // 筆記、文獻庫裡的頁面：帶去程式
    const m = /^\/(note|read)\/([\w-]+)/.exec(location.pathname);
    away.href = m && m[1] === "read" ? "easyread://open?id=" + m[2] : "easyread://show";
    if (PR.flux) paintFlux();
    return;
  }
  let items = [], hello = {}, tab = "all", q = new URLSearchParams(location.search).get("q") || "", picked = new Set();

  /* ---------- 連線 ---------- */
  function link() {
    const e = $("#link"), on = hello.on;
    e.className = "link" + (on ? " on" : "");
    e.innerHTML = "<i></i>" + (on ? t("已連線到 FOLI") : t("FOLI 未執行")) + (on ? "" : '<a href="easyread://show">' + t("打開") + "</a>");
    e.title = on ? "FOLI " + hello.app.version : t("使用 AI 與加入文獻庫時需要");
  }
  const ago = (ms) => { const m = (Date.now() - ms) / 60000; return m < 1 ? t("剛剛") : m < 60 ? t("{n} 分鐘前", { n: Math.round(m) }) : m < 1440 ? t("{n} 小時前", { n: Math.round(m / 60) }) : t("{n} 天前", { n: Math.round(m / 1440) }); };
  const ring = (r) => '<svg class="rg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="7.5"/><circle class="v" cx="10" cy="10" r="7.5" pathLength="100" style="stroke-dasharray:' + Math.round(r * 100) + ' 200"/></svg>';
  const where = (d) => (d.where === "library" ? '<span class="wh lib" title="' + t("在文獻庫") + '">' + ic("check2") + "</span>" : d.pending ? '<span class="wh' + (d.failed ? " bad" : "") + '" title="' + (d.failed ? t("加入失敗：{msg}", { msg: esc(d.failed) }) : t("FOLI 開啟後加入")) + '">' + ic("clock") + "</span>" : '<button class="wh add" data-add="' + d.id + '" title="' + t("加入文獻庫") + '">' + ic("folderplus") + "</button>");
  const name = (d) => esc(d.title || (() => { try { return decodeURIComponent(new URL(d.url).pathname.split("/").pop()); } catch (e) { return d.url; } })());

  async function add(id, btn) {
    if (btn) { btn.classList.add("busy"); btn.innerHTML = '<i class="spin"></i>'; }
    const r = await api("add", { id }).catch((e) => ({ error: e.message }));
    if (r.error) PR.toast(t("加入失敗：{msg}", { msg: esc(r.error) }));
    else PR.toast(r.pending ? t("已排入佇列") : t("已加入文獻庫（含筆記）"));
    await load();
  }
  document.addEventListener("click", (e) => {
    const l = e.target.closest("a.row, a.cd"), d = l && items.find((x) => l.getAttribute("href") === "/read/" + x.id);
    if (!d || e.defaultPrevented || e.button || e.target.closest("button") || !navigator.onLine || !/^https?:/.test(d.url)) return;
    e.preventDefault(); ask({ foli: "open", url: d.url }).then(() => pop && window.close());
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-add]");
    if (b) { e.preventDefault(); e.stopPropagation(); return add(b.dataset.add, b); }
    const x = e.target.closest("[data-del]");
    if (x) { e.preventDefault(); e.stopPropagation(); return remove([x.dataset.del]); }
  }, true);
  async function remove(ids) {
    const n = items.filter((d) => ids.includes(d.id) && d.notes && d.where !== "library").reduce((a, d) => a + d.notes, 0);
    if (n && !(await PR.confirm({ title: t("將一併刪除 {n} 則筆記", { n }), body: t("尚未加入文獻庫，刪除後無法復原。"), ok: t("刪除"), danger: true }))) return;
    for (const id of ids) await api("forget", { id });
    picked.clear();
    await load();
  }

  /* ---------- 小面板 ---------- */
  async function here() {
    const box = $("#here"), [tabNow] = await chrome.tabs.query({ active: true, currentWindow: true }), url = (tabNow && tabNow.url) || "";
    const a = await ask({ foli: "about", url }).catch(() => ({}));
    if (a && a.paper && !a.inside) a.inside = !!((await chrome.tabs.sendMessage(tabNow.id, { foli: "inplace" }, { frameId: 0 }).catch(() => null)) || {}).on;  // 已經在用 FOLI 看（網址還是那篇論文的）
    if (!a || !a.paper) { box.innerHTML = ""; return; }
    const st = a.state || {};
    box.innerHTML = '<div class="hc"><small>' + t("這一頁") + "</small><b>" + esc(a.title || (tabNow.title || "").replace(/ · FOLI$/, "")) + '</b><div class="ha">' + (a.inside ? "" : '<button class="btn primary" data-go>' + ic("l-book-open") + (st.ratio > 0.02 ? t("繼續閱讀") : t("以 FOLI 開啟")) + "</button>") +
      (st.where === "library" ? '<span class="btn is-in">' + ic("check2") + t("在文獻庫") + "</span>" : st.where === "pending" ? '<span class="btn is-in">' + ic("clock") + t("等待 FOLI") + "</span>" : '<button class="btn" data-put>' + ic("folderplus") + t("加入文獻庫") + "</button>") + "</div></div>";
    if (a.inside && chrome.sidePanel) { const x = PR.el("button", { class: "btn" }, ic("globe") + t("外部 AI")); box.querySelector(".ha").append(x); x.addEventListener("click", () => { chrome.sidePanel.open({ windowId: tabNow.windowId }); window.close(); }); }
    const go = box.querySelector("[data-go]"), put = box.querySelector("[data-put]");
    if (go) go.addEventListener("click", async () => { await ask({ foli: "open", url: a.url, tab: tabNow.id }); window.close(); });
    if (put) put.addEventListener("click", async () => { put.innerHTML = '<i class="spin"></i>' + t("加入中"); const r = await ask({ foli: "add", url: a.url }); if (r.error) { PR.toast(esc(r.error)); return here(); } await load(); here(); });
  }
  function recent() {
    const box = $("#recent");
    if (!items.length) { box.innerHTML = '<div class="none">' + (PR.hasArt && PR.hasArt("docs") ? PR.art("docs") : "") + "<p>" + t("開啟任一 PDF 即可使用") + "</p></div>"; return; }
    box.innerHTML = items.slice(0, 6).map((d) => '<a class="row" href="/read/' + d.id + '" target="_blank"><img src="/p/' + d.id + '/cover.webp" alt=""><span class="tx"><b>' + name(d) + "</b><small>" + [esc((d.authors || "").split(",")[0]), d.year, ago(d.opened)].filter(Boolean).join(" · ") + "</small></span>" + (d.notes ? '<span class="nt">' + ic("note") + d.notes + "</span>" : "") + ring(d.ratio) + where(d) + "</a>").join("") +
      '<a class="all" href="/" target="_blank">' + t("瀏覽紀錄（{n}）", { n: items.length }) + ic("next") + "</a>";
  }

  /* ---------- 整頁 ---------- */
  const TABS = () => [["all", t("全部"), items.length], ["notes", t("有筆記"), items.filter((d) => d.notes).length], ["new", t("未加入"), items.filter((d) => d.where !== "library").length], ["library", t("在文獻庫"), items.filter((d) => d.where === "library").length]];
  function grid() {
    const s = q.trim().toLowerCase(), list = items.filter((d) => (tab === "all" || (tab === "notes" ? d.notes : tab === "library" ? d.where === "library" : d.where !== "library")) && (!s || (d.title + " " + d.authors + " " + d.url + " " + d.year).toLowerCase().includes(s)));
    $("#tabs2").innerHTML = TABS().map(([k, l, n]) => '<button data-t="' + k + '" class="' + (k === tab ? "on" : "") + '">' + l + "<i>" + n + "</i></button>").join("");
    $("#grid").innerHTML = list.length ? list.map((d) => '<a class="cd' + (picked.has(d.id) ? " picked" : "") + '" href="/read/' + d.id + '" data-id="' + d.id + '"><span class="cv"><img loading="lazy" src="/p/' + d.id + '/cover.webp" alt=""></span><span class="pk" data-pick="' + d.id + '">' + ic("check") + '</span><b>' + name(d) + "</b><small>" + [esc((d.authors || "").split(",").slice(0, 2).join(", ")), d.year].filter(Boolean).join(" · ") + '</small><span class="ft">' + ring(d.ratio) + "<i>" + (d.pages ? d.page + " / " + d.pages : "") + "</i>" + (d.notes ? '<span class="nt">' + ic("note") + d.notes + "</span>" : "") + '<span class="grow"></span><button class="wh del" data-del="' + d.id + '" title="' + t("移除") + '">' + ic("trash") + "</button>" + where(d) + "</span></a>").join("")
      : '<div class="none">' + (PR.art ? PR.art(s ? "search" : "docs") : "") + "<p>" + (s ? t("找不到「{q}」", { q: esc(q) }) : t("沒有瀏覽紀錄")) + "</p></div>";
    const b = $("#bar");
    b.hidden = !picked.size;
    if (picked.size) b.innerHTML = "<b>" + t("已選取 {n} 篇", { n: picked.size }) + '</b><button class="btn primary" data-b="add">' + ic("folderplus") + t("加入文獻庫") + '</button><button class="btn" data-b="del">' + ic("trash") + t("移除") + '</button><button class="btn icon" data-b="x">' + ic("x") + "</button>";
  }
  function welcome() {
    if (!/hello=1/.test(location.search)) return;
    $("#hello").innerHTML = '<div class="wl"><h2>' + t("已安裝") + "</h2><ol><li><b>" + t("開啟任一 PDF") + "</b><span>" + t("支援 arXiv、OpenReview 與期刊網站。") + "</span></li><li><b>" + t("按「加入 FOLI」以儲存") + "</b><span>" + t("加入文獻庫並保留畫線、筆記與對話。") + "</span></li><li><b>" + t("將 FOLI 固定於工具列") + "</b><span>" + t("開啟瀏覽器右上角的擴充功能選單，將 FOLI 固定於工具列。") + '</span></li></ol><a class="btn primary" href="/open?https://arxiv.org/pdf/1706.03762">' + ic("l-book-open") + t("開啟範例") + "</a></div>";
  }
  if (shelf) {
    $("#q .ic").innerHTML = ic("search");
    const inp = $("#q input");
    inp.value = q;
    inp.addEventListener("input", () => { q = inp.value; grid(); });
    $("#q").addEventListener("submit", (e) => { e.preventDefault(); const v = inp.value.trim(), m = /^(?:arxiv:)?(\d{4}\.\d{4,5}(?:v\d+)?)$/i.exec(v); if (m) location.href = "/open?https://arxiv.org/pdf/" + m[1]; else if (/^https?:\/\//.test(v)) location.href = "/open?" + v; });
    document.addEventListener("click", async (e) => {
      const tb = e.target.closest("[data-t]"); if (tb) { tab = tb.dataset.t; return grid(); }
      const pk = e.target.closest("[data-pick]"); if (pk) { e.preventDefault(); const id = pk.dataset.pick; if (picked.has(id)) picked.delete(id); else picked.add(id); return grid(); }
      const b = e.target.closest("[data-b]"); if (!b) return;
      if (b.dataset.b === "x") picked.clear();
      if (b.dataset.b === "del") return remove([...picked]);
      if (b.dataset.b === "add") { const ids = [...picked].filter((id) => (items.find((d) => d.id === id) || {}).where !== "library"); b.innerHTML = '<i class="spin"></i>'; let n = 0; for (const id of ids) { const r = await api("add", { id }).catch(() => ({ error: 1 })); if (!r.error) n++; } picked.clear(); await load(); return PR.toast(t("已加入 {n} 篇", { n })); }
      grid();
    });
    inp.focus();
  }

  /* ---------- 開關 ---------- */
  async function opts() {
    const s = await api("settings"), sw = (k, on, l, sub) => '<label class="xs"><span><b>' + l + "</b>" + (sub ? "<small>" + sub + "</small>" : "") + '</span><input type="checkbox" class="switch" data-o="' + k + '"' + (on ? " checked" : "") + "></label>";
    $("#opts").innerHTML = sw("auto", s.auto, t("PDF 用 FOLI 打開"), s.skip.length ? t("除了 {n} 個網站", { n: s.skip.length }) : "") + sw("chips", s.chips, t("連結旁的按鈕")) + (shelf && s.skip.length ? '<div class="skips">' + s.skip.map((h) => "<span>" + esc(h) + '<button data-unskip="' + esc(h) + '">' + ic("x") + "</button></span>").join("") + "</div>" : "");
  }
  $("#opts").addEventListener("change", async (e) => { const k = e.target.dataset.o; if (k) { await api("settings", { set: { [k]: e.target.checked } }); opts(); } });
  $("#opts").addEventListener("click", async (e) => { const b = e.target.closest("[data-unskip]"); if (b) { await api("skip", { host: b.dataset.unskip, on: false }); opts(); } });

  function paintFlux() {
    const root = document.documentElement;
    PR.flux.mount(document.body);
    const k = PR.look();
    PR.flux.mode("still");
    PR.flux.tune(root.dataset.tune ? k.tune : null);
    PR.flux.set(root.dataset.flux || "", root.dataset.theme === "dark", { instant: true });
  }
  async function load() {
    items = (await api("recent")).items || [];
    if (pop) recent(); else grid();
  }
  (async () => {
    if (shelf && PR.flux) paintFlux();
    if (shelf) welcome();
    load(); opts();
    if (pop) here();
    hello = await api("hello").catch(() => ({}));
    link();
    if (hello.on) { const r = await api("flush"); if (r.added) { PR.toast(t("已加入 {n} 篇", { n: r.added })); load(); } }
  })();
  if (navigator.serviceWorker) navigator.serviceWorker.addEventListener("message", (e) => { const m = e.data || {}; if (m.foli === "app") { hello.on = m.on; api("hello").then((h) => { hello = h; link(); }); } if (m.foli === "where" || m.foli === "meta") load(); });
})(window.PR);
