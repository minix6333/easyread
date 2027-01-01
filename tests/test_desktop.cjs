const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { EventEmitter } = require("node:events");
const { test } = require("node:test");

// 桌面精靈（sprite.cjs）自己有測試（test_sprite.cjs）：這裡只看主程式怎麼叫它
const calls = [];
const d_sprite = { start: () => calls.push("start"), stays: () => false, dispose: () => calls.push("dispose"), mine: () => false, wake() {}, status: () => ({ on: false }), set: (p) => p, open: () => true, permit: () => true, rebase: () => calls.push("rebase") };
async function desktop(platform = "darwin", lock = true, ready = true, argv = []) {
  const app = new EventEmitter();
  Object.assign(app, {
    commandLine: { appendSwitch() {} }, setPath() {}, getPath: () => "/tmp", getLocale: () => "zh-CN", isPackaged: true,
    requestSingleInstanceLock: () => lock, whenReady: () => Promise.resolve(), isReady: () => true,
    setAsDefaultProtocolClient(scheme) { this.protocol = scheme; },
    quit() { this.quitCalled = true; this.emit("before-quit", { preventDefault() {} }); },
    relaunch(o) { this.relaunched = true; this.relaunchArgs = o && o.args; }, exit() { this.exited = true; },
  });
  const windows = [], launches = [], menus = [], stages = [], handlers = new Map(), guests = new Map();
  // 右邊嵌外部網頁用的儲存區（session.fromPartition("persist:embed")）：記下主程式對它設了什麼
  const embed = { setUserAgent(ua) { this.ua = ua; }, setPermissionRequestHandler(fn) { this.ask = fn; }, setPermissionCheckHandler(fn) { this.check = fn; },
    webRequest: { onBeforeRequest(fn) { embed.filter = fn; }, onBeforeSendHeaders(fn) { embed.headers = fn; } }, clearStorageData: async () => { embed.cleared = true; }, clearCache: async () => {} };
  app.userAgentFallback = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) easyread-desktop/1.3.1 Chrome/152.0.0.0 Electron/44.5.1 Safari/537.36";
  const ipcMain = { handle(name, fn) { handlers.set(name, fn); } };
  class Window extends EventEmitter {
    constructor() { super(); this.webContents = new EventEmitter(); this.webContents.navigationHistory = { clear: () => { this.forgot = (this.forgot || 0) + 1; } }; this.webContents.setWindowOpenHandler = (fn) => { this.webContents.openHandler = fn; }; this.webContents.mainFrame = { url: "http://127.0.0.1:9876/" }; windows.push(this); }
    static getAllWindows() { return windows.filter(w => !w.closed); }
    async loadURL(url) { this.url = url; }
    show() { this.shown = true; }
    focus() { this.focused = true; }
    isMinimized() { return false; }
    isDestroyed() { return !!this.closed; }
    close() { this.closed = true; this.emit("closed"); }
  }
  const Menu = {
    buildFromTemplate(items) { return { items, popup() { menus.push(items); } }; },
    setApplicationMenu(menu) { app.menu = menu; },
  };
  const childProcess = {
    execFileSync: () => "__PATH__/usr/bin:/bin__PATH__",
    spawn(command, args, options) {
      const child = new EventEmitter();
      child.stdout = new EventEmitter(); child.stderr = new EventEmitter();
      child.kill = () => { child.killed = true; child.emit("exit", 0, "SIGTERM"); };
      launches.push({ command, args, options, child });
      if (ready) queueMicrotask(() => child.stdout.emit("data", "EasyRead 已启动：http://127.0.0.1:9876\n"));
      return child;
    },
  };
  const proc = new EventEmitter();
  Object.assign(proc, { platform, env: {}, resourcesPath: "/tmp/Resources", argv: ["EasyRead.exe", ...argv] });
  const fakeRequire = name => name === "electron" ? { app, BrowserWindow: Window, Menu, ipcMain, dialog: { showErrorBox() {}, showOpenDialog: async () => ({ canceled: false, filePaths: ["/tmp/chosen"] }) }, shell: { openExternal(url) { app.external = (app.external || []).concat(url); } }, session: { fromPartition(name) { embed.name = name; return embed; } }, webContents: { fromId: (id) => guests.get(id) || null } }
    : name === "child_process" ? childProcess : name === "fs" ? { existsSync: () => true }
    : name === "http" ? { request(url, options, callback) {
      const req = new EventEmitter(); req.setTimeout = () => {}; req.end = () => queueMicrotask(() => {
        const res = new EventEmitter(); res.statusCode = 200; res.setEncoding = () => {}; callback(res);
        res.emit("data", JSON.stringify(url.pathname === "/api/library" ? { token: "test-token" } : { ok: true }));
        res.emit("end");
        if (url.pathname === "/api/shutdown") launches[launches.length - 1].child.kill();
      }); return req;
    } }
    : name === "./startup-feedback.cjs" ? { ...require("../electron/startup-feedback.cjs"), mark(_app, stage) { stages.push(stage); }, loginShellPath: async () => "/usr/bin:/bin" }
    : name === "./desktop-updates.cjs" ? { registerUpdates() {} }
    : name === "./deep-link.cjs" ? require("../electron/deep-link.cjs")
    : name === "./native-dock.cjs" ? require("../electron/native-dock.cjs")
    : name === "./embed-bridge.cjs" ? require("../electron/embed-bridge.cjs")
    : name === "./sheet-float.cjs" ? require("../electron/sheet-float.cjs")
    : name === "./sprite.cjs" ? { createSprite: (o) => { d_sprite.opts = o; return d_sprite; } }
    : name === "./replace-text.cjs" ? require("../electron/replace-text.cjs")
    : name === "electron-updater" ? { autoUpdater: {} }
    : name === "./window-state.cjs" ? { options: () => ({ opts: { width: 1440, height: 960 }, maximized: false }), track() {} }
    : require(name);
  const source = fs.readFileSync(path.join(__dirname, "../electron/main.cjs"), "utf8");
  vm.runInNewContext(source, { require: fakeRequire, process: proc, __dirname: "/tmp/electron", setTimeout, clearTimeout, console });
  const settled = () => new Promise(resolve => setImmediate(resolve));
  await settled();
  return { app, windows, launches, menus, handlers, stages, settled, embed, guests };
}

