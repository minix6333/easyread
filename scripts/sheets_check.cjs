// 開發用：快速記事（web/js/sheets）從頭到尾跑一次——
//   主頁那一疊 → 紙散開（用到顯示卡、停下來換回 DOM、游標已經在紙裡）→ 打字、待辦、時間、存檔 → 散到一半就收起來也不會壞 →
//   拖過去位置記得住、點空的地方不寫了、點別張換過去 → 揉掉／還原、收進抽屜／拿回來、變成筆記 → 換紙、大小 → 貼圖片 →
//   ⌘J／Esc／⌘↩ → 沒存到就關掉，重開會放回來 → 兩邊同時改，兩份都留 → 空的一張不會留下來。
//   node_modules/.bin/electron scripts/sheets_check.cjs [--base http://localhost:8765]
// 會加幾張測試用的紙、一份筆記，跑完丟掉。約 40 秒。結束碼 0＝全過。
const { app, BrowserWindow, ipcMain } = require("electron");
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765"), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), mine = new Set(), notes = [];
let step = "start", bad = 0, okN = 0, tok = "";
const check = (name, pass, detail) => { pass ? okN++ : bad++; if (!pass) console.log("FAIL  " + name + "  → " + JSON.stringify(detail === undefined ? null : detail).slice(0, 600)); };
const J = async (u, b) => (await fetch(base + u, b ? { method: "POST", headers: { "Content-Type": "application/json", "X-Token": tok }, body: JSON.stringify(b) } : undefined)).json();
const clean = async () => { for (const id of mine) await J("/api/sheets/" + id, { deleted: true }).catch(() => {}); for (const id of notes) await J("/api/notes/" + id + "/delete", {}).catch(() => {}); };
const quit = async (code, m) => { if (m) console.log(m); await Promise.race([clean(), sleep(3000)]); app.exit(code); };
process.on("unhandledRejection", (e) => quit(2, "FAILED at [" + step + "] " + String((e && e.stack) || e).slice(0, 500)));
setTimeout(() => quit(3, "TIMEOUT at [" + step + "]"), 85000);
app.commandLine.appendSwitch("force-device-scale-factor", "1");

