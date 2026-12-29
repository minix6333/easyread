// 開發用：在頁面上畫，整條路照讀者的用法走一遍（真的滑鼠、真的打字）——
//   筆 → 畫圈停住變正 → 螢光筆、箭頭、編號、星星 → ⌘Z／⌘⇧Z → 橡皮擦 → 選起來拖走 → 寫一句話（變成頁邊的標籤）→ 按住 D 畫一下。
//   最重要的是「畫絕對不能不見」：按了寫一句話又沒寫、按 Esc、把寫過的字清掉、從筆記欄點開再離開，畫都要在；
//   整張擦掉但寫過字的，字要留下來；沒寫字的手繪要存成「畫線」那一種（舊版會把沒有字的筆記刪掉，畫線不會）。
//   node_modules/.bin/electron scripts/ink_check.cjs [--base http://localhost:8765] [--page 3] <PDF 或投影片 id>
// 只刪自己畫的，原本的筆記不動。約 35 秒。結束碼 0＝全過。
const { app, BrowserWindow, ipcMain } = require("electron");
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765"), P = +opt("--page", "3"), doc = argv.find((a, i) => !a.startsWith("--") && !["--base", "--page"].includes(argv[i - 1]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!doc) { console.log("要給一份 PDF 或投影片的 id"); process.exit(2); }
let step = "start", bad = 0, cleanup = null;
const check = (name, pass, detail) => { if (!pass) bad++; console.log((pass ? "ok    " : "FAIL  ") + name + (pass ? "" : "  → " + JSON.stringify(detail === undefined ? null : detail).slice(0, 600))); };
const quit = async (code, m) => { if (m) console.log(m); const f = cleanup; cleanup = null; if (f) await Promise.race([f().catch(() => {}), sleep(3000)]); app.exit(code); };
process.on("unhandledRejection", (e) => quit(2, "FAILED at [" + step + "] " + String((e && e.stack) || e).slice(0, 500)));
setTimeout(() => quit(3, "TIMEOUT at [" + step + "]"), 80000);
app.commandLine.appendSwitch("force-device-scale-factor", "1");

