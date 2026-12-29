// 開發用：選字準不準（真的滑鼠，任何一份有文字的 PDF 都能測；reader/pdfpick.js、pdftext.js）——
//   挑這一頁的幾十個英文詞，點兩下：點在字頭左緣、字中間、字尾右緣，都要剛好選到那個詞；點三下是整句、點四下是整段；
//   從一個詞拖到另一個詞，頭尾剛好；畫出來的選取範圍和那幾個字的框對得上；空白處點兩下不選字；縮放之後再測一輪。
//   node_modules/.bin/electron scripts/select_check.cjs [--base http://localhost:8765] [--page 1] [--n 24] <PDF id>
// 不會改到文件。約 40 秒。結束碼 0＝全過。
const { app, BrowserWindow, ipcMain } = require("electron");
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765"), P = +opt("--page", "1"), N = +opt("--n", "24"), doc = argv.find((a, i) => !a.startsWith("--") && !["--base", "--page", "--n"].includes(argv[i - 1])), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!doc) { console.log("要給一份 PDF 的 id"); process.exit(2); }
let bad = 0, step = "start";
const check = (name, pass, detail) => { if (!pass) bad++; console.log((pass ? "ok    " : "FAIL  ") + name + (pass ? "" : "  → " + JSON.stringify(detail === undefined ? null : detail).slice(0, 700))); };
process.on("unhandledRejection", (e) => { console.log("FAILED at [" + step + "] " + String((e && e.stack) || e).slice(0, 500)); app.exit(2); });
setTimeout(() => { console.log("TIMEOUT at [" + step + "]"); app.exit(3); }, 85000);

