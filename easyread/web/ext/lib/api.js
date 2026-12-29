/* 擴充功能自己當 FOLI 的伺服器：閱讀介面和程式是同一份程式碼，它要什麼（/api/…、/p/…）就在這裡回答。
   - 看、選字、畫線、寫筆記、找字、目錄、連結預覽：全在瀏覽器裡做，程式沒開也行。
   - 要模型的（問 AI、導讀、重點句、心智圖、整理筆記……）：轉給這台的 FOLI。第一次用到時先把 PDF 交過去（docs.give）。
   - 已經加進文獻庫的：畫的線、寫的筆記同時送過去，那邊改的也合進來，兩邊是同一份。 */
import * as db from "./db.js";
import * as pdf from "./pdf.js";
import * as docs from "./docs.js";
import * as link from "./link.js";
import * as sites from "./sites.js";

const json = (o, status) => new Response(JSON.stringify(o), { status: status || 200, headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });
const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const body = async (req) => { try { return await req.json(); } catch (e) { return {}; } };

export async function handle(req, u) {
  try {
    const p = decodeURIComponent(u.pathname), bits = p.split("/");
    if (bits[1] === "p") return await file(bits[2], bits.slice(3).join("/"), u);
    if (p.startsWith("/api/p/")) return await doc(req, bits[3], bits.slice(4), u);
    if (p.startsWith("/api/ext/")) return await own(req, bits[3], u);
    return await general(req, p, u);
  } catch (e) {
    if (e instanceof link.Off) return json({ error: "FOLI_OFF", code: "off" }, 503);
    return json({ error: String(e.message || e), code: e.code || "", status: e.status || 0, url: e.url || "" }, e.code === "unknown" ? 404 : 500);
  }
}

/* 轉給程式。回答是一段一段來的（問 AI）也照樣一段一段送出去 */
async function forward(req, path, u, given) {
  const init = { method: req.method, headers: {} }, ct = req.headers.get("Content-Type");
  if (ct) init.headers["Content-Type"] = ct;
  if (req.method !== "GET" && req.method !== "HEAD") init.body = given !== undefined ? given : await req.arrayBuffer();
  if (req.signal) init.signal = req.signal;
  const r = await link.call(path + (u ? u.search : ""), init), h = new Headers();
  for (const k of ["Content-Type", "Cache-Control", "ETag"]) if (r.headers.get(k)) h.set(k, r.headers.get(k));
  return new Response(r.body, { status: r.status, headers: h });
}

/* ---------- 檔案：頁面圖、每個字的位置、PDF、貼的圖 ---------- */
async function file(name, rel, u) {
  const rec = /^[0-9a-f]{12}$/.test(name) ? await docs.record(name) : 1;
  if (!rec) return forward(new Request(u.href), u.pathname, u);  // 文獻庫裡別的文件（筆記提到的）
  const id = await docs.resolve(name);
  let m;
  if ((m = /^pages\/page-(\d+)\.webp$/.exec(rel))) {
    const d = await docs.open(id), n = +m[1], w = +(u.searchParams.get("w") || 1600), blob = await pdf.image(d, n, w);
    if (w >= 1000) pdf.warm(d, n, w);
    return new Response(blob, { headers: { "Content-Type": blob.type, "Cache-Control": "max-age=600" } });
  }
  if ((m = /^extract\/page-(\d+)\.chars\.json$/.exec(rel))) return json(pdf.chars(await docs.open(id), +m[1]));
  if (rel === "cover.webp") {  // 書架、彈出面板的小圖：做一次就留著，不用為了一張小圖把整份 PDF 打開
    let b = await db.get("clips", id + "/cover");
    if (!b) { b = await cover(await docs.open(id)); await db.put("clips", id + "/cover", b); }
    return new Response(b, { headers: { "Content-Type": "image/jpeg", "Cache-Control": "max-age=3600" } });
  }
  if (rel === "source.pdf") return new Response(await db.loadPdf(id), { headers: { "Content-Type": "application/pdf" } });
  if (rel.startsWith("clips/")) {
    const b = await db.get("clips", id + "/" + rel);
    if (b) return new Response(b, { headers: { "Content-Type": b.type || "image/png", "Cache-Control": "max-age=86400" } });
  }
  return forward(new Request(u.href), "/p/" + id + "/" + rel, u);
}
async function cover(d) {  // 第一頁上面那一塊，縮成 640 寬
  const p = d.pages[0], k = p.w > p.h ? 1 : Math.min(1, (p.w / p.h) * 0.66), im = await createImageBitmap(await pdf.image(d, 1, 1000)), c = new OffscreenCanvas(640, Math.round((640 * im.height * k) / im.width));
  const x = c.getContext("2d"); x.imageSmoothingQuality = "high"; x.drawImage(im, 0, 0, im.width, im.height * k, 0, 0, c.width, c.height);
  return c.convertToBlob({ type: "image/jpeg", quality: 0.86 });
}

