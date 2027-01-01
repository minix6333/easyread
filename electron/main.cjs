const { app, BrowserWindow, dialog, Menu, shell, ipcMain, session, nativeTheme, webContents, globalShortcut, screen, clipboard, systemPreferences, powerMonitor, desktopCapturer } = require("electron");
const { execFileSync, spawn, execFile } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");
const windowState = require("./window-state.cjs");
const { URL } = require("url");
const http = require("http");
const startup = require("./startup-feedback.cjs");
const { registerUpdates } = require("./desktop-updates.cjs");
const deepLink = require("./deep-link.cjs");
const { createNativeDock } = require("./native-dock.cjs");
const embedBridge = require("./embed-bridge.cjs");
const { createSheetFloat } = require("./sheet-float.cjs");
const { createSprite } = require("./sprite.cjs");
const { replaceText } = require("./replace-text.cjs");

// 視窗快取等放 %APPDATA%\EasyRead（預設會用 package.json 的 name，叫 easyread-desktop）。
// 論文和設定不放這裡：打包後的後端預設用 ~/EasyRead，和 pip 安裝版同一個位置，使用者找得到、好備份。
// EASYREAD_USER_DATA：開發、測試時另外指定（才能和正在用的那一份同時開，不搶同一把鎖）
/* 顯示卡那邊留著的圖（頁面、封面解開後的貼圖）最多 96 MB：預設兩百多，記憶體吃緊的電腦會被擠去硬碟，整台都變慢。
   看得到的頁最多三四張、一張十幾 MB，96 夠用；來回切分頁、快速捲動量過，順暢度一樣 */
app.commandLine.appendSwitch("force-gpu-mem-discardable-limit-mb", "96");
app.setPath("userData", process.env.EASYREAD_USER_DATA || path.join(app.getPath("appData"), "EasyRead"));
startup.mark(app, "electron-entry");

// 桌面版自己的幾句報錯跟系統語言走（介面語言由後端決定，見 easyread/i18n.py）
const isZh = () => app.getLocale().toLowerCase().startsWith("zh");
let backend;
let mainWindow;
let backendReady;
let windowOpening = false;
let backendUrl;
let quitting = false;
let pendingOpen = deepLink.fromArgv(process.argv);
// 後端固定先試這個連接埠（被占用時後端自己換一個空的）。網址每次都一樣，頁面存在瀏覽器裡的東西
// （開著哪些分頁、怎麼分割、右邊嵌了哪些外部工具）下次開 App 才還在；以前每次隨機一個埠，等於每次都是新的網站。
const DESKTOP_PORT = "47865";
// 右邊嵌的外部網頁（ChatGPT 之類，見 web/js/dock.js）用的獨立儲存區：登入狀態留在這裡，和 EasyRead 自己的頁面分開
const EMBED_PARTITION = "persist:embed";

function projectRoot() {
  return path.resolve(__dirname, "..");
}

function packagedBackend() {
  const name = process.platform === "win32" ? "easyread-backend.exe" : "easyread-backend";
  // PyInstaller 目錄版：resources/backend/easyread-backend/easyread-backend（啟動不用解壓）；舊的單檔版放在 resources/backend/ 下
  const dir = path.join(process.resourcesPath, "backend", "easyread-backend", name);
  return fs.existsSync(dir) ? dir : path.join(process.resourcesPath, "backend", name);
}

function backendCommand() {
  if (app.isPackaged) {
    const executable = packagedBackend();
    if (!fs.existsSync(executable)) {
      throw new Error(isZh() ? `找不到打包後的 FOLI 後端：${executable}` : `Bundled FOLI backend not found: ${executable}`);
    }
    return { command: executable, args: ["serve", "--port", DESKTOP_PORT], cwd: os.homedir() };
  }

  const root = projectRoot();
  const python = process.platform === "win32"
    ? path.join(root, ".venv", "Scripts", "python.exe")
    : path.join(root, ".venv", "bin", "python");
  const command = fs.existsSync(python) ? python : (process.platform === "win32" ? "python" : "python3");
  return { command, args: ["-m", "easyread", "serve", "--port", process.env.EASYREAD_DESKTOP_PORT || DESKTOP_PORT], cwd: root };
}

// macOS / Linux 從啟動台、桌面圖示開啟時，拿不到終端裡配的 PATH（Homebrew、npm 全域性目錄），
// 後端會找不到 claude / codex。向使用者的登入 shell 要一份 PATH 補上。
let stopping = false;  // 是我們要後端停的（更新、重新啟動）；不是的話就是意外關閉，要自己拉起來
const deaths = [];
/* 後端意外關閉（當掉、被系統收掉）：自己重開。埠是固定的，開著的頁面網址不變，拿到新的權杖就接得上（common/util.js 的 PR.api）；
   十分鐘內連續三次就不再試，免得一直重開 */
