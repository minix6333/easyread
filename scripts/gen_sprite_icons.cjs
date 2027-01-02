// 產生桌面精靈的圖示圖集：node_modules/.bin/electron scripts/gen_sprite_icons.cjs
//   造型在 scripts/sprite_icons/toon.js（64×64 的平塗 SVG）。改了就重跑一次，輸出：
//   easyread/web/img/sprite-icons.webp    每格 128×128，一排 8 個
//   easyread/web/js/sprite/icons.js 裡的名字順序（/* 圖集 */ 那一行）
const { app, BrowserWindow } = require("electron"), fs = require("fs"), path = require("path"), R = path.join(__dirname, ".."), CELL = 128, COLS = 8, BIG = 1024;
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 400, height: 300, show: false, webPreferences: { backgroundThrottling: false } }); await win.loadURL("data:text/html,<meta charset=utf-8>"); await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, "sprite_icons", "toon.js"), "utf8") + ";1");
  const out = await win.webContents.executeJavaScript(`(async () => {
    const names = Object.keys(ICT), C = ${CELL}, N = ${COLS}, B = ${BIG}, sheet = document.createElement("canvas"); sheet.width = N * C; sheet.height = Math.ceil(names.length / N) * C; const g = sheet.getContext("2d"); g.imageSmoothingQuality = "high";
    for (const [i, k] of names.entries()) {  // 先畫很大再一半一半縮：歪斜的濾鏡邊緣有鋸齒，縮過就平了
      const im = new Image(); im.src = "data:image/svg+xml;utf8," + encodeURIComponent(ICT_SVG(k, B)); await im.decode(); let c = document.createElement("canvas"), w = B; c.width = c.height = B; c.getContext("2d").drawImage(im, 0, 0, B, B);
      while (w > C * 2) { const n = document.createElement("canvas"); n.width = n.height = w / 2; const q = n.getContext("2d"); q.imageSmoothingQuality = "high"; q.drawImage(c, 0, 0, w / 2, w / 2); c = n; w /= 2; } g.drawImage(c, (i % N) * C, Math.floor(i / N) * C, C, C);
    }
    const data = await new Promise((r) => sheet.toBlob((v) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(v); }, "image/webp", 0.94)); return { names, data };
  })()`);
  const f = path.join(R, "easyread/web/img/sprite-icons.webp"); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(out.data, "base64")); console.log("sprite-icons.webp " + Math.round(fs.statSync(f).size / 1024) + " KB，" + out.names.length + " 個");
  const js = path.join(R, "easyread/web/js/sprite/icons.js"), s = fs.readFileSync(js, "utf8"), line = `  const N = "${out.names.join(" ")}".split(" ");  /* 圖集 */`; if (!/^.*\/\* 圖集 \*\/$/m.test(s)) throw new Error("icons.js 裡找不到圖集那一行"); fs.writeFileSync(js, s.replace(/^.*\/\* 圖集 \*\/$/m, line)); app.exit(0);
});
