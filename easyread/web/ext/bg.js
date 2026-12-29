/* 擴充功能的背景：一台放在瀏覽器裡的小 FOLI（回答閱讀頁要的東西，lib/api.js），加上和網頁、分頁、選單打交道的部分。 */
import * as api from "./lib/api.js";
import * as docs from "./lib/docs.js";
import * as link from "./lib/link.js";
import * as nav from "./lib/nav.js";
import * as sites from "./lib/sites.js";
import * as db from "./lib/db.js";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
const CSP = "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'";
const page = async (name) => new Response(await (await fetch(chrome.runtime.getURL(name))).text(), { headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": CSP, "Cache-Control": "no-store" } });

self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (u.origin !== self.location.origin) return;
  const p = u.pathname;
  if (p.startsWith("/api/") || p.startsWith("/p/") || p === "/webimg" || p.startsWith("/backdrop")) return e.respondWith(api.handle(e.request, u));
  if (p === "/open") return e.respondWith(enter(u));
  if (p.startsWith("/read/")) return e.respondWith(page(u.searchParams.has("in") ? "reader.html" : "frame.html"));  // 外殼（右邊放得下外部 AI）和裡面那一格
  if (p.startsWith("/note/") || p === "/library") return e.respondWith(page("away.html"));  // 程式裡才有的頁面：帶去那邊
  if (p === "/") return e.respondWith(page("shelf.html"));
});
/* 從網頁點過來的：網址接在問號後面，原樣（不編碼）。先開始抓 PDF，再把畫面換成閱讀頁——兩件事同時進行 */
async function enter(u) {  // 也可能是原本那個 PDF 分頁裡的一格（inplace.js）
  const url = sites.pdfUrl(u.href.slice(u.href.indexOf("?") + 1).replace(/^u=/, "").replace(/^(https?)%3A/i, (m, s) => s + ":")), clean = url.replace(/#.*$/, "");
  if (!/^https?:\/\//.test(clean)) return page("shelf.html");
  const key = await docs.keyOf(clean), kv = await db.get("kv", "url:" + key);
  docs.start(key, clean);
  return Response.redirect(self.location.origin + "/read/" + ((kv && kv.id && (await db.hasPdf(kv.id)) && kv.id) || key) + u.hash, 302);
}

/* ---------- 閱讀頁叫的：要動到分頁、視窗的 ---------- */
Object.assign(api.acts, {
  /* 擴充功能自己的分頁要改用瀏覽器原本的：把這個分頁帶去那份 PDF 的網址，跟 inplace.js 說這一次不要換 */
  async native(b) { const kv = b.url ? b : await db.get("kv", "url:" + b.key), rec = b.id && (await docs.record(b.id)), url = b.url || (rec && rec.url) || (kv && kv.url), [tab] = await chrome.tabs.query({ active: true, currentWindow: true }); if (url && tab) await goPdf(tab.id, url, "native"); return { ok: !!url }; },
  async settings(b) { if (b.set) { await chrome.storage.local.set(b.set); await nav.apply(); if (b.set.embed) await nav.embeds(); } return nav.settings(); },
  clean: async () => { let n = 0; for (const d of await db.all("docs")) if (!db.mustKeep(d) && d.url && (await db.hasPdf(d.id))) { await db.dropPdf(d.id); n++; } return { n }; },  // PDF 檔清掉（打開時照網址再抓），筆記留著。有筆記又還沒進文獻庫的不清：檔案沒了就看不到那些筆記
  async skip(b) { const s = await nav.settings(), h = b.host; await chrome.storage.local.set({ skip: b.on ? [...new Set([...s.skip, h])] : s.skip.filter((x) => x !== h) }); await nav.apply(); return nav.settings(); },
  embed: (b) => nav.allowEmbed(b.host),
  async aiwindow(b) {  // 外部 AI 開成旁邊的一個視窗（嵌不進來的網站）；記著是哪一頁開的，那個視窗裡的 guest.js 才連得回來
    let w = await chrome.windows.get(b.win || chrome.windows.WINDOW_ID_CURRENT);
    if (w.state === "maximized" || w.state === "fullscreen") w = await chrome.windows.update(w.id, { state: "normal" }).then(() => chrome.windows.get(w.id));
    // 兩個視窗並排，都不超出螢幕（瀏覽器不准開在看不到的地方，會整個開不成）
    const s = b.screen || { l: w.left, t: w.top, w: w.width, h: w.height }, L = Math.max(s.l, Math.min(w.left, s.l + s.w - 760)), T0 = Math.max(s.t, w.top), right = Math.min(s.l + s.w, Math.max(L + 900, w.left + w.width)), all = right - L, H = Math.min(w.height, s.t + s.h - T0);
    const W = Math.round(Math.min(560, Math.max(400, all * 0.36)));
    await chrome.windows.update(w.id, { left: L, top: T0, width: all - W, height: H }).catch(() => {});
    const at = { left: right - W, top: T0, width: W, height: H }, x = await chrome.windows.create({ type: "popup", url: b.url, ...at }).catch(() => chrome.windows.create({ type: "popup", url: b.url, width: W, height: H }));
    const tab = x.tabs && x.tabs[0] && x.tabs[0].id, wins = (await chrome.storage.session.get("wins")).wins || {};
    wins[tab] = b.viewer;
    await chrome.storage.session.set({ wins });
    return { id: x.id, tab };
  },
});

/* ---------- 網頁那邊（site.js）、彈出面板叫的 ---------- */
chrome.runtime.onMessage.addListener((m, from, reply) => {
  (async () => {
    if (m.foli === "guest") { const wins = (await chrome.storage.session.get("wins")).wins || {}; return { viewer: (from.tab && wins[from.tab.id]) || 0 }; }
    if (m.foli === "hint") { if (m.meta) docs.hints.set(sites.same(m.url), Object.assign({}, docs.hints.get(sites.same(m.url)), m.meta)); return {}; }
    if (m.foli === "prefetch") {  // 滑鼠停在 PDF 連結上：先抓，點下去就開
      const url = sites.pdfUrl(m.url), key = await docs.keyOf(url);
      if (m.meta) docs.hints.set(sites.same(url), m.meta);
      const c = navigator.connection;
      if (!(c && (c.saveData || /2g/.test(c.effectiveType || "")))) docs.start(key, url);
      return {};
    }
    if (m.foli === "known") return known(m.urls);
    if (m.foli === "form") return { form: !!(from.tab && forms.has(from.tab.id)) };
    if (m.foli === "try") return docs.start(await docs.keyOf(m.url), m.url, { retry: true }).done.then(() => ({ ok: true }), () => ({ ok: false }));
    if (m.foli === "about") {  // 彈出面板：這一頁是不是論文、看過沒
      const x = new RegExp("^" + self.location.origin + "/read/([^/?#]+)").exec(m.url);
      if (x) { const id = await docs.resolve(x[1]).catch(() => ""), d = id && (await docs.record(id)); return d ? { paper: true, inside: true, url: d.url, title: (d.meta || {}).title_en, state: { where: d.pending ? "pending" : d.where, ratio: d.ratio } } : {}; }
      const url = sites.pdfUrl(m.url), h = docs.hints.get(sites.same(url)) || {}, paper = sites.isPdfUrl(url) || !!h.pdf;
      return paper ? { paper, url: h.pdf || url, title: h.title_en || "", state: (await known([m.url]))[m.url] || {} } : {};
    }
    if (m.foli === "open") { const url = sites.pdfUrl(m.url); if (m.tab || (m.here && from.tab)) await goPdf(m.tab || from.tab.id, url, "foli"); else await goPdf(0, url, "foli", from.tab ? from.tab.index + 1 : undefined, from.tab && from.tab.windowId); return {}; }
    if (m.foli === "stuck") { if (from.tab) await chrome.tabs.update(from.tab.id, { url: chrome.runtime.getURL("open") + "?" + m.url }); return {}; }  // 那一頁放不進東西（沙箱）：改開擴充功能自己的頁面
    if (m.foli === "add") {
      const url = sites.pdfUrl(m.url), key = await docs.keyOf(url);
      if (m.meta) docs.hints.set(sites.same(url), m.meta);
      const id = await docs.start(key, url, { retry: true }).done, r = await docs.add(id, { tags: m.tags });
      return { id, pending: !!r.pending, where: r.where || "", fresh: r.new };
    }
    if (m.foli === "settings") return nav.settings();
    return {};
  })().then(reply, (e) => reply({ error: String(e.message || e), code: e.code || "" }));
  return true;
});
/* 打開一份 PDF：到它自己的網址，inplace.js 在那裡換成 FOLI（how: "foli"，就算自動打開關著）或這一次不要換（"native"） */
async function goPdf(tab, url, how, index, windowId) {
  await chrome.storage.local.set({ once: { url: url.replace(/#.*$/, ""), at: Date.now(), how } });
  if (tab) { const t = await chrome.tabs.get(tab).catch(() => null); if (t && (t.url || "").replace(/#.*$/, "") === url.replace(/#.*$/, "")) return chrome.tabs.reload(tab); return chrome.tabs.update(tab, { url }); }
  return chrome.tabs.create({ url, index, windowId });
}
/* 網址看得出是 PDF 的：分頁一開始往那裡去就先抓，不用等網站回答完 */
chrome.webNavigation.onBeforeNavigate.addListener(async (d) => {
  if (d.frameId !== 0 || !sites.isPdfUrl(d.url)) return;
  const s = await nav.settings(); if (!s.auto || s.skip.includes(new URL(d.url).hostname.replace(/^www\./, ""))) return;
  const url = d.url.replace(/#.*$/, ""); docs.start(await docs.keyOf(url), url);
});
/* 用表單送出才產生的 PDF（報表、收據、有些期刊的下載鈕）：重抓一次不一定還是它，要先試抓，是 PDF 才換成 FOLI */
const forms = new Map();
chrome.webNavigation.onCommitted.addListener((d) => { if (d.frameId !== 0) return; if (d.transitionType === "form_submit") forms.set(d.tabId, d.url); else forms.delete(d.tabId); });
/* 這些連結哪些已經在文獻庫、哪些在瀏覽器裡看過 */
async function known(urls) {
  const lib = await docs.library(), mine = await docs.recent(), out = {}, byUrl = new Map(mine.map((d) => [sites.same(d.url), d]));
  for (const u of urls.slice(0, 200)) {
    const ax = sites.arxivId(u).replace(/v\d+$/, ""), m = byUrl.get(sites.same(sites.pdfUrl(u))), id = (ax && lib.arxiv[ax]) || lib.urls[u] || (m && m.where === "library" && m.id);
    if (id) out[u] = { where: "library", id };
    else if (m) out[u] = { where: m.pending ? "pending" : "seen", id: m.id, notes: m.notes, ratio: m.ratio };
  }
  return out;
}

/* ---------- 右鍵選單、網址列、定時 ---------- */
const T = (k, ...a) => chrome.i18n.getMessage(k, a) || k;
chrome.runtime.onInstalled.addListener(async (d) => {
  await nav.apply();
  await chrome.contextMenus.removeAll();
  chrome.contextMenus.create({ id: "open", title: T("menuOpen"), contexts: ["link"] });
  chrome.contextMenus.create({ id: "add", title: T("menuAdd"), contexts: ["link"] });
  chrome.contextMenus.create({ id: "here", title: T("menuHere"), contexts: ["page"], documentUrlPatterns: ["*://*.arxiv.org/*", "*://openreview.net/*", "*://*/*.pdf*"] });
  chrome.contextMenus.create({ id: "shelf", title: T("menuShelf"), contexts: ["action"] });
  if (d.reason === "install") chrome.tabs.create({ url: chrome.runtime.getURL("/") + "?hello=1" });
});
chrome.contextMenus.onClicked.addListener(async (i, tab) => {
  const go = (u) => goPdf(0, sites.pdfUrl(u), "foli", tab ? tab.index + 1 : undefined, tab && tab.windowId);
  if (i.menuItemId === "open") go(i.linkUrl);
  else if (i.menuItemId === "here") go(i.pageUrl);
  else if (i.menuItemId === "shelf") chrome.tabs.create({ url: chrome.runtime.getURL("/") });
  else if (i.menuItemId === "add") {
    await badge("…");
    try { const url = sites.pdfUrl(i.linkUrl), id = await docs.start(await docs.keyOf(url), url, { retry: true }).done, r = await docs.add(id); await badge(r.pending ? "⏳" : "✓", 2500); } catch (e) { await badge("!", 4000); }
  }
});
async function badge(text, ms) { await chrome.action.setBadgeBackgroundColor({ color: "#6d6cf6" }); await chrome.action.setBadgeText({ text }); if (ms) setTimeout(() => chrome.action.setBadgeText({ text: "" }), ms); }

const esc = (s) => String(s).replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" })[c]);
chrome.omnibox.onInputChanged.addListener(async (q, give) => {
  const s = q.trim().toLowerCase(), mine = (await docs.recent()).filter((d) => (d.title + " " + d.authors).toLowerCase().includes(s)).slice(0, 5).map((d) => ({ content: "read:" + d.id, description: esc(d.title || d.url) + " <dim>" + esc([d.authors.split(",")[0], d.year].filter(Boolean).join(" · ")) + "</dim>" }));
  const lib = s.length > 1 && (await link.hello()) ? ((await link.json("/api/library").catch(() => ({ items: [] }))).items || []).filter((d) => [d.title_en, d.title_zh, d.authors].join(" ").toLowerCase().includes(s) && !mine.some((m) => m.content.endsWith(d.id))).slice(0, 5).map((d) => ({ content: "app:" + d.id, description: "FOLI · " + esc(d.title_en || d.title_zh) })) : [];
  give(mine.concat(lib));
});
chrome.omnibox.onInputEntered.addListener(async (q) => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true }), go = (url) => chrome.tabs.update(tab.id, { url });
  if (q.startsWith("read:")) return go(chrome.runtime.getURL("read/" + q.slice(5)));
  if (q.startsWith("app:")) return go("easyread://open?id=" + q.slice(4));
  if (/^https?:\/\//.test(q) || /^\d{4}\.\d{4,5}/.test(q)) return goPdf(tab.id, sites.pdfUrl(/^http/.test(q) ? q : "https://arxiv.org/pdf/" + q), "foli");
  go(chrome.runtime.getURL("/") + "?q=" + encodeURIComponent(q));
});

chrome.alarms.create("tick", { periodInMinutes: 1 });
chrome.alarms.onAlarm.addListener(async () => {
  const a = await link.hello(true);
  if (!a) return;
  await docs.flush();
  await docs.catchUp().catch(() => {});
  await docs.settle().catch(() => {});
  // 程式更新過、把資料夾裡的擴充功能也換新了：沒有開著的閱讀頁時自己重新載入（重新載入會關掉那些分頁）
  if (a.ext && a.ext !== chrome.runtime.getManifest().version && !(await self.clients.matchAll({ type: "window", includeUncontrolled: true })).length) chrome.runtime.reload();  // 用 clients 看：閱讀頁多半在 PDF 自己的分頁裡，查分頁的網址看不到
});
link.onChange((on) => { docs.say({ foli: "app", on: !!on }); if (on) docs.flush().then(() => docs.catchUp()).then(() => docs.settle()).then(() => docs.share()).catch(() => {}); });
nav.embeds().catch(() => {});
/* 外部 AI 的側邊欄：快捷鍵 Alt+Shift+A 開關（面板自己說它開著沒，page/side.js） */
const side = new BroadcastChannel("foli-side"), opened = new Set();
side.addEventListener("message", (e) => { const m = e.data || {}; if (m.k === "side") { if (m.on) opened.add(m.win); else opened.delete(m.win); } });
chrome.commands.onCommand.addListener((c, tab) => { if (c !== "side" || !tab) return; if (opened.has(tab.windowId)) side.postMessage({ k: "close", win: tab.windowId }); else chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {}); });
