// 開發用：畫到一半的白板、錄到一半的語音，關了分頁也不會不見（common/drafts.js）——
//   新的白板畫一半就關 → 再打開放回筆記；原本就有的白板接著畫一半就關 → 換掉原來那張，不會多一張；
//   放回去以後草稿就清掉（再開一次不會又多一張）；「不存，離開」的不放回來；另一格開著同一份時，正在畫的不會被當成上次留下的；
//   錄音錄一半就關 → 放回筆記；文件的筆記裡畫一半就關 → 放進那一頁的筆記；伺服器連不上時草稿留著。
//   node_modules/.bin/electron scripts/drafts_check.cjs [--base http://localhost:8765] <文件 id>
// 會開一份測試筆記、跑完丟掉；文件那一頁的筆記改回原樣。約 40 秒。結束碼 0＝全過。
const { app, BrowserWindow, ipcMain } = require("electron");
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765"), doc = argv.find((a, i) => !a.startsWith("--") && argv[i - 1] !== "--base"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!doc) { console.log("要給一份文件的 id"); process.exit(2); }
let step = "start", bad = 0, cleanup = null;
const check = (name, pass, detail) => { if (!pass) bad++; console.log((pass ? "ok    " : "FAIL  ") + name + (pass ? "" : "  → " + JSON.stringify(detail === undefined ? null : detail).slice(0, 600))); };
const quit = async (code, m) => { if (m) console.log(m); const f = cleanup; cleanup = null; if (f) await Promise.race([f().catch(() => {}), sleep(3000)]); app.exit(code); };
process.on("unhandledRejection", (e) => quit(2, "FAILED at [" + step + "] " + String((e && e.stack) || e).slice(0, 500)));
setTimeout(() => quit(3, "TIMEOUT at [" + step + "]"), 85000);
app.commandLine.appendSwitch("force-device-scale-factor", "1");
app.commandLine.appendSwitch("use-fake-device-for-media-stream"); app.commandLine.appendSwitch("use-fake-ui-for-media-stream");

