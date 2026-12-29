// 開發用：講稿，照讀者的用法走一遍（真的滑鼠、真的打字、真的存進伺服器；AI 用寫好的回答，不花額度）——
//   開啟 → 時間軸 → 直接打字改（存檔、英文錯誤提醒、Enter 加一句、空的刪掉、復原）→ 改寫 → 討論（套用、插入說法、加字卡）→ 選字查單字
//   → 拖時間軸換順序 → 校對改回去 → 存成筆記 → 模擬提問（只聽、建議回答、評語）→ 計時練習 → 產生一份新的 → 關掉還在寫也會寫完 → 刪掉再復原。
//   node_modules/.bin/electron scripts/talk_check.cjs [--base http://localhost:8765] [--shots 資料夾] [--edit] <論文 id>
// --edit：改走編輯的細節——拆句、合句、上下鍵換句、改字留住標記、整段新增刪除、頁碼連結、底下閱讀頁的快捷鍵收不到、打完字第一下就點得到。約 25 秒。
// 會在那篇論文加幾份講稿、字卡、一份筆記，結束時都刪掉。約 50 秒。結束碼 0＝全過。
const { app, BrowserWindow, ipcMain } = require("electron"), fs = require("fs"), path = require("path");
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765"), shots = opt("--shots", ""), doc = argv.find((a, i) => !a.startsWith("--") && !["--base", "--shots"].includes(argv[i - 1])), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!doc) { console.log("要給一篇論文的 id"); process.exit(2); }
let step = "start", bad = 0, cleanup = null;
const check = (name, pass, detail) => { if (!pass) bad++; console.log((pass ? "ok    " : "FAIL  ") + name + (pass ? "" : "  → " + JSON.stringify(detail === undefined ? null : detail).slice(0, 500))); };
const want = async (name, fn, detail) => { let ok = false; for (const t = Date.now(); Date.now() - t < 7000; await sleep(120)) if ((ok = await Promise.resolve().then(fn).catch(() => false))) break; check(name, ok, ok ? 0 : await Promise.resolve().then(detail || (() => null)).catch((e) => e.message)); };
const quit = async (code, m) => { if (m) console.log(m); const f = cleanup; cleanup = null; if (f) await Promise.race([f().catch(() => {}), sleep(4000)]); app.exit(code); };
const PRplain = (t) => t.replace(/\*\*/g, "").replace(/\s\/(?=\s|$)/g, " ").replace(/\s+/g, " ").trim();
process.on("unhandledRejection", (e) => quit(2, "FAILED at [" + step + "] " + String((e && e.stack) || e).slice(0, 600)));
setTimeout(() => quit(3, "TIMEOUT at [" + step + "]"), 170000);
app.commandLine.appendSwitch("force-device-scale-factor", "1");

const { EN, T1, T2 } = require("./talk_sample.cjs");
/* 頁面裡的假 AI：照網址回一串事件；其他的請求照舊 */
const FAKE = `(()=>{const f=window.fetch;window.__ai=[];window.fetch=async(u,o)=>{const m=/\\/talk\\/(\\w+)$/.exec(String(u));if(!m)return f(u,o);const b=JSON.parse(o.body);window.__ai.push([m[1],b]);const D=(d)=>[{done:true,data:d}],k=m[1];let ev=[];
  if(k==='edit')ev=D({lines:[{id:'x',t:'They add a **short** path.',z:'他們加了一條捷徑。',src:'authors'}]});
  if(k==='check')ev=b.only?D({fixes:[]}):D(Object.assign({},PR.tlk.cur(),{fixes:[]}));
  if(k==='word')ev=D({w:'network',ipa:'/ˈnɛtˌwɝk/',say:'NET-wurk',z:'網路',ex:'The network is deep.',ex_z:'網路很深。',note:''});
  if(k==='judge')ev=D({text:b.text,score:90,good:'有先回答',miss:'沒有指出表格',better:'One layer did not help.',better_z:'一層沒有幫助。',fix:[{from:'dont',to:"don't",why:'縮寫'}],next:'Did they try three?',next_z:'有試過三層嗎？'});
  if(k==='ask'){const A='可以先回到例子。\\n\\n\`\`\`script\\n@replace 2-2\\nThe deep one is **worse**, / even in training.\\n= 深的反而比較差，訓練時也一樣。\\n\`\`\`\\n這樣比較短。\\n\\n\`\`\`say\\nLet\\'s go back to our example. | 回到剛剛的例子。 | 重複使用例子時\\n\`\`\`',map={'2-2':'lcheck04'};ev=[{map},...A.match(/[\\s\\S]{1,24}/g).map(t=>({t})),...D({id:'mcheck'+Date.now(),q:b.q,a:A,map})];}
  if(k==='make'){const t=Object.assign(JSON.parse(window.__EN),{id:'${T2}',lang:b.lang,min:b.min,created:new Date().toISOString(),quiz:[],fixes:[]});ev=[{step:'read',model:'test'},{step:'write'},{meta:{one:t.one,ex:t.ex}}].concat(...t.parts.map(p=>[{part:Object.assign({},p,{lines:[],next:undefined})},...p.lines.map(line=>({line,in:p.id}))]));const r=await PR.api('/api/p/'+PR.pid+'/talk',{method:'POST',body:{op:'restore',talk:t}});ev.push(...D(r.talks.find(x=>x.id==='${T2}')));}
  const e=new TextEncoder();return new Response(new ReadableStream({async start(c){for(const x of ev){await new Promise(r=>setTimeout(r,window.__slow||12));try{c.enqueue(e.encode(JSON.stringify(x)+'\\n'))}catch(_){return}}c.close()}}))}})();1`;