/* ---------- 一份文件 ---------- */
const NEED = new Set(["closeup", "related", "xray", "memo", "stars", "quick", "notehelp", "insight", "lexicon", "cards", "translate", "ask", "answer", "discussion_del", "brief", "gallery", "item", "handoff", "reveal", "cancel", "supp"]);  // 要程式才做得到的
const EMPTY = { chat: { threads: [], messages: [] }, brief: {}, insight: { guide: {}, skim: {}, map: {}, gist: {} }, gallery: { items: [] }, lexicon: { items: [] }, cards: { cards: [] }, audio: { items: [] }, glance: {}, tours: { pages: {} }, xray: {}, memo: { pts: [], log: [], r: 0 } };
const last = new Map(), extra = new Map();  // 編號 → 上次和程式對齊的時間；程式那邊的討論、版本

async function doc(req, name, rest, u) {
  const id = await docs.resolve(name), act = rest[0] || "", get = req.method === "GET", path = "/api/p/" + id + "/" + rest.join("/");
  if (act === "state") return state(id);
  if (act === "versions") { await sync(id); return json(versions(id, await docs.reader(id), await docs.record(id))); }
  if (act === "part") {
    if (rest[1] === "reader") { const r = await docs.reader(id); return json({ data: r, version: "r" + (r.rev || 0) }); }
    if (rest[1] === "paper") return json({ data: await paper(id), version: (await docs.record(id)).learned ? "p2" : "p1" });
    if (rest[1] === "discussion") { const d = (extra.get(id) || {}).discussion || { entries: [] }; return json({ data: d, version: (extra.get(id) || {}).dv || "d0" }); }
    return json({ data: {}, version: "0" });
  }
  if (act === "ops") {
    const b = await body(req), r = await docs.reader(id), before = "r" + (r.rev || 0);  // before、after：閱讀頁靠它知道中間有沒有別的來源也改過（FOLI 那邊剛送來的），有的話會再讀一次
    docs.applyOps(r, b.ops || []);
    await docs.saveReader(id, r);
    docs.push(id, b.ops || []).catch(() => {});
    return json({ applied: (b.ops || []).length, rev: r.rev, before, after: "r" + r.rev, versions: { reader: "r" + r.rev } });
  }
  if (act === "links") return json(pdf.links(await docs.open(id)));
  if (act === "pagetexts") { const d = await docs.open(id); return json({ pages: d.pages.map((p) => pdf.text(d, p.n).slice(0, 8000)) }); }
  if (act === "clip") return clip(req, id);
  if (act === "log") return json({ text: "" });
  if (act === "audio") return json(EMPTY.audio);
  if (act === "handoff") { const b = await req.clone().json().catch(() => ({})); if (b.do === "file") return give(id, b); }
  // 其他都要程式：讀的（還沒交過去就是沒有）、做的（先把 PDF 交過去）
  if (get) {
    const w = await docs.whereIs(id);
    if (!w.on || !w.where) return json(EMPTY[act] || {});
    return forward(req, path, u);
  }
  if (act === "chat" || act === "notehelp" || NEED.has(act)) await docs.give(id);
  return forward(req, path, u);
}