app.whenReady().then(async () => {
  ipcMain.handle("easyread:theme", () => true);
  const part = "drafts-" + Date.now(), errors = [];
  const mk = () => { const w = new BrowserWindow({ width: 1300, height: 820, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false, partition: part } }); w.webContents.on("console-message", (e) => { const m = e.message || ""; if ((e.level === "error" || e.level === 3) && !/presence|WebSocket|ResizeObserver loop|Failed to load resource|ERR_/.test(m)) errors.push("[" + step + "] " + m.slice(0, 200)); }); return w; };
  const win = mk(), wc = win.webContents, js = (s, w) => (w || wc).executeJavaScript(s);
  wc.session.setPermissionRequestHandler((_, p, cb) => cb(true));
  const until = async (s, what, w) => { for (let t = Date.now(); Date.now() - t < 15000; await sleep(60)) if (await js("!!(" + s + ")", w).catch(() => false)) return; throw new Error("等不到：" + (what || s)); };
  const mouse = (type, x, y, o) => wc.sendInputEvent(Object.assign({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 }, o || {}));
  const stroke = async (x0, y0, x1, y1) => { mouse("mouseMove", x0, y0); mouse("mouseDown", x0, y0); for (let i = 1; i <= 14; i++) { mouse("mouseMove", x0 + (x1 - x0) * i / 14, y0 + (y1 - y0) * i / 14 + Math.sin(i) * 6, { modifiers: ["leftButtonDown"] }); await sleep(9); } mouse("mouseUp", x1, y1); await sleep(120); };
  const note = async (w) => { await (w || wc).loadURL(base + "/note/" + id).catch(() => {}); await until("window.PR&&PR.noteEd&&document.body.classList.contains('note-ready')", "筆記", w); await sleep(1500); };
  const body = () => js(`fetch('/api/notes/${id}').then(r=>r.json()).then(r=>r.body)`), boards = (s) => (s.match(/!\[[^\]]*board[^\]]*\]\(clips\/[^)]+\.svg\)/g) || []);
  const count = (src) => js(`fetch(document.querySelector('#noteEd img[data-src="${src}"]').src).then(r=>r.text()).then(t=>PR.board.read(t).els.length)`);  // 這張白板裡有幾樣東西
  const saved = async () => { await js("PR.note.flush&&PR.note.flush();1"); await sleep(900); };
  const pen = () => js("document.querySelector('.bd.open')._board.setTool('pen');1");

  await wc.loadURL(base + "/library").catch(() => {}); await until("window.PR&&PR.token", "文獻庫"); await js("localStorage.setItem('easyread-seen-tip','1');1");
  wc.debugger.attach("1.3"); await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
  const id = await js("PR.api('/api/notes',{method:'POST',body:{title:'草稿測試',body:'第一段。'}}).then(n=>n.id)");
  const page0 = await js(`fetch('/api/p/${doc}').then(r=>r.json()).then(r=>JSON.stringify(((r.reader||{}).page_notes)||{}))`);
  cleanup = async () => { await js(`PR.api('/api/notes/${id}',{method:'DELETE'}).catch(()=>0)`); };

  step = "new board";
  await note(); await js("PR.openBoard({title:'白板',upload:(f)=>PR.noteEd&&fetch('/api/notes/" + id + "/clip',{method:'POST',headers:{'Content-Type':f.type,'X-Token':PR.token},body:f}).then(r=>r.json()).then(r=>r.src),onDone:(src)=>PR.noteEd.insert('![|board]('+src+')')});1");
  await until("document.querySelector('.bd.open')", "白板"); await sleep(400); await pen(); await stroke(300, 300, 520, 340); await stroke(320, 420, 560, 430); await sleep(1500);
  check("正在畫的時候，這一格不會被收掉", (await js("PR.canSleep()")) === false);
  step = "second window"; const w2 = mk(); await note(w2.webContents); check("另一格開著同一份：正在畫的不會被當成上次留下的", (await js("document.querySelectorAll('#noteEd img').length", w2.webContents)) === 0 && !boards(await body()).length); w2.destroy();
  step = "close while drawing"; await note(); await saved(); let b = boards(await body()); check("畫一半就關：再打開，白板放回筆記裡了", b.length === 1, await body());
  check("有說一聲", await js("/放回筆記|back in your note/.test((document.querySelector('#toast')||{}).textContent||'')"));
  await note(); await saved(); check("草稿清掉了：再開一次不會又多一張", boards(await body()).length === 1, await body());

  step = "existing board"; const src1 = /\((clips[^)]+)\)/.exec(b[0])[1], n1 = await count(src1);
  await js(`(()=>{const f=document.querySelector('#noteEd img[data-src="${src1}"]').closest('.im-f')||document.querySelector('#noteEd img[data-src="${src1}"]');f.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));return 1})()`);
  await until("document.querySelector('.bd.open')", "點兩下打開白板"); await sleep(500); await pen(); await stroke(700, 300, 900, 320); await sleep(1500); await note(); await saved(); b = boards(await body());
  const src2 = b.length ? /\((clips[^)]+)\)/.exec(b[0])[1] : "", n2 = src2 ? await count(src2) : 0; check("接著畫一半就關：換掉原來那張，不會多一張", b.length === 1 && src2 !== src1 && n2 === n1 + 1, [src1, src2, n1, n2, b]);

  step = "discard";
  await js(`(()=>{const f=document.querySelector('#noteEd img[data-src="${src2}"]').closest('.im-f');f.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}));return 1})()`); await until("document.querySelector('.bd.open')", "白板"); await sleep(500); await pen(); await stroke(700, 400, 900, 420); await sleep(1500);
  await js("document.querySelector('.bd.open')._board.close(false);1"); await sleep(700); await note(); await saved(); check("「不存，離開」的不會跑回來", boards(await body())[0].includes(src2) && boards(await body()).length === 1, await body());

  step = "offline"; await js(`PR.openBoard({upload:async()=>'x',onDone(){}});1`); await until("document.querySelector('.bd.open')", "白板"); await sleep(400); await pen(); await stroke(300, 300, 500, 330); await sleep(1500);
  const fake = "const f0=window.fetch;window.fetch=(u,o)=>/\\/clip$/.test(String(u))?Promise.resolve(new Response(JSON.stringify({error:'沒連上'}),{status:503})):f0(u,o);";
  const scr = await wc.debugger.sendCommand("Page.enable").then(() => wc.debugger.sendCommand("Page.addScriptToEvaluateOnNewDocument", { source: fake }));
  await note(); check("伺服器連不上：不出錯，草稿留著", boards(await body()).length === 1 && !(await js("document.querySelector('.bd')"))); await wc.debugger.sendCommand("Page.removeScriptToEvaluateOnNewDocument", { identifier: scr.identifier });
  await note(); await saved(); check("連上了再打開：這次放回來了", boards(await body()).length === 2, await body());

  step = "memo";
  await js(`PR.recordMemo({at:document.querySelector('#noteEd .bk-b'),upload:async()=>'x',onDone(){}});1`); await until("document.querySelector('.memo')", "錄音"); await sleep(7600); check("錄音中：這一格不會被收掉", (await js("PR.canSleep()")) === false);
  await note(); await saved(); const memo = /!\[([^\]]*)\]\((clips\/[^)]+\.webm)\)/.exec(await body()); check("錄一半就關：語音放回筆記裡了（有日期和長度）", !!memo && /\d+\/\d+ \d\d:\d\d · 0:0[3-9]/.test(memo[1]), await body());

  step = "document note";
  await wc.loadURL(base + "/read/" + doc).catch(() => {}); await until("window.PR&&PR.state&&PR.state.reader&&PR.myNotes&&PR.openBoard", "文件"); await sleep(2600);
  const before = await js("JSON.stringify(PR.state.reader.page_notes||{})"); await js("PR.openBoard({upload:async()=>'x',onDone(){}});1"); await until("document.querySelector('.bd.open')", "白板"); await sleep(400); await pen(); await stroke(300, 300, 520, 340); await sleep(1500);
  await wc.loadURL(base + "/read/" + doc).catch(() => {}); await until("window.PR&&PR.state&&PR.state.reader&&PR.myNotes", "文件"); await sleep(4200); const after = await js("JSON.stringify(PR.state.reader.page_notes||{})");
  check("文件的筆記裡畫一半就關：放進那一頁的筆記", !/board\]\(clips/.test(before) && /board\]\(clips\/[^)]+\.svg\)/.test(after), after);
  await js(`(()=>{const a=JSON.parse(${JSON.stringify(before)}),b=PR.state.reader.page_notes||{};for(const p of Object.keys(b))if((b[p]||{}).body!==(a[p]||{}).body)PR.commit(Object.assign({op:'page_note',page:+p,body:(a[p]||{}).body||''},(a[p]||{}).star?{star:true}:{}));return 1})()`); await sleep(1200); void page0;
  check("整個過程主控台沒有錯誤", !errors.length, errors);
  await quit(bad ? 1 : 0);
});