test("macOS keeps native editing roles and offers input context actions", async () => {
  const d = await desktop();
  assert.deepEqual(Array.from(d.app.menu.items, x => x.role), ["appMenu", "editMenu", "window"]);
  d.windows[0].webContents.emit("context-menu", {}, { isEditable: true, selectionText: "", editFlags: { canPaste: true } });
  assert.ok(d.menus[0].some(x => x.role === "paste" && x.enabled));
  d.app.quit();
});

test("reopening a macOS window reuses one backend, even during repeated activation", async () => {
  const d = await desktop();
  d.windows[0].close();
  d.app.emit("activate"); d.app.emit("activate");
  await d.settled();
  assert.equal(d.launches.length, 1);
  assert.equal(d.windows.length, 2);
  d.app.emit("second-instance");
  assert.equal(d.windows[1].focused, true);
  d.app.quit();
  await d.settled();
  assert.equal(d.launches[0].child.killed, true);
});

test("the detached Ask AI window is allowed, other links go to the system browser, and it closes with the main window", async () => {
  const d = await desktop();
  const opened = [];
  const main = d.windows[0];
  const open = main.webContents.openHandler;
  // 同一個後端的 /read/<id>?chat=1：開成一個小視窗（問 AI 的獨立視窗，見 web/js/reader/chat-link.js）
  const chat = open({ url: "http://127.0.0.1:9876/read/abc123?chat=1" });
  assert.equal(chat.action, "allow");
  assert.ok(chat.overrideBrowserWindowOptions.width <= 520 && chat.overrideBrowserWindowOptions.webPreferences.contextIsolation);
  assert.equal(chat.overrideBrowserWindowOptions.webPreferences.nodeIntegration, false);
  // 沒有 ?chat=1 的閱讀頁、別的來源冒充的，都不開新視窗
  assert.equal(open({ url: "http://127.0.0.1:9876/read/abc123" }).action, "deny");
  assert.equal(open({ url: "http://evil.example/read/abc123?chat=1" }).action, "deny");
  assert.equal(open({ url: "not a url" }).action, "deny");
  assert.equal(JSON.stringify(d.app.external), JSON.stringify(["http://127.0.0.1:9876/read/abc123", "http://evil.example/read/abc123?chat=1"]));  // 交給系統瀏覽器
  // 那個視窗開出來之後：裡面的連結照同樣的規則；主視窗關了它跟著關
  const child = new EventEmitter();
  child.webContents = { setWindowOpenHandler(fn) { child.handler = fn; } };
  child.setMenuBarVisibility = (v) => { child.menuBar = v; };
  child.close = () => { opened.push("closed"); child.emit("closed"); };
  main.webContents.emit("did-create-window", child);
  assert.equal(child.menuBar, false);
  assert.equal(child.handler({ url: "http://127.0.0.1:9876/read/abc123" }).action, "deny");
  main.close();
  assert.deepEqual(opened, ["closed"]);
  d.app.quit();
});

