// 開發用：第四輪的新動作照使用者那樣走一遍——設定搜尋、詳細面板的小地圖、⌘K（跳頁、這一份的工具、只找動作）、快捷鍵、
//   加進分類時封面飛過去、把 PDF 拖到正在讀的那一頁上匯入、丟進垃圾桶。
//   node_modules/.bin/electron scripts/moves_check.cjs [--base http://localhost:8765] <有筆記的論文 id>
// 會在開發用的文獻庫匯入一份測試 PDF 再徹底刪掉，加了又拿掉一個分類。結束碼 0＝全過。
const { app, BrowserWindow, ipcMain } = require("electron"), path = require("path");
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765"), ID = argv.find((a, i) => !a.startsWith("--") && argv[i - 1] !== "--base"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = "start", bad = 0;
const at = (s) => { step = s; }, errs = [];
process.on("unhandledRejection", (e) => { console.log("FAILED at " + step + " — " + String((e && e.stack) || e).slice(0, 500)); app.exit(2); });
setTimeout(() => { console.log("TIMEOUT at " + step); app.exit(3); }, 85000);
const check = (name, ok, d) => { if (!ok) bad++; console.log((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  → " + JSON.stringify(d === undefined ? null : d).slice(0, 700))); };
app.whenReady().then(async () => {
  ipcMain.handle("easyread:theme", () => true);
  const win = new BrowserWindow({ width: 1470, height: 857, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false, partition: "moves-" + Date.now(), preload: path.join(__dirname, "shots-preload.cjs") } });
  const wc = win.webContents, js = (s) => wc.executeJavaScript(s), frame = (re) => wc.mainFrame.framesInSubtree.find((f) => re.test(f.url)), fjs = (re, s) => frame(re).executeJavaScript(s);
  wc.on("console-message", (e) => { if ((e.level === "error" || e.level === 3) && !/presence|WebSocket|ResizeObserver/.test(e.message || "")) errs.push("[" + step + "] " + (e.message || "").slice(0, 200)); });
  const fwait = async (re, cond) => { for (let i = 0; i < 260; i++) { const f = frame(re); if (f && (await f.executeJavaScript("!!(" + cond + ")").catch(() => false))) return; await sleep(60); } throw new Error("等不到：" + cond); };
  const key = async (k) => { wc.sendInputEvent({ type: "keyDown", keyCode: k }); if (k === "Return") wc.sendInputEvent({ type: "char", keyCode: "\r" }); wc.sendInputEvent({ type: "keyUp", keyCode: k }); await sleep(60); };
  const open = async (p) => { await win.loadURL(base + p).catch(() => {}); wc.focus(); };
  const L = /\/library/, F = (s) => fjs(L, s);
  {
    const R = new RegExp("/read/" + ID), D = (s) => fjs(R, s);
    const type = async (q) => { await js("(()=>{const i=document.querySelector('#palette input');i.value=" + JSON.stringify(q) + ";i.dispatchEvent(new Event('input',{bubbles:true}))})();1"); await sleep(350); };
  await open("/"); await fwait(L, "window.PR&&PR.lib&&PR.lib.items.length&&PR.token"); await sleep(900);
  at("settings"); await F("PR.openSettings('chat');1"); await sleep(700); await F("(()=>{const i=document.querySelector('.sn-q input');i.focus();i.value='螢光';i.dispatchEvent(new Event('input',{bubbles:true}))})();1"); await sleep(300);
  const hit = await F("[...document.querySelectorAll('.sn-r button')].map(b=>b.textContent)"); await F("document.querySelector('.sn-r button').click();1"); await sleep(500);
  check("設定搜尋：打「螢光」→ 跳到外觀那一頁、那一列亮一下", hit.length > 0 && (await F("document.querySelector('.sn-nav .on').dataset.setTab")) === "look" && (await F("!!document.querySelector('.set-hit')")), hit);
  await F("document.querySelector('#setClose').click();1"); await sleep(400); check("右上角的 × 關掉設定", !(await F("document.querySelector('#settingsDlg').classList.contains('open')")));
  at("map"); await F(`PR.lib.goView('all');PR.lib.setInsp(true);PR.lib.select('${ID}');1`); await sleep(1500); const pg = await F("(()=>{const a=document.querySelector('.dt-map a.n');a.click();return a.getAttribute('href')})()"); await fwait(R, "window.PR&&PR.pageNodes&&PR.pageNodes().length"); await sleep(1800);
  check("詳細面板的小地圖：點有筆記的那一頁就開到那裡", (await D("PR.pdfPage()")) === +/page=(\d+)/.exec(pg)[1], [pg, await D("PR.pdfPage()")]);
  at("palette"); await js("PR.palette.open();1"); await sleep(400); await type("p9"); await key("Return"); await sleep(900); check("⌘K 打 p9：跳到第 9 頁", (await D("PR.pdfPage()")) === 9, await D("PR.pdfPage()"));
  await js("PR.palette.open();1"); await sleep(400); await type("放映"); const rows = await js("[...document.querySelectorAll('#palette .pal-row .pal-t')].map(x=>x.textContent)"); await key("Return"); await sleep(1100); check("⌘K 找得到這一份的工具：放映", await D("!!(PR.presenting&&PR.presenting())"), rows); await key("Escape"); await sleep(500);
  await js("PR.palette.open();1"); await sleep(400); await type(">深色"); await sleep(200); const only = await js("[...document.querySelectorAll('#palette .pal-sec')].map(x=>x.textContent)"); check("打 > 只找動作", only.length >= 1 && only.every((x) => /動作|目前文件/.test(x)), only); await key("Escape"); await sleep(300);
  at("help in note"); const n = await F("PR.lib.notes[0].id"); await js("PR.shell.open('/note/" + n + "','');1"); await fwait(/\/note\//, "window.PR&&PR.note&&document.body.classList.contains('note-ready')"); await sleep(800); await fjs(/\/note\//, "document.activeElement&&document.activeElement.blur();PR.openHelp();1"); await sleep(900);
  check("筆記頁也叫得出快捷鍵（先停在筆記那一頁）", (await fjs(/\/note\//, "document.querySelector('#helpDlg .hk-t .on').dataset.ht")) === "note"); await fjs(/\/note\//, "document.querySelector('[data-ht=\"read\"]').click();1"); await sleep(300); check("切到閱讀：鍵盤畫得出來", (await fjs(/\/note\//, "document.querySelectorAll('#helpDlg .kc.on').length")) > 15); await fjs(/\/note\//, "document.querySelector('[data-hk=\"x\"]').click();1");
  await js("PR.palette.open();1"); await sleep(500); await type("匯出"); const na = await js("[...document.querySelectorAll('#palette .pal-row .pal-t')].map(x=>x.textContent)"); check("⌘K 找得到筆記的動作：匯出", na.some((x) => /匯出.*PDF/.test(x)), na); await key("Escape");
  }
  {
    const R = /\/read\//;
  await open("/"); await js("PR.shell.home();1"); await fwait(L, "window.PR&&PR.lib&&PR.lib.items.length&&PR.token"); await sleep(900);
  await F("PR.lib.goView('all');PR.lib.setLayout('grid');1"); await sleep(900);
  at("category"); const id = await F("document.querySelector('#list .row').dataset.id"), cat = await F("(()=>{const i=PR.lib.byId('" + id + "');return PR.lib.cats().find(c=>!(i.tags||[]).includes(c))})()");
  await F("PR.lib.toggleInCat('" + id + "'," + JSON.stringify(cat) + ");1"); await sleep(180); check("加進分類：封面飛起來", (await F("document.querySelectorAll('.flyer').length")) === 1); await sleep(1100);
  check("飛完收掉、真的加進去了", (await F("document.querySelectorAll('.flyer').length")) === 0 && (await F("(PR.lib.byId('" + id + "').tags||[]).includes(" + JSON.stringify(cat) + ")")));
  await F("PR.lib.toggleInCat('" + id + "'," + JSON.stringify(cat) + ");1"); await sleep(700);
  at("drop pdf"); await js(`PR.shell.open('/read/${ID}','');1`); await fwait(R, "window.PR&&PR.pageNodes&&PR.pageNodes().length"); await sleep(1200); const n0 = await F("PR.lib.items.length");
  await fjs(R, `(async()=>{const b=await (await fetch('/p/${ID}/source.pdf')).blob();const t=new TextEncoder().encode('\\n% test '+Date.now()+'\\n');const f=new File([b,t],'拖進來的測試.pdf',{type:'application/pdf'});window.parent.__drop=f;const dt=new DataTransfer();dt.items.add(f);const e=document.querySelector('.pv-page');e.dispatchEvent(new DragEvent('dragover',{bubbles:true,cancelable:true,dataTransfer:dt}));return 1})()`); await sleep(500);
  check("在閱讀頁上拖著 PDF：外殼整面變成入口", await js("!!document.querySelector('#dz.on')"));
  await js("(()=>{const dt=new DataTransfer();dt.items.add(window.__drop);document.querySelector('#dz').dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}));return 1})()"); await sleep(1200); for (let i = 0; i < 60 && (await F("PR.lib.items.length")) === n0; i++) await sleep(200); await sleep(700);
  const n1 = await F("PR.lib.items.length"), toast = await js("(document.querySelector('#toast.open')||{}).textContent||''"); check("放開就匯入了，提示可以打開", n1 === n0 + 1 && /匯入/.test(toast), { n0, n1, toast }); check("還停在原來那一頁", await js(`PR.shell.tabs().find(x=>x.on).doc==='${ID}'`));
  at("trash"); const nid = await F("PR.lib.items.slice().sort((a,b)=>String(b.added).localeCompare(String(a.added)))[0].id"); await js("PR.shell.home();1"); await sleep(600); await F("PR.lib.goView('all');PR.lib.setSort&&PR.lib.sort!=='added'&&PR.lib.setSort('added');1"); await sleep(900);
  await F("(async()=>{const r=await PR.api('/api/p/" + nid + "/delete',{method:'POST',body:{}});window.__t=r.trash;PR.lib.fadeOut('.row[data-id=\"" + nid + "\"]');return 1})()"); await sleep(200); check("丟掉：封面揉成一團飛向垃圾桶（沒有顯示卡時用簡單的飛法）", (await js("document.querySelectorAll('canvas.paper3d').length")) + (await F("document.querySelectorAll('.flyer').length")) >= 1); await sleep(1000); await F("PR.lib.load();1"); await sleep(900);
  check("清單少一份", (await F("PR.lib.items.length")) === n0); await F("(async()=>{const n=window.__t.split('/').pop();await PR.api('/api/trash',{method:'POST',body:{action:'purge',name:n}});return 1})()").catch(() => {});
  }
  check("整個過程主控台沒有錯誤", !errs.length, errs);
  app.exit(bad ? 1 : 0);
});