app.whenReady().then(async () => {
  ipcMain.handle("easyread:theme", () => true);
  const win = new BrowserWindow({ width: 1470, height: 900, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false, partition: "pick-" + Date.now() } }), wc = win.webContents, js = (c) => wc.executeJavaScript(c);
  const until = async (code, what) => { for (let t = Date.now(); Date.now() - t < 15000; await sleep(60)) if (await js("!!(" + code + ")").catch(() => false)) return; throw new Error("等不到：" + what); };
  const mouse = (type, x, y, o) => wc.sendInputEvent(Object.assign({ type, x: Math.round(x * 4) / 4, y: Math.round(y), button: "left", clickCount: 1 }, o || {}));
  const click = async (p, n) => { mouse("mouseMove", p.x, p.y); for (let i = 1; i <= n; i++) { mouse("mouseDown", p.x, p.y, { clickCount: i }); await sleep(12); mouse("mouseUp", p.x, p.y, { clickCount: i }); await sleep(14); } await sleep(70); };
  const clear = async () => { await js("getSelection().removeAllRanges();document.querySelector('#selbar').classList.remove('open');document.activeElement&&document.activeElement.blur();1"); await sleep(430); };  // 等過系統認「連點」的時間
  const quote = () => js("(PR.pdfSelection()||{}).quote||''");
  await wc.loadURL(base + "/library").catch(() => {}); await js("localStorage.setItem('easyread-seen-tip','1');1");
  wc.debugger.attach("1.3"); await wc.debugger.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true });
  await wc.loadURL(base + "/read/" + doc).catch(() => {}); await until("window.PR&&PR.pageNodes&&PR.pageNodes().length", "文件"); await sleep(1500);
  await js("PR.pdfMain&&!PR.pdfMain()&&PR.setLayout('pdf');1"); for (let i = 0; i < 8; i++) { await js(`PR.openPage(${P},null,{instant:true});1`); await sleep(420); if ((await js("PR.pdfPage()")) === P) break; } await until(`PR.pdfData(${P})&&PR.pdfData(${P}).chars.length`, "文字");

  /* 畫面上看得到的英文詞：[詞, 頭的左緣, 尾的右緣, 中間, 高度中線]。行尾斷字、帶撇號連字號的不挑 */
  const words = (n) => js(`(()=>{const d=PR.pdfData(${P}),q=PR.pageNodes()[${P - 1}].node.getBoundingClientRect(),v=document.querySelector('.pv-scroll').getBoundingClientRect(),C=d.chars,out=[];let w=[];
    const px=(c)=>[q.left+c[1]*q.width,q.top+c[2]*q.height,q.left+c[3]*q.width,q.top+c[4]*q.height],done=()=>{if(w.length>=4){const a=px(C[w[0]]),b=px(C[w[w.length-1]]),y=(a[1]+a[3])/2,flat=Math.abs(a[1]-b[1])<3,pre=C[w[0]-1],nx=C[w[w.length-1]+1];const big=(c,r)=>c&&/[0-9]/.test(c[0])&&Math.abs(c[2]-r[2])<0.02&&c[4]-c[2]>(r[4]-r[2])*0.86;if(flat&&!big(pre,C[w[0]])&&!big(nx,C[w[w.length-1]])&&y>v.top+90&&y<v.bottom-130&&b[2]<v.right-20&&!(pre&&/[\\u0002\\u00ad'’-]/.test(pre[0]))&&!(nx&&/[\\u0002\\u00ad'’-]/.test(nx[0])))out.push({w:w.map(i=>C[i][0]).join(''),l:a[0],r:b[2],y,lw:a[2]-a[0],rw:b[2]-b[0],m:(a[0]+b[2])/2,from:w[0],to:w[w.length-1]})}w=[]};
    C.forEach((c,i)=>{if(/^[A-Za-z]$/.test(c[0])&&(!w.length||(Math.abs(c[2]-C[w[w.length-1]][2])<0.006&&c[1]>=C[w[w.length-1]][1])))w.push(i);else{done();if(/^[A-Za-z]$/.test(c[0]))w.push(i)}});done();
    const k=Math.max(1,Math.floor(out.length/${n}));return out.filter((_,i)=>i%k===0).slice(0,${n})})()`);
  async function round(label) {
    step = label; const ws = await words(N), miss = []; let n = 0;
    for (const [i, w] of ws.entries()) {
      const x = [w.l + w.lw * 0.12, w.m, w.r - w.rw * 0.12][i % 3]; await clear(); if (!(await js(`(()=>{const e=document.elementFromPoint(${x},${w.y});return !!(e&&e.closest('.pv-page')&&!e.closest('button,a,.pv-badge,.pv-flags *'))})()`))) continue;  // 被提示、標籤、連結蓋住的不算
      await click({ x, y: w.y }, 2); const got = await quote(); n++;
      if (got !== w.w) miss.push([w.w, got, ["頭", "中", "尾"][i % 3]]);
    }
    check(label + "：點兩下 " + n + " 個詞，頭、中間、尾都剛好選到", n >= Math.min(12, N) && !miss.length, { n, miss });
    return ws;
  }
  let ws = await round("原本的大小"); const mid = ws[Math.floor(ws.length / 2)];
  step = "paint"; await clear(); await click({ x: mid.m, y: mid.y }, 2);
  const box = await js("(()=>{const p=document.querySelector('.pv-sel path');if(!p)return null;const r=p.getBoundingClientRect();return [r.left,r.right]})()"); check("畫出來的範圍和那個詞的框對得上（差不到 3px）", box && Math.abs(box[0] - mid.l) < 3 && Math.abs(box[1] - mid.r) < 3, { box, want: [mid.l, mid.r] });
  await clear(); await click({ x: mid.m, y: mid.y }, 3); const sent = await quote(); check("點三下：整句，包含那個詞", sent.length > mid.w.length && sent.includes(mid.w), sent); await clear(); await click({ x: mid.m, y: mid.y }, 4); const para = await quote(); check("點四下：整段，至少和一句一樣長", para.length >= sent.length && para.includes(mid.w), para.slice(0, 200));
  step = "drag"; const a = ws[Math.floor(ws.length * 0.3)], b = ws[Math.floor(ws.length * 0.6)]; await clear(); mouse("mouseMove", a.l + 1, a.y); mouse("mouseDown", a.l + 1, a.y); for (let i = 1; i <= 16; i++) { mouse("mouseMove", a.l + 1 + ((b.r - 1 - a.l) * i) / 16, a.y + ((b.y - a.y) * i) / 16, { modifiers: ["leftButtonDown"] }); await sleep(9); } mouse("mouseUp", b.r - 1, b.y); await sleep(140);
  const d = await quote(); check("從「" + a.w + "」拖到「" + b.w + "」：頭尾剛好", d.startsWith(a.w) && d.endsWith(b.w), [d.slice(0, 60), d.slice(-60)]);
  await clear(); const blank = await js(`(()=>{const r=PR.pageNodes()[${P - 1}].node.getBoundingClientRect(),v=document.querySelector('.pv-scroll').getBoundingClientRect();return {x:r.left+6,y:Math.max(r.top+40,v.top+120)}})()`); await click(blank, 2); check("頁邊空白點兩下：不選字", !(await quote()), await quote()); await js("document.activeElement&&document.activeElement.blur();PR.closeSticky&&PR.closeSticky();PR.toggleTextMode&&PR.textMode&&PR.textMode()&&PR.toggleTextMode(false);1"); await sleep(300);
  step = "zoom"; await clear(); await js("PR.setPdfZoom?PR.setPdfZoom(1.35):document.querySelector('[data-fab=\"in\"]').click();1"); await sleep(900); for (let i = 0; i < 6; i++) { await js(`PR.openPage(${P},null,{instant:true});1`); await sleep(260); } await round("放大之後");
  /* 文章、回答那一邊（common/textpick.js）：頭尾是公式的句子和段落，公式也要選進來，不能多選到隔壁段 */
  step = "article"; await js("(async()=>{if(PR.mathReady)await PR.mathReady();const h=document.createElement('div');h.id='tpk';h.style.cssText='position:fixed;left:120px;top:120px;width:700px;z-index:9999;padding:30px;background:#fff;color:#000;font:18px/2 sans-serif';h.innerHTML=['$x_i$ 是輸入的特徵，經過一層之後得到 $h_i$','第二段是普通的文字，和上面那一段沒有關係。','這一段中間有 $a+b$ 這個式子。後面還有一句話。'].map(t=>'<p>'+PR.md(t)+'</p>').join('');document.body.append(h);return 1})()"); await sleep(500);
  const word_ = (k, w) => js(`(()=>{const p=document.querySelectorAll('#tpk p')[${k}],t=document.createTreeWalker(p,4);let x;while((x=t.nextNode())){const i=x.data.indexOf('${w}');if(i>=0&&!x.parentElement.closest('.katex')){const r=document.createRange();r.setStart(x,i);r.setEnd(x,i+${w.length});const b=r.getBoundingClientRect();return {x:b.left+b.width/2,y:b.top+b.height/2}}}})()`), got = (k) => js(`(()=>{const g=getSelection(),r=g.rangeCount?g.getRangeAt(0):null,p=[...document.querySelectorAll('#tpk p')],f=p[${k}].querySelectorAll('.katex');return r?{math:[...f].filter(e=>r.intersectsNode(e)&&r.comparePoint(e.parentNode,[...e.parentNode.childNodes].indexOf(e))===0).length,of:f.length,other:p.some((q,i)=>i!==${k}&&[...q.childNodes].some(n=>n.nodeType===3&&n.data.trim()&&r.intersectsNode(n)&&!(r.endContainer===q&&r.endOffset===0))),t:g.toString().replace(/\s+/g,' ').slice(0,80)}:null})()`), off = async () => { await js("getSelection().removeAllRanges();1"); await sleep(450); };
  await off(); await click(await word_(0, "特徵"), 4); let g = await got(0); check("點四下：頭尾的公式一起選，不會選到下一段", g && g.math === 2 && !g.other, g);
  await off(); await click(await word_(0, "特徵"), 3); g = await got(0); check("點三下：句首的公式也在這一句裡", g && g.math >= 1 && !g.other, g);
  await off(); await click(await word_(2, "後面"), 3); g = await got(2); check("點三下：只選那一句", g && !g.other && /^後面還有一句話。?$/.test(g.t.trim()), g);
  await off(); await click(await word_(1, "普通"), 2); g = await got(1); check("點兩下：一個詞", g && g.t.trim() === "普通", g); await js("document.querySelector('#tpk').remove();1");
  console.log(bad ? bad + " 個沒過" : "全部通過"); app.exit(bad ? 1 : 0);
});
