// 開發用：主頁「今天」和文件清單的各種看法，用真的滑鼠和鍵盤走一遍。
//   node_modules/.bin/electron scripts/home_check.cjs [--base http://localhost:8765] [--only 關鍵字]
// 會寫一張「隨手記」的紙、改幾份文件的狀態再改回來，最後刪掉建的筆記——請對著測試用的文獻庫跑。每一項印 ok／FAIL，結束碼 0＝全過。
const { app, BrowserWindow } = require("electron");
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765"), only = opt("--only", ""), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = "start";
process.on("unhandledRejection", (e) => { console.log("FAILED at step: " + step + " — " + String((e && e.stack) || e).slice(0, 700)); app.exit(2); });
setTimeout(() => { console.log("TIMEOUT at step: " + step); app.exit(3); }, 60000);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1440, height: 900, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false } }), wc = win.webContents, errors = [];
  wc.on("console-message", (e) => { if ((e.level === "error" || e.level === 3) && !/presence|WebSocket|ResizeObserver loop/.test(e.message || "") && !/sandbox_bundle/.test(String(e.sourceId || ""))) errors.push((e.message || "") + " @ " + String(e.sourceId || "").split("/").pop() + ":" + e.lineNumber); });
  const js = (s) => wc.executeJavaScript(s), wait = async (c, what) => { for (let i = 0; i < 80; i++) { if (await js("!!(" + c + ")").catch(() => false)) return; await sleep(120); } throw new Error("waited too long for " + what); };
  let bad = 0; const check = (n, ok, d) => { if (!ok) bad++; console.log((ok ? "ok    " : "FAIL  ") + n + (ok ? "" : "  → " + JSON.stringify(d === undefined ? null : d).slice(0, 600))); };
  const at = (q, i) => js("(()=>{const e=Array.from(document.querySelectorAll(" + JSON.stringify(q) + "))[" + (i || 0) + "];if(!e)return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2,r.width,r.height,r.left,r.top]})()");
  const ev = (type, x, y, o) => wc.sendInputEvent(Object.assign({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 }, o || {}));
  const click = async (q, i) => { const p = await at(q, i); if (!p) throw new Error("no " + q); ev("mouseMove", p[0], p[1]); await sleep(30); ev("mouseDown", p[0], p[1]); ev("mouseUp", p[0], p[1]); await sleep(160); };
  const drag = async (a, b, n) => { ev("mouseMove", a[0], a[1]); ev("mouseDown", a[0], a[1]); await sleep(40); for (let k = 1; k <= (n || 12); k++) { ev("mouseMove", a[0] + (b[0] - a[0]) * k / (n || 12), a[1] + (b[1] - a[1]) * k / (n || 12)); await sleep(16); } await sleep(260); ev("mouseMove", b[0] + 1, b[1]); await sleep(40); ev("mouseUp", b[0], b[1]); await sleep(420); };
  const type = async (s) => { for (const c of s) await wc.insertText(c); await sleep(60); }, key = async (k) => { wc.sendInputEvent({ type: "keyDown", keyCode: k }); if (k === "Enter") wc.sendInputEvent({ type: "char", keyCode: "\r" }); wc.sendInputEvent({ type: "keyUp", keyCode: k }); await sleep(120); };
  const open = async () => { await win.loadURL(base + "/library").catch(() => {}); await wait("window.PR && PR.lib && PR.lib.items.length && PR.lib.homeData && PR.lib.homeData()", "the library"); await sleep(500); };
  await win.loadURL(base + "/library").catch(() => {});
  try { wc.debugger.attach("1.3"); await Promise.race([wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true }), sleep(1500)]); } catch (e) { /* 沒有就算了 */ }  // 要先載入過一頁，不然會一直等
  await js("['foli-start','foli-lib-view','foli-side-fold','foli-lib-insp','easyread-lib-side'].forEach(k=>localStorage.removeItem(k));1"); await open();
  await js("PR.lib.side.home=null;PR.lib.side.smart=[];PR.savePrefs('library',{home:null,smart:[]},true);PR.lib.render();1"); await sleep(300);
  const part = (n) => !only || n.includes(only), made = [], sheets = [];

  if (part("今天")) {
    step = "today";
    const d = await js("({view:PR.lib.view, ks:Array.from(document.querySelectorAll('.hm-w')).map(x=>x.dataset.k), w:document.querySelector('.hm').offsetWidth, over:document.querySelector('.main').scrollWidth-document.querySelector('.main').clientWidth, insp:PR.lib.inspOpen(), big:!!document.querySelector('.hc-a .cv-sh img'), heat:document.querySelectorAll('.hh-g i').length})");
    check("一打開是「今天」：每一塊都在、沒有橫向捲動、右欄不佔位置、熱圖有格子", d.view === "today" && d.ks.length >= 10 && d.over <= 0 && !d.insp && d.big && d.heat > 150, d);
    await click(".hm-q input"); await type("檢查用的一句話"); await key("Enter"); await sleep(900); await click(".hm-q input"); await type("[] 檢查用的待辦 @2026-01-02"); await key("Enter"); await sleep(1100);
    const n = await js("(async()=>{await PR.lib.loadSheets();const s=PR.lib.sheets.find(x=>/^# 快速記事 /.test(x.text)&&!x.deleted);return s?{id:s.id,b:s.text,t:s.times}:null})()"); if (n) sheets.push(n.id);
    check("上面的框：打字按 Enter 記到今天那張紙上（有時間）；「[] 」開頭是待辦；同一天只有一張", n && /\n\n檢查用的一句話/.test(n.b) && /- \[ \] 檢查用的待辦 @2026-01-02/.test(n.b) && n.t.filter(Boolean).length >= 2 && (await js("PR.lib.sheets.filter(x=>/^# 快速記事 /.test(x.text)&&!x.deleted).length")) === 1, n);
    const row = await js("(()=>{const r=Array.from(document.querySelectorAll('.w-todo .td')).find(x=>/檢查用的待辦/.test(x.textContent));return r?{i:Array.from(document.querySelectorAll('.w-todo .td')).indexOf(r),late:!!r.querySelector('.due.late')}:null})()");
    check("待辦出現在「要做的」最上面（過期的紅色）", row && row.i === 0 && row.late, row);
    if (row) { await click(".w-todo .td-c", row.i); await sleep(1300); const v = await js("(async()=>[(await PR.api('/api/sheets')).items.find(x=>x.id==='" + n.id + "').text.includes('- [x] 檢查用的待辦'), !/檢查用的待辦/.test(document.querySelector('.w-todo').textContent)])()"); check("在主頁勾掉：紙上也勾了，列表上收掉", v[0] && v[1], v); }
    await click(".hm-e"); const a = await at('.hm-w[data-k="quote"]'), b = await at('.hm-w[data-k="cont"]'); await js("document.querySelector('.main').scrollTop=0;1"); await sleep(150); const a2 = await js("(()=>{const r=document.querySelector('.hm-w[data-k=\"goal\"]').getBoundingClientRect(),q=document.querySelector('.hm-w[data-k=\"cont\"]').getBoundingClientRect();return [[r.left+r.width/2,r.top+20],[q.left+60,q.top+60]]})()"); await drag(a2[0], a2[1]);
    const ord = await js("Array.from(document.querySelectorAll('.hm-w')).map(x=>x.dataset.k).slice(0,2).join()"); check("排版面：把「目標」拖到最前面", ord === "goal,cont", ord);
    await js("document.querySelector('.hm-w[data-k=\"week\"] [data-w=\"0\"]').click();1"); await sleep(400); const off = await js("[!document.querySelector('.hm-w[data-k=\"week\"]'), !!document.querySelector('[data-on=\"week\"]')]"); check("收起一塊，下面可以加回來", off[0] && off[1], off);
    await key("Escape"); await sleep(900); await open(); check("重開還是自己排的樣子", await js("Array.from(document.querySelectorAll('.hm-w')).map(x=>x.dataset.k).slice(0,2).join()==='goal,cont' && !document.querySelector('.hm-w[data-k=\"week\"]')"));
  }
  if (part("清單")) {
    step = "views"; await click('#side .nav[data-view="all"]'); await sleep(500);
    check("全部文件：格子", await js("document.querySelectorAll('#list .gc').length===PR.lib.items.length"));
    const cv = await js("(()=>{const i=PR.lib.items.find(x=>x.pages>12&&!x.cover_custom&&document.querySelector('.gc[data-id=\"'+x.id+'\"]'));document.querySelector('.gc[data-id=\"'+i.id+'\"]').scrollIntoView({block:'center'});const r=document.querySelector('.gc[data-id=\"'+i.id+'\"] .cv').getBoundingClientRect();return [r.left,r.top+r.height/2,r.width,i.id,i.pages]})()");
    ev("mouseMove", cv[0] + 20, cv[1]); await sleep(60); for (let k = 1; k <= 10; k++) { ev("mouseMove", cv[0] + 20 + (cv[2] * 0.75) * k / 10, cv[1]); await sleep(30); } await sleep(900);
    const sc = await js("(()=>{const c=document.querySelector('.gc[data-id=\"" + cv[3] + "\"] .cv');return [c.classList.contains('rf'),(c.querySelector('.rf-n')||{}).textContent,(c.querySelector('.rf-t')||{}).src]})()"); check("封面上左右移動：翻到後面的頁", sc[0] && /page-0*([2-9]|\d{2,})\.webp/.test(sc[2]), sc); ev("mouseMove", 700, 20); await sleep(120);
    await click("#viewBtn"); await click('.lv-pop [data-vl="table"]'); await sleep(300); await click('.lv-pop [data-vg="kind"]'); await sleep(300); check("換成表格、照類型分組", await js("document.querySelectorAll('.lt tbody').length>=2 && document.querySelectorAll('.lt .tr').length===PR.lib.items.length")); await click("#viewBtn");
    await click('.lt th[data-sort="title"]'); await sleep(300); const so = await js("PR.lib.sort"); check("點欄名排序", so === "title", so);
    await js("PR.lib.V.group='';PR.lib.setLayout('board');1"); await sleep(500); const it = await js("(()=>{const r=document.querySelector('.lb section[data-key=\"reading\"] .row');return r&&r.dataset.id})()");
    await js("(()=>{const r=document.querySelector('.lb .row[data-id=\"" + it + "\"]'),s=document.querySelector('.lb section[data-key=\"unread\"]'),dt=new DataTransfer();const f=(t,e)=>e.dispatchEvent(new DragEvent(t,{bubbles:true,cancelable:true,dataTransfer:dt}));f('dragstart',r);r.classList.add('moving');f('dragover',s);f('drop',s);f('dragend',r);return 1})()"); await sleep(900);
    check("看板：拖到「未讀」就改了狀態", await js("PR.lib.byId('" + it + "').status") === "unread"); await js("PR.lib.patch('" + it + "',{status:'reading'})"); await sleep(400);
    await js("PR.lib.setLayout('grid');PR.lib.setSort('opened');1"); await sleep(300);
    await click("#filterBtn"); await click('.lv-pop [data-fk="kind"][data-fv="slides"]'); await sleep(300); const f1 = await js("[document.querySelectorAll('#list .gc').length, PR.lib.items.filter(i=>i.kind==='slides').length, !!document.querySelector('.lf-on')]"); check("篩選：只看投影片，上面有一顆可以拿掉的標籤", f1[0] === f1[1] && f1[2], f1);
    await click('.lv-pop [data-fd="save"]'); await sleep(300); await js("(()=>{const i=document.querySelector('.confirm input');i.value='檢查用智慧分類';i.dispatchEvent(new Event('input',{bubbles:true}));return 1})()"); await key("Enter"); await sleep(500); check("存成智慧分類：出現在側欄、數字對", await js("(()=>{const r=Array.from(document.querySelectorAll('#side [data-smart]')).find(x=>/檢查用智慧分類/.test(x.textContent));return !!r&&+r.querySelector('.n').textContent===PR.lib.items.filter(i=>i.kind==='slides').length})()"));
    await click('#side .nav[data-view="all"]'); await sleep(300); check("回到全部文件：篩選跟著放掉", await js("PR.lib.V.match(PR.lib.items[0],PR.lib.V.f)&&!document.querySelector('.lf-on')&&document.querySelectorAll('#list .gc').length===PR.lib.items.length")); await js("PR.lib.side.smart.forEach(s=>PR.lib.dropSmart(s.id));1");
    await click("#side .srow[data-cat]"); await sleep(400); check("分類的抬頭：名字、幾份、進度", await js("!!document.querySelector('.ch1 h2') && document.querySelector('.ch1 h2').textContent===PR.lib.tag"));
  }
  if (part("垃圾桶")) {
    step = "trash"; const tag = "垃圾檢查" + Date.now().toString(36).slice(-4); await js("(async()=>{for(const t of ['" + tag + "甲','" + tag + "乙']){const n=await PR.api('/api/notes',{method:'POST',body:{title:t,body:'x'}});await PR.api('/api/notes/'+n.id+'/delete',{method:'POST',body:{}});}await PR.lib.load();return 1})()"); await sleep(500);
    await click("#side [data-trash]"); await sleep(700); check("垃圾桶是一整面，東西都在", await js("document.querySelectorAll('.tb-c').length>=2 && PR.lib.view==='trash'"));
    await click(".tb-q input"); await type(tag); await sleep(300); check("找得到、輸入框還有焦點", await js("document.querySelectorAll('.tb-c').length===2 && document.activeElement.closest('.tb-q')!==null"));
    await click(".tb-c"); await sleep(150); await click(".tb-c", 1); await sleep(150); await click('[data-tr="restore-many"]'); await sleep(900); const b1 = await js("PR.lib.notes.filter(n=>n.title.startsWith('" + tag + "')).map(n=>n.id)"); check("勾兩個一起拿回來", b1.length === 2, b1);
    for (const id of b1) await js("PR.api('/api/notes/" + id + "/delete',{method:'POST',body:{}})"); await js("PR.lib.openTrash();1"); await sleep(700); await click(".tb-q input"); await type(tag); await sleep(300); await click(".tb-c"); await click(".tb-c", 1); await click('[data-tr="purge-many"]'); await sleep(400); await js("document.querySelector('[data-cf=\"ok\"]').click();1"); await sleep(1200); check("勾兩個一起徹底刪除", await js("document.querySelectorAll('.tb-c').length===0"), await js("Array.from(document.querySelectorAll('.tb-c b')).map(x=>x.textContent)"));
  }
  step = "clean"; for (const id of sheets) await js("PR.api('/api/sheets/" + id + "',{method:'POST',body:{deleted:true}})").catch(() => {});
  for (const id of made) await js("PR.api('/api/notes/" + id + "/delete',{method:'POST',body:{}})").catch(() => {});
  await js("PR.savePrefs('library',{home:null,smart:[]},true);['foli-start','foli-lib-view','foli-side-fold'].forEach(k=>localStorage.removeItem(k));1"); await sleep(400);
  check("整個過程主控台沒有錯誤", errors.length === 0, errors.slice(0, 5));
  console.log(bad ? bad + " 項沒過" : "全部通過"); win.destroy(); app.exit(bad ? 1 : 0);
});