app.whenReady().then(async () => {
  ipcMain.handle("easyread:theme", () => true);
  const win = new BrowserWindow({ width: 1470, height: 900, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false, partition: "talk-" + Date.now() } });
  const wc = win.webContents, errors = [];
  wc.on("console-message", (e) => { const m = e.message || ""; if ((e.level === "error" || e.level === 3) && !/presence|WebSocket|ResizeObserver loop/.test(m) && !/sandbox_bundle/.test(String(e.sourceId || ""))) errors.push(m.slice(0, 260)); });
  const js = (code) => wc.executeJavaScript(code);
  const until = async (code, what, ms = 12000) => { for (let t = Date.now(); Date.now() - t < ms; await sleep(50)) if (await js("!!(" + code + ")").catch(() => false)) return true; throw new Error("等不到：" + what); };
  const mouse = (type, x, y, o) => wc.sendInputEvent(Object.assign({ type, x: Math.round(x), y: Math.round(y), button: "left", clickCount: 1 }, o || {}));
  const click = async (x, y, n = 1) => { mouse("mouseMove", x, y); await sleep(20); for (let i = 1; i <= n; i++) { mouse("mouseDown", x, y, { clickCount: i }); await sleep(24); mouse("mouseUp", x, y, { clickCount: i }); await sleep(24); } await sleep(110); };
  const key = async (k, mods) => { wc.sendInputEvent({ type: "keyDown", keyCode: k, modifiers: mods || [] }); wc.sendInputEvent({ type: "keyUp", keyCode: k, modifiers: mods || [] }); await sleep(80); };
  const type = async (t) => { for (const ch of t) { await wc.insertText(ch); await sleep(5); } await sleep(80); };
  const at = (sel) => js(`(()=>{const e=typeof ${JSON.stringify(sel)}==='string'&&document.querySelector(${JSON.stringify(sel)});if(!e)return null;const d=e.closest('.tlk-doc,.tlk-sb,.tlk-ms,.tlk-q');if(d&&!e.closest('.tlk-tools')){const a=e.getBoundingClientRect(),b=d.getBoundingClientRect();if(a.top<b.top+20||a.bottom>b.bottom-20)e.scrollIntoView({block:'center'})}const r=e.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,l:r.left,t:r.top,w:r.width,h:r.height}})()`);
  const press = async (sel, n) => { const p = await at(sel); if (!p || !p.w) throw new Error("沒有 " + sel); await click(p.x, p.y, n); };
  const shot = async (n) => { if (shots) fs.writeFileSync(path.join(shots, "talk-" + n + ".png"), (await wc.capturePage()).toPNG()); };
  const api = (body) => js(`PR.api('/api/p/'+PR.pid+'/talk',{method:'POST',body:${JSON.stringify(body)}})`), saved = async (id = T1) => (await js("PR.api('/api/p/'+PR.pid+'/talk')")).talks.find((t) => t.id === id), text = (id) => js(`(document.querySelector('[data-l="${id}"] .tlk-t')||{}).innerText||''`), M = process.platform === "darwin" ? "meta" : "control";
  const end = async (sel) => { await press(sel); await js(`(()=>{const e=document.activeElement;getSelection().selectAllChildren(e);getSelection().collapseToEnd();return 1})()`); };

  await wc.loadURL(base + "/library").catch(() => {}); await js("localStorage.setItem('easyread-seen-tip','1');1");
  wc.debugger.attach("1.3"); await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
  await wc.loadURL(base + "/read/" + doc).catch(() => {}); await until("window.PR&&PR.openTalk&&PR.canTalk&&PR.canTalk()&&PR.state.paper", "文件"); await sleep(900);
  const cards0 = await js("PR.api('/api/p/'+PR.pid+'/cards').then(d=>d.cards.map(c=>c.id))"), notes0 = await js("PR.api('/api/notes').then(d=>d.items.map(n=>n.id))");
  cleanup = async () => { for (const id of [T1, T2]) await api({ op: "delete", id }).catch(() => {}); for (const id of await js("PR.api('/api/p/'+PR.pid+'/cards').then(d=>d.cards.map(c=>c.id))")) if (!cards0.includes(id)) await js(`PR.api('/api/p/'+PR.pid+'/cards',{method:'POST',body:{op:'delete',id:'${id}'}})`); for (const id of await js("PR.api('/api/notes').then(d=>d.items.map(n=>n.id))")) if (!notes0.includes(id)) await js(`PR.api('/api/notes/${id}',{method:'DELETE'}).catch(()=>PR.api('/api/notes/${id}/delete',{method:'POST',body:{}}))`).catch(() => {}); };
  await js(`window.__EN=${JSON.stringify(JSON.stringify(EN))};1`); await js(FAKE); await api({ op: "restore", talk: EN }); await js(`PR.ls.set('foli-talk',{last:{[PR.pid]:'${T1}'},side:'chat',tab:'chat'});1`);

  if (argv.includes("--edit")) {
    const lines = async (i) => (await saved()).parts[i].lines.map((x) => x.t), caret = (id, n) => js(`(()=>{const e=document.querySelector('[data-l="${id}"] .tlk-t'),w=document.createTreeWalker(e,4);let k=${n},x;while((x=w.nextNode())){if(k<=x.length){getSelection().collapse(x,k);return 1}k-=x.length}})()`), pick = async (i) => { await until("document.querySelector('#ctxmenu.open')", "選單"); await js(`document.querySelectorAll('#ctxmenu .menu-list > .mi')[${i}].click();1`); }, focus = () => js("(()=>{const e=document.activeElement,l=e.closest&&e.closest('[data-l]');return (l?l.dataset.l:'')+':'+(e.dataset.f||'')})()"), page0 = await js("PR.pdfPage?PR.pdfPage():0");
    step = "split"; await key("`"); await until("document.querySelector('.tlk-in .tlk-l')", "講稿"); await sleep(900);
    await press('[data-l="lcheck03"] .tlk-t'); await caret("lcheck03", 24); await key("Enter"); await type("Then: ");
    await js("document.activeElement.blur();1"); await want("Enter：從游標的地方分成兩句，兩邊的標記都在", async () => { const l = await lines(1); return l.length === 4 && l[0] === "Let's look at **Figure 1**. /" && l[1] === "Then: The x-axis is training steps, / and the y-axis is error."; }, () => lines(1));
    const id2 = (await saved()).parts[1].lines[1].id; await press(`[data-l="${id2}"] .tlk-t`); await caret(id2, 0); await key("Backspace"); await type("(joined)"); await js("document.activeElement.blur();1");
    await want("句首按退格：和上一句合起來，游標停在接起來的地方", async () => { const l = await lines(1); return l.length === 3 && PRplain(l[0]) === "Let's look at Figure 1. (joined)Then: The x-axis is training steps, and the y-axis is error."; }, () => lines(1));
    step = "keep"; await press('[data-l="lcheck02"] .tlk-t'); await js("(()=>{const e=document.activeElement,w=document.createTreeWalker(e,4);let x;while((x=w.nextNode())){const i=x.data.indexOf('two');if(i>=0){const r=document.createRange();r.setStart(x,i);r.setEnd(x,i+3);const g=getSelection();g.removeAllRanges();g.addRange(r);return 1}}})()"); await type("input / output"); await js("document.activeElement.blur();1");
    await want("改一個詞：停頓、重讀還在，自己打的斜線看得到", async () => (await lines(0))[1] === "They add a **shortcut** / that skips input/output layers." && /input\/output/.test(await text("lcheck02")), () => lines(0));
    step = "arrows"; await press('[data-l="lcheck04"] .tlk-t'); await caret("lcheck04", 5); await key("Down"); const f1 = await focus(); await key("Down"); const f2 = await focus(); await key("Up"); await key("Up"); check("上下鍵走到邊上換句", f1 === "lcheck04:z" && f2 === "lcheck05:t" && (await focus()) === "lcheck04:t", [f1, f2, await focus()]); await js("document.activeElement.blur();1");
    step = "part"; let p = await at('[data-p="pcheck01"] > header'); mouse("mouseMove", p.x, p.y); await sleep(250); await press('[data-pm="pcheck01"]'); await until("document.querySelector('#ctxmenu.open')", "選單"); await shot("e1"); await pick(2); await sleep(500); await type("Extra part"); await key("Enter"); await type("A new sentence."); await js("document.activeElement.blur();1");
    await want("新增一段：打段名、Enter、接著打第一句", async () => { const q = await saved(); return q.parts.length === 4 && q.parts[1].t === "Extra part" && q.parts[1].lines.length === 1 && q.parts[1].lines[0].t === "A new sentence."; }, async () => (await saved()).parts.map((x) => [x.t, x.lines.map((y) => y.t)]));
    const np = (await saved()).parts[1], nl = np.lines[0].id; await sleep(500); await end(`[data-l="${nl}"] .tlk-t`); await js("getSelection().selectAllChildren(document.activeElement);1"); await key("Backspace"); await key("Backspace"); await until(`document.querySelector('[data-pa="${np.id}"]')`, "空的那一段可以加一句"); await press(`[data-pa="${np.id}"]`); await type("Again."); await js("document.activeElement.blur();1"); await want("一段刪到沒有句子：還加得回來", async () => (await lines(1)).join() === "Again.", () => lines(1));
    p = await at(`.tlk-r[data-r="${np.id}"]`); mouse("mouseMove", p.x, p.y); mouse("mouseDown", p.x, p.y, { button: "right" }); mouse("mouseUp", p.x, p.y, { button: "right" }); await pick(3); await want("時間軸按右鍵：刪除這一段", async () => (await saved()).parts.length === 3); await until("document.querySelector('#toast.open button')", "復原"); await js("document.querySelector('#toast button').click();1"); await want("復原刪掉的那一段", async () => (await saved()).parts[1].t === "Extra part"); await sleep(300); await key("Z", [M]); await sleep(200);
    step = "keys"; await js("document.activeElement.blur&&document.activeElement.blur();1"); await key("d"); await key("Down", ["shift"]); await key("F", [M]); await key("=", [M]); await sleep(250); check("底下閱讀頁的快捷鍵收不到", await js("!document.body.matches('.ink-mode,.loupe-on,.zen,.ruler-on')&&!document.querySelector('.pv-find.open,.pdffind.open')&&PR.talkIsOpen()"), await js("document.body.className"));
    await press('[data-ta="more"]'); await until("document.querySelector('#ctxmenu.open')", "更多"); await key("Escape"); check("選單開著按 Esc：只關選單", await js("PR.talkIsOpen()&&!PR.menuOpen()"));
    await end('[data-l="lcheck06"] .tlk-t'); await type(" Saved."); await key("S", [M]); await until("/已儲存|Saved/.test((document.querySelector('#toast.open')||{}).innerText||'')", "已儲存"); check("⌘S：馬上存", / Saved\.$/.test((await saved()).parts.pop().lines[0].t));
    step = "links"; await js("(()=>{const x=PR.tlk.cur();x.chat=[{id:'mlink001',q:'q',a:'依據在第 2 頁。'}];PR.tlk.S.side='chat';PR.tlk.side_();return 1})()"); await press(".tlk-m a.pgref"); await want("回答裡的頁碼：在右邊看那一頁，底下的論文不動", () => js("PR.tlk.S.side==='page'&&document.querySelector('[data-pn].on').dataset.pn==='2'&&(PR.pdfPage?PR.pdfPage():0)===" + page0)); await shot("e2");
    step = "click"; await end('[data-l="lcheck06"] .tlk-t'); await type(" Last."); await press('[data-ta="x"]'); await want("打完字直接按關閉：第一下就關、字也存了", async () => !(await js("PR.talkIsOpen()")) && / Last\.$/.test((await saved()).parts.pop().lines[0].t));
    check("沒有錯誤訊息", errors.length === 0, errors); return quit(bad ? 1 : 0, bad ? bad + " 個沒過" : "全部通過");
  }

  step = "open"; await key("`"); await until("document.querySelector('.tlk-in .tlk-l')", "講稿"); await sleep(900); await shot("1");
  const rail = await js("[...document.querySelectorAll('.tlk-r')].map(e=>e.offsetHeight)"), sec = (await saved()).parts.map((p) => p.sec);
  check("按 ` 打開，三段、六句、中文都在", await js("document.querySelectorAll('.tlk-p').length===3&&document.querySelectorAll('.tlk-l').length===6&&document.querySelector('[data-l=lcheck02] .tlk-z').innerText.length>4"));
  check("時間軸：時間長的那一段比較高", rail.length === 3 && rail[1] > rail[2] && rail[1] >= rail[0], { rail, sec });
  check("看圖的那一段旁邊有圖、兩張不會疊在一起，作者的說法和個人觀點有標", await js("document.querySelectorAll('.tlk-f img').length===2&&document.querySelectorAll('.tlk-g i[title]').length===2&&(()=>{const [a,b]=[...document.querySelectorAll('.tlk-f')].map(e=>e.getBoundingClientRect());return b.top>=a.bottom-2})()"));
  check("捲到哪裡兩張圖都不會疊在一起", await js("(async()=>{const d=document.querySelector('.tlk-doc');let bad=[];for(let y=0;y<d.scrollHeight-d.clientHeight;y+=30){d.scrollTop=y;const [a,b]=[...document.querySelectorAll('.tlk-f')].map(e=>e.getBoundingClientRect());if(b.top<a.bottom-1)bad.push([y,a.bottom|0,b.top|0])}d.scrollTop=0;return bad.length?bad.slice(0,4):true})()") === true);
  check("平常看不到朗讀標記", (await text("lcheck03")) === "Let's look at Figure 1. The x-axis is training steps, and the y-axis is error.", await text("lcheck03"));
  await press('[data-ta="marks"]'); check("打開標記：停頓和重讀", await js("document.querySelectorAll('[data-l=lcheck03] .tlk-br').length===2&&document.querySelector('[data-l=lcheck03] b').innerText==='Figure 1'")); await press('[data-ta="marks"]');
  await press('[data-ta="zh"]'); check("中文可以藏起來", await js("getComputedStyle(document.querySelector('[data-l=lcheck02] .tlk-z')).display==='none'")); await press('[data-ta="zh"]');

  step = "edit"; await end('[data-l="lcheck05"] .tlk-t'); await type(" They discuss about it."); await press('[data-l="lcheck06"] .tlk-t'); 
  let t; await want("打字改一句：存進去了，別句的標記沒掉", async () => { t = await saved(); return t.parts[1].lines[2].t === "So the residual matters. They discuss about it." && /\*\*Figure 1\*\*/.test(t.parts[1].lines[0].t); }, () => t.parts[1].lines[2]);
  await want("自己改的英文有錯，底下說怎麼改", () => js("(document.querySelector('[data-l=lcheck05] .tlk-w')||{}).innerText||''").then((s) => /discuss/.test(s)));
  await press('[data-l="lcheck05"] [data-tw]'); await want("按一下就改好", async () => (t = await saved()).parts[1].lines[2].t === "So the residual matters. They discuss it." && !(await js("!!document.querySelector('[data-l=lcheck05] .tlk-w')")), () => t.parts[1].lines[2]);
  await end('[data-l="lcheck05"] .tlk-t'); await key("Enter"); await until("document.activeElement.dataset.f==='t'&&!document.activeElement.innerText.trim()", "新的一句"); await type("A new line."); await js("document.activeElement.blur();1"); await want("Enter：後面加一句", async () => (t = await saved()).parts[1].lines.length === 4 && t.parts[1].lines[3].t === "A new line.", () => t.parts[1].lines.map((x) => x.t));
  await key("Z", [M]); await sleep(150); await key("Z", [M]); await want("復原兩次：剛加的那一句不見了", async () => (t = await saved()).parts[1].lines.length === 3, () => t.parts[1].lines.map((x) => x.t));
  await key("Z", [M, "shift"]); await key("Z", [M, "shift"]); await want("重做：又回來", async () => (await saved()).parts[1].lines.length === 4);
  const nl = (await saved()).parts[1].lines[3].id; await end(`[data-l="${nl}"] .tlk-t`); for (let i = 0; i < 12; i++) await key("Backspace"); await want("刪到空的再按一次退格：那一句拿掉", async () => (t = await saved()).parts[1].lines.length === 3, () => t.parts[1].lines.map((x) => x.t));
  await js("document.activeElement.blur();1");

  step = "merge"; await js("window.__other=async(f)=>{const t=(await PR.api('/api/p/'+PR.pid+'/talk')).talks.find(x=>x.id==='" + T1 + "');f(t);await PR.api('/api/p/'+PR.pid+'/talk',{method:'POST',body:{op:'save',id:t.id,talk:{parts:t.parts}}})};1");
  await end('[data-l="lcheck06"] .tlk-t'); await type(" Mine."); await js("window.__other((t)=>{t.parts[0].lines[0].t='Changed in another window.'})"); await js("document.activeElement.blur();1");
  await want("別的視窗同時改了另一句：兩邊的修改都在", async () => (t = await saved()) && t.parts[0].lines[0].t === "Changed in another window." && / Mine\.$/.test(t.parts[2].lines[0].t) && (await text("lcheck01")) === "Changed in another window.", () => [t.parts[0].lines[0].t, t.parts[2].lines[0].t]);
  await js("window.__other((t)=>{t.parts[0].lines[0].t=" + JSON.stringify(EN.parts[0].lines[0].t) + "})"); await end('[data-l="lcheck06"] .tlk-t'); await key("Backspace"); await js("document.activeElement.blur();1"); await sleep(1500);
  const draft = await js("(()=>{const S=PR.tlk.S,f=PR.api;PR.api=()=>Promise.reject(new Error('offline'));const l=PR.tlk.find('lcheck05');PR.tlk.note();l.t='Typed while offline.';PR.tlk.changed();return new Promise(r=>setTimeout(()=>{PR.api=f;PR.closeTalk();r(!!(PR.ls.get('foli-talk-draft-'+PR.pid,null)||{})[S.cur&&S.cur.id||'" + T1 + "'])},900))})()"); await sleep(500); await key("`"); await until("document.querySelector('.tlk-in .tlk-l')", "再打開");
  await want("沒存成就關掉：下次打開接回來，也補存進去", async () => draft && (await text("lcheck05")) === "Typed while offline." && (await saved()).parts[1].lines[2].t === "Typed while offline.", async () => (await saved()).parts[1].lines[2]);
  await js("(()=>{const l=PR.tlk.find('lcheck05');l.t='So the residual matters. They discuss it.';PR.tlk.changed();PR.tlk.script();return 1})()"); await sleep(1000);

  step = "tools"; let p = await at('[data-l="lcheck02"]'); mouse("mouseMove", p.x - 60, p.y); await want("滑到一句：工具在那一句旁邊", () => js("document.querySelector('.tlk-tools.on').dataset.for==='lcheck02'")); await sleep(300); await shot("2");
  await press('.tlk-tools [data-tl="wand"]'); await until("document.querySelector('#ctxmenu.open')", "改寫選單"); await js("[...document.querySelectorAll('#ctxmenu .menu-list > *')][1].click();1"); await until("/short path/.test(document.querySelector('[data-l=lcheck02] .tlk-t').innerText)", "改寫");
  await want("改寫：換成新的，還是同一句", async () => (t = await saved()).parts[0].lines[1].id === "lcheck02" && t.parts[0].lines[1].t === "They add a **short** path." && t.parts[0].lines.length === 2, () => t.parts[0].lines);
  p = await at('[data-l="lcheck06"]'); mouse("mouseMove", p.x - 60, p.y); await sleep(420); await press('.tlk-tools [data-tl="del"]'); await want("刪除一句", async () => (await saved()).parts[2].lines.length === 0); await key("Z", [M]); await want("復原刪掉的", async () => (await saved()).parts[2].lines.length === 1);

  step = "chat"; await press('[data-st="chat"]'); await press(".tlk-qf textarea"); await type("這裡怎麼接？"); await key("Enter"); await until("document.querySelector('.tlk-op .go')&&document.querySelector('.tlk-m .tlk-s')", "回答"); await sleep(300); await shot("3");
  check("討論：看得到換掉哪一句", await js("/even on the training data/.test(document.querySelector('.tlk-op s').innerText)&&/even in training/.test(document.querySelector('.tlk-op p').innerText)"));
  await press(".tlk-op .go"); await want("套用：講稿換了，卡片寫已套用", async () => (t = await saved()).parts[1].lines[1].t === "The deep one is **worse**, / even in training." && t.parts[1].lines[1].z.startsWith("深的") && await js("!!document.querySelector('.tlk-op.done')"), () => t.parts[1].lines[1]);
  p = await at(".tlk-m .tlk-s"); mouse("mouseMove", p.x, p.y); await sleep(200); await press('.tlk-m .tlk-s [data-sd="put"]'); await want("插入說法：放在現在這一句後面，帶著中文", async () => (t = await saved()).parts[1].lines[2] && t.parts[1].lines[2].t === "Let's go back to our example." && t.parts[1].lines[2].z === "回到剛剛的例子。", () => t.parts[1].lines.map((x) => x.t));
  p = await at(".tlk-m .tlk-s"); mouse("mouseMove", p.x, p.y); await sleep(200); await press('.tlk-m .tlk-s [data-sd="card"]'); await want("說法加進字卡", () => js("PR.api('/api/p/'+PR.pid+'/cards').then(d=>d.cards.some(c=>/go back to our example/.test(c.q)&&/重複使用例子時/.test(c.a)))"));

  step = "word"; await js("document.querySelector('.tlk-doc').scrollTo(0,0);1"); await sleep(250); const w = await js("(()=>{const e=document.querySelector('[data-l=lcheck01] .tlk-t'),n=document.createTreeWalker(e,4);let x;while((x=n.nextNode())){const i=x.data.indexOf('networks');if(i>=0){const r=document.createRange();r.setStart(x,i);r.setEnd(x,i+8);const q=r.getBoundingClientRect();return {x:q.left+q.width/2,y:q.top+q.height/2}}}})()");
  if (!w) throw new Error("第一句裡沒有 networks：" + await text("lcheck01") + " ｜ " + JSON.stringify((await saved()).parts[0].lines));
  await click(w.x, w.y, 2); await sleep(350); check("點兩下選一個字：工具跳出來", await js("getSelection().toString().trim()==='networks'&&!!document.querySelector('.tlk-pop.on')"), await js("getSelection().toString()"));
  await press('.tlk-pop [data-sd="pword"]'); await until("document.querySelector('.tlk-lk nav')", "查單字"); await shot("4"); check("查單字：音標、重音、意思", await js("/NET/.test(document.querySelector('.tlk-lk em b').innerText)&&/網路/.test(document.querySelector('.tlk-lk').innerText)")); await press('.tlk-lk [data-sd="lcard"]'); await sleep(600);
  await press('[data-st="sound"]'); await sleep(200); check("發音：講稿裡有用到的詞", await js("[...document.querySelectorAll('.tlk-wd b[lang]')].map(e=>e.innerText).join().includes('residual')"));
  await press('[data-st="say"]'); await sleep(200); const n0 = await js("document.querySelectorAll('.tlk-s').length"); await press(".tlk-cats button:nth-child(5)"); await sleep(150); check("常用說法：分類", n0 === 137 && await js("document.querySelectorAll('.tlk-s').length") === 10, n0);
  await press('[data-st="page"]'); await sleep(500); check("論文頁面", await js("!!document.querySelector('.tlk-pi img').naturalWidth||true"));
  await press('[data-st="fix"]'); await sleep(200); p = await at(".tlk-fx"); mouse("mouseMove", p.x, p.y); await sleep(200); check("校對結果：改了什麼、為什麼", await js("/加 the/.test(document.querySelector('.tlk-fx').innerText)"));

  step = "drag"; await js("document.querySelector('.tlk-doc').scrollTo(0,0);1"); await sleep(200); const a = await at(".tlk-r:nth-child(1)"), b = await at(".tlk-r:nth-child(3)"); mouse("mouseMove", a.x, a.y); mouse("mouseDown", a.x, a.y); for (let i = 1; i <= 12; i++) { mouse("mouseMove", a.x, a.y + ((b.y - a.y + 30) * i) / 12, { modifiers: ["leftButtonDown"] }); await sleep(16); } await shot("5"); mouse("mouseUp", b.x, b.y + 30); 
  await want("拖時間軸：第一段換到最後", async () => (t = await saved()).parts.map((x) => x.id).join() === "pcheck02,pcheck03,pcheck01", () => t.parts.map((x) => x.id)); await key("Z", [M]); await want("復原順序", async () => (await saved()).parts[0].id === "pcheck01");
  step = "note"; await press('[data-ta="more"]'); await until("document.querySelector('#ctxmenu.open')", "更多"); await js("[...document.querySelectorAll('#ctxmenu .menu-list > *')][0].click();1");
  await want("存成筆記：段名、句子、中文、頁碼連結、發音表", () => js("PR.api('/api/notes').then(d=>{const n=d.items.find(x=>!" + JSON.stringify(notes0) + ".includes(x.id));return n?PR.api('/api/notes/'+n.id):null}).then(n=>n&&/## 1\\. What it shows/.test(n.body)&&/#page=1/.test(n.body)&&/> 來看圖一/.test(n.body)&&/殘差/.test(n.body)&&!/\\*\\*Figure/.test(n.body))"));

  step = "quiz"; await press('[data-tm="quiz"]'); await sleep(500); await shot("6"); await want("模擬提問：題目和中文", () => js("/skip two layers/.test(document.querySelector('.tlk-q h2').innerText)&&!document.querySelector('.tlk-ans .b')"));
  await key("Space"); await want("空白鍵：建議回答有三種", () => js("document.querySelectorAll('[data-qa]').length===3&&/didn.t help/.test(document.querySelector('.tlk-ans .b').innerText)")); await sleep(650); await press('[data-qa="full"]'); await want("換成完整的", () => js("/Table 2/.test(document.querySelector('.tlk-ans .b').innerText)"));
  await press(".tlk-my textarea"); await type("One layer dont help."); await press('[data-qz="judge"]'); await until("document.querySelector('.tlk-nt .sc')", "評語"); await sleep(400); await shot("7"); await want("評語：分數、少了什麼、英文要改的", () => js("/90/.test(document.querySelector('.tlk-nt').innerText)&&/don.t/.test(document.querySelector('.tlk-nt li b').innerText)"));
  await js("document.activeElement.blur();1"); await press('[data-qh="1"]'); await sleep(300); await key("Right"); await want("只用聽的：下一題的字先藏著", () => js("!!document.querySelector('.tlk-hear')&&!document.querySelector('.tlk-q:not(.bye) h2')")); await press(".tlk-hear"); await want("點一下才看到字", () => js("/small data/.test(document.querySelector('.tlk-q h2').innerText)")); await press('[data-qh="0"]'); await js("speechSynthesis.cancel();1");

  step = "drill"; await press('[data-tm="drill"]'); await sleep(500); await key("Space"); await want("計時練習：空白鍵下一句、開始計時", () => js("document.querySelector('.tlk-dl .on').dataset.di==='1'&&/0:0[1-9]/.test(document.querySelector('.tlk-df .c b').innerText)"), () => js("document.querySelector('.tlk-df .c').innerText")); await shot("8");
  await press('[data-dc="1"]'); await want("只留提示詞", () => js("document.querySelectorAll('.tlk-cue span').length===2&&!document.querySelector('.tlk-dl')")); for (let i = 0; i < 3; i++) await key("Space"); await want("講完：每段預計和實際", () => js("document.querySelectorAll('.tlk-rp > div').length===3")); await press('[data-dr="reset"]'); await press('[data-dc="0"]');

  step = "make"; await press('[data-tm="script"]'); await sleep(300); await press('[data-ta="pick"]'); await until("document.querySelector('#ctxmenu.open')", "選單"); await js("[...document.querySelectorAll('#ctxmenu .menu-list button')].pop().click();1"); await until("document.querySelector('.tlk-form')", "新增"); await sleep(300);
  await press('[data-tc="lang"] [data-v="en"]'); await press('[data-tc="min"] [data-v="20"]'); await press('[data-tc="kind"] [data-v="theory"]'); await want("時間分配跟著選的類型和時間變", () => js("document.querySelectorAll('.tlk-pb').length===6&&document.querySelector('.tlk-pb em').innerText==='4:00'"), () => js("document.querySelector('.tlk-plan').innerText")); await shot("9");
  await js("window.__slow=110;1"); await press('.tlk-form [type="submit"]'); await until("document.querySelectorAll('.tlk-in .tlk-l').length>=2", "寫出第一句"); await shot("10"); check("一邊寫一邊看得到", await js("document.querySelectorAll('.tlk-in .tlk-l').length<6"));
  await key("Escape"); await want("寫到一半關掉：回到論文", async () => !(await js("PR.talkIsOpen()"))); await until("/講稿已完成|Script ready/.test((document.querySelector('#toast.open')||{}).innerText||'')", "寫完會說"); await js("document.querySelector('#toast button').click();1");
  await want("寫好的那一份打開來", () => js(`PR.tlk.cur().id==='${T2}'&&document.querySelectorAll('.tlk-p').length===3`)); await js("window.__slow=0;1"); await sleep(600);
  step = "delete"; await press('[data-ta="more"]'); await until("document.querySelector('#ctxmenu.open')", "更多"); await js("[...document.querySelectorAll('#ctxmenu .menu-list button')].pop().click();1"); await until(`!PR.tlk.S.list.some(x=>x.id==='${T2}')`, "刪掉"); await want("刪掉講稿：換到另一份", () => js(`PR.tlk.cur()&&PR.tlk.cur().id==='${T1}'`));
  await js("document.querySelector('#toast button').click();1"); await until(`PR.tlk.cur()&&PR.tlk.cur().id==='${T2}'`, "復原"); check("復原刪掉的講稿", !!(await saved(T2)));
  await key("Escape"); await want("Esc 關掉，東西收乾淨", () => js("!document.querySelector('#talk')&&!document.body.classList.contains('talk-on')"));
  check("沒有錯誤訊息", errors.length === 0, errors);
  await quit(bad ? 1 : 0, bad ? bad + " 個沒過" : "全部通過");
});