test("the backend is asked for a fixed port so the page address (and what the page remembers) survives a restart", async () => {
  const d = await desktop();
  const args = d.launches[0].args;
  assert.equal(args[args.indexOf("--port") + 1], "47865");
  d.app.quit();
});

test("embedded web tools are locked down: own storage, no preload or Node, no local addresses, few permissions", async () => {
  const d = await desktop();
  const main = d.windows[0];
  // 掛上去之前收緊
  const prefs = { preload: "/evil.js", nodeIntegration: true, contextIsolation: false }, params = { src: "https://chatgpt.com/", partition: "" };
  let blocked = false;
  main.webContents.emit("will-attach-webview", { preventDefault() { blocked = true; } }, prefs, params);
  assert.equal(blocked, false);
  assert.equal(JSON.stringify([prefs.preload, prefs.nodeIntegration, prefs.contextIsolation, prefs.sandbox, params.partition]), JSON.stringify([undefined, false, true, true, "persist:embed"]));
  for (const src of ["http://127.0.0.1:47865/api/library", "file:///etc/passwd", "", "http://localhost:8765/"]) {
    blocked = false;
    main.webContents.emit("will-attach-webview", { preventDefault() { blocked = true; } }, {}, { src });
    assert.equal(blocked, true, src);
  }
  // 儲存區：報成一般的 Chrome、只給剪貼簿和全螢幕、連不到本機
  assert.ok(!/Electron|easyread/i.test(d.embed.ua) && /Chrome\/152\.0\.0\.0 /.test(d.embed.ua));
  // Google 登入那一站：報成 Firefox（它擋嵌入的 Chrome），而且不送 Chrome 才有的 sec-ch-ua；別的網站原樣
  const sent = (url) => { let r; d.embed.headers({ url, requestHeaders: { "User-Agent": d.embed.ua, "sec-ch-ua": '"Chromium";v="152"', "sec-ch-ua-mobile": "?0", Accept: "*/*" } }, (x) => { r = x.requestHeaders; }); return r; };
  const g = sent("https://accounts.google.com/v3/signin/identifier");
  assert.ok(/^Mozilla\/5\.0 \(.+; rv:(\d+)\.0\) Gecko\/20100101 Firefox\/\1\.0$/.test(g["User-Agent"]) && +/Firefox\/(\d+)/.exec(g["User-Agent"])[1] >= 150);
  assert.equal(JSON.stringify(Object.keys(g).sort()), JSON.stringify(["Accept", "User-Agent"]));
  const other = sent("https://chatgpt.com/backend-api/me");
  assert.equal(JSON.stringify([other["User-Agent"], other["sec-ch-ua-mobile"]]), JSON.stringify([d.embed.ua, "?0"]));
  assert.equal(sent("https://accounts.google.com.evil.example/x")["User-Agent"], d.embed.ua);  // 只認那一個主機
  const allowed = (p) => { let r; d.embed.ask({}, p, (ok) => { r = ok; }); return r; };
  assert.equal(JSON.stringify(["clipboard-read", "fullscreen", "media", "notifications", "geolocation"].map(allowed)), JSON.stringify([true, true, false, false, false]));
  const cancelled = (url) => { let r; d.embed.filter({ url }, (x) => { r = x.cancel; }); return r; };
  assert.equal(JSON.stringify(["http://127.0.0.1:47865/api/library", "http://localhost:3000/x", "https://chatgpt.com/backend-api"].map(cancelled)), JSON.stringify([true, true, false]));
  // 嵌的網頁要開新視窗：登入的小彈窗放行（同一個儲存區），一般連結交給系統瀏覽器，本機位址擋掉
  const guest = new EventEmitter();
  guest.getType = () => "webview";
  guest.setWindowOpenHandler = (fn) => { guest.open = fn; };
  d.app.emit("web-contents-created", {}, guest);
  const popup = guest.open({ url: "https://accounts.google.com/o/oauth2/auth", disposition: "new-window" });
  assert.equal(popup.action, "allow");
  assert.equal(popup.overrideBrowserWindowOptions.webPreferences.partition, "persist:embed");
  assert.equal(guest.open({ url: "https://example.org/paper", disposition: "foreground-tab" }).action, "deny");
  assert.equal(JSON.stringify(d.app.external), JSON.stringify(["https://example.org/paper"]));
  assert.equal(guest.open({ url: "http://127.0.0.1:47865/", disposition: "new-window" }).action, "deny");
  let stopped = false;
  guest.emit("will-navigate", { preventDefault() { stopped = true; } }, "file:///etc/passwd");
  assert.equal(stopped, true);
  d.app.quit();
});

