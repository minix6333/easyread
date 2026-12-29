// 開發用：字看不看得清楚。底下那片流體有亮有暗、還會動，用眼睛看一張截圖不算數——這支照每個場景、深淺兩色、流動到不同時刻，
// 把畫面上的字先藏起來拍一張，量每一段字「背後」實際的亮度，和字的顏色算對比（WCAG 的算法）。
// 主要的字要 4.5 以上，次要、淡的小字要 3 以上。分幾頁看：文獻庫（側欄、卡片、詳細資訊）、閱讀頁（文章＋右側筆記、問 AI）、筆記頁、分頁列。
//   node_modules/.bin/electron scripts/contrast_check.cjs [--base http://localhost:8765] [--only metal,silk] [--themes dark,light] [--surface glass|clear|solid|line] [--views 待辦,統計] <有譯文的論文 id> <筆記 id>
// 會動到開發用的偏好（主題），跑完改回來。每個組合印一行最差的，結束碼 0＝全過。
const { app, BrowserWindow, ipcMain } = require("electron");
const path = require("path");
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const { EN, T1 } = require("./talk_sample.cjs");
const base = opt("--base", "http://localhost:8765"), ALL = ["metal", "silk", "spectrum", "aurora", "dots", "ember", "reed", "pearl", "ink", "threads", "caustic", "dawn", "rays", "contour"], surface = opt("--surface", "glass"), only = opt("--only", ALL.join(",")).split(","), themes = opt("--themes", "dark,light").split(","), pick2 = opt("--views", "").split(",").filter(Boolean);
const [doc, note] = argv.filter((a, i) => !a.startsWith("--") && !["--base", "--only", "--themes", "--surface", "--views"].includes(argv[i - 1]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = "start";
process.on("unhandledRejection", (e) => { console.log("FAILED at " + step + " — " + String((e && e.stack) || e).slice(0, 500)); app.exit(2); });
setTimeout(() => { console.log("TIMEOUT at " + step); app.exit(3); }, 170000);  // 場景多就分幾個 --only 一起跑
// 頁面裡：列出看得到的字（在哪、什麼顏色、多大），之後把字藏起來
const LIST = `(() => { const cv = document.createElement("canvas"); cv.width = cv.height = 1; const cx = cv.getContext("2d", { willReadFrequently: true }), memo = {}; const conv = (c) => memo[c] || (cx.clearRect(0, 0, 1, 1), cx.fillStyle = c, cx.fillRect(0, 0, 1, 1), memo[c] = Array.from(cx.getImageData(0, 0, 1, 1).data)); const out = [], seen = new Set(), W = innerWidth, H = innerHeight; const w = document.createTreeWalker(document.querySelector(window.__ccRoot || 'body') || document.body, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n && out.length < 420; n = w.nextNode()) { if (!n.data.trim()) continue; const e = n.parentElement; if (!e || seen.has(e) || e.closest("script,style,svg,.pv-page,.katex,.pv-text,[aria-hidden=true],.sk-prev,.hl,mark")) continue; seen.add(e);
    const g = document.createRange(); g.selectNodeContents(n); const r0 = g.getBoundingClientRect(), r = { left: r0.left, right: r0.right, top: r0.top, bottom: r0.bottom }; for (let x = e; x && x !== document.body; x = x.parentElement) { const o = getComputedStyle(x); if (o.overflowX === "visible" && o.overflowY === "visible" && o.maskImage === "none") continue; const q = x.getBoundingClientRect(), m = o.maskImage !== "none" ? 26 : 0; r.left = Math.max(r.left, q.left); r.right = Math.min(r.right, q.right - m); r.top = Math.max(r.top, q.top); r.bottom = Math.min(r.bottom, q.bottom); } r.width = r.right - r.left; r.height = r.bottom - r.top; if (r.width < 6 || r.height < 6 || r.right < 4 || r.left > W - 4 || r.bottom < 4 || r.top > H - 4) continue;
    const c = getComputedStyle(e); if (c.visibility === "hidden" || +c.opacity < .05) continue; let op = 1; for (let x = e; x && x !== document.body; x = x.parentElement) op *= +getComputedStyle(x).opacity; if (op < .3) continue;
    const top = document.elementFromPoint(Math.min(W - 2, Math.max(1, r.left + r.width / 2)), Math.min(H - 2, Math.max(1, r.top + r.height / 2))); if (!top || !(top === e || e.contains(top) || top.contains(e))) continue;
    out.push({ x: r.left, y: r.top, w: r.width, h: r.height, c: conv(c.color), op, s: parseFloat(c.fontSize), b: +c.fontWeight, t: n.data.trim().slice(0, 22), k: (e.className && String(e.className).split(" ")[0]) || e.tagName.toLowerCase(), dis: !!e.closest("[disabled],.dim,::placeholder") }); }
  return out; })()`;
const HIDE = `(() => { const s = document.createElement("style"); s.id = "cc-hide"; s.textContent = "*,*::before,*::after,::placeholder{color:transparent !important;-webkit-text-fill-color:transparent !important;text-shadow:none !important;text-decoration-color:transparent !important;caret-color:transparent !important;transition:none !important}svg.i{opacity:0 !important}"; document.head.append(s); return 1; })()`;
const SHOW = `(() => { const s = document.getElementById("cc-hide"); if (s) s.remove(); return 1; })()`;
const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
app.whenReady().then(async () => {
  ipcMain.handle("easyread:theme", () => true);
  const win = new BrowserWindow({ width: 1470, height: 857, show: false, useContentSize: true, webPreferences: { backgroundThrottling: false, partition: "contrast-" + Date.now(), preload: path.join(__dirname, "shots-preload.cjs") } });
  const wc = win.webContents, js = (c) => wc.executeJavaScript(c);
  const frame = (re) => wc.mainFrame.framesInSubtree.find((f) => re.test(f.url));
  const until = async (fn, what) => { for (let i = 0; i < 260; i++) { if (await Promise.resolve().then(fn).catch(() => false)) return; await sleep(60); } throw new Error("等不到：" + what); };
  await win.loadURL(base + "/library").catch(() => {});
  await js('localStorage.setItem("easyread-dock",JSON.stringify({open:false,apps:[]}));localStorage.setItem("easyread-hint-seen","true");1');
  await win.loadURL(base + "/").catch(() => {});
  await until(() => frame(/\/library/).executeJavaScript("!!(window.PR&&PR.lib&&PR.lib.goView&&PR.lib.items.length)"), "文獻庫");
  const D = new RegExp("/read/" + doc), N = new RegExp("/note/" + note);
  await js(`window.easyreadOpen("/read/${doc}");1`); await until(() => frame(D).executeJavaScript("!!(window.PR&&PR.state&&PR.state.paper&&document.querySelector('.blk')&&PR.outlineMenu)"), "論文");
  await js(`window.easyreadOpen("/note/${note}");1`); await until(() => frame(N).executeJavaScript("!!document.querySelector('.bk-b')"), "筆記");
  await sleep(900);
  const was = await js('JSON.stringify((({skin,theme,accent,backdrop,surface}) => ({skin,theme,accent,backdrop,surface}))(JSON.parse(localStorage.getItem("easyread-prefs")||"{}")))');
  await frame(D).executeJavaScript("PR.prefs.layout==='pdf'&&PR.setLayout&&PR.setLayout('article');1"); await sleep(700);
  const show = (part) => js(`(()=>{const t=PR.shell.tabs().find(x=>x.url.includes("${part}"));PR.shell.show(t.id);return 1})()`);
  const VIEWS = [
    ["今天", () => show("library"), /\/library/, async (f) => { await f.executeJavaScript("PR.lib.setInsp(false,{instant:true});PR.lib.goView('today');1"); await sleep(260); }],
    ["文獻庫", () => show("library"), /\/library/, async (f) => { await f.executeJavaScript("PR.lib.goView('all');PR.lib.setLayout('grid');PR.lib.setInsp(true,{instant:true});1"); await sleep(200); await f.executeJavaScript("PR.lib.select(document.querySelectorAll('.list .row')[1].dataset.id);1"); }],
    ["閱讀＋筆記欄", () => show(doc), D, async (f) => f.executeJavaScript("window.scrollTo(0,900);PR.toggleNotesPanel(true,'notes');1")],
    ["閱讀＋問 AI", () => show(doc), D, async (f) => f.executeJavaScript("PR.toggleChat(true);1")],
    ["筆記頁", () => show(note), N, async () => 1],
    ["筆記本", () => show("library"), /\/library/, async (f) => f.executeJavaScript("PR.lib.setInsp(false,{instant:true});PR.lib.goView('notes');1")],
    ["待辦", () => show("library"), /\/library/, async (f) => f.executeJavaScript("PR.lib.goView('todos');1")],
    ["統計", () => show("library"), /\/library/, async (f) => { await f.executeJavaScript("PR.lib.goView('stats');1"); await sleep(600); }],
    ["文獻地圖", () => show("library"), /\/library/, async (f) => { await f.executeJavaScript("PR.lib.goView('all');PR.lib.setLayout('map');1"); await sleep(900); return f; }],
    ["垃圾桶", () => show("library"), /\/library/, async (f) => f.executeJavaScript("PR.lib.setLayout('grid');PR.lib.openTrash();1")],
    ["工具面板", () => show(doc), D, async (f) => { await f.executeJavaScript("PR.closeXray&&PR.closeXray();PR.toggleInspector(false);PR.toggleToolkit(true);1"); await sleep(300); }, "#toolkit"],
    ...[["see", "概覽"], ["new", "比對"], ["field", "脈絡"]].map(([k, name]) => ["論文分析 " + name, () => show(doc), D, async (f) => { await f.executeJavaScript(`PR.toggleToolkit(false);PR.closeXray();new Promise(r=>setTimeout(()=>{PR.openXray({doc:PR.pid,tab:'${k}'});r(1)},340))`); await sleep(900); }, "#xray"]),
    ...[["chat", "討論"], ["say", "說法"], ["sound", "發音"], ["fix", "校對"], ["", "模擬提問", "quiz"], ["", "計時練習", "drill"], ["", "新增", "new"]].map(([k, name, m]) => ["講稿 " + name, () => show(doc), D, async (f) => { await f.executeJavaScript(`(async()=>{PR.closeXray&&PR.closeXray();PR.toggleToolkit&&PR.toggleToolkit(false);if(!(await PR.api('/api/p/'+PR.pid+'/talk')).talks.some(x=>x.id==='${T1}'))await PR.api('/api/p/'+PR.pid+'/talk',{method:'POST',body:{op:'restore',talk:${JSON.stringify(EN)}}});if(PR.tlk&&PR.talkIsOpen())PR.closeTalk();PR.ls.set('foli-talk',{last:{[PR.pid]:'${T1}'},side:'${k || "chat"}',tab:'${k || "chat"}'});await new Promise(r=>setTimeout(r,300));await PR.openTalk();const x=PR.tlk.cur();x.chat=[{id:'m1',q:'怎麼接下一段',a:'可以先回到例子。\\n\\n\x60\x60\x60script\\n@replace 2-2\\nThe deep one is worse.\\n= 深的比較差。\\n\x60\x60\x60\\n\\n\x60\x60\x60say\\nLet us go back. | 回到例子。 | 重複使用時\\n\x60\x60\x60',map:{'2-2':'lcheck04'},model:'test'}];PR.tlk.side_();${m === "new" ? "document.querySelector('[data-ta=\"pick\"]').click();[...document.querySelectorAll('#ctxmenu .menu-list button')].pop().click();" : m ? "PR.tlk.mode('" + m + "');" + (m === "quiz" ? "document.querySelector('[data-qz=\"open\"]').click();" : "") : ""}return 1})()`); await sleep(1100); }, "#talk"]),
  ].filter((v) => !pick2.length || pick2.some((x) => v[0].includes(x)));
  let bad = 0;
  for (const theme of themes) for (const scene of only) {
    step = theme + " " + scene;
    await js(`(()=>{const p=JSON.parse(localStorage.getItem("easyread-prefs")||"{}");Object.assign(p,{lookV:1,skin:"flux-${scene}",theme:"${theme}",accent:"violet",backdrop:"auto",surface:"${surface}"});localStorage.setItem("easyread-prefs",JSON.stringify(p));PR.syncLook();for(const f of document.querySelectorAll("iframe")){try{f.contentWindow.PR.syncLook()}catch(e){}}return 1})()`);
    await sleep(260);
    const worst = [];
    for (const [name, go, re, prep, root] of VIEWS) {
      await go(); const f = frame(re); await prep(f); await sleep(430); await f.executeJavaScript('window.__ccRoot=' + JSON.stringify(root || '') + ';1');  // 蓋在上面的面板只量它自己的字
      const off = await js(`(()=>{const f=[...document.querySelectorAll("#frames iframe:not(.hidden)")][0].getBoundingClientRect();return [f.left,f.top]})()`);
      const texts = (await f.executeJavaScript(LIST)).map((x) => ({ ...x, x: x.x + off[0], y: x.y + off[1] })).concat(await js(LIST));
      await f.executeJavaScript(HIDE); await js(HIDE); await sleep(90);
      for (const t of [2, 11, 23, 37]) {
        await js(`PR.flux.at(${t});1`); await sleep(70);
        const img = await wc.capturePage(), size = img.getSize(), buf = img.toBitmap(), k = size.width / 1470;
        for (const x of texts) {
          const [r, g, b, a255] = x.c, a = a255 / 255;  // 顏色在頁面裡用畫布換算（computed style 可能是 oklab）
          let min = 99;
          for (let i = 0; i <= 6; i++) for (const j of [0.3, 0.7]) {
            const px = Math.round((x.x + x.w * i / 6) * k), py = Math.round((x.y + x.h * j) * k); if (px < 0 || py < 0 || px >= size.width || py >= size.height) continue;
            const o = (py * size.width + px) * 4, B = buf[o], G = buf[o + 1], R = buf[o + 2], A = a * x.op, L1 = lum(r * A + R * (1 - A), g * A + G * (1 - A), b * A + B * (1 - A)), L2 = lum(R, G, B), c = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
            if (c < min) min = c;
          }
          if (min < 99) worst.push({ v: +min.toFixed(2), view: name, t, k: x.k, s: x.s, text: x.t });
        }
      }
      await f.executeJavaScript(SHOW); await js(SHOW);
    }
    worst.sort((a, b) => a.v - b.v);
    const fails = worst.filter((w) => w.v < 3), names = new Set(), pick = fails.filter((w) => { const key = w.view + w.k; if (names.has(key)) return false; names.add(key); return true; });
    if (pick.length) bad++;
    console.log((pick.length ? "FAIL  " : "ok    ") + theme + " " + scene + "  " + worst.length + " 處，最低 " + (worst[0] ? worst[0].v : "-") + "，低於 4.5 的占 " + Math.round((worst.filter((w) => w.v < 4.5).length / Math.max(1, worst.length)) * 100) + "%");
    for (const w of pick.slice(0, 8)) console.log("        " + w.v + "  " + w.view + " ." + w.k + "（" + w.s + "px，t=" + w.t + "）" + w.text);
  }
  if (VIEWS.some((v) => /^講稿/.test(v[0]))) await frame(D).executeJavaScript(`PR.closeTalk&&PR.closeTalk();PR.api('/api/p/'+PR.pid+'/talk',{method:'POST',body:{op:'delete',id:'${T1}'}}).catch(()=>0)`);
  await js(`(()=>{const p=JSON.parse(localStorage.getItem("easyread-prefs")||"{}");Object.assign(p,${was});localStorage.setItem("easyread-prefs",JSON.stringify(p));return 1})()`);
  app.exit(bad ? 1 : 0);
});
