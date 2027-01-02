// 產生桌面精靈的圖示圖集：node_modules/.bin/electron scripts/gen_sprite_icons.cjs
//   造型在 scripts/sprite_icons/defs.js（64×64 的路徑），打光在 render.js。改了造型就重跑一次，輸出：
//   easyread/web/img/sprite-icons.webp    每格 128×128，一排 8 個
//   easyread/web/img/sprite-glow.webp     同樣的排法，只有會發光的地方（選單的玻璃球用它讓符文呼吸）
//   easyread/web/js/sprite/icons.js 裡的名字順序（/* 圖集 */ 那一行）
const { app, BrowserWindow } = require("electron"), fs = require("fs"), path = require("path"), R = path.join(__dirname, ".."), CELL = 128, COLS = 8;
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 400, height: 300, show: false, webPreferences: { backgroundThrottling: false } }); await win.loadURL("data:text/html,<meta charset=utf-8>");
  for (const f of ["render", "defs"]) await win.webContents.executeJavaScript(fs.readFileSync(path.join(__dirname, "sprite_icons", f + ".js"), "utf8") + ";1");
  const out = await win.webContents.executeJavaScript(`(async () => {
    const S = ICR.S, names = Object.keys(ICD), C = ${CELL}, N = ${COLS}, rows = Math.ceil(names.length / N), mk = () => { const c = document.createElement("canvas"); c.width = N * C; c.height = rows * C; const g = c.getContext("2d"); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = "high"; return [c, g]; }, [a, ga] = mk(), [b, gb] = mk();
    const half = (src) => { let w = S, c = src; while (w > C * 2) { const n = document.createElement("canvas"); n.width = n.height = w / 2; const g = n.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(c, 0, 0, w / 2, w / 2); c = n; w /= 2; } return c; };
    names.forEach((k, i) => { const o = {}, px = ICR.render(ICD[k], o), t = document.createElement("canvas"); t.width = t.height = S; const g = t.getContext("2d"), x = (i % N) * C, y = Math.floor(i / N) * C; g.putImageData(new ImageData(px, S, S), 0, 0); ga.drawImage(half(t), x, y, C, C); g.putImageData(new ImageData(o.glow, S, S), 0, 0); gb.drawImage(half(t), x, y, C, C); });
    const save = (c, q) => new Promise((r) => c.toBlob((v) => { const f = new FileReader(); f.onload = () => r(f.result.split(",")[1]); f.readAsDataURL(v); }, "image/webp", q)); return { names, icons: await save(a, 0.94), glow: await save(b, 0.8) };
  })()`);
  const img = path.join(R, "easyread/web/img"); fs.mkdirSync(img, { recursive: true }); for (const [k, f] of [["icons", "sprite-icons.webp"], ["glow", "sprite-glow.webp"]]) { fs.writeFileSync(path.join(img, f), Buffer.from(out[k], "base64")); console.log(f, Math.round(fs.statSync(path.join(img, f)).size / 1024) + " KB"); }
  const js = path.join(R, "easyread/web/js/sprite/icons.js"), s = fs.readFileSync(js, "utf8"), line = `  const N = "${out.names.join(" ")}".split(" ");  /* 圖集 */`; if (/^.*\/\* 圖集 \*\/$/m.test(s)) fs.writeFileSync(js, s.replace(/^.*\/\* 圖集 \*\/$/m, line)); console.log(out.names.length + " 個"); app.exit(0);
});