test("selected text in an AI answer on the right can be saved, found or used to jump to a page; files only go to FOLI's own panel", async () => {
  const d = await desktop();
  const main = d.windows[0];
  main.isDestroyed = () => false;
  main.webContents.isDestroyed = () => false;
  const sent = [];
  main.webContents.send = (channel, msg) => sent.push([channel, msg]);
  const guest = new EventEmitter();
  Object.assign(guest, { id: 42, getType: () => "webview", hostWebContents: main.webContents, setWindowOpenHandler() {}, isDestroyed: () => false, session: d.embed });
  d.app.emit("web-contents-created", {}, guest);
  guest.emit("context-menu", {}, { isEditable: false, selectionText: "推導見第 3 頁", editFlags: {} });
  const items = d.menus[d.menus.length - 1];
  const same = (a, b) => assert.equal(JSON.stringify(a), JSON.stringify(b));  // vm 裡的物件和外面的字面值比 deepEqual 會不相等
  same(items.filter((x) => x.label).map((x) => x.label), ["儲存為筆記", "在浮動視窗提問", "在文件中搜尋", "前往第 3 頁"]);
  items.find((x) => x.label === "前往第 3 頁").click();
  same(sent, [["easyread:embed-action", { action: "page", page: 3, id: 42 }]]);
  // 不是掛在 FOLI 主視窗上的網頁（登入用的小彈窗之類）：只有複製
  const popup = new EventEmitter();
  Object.assign(popup, { id: 43, getType: () => "window", setWindowOpenHandler() {}, session: d.embed, isDestroyed: () => false });
  d.app.emit("web-contents-created", {}, popup);
  popup.emit("context-menu", {}, { isEditable: false, selectionText: "第 3 頁", editFlags: {} });
  same(d.menus[d.menus.length - 1].map((x) => x.role || x.label), ["copy"]);
  // 附檔：只交給主視窗上的外部工具欄網頁、只交 FOLI 快取 share 資料夾裡的檔案
  const give = d.handlers.get("easyread:embed-files");
  const from = { sender: main.webContents, senderFrame: main.webContents.mainFrame };
  d.guests.set(43, popup);
  same(await give(from, { id: 43, files: ["/tmp/cache/abcd1234/share/x.pdf"] }), { ok: false, error: "target" });
  d.guests.set(42, guest);
  same(await give(from, { id: 42, files: ["/etc/hosts"] }), { ok: false, error: "files" });
  await assert.rejects(() => give({ sender: {}, senderFrame: {} }, { id: 42, files: [] }), /Untrusted/);
  d.app.quit();
});

test("a second app instance exits before starting a backend", async () => {
  const d = await desktop("darwin", false);
  assert.equal(d.app.quitCalled, true);
  assert.equal(d.launches.length, 0);
});

test("Windows retains its existing menu behavior", async () => {
  const d = await desktop("win32");
  assert.equal(d.app.menu, null);
  d.app.quit();
});

test("the startup window is visible while the backend is still starting", async () => {
  const d = await desktop("darwin", true, false);
  assert.equal(d.windows.length, 1);
  assert.equal(d.windows[0].shown, true);
  assert.match(d.windows[0].url, /^data:text\/html/);
  assert.ok(d.stages.indexOf("startup-window-visible") < d.stages.indexOf("backend-spawn"));
  d.launches[0].child.stdout.emit("data", "EasyRead 已启动：http://127.0.0.1:9876\n");
  await d.settled();
  assert.equal(d.windows[0].url, "http://127.0.0.1:9876");
  assert.equal(d.windows[0].forgot, 1);  // 載入畫面不留在上一頁的歷史裡：滑鼠的上一頁按下去會退回那裡、停住出不來
  assert.ok(d.stages.includes("library-loaded"));
  d.app.quit(); await d.settled();
});