function reviveBackend(was) {
  const now = Date.now(); while (deaths.length && now - deaths[0] > 600000) deaths.shift();
  if (deaths.length >= 3) return; deaths.push(now);
  setTimeout(() => {
    if (quitting || backend) return;
    startBackend().then((url) => { if (url !== was && mainWindow && !mainWindow.isDestroyed()) mainWindow.loadURL(url); sprite.rebase(); }, () => 0);
  }, 500);
}
function startBackend() {
  // On macOS an app can stay alive after its last window closes. Reopening
  // the window must reuse that backend, rather than orphaning the old one.
  if (backendReady) return backendReady;
  backendReady = (async () => {
  stopping = false;
  const launch = backendCommand();
  const env = { ...process.env, PYTHONUTF8: "1", EASYREAD_SYSTEM_LANG: app.getLocale() };  // 後端按它決定介面語言
  startup.mark(app, "shell-path-start");
  const shellPath = await startup.fastShellPath(path.join(app.getPath("userData"), "shell-path.json"), () => startup.loginShellPath(process.platform), fs);
  startup.mark(app, "shell-path-ready");
  if (quitting) throw new Error(isZh() ? "啟動已取消" : "Startup cancelled");
  if (shellPath) {
    env.PATH = [...new Set([...shellPath.split(":"), ...(env.PATH || "").split(":")].filter(Boolean))].join(":");
  }
  if (process.platform !== "win32") {
    const fallback = [path.join(os.homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];
    env.PATH = [...new Set([...(env.PATH || "").split(":"), ...fallback.filter(p => fs.existsSync(p))].filter(Boolean))].join(":");
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let output = "";
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn(value);
    };
    const timer = setTimeout(() => {
      finish(reject, new Error((isZh() ? "FOLI 後端啟動超時。" : "FOLI backend timed out while starting. ") + output.slice(-500)));
      stopBackend();
    }, 30000);

    startup.mark(app, "backend-spawn");
    backend = spawn(launch.command, launch.args, {
      cwd: launch.cwd,
      env,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    backend.stdout.on("data", (chunk) => {
      output = (output + chunk.toString()).slice(-65536);
      const match = output.match(/EasyRead\s+已启动：\s*(http:\/\/127\.0\.0\.1:\d+)/);
      if (match && !settled) { startup.mark(app, "backend-http-ready"); backendUrl = match[1]; finish(resolve, match[1]); }
    });
    backend.stderr.on("data", (chunk) => {
      output = (output + chunk.toString()).slice(-65536);
    });
    backend.once("error", (error) => finish(reject, error));
    backend.once("exit", (code, signal) => {
      if (!settled) finish(reject, new Error((isZh() ? `FOLI 後端退出（code=${code}, signal=${signal}）。` : `FOLI backend exited (code=${code}, signal=${signal}). `) + output.slice(-500)));
      const was = backendUrl, lost = was && !quitting && !stopping;
      backend = undefined;
      backendReady = undefined;
      backendUrl = undefined;
      if (lost) reviveBackend(was);
    });
  });
  })();
  backendReady.catch(() => { backendReady = undefined; });
  return backendReady;
}

function backendJson(endpoint, token) {
  return new Promise((resolve, reject) => {
    const req = http.request(new URL(endpoint, backendUrl), {
      method: token ? "POST" : "GET",
      headers: token ? { "X-Token": token, "Content-Type": "application/json", "Content-Length": 2 } : {},
    }, res => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", part => { body += part; });
      res.on("end", () => {
        try {
          const data = JSON.parse(body);
          if (res.statusCode !== 200) return reject(new Error(data.error || `HTTP ${res.statusCode}`));
          resolve(data);
        } catch (error) { reject(error); }
      });
    });
    req.setTimeout(8000, () => req.destroy(new Error(isZh() ? "後端關閉超時，請稍後重試" : "Backend shutdown timed out. Try again later.")));
    req.on("error", reject);
    req.end(token ? "{}" : undefined);
  });
}

async function stopBackendGracefully() {
  const child = backend;
  if (!child) return;
  const info = await backendJson("/api/library");
  stopping = true;
  try { await backendJson("/api/shutdown", info.token); } catch (error) { stopping = false; throw error; }  // 正在翻譯，不給關：照常開著
  // 後端清掉佔用標記、關閉 HTTP 服務後才啟動新程序。
  if (backend !== child) return;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => { child.removeListener("exit", exited); reject(new Error(isZh() ? "後端尚未退出，請稍後重試" : "The backend has not exited yet. Try again later.")); }, 8000);
    function exited() { clearTimeout(timer); resolve(); }
    child.once("exit", exited);
  });
}

