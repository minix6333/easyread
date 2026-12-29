const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");

async function offlineReader() {
  const storage = new Map();
  const PR = {
    t: (s, v) => (v ? s.replace(/\{(\w+)\}/g, (m, k) => v[k]) : s),
    uid: () => "client", nowIso: () => "2026-10-01T00:00:00Z", emit() {},
    ls: { get: (key, fallback) => storage.get(key) || fallback, set: (key, value) => { storage.set(key, value); return true; } },
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/reader/store.js"), "utf8"), {
    window: { PR, addEventListener() {} }, location: { pathname: "" },
    document: { getElementById: () => ({ textContent: JSON.stringify({ paper: { meta: { source_sha256: "paper0001" } }, reader: {} }) }) },
    setTimeout() {}, clearTimeout() {},
  });
  await PR.load();
  return PR;
}

test("offline deletes survive delayed note creation and export/import", async () => {
  const note = { op: "note", note: { id: "n1", body: "old", updated: "2026-10-01T00:01:00Z" } };
  const remove = { op: "note_del", id: "n1", at: "2026-10-01T00:02:00Z" };
  for (const ops of [[note, remove], [remove, note]]) {
    const PR = await offlineReader();
    ops.forEach(op => PR.commit(op));
    assert.equal(PR.state.reader.notes.n1.deleted, true);
    assert.equal(PR.exportOps().ops.find(op => op.op === "note").note.deleted, true);
    PR.commit({ ...note, note: { ...note.note, updated: "2026-10-01T00:03:00Z" } });
    assert.ok(!PR.state.reader.notes.n1.deleted);
  }
});

/* 伺服器模式：假的後端，版本號照寫入次數加 */
async function onlineReader() {
  const storage = new Map(), timers = [], db = { notes: {}, v: 1 }, remote = [];
  const reply = (d) => ({ ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(d)) });
  const versions = () => ({ reader: "r" + db.v, paper: "p", discussion: "d", layout: "l", job: "j" });
  const PR = {
    pid: "abc", token: "t", t: (s) => s, uid: () => "client", nowIso: () => "2026-10-01T00:00:00Z", emit() {},
    ls: { get: (key, fallback) => storage.get(key) || fallback, set: (key, value) => { storage.set(key, value); return true; } },
  };
  const write = (ops) => { for (const o of ops) if (o.op === "note") db.notes[o.note.id] = o.note; db.v++; };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../easyread/web/js/reader/store.js"), "utf8"), {
    window: { PR, addEventListener() {} }, location: { pathname: "/read/abc", search: "", hash: "" }, document: { getElementById: () => null, hidden: false },
    setTimeout: (f) => timers.push(f), clearTimeout() {}, setInterval() {},
    fetch: async (u, o) => {
      if (/\/state$/.test(u)) return reply({ id: "abc", token: "t", paper: { meta: {} }, reader: { notes: {} }, versions: versions() });
      if (/\/ops$/.test(u)) { while (remote.length) write(remote.shift()); const before = "r" + db.v; write(JSON.parse(o.body).ops); return reply({ rev: db.v, before, after: "r" + db.v, versions: versions() }); }
      if (/\/versions$/.test(u)) return reply(versions());
      return reply({ data: { notes: db.notes }, version: "r" + db.v });
    },
  });
  await PR.load();
  return { PR, remote, send: async () => { while (timers.length) await timers.shift()(); } };
}
test("同時寫：自己存檔的那一刻別處也寫了一則，下次輪詢拿得到", async () => {
  const { PR, remote, send } = await onlineReader();
  remote.push([{ op: "note", note: { id: "from-elsewhere", body: "別處寫的", updated: "2026-10-01T00:01:00Z" } }]);
  PR.commit({ op: "note", note: { id: "mine", body: "我寫的", updated: "2026-10-01T00:01:00Z" } });
  await send();
  await PR.poll();
  assert.deepEqual(Object.keys(PR.state.reader.notes).sort(), ["from-elsewhere", "mine"]);
  PR.commit({ op: "note", note: { id: "mine2", body: "再一則", updated: "2026-10-01T00:02:00Z" } });
  await send();
  assert.equal(PR.state.versions.reader, "r4");  // 中間沒有別人寫：直接記上，不用整份再拿一次
});
