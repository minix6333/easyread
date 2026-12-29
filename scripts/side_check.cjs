// 開發用：文獻庫的側欄（圖示磚、會流動的選取塊、資料夾攤開、翻封面、拖進資料夾、拖進垃圾桶、收成一條），用真的滑鼠走一遍。約 25 秒。
//   node_modules/.bin/electron scripts/side_check.cjs [--base http://localhost:8765]
// 會把一份文件放進分類再拿出來、丟進垃圾桶再撤銷——請對著測試用的文獻庫跑。每一項印 ok／FAIL，結束碼 0＝全過。
const { app, BrowserWindow } = require("electron");
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = "start";
process.on("unhandledRejection", (e) => { console.log("FAILED at step: " + step + " — " + String((e && e.stack) || e).slice(0, 700)); app.exit(2); });
setTimeout(() => { console.log("TIMEOUT at step: " + step); app.exit(3); }, 58000);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 900, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false } }), wc = win.webContents, errors = [];
  wc.on("console-message", (e) => { if ((e.level === "error" || e.level === 3) && !/presence|WebSocket|ResizeObserver loop/.test(e.message || "") && !/sandbox_bundle/.test(String(e.sourceId || ""))) errors.push((e.message || "") + " @ " + String(e.sourceId || "").split("/").pop() + ":" + e.lineNumber); });
  const js = (s) => wc.executeJavaScript(s), wait = async (c, what) => { for (let i = 0; i < 60; i++) { if (await js("!!(" + c + ")").catch(() => false)) return; await sleep(100); } throw new Error("waited too long for " + what); };
  let bad = 0; const check = (n, ok, d) => { if (!ok) bad++; console.log((ok ? "ok    " : "FAIL  ") + n + (ok ? "" : "  → " + JSON.stringify(d === undefined ? null : d).slice(0, 600))); };
  const at = (q, fx, fy) => js("(()=>{const e=document.querySelector(" + JSON.stringify(q) + ");if(!e)return null;const r=e.getBoundingClientRect();return [r.left+r.width*" + (fx == null ? 0.5 : fx) + ",r.top+r.height*" + (fy == null ? 0.5 : fy) + "]})()");
  const ev = (type, p, o) => wc.sendInputEvent(Object.assign({ type, x: Math.round(p[0]), y: Math.round(p[1]), button: "left", clickCount: 1 }, o || {}));
  const hover = async (q, fx, fy) => { const p = await at(q, fx, fy); if (!p) throw new Error("no " + q); ev("mouseMove", [p[0] - 2, p[1]]); await sleep(20); ev("mouseMove", p); return p; }, click = async (q, fx, fy) => { const p = await hover(q, fx, fy); await sleep(60); ev("mouseDown", p); ev("mouseUp", p); await sleep(120); };
  const load = async () => { await win.loadURL(base + "/library").catch(() => {}); await wait("window.PR && PR.lib && PR.lib.items.length && document.querySelector('#side .crate') && PR.lib.homeData && PR.lib.homeData()", "the library"); await sleep(500); };
  await win.loadURL(base + "/library").catch(() => {});
  try { wc.debugger.attach("1.3"); await Promise.race([wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true }), sleep(1500)]); } catch (e) { /* 沒有就算了 */ }
  await js("['foli-start','foli-lib-view','foli-side-fold2','easyread-side-w','foli-side-w0','easyread-side-collapsed'].forEach(k=>localStorage.removeItem(k));1"); await load();
  await js("window.__go=[];PR.navigate=(u)=>{__go.push(String(u).split('?')[0])};document.addEventListener('click',(e)=>{const a=e.target.closest('#side a[href]');if(a&&!e.defaultPrevented){e.preventDefault();__go.push(a.getAttribute('href').split('?')[0])}});1");

  step = "tiles";
  const near = "(()=>{const on=document.querySelector('#side .side-in .srow.on'),b=document.querySelector('.sd-blob'),r=on&&on.getBoundingClientRect(),q=b.getBoundingClientRect();return on?[on.dataset.view||on.dataset.cat,Math.round(q.left-r.left),Math.round(q.top-r.top),Math.round(q.width-r.width),Math.round(q.height-r.height),b.classList.contains('on')]:null})()";
  const d0 = await js("({n:document.querySelectorAll('#side .srow.nav').length,over:document.querySelector('#side').scrollWidth-document.querySelector('#side').clientWidth})"); check("九格圖示磚，沒有橫的捲動", d0.n === 9 && d0.over <= 0, d0);
  let n0 = await js(near); check("選取塊就在「今天」上面", n0 && n0[0] === "today" && n0.slice(1, 5).every((v) => Math.abs(v) <= 1) && n0[5], n0);
  await js("window.__keep=document.querySelector('.crate');window.__seen=[];(function f(){const q=document.querySelector('.sd-blob').getBoundingClientRect();__seen.push([Math.round(q.top),Math.round(q.height),Math.round(q.width)]);if(__seen.length<70)requestAnimationFrame(f)})();1");
  await click('#side .nav[data-view="stats"]'); await sleep(1100); n0 = await js(near); const seen = await js("__seen"), tall = Math.max(...seen.map((x) => x[2])), rest = n0 && (await js("document.querySelector('#side .nav').offsetWidth"));
  check("點「統計」：選取塊流過去、停得準，路上有拉長", n0 && n0[0] === "stats" && n0.slice(1, 5).every((v) => Math.abs(v) <= 1) && tall > rest * 1.25, { n0, tall, rest });
  check("換畫面不重畫側欄（封面不會閃）", await js("__keep===document.querySelector('.crate')"));

  step = "folders";
  const cat = await js("(()=>{const r=Array.from(document.querySelectorAll('#side .srow.cat')).find(x=>PR.lib.inCat(x.dataset.cat).length>=3);return r&&r.dataset.cat})()"), row = '#side .srow.cat[data-cat="' + cat + '"]';
  check("資料夾裡露出三張封面", (await js("document.querySelectorAll('" + row + " .fd-p').length")) === 3, cat);
  await click(row, 0.7); await sleep(700); check("點名字：進到那個分類", (await js("PR.lib.tag")) === cat); n0 = await js(near); check("選取塊跟到資料夾那一列", n0 && n0[0] === cat && n0.slice(1, 5).every((v) => Math.abs(v) <= 1), n0);
  await click(row + " .fd"); await sleep(700);
  const fan = await js("(()=>{const f=document.querySelector('.fan');if(!f)return null;const a=Array.from(f.querySelectorAll('a')),r=a.map(x=>x.querySelector('.pg').getBoundingClientRect());return {n:a.length,all:!!f.querySelector('.all'),inside:r.every(x=>x.top>40&&x.bottom<innerHeight&&x.left>=0),down:r.every((x,i)=>!i||x.top>r[i-1].top),id:a[1].dataset.paper}})()");
  check("點資料夾：封面攤開成一道弧，都在畫面裡、由上到下", fan && fan.n >= 3 && fan.all && fan.inside && fan.down, fan);
  await click(".fan a:nth-child(2) .pg"); await sleep(400); check("點攤開的第二張：打開那一份，扇子收起來", (await js("__go.at(-1)")) === "/read/" + (fan && fan.id) && !(await js("!!document.querySelector('.fan')")), await js("__go"));
  await click(row + " .fd"); await sleep(500); await js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));1"); await sleep(450); check("Esc 收起來，還在原來的分類", !(await js("!!document.querySelector('.fan')")) && (await js("PR.lib.tag")) === cat);

  step = "crate";
  const c1 = await js("document.querySelector('.cr-t b').textContent"); await hover(".crate", 0.62, 0.6); await sleep(900);
  const c2 = await js("(()=>{const a=Array.from(document.querySelectorAll('.cr')),z=a.map(x=>+x.style.zIndex),k=z.indexOf(Math.max(...z)),t=document.querySelector('.cr-t b').textContent;return {k,t,ok:a[k].dataset.t===t,id:a[k].dataset.paper}})()");
  check("滑過封面架：轉正的那一張和底下的名字是同一份", c2.ok && c2.k > 0 && c2.t !== c1, [c1, c2]);
  await click(".crate", 0.62, 0.6); await sleep(200); check("點下去：開的是正對著的那一張", /\/read\//.test(await js("__go.at(-1)")) && (await js("__go.at(-1)")) === "/read/" + c2.id, [await js("__go"), c2]);
  await hover(".list-head"); await sleep(900); check("滑開：回到最前面那一張", (await js("document.querySelector('.cr-t b').textContent")) === c1);

  step = "drag";
  await click('#side .nav[data-view="all"]'); await sleep(900);
  const id = await js("(()=>{const i=PR.lib.items.find(x=>!(x.tags||[]).includes(" + JSON.stringify(cat) + ")&&document.querySelector('.row[data-id=\"'+x.id+'\"]'));return i&&i.id})()");
  const dnd = (to, from) => js("(async()=>{const s=document.querySelector(" + JSON.stringify(from || '.row[data-id="' + id + '"]') + "),t=document.querySelector(" + JSON.stringify(to) + "),d=new DataTransfer(),q=t.getBoundingClientRect(),o={bubbles:true,cancelable:true,dataTransfer:d,clientX:q.left+q.width/2,clientY:q.top+q.height/2};s.dispatchEvent(new DragEvent('dragstart',o));await new Promise(r=>setTimeout(r,60));t.dispatchEvent(new DragEvent('dragover',o));const on=t.classList.contains('drop');await new Promise(r=>setTimeout(r,60));t.dispatchEvent(new DragEvent('drop',o));s.dispatchEvent(new DragEvent('dragend',o));return on})()");
  const on1 = await dnd(row); await sleep(1500); check("拖文件到資料夾：張開、放進去", on1 && (await js("(async()=>((await PR.api('/api/library')).items.find(x=>x.id===" + JSON.stringify(id) + ").tags||[]).includes(" + JSON.stringify(cat) + "))()")), id);
  // 清單重畫之後，被拖的那一列已經不在頁面上：「正在拖哪一篇」要清掉，不然下一次拖曳會動到它
  const idle = "(()=>{const o=[];for(const q of ['#side [data-trash]','#side .srow.cat']){const t=document.querySelector(q),e=new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:new DataTransfer()});t.dispatchEvent(e);o.push(e.defaultPrevented,t.classList.contains('drop'))}return [o.some(Boolean),!!PR.lib.inHand(),document.querySelectorAll('.taken,.hand-n').length,document.querySelector('#side').classList.contains('dragging')]})()";
  let left = await js(idle); check("放下之後，沒有東西還留在手上", left.join() === "false,false,0,false", left);
  await js("PR.lib.toggleInCat(" + JSON.stringify(id) + "," + JSON.stringify(cat) + ");1"); await sleep(700);
  const t0 = await js("PR.lib.trashCount||0"), on2 = await dnd("#side [data-trash]"); await sleep(1700); const gone = await js("[!PR.lib.byId(" + JSON.stringify(id) + "),PR.lib.trashCount,document.querySelector('#toast').textContent]"); check("拖到垃圾桶：丟進去，可以撤銷", on2 && gone[0] && gone[1] === t0 + 1 && /撤銷|Undo/.test(gone[2]), gone);
  await js("document.querySelector('#toast button').click();1"); await sleep(1600); check("撤銷：回來了", await js("!!PR.lib.byId(" + JSON.stringify(id) + ")"));
  const papers = await js("PR.lib.items.length"); await click('#side .nav[data-view="notes"]'); await sleep(900); const nid = await js("(async()=>{const n=await PR.api('/api/notes',{method:'POST',body:{title:'拖進垃圾桶的筆記',body:'x'}});await PR.lib.loadNotes();PR.lib.render();return n.id})()"); await wait("document.querySelector('#list [data-note=\"" + nid + "\"]')", "the new note");
  await dnd("#side [data-trash]", '#list [data-note="' + nid + '"]'); await sleep(1500); check("接著拖筆記到垃圾桶：丟掉的是筆記，文件都還在", await js("!PR.lib.notes.some(n=>n.id==='" + nid + "')&&PR.lib.items.length===" + papers + "&&/撤銷|復原|Undo/.test(document.querySelector('#toast').textContent)"), await js("[PR.lib.notes.some(n=>n.id==='" + nid + "'),PR.lib.items.length," + papers + ",document.querySelector('#toast').textContent]"));
  left = await js(idle); check("這一次也沒有留在手上", left.join() === "false,false,0,false", left);
  await click("#side [data-trash]"); await sleep(600); check("點垃圾桶：打開那一面，選取塊收起來", await js("PR.lib.view==='trash' && document.querySelector('.sd-bin').classList.contains('on') && !document.querySelector('.sd-blob').classList.contains('on')")); await click('#side .nav[data-view="today"]'); await sleep(500);

  step = "rail";
  const g = await at(".side-grip"); ev("mouseMove", g); ev("mouseDown", g); for (let k = 1; k <= 8; k++) { ev("mouseMove", [g[0] - k * 22, g[1]], { modifiers: ["leftButtonDown"] }); await sleep(16); } ev("mouseUp", [g[0] - 176, g[1]]); await sleep(500);
  const rail = await js("(()=>{const s=document.querySelector('#side').getBoundingClientRect(),on=document.querySelector('#side .srow.on').getBoundingClientRect(),q=document.querySelector('.sd-blob').getBoundingClientRect();return {cls:document.body.classList.contains('side-rail'),w:Math.round(s.width),main:Math.round(document.querySelector('.main').getBoundingClientRect().left),dx:Math.round(q.left-on.left),dy:Math.round(q.top-on.top),txt:Array.from(document.querySelectorAll('#side .srow .t')).filter(x=>x.offsetWidth).length}})()");
  check("往左拖到很窄：收成一條只有圖示的，選取塊還是準的", rail.cls && rail.w < 80 && rail.main < 90 && !rail.txt && Math.abs(rail.dx) <= 1 && Math.abs(rail.dy) <= 1, rail);
  await load(); check("重開還是一條", await js("document.body.classList.contains('side-rail')")); await js("document.querySelector('.side-grip').dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));1"); await sleep(400); check("雙擊：回到原來的寬度", await js("!document.body.classList.contains('side-rail') && document.querySelector('#side').offsetWidth>200"));
  check("沒有錯誤", !errors.length, errors);
  console.log(bad ? bad + " 項沒過" : "全部都過"); app.exit(bad ? 1 : 0);
});
