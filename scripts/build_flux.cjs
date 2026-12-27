// 流體場景的靜止圖：easyread/web/flux/<場景>-<dark|light>.webp。用 common/flux.js 同一支著色器、同一個時間點畫，所以會動的那張淡進來時接得上。
// 用在：沒有 WebGL 的電腦、問 AI／筆記的獨立小視窗（不值得各開一張 WebGL）、設定裡的預覽卡、每一頁開頭還沒有腳本的那一瞬間。
//   node_modules/.bin/electron scripts/build_flux.cjs        （改了 flux.js 的著色器之後跑一次，產物一起提交）
const { app, BrowserWindow } = require("electron");
const fs = require("fs"), path = require("path"), sharp = require("sharp");
const ROOT = path.resolve(__dirname, ".."), OUT = path.join(ROOT, "easyread", "web", "flux");
setTimeout(() => { console.log("TIMEOUT"); app.exit(3); }, 60000);
app.whenReady().then(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const win = new BrowserWindow({ width: 400, height: 300, show: false, webPreferences: { backgroundThrottling: false } });
  await win.loadURL("data:text/html,<body>");
  await win.webContents.executeJavaScript(fs.readFileSync(path.join(ROOT, "easyread", "web", "js", "common", "flux.js"), "utf8") + ";1");
  const names = await win.webContents.executeJavaScript("FoliFlux.names");
  for (const name of names) for (const dark of [true, false]) {
    const url = await win.webContents.executeJavaScript(`(() => { const c = document.createElement("canvas"); c.width = 1440; c.height = 844; if (!FoliFlux.paint(c, ${JSON.stringify(name)}, ${dark})) return ""; return c.toDataURL("image/png"); })()`);
    if (!url) { console.log("這台沒有 WebGL2"); app.exit(1); return; }
    const file = path.join(OUT, name + "-" + (dark ? "dark" : "light") + ".webp");
    await sharp(Buffer.from(url.split(",")[1], "base64")).webp({ quality: 74, effort: 6 }).toFile(file);
    console.log(path.basename(file), Math.round(fs.statSync(file).size / 1024) + " KB");
  }
  app.exit(0);
}).catch((e) => { console.log(String(e).slice(0, 900)); app.exit(2); });