function trustedWindow(event) {
  if (!mainWindow || event.sender !== mainWindow.webContents || event.senderFrame !== mainWindow.webContents.mainFrame ||
      !backendUrl || new URL(event.senderFrame.url).origin !== backendUrl) {
    throw new Error("Untrusted IPC sender");
  }
}

// 介面主題跟著 App 的設定走：視窗材質（vibrancy）的明暗由系統外觀決定，所以要一起切
ipcMain.handle("easyread:theme", (event, theme) => {
  nativeTheme.themeSource = theme === "dark" || theme === "light" ? theme : "system";
  return nativeTheme.shouldUseDarkColors;
});
ipcMain.handle("easyread:pick-folder", async event => {
  trustedWindow(event);
  const result = await dialog.showOpenDialog(mainWindow, { properties: ["openDirectory", "createDirectory"] });
  return result.canceled ? null : result.filePaths[0] || null;
});
ipcMain.handle("easyread:relaunch", async event => {
  trustedWindow(event);
  await stopBackendGracefully();
  app.relaunch({ args: process.argv.slice(1).filter((a) => a !== "--sprite") });  // 開機時只請精靈出來的那個參數不帶過去，不然重開後沒有主視窗
  app.exit(0);
});

// 筆記匯出 PDF／長圖：開一個看不到的視窗載入同一份筆記的列印版（web/js/note/export.js 的 ?print=1），印好把 PDF 交回去
ipcMain.handle("easyread:note-print", async (event, o) => {
  trustedWindow(event);
  const target = String((o && o.path) || "");
  if (!/^\/note\/[a-z0-9]{6,24}\?print=1$/.test(target)) throw new Error("bad note path");
  const win = new BrowserWindow({ show: false, width: 900, height: 1200, webPreferences: { session: mainWindow.webContents.session, contextIsolation: true, sandbox: true, backgroundThrottling: false } });
  try {
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    await win.loadURL(backendUrl + target);
    let height = 0;
    for (let i = 0; i < 300 && !height; i++) {  // 圖、公式、字型都好了才印（最多等 30 秒）
      height = await win.webContents.executeJavaScript("(window.PR && window.PR.printReady) || 0");
      if (!height) await new Promise(r => setTimeout(r, 100));
    }
    if (!height) throw new Error("The note did not finish loading");
    if (!o.long) return await win.webContents.printToPDF({ pageSize: "A4", printBackground: true, generateDocumentOutline: true, generateTaggedPDF: true, margins: { top: 0.6, bottom: 0.6, left: 0.62, right: 0.62 } });
    await win.webContents.executeJavaScript("document.body.classList.add('long'); new Promise(r => setTimeout(() => r(1), 120))");
    height = await win.webContents.executeJavaScript("Math.ceil(document.querySelector('.np-sheet').getBoundingClientRect().height)");
    return await win.webContents.printToPDF({ pageSize: { width: 900 / 96, height: Math.min(199, (height + 4) / 96) }, printBackground: true, margins: { top: 0, bottom: 0, left: 0, right: 0 } });
  } finally {
    win.destroy();
  }
});

function stopBackend() {
  backendReady = undefined;
  if (backend && !backend.killed) {
    if (process.platform === "win32") {
      // PyInstaller's one-file launcher creates a child process. Killing only
      // the launcher would leave the local HTTP service running after exit.
      try {
        execFileSync("taskkill", ["/pid", String(backend.pid), "/t", "/f"], {
          windowsHide: true,
          stdio: "ignore",
        });
      } catch (_) {
        // The process may already have exited while the window was closing.
      }
    } else {
      backend.kill();
    }
    backend = undefined;
  }
}

