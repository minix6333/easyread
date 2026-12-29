/* 一份在瀏覽器裡看的文件：抓下來、打開、記著讀到哪、畫了什麼；程式連得上時和那邊對齊。
   編號是 PDF 內容的 sha256 前 12 碼，和程式一樣，所以同一份檔案在兩邊是同一份。網址另外有一個短代號（u…），
   還沒抓完之前先用它：/read/u… 馬上開得起來，抓完知道編號了，閱讀頁自己把網址換掉。 */
import * as db from "./db.js";
import * as pdf from "./pdf.js";
import * as link from "./link.js";
import * as sites from "./sites.js";

const hex = (b) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
const sha = async (algo, data) => hex(await crypto.subtle.digest(algo, typeof data === "string" ? new TextEncoder().encode(data) : data));
const jobs = new Map();  // 網址代號 → 正在抓的（或剛抓好的）
export const hints = new Map();  // 網頁那邊先看到的標題、作者（連結上的字、介紹頁）
export const say = async (msg) => { for (const c of await self.clients.matchAll({ type: "window" })) c.postMessage(msg); };

export async function keyOf(url) {
  const k = "u" + (await sha("SHA-1", sites.same(url))).slice(0, 15);
  const old = await db.get("kv", "url:" + k);
  if (!old || old.url !== url) await db.put("kv", "url:" + k, Object.assign({}, old || {}, { url }));
  return k;
}

