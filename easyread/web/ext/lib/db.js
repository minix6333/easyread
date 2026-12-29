/* 存在瀏覽器裡的東西：看過的文件、畫的線和筆記、貼的圖（IndexedDB），PDF 本身（Cache，太多了先丟最久沒看的）。
   不需要程式開著；加入文獻庫時從這裡交過去。 */
const NAME = "foli-web", V = 1, STORES = ["docs", "readers", "clips", "kv"];
let dbp = null;
function db() {
  return (dbp = dbp || new Promise((ok, no) => {
    const r = indexedDB.open(NAME, V);
    r.onupgradeneeded = () => { for (const s of STORES) if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); };
    r.onsuccess = () => { r.result.onclose = () => { dbp = null; }; ok(r.result); };
    r.onerror = () => { dbp = null; no(r.error); };
  }));
}
async function run(store, mode, fn) {
  const d = await db();
  return new Promise((ok, no) => {
    const t = d.transaction(store, mode), q = fn(t.objectStore(store));
    t.oncomplete = () => ok(q && q.result);
    t.onerror = t.onabort = () => no(t.error);
  });
}
export const get = (s, k) => run(s, "readonly", (o) => o.get(k));
export const put = (s, k, v) => run(s, "readwrite", (o) => o.put(v, k));
export const del = (s, k) => run(s, "readwrite", (o) => o.delete(k));
/* 讀、改、寫在同一次交易裡：兩邊同時改同一筆（存筆記、記著還沒送）才不會後寫的蓋掉先寫的 */
export async function change(s, k, fn) {
  let out = null;
  await run(s, "readwrite", (o) => { const q = o.get(k); q.onsuccess = () => { if (!q.result) return; out = q.result; fn(out); o.put(out, k); }; return q; });
  return out;
}
export const all = (s) => run(s, "readonly", (o) => o.getAll());
export const keys = (s) => run(s, "readonly", (o) => o.getAllKeys());
export const wipe = async () => { for (const s of STORES) await run(s, "readwrite", (o) => o.clear()); await caches.delete(BOX); };

/* PDF：鑰匙要是 https 網址（擴充功能自己的網址不能放進 Cache） */
const BOX = "foli-pdf", at = (id) => "https://foli.invalid/pdf/" + id, MAX = 60;
export const savePdf = async (id, bytes) => (await caches.open(BOX)).put(at(id), new Response(bytes, { headers: { "Content-Type": "application/pdf", "Content-Length": String(bytes.length) } }));
export async function loadPdf(id) { const r = await (await caches.open(BOX)).match(at(id)); return r ? new Uint8Array(await r.arrayBuffer()) : null; }
export const hasPdf = async (id) => !!(await (await caches.open(BOX)).match(at(id)));
export async function dropPdf(id) { await (await caches.open(BOX)).delete(at(id)); }
/* 這份的 PDF 一定要留著：等著加入的、有筆記還沒進文獻庫的。網站上的檔案換了、要登入才下載得到時，丟了就再也打不開，寫的東西也跟著看不到 */
export const mustKeep = (d) => !!d.pending || ((d.notes || 0) > 0 && d.where !== "library");
export async function trim() {  // 只留最近看的那些的 PDF；筆記、畫的線一直留著，再打開時重新抓
  const docs = (await all("docs")).sort((a, b) => (b.opened || 0) - (a.opened || 0));
  for (const d of docs.slice(MAX)) if (!mustKeep(d)) await dropPdf(d.id);
  for (const d of docs) if (!d.opened && !mustKeep(d) && Date.now() - (d.added || 0) > 6 * 3600e3) { await dropPdf(d.id); await del("docs", d.id); }  // 滑過連結先抓的、後來沒打開
}
