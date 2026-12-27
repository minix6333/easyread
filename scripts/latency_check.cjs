// 開發用：打字跟不跟手。一個字從按下去到畫面上出現要多久（瀏覽器的 Event Timing），和一張只有輸入框的空白頁比。
// 2.1.0-tw.15 以前每打一個字要 48–56 毫秒、空白頁只要 32：關著、看不見的選單和對話框身上都掛著毛玻璃（backdrop-filter），
// 畫面每更新一次瀏覽器還是得把它們各算一遍。foli.css 讓關著的浮層不算玻璃之後，和空白頁一樣。
// 這支盯兩件事：四個打字的地方都不比空白頁慢超過一格；關著的浮層身上沒有毛玻璃。
//   node_modules/.bin/electron scripts/latency_check.cjs [--base http://localhost:8765] <論文或投影片 id> [<筆記 id>]
// 只在筆記裡打字再復原，不留東西；約 40 秒。結束碼 0＝全過。
const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765");
const [doc, note] = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--base");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!doc) { console.log("要給一份文件的 id"); process.exit(2); }
const SLACK = 14;  // 比空白頁多這麼多毫秒以內都算一樣（Event Timing 的刻度是 8 毫秒，一格是 16.7）
const TEXT = "converges slowly";
let bad = 0;
const check = (name, pass, detail) => { if (!pass) bad++; console.log((pass ? "ok    " : "FAIL  ") + name + (detail === undefined ? "" : "  " + JSON.stringify(detail))); };
process.on("unhandledRejection", (e) => { console.log("FAILED " + String((e && e.stack) || e).slice(0, 500)); app.exit(2); });
setTimeout(() => { console.log("TIMEOUT"); app.exit(3); }, 85000);

const PROBE = "(()=>{window.__ev=[];if(window.__evo)return 1;window.__evo=new PerformanceObserver((l)=>{for(const e of l.getEntries())if(/keydown|keypress|input|beforeinput/.test(e.name))__ev.push(e.duration)});__evo.observe({type:'event',durationThreshold:16,buffered:false});return 1})()";
// 關著的浮層：找得到、看不見、身上卻還有毛玻璃的
const GLASS = "(()=>{const out=[];for(const e of document.querySelectorAll('.menu,.popover,.dialog-backdrop,.dialog,#toast,#selbar,#blockbar,#drawer,.bk-menu,.bk-mention,.bk-tools,.drop-overlay,#tip')){const c=getComputedStyle(e),f=c.backdropFilter;if(!f||f==='none')continue;const r=e.getBoundingClientRect(),off=r.right<=0||r.left>=innerWidth||r.bottom<=0||r.top>=innerHeight;if(c.visibility==='hidden'||+c.opacity<.02||off)out.push(e.id||e.className)}return out})()";