/* ---------- 抓 ---------- */
/* 開始抓一個網址（已經在抓、抓過就用那一次）。滑過連結時就先叫一次，點下去的時候多半已經抓好了 */
export function start(key, url, opts) {
  const had = jobs.get(key);
  if (had && !(had.error && opts && opts.retry)) { if (had.id) db.get("kv", "url:" + key).then((kv) => kv && kv.id && fresher(key, url, kv)).catch(() => {}); return had; }
  const job = { key, url, got: 0, total: 0, id: "", error: null, at: Date.now() };
  job.done = (async () => {
    const kv = (await db.get("kv", "url:" + key)) || {};
    if (kv.id && (await db.hasPdf(kv.id))) { job.id = kv.id; fresher(key, url, kv); return job.id; }
    const { bytes, meta, mark } = await download(job, url);
    const id = (await sha("SHA-256", bytes)).slice(0, 12);
    await db.savePdf(id, bytes);
    await db.put("kv", "url:" + key, { url, id, mark, asked: Date.now() });
    await touch(id, url, meta, bytes);
    job.id = id;
    return id;
  })();
  job.done.catch((e) => { job.error = e; });
  jobs.set(key, job);
  if (jobs.size > 40) jobs.delete(jobs.keys().next().value);
  return job;
}
export const jobOf = (key) => jobs.get(key);
/* 網站上的檔案有沒有換過，看這三樣（有哪個比哪個；都沒有就當作沒換） */
const markOf = (r) => ({ tag: (r.headers.get("ETag") || "").replace(/^W\//, ""), mod: r.headers.get("Last-Modified") || "", len: r.headers.get("Content-Encoding") ? 0 : +r.headers.get("Content-Length") || 0 });
export const sameMark = (a, b) => (a.tag && b.tag ? a.tag === b.tag : a.mod && b.mod ? a.mod === b.mod : a.len && b.len ? a.len === b.len : true);
/* 改用新版：之後這個網址就開新的 */
export async function switchTo(id) {
  const rec = await db.get("docs", id), next = rec && rec.newer;
  if (!next) return "";
  for (const u of rec.urls || [rec.url]) { const k = await keyOf(u), kv = await db.get("kv", "url:" + k); if (kv) { await db.put("kv", "url:" + k, Object.assign({}, kv, { id: next })); jobs.delete(k); } }
  return next;
}
/* 看過的網址先開手上那一份（馬上看得到），背後問網站有沒有換過檔案（arXiv 出新版、老師換了講義）。十分鐘內問過就不問。
   真的換了就先抓好，跟開著的閱讀頁說一聲，要不要換由人決定；舊的那一份和上面的筆記都還在 */
async function fresher(key, url, kv) {
  if (Date.now() - (kv.asked || 0) < 600000) return;
  try {
    await db.put("kv", "url:" + key, Object.assign({}, kv, { asked: Date.now() }));
    const r = await fetch(url, { method: "HEAD", credentials: "include", cache: "no-store", signal: AbortSignal.timeout(12000) });
    if (!r.ok || !/pdf|octet-stream/i.test(r.headers.get("Content-Type") || "")) return;
    const now = markOf(r), rec = await db.get("docs", kv.id), old = kv.mark || { len: (rec && rec.size) || 0 };
    if (sameMark(old, now)) return void (await db.put("kv", "url:" + key, Object.assign({}, kv, { mark: now, asked: Date.now() })));
    const got = await download({ key: "", got: 0, total: 0 }, url), id = (await sha("SHA-256", got.bytes)).slice(0, 12);
    const noted = id !== kv.id && ((await db.get("docs", kv.id)) || {}).notes > 0;  // 舊的那一份畫過線、寫過筆記：這個網址還是開舊的，要換新版由人按，不然會以為筆記不見了
    if (id !== kv.id) { await db.savePdf(id, got.bytes); await touch(id, url, got.meta, got.bytes); await update(kv.id, (d) => { d.newer = id; }); }
    await db.put("kv", "url:" + key, { url, id: noted ? kv.id : id, mark: got.mark, asked: Date.now() });
    if (id === kv.id) return;
    if (!noted) jobs.delete(key);
    say({ foli: "newer", id: kv.id });
  } catch (e) { /* 問不到、要登入：照用手上的 */ }
}
class FetchError extends Error { constructor(code, msg, more) { super(msg || code); this.code = code; Object.assign(this, more || {}); } }
async function download(job, url, hop) {
  let r;
  try { r = await fetch(url, { credentials: "include", headers: { Accept: "application/pdf,application/octet-stream;q=0.9,*/*;q=0.5" } }); } catch (e) { throw new FetchError("network", String(e.message || e)); }
  if (!r.ok) throw new FetchError("http", "HTTP " + r.status, { status: r.status });
  job.total = +r.headers.get("Content-Length") || 0;
  if (r.headers.get("Content-Encoding")) job.total = 0;  // 壓過的：長度不是解開後的長度
  const parts = [], rd = r.body.getReader();
  let n = 0, told = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    parts.push(value); n += value.length; job.got = n;
    if (n === value.length && !magic(value) && /html|json|text/i.test(r.headers.get("Content-Type") || "")) { // 給的是網頁：登入頁、介紹頁
      for (;;) { const x = await rd.read(); if (x.done) break; parts.push(x.value); n += x.value.length; if (n > 4e6) break; }
      const meta = sites.parseMeta(new TextDecoder().decode(join(parts, n)), r.url);
      if (meta.pdf && !hop && meta.pdf !== url) { hints.set(sites.same(url), Object.assign({}, meta, hints.get(sites.same(url)))); return download(job, meta.pdf, 1); }
      throw new FetchError("html", "", { url: r.url });
    }
    if (Date.now() - told > 120) { told = Date.now(); say({ foli: "progress", key: job.key, got: n, total: job.total }); }
  }
  const bytes = join(parts, n);
  if (!magic(bytes)) throw new FetchError("format");
  say({ foli: "progress", key: job.key, got: n, total: n });
  return { bytes, meta: hints.get(sites.same(url)) || {}, mark: markOf(r) };
}
const magic = (b) => { for (let i = 0; i < Math.min(b.length - 4, 1024); i++) if (b[i] === 37 && b[i + 1] === 80 && b[i + 2] === 68 && b[i + 3] === 70) return true; return false; };
function join(parts, n) { if (parts.length === 1) return parts[0]; const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; }

/* ---------- 記錄 ---------- */
async function touch(id, url, meta, bytes) {
  const old = (await db.get("docs", id)) || { id, urls: [], added: Date.now(), meta: {}, where: "" };
  const d = Object.assign(old, { url, size: bytes ? bytes.length : old.size });  // opened 等真的打開才記（api.js 的 state）：只是滑過連結先抓好的不算看過
  if (url && !d.urls.includes(url)) d.urls = [url, ...d.urls].slice(0, 6);
  d.meta = Object.assign({}, meta && clean(meta), d.meta);
  await db.put("docs", id, d);
  db.trim().catch(() => {});
  return d;
}
const FIELDS = ["title_en", "authors", "abstract_en", "year", "date", "venue", "arxiv", "doi", "url", "kind"];
const clean = (m) => Object.fromEntries(FIELDS.filter((k) => m && m[k]).map((k) => [k, String(m[k]).replace(/\s+/g, " ").trim().slice(0, 6000)]));
export const record = (id) => db.get("docs", id);
export const update = (id, fn) => db.change("docs", id, fn);

/* 網址裡的那一段（u… 代號，或真的編號）→ 真的編號。還在抓就等 */
export async function resolve(name) {
  if (/^[0-9a-f]{12}$/.test(name)) return name;
  const job = jobs.get(name);
  if (job) return job.done;
  const kv = await db.get("kv", "url:" + name);
  if (!kv) throw new FetchError("unknown");
  return start(name, kv.url).done;
}
/* 打開（引擎那一份）。PDF 太久沒看被丟掉了：照網址再抓一次 */
export async function open(id) {
  const rec = await db.get("docs", id);
  return pdf.open(id, () => bytesOf(id), rec && rec.password);
}
/* PDF 本身。瀏覽器裡的丟掉了（太久沒看、清除過）：FOLI 那邊有就向它拿，沒有才照網址再抓一次 */
async function bytesOf(id) {
  let b = await db.loadPdf(id);
  if (b) return b;
  const rec = await db.get("docs", id), right = async (x) => (await sha("SHA-256", x)).slice(0, 12) === id;
  if (await link.hello()) {
    const w = await link.json("/api/web/doc?id=" + id).catch(() => null), r = w && w.where ? await link.call("/p/" + id + "/source.pdf").catch(() => null) : null;
    if (r && r.ok) { const x = new Uint8Array(await r.arrayBuffer()); if (await right(x)) b = x; }
  }
  if (!b && rec && rec.url) {
    const got = await download({ key: "", url: rec.url }, rec.url);
    if (!(await right(got.bytes))) throw new FetchError("changed");  // 網站上換成新的一版了
    b = got.bytes;
  }
  if (!b) throw new FetchError("gone");
  await db.savePdf(id, b);
  return b;
}

/* ---------- 標題、作者、摘要 ---------- */
export async function learn(id) {
  const rec = await db.get("docs", id);
  if (!rec || rec.learned) return rec;
  let got = {};
  const ax = sites.arxivId(rec.url);
  try {
    if (ax) got = sites.parseArxiv(await (await fetch("https://export.arxiv.org/api/query?id_list=" + ax.replace(/v\d+$/, ""), { signal: AbortSignal.timeout(9000) })).text());
    if (!got.title_en) { const page = sites.landing(rec.url); if (page) { got = sites.parseMeta(await (await fetch(page, { credentials: "include", signal: AbortSignal.timeout(9000) })).text(), page); got.url = page; } }
  } catch (e) { /* 抓不到介紹頁：用 PDF 自己的 */ }
  const d = await open(id).catch(() => null);
  if (!got.title_en && d) {
    const t = pdf.info(d, "Title"), good = t.length > 8 && !/^(microsoft word|untitled|.*\.(docx?|tex|dvi|indd|pdf)$)|arxiv/i.test(t);
    got.title_en = good ? t : pdf.bigText(d) || t;
    if (!got.authors && good) got.authors = pdf.info(d, "Author");
  }
  delete got.pdf;
  const next = await update(id, (r) => { r.meta = Object.assign({}, r.meta, clean(got)); r.learned = true; });
  if (next) say({ foli: "meta", id, meta: next.meta });
  return next;
}
/* 像投影片（橫的、字少）還是論文：和 kinds.detect 的想法一樣，只看頁面的形狀 */
export const kindOf = (d) => (d.pages.filter((p) => p.w > p.h * 1.15).length > d.pages.length * 0.6 ? "slides" : "paper");

/* ---------- 筆記（和 store.py 的 apply_ops 同一套規則） ---------- */
export const emptyReader = () => ({ schema: 2, rev: 0, edits: {}, notes: {}, paper_note: {}, page_notes: {}, progress: {} });
export function applyOps(r, ops) {
  r.notes = r.notes || {}; r.page_notes = r.page_notes || {}; r.progress = r.progress || {};
  for (const op of ops) {
    const at = op.at || new Date().toISOString();
    if (op.op === "note") { const cur = r.notes[op.note.id]; if (!cur || (cur.updated || "") <= (op.note.updated || "")) r.notes[op.note.id] = op.note; }
    else if (op.op === "note_del") { const cur = r.notes[op.id]; if (!cur || at >= (cur.updated || "")) r.notes[op.id] = Object.assign({}, cur || { id: op.id }, { deleted: true, updated: at }); }
    else if (op.op === "paper_note") { if (at >= ((r.paper_note || {}).at || "")) r.paper_note = { body: op.body || "", at }; }
    else if (op.op === "page_note") { const p = String(op.page || ""), cur = r.page_notes[p] || {}; if (/^\d+$/.test(p) && at >= (cur.at || "")) r.page_notes[p] = Object.assign({ body: op.body || "", at }, op.star ? { star: true } : {}); }
    else if (op.op === "progress") { if (at >= (r.progress.at || "")) Object.assign(r.progress, { at }, op.block != null ? { block: op.block } : {}, op.ratio != null ? { ratio: op.ratio } : {}, op.page != null ? { page: op.page } : {}); }
  }
  r.rev = (r.rev || 0) + 1;
  return r;
}
/* 兩邊的筆記合成一份：同一則取比較新的 */
export function merge(a, b) {
  const out = Object.assign(emptyReader(), a, { notes: Object.assign({}, a.notes), page_notes: Object.assign({}, a.page_notes) });
  for (const [k, n] of Object.entries((b || {}).notes || {})) if (!out.notes[k] || (out.notes[k].updated || "") < (n.updated || "")) out.notes[k] = n;
  for (const [k, n] of Object.entries((b || {}).page_notes || {})) if (!out.page_notes[k] || (out.page_notes[k].at || "") < (n.at || "")) out.page_notes[k] = n;
  if (((b || {}).paper_note || {}).at > ((a.paper_note || {}).at || "")) out.paper_note = b.paper_note;
  if (((b || {}).progress || {}).at > ((a.progress || {}).at || "")) out.progress = Object.assign({}, a.progress, b.progress);
  return out;
}
/* 整份筆記 → 一串操作（送給程式） */
export function asOps(r) {
  const ops = [];
  for (const n of Object.values((r || {}).notes || {})) ops.push(n.deleted ? { op: "note_del", id: n.id, at: n.updated } : { op: "note", note: n, at: n.updated });
  for (const [p, v] of Object.entries((r || {}).page_notes || {})) ops.push(Object.assign({ op: "page_note", page: +p, body: v.body || "", at: v.at }, v.star ? { star: true } : {}));
  if (((r || {}).paper_note || {}).at) ops.push({ op: "paper_note", body: r.paper_note.body || "", at: r.paper_note.at });  // 清空了也要送：不然那邊的舊內容會一直在
  if (((r || {}).progress || {}).at) ops.push(Object.assign({ op: "progress" }, r.progress));
  return ops;
}
const cache = new Map();
export async function reader(id) { if (!cache.has(id)) cache.set(id, (await db.get("readers", id)) || emptyReader()); return cache.get(id); }
export async function saveReader(id, r) {
  cache.set(id, r);
  await db.put("readers", id, r);
  const live = Object.values(r.notes || {}).filter((n) => !n.deleted);
  if (live.length !== ((await db.get("docs", id)) || {}).notes) share();
  await update(id, (d) => { d.notes = live.length; d.page = (r.progress || {}).page || d.page || 1; d.ratio = (r.progress || {}).ratio || d.ratio || 0; d.opened = Date.now(); });
}

/* ---------- 和程式對齊 ---------- */
const seen = new Map();  // 編號 → 上次看到的程式那邊的版本
/* 這份現在在哪：文獻庫、暫存、只在瀏覽器裡（或程式沒開：照上次記得的） */
export async function whereIs(id, force) {
  const rec = await db.get("docs", id);
  if (!(await link.hello(force))) return { where: (rec && rec.where) || "", on: false };
  const w = await link.json("/api/web/doc?id=" + id).catch(() => null);
  if (!w) return { where: (rec && rec.where) || "", on: false };
  if (rec && rec.where !== w.where) await update(id, (d) => { d.where = w.where; if (!w.where) delete d.sent; });  // 那邊刪掉了：貼過去的圖也不在了，之後要重送
  return { where: w.where, on: true, versions: w.versions, tags: w.tags };
}
/* 把程式那邊比較新的筆記合進來；這邊有、那邊沒有的送過去。回有沒有變 */
export async function align(id, versions) {
  const v = versions && versions.reader;
  if (!v || seen.get(id) === v) return false;
  const remote = (await link.json("/api/p/" + id + "/part/reader")).data || {}, had = await reader(id);
  const news = asOps(had).filter((o) => (o.op === "note" ? ((remote.notes || {})[o.note.id] || {}).updated || "" : o.op === "note_del" ? ((remote.notes || {})[o.id] || {}).updated || "~" : o.op === "page_note" ? ((remote.page_notes || {})[o.page] || {}).at || "" : o.op === "paper_note" ? (remote.paper_note || {}).at || "" : "~") < (o.at || ""));
  seen.set(id, v);
  if (news.length) { try { knew(id, await link.json("/api/p/" + id + "/ops", { ops: news, client: "web" })); } catch (e) { seen.delete(id); throw e; } }  // 沒送到：下次再對一次
  // 等回答的時候使用者可能又畫了一筆：拿現在的這一份來合，不要用剛才那一份蓋回去
  const mine = await reader(id), both = merge(mine, remote), changed = JSON.stringify([both.notes, both.page_notes, both.paper_note]) !== JSON.stringify([mine.notes, mine.page_notes, mine.paper_note]);
  if (changed) { both.rev = (mine.rev || 0) + 1; await saveReader(id, both); }
  return changed;
}
/* 送過去之後，程式那邊的版本變了。中間沒有別人寫過（寫之前就是我們看過的那一版）才算看過新的；不然忘掉，下次對齊會再整份看一次。
   （以前直接當作看過：在瀏覽器裡一捲動就送一次進度，程式那邊剛寫的筆記就這樣被跳過，一直不出現。） */
function knew(id, r) { if (r && r.after && r.before === seen.get(id)) seen.set(id, r.after); else seen.delete(id); }
/* 剛改的送過去；送不到就記著（unsent），FOLI 一開就補（settle），不用等下次打開這份 PDF */
export async function push(id, ops) {
  const rec = await db.get("docs", id);
  if (!rec || !rec.where) return;
  try {
    if (!(await link.hello())) throw new link.Off();
    knew(id, await link.json("/api/p/" + id + "/ops", { ops, client: "web" }));
  } catch (e) { seen.delete(id); await later(id); }
}
export const later = (id) => update(id, (d) => { d.unsent = true; });
/* FOLI 沒開的時候畫的線、寫的筆記、貼的圖：連上之後一份一份補過去 */
export async function settle() {
  let n = 0;
  for (const d of (await db.all("docs")).filter((x) => x.unsent && x.where)) {
    const w = await whereIs(d.id);
    if (!w.on) break;
    try {
      if (w.where) { await sendClips(d.id); seen.delete(d.id); await align(d.id, w.versions); n++; }
      await update(d.id, (x) => { delete x.unsent; });
    } catch (e) { /* 下一輪再試 */ }
  }
  return n;
}
const b64 = (o) => { const s = new TextEncoder().encode(JSON.stringify(o)); let t = ""; for (const x of s) t += String.fromCharCode(x); return btoa(t); };
const metaOf = (rec) => Object.assign({}, rec.meta, { source_url: rec.url });

/* 要用 AI 了：把 PDF 交給程式（放在暫存，不進文獻庫），筆記一起過去，AI 才看得到畫了什麼 */
const giving = new Map();
export function give(id) {
  if (giving.has(id)) return giving.get(id);
  const p = (async () => {
    const w = await whereIs(id);
    if (!w.on) throw new link.Off();
    if (!w.where) {
      const rec = await db.get("docs", id), bytes = await bytesOf(id);
      const r = await link.call("/api/web/open?name=" + encodeURIComponent(sites.fileName(rec.url, rec.meta)), { method: "POST", headers: { "Content-Type": "application/pdf", "X-Foli-Meta": b64(metaOf(rec)) }, body: bytes });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "HTTP " + r.status);
      await update(id, (x) => { x.where = d.where; });
      await sendClips(id);
      const ops = asOps(await reader(id)).filter((o) => o.op !== "note_del");
      if (ops.length) knew(id, await link.json("/api/p/" + id + "/ops", { ops, client: "web" }));
      say({ foli: "where", id, where: d.where });
    }
    return true;
  })();
  giving.set(id, p);
  p.finally(() => giving.delete(id)).catch(() => {});
  return p;
}
/* 貼進筆記的圖也要過去：名字由程式那邊定，筆記裡的網址跟著換 */
async function sendClips(id) {
  const had = new Set(((await db.get("docs", id)) || {}).sent || []), names = (await db.keys("clips")).filter((k) => String(k).startsWith(id + "/clips/") && !String(k).startsWith(id + "/clips/x-") && !had.has(k.slice(id.length + 1)));  // x-：給外部 AI 看的，不是筆記裡的
  if (!names.length) return;
  const map = {};
  for (const k of names) {
    const blob = await db.get("clips", k);
    const r = await link.call("/api/p/" + id + "/clip", { method: "POST", headers: { "Content-Type": blob.type || "image/png" }, body: blob }).catch(() => null), d = r && r.ok ? await r.json() : null;
    if (d && d.src) map[k.slice(id.length + 1)] = d.src;
  }
  const r = await reader(id), swap = (s) => { let t = String(s || ""); for (const [a, b] of Object.entries(map)) t = t.split("](" + a + ")").join("](" + b + ")"); return t; };
  let n = 0;
  for (const x of Object.values(r.notes || {})) if (x.body && swap(x.body) !== x.body) { x.body = swap(x.body); n++; }
  for (const x of Object.values(r.page_notes || {})) if (x.body && swap(x.body) !== x.body) { x.body = swap(x.body); n++; }
  for (const [a, b] of Object.entries(map)) if (a !== b) await db.put("clips", id + "/" + b, await db.get("clips", id + "/" + a));
  if (n) { r.rev++; await saveReader(id, r); }
  await update(id, (d) => { d.sent = [...new Set([...(d.sent || []), ...Object.keys(map), ...Object.values(map)])].slice(-600); });
}

/* 加入文獻庫。程式沒開：先記著，連上了自動加（bg.js 的鬧鐘、打開擴充功能時） */
export async function add(id, opts) {
  const rec = await db.get("docs", id), tags = (opts && opts.tags) || rec.wantTags || [];
  if (!(await link.hello(true))) {
    await update(id, (d) => { d.pending = true; d.wantTags = tags; });
    say({ foli: "where", id, where: rec.where || "", pending: true });
    return { pending: true };
  }
  await learn(id).catch(() => {});
  const now = await db.get("docs", id), w = await whereIs(id);
  let r;
  if (!w.where) {
    const bytes = await bytesOf(id);
    r = await (await link.call("/api/web/open?name=" + encodeURIComponent(sites.fileName(now.url, now.meta)), { method: "POST", headers: { "Content-Type": "application/pdf", "X-Foli-Meta": b64(metaOf(now)) }, body: bytes })).json();
    if (r.error) throw new Error(r.error);
    await update(id, (x) => { x.where = r.where; });
    await sendClips(id);
  }
  r = await link.json("/api/web/add", { id, tags, meta: metaOf(now), kind: now.kind || "", name: sites.fileName(now.url, now.meta), reader: await reader(id) });
  await update(id, (d) => { d.where = r.where; d.pending = false; d.inLibrary = Date.now(); delete d.wantTags; delete d.failed; delete d.tries; delete d.tried; });
  seen.delete(id);
  await align(id, r.versions).catch(() => {});
  known.at = 0;
  say({ foli: "where", id, where: r.where, fresh: r.new, tags });
  return r;
}
/* 上次程式沒開、記著要加的。加不成的留在佇列裡、記著原因（清單上看得到）：試過幾次之後改成半小時一次，不會自己放棄 */
let flushing = null;
export const flush = () => flushing || (flushing = flushNow().finally(() => { flushing = null; }));  // 連上的那一刻有好幾處會叫：同一批不要加兩次
async function flushNow() {
  const wait = (await db.all("docs")).filter((d) => d.pending && !((d.tries || 0) > 5 && Date.now() - (d.tried || 0) < 1800e3));
  if (!wait.length || !(await link.hello(true))) return 0;
  let n = 0;
  for (const d of wait) { try { const r = await add(d.id); if (!r.pending) n++; } catch (e) { await update(d.id, (x) => { x.tries = (x.tries || 0) + 1; x.tried = Date.now(); x.failed = String(e.message || e).slice(0, 200); }); } }
  return n;
}
/* 文獻庫裡有哪些（網頁上的連結旁邊標出來）：一分鐘問一次 */
export const known = { at: 0, data: { ids: [], arxiv: {}, doi: {}, urls: {} } };
export async function library() {
  if (Date.now() - known.at > 60000 && (await link.hello())) { const d = await link.json("/api/web/known").catch(() => null); if (d) { known.data = d; known.at = Date.now(); await chrome.storage.local.set({ known: d }); } }
  if (!known.at) { const s = await chrome.storage.local.get("known"); if (s.known) known.data = s.known; }
  return known.data;
}
/* 最近看的清單送給程式（主頁「在瀏覽器看過的」）。小圖一份只送一次 */
let sharing = 0;
export function share() { clearTimeout(sharing); sharing = setTimeout(() => shareNow().catch(() => {}), 2500); }
async function shareNow() {
  if (!(await link.hello())) return;
  const list = (await recent()).slice(0, 40), sent = new Set((await chrome.storage.local.get("sentThumbs")).sentThumbs || []);
  for (const d of list) {
    if (sent.has(d.id)) continue;
    const b = await db.get("clips", d.id + "/cover");
    if (!b) continue;
    const u = new Uint8Array(await b.arrayBuffer());
    let s = "";
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
    d.thumb = btoa(s);
    sent.add(d.id);
  }
  await link.json("/api/web/recent", { items: list });
  await chrome.storage.local.set({ sentThumbs: [...sent].slice(-200) });
}
/* 在程式那邊按「＋」加進去的、別的地方也匯入了同一份的：這裡畫的線、寫的筆記補過去 */
export async function catchUp() {
  known.at = 0;
  const lib = new Set((await library()).ids);
  for (const d of await db.all("docs")) if (lib.has(d.id) && d.where !== "library") { const w = await whereIs(d.id); if (w.where === "library") { seen.delete(d.id); await align(d.id, w.versions).catch(() => {}); say({ foli: "where", id: d.id, where: "library" }); } }
}
export async function recent() {
  return (await db.all("docs")).filter((d) => d.opened).sort((a, b) => (b.opened || 0) - (a.opened || 0)).map((d) => ({ id: d.id, title: (d.meta || {}).title_en || "", authors: (d.meta || {}).authors || "", year: (d.meta || {}).year || "", venue: (d.meta || {}).venue || "", url: d.url, opened: d.opened, page: d.page || 1, pages: d.pages || 0, ratio: d.ratio || 0, notes: d.notes || 0, where: d.where || "", failed: (d.pending && d.failed) || "", pending: !!d.pending, w: d.w || 612, h: d.h || 792 }));
}
export async function forget(id) {
  const d = await db.get("docs", id);
  if (d && d.where === "guest" && (await link.hello())) await link.json("/api/web/forget", { id }).catch(() => {});  // FOLI 那邊為了 AI 暫存的那一份也不要了：留著的話，再打開時刪掉的筆記又回來
  for (const [k, j] of jobs) if (j.id === id) jobs.delete(k);  // 還記著「抓好了」的話，再打開同一個網址會找不到檔案
  seen.delete(id);
  await db.del("docs", id); await db.del("readers", id); await db.dropPdf(id);
  for (const k of await db.keys("clips")) if (String(k).startsWith(id + "/")) await db.del("clips", k);
  cache.delete(id); pdf.close(id);
  for (const u of (d && d.urls) || []) await db.del("kv", "url:" + (await keyOf(u)));
}
