// 開發用：風格面板（分頁列那顆圓鈕，common/stylepick.js）從頭用一遍，三種頁面都開著：
//   換整套 → 每一格（文獻庫、閱讀頁、筆記頁、外殼）一起換；材質、邊角、字、紙紋各換一次；微調色相後強調色跟著轉、按回復就回去；
//   白天晚上各一款：換深淺就換那一款；照時間；存成自己的、點了套上、拿掉；重開之後一開始就是對的（prepaint）。
//   node_modules/.bin/electron scripts/looks_check.cjs [--base http://localhost:8765] <論文 id> <筆記 id>
// 會動到開發用的偏好，跑完改回來。
const { app, BrowserWindow, ipcMain } = require("electron"), path = require("path");
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765"), [doc, note] = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--base"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = "start", bad = 0;
process.on("unhandledRejection", (e) => { console.log("FAILED at " + step + " — " + String((e && e.stack) || e).slice(0, 500)); app.exit(2); });
setTimeout(() => { console.log("TIMEOUT at " + step); app.exit(3); }, 80000);
const check = (name, ok, d) => { if (!ok) bad++; console.log((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  → " + JSON.stringify(d).slice(0, 700))); };
app.whenReady().then(async () => {
  ipcMain.handle("easyread:theme", () => true);
  const win = new BrowserWindow({ width: 1470, height: 857, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false, partition: "looks-" + Date.now(), preload: path.join(__dirname, "shots-preload.cjs") } });
  const wc = win.webContents, js = (c) => wc.executeJavaScript(c), errors = [];
  wc.on("console-message", (e) => { if ((e.level === "error" || e.level === 3) && !/presence|WebSocket|ResizeObserver loop/.test(e.message || "")) errors.push("[" + step + "] " + (e.message || "").slice(0, 200) + " @ " + String(e.sourceId || "").replace(/^https?:\/\/[^/]+/, "") + ":" + e.lineNumber); });
  const frame = (re) => wc.mainFrame.framesInSubtree.find((f) => re.test(f.url)), F = (re, c) => frame(re).executeJavaScript(c);
  const until = async (fn, what) => { for (let i = 0; i < 260; i++) { if (await Promise.resolve().then(fn).catch(() => false)) return; await sleep(60); } throw new Error("等不到：" + what); };
  const L = /\/library/, D = new RegExp("/read/" + doc), N = new RegExp("/note/" + note), all = (expr) => Promise.all([js(expr), F(L, expr), F(D, expr), F(N, expr)]);
  await win.loadURL(base + "/").catch(() => {});
  await until(() => F(L, "!!(window.PR&&PR.lib&&PR.lib.items.length&&PR.token)"), "文獻庫");
  await sleep(1200);  // 全新的瀏覽器資料夾：伺服器存的偏好晚一步才併進來，太早改會被蓋掉
  const was = await js('JSON.stringify(PR.sharedPrefs())');
  await js(`PR.shell.open("/read/${doc}","");1`); await until(() => F(D, "!!(window.PR&&PR.pageNodes&&PR.pageNodes().length)"), "論文");
  await js(`PR.shell.open("/note/${note}","");1`); await until(() => F(N, "document.body&&document.body.classList.contains('note-ready')"), "筆記");
  await js('PR.setLook("pair",false);PR.setLook("skinL",null);PR.setLook("skinD",null);PR.setLook("looks",[]);PR.setTheme("dark");1'); await sleep(700);
  /* 藏著的分頁等空下來才一格一格換（PR.lookLater），切過去的當下也會先換好：這裡等它們都換完再比 */
  const caught = async () => { for (let i = 0; i < 60; i++) { if ((await Promise.all([L, D, N].map((r) => F(r, "!!(window.PR&&PR.lookStale)").catch(() => false)))).every((x) => !x)) return; await sleep(100); } };
  const click = async (sel, ms) => { await js(`document.querySelector(${JSON.stringify(sel)}).click();1`); await sleep(ms || 700); await caught(); };
  const D5 = "JSON.stringify((({skin,flux,surface,corner,tex,type}) => [skin,flux,surface||'glass',corner||'squircle',tex||'none',type||'tech'])(document.documentElement.dataset))";

  step = "set"; await click('[data-act="style"]'); await click('#stylepop [data-set="survey"]', 1000);
  const a = await all(D5);
  check("換整套：外殼、文獻庫、閱讀頁、筆記頁都換了（場景、材質、邊角、字）", a.every((x) => x === JSON.stringify(["flux-contour", "contour", "line", "cut", "none", "tech"])), a);
  check("面板還開著、選中的是那一套", await js(`document.querySelector("#stylepop.open .sc.on").dataset.set==="survey"`));
  step = "parts";
  for (const [k, v] of [["surface", "solid"], ["corner", "round"], ["uifont", "serif"], ["tex", "laid"]]) await click(`#stylepop [data-lk="${k}"][data-v="${v}"]`, 420);
  const b = await all(D5);
  check("材質、邊角、字、紙紋一項一項換", b.every((x) => x === JSON.stringify(["flux-contour", "contour", "solid", "round", "laid", "serif"])), b);
  check("書卷：筆記的標題真的是宋體", /Newsreader|Foli Serif/.test(await F(N, "getComputedStyle(document.querySelector('.note-title,#noteTitle')).fontFamily")));
  step = "tune";
  const acc = () => F(L, "(()=>{const c=document.createElement('canvas').getContext('2d');c.fillStyle=getComputedStyle(document.documentElement).getPropertyValue('--accent')||'#000';const e=document.createElement('i');e.style.color='var(--accent)';document.body.append(e);const v=getComputedStyle(e).color;e.remove();return v})()"), c0 = await acc();
  await js(`(()=>{const r=document.querySelector('#stylepop input[data-tune="h"]');r.value=150;r.dispatchEvent(new Event("input",{bubbles:true}))})();1`); await sleep(500); await caught();
  const c1 = await acc(); await click('#stylepop [data-ld="untune"]', 500);
  check("微調色相：強調色跟著轉；按回復就回到原來的", c1 !== c0 && (await acc()) === c0, { c0, c1 });
  step = "mine"; await js(`document.querySelector('#stylepop [data-ld="save"]').click();1`); await sleep(400);
  await js(`(()=>{const i=document.querySelector(".confirm .cf-input");i.value="我的";document.querySelector('.confirm [data-cf="ok"]').click()})();1`); await sleep(500);
  const m1 = await js(`document.querySelectorAll("#stylepop .scg.mine .sc").length`); await click('#stylepop [data-set="chrome"]', 800); await click('#stylepop [data-set="m0"]', 900);
  check("存成自己的風格，換掉之後點了又回來", m1 === 1 && (await js(D5)) === b[0], { m1, now: await js(D5) });
  await click('#stylepop [data-unset="0"]', 500); check("拿掉自己存的", (await js(`document.querySelectorAll("#stylepop .scg.mine .sc").length`)) === 0);
  step = "pair"; await click('#stylepop [data-ld="pair"]', 700); await click('#stylepop [data-skin-pick="flux-rays"]', 900); await click('#stylepop [data-look-theme="light"]', 1100);
  const day = await all("document.documentElement.dataset.skin+' '+document.documentElement.dataset.theme"); await click('#stylepop [data-look-theme="dark"]', 1100);
  const night = await all("document.documentElement.dataset.skin+' '+document.documentElement.dataset.theme");
  check("白天、晚上各一款：換深淺就換那一款，每一格都跟著", day.every((x) => x === "flux-contour light") && night.every((x) => x === "flux-rays dark"), { day, night });
  await click('#stylepop [data-look-theme="clock"]', 900); const h = new Date().getHours(), want = h >= 19 || h < 7 ? "dark" : "light";
  check("照時間：現在幾點就是幾點該有的深淺", (await all("document.documentElement.dataset.theme")).every((x) => x === want), want);
  step = "dice"; const d0 = await js(D5); await click('#stylepop [data-ld="dice"]', 1000); check("擲骰子：換成別的", (await js(D5)) !== d0);
  step = "reload"; await click('#stylepop [data-set="dusk"]', 1000); await sleep(900);
  await win.loadURL(base + "/").catch(() => {}); const first = await js(D5);
  check("重開：第一格就是上次的樣子（還沒跑任何腳本之前）", /serif/.test(first) && /grain/.test(first) && /round/.test(first), first);
  await until(() => js("!!PR.token"), "外殼的權杖");
  await js(`(()=>{const p=JSON.parse(localStorage.getItem("easyread-prefs")||"{}");for(const k of PR.SHARED_PREFS)delete p[k];Object.assign(p,${was});localStorage.setItem("easyread-prefs",JSON.stringify(p));PR.savePrefs("reader",Object.assign({pair:false,looks:[],surface:"glass",corner:"squircle",tex:"none",uifont:"tech",tune:PR.TUNE0},${was}),true);PR.syncLook();return 1})()`); await sleep(500);
  check("整個過程主控台沒有錯誤", !errors.length, errors);
  app.exit(bad ? 1 : 0);
});