test("login shell discovery yields without blocking and tolerates shell errors", async () => {
  const { loginShellPath } = require("../electron/startup-feedback.cjs");
  let callback;
  const pending = loginShellPath("darwin", "/bin/zsh", (_shell, _args, options, done) => {
    assert.equal(options.timeout, 5000); callback = done;
  });
  assert.ok(pending instanceof Promise);
  callback(null, "noise\n__PATH__/usr/local/bin:/usr/bin__PATH__\n");
  assert.equal(await pending, "/usr/local/bin:/usr/bin");
  assert.equal(await loginShellPath("darwin", "/bin/zsh", (_s, _a, _o, done) => done(new Error("timeout"))), "");
  assert.equal(await loginShellPath("win32", "", () => { throw new Error("unexpected shell"); }), "");
});


test("the login shell PATH from last time is used right away and refreshed in the background", async () => {
  const { fastShellPath } = require("../electron/startup-feedback.cjs");
  const files = {};
  const fsx = { readFileSync: (f) => { if (!(f in files)) throw new Error("ENOENT"); return files[f]; }, writeFileSync: (f, d) => { files[f] = d; } };
  // 第一次：沒存過，只能等問完；問到的存起來
  assert.equal(await fastShellPath("/u/shell-path.json", async () => "/opt/homebrew/bin:/usr/bin", fsx), "/opt/homebrew/bin:/usr/bin");
  assert.equal(JSON.parse(files["/u/shell-path.json"]).path, "/opt/homebrew/bin:/usr/bin");
  // 之後：不等（問的那個還沒回來就先用存著的），背景問到新的就換掉存的那份
  let answer;
  const asked = new Promise((r) => { answer = r; });
  assert.equal(await fastShellPath("/u/shell-path.json", () => asked, fsx), "/opt/homebrew/bin:/usr/bin");
  answer("/new/bin:/usr/bin"); await asked; await new Promise((r) => setImmediate(r));
  assert.equal(JSON.parse(files["/u/shell-path.json"]).path, "/new/bin:/usr/bin");
  // 檔案壞了、讀不到、問失敗：都不會出錯
  files["/u/bad.json"] = "{";
  assert.equal(await fastShellPath("/u/bad.json", async () => { throw new Error("timeout"); }, fsx), "");
  assert.equal(await fastShellPath("/u/x.json", async () => "/a", { existsSync: () => true }), "/a");
});

test("cloud library IPC restricts folder picking and relaunch to the local main frame", async () => {
  const d = await desktop();
  const sender = d.windows[0].webContents;
  const event = { sender, senderFrame: sender.mainFrame };
  assert.equal(await d.handlers.get("easyread:pick-folder")(event), "/tmp/chosen");
  await assert.rejects(d.handlers.get("easyread:pick-folder")({ sender: {}, senderFrame: sender.mainFrame }), /Untrusted/);
  await assert.rejects(d.handlers.get("easyread:pick-folder")({ sender, senderFrame: { url: "https://example.com" } }), /Untrusted/);
  await d.handlers.get("easyread:relaunch")(event);
  assert.equal(d.launches[0].child.killed, true);
  assert.equal(d.app.relaunched, true);
  assert.equal(d.app.exited, true);
});

const SHA = "a".repeat(64);

test("easyread:// links open the paper once the backend is ready", async () => {
  const d = await desktop("win32", true, true, [`easyread://open?sha256=${SHA}&block=p3-2`]);
  await d.settled();
  assert.equal(d.app.protocol, "easyread");
  assert.equal(d.windows[0].url, `http://127.0.0.1:9876/open?sha256=${SHA}&block=p3-2`);
  d.app.quit();
});

test("a link from a second instance reuses the open window", async () => {
  const d = await desktop("win32");
  await d.settled();
  d.app.emit("second-instance", {}, ["EasyRead.exe", "easyread://open?id=abc123def456"]);
  assert.equal(d.windows.length, 1);
  assert.equal(d.windows[0].url, "http://127.0.0.1:9876/open?id=abc123def456");
  assert.equal(d.windows[0].focused, true);
  d.app.quit();
});

test("macOS open-url links are handled and unknown links ignored", async () => {
  const d = await desktop();
  await d.settled();
  d.app.emit("open-url", { preventDefault() {} }, "easyread://other?id=abc123def456");
  assert.equal(d.windows[0].url, "http://127.0.0.1:9876");
  d.app.emit("open-url", { preventDefault() {} }, `easyread://open?sha256=${SHA}&block=<x>`);
  assert.equal(d.windows[0].url, `http://127.0.0.1:9876/open?sha256=${SHA}`);
  d.app.quit();
});


