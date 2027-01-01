const { contextBridge, ipcRenderer, webUtils } = require("electron");

contextBridge.exposeInMainWorld("easyreadDesktop", {
  isElectron: true,
  platform: process.platform,
  setTheme: (theme) => ipcRenderer.invoke("easyread:theme", theme),  // "dark" / "light" / 其他＝跟隨系統（視窗材質的明暗）
  pickFolder: () => ipcRenderer.invoke("easyread:pick-folder"),
  relaunch: () => ipcRenderer.invoke("easyread:relaunch"),
  notePrint: (o) => ipcRenderer.invoke("easyread:note-print", o),  // 筆記匯出：背景開 /note/<id>?print=1 印成 PDF（long：一整張長頁）
  clearEmbedData: () => ipcRenderer.invoke("easyread:embed-clear"),
  // 外部工具欄裡的 AI 網頁（web/js/dock-ai.js）：把 FOLI 做好的檔案（整份 PDF、這一頁的圖）交給它；它的回答上按右鍵選的動作
  embedFiles: (id, files, at) => ipcRenderer.invoke("easyread:embed-files", { id, files, at }),
  onEmbedAction: (callback) => {
    const listener = (_event, msg) => callback(msg);
    ipcRenderer.on("easyread:embed-action", listener);
    return () => ipcRenderer.removeListener("easyread:embed-action", listener);
  },
  // 拖進來的檔案在硬碟上的路徑（拖 App 圖示進右欄時要知道是哪個程式）
  pathForFile: (file) => { try { return webUtils.getPathForFile(file); } catch (_) { return ""; } },
  // 把別的程式的視窗貼齊在右邊（macOS）：status / request / attach {path, width} / detach / settings / pick / icon
  nativeDock: (action, arg) => ipcRenderer.invoke("easyread:native-dock", action, arg),
  onNativeDock: (callback) => {
    const listener = (_event, msg) => callback(msg);
    ipcRenderer.on("easyread:native-dock", listener);
    return () => ipcRenderer.removeListener("easyread:native-dock", listener);
  },
  // ⌘W（關分頁）、⌘⇧T（重開）是主程式選單上的項目：按了送到外殼（web/js/shell.js 的 key）
  onShellKey: (callback) => {
    const listener = (_event, msg) => callback(msg);
    ipcRenderer.on("easyread:shell-key", listener);
    return () => ipcRenderer.removeListener("easyread:shell-key", listener);
  },
  // 快速記事浮在最上面的一張（sheet-float.cjs）：主視窗用 open／key（全系統快捷鍵，"" 是關掉）；小視窗自己用 close／home／new／id／pin
  sheetFloat: (r) => ipcRenderer.invoke("easyread:sheet-float", "open", r),
  sheetKey: (key) => ipcRenderer.invoke("easyread:sheet-float", "key", key),
  sheetAct: (action, arg) => ipcRenderer.invoke("easyread:sheet-float", action, arg),
  // 桌面精靈（sprite.cjs）：設定頁讀狀態、改開關、試一下；精靈設定那顆泡泡會叫主視窗打開設定
  sprite: (action, arg) => ipcRenderer.invoke("easyread:sprite", action, arg),
  updateState: () => ipcRenderer.invoke("easyread:update-state"),
  downloadUpdate: () => ipcRenderer.invoke("easyread:update-download"),
  installUpdate: () => ipcRenderer.invoke("easyread:update-install"),
  onUpdateState: (callback) => {
    const listener = (_event, state) => callback(state);
    ipcRenderer.on("easyread:update-state", listener);
    return () => ipcRenderer.removeListener("easyread:update-state", listener);
  },
});