app.whenReady().then(async () => {
  ipcMain.handle("easyread:theme", () => true);
  const part = "sheets-" + Date.now(), errors = [], win = new BrowserWindow({ width: 1440, height: 860, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false, partition: part } }), wc = win.webContents;
  wc.on("console-message", (e, l, m) => { const s = typeof l === "object" ? l.message : m; if ((typeof l === "object" ? l.level === "error" : l >= 3) && !/favicon|net::ERR/.test(s)) errors.push(String(s).slice(0, 200)); });
  const frame = (re) => wc.mainFrame.framesInSubtree.find((f) => re.test(f.url)), D = (s) => frame(/\/sheets/).executeJavaScript(s, true), F = (s) => frame(/\/library/).executeJavaScript(s, true), js = (s) => wc.executeJavaScript(s, true);
  const until = async (run, s, what, ms = 12000) => { for (let t = Date.now(); Date.now() - t < ms; await sleep(40)) { try { if (await run("!!(" + s + ")")) return true; } catch (e) { /* 還沒好 */ } } check("等得到：" + what, false); return false; };
  const mouse = (type, x, y, o) => wc.sendInputEvent(Object.assign({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 }, o || {}));
  const key = async (k, m) => { for (const type of ["keyDown", "keyUp"]) wc.sendInputEvent({ type, keyCode: k, modifiers: m || [] }); await sleep(90); };
  const type = async (s) => { for (const c of s) { if (c.charCodeAt(0) < 128) wc.sendInputEvent({ type: "char", keyCode: c }); else await wc.insertText(c); await sleep(12); } await sleep(100); };
  /* 這張紙上看得到、沒被別張蓋住的一點 */
  const spot = (id) => D(`(()=>{const e=document.querySelector('.sh[data-id="${id}"]'),r=e.getBoundingClientRect();for(let j=1;j<12;j++)for(let i=1;i<12;i++){const x=r.left+r.width*i/12,y=r.top+r.height*j/12;if(x<8||y<8||x>innerWidth-8||y>innerHeight-90)continue;const h=document.elementFromPoint(x,y);if(h&&h.closest('.sh')===e&&!h.closest('.bk-mark'))return{x,y}}return null})()`);
  const tap = async (id) => { const q = await spot(id); if (!q) return check("點得到 " + id, false); mouse("mouseMove", q.x, q.y); mouse("mouseDown", q.x, q.y); await sleep(20); mouse("mouseUp", q.x, q.y); for (let i = 0; i < 40 && (await act()) !== id; i++) await sleep(50); await settled(); };  // 放開的那一下要等頁面收到，不然後面的按鈕會按在還沒換過去的時候
  const pos = (q) => D(`(()=>{const e=document.querySelector(${JSON.stringify(q)});const r=e.getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  const settled = () => until(D, "PR.desk.state().on&&PR.desk.state().mode==='dom'", "紙停下來"), list = async () => (await J("/api/sheets")).items, get = async (id) => (await list()).find((s) => s.id === id), CMD = process.platform === "darwin" ? ["meta"] : ["control"];
  const text = (id) => D(`(PR.sheets.store.all.get('${id}')||{}).text`), act = () => D("PR.desk.state().act"), closed = () => until(js, "!PR.sheets1.isOpen()", "收好");
  tok = (await J("/api/library")).token;
  const had = new Set((await list()).map((s) => s.id)), seed = async (n, o) => { const id = "check" + n + "00000"; mine.add(id); await J("/api/sheets", { sheet: Object.assign({ id, x: -1, y: -1 }, o) }); await J("/api/sheets/" + id, { deleted: false, archived: false, x: -1, y: -1 }); return id; };
  const when = async (get1, fits, ms = 6000) => { let v; for (const t = Date.now(); Date.now() - t < ms;) { v = await get1(); if (fits(v)) return v; await sleep(110); } return v; };  // 等到存進去為止（電腦忙的時候會晚一點）
  const A = await seed("a", { text: "# 檢查用的一張\n\n- [ ] 第一件\n- [x] 第二件", style: "ruled" }), B = await seed("b", { text: "黑卡上的字", style: "slate" }), C = await seed("c", { text: "便箋", style: "legal", size: "s" });

  step = "主頁"; await wc.loadURL(base + "/").catch(() => {}); await until(F, "document.querySelector('.stk-p')", "主頁那一疊"); await js("localStorage.setItem('easyread-seen-tip','1');1");
  wc.debugger.attach("1.3"); await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
  check("疊著的是最近的幾張，字看得到", await when(() => F("document.querySelector('.stk').textContent.includes('便箋')"), (v) => v), await F("document.querySelector('.stk').textContent.slice(0,120)"));
  check("還沒做的待辦列在主頁", await F("(async()=>{for(let i=0;i<40;i++){if(/第一件/.test((document.querySelector('.w-todo')||{}).textContent||''))return true;await new Promise(r=>setTimeout(r,100))}return PR.lib.allTodos().some(t=>t.text==='第一件')})()"));

  step = "散開"; await F("document.querySelector('.stk').click();1"); await until(D, "window.PR&&PR.desk&&PR.desk.state().on", "打開"); await settled();
  await until(D, `['${A}','${B}','${C}'].every(id=>document.querySelector('.sh[data-id="'+id+'"]'))`, "剛從伺服器加的那三張"); await settled();
  check("用顯示卡畫飛的紙", await D("PR.desk.state().gl")); check("每張都在桌上看得到", await D(`['${A}','${B}','${C}'].every(id=>{const r=document.querySelector('.sh[data-id="'+id+'"]').getBoundingClientRect();return r.right>40&&r.left<innerWidth-40&&r.bottom>40&&r.top<innerHeight-40})`));
  check("整個 App 淡出去", (await when(() => js("getComputedStyle(document.querySelector('#frames')).opacity"), (v) => +v < 0.02, 3000)) < 0.02); check("游標已經在紙裡", await D("!!document.activeElement.closest('.sh.on')"));

  step = "寫字"; await D("PR.desk.fresh();1"); await settled(); const N = await act(); mine.add(N);
  await D("document.querySelector('#tools [data-a=clock]').click();1"); await type("會議開始"); await key("Enter"); await type("[]"); await type(" "); await type("訂便當"); await key("Enter"); await type("寄信"); await sleep(1000);
  const s1 = await get(N); check("字和待辦存進去", s1 && /會議開始/.test(s1.text) && /- \[ \] 訂便當\n- \[ \] 寄信/.test(s1.text), s1); check("每一段有時間", s1 && s1.times.length === 3 && s1.times.every((t) => /^\d\d:\d\d$/.test(t)), s1 && s1.times); check("邊欄寫著時間", await D("document.querySelectorAll('.sh.on .sh-m i').length>=1"));
  const y = await D("(()=>{const b=document.querySelectorAll('.sh.on .bk-b');return [b[0].offsetTop,b[1].offsetTop,b[2].offsetTop]})()"); check("一行剛好 30px，和紙上的線對齊", y[1] - y[0] === 30 && y[2] - y[1] === 30, y);

  step = "換張、拖"; await tap(B); check("點一下就換到那一張", (await act()) === B, await act()); check("原來那張換回只給看的，字還在", await D(`!document.querySelector('.sh[data-id="${N}"] [contenteditable=true]')&&/會議開始/.test(document.querySelector('.sh[data-id="${N}"]').textContent)`));
  let p = await spot(C); const from = await pos(`.sh[data-id="${C}"]`), to = { x: 180 + p.x - from.x, y: 200 + p.y - from.y }; mouse("mouseMove", p.x, p.y); mouse("mouseDown", p.x, p.y); for (let i = 1; i <= 16; i++) { mouse("mouseMove", p.x + ((to.x - p.x) * i) / 16, p.y + ((to.y - p.y) * i) / 16, { buttons: 1, modifiers: ["leftButtonDown"] }); await sleep(10); } await sleep(160); mouse("mouseUp", to.x, to.y); await settled(); await sleep(900);
  const c1 = await when(() => get(C), (v) => v && v.x > 0); check("拖過去，位置存起來", c1.x > 0 && Math.abs(c1.x * 1440 - 180) < 90 && Math.abs(c1.y * 860 - 200) < 90, [c1.x, c1.y]); check("放開不會當成「不寫了」", (await act()) === B);
  mouse("mouseMove", 720, 842); mouse("mouseDown", 700, 8); mouse("mouseUp", 700, 8); await settled(); check("點空的地方：不寫了", (await act()) === null || (await D("!!document.elementFromPoint(700,8).closest('.sh')")), await act());

  step = "揉掉"; await tap(B); await D("document.querySelector('#tools [data-a=bin]').click();1"); await until(D, `PR.sheets.store.all.get('${B}').deleted`, "揉掉"); await settled(); check("揉掉的不在桌上了", !(await D(`!!document.querySelector('.sh[data-id="${B}"]')`))); check("伺服器那邊也標成丟掉", !!(await get(B)).deleted);
  await D("document.querySelector('#toast button').click();1"); await until(D, `document.querySelector('.sh[data-id="${B}"]')`, "還原"); await settled(); check("還原：回到桌上", !(await get(B)).deleted);
  step = "抽屜"; await tap(A); await D("document.querySelector('#tools [data-a=plane]').click();1"); await until(D, `PR.sheets.store.all.get('${A}').archived`, "收進抽屜"); await settled(); await D("document.querySelector('#bar [data-b=box]').click();1"); await sleep(300);
  await D("(()=>{const i=document.querySelector('.dk-q input');i.value='檢查用';i.dispatchEvent(new Event('input',{bubbles:true}))})()"); check("抽屜裡打字找得到", await D(`document.querySelectorAll('.dk-c').length===1&&!!document.querySelector('.dk-c[data-id="${A}"]')`)); await D(`document.querySelector('.dk-c[data-id="${A}"]').click();1`); await settled(); check("從抽屜拿回來", !(await get(A)).archived); await D("document.querySelector('#drawer1 [data-x]').click();1");
  check("在沒寫的紙上直接勾待辦", await (async () => { const m = await D(`(()=>{const e=document.querySelector('.sh[data-id="${A}"] .bk-mark.todo');if(!e)return null;const r=e.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;const h=document.elementFromPoint(x,y);return h&&h.closest('.sh[data-id="${A}"]')?{x,y}:0})()`); if (!m) { await D(`document.querySelector('.sh[data-id="${A}"] .bk-mark.todo').click();1`); } else { mouse("mouseDown", m.x, m.y); mouse("mouseUp", m.x, m.y); } await sleep(900); return /- \[x\] 第一件/.test((await get(A)).text); })(), (await get(A)).text);

  step = "換紙、圖"; await tap(C); await D("document.querySelector('#tools [data-a=paper]').click();1"); await sleep(200); await D("document.querySelector('.dk-pop [data-k=foil]').click();document.querySelector('#tools [data-a=size]').click();1"); const c2 = await when(() => get(C), (v) => v && v.style === "foil" && v.size === ""); check("換紙、換大小都存了", c2.style === "foil" && c2.size === "", [c2.style, c2.size]);
  check("貼圖片", await D(`(async()=>{const c=document.createElement('canvas');c.width=60;c.height=40;c.getContext('2d').fillRect(0,0,60,40);const b=await new Promise(r=>c.toBlob(r,'image/png'));const dt=new DataTransfer();dt.items.add(new File([b],'a.png',{type:'image/png'}));const e=document.querySelector('.sh.on .bk-in')||document.querySelector('.sh.on');e.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,cancelable:true,clipboardData:dt}));for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,80));const im=document.querySelector('.sh.on img');if(im&&im.complete&&im.naturalWidth)return true}return false})()`)); await sleep(700); check("圖的網址存成相對的", /!\[[^\]]*\]\(clips\/u-[0-9a-f]+\.png\)/.test((await get(C)).text), (await get(C)).text);

  step = "鍵盤、中途收起來"; await key("Escape"); check("Esc 先關挑紙的面板，桌面還在", (await js("PR.sheets1.isOpen()")) && !(await D("!!document.querySelector('.dk-pop.open')"))); await key("Escape"); await closed(); check("Esc 收起來，主頁回來", (await js("getComputedStyle(document.querySelector('#frames')).pointerEvents")) !== "none");
  await js("PR.sheets1.open();1"); await sleep(140); await js("PR.sheets1.close();1"); await closed(); await js("PR.sheets1.open();1"); await settled(); check("散到一半收起來再打開，桌面是好的", await D("PR.desk.state().n>=4&&!!document.querySelector('.sh.on')"));
  const n0 = (await list()).length; await key("Enter", CMD); await settled(); const E = await act(); await key("Escape"); await closed(); await sleep(400); check("空的一張不會留下來", (await list()).length === n0 && !(await get(E)), [n0, (await list()).length]);
  await key("j", CMD); check("⌘J 打開", await until(js, "PR.sheets1.isOpen()", "打開")); await settled();

  step = "變成筆記"; if ((await act()) !== N) await tap(N); await D("document.querySelector('#tools [data-a=note]').click();1"); await closed(); let nt = null; for (let i = 0; i < 30 && !nt; i++) { nt = (await J("/api/notes")).items.find((x) => x.title === "會議開始"); await sleep(100); } if (nt) notes.push(nt.id);
  const body = nt ? (await J("/api/notes/" + nt.id)).body : ""; check("變成筆記：標題、待辦、時間都在", nt && /- \[ \] \*\*\d\d:\d\d\*\* 訂便當/.test(body), nt ? body : { act: await act(), want: N, toast: await D("(document.querySelector('#toast')||{}).textContent"), state: await D("PR.desk.state().mode") }); check("筆記開成分頁", await until(js, `[...document.querySelectorAll('iframe')].some(f=>f.src.includes('/note/${nt && nt.id}'))`, "筆記的分頁", 5000)); check("那張紙收進抽屜", !!(await get(N)).archived);

  step = "沒存到就關掉"; await js("PR.sheets1.open();1"); await settled(); await D("PR.desk.fresh();1"); await settled(); const R = await act(); mine.add(R); await D("window.__api=PR.api;PR.api=()=>Promise.reject(new Error('斷線'));1"); await type("斷線的時候寫的"); await sleep(500); check("這時候還沒存進去", !(await get(R))); await D("window.fetch=()=>Promise.reject(new Error('x'));1");
  await wc.loadURL(base + "/").catch(() => {}); await until(js, "window.PR&&PR.sheets1&&PR.token!==undefined", "重開"); await sleep(400); await js("PR.sheets1.open();1"); await until(D, "window.PR&&PR.desk&&PR.desk.state().on", "打開"); await settled(); await sleep(900); check("重開之後放回來，也存進去了", /斷線的時候寫的/.test(((await get(R)) || {}).text || ""), [await text(R), await get(R)]);
  step = "兩邊同時改"; await J("/api/sheets", { sheet: Object.assign(await get(R), { text: "另一台寫的" }) }); await type("，這台接著寫"); await sleep(1500); const all = await list(), other = all.find((s) => s.text === "另一台寫的"); if (other) mine.add(other.id); check("兩份都留著", !!other && /斷線的時候寫的，這台接著寫/.test((await get(R)).text), all.filter((s) => !had.has(s.id)).map((s) => s.text.slice(0, 30)));
  step = "別處改了正在寫的那張"; const cur = await get(R); await J("/api/sheets", { sheet: Object.assign({}, cur, { text: "第三個地方改的" }), base: cur.updated }); await D("PR.sheets.store.load()"); await sleep(500); check("游標還在裡面也換上新的", /第三個地方改的/.test(await text(R)), await text(R));
  await type("，再加一句"); const last = await when(() => get(R), (v) => v && /再加一句/.test(v.text)); check("接著打字：接在新的後面，沒有拿舊的蓋掉", /第三個地方改的，再加一句/.test(last.text) && !/斷線/.test(last.text), last.text);
  await js("PR.sheets1.close();1"); await closed();
  check("沒有錯誤", !errors.filter((e) => !/斷線/.test(e)).length, errors.slice(0, 4));
  await quit(bad ? 1 : 0, `== ${okN} ok, ${bad} fail`);
});
