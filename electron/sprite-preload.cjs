// 桌面精靈那幾個小視窗能做的事：只有一個通道，能做什麼由 electron/sprite.cjs 依「是哪一個視窗」決定。
const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("foliSprite", {
  call: (action, arg) => ipcRenderer.invoke("easyread:sprite", action, arg),
  on: (fn) => { const f = (_e, m) => fn(m); ipcRenderer.on("easyread:sprite", f); return () => ipcRenderer.removeListener("easyread:sprite", f); },
});
