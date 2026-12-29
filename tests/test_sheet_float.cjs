// 快速記事浮在最上面的一張（electron/sheet-float.cjs）：開在哪裡、快捷鍵開關、同一張不開兩個、只有自己的視窗叫得動。  node --test tests/test_sheet_float.cjs
const assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { EventEmitter } = require("node:events"), { test } = require("node:test");
const { createSheetFloat, KEY } = require("../electron/sheet-float.cjs");

function rig(o = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "foli-float-")), wins = [], keys = new Map(), opened = [], main = [];
  class Win extends EventEmitter {
    constructor(opts) { super(); this.opts = opts; this.b = { x: opts.x, y: opts.y, width: opts.width, height: opts.height }; this.webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler: (f) => { this.wo = f; } }); wins.push(this); }
    setAlwaysOnTop(on) { this.top = on; } setVisibleOnAllWorkspaces() {} loadURL(u) { this.url = u; this.emit("ready-to-show"); } show() { this.shown = true; } focus() { wins.forEach((w) => { w.f = false; }); this.f = true; } isFocused() { return !!this.f; } getBounds() { return this.b; }
    close() { this.emit("close"); this.closed = true; this.f = false; this.emit("closed"); }
  }
  const area = { x: 0, y: 25, width: 1440, height: 875 };
  const f = createSheetFloat({ app: { getPath: () => dir }, BrowserWindow: Win, screen: { getDisplayNearestPoint: () => ({ workArea: area }), getCursorScreenPoint: () => ({ x: 5, y: 5 }) }, preload: "p.cjs",
    globalShortcut: { register: (k, fn) => { if (o.taken === k) return false; keys.set(k, fn); return true; }, unregister: (k) => keys.delete(k), unregisterAll: () => keys.clear() },
    getUrl: () => (o.down ? "" : "http://127.0.0.1:47865"), getMain: () => null, openMain: (id) => main.push(id), openExternal: (u) => opened.push(u) });
  return { f, wins, keys, opened, main, dir, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("浮起來的那張放在看得到的地方，一直在最上面，網址只帶編號", () => {
  const r = rig();
  r.f.open({ id: "abcd1234efgh", x: 5000, y: -900, w: 420, h: 520 });
  const w = r.wins[0];
  assert.equal(w.url, "http://127.0.0.1:47865/sheets?float=abcd1234efgh");
  assert.deepEqual([w.b.x, w.b.y], [1440 - 420, 25]);
  assert.equal(w.top, true); assert.equal(w.opts.frame, false); assert.equal(w.opts.webPreferences.sandbox, true);
  r.f.open({ id: "abcd1234efgh" }); assert.equal(r.wins.length, 1);  // 同一張：叫到前面就好
  r.f.open({ id: "../../etc" }); assert.match(r.wins[1].url, /float=new$/);
  r.done();
});
test("快捷鍵：沒有就新的一張、正在寫就收起來、開著沒在用就叫到前面；位置記得住", () => {
  const r = rig();
  assert.deepEqual(r.f.setKey(null), { ok: true, key: KEY });
  const hit = r.keys.get(KEY);
  hit(); assert.equal(r.wins.length, 1);
  r.wins[0].f = false; hit(); assert.equal(r.wins.length, 1); assert.equal(r.wins[0].f, true);
  r.wins[0].b = { x: 300, y: 200, width: 333, height: 444 };
  hit(); assert.equal(r.wins[0].closed, true); assert.equal(r.f.count(), 0);
  hit(); assert.deepEqual(r.wins[1].b, { x: 300, y: 200, width: 333, height: 444 });
  assert.deepEqual(r.f.setKey(""), { ok: true, key: "" }); assert.equal(r.keys.size, 0);
  r.done();
});
test("被別的程式用走的按鍵會說不行；後端還沒好就不開", () => {
  const r = rig({ taken: "Alt+Space" });
  assert.deepEqual(r.f.setKey("Alt+Space"), { ok: false, key: "" });
  r.done();
  const d = rig({ down: true }); assert.equal(d.f.open({}), false); assert.equal(d.wins.length, 0); d.done();
});
test("小視窗自己的動作：收起來、再一張、回桌面；別的頁面叫不動，連結交給瀏覽器", () => {
  const r = rig();
  r.f.open({}); const w = r.wins[0];
  assert.throws(() => r.f.act({}, "close"));
  r.f.act(w.webContents, "id", "zzzz1111yyyy"); r.f.act(w.webContents, "new"); assert.equal(r.wins.length, 2);
  assert.equal(r.f.act(w.webContents, "pin", false), false); assert.equal(w.top, false);
  assert.deepEqual(w.wo({ url: "https://arxiv.org/abs/1" }), { action: "deny" }); assert.deepEqual(r.opened, ["https://arxiv.org/abs/1"]);
  r.f.act(w.webContents, "home"); assert.deepEqual(r.main, ["zzzz1111yyyy"]); assert.equal(w.closed, true);
  let stopped = false; r.wins[1].webContents.emit("will-navigate", { preventDefault: () => { stopped = true; } }, "https://evil.example/"); assert.equal(stopped, true);
  r.done();
});