app.whenReady().then(async () => {
  ipcMain.handle("easyread:theme", () => true);
  const win = new BrowserWindow({ width: 1470, height: 857, show: false, webPreferences: { backgroundThrottling: false, partition: "latency-" + Date.now(), preload: path.join(__dirname, "shots-preload.cjs") } });
  const wc = win.webContents;
  const top = (code) => wc.executeJavaScript(code);
  const frame = (re) => wc.mainFrame.framesInSubtree.find((f) => re.test(f.url));
  const until = async (fn, what) => { for (let i = 0; i < 240; i++) { if (await Promise.resolve().then(fn).catch(() => false)) return; await sleep(60); } throw new Error("等不到：" + what); };
  const tap = async (x, y) => { for (const type of ["mouseMove", "mouseDown", "mouseUp"]) { wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 }); await sleep(30); } await sleep(350); };
  const key = async (k, ch) => { wc.sendInputEvent({ type: "keyDown", keyCode: k }); if (ch) wc.sendInputEvent({ type: "char", keyCode: ch }); wc.sendInputEvent({ type: "keyUp", keyCode: k }); await sleep(62); };
  /* 打一串字，回一個字要幾毫秒（中位數）和九成在多少以內 */
  const typing = async (run) => {
    await run(PROBE); await run("__ev=[];1");
    for (const ch of TEXT) await key(ch === " " ? "Space" : ch, ch);
    await sleep(240);
    const r = await run("(()=>{const d=__ev.slice().sort((a,b)=>a-b);return [d.length,d[d.length>>1]||0,d[Math.floor(d.length*.9)]||0]})()");
    for (let i = 0; i < TEXT.length; i++) { wc.sendInputEvent({ type: "keyDown", keyCode: "Backspace" }); wc.sendInputEvent({ type: "keyUp", keyCode: "Backspace" }); await sleep(8); }
    return { n: r[0], p50: r[1], p90: r[2] };
  };
  const spot = (f, sel) => f.executeJavaScript(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();let x=r.left+Math.min(60,r.width/2),y=r.top+Math.min(14,r.height/2);try{const b=frameElement.getBoundingClientRect();x+=b.left;y+=b.top}catch(e){}return {x,y}})()`);

  await win.loadURL("data:text/html,<body style='margin:40px'><textarea style='width:600px;height:200px'></textarea>");
  await tap(200, 120);
  const blank = await typing(top);
  console.log("空白頁  " + JSON.stringify(blank));
  const fast = (name, r) => check(name + "：和空白頁一樣跟手", r.n > 0 && r.p50 <= blank.p50 + SLACK, r);

  await win.loadURL(base + "/library").catch(() => {});
  await top('localStorage.setItem("easyread-dock",JSON.stringify({open:false,apps:[]}));localStorage.setItem("easyread-hint-seen","true");1');
  await win.loadURL(base + "/?open=/read/" + doc).catch(() => {});
  const D = new RegExp("/read/" + doc), read = () => frame(D);
  await until(() => read().executeJavaScript("!!(window.PR&&PR.state&&PR.state.paper&&PR.renderFlags&&(PR.pageNodes().length||document.querySelector('.blk')))"), "文件");
  await sleep(1800);
  const inDoc = (code) => read().executeJavaScript(code);
  await inDoc("PR.toggleNotesPanel(true,'page');1"); await sleep(900);
  let p = await spot(read(), "#npPageEd .bk-b:last-child, #npPageEd .bk-b");
  if (p) { await tap(p.x, p.y); fast("右側的「這一頁的筆記」", await typing(inDoc)); await key("Escape"); }
  else check("右側的「這一頁的筆記」打得開", false);
  await inDoc("PR.toggleChat(true);1"); await sleep(900);
  p = await spot(read(), "#chatpanel textarea");
  if (p) { await tap(p.x, p.y); fast("問 AI 的輸入框", await typing(inDoc)); await key("Escape"); }
  await inDoc("PR.openSide(null);1"); await sleep(500);
  await inDoc("PR.openPageSheet&&PR.openPageSheet(PR.pdfPage?PR.pdfPage():1);1"); await sleep(700);
  p = await spot(read(), ".pv-sticky .bk-b, .pv-sticky .body, .pv-sticky textarea");
  if (p) { await tap(p.x, p.y); fast("頁面旁邊的便利貼", await typing(inDoc)); await key("Escape"); await sleep(200); }
  const glass = await inDoc(GLASS);
  check("閱讀頁：關著的浮層身上沒有毛玻璃", glass.length === 0, glass);
  if (note) {
    await top('window.easyreadOpen("/note/' + note + '");1');
    const N = new RegExp("/note/" + note);
    await until(() => frame(N).executeJavaScript("!!document.querySelector('.bk-b')"), "筆記"); await sleep(1200);
    p = await spot(frame(N), ".bk-b:nth-child(2), .bk-b");
    await tap(p.x, p.y); await key("End");
    fast("獨立筆記", await typing((c) => frame(N).executeJavaScript(c)));
    const g = await frame(N).executeJavaScript(GLASS);
    check("筆記頁：關著的浮層身上沒有毛玻璃", g.length === 0, g);
  }
  await sleep(900);  // 等自動存檔把打了又刪掉的那幾個字存回原樣
  app.exit(bad ? 1 : 0);
});