app.whenReady().then(async () => {
  ipcMain.handle("easyread:theme", () => true);
  const win = new BrowserWindow({ width: 1470, height: 857, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false, partition: "ink-" + Date.now() } });
  const wc = win.webContents, errors = [];
  wc.on("console-message", (e) => { const m = e.message || ""; if ((e.level === "error" || e.level === 3) && !/presence|WebSocket|ResizeObserver loop/.test(m) && !/sandbox_bundle/.test(String(e.sourceId || ""))) errors.push("[" + step + "] " + m.slice(0, 200)); });
  const js = (code) => wc.executeJavaScript(code);
  const until = async (code, what) => { for (let t = Date.now(); Date.now() - t < 15000; await sleep(60)) if (await js("!!(" + code + ")").catch(() => false)) return; throw new Error("等不到：" + (what || code)); };
  const mouse = (type, x, y, o) => wc.sendInputEvent(Object.assign({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 }, o || {}));
  const click = async (x, y) => { mouse("mouseMove", x, y); await sleep(20); mouse("mouseDown", x, y); await sleep(40); mouse("mouseUp", x, y); await sleep(140); };
  const key = async (k, mods) => { wc.sendInputEvent({ type: "keyDown", keyCode: k, modifiers: mods || [] }); wc.sendInputEvent({ type: "keyUp", keyCode: k, modifiers: mods || [] }); await sleep(90); };
  const type = async (t) => { for (const ch of t) { await wc.insertText(ch); await sleep(8); } await sleep(160); };
  const at = (sel) => js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,w:r.width,h:r.height,l:r.left,t:r.top}})()`);
  const press = async (sel) => { const p = await at(sel); if (!p) throw new Error("沒有 " + sel); await click(p.x, p.y); };

  await wc.loadURL(base + "/library").catch(() => {}); await js("localStorage.setItem('easyread-seen-tip','1');1");
  wc.debugger.attach("1.3"); await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
  await wc.loadURL(base + "/read/" + doc).catch(() => {}); await until("window.PR&&PR.pageNodes&&PR.pageNodes().length&&PR.renderInk&&PR.myNotes", "文件"); await sleep(1800);  // 它會先回到上次讀的地方，等它停下來再翻頁
  for (let i = 0; i < 8; i++) { await js(`PR.openPage(${P},null,{instant:true});1`); await sleep(500); if ((await js("PR.pdfPage()")) === P) break; }
  await js("PR.noteView()!=='flags'&&PR.setNoteView('flags');1"); await sleep(700);  // 看法可能停在卡片
  const had = new Set(await js("PR.myNotes().map(n=>n.id)"));
  const mine = async () => (await js("PR.myNotes().map(n=>({id:n.id,page:n.page,kind:n.kind,body:n.body||'',ink:PR.isInk(n),k:(n.ink||[]).map(s=>s.t+(s.k?':'+s.k:'')),box:(n.ui||{}).box||null}))")).filter((n) => !had.has(n.id));
  const inks = async () => (await mine()).filter((n) => n.ink), strokes = async () => (await inks()).flatMap((n) => n.k), one = async (id) => (await mine()).find((n) => n.id === id);
  cleanup = async () => { for (const n of await mine()) await js(`PR.commit({op:'note_del',id:${JSON.stringify(n.id)}});1`); await sleep(900); };

  // 只在看得到的那一塊畫：直的論文一頁比視窗高，底下還有工具列
  const r = await at(`.pv-page[data-n="${P}"]`), top = Math.max(r.t, 70), h = Math.min(r.t + r.h, 700) - top;
  const X = (v) => r.l + r.w * v, Y = (v) => top + h * v, nx = (v) => (X(v) - r.l) / r.w;
  const path = async (pts, hold) => {
    mouse("mouseMove", X(pts[0][0]), Y(pts[0][1])); await sleep(20); mouse("mouseDown", X(pts[0][0]), Y(pts[0][1]));
    for (const [x, y] of pts.slice(1)) { mouse("mouseMove", X(x), Y(y), { modifiers: ["leftButtonDown"] }); await sleep(7); }
    if (hold) await sleep(620);
    const z = pts[pts.length - 1]; mouse("mouseUp", X(z[0]), Y(z[1])); await sleep(240);
  };
  const line = (x0, y0, x1, y1, n) => Array.from({ length: (n || 20) + 1 }, (_, i) => [x0 + (x1 - x0) * i / (n || 20), y0 + (y1 - y0) * i / (n || 20)]);
  const away = async () => { await click(X(0.94), Y(0.97)); await sleep(700); };

  step = "draw";
  await press('[data-fab="ink"]'); await sleep(420); check("按膠囊的筆：工具列長出來", await js("!!document.querySelector('.ink-bar.open')&&PR.inkMode()"));
  await path(line(0.1, 0.9, 0.34, 0.86, 34)); let n = await inks(); check("畫一筆：存成一張手繪", n.length === 1 && n[0].k[0] === "pen" && n[0].page === P, n);
  check("沒寫字的手繪存成「畫線」那一種（舊版才不會把它當空筆記刪掉）", n.length === 1 && n[0].kind === "highlight" && !n[0].body, n);
  await path(Array.from({ length: 45 }, (_, i) => [0.25 + 0.09 * Math.cos(i / 44 * 6.2), 0.3 + 0.12 * Math.sin(i / 44 * 6.2)]), true); n = await inks(); check("畫圈停住：變成正的", n.some((x) => x.k.includes("oval") || x.k.includes("circle")), n);
  await key("m"); await path(line(0.42, 0.52, 0.6, 0.52, 14)); await key("s"); await key("s"); await sleep(420); await press('[data-shape="arrow"]'); await path(line(0.78, 0.8, 0.62, 0.6, 12));
  await key("t"); await key("t"); await sleep(420); await press('[data-stamp="num"]'); await click(X(0.8), Y(0.2)); await click(X(0.8), Y(0.36)); await key("t"); await sleep(420); await press('[data-stamp="star"]'); await click(X(0.88), Y(0.2)); await sleep(500);
  const all = await strokes(); check("螢光筆、箭頭、編號 1 2、星星", ["mark", "arrow", "stamp:num:1", "stamp:num:2", "stamp:star"].every((k) => all.includes(k)), all);
  await key("z", ["meta"]); await sleep(300); const c1 = (await strokes()).length; await key("z", ["meta", "shift"]); await sleep(300); check("⌘Z 收回一筆、⌘⇧Z 回來", c1 === all.length - 1 && (await strokes()).length === all.length, [all.length, c1, (await strokes()).length]);
  await key("e"); await path(line(0.8, 0.31, 0.8, 0.4, 6)); const left = await strokes(); check("橡皮擦：只擦掉碰到的編號 2", !left.includes("stamp:num:2") && left.includes("stamp:num:1"), left);
  await key("Escape"); await sleep(350); check("Esc 收起工具列", await js("!PR.inkMode()&&!document.querySelector('.ink-bar.open')"));

  step = "select";
  const oval = (await inks()).find((x) => x.k.includes("oval") || x.k.includes("circle")), id = oval.id;
  const edge = async () => { const o = await one(id), q = await js(`(()=>{const p=document.querySelector('.pv-ink g[data-note="${id}"]').getBoundingClientRect();return {x:p.left+p.width/2,y:p.top+2}})()`); return Object.assign(q, { box: o.box }); };
  let e = await edge(); await click(e.x, e.y); await sleep(300); check("點一下：整張選起來、有動作列", await js("!!document.querySelector('.ink-pop')"));
  mouse("mouseMove", e.x, e.y); mouse("mouseDown", e.x, e.y); for (let i = 1; i <= 10; i++) { mouse("mouseMove", e.x + 6 * i, e.y + 3 * i, { modifiers: ["leftButtonDown"] }); await sleep(12); } mouse("mouseUp", e.x + 60, e.y + 30); await sleep(400);
  const moved = await one(id); check("拖著走", Math.abs((moved.box[0] - e.box[0]) * r.w - 60) < 5 && Math.abs((moved.box[1] - e.box[1]) * r.h - 30) < 5, [e.box, moved.box]);

  step = "write nothing";
  const note = async () => { await js("document.querySelector('.ink-pop')||0"); if (!(await at('.ink-pop [data-ip="note"]'))) { e = await edge(); await click(e.x, e.y); await sleep(350); } await press('.ink-pop [data-ip="note"]'); await sleep(600); };
  const there = async () => { const o = await one(id); return !!o && o.ink && (await js(`!!document.querySelector('.pv-ink g[data-note="${id}"]')`)); };
  await note(); await away(); check("寫一句話、什麼都沒寫就點別的地方：畫還在", await there(), await mine());
  await note(); await key("Escape"); await sleep(700); check("寫一句話、按 Esc 離開：畫還在", await there(), await mine());
  await note(); await type("這一欄最重要"); await away(); let o = await one(id); check("寫了字：變成頁邊的標籤，圖還在", (await there()) && o.body === "這一欄最重要" && o.kind === "note" && (await js(`!!document.querySelector('.fl[data-note="${id}"]')`)), o);
  await press(`.fl[data-note="${id}"]`); await sleep(700); await key("a", ["meta"]); await key("Backspace"); await sleep(300); await away(); o = await one(id);
  if (o && o.body) { await js(`PR.openSticky('${id}',{edit:true});1`); await sleep(600); await js("document.activeElement.focus();document.execCommand('selectAll');document.execCommand('delete');1"); await sleep(300); await away(); o = await one(id); }  // 標籤點一下是看、不是寫的那種：開到寫的狀態再清
  check("把字清掉：只有字不見，畫還在", (await there()) && !o.body && o.kind === "highlight", o || await mine());

  step = "panel";
  await js("PR.toggleNotesPanel(true);1"); await sleep(1300); const card = `#notespanel .card[data-note="${id}"]`; check("筆記欄：手繪有縮圖", await js(`!!document.querySelector('${card} .ink-thumb svg')`));
  const gap = await js(`(()=>{const c=document.querySelector('${card}'),t=c&&c.querySelector('.clip');return t?Math.round(t.getBoundingClientRect().top-c.getBoundingClientRect().top):-1})()`); check("縮圖貼著卡片上緣（上面沒有空一條）", gap >= 0 && gap <= 18, gap);
  await press(card); await sleep(800); await click(X(0.5) > 700 ? 300 : X(0.5), Y(0.97)); await sleep(900); check("從筆記欄點開再離開：畫還在", await there(), await mine());
  const md = await js("PR.notesMarkdown({note:true,highlight:true,quote:true},[])"); check("匯出：手繪寫成「手繪」，不是一行空白的筆記", /\*\*(手繪|Drawing)\*\*/.test(md) && !/\*\*(我的筆記|My note)\*\*\s*$/m.test(md), (md.match(/^- .*$/gm) || []).slice(-6));
  await js("PR.openSide?PR.openSide(null):PR.toggleNotesPanel(false);1"); await sleep(900); for (let i = 0; i < 4; i++) { await js(`PR.openPage(${P},null,{instant:true});1`); await sleep(350); }

  step = "select text beside a line";
  const word = await js(`(()=>{const pg=document.querySelector('.pv-page[data-n="${P}"]').getBoundingClientRect();for(const e of document.querySelectorAll('.pv-page[data-n="${P}"] .pv-text span')){const r=e.getBoundingClientRect();if(r.width>90&&r.height>8&&r.top>${Math.round(top)}+10&&r.bottom<690&&(e.textContent||'').trim().length>8)return {x:r.left,y:r.top,w:r.width,h:r.height,l:pg.left,W:pg.width}}return null})()`);
  if (word) {
    const y = word.y + word.h + 3; await press('[data-fab="ink"]'); await sleep(420); await key("p");
    mouse("mouseMove", word.x, y); mouse("mouseDown", word.x, y); for (let i = 1; i <= 20; i++) { mouse("mouseMove", word.x + word.w * i / 20, y, { modifiers: ["leftButtonDown"] }); await sleep(8); } mouse("mouseUp", word.x + word.w, y); await sleep(300); await key("Escape"); await sleep(400);
    const u = (await inks()).pop(), by = word.y + word.h * 0.6; mouse("mouseMove", word.x + 4, by); mouse("mouseDown", word.x + 4, by); for (let i = 1; i <= 16; i++) { mouse("mouseMove", word.x + 4 + (word.w - 10) * i / 16, by, { modifiers: ["leftButtonDown"] }); await sleep(12); } mouse("mouseUp", word.x + word.w - 6, by); await sleep(500);
    const got = await js("String(getSelection())"), u2 = await one(u.id); check("線旁邊的字照樣選得起來，不會變成拖那條線", got.trim().length > 3 && JSON.stringify(u.box) === JSON.stringify(u2.box), [got, u.box, u2.box]);
    await js("getSelection().removeAllRanges();1"); await click(X(0.94), Y(0.97)); await sleep(400);
    await click(word.x + word.w * 0.5, y + 6); await sleep(400); check("點在線旁邊 6 px：也選得起來", await js("!!document.querySelector('.ink-pop')")); await click(X(0.94), Y(0.97)); await sleep(350);
  } else console.log("skip  這一頁沒有可以選的字（圖片頁）");

  step = "erase all";
  await js(`(()=>{const n=PR.myNotes().find(x=>x.id==='${id}');PR.saveNote(Object.assign({},n,{body:'擦掉也要留著的字',kind:'note',ink:n.ink.filter(s=>s.t==='oval'||s.t==='circle').slice(0,1)}));PR.renderInk();PR.renderFlags();return 1})()`); await sleep(500);
  const g = await js(`(()=>{const p=document.querySelector('.pv-ink g[data-note="${id}"]').getBoundingClientRect();return {x:p.left,y:p.top,w:p.width,h:p.height}})()`), raw = async (pts) => { mouse("mouseMove", pts[0][0], pts[0][1]); mouse("mouseDown", pts[0][0], pts[0][1]); for (const [x, y] of pts.slice(1)) { mouse("mouseMove", x, y, { modifiers: ["leftButtonDown"] }); await sleep(12); } const z = pts[pts.length - 1]; mouse("mouseUp", z[0], z[1]); await sleep(500); };
  await press('[data-fab="ink"]'); await sleep(420); await key("e"); await raw(Array.from({ length: 9 }, (_, i) => [g.x - 12 + i * 5, g.y + g.h / 2])); o = await one(id);
  check("整張擦掉、但寫過字：字留下來變成一般的標籤", !!o && !o.ink && o.body === "擦掉也要留著的字" && (await js(`!!document.querySelector('.fl[data-note="${id}"]')&&!document.querySelector('.pv-ink g[data-note="${id}"]')`)), o || await mine());
  await key("z", ["meta"]); await sleep(500); check("⌘Z：擦掉的畫回來", await there(), await one(id)); await key("Escape"); await sleep(300);

  step = "hold D";
  const before = (await strokes()).length; mouse("mouseMove", X(0.5), Y(0.92)); wc.sendInputEvent({ type: "keyDown", keyCode: "d" }); await sleep(140); await path(line(0.5, 0.92, 0.64, 0.92, 12)); wc.sendInputEvent({ type: "keyUp", keyCode: "d" }); await sleep(400);
  check("按住 D 畫一下，放開就回到閱讀", (await strokes()).length >= before && (await js("!PR.inkMode()")), [before, (await strokes()).length]);
  check("整個過程主控台沒有錯誤", !errors.length, errors); void nx;
  await quit(bad ? 1 : 0);
});