test("⌘W on macOS closes a tab, not the whole window: the Window menu sends it to the shell", async () => {
  const d = await desktop();
  const win = d.windows[0], sent = [];
  win.webContents.send = (channel, msg) => sent.push([channel, msg]);
  win.isDestroyed = () => false;
  const items = Array.from(d.app.menu.items.find(x => x.role === "window").submenu);
  const close = items.find(x => x.accelerator === "CmdOrCtrl+W"), reopen = items.find(x => x.accelerator === "CmdOrCtrl+Shift+T");
  assert.ok(close && reopen && items.some(x => x.role === "minimize") && !items.some(x => x.role === "close"));
  // 外殼還沒載進來（啟動畫面）：照舊關視窗
  win.webContents.getURL = () => "file:///tmp/electron/starting.html";
  reopen.click({}, win);
  assert.equal(win.closed, undefined);
  // 外殼在：送給它，視窗不關
  win.webContents.getURL = () => "http://127.0.0.1:9876/";
  close.click({}, win);
  reopen.click({}, win);
  assert.deepEqual(JSON.parse(JSON.stringify(sent)), [["easyread:shell-key", { key: "w", shift: false }], ["easyread:shell-key", { key: "t", shift: true }]]);
  assert.equal(win.closed, undefined);
  // 別的視窗（獨立的問 AI）：關那個視窗，不動主視窗的分頁
  const other = { close() { this.closed = true; } };
  close.click({}, other);
  assert.equal(other.closed, true);
  assert.equal(sent.length, 2);
  // 啟動畫面上按 ⌘W：關視窗
  win.webContents.getURL = () => "file:///tmp/electron/starting.html";
  close.click({}, win);
  assert.equal(win.closed, true);
  d.app.quit();
});

test("the sprite can ask for a settings page while the main window is still opening; restarting never comes back as sprite only", async () => {
  const d = await desktop("darwin", true, true, ["--sprite"]), sent = []; await d.settled(); await d.settled(); const win = d.windows.at(-1); win.webContents.send = (_c, m) => sent.push(m);
  await d.settled(); d_sprite.opts.openMain("sprite"); assert.deepEqual(JSON.parse(JSON.stringify(sent.at(-1))), { key: "settings", tab: "sprite" });
  win.close(); sent.length = 0; d_sprite.opts.openMain("sheet"); const next = d.windows.at(-1); assert.notEqual(next, win, "重新開一個主視窗"); next.webContents.send = (_c, m) => sent.push(m); assert.equal(sent.length, 0, "還在載入：先留著");
  for (let i = 0; i < 20 && !sent.length; i++) await d.settled(); assert.deepEqual(JSON.parse(JSON.stringify(sent)), [{ key: "sheets" }], "載好了才送");
  const event = { sender: next.webContents, senderFrame: next.webContents.mainFrame }; await d.handlers.get("easyread:relaunch")(event).catch(() => 0); if (d.app.relaunched) assert.ok(!(d.app.relaunchArgs || []).includes("--sprite"));
});

test("a backend that dies on its own is started again and open pages keep their address; a shutdown we asked for is not", async () => {
  const d = await desktop(); await d.settled(); await d.settled(); const wait = (ms) => new Promise((r) => setTimeout(r, ms)), win = d.windows[0], n = calls.filter((x) => x === "rebase").length; win.loads = 0; const load = win.loadURL.bind(win); win.loadURL = (u) => { win.loads++; return load(u); };
  d.launches[0].child.emit("exit", 1, null); await wait(620); await d.settled(); await d.settled(); assert.equal(d.launches.length, 2, "自己重開"); assert.equal(win.loads, 0, "網址沒變，頁面不重新載入"); assert.equal(calls.filter((x) => x === "rebase").length, n + 1, "精靈重新連上");
  for (let i = 1; i < 5; i++) { d.launches.at(-1).child.emit("exit", 1, null); await wait(560); await d.settled(); await d.settled(); } assert.equal(d.launches.length, 4, "連續三次就不再試");
  const e = await desktop(); await e.settled(); await e.settled(); e.app.emit("before-quit", { preventDefault() {} }); await wait(700); assert.equal(e.launches.length, 1, "結束時不會又開一個");
});