/* 給外部 AI 的檔案（目前這一頁、整份、框起來的一塊）：程式那邊回的是電腦上的路徑，這裡回的是擴充功能裡的網址＋檔名（page/webview.js 拿去交） */
async function give(id, b) {
  const rec = await docs.record(id), t = String((rec.meta || {}).title_en || "paper").replace(/[\\/:*?"<>|\s]+/g, " ").trim().slice(0, 60), n = +b.page || 1;
  if (b.kind === "pdf") return json({ path: "/p/" + id + "/source.pdf\n" + t + ".pdf", name: t + ".pdf" });
  if (b.kind === "clip") { const src = "clips/x-" + n + "-" + (b.rect || []).map((v) => Math.round(v * 1000)).join("_") + ".png"; await db.put("clips", id + "/" + src, await pdf.region(await docs.open(id), n, b.rect.map(Number))); return json({ path: "/p/" + id + "/" + src + "\n" + t + " p" + n + ".png", name: t + " p" + n + ".png" }); }
  return json({ path: "/p/" + id + "/pages/page-" + String(n).padStart(3, "0") + ".webp?w=1600\n" + t + " p" + n + ".jpg", name: t + " p" + n + ".jpg" });
}
const texts = new Map();
async function paper(id) {
  const d = await docs.open(id), rec = await docs.record(id), m = rec.meta || {};
  return { schema: 2, meta: Object.assign({ title_zh: "", title_en: "", authors: "" }, m, { source: sites.fileName(rec.url, m), pdf: "source.pdf", url: m.url || sites.landing(rec.url) || "", kind: rec.kind, page_count: d.n, pages: d.pages }), translation: { scope: "", done_pages: [], note: "" }, glossary: [], references: [], blocks: [] };
}
async function state(id) {
  const d = await docs.open(id);
  let rec = await docs.record(id);
  if (!rec.pages) rec = await docs.update(id, (x) => { x.pages = d.n; x.w = d.pages[0].w; x.h = d.pages[0].h; x.kind = docs.kindOf(d); });
  await docs.update(id, (x) => { x.opened = Date.now(); });
  if (!(await db.get("clips", id + "/cover"))) cover(d).then((b) => db.put("clips", id + "/cover", b)).then(docs.share, () => {}); else docs.share();
  if (!rec.learned) docs.learn(id).catch(() => {});  // 標題、作者晚一點到沒關係，不要擋著開
  last.delete(id);
  sync(id).then((ch) => { if (ch) docs.say({ foli: "remote", id }); }).catch(() => {});
  const r = await docs.reader(id), x = extra.get(id) || {};
  return json({ id, paper: await paper(id), discussion: x.discussion || { entries: [] }, reader: r, layout: {}, item: { status: "reading", tags: [] }, job: { state: "done", type: "prepare" }, versions: versions(id, r, rec), token: "ext", library_status: "idle", engine: "foli", where: rec.where || "" });
}
const versions = (id, r, rec) => ({ paper: rec && rec.learned ? "p2" : "p1", discussion: (extra.get(id) || {}).dv || "d0", layout: "0", reader: "r" + (r.rev || 0), job: "0", library_status: "idle" });
/* 和程式對一下（最多四秒一次）：回筆記有沒有變 */
async function sync(id) {
  if (Date.now() - (last.get(id) || 0) < 4000) return false;
  last.set(id, Date.now());
  const w = await docs.whereIs(id);
  if (!w.on || !w.where) return false;
  const x = extra.get(id) || {};
  if (w.versions.discussion !== x.dsrc) { const d = await link.json("/api/p/" + id + "/part/discussion").catch(() => null); if (d) extra.set(id, { discussion: d.data, dv: "d" + d.version, dsrc: w.versions.discussion }); }
  return docs.align(id, w.versions);
}

/* 圖：貼進來的（名字和程式一樣是內容的雜湊），或 {page, rect} 在頁面上框的。程式開著就兩邊都放，AI 才看得到 */
async function clip(req, id) {
  const ct = req.headers.get("Content-Type") || "", on = await link.hello();
  if (/json/.test(ct)) {
    const b = await body(req), rect = (b.rect || []).map(Number);
    if (on) {
      await docs.give(id);
      const d = await link.json("/api/p/" + id + "/clip", b);
      if (d.src && !(await db.get("clips", id + "/" + d.src))) await db.put("clips", id + "/" + d.src, await pdf.region(await docs.open(id), +b.page, rect));
      return json(d);
    }
    const blob = await pdf.region(await docs.open(id), +b.page, rect), src = "clips/c-p" + b.page + "-" + hex(await crypto.subtle.digest("SHA-256", await blob.arrayBuffer())).slice(0, 10) + ".png";
    await db.put("clips", id + "/" + src, blob);
    await docs.later(id);
    return json({ src });
  }
  const raw = await req.arrayBuffer(), v = new Uint8Array(raw, 0, Math.min(16, raw.byteLength)), is = (s, k) => [...s].every((c, i) => v[(k || 0) + i] === c.charCodeAt(0));
  const type = v[0] === 0x89 && is("PNG", 1) ? "png" : v[0] === 0xff && v[1] === 0xd8 ? "jpg" : is("GIF8") ? "gif" : is("RIFF") && is("WEBP", 8) ? "webp" : is("<svg ") ? "svg" : v[0] === 0x1a && v[1] === 0x45 ? "webm" : "";
  if (!type) return json({ error: "unsupported" }, 400);
  const mime = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", webm: "audio/webm" }[type], src = "clips/u-" + hex(await crypto.subtle.digest("SHA-256", raw)).slice(0, 16) + "." + type;
  await db.put("clips", id + "/" + src, new Blob([raw], { type: mime }));
  const rec = await docs.record(id);
  if (rec && rec.where) { const r = on ? await link.call("/api/p/" + id + "/clip", { method: "POST", headers: { "Content-Type": mime }, body: raw }).catch(() => null) : null; if (!r || !r.ok) await docs.later(id); }  // 沒送到：連上時補
  return json({ src });
}

/* ---------- 不分文件的 ---------- */
const OFFLINE = { "/api/library": { items: [], token: "ext", jobs: {}, engine: "foli" }, "/api/notes": { items: [], folders: {} }, "/api/config": { config: {}, presets: [], groups: [] }, "/api/engines": { found: {}, ready: false, engine: "none", models: {} }, "/api/chat/models": { models: [], default: "", translate: "", presets: [] },
  "/api/jobs": { jobs: [] }, "/api/webimg": { items: [], off: true }, "/api/search": { results: [] }, "/api/mcp": {}, "/api/log": { text: "" } };
async function general(req, p, u) {
  if (p === "/api/prefs") return prefs(req);
  if (p === "/api/handoff/text") { const b = await body(req), k = "t" + Date.now(); texts.set(k, String(b.text || "")); if (texts.size > 8) texts.delete(texts.keys().next().value); return json({ path: "/api/ext/text?k=" + k + "\n" + (b.name || "chat") + ".md", name: (b.name || "chat") + ".md" }); }
  if (p === "/api/focus" || p === "/api/activity") {
    const b = await body(req), id = b.id || b.doc, rec = id && (await docs.record(id));
    if ((p === "/api/focus" ? rec && rec.where : true) && (await link.hello())) link.json(p, b).catch(() => {});
    return json({ ok: true });
  }
  if (req.method === "GET" && OFFLINE[p] && !(await link.hello())) return json(OFFLINE[p]);
  return forward(req, p, u);
}
/* 偏好（外觀、字級、快捷鍵）：和程式同一份；程式沒開時用上次的 */
async function prefs(req) {
  const mine = (await chrome.storage.local.get("prefs")).prefs || {}, on = await link.hello();
  if (req.method === "GET") {
    if (!on) return json(mine);
    const d = await link.json("/api/prefs").catch(() => mine);
    await chrome.storage.local.set({ prefs: d });
    return json(d);
  }
  const b = await body(req);
  for (const [k, v] of Object.entries(b)) if (v && typeof v === "object") mine[k] = Object.assign({}, mine[k], v);
  await chrome.storage.local.set({ prefs: mine });
  if (on) link.json("/api/prefs", b).catch(() => {});
  return json(mine);
}

/* ---------- 擴充功能自己的（閱讀頁上多的那些按鈕、彈出面板、書架） ---------- */
export const acts = {};  // bg.js 補上要用到分頁、視窗的
async function own(req, act, u) {
  const b = req.method === "POST" ? await body(req) : Object.fromEntries(u.searchParams);
  if (act === "info") {
    const id = await docs.resolve(b.key), rec = await docs.record(id), w = await docs.whereIs(id, !!b.force), a = link.app();
    return json({ id, url: rec.url, urls: rec.urls || [rec.url], newer: !!rec.newer && rec.newer !== id, landing: sites.landing(rec.url) || (rec.meta || {}).url || "", meta: rec.meta, where: w.where, tags: w.tags || rec.wantTags || [], pending: !!rec.pending, on: w.on, app: a && { version: a.version, tags: a.tags, docs: a.docs, ready: a.ready }, notes: rec.notes || 0 });
  }
  if (act === "add") return json(await docs.add(await docs.resolve(b.key || b.id), b));
  if (act === "text") return new Response(texts.get(b.k) || "", { headers: { "Content-Type": "text/markdown; charset=utf-8" } });
  if (act === "hello") { const a = await link.hello(true); return json({ on: !!a, app: a && { version: a.version, tags: a.tags, docs: a.docs, ready: a.ready, ext: a.ext }, base: link.where() }); }
  if (act === "job") { const j = docs.jobOf(b.key); return json(j ? { got: j.got, total: j.total, id: j.id, url: j.url, error: j.error ? { code: j.error.code || "", message: j.error.message, status: j.error.status || 0 } : null } : {}); }
  if (act === "retry") { const kv = await db.get("kv", "url:" + b.key); if (kv) docs.start(b.key, kv.url, { retry: true }); return json({ ok: !!kv }); }
  if (act === "password") { const id = await docs.resolve(b.key); await docs.update(id, (x) => { x.password = String(b.password || ""); }); pdf.close(id); try { await docs.open(id); return json({ ok: true }); } catch (e) { return json({ ok: false, code: e.code }); } }
  if (act === "recent") return json({ items: await docs.recent() });
  if (act === "forget") { await docs.forget(b.id); last.delete(b.id); extra.delete(b.id); return json({ ok: true }); }
  if (act === "switch") return json({ id: await docs.switchTo(b.id) });
  if (act === "cancel") { await docs.update(await docs.resolve(b.key || b.id), (x) => { x.pending = false; delete x.wantTags; }); return json({ ok: true }); }
  if (act === "flush") return json({ added: await docs.flush() });
  if (acts[act]) return json((await acts[act](b)) || { ok: true });
  return json({ error: "not found" }, 404);
}
