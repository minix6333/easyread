// 快速記事浮在最上面的一張（web/js/sheets/float.js）：開會、看投影片、別的程式全螢幕的時候都在上面，打字不用切回 FOLI。
// - 從桌面上把一張「浮起來」（位置、大小跟著那張紙），或按全系統的快捷鍵直接出一張新的（預設 ⌃⌥N，設定 → 快捷鍵可以改、可以關）；
// - 再按一次快捷鍵：正在上面打字就收起來，不然就叫回前面；
// - 關掉就是收起來（字早就存進文獻庫了，回桌面看得到）。位置、大小記在 userData/sheet-float.json。
const fs = require("fs");
const path = require("path");

const KEY = "Control+Alt+N";
const MIN = [230, 170];

function createSheetFloat({ app, BrowserWindow, globalShortcut, screen, preload, getUrl, getMain, openMain, openExternal }) {
  const wins = new Map();  // 紙的編號（新的一張是 new-1…）→ 視窗
  let seq = 0, key = "", last = null;
  const file = () => path.join(app.getPath("userData"), "sheet-float.json");
  try { last = JSON.parse(fs.readFileSync(file(), "utf8")); } catch (_) { last = null; }
  const remember = (win) => { try { last = win.getBounds(); fs.writeFileSync(file(), JSON.stringify(last)); } catch (_) { /* 記不住就用預設的 */ } };

  // 放在看得到的地方：螢幕換了、拔掉了，記著的位置可能已經不在畫面上
  function place(r) {
    const w = Math.max(MIN[0], Math.min(900, Math.round(r.w || (last && last.width) || 360))), h = Math.max(MIN[1], Math.min(1200, Math.round(r.h || (last && last.height) || 420)));
    const at = Number.isFinite(r.x) ? { x: r.x, y: r.y } : last ? { x: last.x, y: last.y } : null;
    const area = (at ? screen.getDisplayNearestPoint(at) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())).workArea;
    const x = at ? at.x : area.x + area.width - w - 28, y = at ? at.y : area.y + 28;
    return { width: w, height: h, x: Math.round(Math.max(area.x, Math.min(area.x + area.width - w, x))), y: Math.round(Math.max(area.y, Math.min(area.y + area.height - h, y))) };
  }
  function open(r) {
    r = r || {};
    const base = getUrl();
    if (!base) return false;
    const id = /^[a-z0-9]{8,20}$/.test(r.id || "") ? r.id : "", have = id && [...wins.values()].find((w) => w.sheet === id);
    if (have) { have.win.show(); have.win.focus(); return true; }
    const mac = process.platform === "darwin", b = place(r), n = !id && wins.size ? Math.min(6, wins.size) * 24 : 0;
    const win = new BrowserWindow({
      ...b, x: b.x - n, y: b.y + n, minWidth: MIN[0], minHeight: MIN[1], show: false, frame: false, alwaysOnTop: true, skipTaskbar: true, fullscreenable: false, maximizable: false, minimizable: false, title: "FOLI", hasShadow: true,
      // macOS：面板視窗——浮在別人的全螢幕上面、每個桌面都看得到，點它打字也不會把 FOLI 整個叫到前面。
      // Windows 的透明視窗不能拉大小，用一般的無框視窗（系統會加圓角和陰影）
      ...(mac ? { type: "panel", transparent: true, backgroundColor: "#00000000" } : { backgroundColor: "#fbf9f3", thickFrame: true }),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload },
    });
    const it = { win, sheet: id }, k = ++seq;
    wins.set(k, it);
    win.setAlwaysOnTop(true, mac ? "floating" : "pop-up-menu");
    if (mac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:\/\//i.test(url) && new URL(url).origin !== new URL(base).origin) openExternal(url); return { action: "deny" }; });
    win.webContents.on("will-navigate", (e, url) => { if (!String(url).startsWith(base + "/sheets")) e.preventDefault(); });
    win.once("ready-to-show", () => { win.show(); win.focus(); });
    win.on("close", () => remember(win));
    win.on("closed", () => wins.delete(k));
    win.loadURL(base + "/sheets?float=" + (id || "new") + (r.text ? "&text=" + encodeURIComponent(String(r.text).slice(0, 2000)) : ""));
    return true;
  }
  const mine = (sender) => [...wins.values()].find((w) => w.win.webContents === sender) || null;
  /* 小視窗自己要做的：close 收起來、home 回桌面（打開主視窗、紙散開）、new 再一張、id 新的那張存好了告訴這邊編號、pin 要不要一直在最上面 */
  function act(sender, action, arg) {
    const it = mine(sender);
    if (!it) throw new Error("Untrusted IPC sender");
    if (action === "close") it.win.close();
    else if (action === "id") it.sheet = String(arg || "");
    else if (action === "new") { const b = it.win.getBounds(); open({ x: b.x - 26, y: b.y + 26, w: b.width, h: b.height }); }
    else if (action === "pin") { it.win.setAlwaysOnTop(!!arg, process.platform === "darwin" ? "floating" : "pop-up-menu"); return !!arg; }
    else if (action === "home") { const id = it.sheet; it.win.close(); openMain(id); }
    return true;
  }
  /* 快捷鍵：正在上面打字 → 收起來；開著但沒在用 → 叫到前面；都沒有 → 新的一張 */
  function toggle() {
    const all = [...wins.values()], on = all.find((w) => w.win.isFocused());
    if (on) return on.win.close();
    if (all.length) { const w = all[all.length - 1].win; w.show(); return w.focus(); }
    open({});
  }
  function setKey(k) {
    k = k == null ? KEY : String(k).slice(0, 60);
    if (key) { try { globalShortcut.unregister(key); } catch (_) { /* 沒註冊過 */ } key = ""; }
    if (!k) return { ok: true, key: "" };
    let ok = false;
    try { ok = globalShortcut.register(k, toggle); } catch (_) { ok = false; }
    if (ok) key = k;
    return { ok, key: ok ? k : "" };
  }
  return { open, act, toggle, setKey, mine, count: () => wins.size, closeAll() { for (const w of [...wins.values()]) { try { w.win.close(); } catch (_) { /* 已經關了 */ } } }, dispose() { try { globalShortcut.unregisterAll(); } catch (_) { /* 還沒 ready */ } } };
}
module.exports = { createSheetFloat, KEY };
