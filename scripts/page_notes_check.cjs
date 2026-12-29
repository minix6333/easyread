// 開發用：頁面筆記整條路照讀者的用法走一遍（真的滑鼠、真的打字）——
//   選字 → 工具列 → 寫一則（打的字當下就看得到）→ 收成頁邊的標籤 → ⌘Z／⌘⇧Z → 拖到左邊、拖到頁面上釘住、收回來 →
//   空白處「＋」不選字也能寫 → 選字問 AI、回答留在同一張卡片 → 三種顯示（標籤、卡片、圓點）→ 文章優先的卡片對著它說的那一段。
//   每一步也看擺得對不對：標籤不蓋到頁面、連線在對的那一邊、卡片不被「問 AI」蓋住、提問卡片的標題靠左對齊。
//   node_modules/.bin/electron scripts/page_notes_check.cjs [--base http://localhost:8765] [--theme light] <PDF 或投影片 id> [<有譯文、有筆記的論文 id>]
// 寫的筆記跑完都刪掉、顯示方式改回去；開發的伺服器接了 AI（或假的 AI）才測提問那幾項。約 40 秒。結束碼 0＝全過。
const { app, BrowserWindow } = require("electron");
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765"), theme = opt("--theme", "");
const [doc, paper] = argv.filter((a, i) => !a.startsWith("--") && !["--base", "--theme"].includes(argv[i - 1]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!doc) { console.log("要給一份 PDF 或投影片的 id"); process.exit(2); }
let step = "start", bad = 0, cleanup = null;
const check = (name, pass, detail) => { if (!pass) bad++; console.log((pass ? "ok    " : "FAIL  ") + name + (pass ? "" : "  → " + JSON.stringify(detail === undefined ? null : detail).slice(0, 500))); };
const quit = async (code, m) => { if (m) console.log(m); const f = cleanup; cleanup = null; if (f) await Promise.race([f().catch(() => {}), sleep(3000)]); app.exit(code); };
process.on("unhandledRejection", (e) => quit(2, "FAILED at [" + step + "] " + String((e && e.stack) || e).slice(0, 500)));
setTimeout(() => quit(3, "TIMEOUT at [" + step + "]"), 110000);
app.commandLine.appendSwitch("force-device-scale-factor", "1");

app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1470, height: 857, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false, partition: "page-notes-" + Date.now() } });
  const wc = win.webContents, errors = [];
  wc.on("console-message", (e) => { const m = e.message || ""; if ((e.level === "error" || e.level === 3) && !/presence|WebSocket|ResizeObserver loop/.test(m) && !/sandbox_bundle/.test(String(e.sourceId || ""))) errors.push(m.slice(0, 200) + " @ " + String(e.sourceId || "").split("/").slice(-2).join("/") + ":" + e.lineNumber); });
  const js = (code) => wc.executeJavaScript(code);
  const until = async (code, what, ms) => { for (let t = Date.now(); Date.now() - t < (ms || 15000); await sleep(60)) if (await js("!!(" + code + ")").catch(() => false)) return; throw new Error("等不到：" + (what || code)); };
  const mouse = (type, x, y, o) => wc.sendInputEvent(Object.assign({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 }, o || {}));
  const click = async (x, y) => { mouse("mouseMove", x, y); await sleep(20); mouse("mouseDown", x, y); await sleep(40); mouse("mouseUp", x, y); await sleep(140); };
  const drag = async (x0, y0, x1, y1) => { mouse("mouseMove", x0, y0); mouse("mouseDown", x0, y0); for (let i = 1; i <= 16; i++) { mouse("mouseMove", x0 + (x1 - x0) * i / 16, y0 + (y1 - y0) * i / 16, { modifiers: ["leftButtonDown"] }); await sleep(15); } mouse("mouseUp", x1, y1); await sleep(450); };
  const key = async (k, mods) => { wc.sendInputEvent({ type: "keyDown", keyCode: k, modifiers: mods || [] }); wc.sendInputEvent({ type: "keyUp", keyCode: k, modifiers: mods || [] }); await sleep(90); };
  const type = async (t) => { for (const ch of t) { await wc.insertText(ch); await sleep(8); } await sleep(160); };
  const at = (sel, fx, fy) => js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return {x:r.left+r.width*${fx == null ? 0.5 : fx},y:r.top+r.height*${fy == null ? 0.5 : fy},w:r.width,h:r.height,l:r.left,t:r.top,r:r.right,b:r.bottom}})()`);
  const press = async (sel) => { const p = await at(sel); if (!p) throw new Error("沒有 " + sel); await click(p.x, p.y); };
  const notes = () => js("PR.myNotes().map(n=>({id:n.id,body:n.body||'',page:n.page,ui:n.ui||{},kind:n.kind,at:n.at||null}))");
  const open = async (id) => { await wc.loadURL(base + "/read/" + id).catch(() => {}); await until("window.PR&&PR.state&&PR.state.paper&&PR.renderFlags&&PR.myNotes", "文件"); await sleep(1200); };

  await wc.loadURL(base + "/library").catch(() => {});
  await js("localStorage.setItem('easyread-seen-tip','1');1");
  wc.debugger.attach("1.3"); await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });  // 視窗沒有顯示也當作有焦點，游標才會真的在編輯器裡
  await open(doc);
  const was = await js("({layout:PR.prefs.layout,view:PR.noteView(),theme:PR.prefs.theme})"), start = (await notes()).map((n) => n.id);
  cleanup = async () => { await js(`PR.closeSticky&&PR.closeSticky({discard:true});PR.myNotes().filter(n=>!${JSON.stringify(start)}.includes(n.id)).forEach(n=>PR.commit({op:'note_del',id:n.id}));PR.setNoteView(${JSON.stringify(was.view)});${theme ? `PR.setTheme(${JSON.stringify(was.theme)});` : ""}PR.setLayout(${JSON.stringify(was.layout)});1`); await sleep(900); };
  if (theme) { await js(`PR.setTheme(${JSON.stringify(theme)});1`); await sleep(700); }
  await js("PR.setLayout('pdf');PR.setNoteView('flags');1"); await sleep(900);
  // 找一頁沒有筆記、中間有一行字可以選的
  const spot = await js(`(async()=>{const used=new Set(PR.myNotes().map(n=>n.page));for(let p=2;p<=Math.min(PR.pageNodes().length,90);p++){if(used.has(p))continue;const {lines}=await PR.pageLines(p);const l=lines.find(l=>l.t.length>22&&l.t.length<90&&l.y0>.3&&l.y1<.72&&l.x1-l.x0>.2);if(l)return {p,x0:l.x0,x1:l.x1,y:(l.y0+l.y1)/2,t:l.t}}return null})()`);
  if (!spot) throw new Error("找不到可以選字的一頁");
  const PG = `.pv-page[data-n="${spot.p}"]`;
  await js(`PR.openPage(${spot.p},null,{instant:true});1`); await until(`PR.hasTextLayer(${spot.p})`, "文字層"); await sleep(500);
  const mid = await at(PG); if (mid.t + mid.h * spot.y > 640) { await js(`document.querySelector('.pv-scroll').scrollTop+=${Math.round(mid.t + mid.h * spot.y - 420)};1`); await sleep(400); }
  const select = async () => { const p = await at(PG, 0, 0); await drag(p.x + p.w * (spot.x0 + 0.002), p.y + p.h * spot.y, p.x + p.w * (spot.x1 - 0.004), p.y + p.h * spot.y); };

  step = "選字";
  await select();
  const bar = await at("#selbar.open"), tips = await js("[...document.querySelectorAll('#selbar button')].every(b=>b.title||b.ariaLabel||b.dataset.tip)");
  check("選字：工具列出現、整條在畫面裡、每顆都有說明", bar && bar.l >= 0 && bar.r <= 1470 && tips, bar);
  step = "寫";
  await press("#selbar [data-s=note]"); await sleep(350); await type("檢查用的筆記，**重點**在這");
  const seen = await js("(document.querySelector('.pv-sticky .bk-list')||{}).innerText||''");
  check("打的字當下就看得到（粗體也排好）", /檢查用的筆記/.test(seen) && !seen.includes("*"), seen);
  const row = await js("[...document.querySelectorAll('.pv-sticky .kinds .dots button')].map(b=>b.getBoundingClientRect().left)");
  check("八個顏色分得開", row.length === 8 && row.every((v, i) => !i || v - row[i - 1] >= 18), row);
  await key("Escape"); await sleep(450);
  const n = (await notes()).find((x) => /檢查用的筆記/.test(x.body)), F = `.fl[data-note="${n && n.id}"]`, pg = await at(PG), f0 = await at(F);
  check("Esc 收成頁邊的標籤：看得到字、整片在頁面外面", f0 && f0.l >= pg.r - 2 && f0.r <= 1470 && /重點/.test(await js(`document.querySelector('${F}').innerText`)), { f0, pg });
  await key("z", ["meta"]); await sleep(400); const gone = !(await at(F)); await key("z", ["meta", "shift"]); await sleep(400);
  check("⌘Z 收回、⌘⇧Z 回來", gone && !!(await at(F)), { gone });

  step = "左邊";
  const f1 = await at(F, 0.4); await drag(f1.x, f1.y, pg.l - 60, f1.y - 12);
  const l1 = await at(".pv-flags.l " + F), ui1 = (await notes()).find((x) => x.id === n.id).ui;
  check("拖到左邊的空白：換邊，整片在頁面外面", l1 && ui1.side === "l" && l1.r <= pg.l + 2 && l1.l >= 0, { l1, ui1 });
  mouse("mouseMove", 700, 40); await sleep(250); mouse("mouseMove", l1.x + 4, l1.y); await sleep(40); mouse("mouseMove", l1.x, l1.y); await sleep(480);
  const w = await js(`(()=>{const p=document.querySelector('${PG}').getBoundingClientRect(),w=document.querySelector('.fl-wire path'),f=document.querySelector('.fl.peek'),x=f&&f.querySelector('.fl-x').getBoundingClientRect(),b=f&&f.querySelector('.fl-b').getBoundingClientRect();if(!w||!f)return null;const r=w.getBoundingClientRect();return {n:document.querySelectorAll('.fl-wire').length,to:Math.round(r.right-p.left),from:Math.round(r.left-p.left),over:Math.round(f.getBoundingClientRect().right-p.left),cover:x.bottom>b.top+4&&x.left<b.right&&x.right>b.left}})()`);
  check("滑過：連線從左邊接過去；短的筆記不蓋到頁面，按鈕不蓋到字", w && w.n === 1 && w.from <= 2 && w.over <= 2 && !w.cover, w);
  step = "釘";
  const l2 = await at(F, 0.4); await drag(l2.x, l2.y, pg.l + pg.w * 0.55, l2.y + 40);
  check("拖到頁面上：釘成一張便利貼", !!(await at(`.pc[data-note="${n.id}"]`)) && (await notes()).find((x) => x.id === n.id).ui.pin === true);
  await js(`document.querySelector('.pc[data-note="${n.id}"] [data-fl="unpin"]').click();1`); await sleep(400);
  check("「收成標籤」回到頁邊", !!(await at(F)) && !(await at(`.pc[data-note="${n.id}"]`)));

  step = "＋";
  const p2 = await at(PG), gy = Math.min(700, Math.max(120, p2.t + p2.h * 0.2)); mouse("mouseMove", p2.r + 44, gy - 8); await sleep(60); mouse("mouseMove", p2.r + 44, gy); await sleep(260);
  const plus = await at(".fl-add.on"); check("頁緣外面冒出「＋」", !!plus);
  if (plus) { await click(plus.x, plus.y); await sleep(350); await type("不選字也能寫"); await key("Escape"); await sleep(450); const m = (await notes()).find((x) => x.body === "不選字也能寫"); check("不用選字就能寫一則，存在那個高度", m && m.page === spot.p && Math.abs(m.at[1] - (gy - p2.t) / p2.h) < 0.05, m); }

  step = "問 AI";
  if (await js("!!(PR.canChat&&PR.canChat()&&PR.feature('chat'))")) {
    await select(); await press("#selbar [data-s=question]"); await sleep(400); await type("這句在說什麼？");
    const al = await js("['.hd','.quote','textarea'].map(s=>{const e=document.querySelector('.pv-sticky .card '+s);return e?Math.round(e.getBoundingClientRect().left):null}).filter(v=>v!=null)");
    check("提問卡片：標題、原文、輸入框靠左對齊", al.length >= 2 && al.every((v) => Math.abs(v - al[0]) <= 2), al);
    await key("Return"); await sleep(250);
    check("等回答時只有一個在轉的東西", await js("[...document.querySelectorAll('.pv-sticky .orb.busy, .pv-sticky .spin')].filter(e=>e.offsetWidth).length") <= 1);
    await until("document.querySelector('.pv-sticky .reply:not(.live)')&&!document.querySelector('.pv-sticky .orb.busy')", "回答", 30000); await sleep(450);
    const q = (await notes()).find((x) => x.kind === "question" && /這句在說什麼/.test(x.body));
    const c = await js("(()=>{const b=document.querySelector('.pv-sticky').getBoundingClientRect(),f=document.querySelector('.pv-ai'),r=f.getBoundingClientRect(),t=document.querySelector('#noterail').getBoundingClientRect();return {over:b.right>r.left&&b.bottom>r.top,away:f.classList.contains('away'),rail:t.width?Math.round(t.left-b.right):0,b:Math.round(b.bottom)}})()");
    check("回答留在同一張卡片；卡片沒被「問 AI」蓋住、沒蓋到總覽尺", q && await js(`PR.repliesTo('${q.id}').length`) === 1 && (!c.over || c.away) && c.rail >= 0 && c.b <= 857, c);
    await key("Escape"); await sleep(400); check("收起來也是一片標籤", !!(await at(`.fl[data-note="${q && q.id}"]`)));
  } else console.log("skip  沒有接 AI：不測提問");

  step = "三種顯示";
  await js("PR.setNoteView('cards');1"); await sleep(900);
  const cards = await js("({c:document.querySelectorAll('#pageview .card').length,f:document.querySelectorAll('.pv-flags .fl').length,over:(()=>{const s=document.querySelector('.pv-scroll');return s.scrollWidth-s.clientWidth})()})"); check("卡片：旁邊讓出一欄、沒有標籤、不會左右捲", cards.c > 0 && !cards.f && cards.over <= 1, cards);
  await js("PR.setNoteView('dots');1"); await sleep(800); const dots = await js("({d:document.querySelectorAll('.pv-badge').length,f:document.querySelectorAll('.pv-flags .fl').length})"); check("圓點：只留小圓點", dots.d > 0 && !dots.f, dots);
  await js("PR.setNoteView('flags');1"); await sleep(600);
  await cleanup(); cleanup = null; check("寫的都收乾淨", (await notes()).length === start.length);

  if (paper) {
    step = "文章優先";
    await open(paper);
    const w2 = await js("({layout:PR.prefs.layout,view:PR.noteView()})"); cleanup = () => js(`PR.setNoteView('${w2.view}');PR.setLayout('${w2.layout}');1`).then(() => sleep(900));
    await js("PR.setLayout('article');1"); await sleep(1300);
    // 還沒捲到的段落瀏覽器先不排版，位置只是估的：所以要像讀者那樣捲到那一則，再看它有沒有對準自己畫的那一句
    const near = async (sel) => {
      const ids = await js(`[...document.querySelectorAll('${sel}[data-note]')].map(e=>e.dataset.note)`), out = [];
      for (const id of ids) {
        await js(`(()=>{const n=PR.state.reader.notes['${id}'];document.getElementById('b-'+(document.querySelector('${sel}[data-note="${id}"]').dataset.anchor||n.anchor)).scrollIntoView({block:'center'});return 1})()`); await sleep(420);
        out.push(await js(`(()=>{const e=document.querySelector('${sel}[data-note="${id}"]'),b=document.getElementById('b-'+(e.dataset.anchor||PR.state.reader.notes['${id}'].anchor)),m=[...b.querySelectorAll('mark[data-note="${id}"], [data-mirror="${id}"]')].find(x=>x.getClientRects().length),r=e.getBoundingClientRect(),list=[...document.querySelectorAll('${sel}')].filter(x=>x!==e).map(x=>x.getBoundingClientRect()),up=Math.max(-1e6,...list.filter(x=>x.top<r.top).map(x=>x.bottom));return {d:Math.round(r.top-(m||b).getBoundingClientRect().top),gap:Math.round(r.top-up)}})()`));
      }
      return out;
    };
    // 擠在一起的會往下讓，所以不是每張都剛好對齊；但一定不重疊，而且離自己那一段遠的，一定是緊貼在上一張底下
    const good = (l, pad) => l.length > 0 && l.every((f) => f.d >= -pad && f.gap >= 3 && (f.d <= 40 || f.gap <= 20));
    await js("PR.setNoteView('cards');1"); await sleep(1300);
    const cards2 = await near("#margin .card"); check("文章旁邊的卡片：捲到哪一則都對著它說的那一句、彼此不重疊", good(cards2, 8), cards2);
    const loose = await js("document.querySelectorAll('#margin .card.check:not(.fold)').length"); check("AI 的核對提示收成一行，不把讀者的筆記擠走", !loose && cards2.every((f) => f.d < 240 || f.gap <= 20), { loose, cards2 });
    await js("PR.setNoteView('flags');1"); await sleep(900);
    const flags2 = await near(".art-flags .fl"); check("文章旁邊的標籤也是", good(flags2, 8), flags2);
    const af = await js("(()=>{const r=document.querySelector('#paper').getBoundingClientRect().right;return [...document.querySelectorAll('.art-flags .fl')].map(e=>Math.round(e.getBoundingClientRect().left-r))})()"); check("標籤貼在紙的右緣", af.length > 0 && af.every((v) => Math.abs(v) <= 10), af);
    await cleanup(); cleanup = null;
  }
  check("主控台沒有錯誤", !errors.length, Array.from(new Set(errors)).slice(0, 5));
  console.log(bad ? "== " + bad + " 項沒過" : "== 全過");
  app.exit(bad ? 1 : 0);
});