// 叫到最前面（瀏覽器擴充功能的「打開 FOLI」：easyread://show）
function front() {
  if (!app.isReady()) return;  // 還在啟動：等一下自己會開
  if (!mainWindow) return void createWindow();
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// 快速記事浮在最上面的一張、全系統的快捷鍵（sheet-float.cjs）
const sheetFloat = createSheetFloat({
  app, BrowserWindow, globalShortcut, screen, preload: path.join(__dirname, "preload.cjs"),
  getUrl: () => backendUrl, getMain: () => mainWindow, openExternal: (url) => shell.openExternal(url),
  openMain: (id) => { front(); tellShell({ key: "sheets", id: String(id || "") }); },
});
ipcMain.handle("easyread:sheet-float", (event, action, arg) => {
  if (sheetFloat.mine(event.sender)) return sheetFloat.act(event.sender, action, arg);
  trustedWindow(event);
  if (action === "open") return sheetFloat.open(arg);
  if (action === "key") return sheetFloat.setKey(arg);
  return false;
});

// 桌面精靈（sprite.cjs）：在任何程式裡選字翻譯、解釋；自己的小視窗，主視窗關了也可以留著
const helper = () => (app.isPackaged ? path.join(process.resourcesPath, "native", "easyread-winhelper") : path.join(projectRoot(), "build", "native", "easyread-winhelper"));
const sprite = createSprite({
  app, BrowserWindow, globalShortcut, screen, clipboard, systemPreferences, powerMonitor, shell, desktopCapturer, execFile, preload: path.join(__dirname, "sprite-preload.cjs"),
  getUrl: () => backendUrl, quit: () => app.quit(),
  hookOf: () => { const Hook = require("selection-hook"); return new Hook(); },  // 抓別的程式裡選取的文字；用到才載入
  // FOLI 自己的視窗在前面：直接問焦點所在的那一格（閱讀頁、筆記、快速記事、外部 AI 都是一格一格的）現在選了什麼
  mainSelection: async (win) => {
    const wc = webContents.getFocusedWebContents() || win.webContents, frame = wc.focusedFrame || wc.mainFrame;
    return frame ? frame.executeJavaScript(SELECTED).catch(() => "") : "";
  },
  openMain: (to) => {
    if (/^\/(read|note)\//.test(to)) return void openLink(to);
    front(); if (to) tellShell(to === "sheet" ? { key: "sheets" } : { key: "settings", tab: to });
  },
  revive: () => { if (!backendUrl && !quitting) startBackend().then(() => sprite.rebase(), () => 0); },  // 後端意外關閉：拉起來，精靈重新連上
  replaceText: (text) => replaceText(text, { execFile, helper: helper() }),
});
// 那一格裡選取的字：輸入框用它自己的選取範圍（密碼欄不讀）；PDF 的頁面用閱讀頁整理過的文字（斷行、連字號接好）
const SELECTED = `(() => { const a = document.activeElement, P = window.PR; if (a && /^(TEXTAREA|INPUT)$/.test(a.tagName)) { if (a.type === "password") return ""; if (a.selectionEnd > a.selectionStart) return a.value.slice(a.selectionStart, a.selectionEnd); }
  try { const s = P && P.pdfSelection && P.pdfSelection(); if (s && s.quote) return s.quote; } catch (e) { /* 不是 PDF 的頁面 */ } return String(getSelection() || ""); })()`;
// 給外殼的話：主視窗還在開（精靈留在桌面、主視窗關掉之後又叫它開）就先留著，載好了再送
let shellReady = false, shellWaiting = null;
function tellShell(message) {
  if (shellReady && mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("easyread:shell-key", message); else shellWaiting = message;
}
ipcMain.handle("easyread:sprite", (event, action, arg) => {
  if (sprite.mine(event.sender)) return sprite.handle(event, action, arg);
  trustedWindow(event);
  if (action === "status") return sprite.status();
  if (action === "set") return sprite.set(arg || {});
  if (action === "try") { sprite.wake(); return sprite.open({ mode: String((arg && arg.mode) || "translate"), text: String((arg && arg.text) || "") }); }
  if (action === "wake") { sprite.wake(); return true; }
  if (action === "clip") return sprite.open({ mode: "clip", pin: true, image: String((arg && arg.image) || ""), title: String((arg && arg.title) || "").slice(0, 200), go: String((arg && arg.go) || "").slice(0, 200) });  // 論文的圖固定在桌面
  if (action === "access" || action === "screen") return sprite.permit(action);
  return null;
});

// 視窗還在啟動時先記下，後端就緒後 createWindow 直接開啟這篇
function openLink(target) {
  if (!target) return;
  if (!mainWindow || windowOpening || !backendUrl) {
    pendingOpen = target;
    if (!mainWindow && app.isReady()) createWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
  const href = new URL(target, backendUrl).href;
  // 外殼已經開著：請它開成一個分頁，別整個視窗重載（其他分頁都還在）
  let onShell = false;
  try { const cur = new URL(mainWindow.webContents.getURL()); onShell = cur.origin === new URL(backendUrl).origin && cur.pathname === "/"; } catch (_) { onShell = false; }
  if (onShell) mainWindow.webContents.executeJavaScript(`!!(window.easyreadOpen && (window.easyreadOpen(${JSON.stringify(href)}), true))`).then((ok) => { if (!ok) mainWindow.loadURL(href); }).catch(() => mainWindow.loadURL(href));
  else mainWindow.loadURL(href);
}

// 頁面要開新視窗：問 AI 的獨立視窗（同一個後端的 /read/<id>?chat=1）讓它開成一個小視窗；其餘 http(s) 連結交給系統瀏覽器
const chatWindows = new Set();
function windowOpenHandler({ url: target }) {
  try {
    const u = new URL(target);
    if (backendUrl && u.origin === new URL(backendUrl).origin && u.pathname.startsWith("/read/") && (u.searchParams.get("chat") === "1" || u.searchParams.get("notes") === "1")) {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 480, height: 800, minWidth: 360, minHeight: 420, autoHideMenuBar: true,
          titleBarStyle: "default",  // 主視窗把標題列藏了；獨立視窗照一般的來，紅黃綠才不會壓到面板頂上的按鈕
          ...(process.platform === "darwin" ? GLASS_WINDOW : {}),
          icon: path.join(__dirname, "assets", "icon.ico"),
          webPreferences: { contextIsolation: true, nodeIntegration: false, preload: path.join(__dirname, "preload.cjs") },
        },
      };
    }
  } catch (_) { /* 不是網址：照下面的處理 */ }
  if (/^https?:/i.test(target)) shell.openExternal(target);
  return { action: "deny" };
}

// ---------- 右邊嵌的外部網頁 ----------
// 它只是「放在那裡」：拿不到 EasyRead 的任何東西——沒有 preload、沒有 Node、獨立的儲存區、連不到本機的後端。
function guardWebview(event, webPreferences, params) {
  delete webPreferences.preload;
  delete webPreferences.preloadURL;
  webPreferences.nodeIntegration = false;
  webPreferences.nodeIntegrationInSubFrames = false;
  webPreferences.contextIsolation = true;
  webPreferences.sandbox = true;
  webPreferences.webSecurity = true;
  params.partition = EMBED_PARTITION;
  if (!/^https?:\/\//i.test(params.src || "") || isLoopback(params.src)) event.preventDefault();
}
function isLoopback(target) {
  try { return ["127.0.0.1", "localhost", "[::1]", "0.0.0.0"].includes(new URL(target).hostname); } catch (_) { return false; }
}
// 嵌的網頁要開新視窗：登入用的小彈窗（有指定大小的）讓它開，用同一個儲存區；一般的「在新分頁開啟」交給系統瀏覽器
function embedOpenHandler({ url: target, disposition }) {
  if (!/^https?:\/\//i.test(target) || isLoopback(target)) return { action: "deny" };
  if (disposition === "new-window") {
    return { action: "allow", overrideBrowserWindowOptions: { width: 520, height: 720, autoHideMenuBar: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, partition: EMBED_PARTITION } } };
  }
  shell.openExternal(target);
  return { action: "deny" };
}
// Google 登入會擋「嵌在別的程式裡的瀏覽器」（顯示「這個瀏覽器或應用程式可能有安全疑慮」）。它對 Chrome 會查一堆只有
// 真的 Chrome 才有的東西，嵌入的過不了；報成 Firefox 時那些查不了，就放行。Electron 做的瀏覽器（Min）多年來都是這樣處理：
// 只有送去 accounts.google.com 的請求把 User-Agent 換成 Firefox 的，並拿掉 Chrome 才會送的 sec-ch-ua 標頭。
// 版本號用日期推算（Firefox 四週出一版），不會報一個太舊、被要求更新的版本。
function firefoxUA(now = Date.now()) {
  const version = 91 + Math.floor((now - 1628553600000) / (4.1 * 7 * 24 * 60 * 60 * 1000));  // Firefox 91：2021-08-10
  const os = process.platform === "win32" ? "Windows NT 10.0; Win64; x64" : process.platform === "darwin" ? "Macintosh; Intel Mac OS X 10.15" : "X11; Linux x86_64";
  return `Mozilla/5.0 (${os}; rv:${version}.0) Gecko/20100101 Firefox/${version}.0`;
}
function embedHeaders(details) {
  const headers = { ...details.requestHeaders };
  let host = "";
  try { host = new URL(details.url).hostname; } catch (_) { host = ""; }
  if (host === "accounts.google.com") {
    for (const name of Object.keys(headers)) if (/^user-agent$/i.test(name) || /^sec-ch-ua/i.test(name)) delete headers[name];
    headers["User-Agent"] = firefoxUA();
  }
  return headers;
}
function setupEmbedSession() {
  const ses = session.fromPartition(EMBED_PARTITION);
  // 報成一般的 Chrome：拿掉 Electron 和程式名稱；版本只留主版號（真的 Chrome 現在只報 152.0.0.0 這種，報完整版號反而顯眼）
  ses.setUserAgent(app.userAgentFallback.replace(/\s(?:Electron|EasyRead|easyread[\w-]*)\/\S+/gi, "").replace(/Chrome\/(\d+)\.[\d.]+/, "Chrome/$1.0.0.0"));
  ses.webRequest.onBeforeSendHeaders((details, callback) => callback({ requestHeaders: embedHeaders(details) }));
  // 權限：只給剪貼簿和全螢幕；麥克風、鏡頭、通知、定位一律不給
  const ok = new Set(["clipboard-sanitized-write", "clipboard-read", "fullscreen"]);
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(ok.has(permission)));
  ses.setPermissionCheckHandler((_wc, permission) => ok.has(permission));
  // 嵌的網頁碰不到本機的 EasyRead 後端（也碰不到這台電腦上其他只聽本機的服務）
  ses.webRequest.onBeforeRequest((details, callback) => callback({ cancel: isLoopback(details.url) }));
}
app.on("web-contents-created", (_event, contents) => {
  const type = contents.getType();
  const embedded = type === "webview" || (contents.session && contents.session === session.fromPartition(EMBED_PARTITION));
  if (!embedded) return;
  contents.setWindowOpenHandler(embedOpenHandler);
  contents.on("will-navigate", (event, target) => { if (!/^https?:\/\//i.test(target) || isLoopback(target)) event.preventDefault(); });
  contents.on("context-menu", (_e, params) => {
    const flags = params.editFlags || {};
    const sel = (params.selectionText || "").trim();
    // 外部工具欄裡的網頁（AI 的回答）選了字：可以存到正在讀的那份文件的筆記、在文件裡找、跳到裡面提到的那一頁（web/js/dock-ai.js 做）
    const inDock = type === "webview" && mainWindow && !mainWindow.isDestroyed() && contents.hostWebContents === mainWindow.webContents;
    const send = (msg) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("easyread:embed-action", { ...msg, id: contents.id }); };
    const items = params.isEditable
      ? [{ role: "undo", enabled: flags.canUndo }, { role: "redo", enabled: flags.canRedo }, { type: "separator" },
         { role: "cut", enabled: flags.canCut }, { role: "copy", enabled: flags.canCopy }, { role: "paste", enabled: flags.canPaste }, { type: "separator" }, { role: "selectAll" }]
      : sel ? [{ role: "copy" }, ...(inDock ? embedBridge.selectionItems(sel, isZh(), send) : [])] : [];
    if (items.length) Menu.buildFromTemplate(items).popup();
  });
});
// 清掉嵌的網頁存的東西（登入狀態、快取）：面板選單裡的「登出並清除資料」
// ---------- 把別的程式的視窗貼齊在右邊（macOS，見 native-dock.cjs） ----------
const MIN_WINDOW = [960, 680];
const nativeDock = createNativeDock({
  platform: process.platform,
  helperPath: helper(),
  getWindow: () => mainWindow,
  minSize: MIN_WINDOW,
  dry: process.env.EASYREAD_WINHELPER_DRY === "1",
  notify: (msg) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("easyread:native-dock", msg); },
});
ipcMain.handle("easyread:native-dock", async (event, action, arg) => {
  trustedWindow(event);
  if (action === "status") return nativeDock.status();
  if (action === "request") return nativeDock.request();
  if (action === "attach") return nativeDock.attach(String((arg && arg.path) || ""), arg && arg.width);
  if (action === "detach") return nativeDock.detach();
  if (action === "settings") {  // 系統設定 → 隱私權與安全性 → 輔助使用
    await shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility");
    return true;
  }
  if (action === "pick") {
    const r = await dialog.showOpenDialog(mainWindow, { defaultPath: "/Applications", properties: ["openFile"], filters: [{ name: "Applications", extensions: ["app"] }] });
    return r.canceled ? null : r.filePaths[0] || null;
  }
  if (action === "icon") {  // 那個程式的圖示（放在右欄上面那一排）
    try { return (await app.getFileIcon(String(arg || ""), { size: "normal" })).resize({ width: 36, height: 36 }).toDataURL(); } catch (_) { return ""; }
  }
  return null;
});

// 把檔案交給外部工具欄裡的 AI 網頁（「附上整份 PDF／這一頁」，見 embed-bridge.cjs）：只收主視窗上那幾個 webview、快取 share 資料夾裡的檔案
ipcMain.handle("easyread:embed-files", async (event, arg) => {
  trustedWindow(event);
  const wc = webContents.fromId(Number(arg && arg.id));
  if (!wc || wc.isDestroyed() || wc.getType() !== "webview" || wc.session !== session.fromPartition(EMBED_PARTITION)
      || !mainWindow || mainWindow.isDestroyed() || wc.hostWebContents !== mainWindow.webContents) return { ok: false, error: "target" };
  const files = embedBridge.checkFiles(arg && arg.files);
  if (!files) return { ok: false, error: "files" };
  try { return await embedBridge.giveFiles(wc, files, arg.at || null); } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
});

ipcMain.handle("easyread:embed-clear", async event => {
  trustedWindow(event);
  const ses = session.fromPartition(EMBED_PARTITION);
  await ses.clearStorageData();
  await ses.clearCache();
  return true;
});

// macOS 的視窗材質：側欄那種毛玻璃（比 under-window 透，桌面的顏色透得過來），視窗不在前面時也維持。
// 網頁那邊 html.desktop 的底是透明的（css/craft.css），材質才透得出來；透明多少是設定裡的「視窗透明」。
const GLASS_WINDOW = { vibrancy: "sidebar", visualEffectState: "active", backgroundColor: "#00000000" };

async function createWindow() {
  if (windowOpening || mainWindow) return;
  windowOpening = true;
  const state = windowState.options();
  mainWindow = new BrowserWindow({
    ...state.opts,
    minWidth: MIN_WINDOW[0],
    minHeight: MIN_WINDOW[1],
    icon: path.join(__dirname, "assets", "icon.ico"),
    show: false,
    // macOS：視窗底是半透明的材質（桌面透過來、糊掉），像 Craft；標題列藏起來，紅黃綠放在分頁列左邊。
    // 網頁那邊 html.desktop 的底色是半透明的（base.css），材質才透得出來。
    ...(process.platform === "darwin" ? { ...GLASS_WINDOW, titleBarStyle: "hiddenInset", trafficLightPosition: { x: 16, y: 13 } } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,  // 右邊嵌外部網頁用（只有外殼那一頁會建；掛上去之前 will-attach-webview 會把設定收緊）
      preload: path.join(__dirname, "preload.cjs"),
    },
  });
  mainWindow.webContents.setWindowOpenHandler(windowOpenHandler);
  mainWindow.webContents.on("will-attach-webview", guardWebview);
  // 問 AI 的獨立視窗：沒有選單列；它裡面的連結照主視窗的規則開；主視窗關了它跟著關
  mainWindow.webContents.on("did-create-window", (child) => {
    child.setMenuBarVisibility(false);
    child.webContents.setWindowOpenHandler(windowOpenHandler);
    chatWindows.add(child);
    child.on("closed", () => chatWindows.delete(child));
  });
  // A native context menu is separate from the application Edit menu.
  // Electron does not emit this event when the page prevents contextmenu,
  // so the library's and reader's custom menus keep working.
  mainWindow.webContents.on("context-menu", (_event, params) => {
    const flags = params.editFlags || {};
    const items = params.isEditable
      ? [{ role: "undo", enabled: flags.canUndo }, { role: "redo", enabled: flags.canRedo },
         { type: "separator" }, { role: "cut", enabled: flags.canCut }, { role: "copy", enabled: flags.canCopy },
         { role: "paste", enabled: flags.canPaste }, { type: "separator" }, { role: "selectAll" }]
      : params.selectionText.trim() ? [{ role: "copy" }] : [];
    if (items.length) Menu.buildFromTemplate(items).popup({ window: mainWindow });
  });
  // 上一頁、下一頁：鍵盤和有些滑鼠的側鍵在 Windows 上是系統命令，不會變成頁面上的事件；Mac 是觸控板三指左右滑。頁面上的側鍵由頁面自己接（common/util.js 的 sideButtons）
  const travel = (key) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("easyread:shell-key", { key }); };
  mainWindow.on("app-command", (event, cmd) => { if (cmd === "browser-backward" || cmd === "browser-forward") { event.preventDefault(); travel(cmd === "browser-backward" ? "back" : "forward"); } });
  mainWindow.on("swipe", (_event, dir) => { if (dir === "left" || dir === "right") travel(dir === "left" ? "back" : "forward"); });
  mainWindow.on("close", () => nativeDock.restoreNow());  // 貼著別的視窗時主視窗是窄的：先變回來，下一行才會記到原來的大小
  windowState.track(mainWindow);
  const openingWindow = mainWindow;
  mainWindow.once("ready-to-show", () => {
    if (mainWindow !== openingWindow) return;
    if (state.maximized) openingWindow.maximize();
    openingWindow.show();
  });
  mainWindow.on("closed", () => {
    mainWindow = undefined; shellReady = false;
    if (!sprite.stays()) sprite.dispose();  // 沒有要留在桌面：跟著主視窗一起收掉（Windows 才會照常結束）
    for (const w of Array.from(chatWindows)) { try { w.close(); } catch (_) { /* 已經關了 */ } }
  });
  try {
    await openingWindow.loadURL(startup.loadingUrl(isZh()));
    if (mainWindow !== openingWindow || quitting) return;
    if (state.maximized) openingWindow.maximize();
    openingWindow.show();
    startup.mark(app, "startup-window-visible");
    const url = await startBackend();
    if (mainWindow !== openingWindow || quitting) return;
    const first = pendingOpen ? new URL(pendingOpen, url).href : url;
    pendingOpen = undefined;
    await openingWindow.loadURL(first);
    openingWindow.webContents.navigationHistory.clear();  // 啟動時的載入畫面不留在歷史裡：滑鼠的上一頁會退回那裡，停住出不來
    startup.mark(app, "library-loaded");
    shellReady = true; if (shellWaiting) { const m = shellWaiting; shellWaiting = null; tellShell(m); }
    sprite.start();
  } catch (error) {
    if (mainWindow !== openingWindow || quitting) return;
    startup.mark(app, "startup-failed");
    dialog.showErrorBox(isZh() ? "FOLI 啟動失敗" : "FOLI failed to start", error.message);
    app.quit();
  } finally {
    windowOpening = false;
    // 載入文獻庫期間又點了 easyread:// 連結，openLink 只記下了它，這裡補開
    if (pendingOpen && mainWindow === openingWindow && !quitting) openLink(pendingOpen);
  }
}

// Keep the web application's own header at the top of the content area. The
// default Electron File/Edit/View/Window strip would otherwise create a second
// toolbar row above it. The macOS menu is at the top of the screen and
// its Edit roles provide Cmd+C/V/X/A/Z.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // 「視窗」選單自己排。系統預設的那一份裡 ⌘W 是「關閉視窗」——這是分頁式的 App，按 ⌘W 想關的是眼前這個分頁，
  // 結果整個視窗（連同其他開著的文件）都不見。改成送給外殼去關分頁（只剩文獻庫時外殼會自己把視窗關掉）；
  // 別的視窗（獨立的問 AI、筆記）、或外殼還沒載進來時（啟動畫面）照舊關視窗。Windows／Linux 沒有選單列，鍵盤由頁面自己收（frame-bridge.js）。
  const zhMenu = /^zh/i.test((app.getLocale && app.getLocale()) || "");
  const shellKey = (key, shift) => (_item, win) => {
    const main = mainWindow && !mainWindow.isDestroyed() ? mainWindow : null;
    if (win && win !== main) return void win.close();
    if (!main) return;
    const url = typeof main.webContents.getURL === "function" ? main.webContents.getURL() : "";
    if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\/(?:[?#].*)?$/.test(url)) return void (key === "w" && !shift && main.close());
    main.webContents.send("easyread:shell-key", { key, shift: !!shift });
  };
  Menu.setApplicationMenu(process.platform === "darwin"
    ? Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "window", submenu: [
        { label: zhMenu ? "關閉分頁" : "Close Tab", accelerator: "CmdOrCtrl+W", click: shellKey("w", false) },
        { label: zhMenu ? "重新開啟關閉的分頁" : "Reopen Closed Tab", accelerator: "CmdOrCtrl+Shift+T", click: shellKey("t", true) },
        { type: "separator" }, { role: "minimize" }, { role: "zoom" }, { type: "separator" }, { role: "front" }] }])
    : null);
  // macOS 用 open-url 傳連結，可能早於 ready
  app.on("open-url", (event, link) => {
    event.preventDefault();
    const target = deepLink.openPath(link);
    if (target) openLink(target); else if (deepLink.isShow(link)) front();
  });
  app.whenReady().then(() => {
    setupEmbedSession();
    if (!process.env.EASYREAD_USER_DATA) deepLink.register(app, process);  // 測試時另外開的那一份不登記，不然系統的 easyread:// 連結會被它搶走
    registerUpdates({
      app, ipcMain, updater: require("electron-updater").autoUpdater, trustedWindow,
      getWindow: () => mainWindow,
      prepareInstall: stopBackendGracefully,
      recover: async () => {
        if (backend) return;  // 後端沒停（正在翻譯、拒絕關閉）：頁面別重新整理，彈窗留著顯示原因
        const url = await startBackend();
        if (mainWindow) { await mainWindow.loadURL(url); mainWindow.webContents.navigationHistory.clear(); }
        sprite.rebase();
      },
    });
    // 開機時自動開的：只請精靈出來，不打開主視窗（要用的時候點它兩下）
    const quiet = process.argv.includes("--sprite") || (process.platform === "darwin" && app.getLoginItemSettings && app.getLoginItemSettings().wasOpenedAtLogin);
    if (quiet && sprite.stays() && !pendingOpen) return startBackend().then(() => sprite.start(), () => createWindow());
    return createWindow();
  });
  app.on("before-quit", event => {
    nativeDock.restoreNow();
    nativeDock.dispose();
    sheetFloat.dispose();
    sprite.dispose();
    if (quitting) return;
    quitting = true;
    if (!backend) return;
    event.preventDefault();
    stopBackendGracefully().catch(stopBackend).finally(() => app.quit());
  });
  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
  app.on("activate", () => {
    if (!mainWindow) createWindow();  // 桌面精靈、浮著的記事還開著，也要能從 Dock 把主視窗叫回來
  });
  app.on("second-instance", (_event, argv) => {
    const target = deepLink.fromArgv(argv);
    if (target) return void openLink(target);
    front();
  });
  process.on("exit", stopBackend);
}
