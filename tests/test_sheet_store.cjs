// 快速記事的資料（sheets/core.js 的 store）：別處改了同一張時，不能把別人剛寫的蓋掉。  node --test tests/test_sheet_store.cjs
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const src = fs.readFileSync(path.join(__dirname, "../easyread/web/js/sheets/core.js"), "utf8");
/* 假的伺服器：和 sheets.py 一樣，送來的 base 不是手上那一版就留兩份 */
function world() {
  const db = new Map(), log = [], ls = new Map(); let n = 0, v = 1;
  const stamp = () => "2026-12-29T10:00:" + String(++n).padStart(2, "0") + ".000";
  const PR = { t: (s) => s, paper: { TOP: 40 }, toast: (m) => log.push(m), ls: { get: (k, d) => (ls.has(k) ? ls.get(k) : d), set: (k, x) => ls.set(k, x) }, el: () => ({}), $: () => null, $$: () => [] };
  PR.api = async (u, o) => {
    if (!o) return u.endsWith("v=" + v) ? { same: true } : { items: Array.from(db.values(), (x) => ({ ...x })), version: String(v), token: "t" };
    const b = o.body, s = b.sheet, old = db.get(s.id); let other = null; v++;
    if (old && b.base !== undefined && b.base !== old.updated && old.text !== s.text) { other = { ...old, id: "other" + n, updated: stamp() }; db.set(other.id, other); }
    const now = { ...s, updated: stamp(), created: s.created || stamp() }; db.set(s.id, now); return { sheet: { ...now }, other };
  };
  const win = { PR, addEventListener() {}, parent: null }; win.parent = win;
  const ctx = { window: win, document: { documentElement: { dataset: {} }, addEventListener() {} }, crypto: globalThis.crypto, setTimeout: () => 0, clearTimeout() {}, location: { origin: "" }, fetch: async () => ({}), addEventListener() {}, console, Date, Map, Set, JSON, Uint8Array };
  vm.createContext(ctx); vm.runInContext(src, ctx);
  return { store: PR.sheets.store, db, log, outside: (id, text) => { v++; db.set(id, { ...db.get(id), text, updated: stamp() }); } };
}
const seed = async (w) => { w.db.set("aaaaaaaaaaaa", { id: "aaaaaaaaaaaa", text: "原本", updated: "2026-12-29T09:00:00.000", created: "2026-12-29T08:00:00.000" }); await w.store.load(); return w.store.all.get("aaaaaaaaaaaa"); };

test("這裡還沒存的字、別處也改了：兩份都在，並說一聲", async () => {
  const w = world(), s = await seed(w); s.text = "這台寫的"; w.store.touch(s); w.outside(s.id, "另一台寫的"); await w.store.load();
  assert.equal(s.text, "這台寫的"); await w.store.save(s);
  assert.deepEqual(Array.from(w.db.values(), (x) => x.text).sort(), ["另一台寫的", "這台寫的"].sort()); assert.ok(w.log.some((m) => /兩份/.test(m)));
});
test("正在選字（注音還沒選好）時別處改了：先不收，打完存的時候兩份都在", async () => {
  const w = world(), s = await seed(w); s._ime = true; w.outside(s.id, "另一台寫的"); await w.store.load(); assert.equal(s.text, "原本");
  s._ime = false; s.text = "原本加字"; w.store.touch(s); await w.store.save(s);
  assert.deepEqual(Array.from(w.db.values(), (x) => x.text).sort(), ["另一台寫的", "原本加字"].sort());
});
test("這裡沒有在寫：換成新的，也通知畫面", async () => {
  const w = world(), s = await seed(w), got = []; w.store.on((ev, id) => got.push(ev + ":" + id)); w.outside(s.id, "另一台寫的"); await w.store.load();
  assert.equal(s.text, "另一台寫的"); assert.ok(got.includes("sheet:aaaaaaaaaaaa"));
});
test("桌面上正在寫的那一張收到新內容時，要交給編輯器換上（不能只換資料）", () => {
  const desk = fs.readFileSync(path.join(__dirname, "../easyread/web/js/sheets/desk.js"), "utf8"); assert.match(desk, /if \(q === act\) \{ q\.take\(\); return; \}/);
});
test("連著改兩張、都還沒存就關掉：兩張都救得回來", async () => {
  const w = world(), a = await seed(w), b = w.store.create({ text: "" }); a.text = "第一張改過"; w.store.touch(a); b.text = "新的一張"; w.store.touch(b);
  a.text = "原本"; a._dirty = false; w.store.all.delete(b.id);  // 像重開之後：手上是伺服器那一份，新的那張不在
  assert.ok(w.store.rescue()); assert.equal(w.store.all.get(a.id).text, "第一張改過"); assert.equal(w.store.all.get(b.id).text, "新的一張");
  await w.store.save(w.store.all.get(a.id)); await w.store.save(w.store.all.get(b.id)); assert.equal(w.store.rescue(), null);
});
