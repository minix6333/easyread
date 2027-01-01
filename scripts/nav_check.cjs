// 開發用：上一頁、下一頁（滑鼠側邊的鍵，真的送進去），還有 Mac 標題列上按得到的東西——
//   主頁換畫面 → 開文件 → 文件裡跳到別頁 → 側鍵一路退回去、再一路往前；退到底也不會離開 App；關掉的分頁退回去會重新打開；
//   標題列：把系統算「可以拖視窗的範圍」的方法照做一遍，分頁、叉叉、每一顆按鈕都不能落在裡面（落在裡面就按不到）。
//   node_modules/.bin/electron scripts/nav_check.cjs [--base http://localhost:8765] <PDF id> <另一份 id>
// 不會改到文件。約 25 秒。結束碼 0＝全過。
const { app, BrowserWindow, ipcMain } = require("electron"), path = require("path");
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; }, base = opt("--base", "http://localhost:8765"), [A, B] = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--base"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!A || !B) { console.log("要給兩份文件的 id"); process.exit(2); }
let bad = 0, step = "start"; const check = (n, v, d) => { if (!v) bad++; console.log((v ? "ok    " : "FAIL  ") + n + (v ? "" : "  → " + JSON.stringify(d === undefined ? null : d).slice(0, 500))); };
process.on("unhandledRejection", (e) => { console.log("FAILED at [" + step + "] " + String((e && e.stack) || e).slice(0, 500)); app.exit(2); }); setTimeout(() => { console.log("TIMEOUT at [" + step + "]"); app.exit(3); }, 90000);
app.whenReady().then(async () => {
  ipcMain.handle("easyread:theme", () => true);
  const win = new BrowserWindow({ width: 1470, height: 900, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false, partition: "nav-" + Date.now() } }), wc = win.webContents, D = wc.debugger, js = (c) => wc.executeJavaScript(c), fr = (re) => wc.mainFrame.framesInSubtree.find((f) => re.test(f.url)), inn = (re, c) => fr(re).executeJavaScript(c);
  const until = async (fn, what, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) if (await Promise.resolve().then(fn).catch(() => false)) return true; throw new Error("等不到：" + what); };
  const LIB = /\/library/, side = async (button, x = 760, y = 480) => { for (const type of ["mousePressed", "mouseReleased"]) await D.sendCommand("Input.dispatchMouseEvent", { type, x, y, button, clickCount: 1 }); await sleep(520); };
  await wc.loadURL("data:text/html,<title>loading</title><h1>loading</h1>"); await wc.loadURL(base + "/").catch(() => {});  // 和 App 一樣：先有一個載入畫面
  D.attach("1.3"); await D.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
  await until(() => inn(LIB, "!!(window.PR&&PR.lib&&PR.lib.items.length&&PR.token)"), "文獻庫"); await sleep(900);
  const where = async () => { const t = await js("(()=>{const t=PR.shell.tabs().find(x=>x.on);return t.kind==='library'?'lib':t.doc})()"); return t === "lib" ? "lib:" + (await inn(LIB, "PR.lib.tag||PR.lib.view")) : t; }, alive = () => js("!!(window.PR&&PR.shell)&&location.pathname==='/'").catch(() => false);
  step = "walk"; await inn(LIB, "PR.lib.goView('today');1"); await sleep(250); await inn(LIB, "PR.lib.goView('all');1"); await sleep(250); await inn(LIB, "PR.lib.goView('notes');1"); await sleep(250);
  await inn(LIB, "PR.navigate('/read/" + A + "');1"); const RA = new RegExp("/read/" + A), RB = new RegExp("/read/" + B); await until(() => inn(RA, "!!(window.PR&&PR.pageNodes&&PR.pageNodes().length)"), "第一份"); await sleep(1500);
  await inn(RA, "(()=>{PR.pdfMain&&!PR.pdfMain()&&PR.setLayout&&PR.setLayout('pdf');PR.jumpedAt=Date.now();PR.openPage(1,null,{instant:true});return 1})()"); await sleep(900); await inn(RA, "PR.rememberPdfSpot();PR.openPage(6,null,{instant:true});1"); await sleep(900);
  await js("PR.shell.open('/read/" + B + "','');1"); await until(() => inn(RB, "!!(window.PR&&PR.pageNodes&&PR.pageNodes().length)"), "第二份"); await sleep(1200); check("走到第二份", (await where()) === B, await where());
  step = "back"; await side("back"); check("側鍵：回到前一個分頁", (await where()) === A, await where());
  const p6 = await inn(RA, "PR.pdfPage()"); await side("back"); await sleep(700); const p1 = await inn(RA, "PR.pdfPage()"); check("再按：在文件裡回到跳轉之前那一頁", (await where()) === A && p6 === 6 && p1 === 1, [await where(), p6, p1]);
  await side("back"); check("再按：回到文獻庫的筆記", (await where()) === "lib:notes", await where()); await side("back"); check("再按：文獻庫前一個畫面", (await where()) === "lib:all", await where()); await side("back"); check("再按：更前一個", (await where()) === "lib:today", await where());
  for (let i = 0; i < 6; i++) await side("back"); check("退到底還一直按：留在 App 裡，不會跑到載入畫面", (await alive()) && /^lib:/.test(await where()), [await alive(), wc.getURL()]);
  step = "forward"; await side("forward"); check("下一頁：往前", (await where()) === "lib:all", await where()); await side("forward"); await side("forward"); check("一路往前到第一份", (await where()) === A, await where()); await side("forward"); await sleep(700); check("文件裡也往前：回到跳過去的那一頁", (await where()) === A && (await inn(RA, "PR.pdfPage()")) === 6, [await where(), await inn(RA, "PR.pdfPage()")]); await side("forward"); check("再到第二份", (await where()) === B, await where());
  step = "closed"; await js("PR.shell.close(PR.shell.tabs().find(t=>t.doc==='" + A + "').id);1"); await sleep(500); await side("back"); await until(async () => (await where()) === A, "關掉的重新打開").catch(() => 0); check("退回已經關掉的分頁：重新打開", (await where()) === A, await where());
  const w0 = await where(); await js("PR.shell.open('/read/" + B + "','');1"); await sleep(700); await side("back", 400, 12); check("游標在分頁列上按側鍵也可以", (await where()) === w0, [w0, await where()]);
  step = "category"; const cat = await inn(LIB, "PR.lib.cats()[0]||''"); if (cat) {
    await js("PR.shell.home();1"); await inn(LIB, "PR.lib.goCat(" + JSON.stringify(cat) + ");window.__go=0;(()=>{const g=PR.lib.goCat;PR.lib.goCat=(c)=>{window.__go++;return g(c)}})();1"); await sleep(400); await js("PR.shell.open('/read/" + A + "','');1"); await sleep(700); await side("back");
    check("從分類打開文件再退回來：清單原封不動（不會捲回最上面）", (await where()) === "lib:" + cat && (await inn(LIB, "window.__go")) === 0, [await where(), await inn(LIB, "window.__go")]);
    await inn(LIB, "PR.lib.goView('all');1"); await sleep(300); await inn(LIB, "window.__cats=PR.lib.cats;PR.lib.cats=()=>[];1"); await side("back"); const w = await where(); await inn(LIB, "PR.lib.cats=window.__cats;1"); check("分類已經不在了：跳過它，退到再前一個地方", w !== "lib:" + cat, w);
  }
  step = "gone"; await js("PR.shell.home();1"); await inn(LIB, "PR.lib.goView('all');1"); await sleep(300); await js("PR.shell.open('/read/" + B + "','');1"); await sleep(700); await js("PR.shell.home();1"); await sleep(300); await inn(LIB, "PR.lib.goView('notes');1"); await sleep(300);
  await inn(LIB, "window.parent.postMessage({easyread:true,type:'gone',ids:['" + B + "']},location.origin);1"); await sleep(500); await side("back"); await sleep(400); const g1 = [await where(), await js("PR.shell.tabs().some(t=>t.doc==='" + B + "')"), await js("PR.shell.trail().list.some(p=>(p.url||'').includes('" + B + "'))")]; check("刪掉的文件：上一頁不會再把它打開", g1[0] !== B && !g1[1] && !g1[2], g1);
  step = "split"; await js("PR.shell.open('/read/" + A + "','');1"); await sleep(600); await js("window.easyreadOpen('/read/" + B + "','',true);1"); await until(() => inn(RB, "!!(window.PR&&PR.pageNodes&&PR.pageNodes().length)"), "並排的第二份"); await sleep(1500);
  await inn(RB, "(()=>{PR.jumpedAt=Date.now();PR.openPage(1,null,{instant:true});return 1})()"); await sleep(800); await inn(RB, "PR.rememberPdfSpot();PR.openPage(6,null,{instant:true});1"); await sleep(800); const a0 = await inn(RA, "PR.pdfPage()"), b0 = await inn(RB, "PR.pdfPage()");
  for (const type of ["mousePressed", "mouseReleased"]) await D.sendCommand("Input.dispatchMouseEvent", { type, x: 360, y: 500, button: "left", clickCount: 1 }); await sleep(300); await side("back", 1120, 500); await sleep(600); check("並排：滑鼠在右邊那一份，退的就是右邊那一份", b0 === 6 && (await inn(RB, "PR.pdfPage()")) === 1 && (await inn(RA, "PR.pdfPage()")) === a0, [a0, b0, await inn(RA, "PR.pdfPage()"), await inn(RB, "PR.pdfPage()")]);
  step = "drag"; await js("document.documentElement.classList.add('desktop');PR.shell.open('/read/" + A + "','');1"); await sleep(1200);
  const hit = await js(`(()=>{const R=[];for(const e of document.querySelectorAll('body *')){const m=getComputedStyle(e).webkitAppRegion;if(m!=='drag'&&m!=='no-drag')continue;const r=e.getBoundingClientRect();if(r.width&&r.height)R.push([m==='drag',r.left,r.top,r.right,r.bottom])}
    const drags=(x,y)=>{let d=false;for(const [k,l,t,r,b] of R)if(x>=l&&x<r&&y>=t&&y<b)d=k;return d};const out=[],c=(e)=>{const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,r.width]};let n=0;
    for(const e of document.querySelectorAll('#tabs .tab, #tabs button')){const [x,y,w]=c(e);if(!w||x<0||x>innerWidth)continue;n++;if(drags(x,y))out.push((e.className||e.tagName)+' '+(e.title||e.getAttribute('aria-label')||''))}
    const s=document.querySelector('.tabs-strip').getBoundingClientRect(),last=[...document.querySelectorAll('.tabs-strip > *')].reduce((m,e)=>Math.max(m,e.getBoundingClientRect().right),0);return {n,out,empty:drags(40,20),gap:last+30<s.right?drags(last+30,18):true,x:!!document.querySelector('.tab.on .x')}})()`);
  check("Mac 標題列：" + hit.n + " 個分頁和按鈕都按得到（目前分頁的叉叉也是）", hit.n > 6 && hit.x && !hit.out.length, hit); check("空白的地方還是可以拖視窗", hit.empty && hit.gap, hit);
  console.log(bad ? bad + " 個沒過" : "全部通過"); app.exit(bad ? 1 : 0);
});
