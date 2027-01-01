// 開發用：版面有沒有壞掉。每個畫面、每個面板，用幾種視窗大小（和 Windows 的樣子：那邊的捲軸、125%／150% 縮放）走一遍，自動抓——
//   直排：字被擠成一個字一行　　長句切碎：整段說明只在標點換行（按鈕裡的短標籤才該這樣）　　斷字：一個英文單字被從中間切開　　字超出框／切掉：字比框大　　圖變形、圖示變形、圓變形：被拉寬或壓扁
//   超出視窗：跑到看不到的地方　　重疊：並排的按鈕疊在一起　　橫向捲動：整頁可以左右捲
//   node_modules/.bin/electron scripts/layout_check.cjs [--base http://localhost:8765] [--size 1470x900,1024x700] [--win] [--scale 1.25] [--theme dark] [--only 設定,講稿] [--group lib|read|note|pop] [--shots 資料夾] <論文 id> <筆記 id>
// 每個問題印一行（同一個地方只印一次）。結束碼 0＝沒有問題。一種大小約 50 秒，幾種大小分開跑。
const { app, BrowserWindow, ipcMain } = require("electron"), fs = require("fs"), path = require("path");
const argv = process.argv.slice(2), FL = ["--base", "--size", "--scale", "--theme", "--only", "--group", "--shots", "--timeout"], opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const [doc, note] = argv.filter((a, i) => !a.startsWith("--") && !FL.includes(argv[i - 1])), base = opt("--base", "http://localhost:8765"), sizes = opt("--size", "1470x900").split(",").map((s) => s.split("x").map(Number)), winUA = argv.includes("--win"), scale = +opt("--scale", "1"), shots = opt("--shots", ""), only = opt("--only", "").split(",").filter(Boolean), group = opt("--group", "");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); let step = "start";
process.on("unhandledRejection", (e) => { console.log("FAILED at " + step + " — " + String((e && e.stack) || e).slice(0, 500)); app.exit(2); });
setTimeout(() => { console.log("TIMEOUT at " + step); app.exit(3); }, +opt("--timeout", "170000"));
app.commandLine.appendSwitch("force-device-scale-factor", String(scale));

/* 頁面裡：看得到的每個元素檢查一遍 */
const FIND = `(() => {
  const out = [], W = innerWidth, H = innerHeight, cs = (e) => getComputedStyle(e), seen = new Set();
  const name = (e) => { const one = (x) => x.id ? "#" + x.id : "." + (String(x.className && x.className.baseVal != null ? x.className.baseVal : x.className || "").trim().split(/\\s+/).filter((c) => c && !/^(on|open|at|hot|in|is-|has-)/.test(c)).slice(0, 2).join(".") || "") || x.tagName.toLowerCase(), p = []; for (let x = e, n = 0; x && x !== document.body && n < 3; x = x.parentElement) { const s = one(x).replace(/^\\.$/, x.tagName.toLowerCase()); p.unshift(s === "." ? x.tagName.toLowerCase() : s); n++; if (x.id) break; } return p.join(" ") + (e.tagName ? "" : ""); };
  const add = (k, e, t, info) => { const s = name(e), key = k + s; if (seen.has(key) || out.length > 60) return; seen.add(key); const r = e.getBoundingClientRect(); out.push({ k, s, t: String(t || "").replace(/\\s+/g, " ").trim().slice(0, 26), i: info || "", r: [r.left, r.top, r.width, r.height].map(Math.round) }); };
  const SKIP = ".katex,.pv-text,.pv-page canvas,script,style,noscript,template,.mf,[data-lc-skip],.sk-prev,.tlk-cam,.ql-page";
  const shown = (e) => { if (!e.checkVisibility || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false; const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1 || r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) return false; for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) { const c = cs(x); if (+c.opacity < .1) return false; if (c.overflowX !== "visible" || c.overflowY !== "visible") { const q = x.getBoundingClientRect(); if (r.right <= q.left + 1 || r.left >= q.right - 1 || r.bottom <= q.top + 1 || r.top >= q.bottom - 1) return false; } } return true; };
  const top = (e) => { const r = e.getBoundingClientRect(), x = Math.min(W - 2, Math.max(1, r.left + r.width / 2)), y = Math.min(H - 2, Math.max(1, r.top + r.height / 2)), t = document.elementFromPoint(x, y); return !t || t === e || e.contains(t) || t.contains(e) || t.closest("[data-lc-pass]"); };
  const w = document.createTreeWalker(document.body, 4);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    const t = n.data.trim(), e = n.parentElement; if (t.length < 2 || !e || e.closest(SKIP) || !shown(e) || !top(e)) continue;
    const c = cs(e), fs = parseFloat(c.fontSize); if (c.writingMode !== "horizontal-tb") continue;
    const g = document.createRange(); g.selectNodeContents(n); const rs = Array.from(g.getClientRects()).filter((r) => r.width > .5); if (!rs.length) continue;
    const rows = [...new Set(rs.map((r) => Math.round(r.top / 3)))].length, wide = Math.max(...rs.map((r) => r.width)), han = (t.match(/[\\u3400-\\u9fff]/g) || []).length;
    if (rows >= 2 && wide < fs * 1.7 && t.length > 1) add("直排", e, t, rows + " 行，寬 " + Math.round(wide));
    else if (rows >= 4 && wide < fs * 3.2 && t.length / rows < 3.4) add("直排", e, t, rows + " 行，寬 " + Math.round(wide));
    if (t.length >= 16 && c.wordBreak === "keep-all" && han > t.length * .6 && (rows >= 2 || e.scrollWidth > e.clientWidth + 2)) add("長句切碎", e, t, rows + " 行，只在標點換行");
    if (rows >= 2 && c.hyphens !== "auto") for (const m of n.data.matchAll(/[A-Za-z]{3,16}(?![A-Za-z./_:@-])/g)) { const q = document.createRange(); q.setStart(n, m.index); q.setEnd(n, m.index + m[0].length); const v = Array.from(q.getClientRects()).filter((r) => r.width > 1); if (v.length > 1 && Math.abs(v[0].top - v[v.length - 1].top) > fs * .6) { add("斷字", e, m[0]); break; } }
    // 字超出自己的框：有底色或框線的那一層
    for (let x = e, k = 0; x && x !== document.body && k < 3; x = x.parentElement, k++) { const d = cs(x), box = x.getBoundingClientRect(); if (d.display === "inline" && x !== e) break; if (d.webkitLineClamp !== "none" || d.overflowX !== "visible" && d.textOverflow === "ellipsis") break; if (d.overflowX === "auto" || d.overflowX === "scroll" || d.overflowY === "auto" || d.overflowY === "scroll") break;
      const has = d.backgroundColor !== "rgba(0, 0, 0, 0)" || d.backgroundImage !== "none" || parseFloat(d.borderTopWidth) > 0 || d.boxShadow !== "none"; if (!has && /hidden|clip/.test(d.overflowY)) break;  // 故意只露出前幾行的
      if (!has || d.display === "inline") continue; const a = g.getBoundingClientRect(), by = Math.max(a.right - box.right, box.left - a.left), dy = Math.max(a.bottom - box.bottom, box.top - a.top); if (by > 1.5 || dy > fs * .32) add(d.overflowX === "hidden" || d.overflowX === "clip" ? "切掉" : "字超出框", x, t, "多 " + Math.round(Math.max(by, dy)) + "px"); break; }
    if (c.overflowX !== "visible" && c.textOverflow !== "ellipsis" && c.webkitLineClamp === "none" && c.maskImage === "none" && e.scrollWidth > e.clientWidth + 2 && c.overflowX !== "auto" && c.overflowX !== "scroll" && !e.isContentEditable) add("切掉", e, t, "多 " + (e.scrollWidth - e.clientWidth) + "px");
  }
  document.querySelectorAll("img").forEach((e) => {
    if (e.closest(SKIP) || !e.naturalWidth || !shown(e)) return; const c = cs(e); if (c.objectFit !== "fill") return;
    const m = /inset\\(([^)]*)\\)/.exec(c.objectViewBox || ""), v = m ? m[1].split(/\\s+/).map(parseFloat) : [0, 0, 0, 0], q = [v[0], v[1] == null ? v[0] : v[1], v[2] == null ? v[0] : v[2], v[3] == null ? (v[1] == null ? v[0] : v[1]) : v[3]];
    const nat = (e.naturalWidth * (100 - q[1] - q[3])) / (e.naturalHeight * (100 - q[0] - q[2])), box = e.clientWidth / e.clientHeight; if (Math.abs(box / nat - 1) > .035) add("圖變形", e, e.alt || e.src.split("/").pop(), "應該 " + nat.toFixed(2) + "，現在 " + box.toFixed(2));
  });
  document.querySelectorAll("svg.i, svg.ico, button > svg, .icon > svg").forEach((e) => { if (e.closest(SKIP) || !shown(e)) return; const w1 = e.clientWidth || e.getBoundingClientRect().width, h1 = e.clientHeight || e.getBoundingClientRect().height, v = e.viewBox && e.viewBox.baseVal, nat = v && v.height ? v.width / v.height : 1; if (w1 < 7 || h1 < 7 || Math.abs(w1 / h1 / nat - 1) > .12) add("圖示變形", e.parentElement, e.parentElement.title || e.parentElement.innerText, Math.round(w1) + "×" + Math.round(h1)); });
  document.querySelectorAll("body *").forEach((e) => {
    if (e.closest("svg," + SKIP) || !shown(e)) return; const c = cs(e), r = e.getBoundingClientRect();
    if (c.borderTopLeftRadius === "50%" && c.borderBottomRightRadius === "50%" && e.offsetWidth < 90 && e.offsetHeight < 90 && Math.abs(e.offsetWidth - e.offsetHeight) > 1.5 && (c.backgroundColor !== "rgba(0, 0, 0, 0)" || c.backgroundImage !== "none" || c.boxShadow !== "none")) add("圓變形", e, e.title || e.innerText, e.offsetWidth + "×" + e.offsetHeight);
    const btn = e.tagName === "BUTTON" || e.getAttribute("role") === "button" || e.tagName === "INPUT" || e.tagName === "SELECT";
    if (btn && top(e)) {
      let clip = false; for (let x = e.parentElement; x && x !== document.body; x = x.parentElement) if (/auto|scroll|hidden|clip/.test(cs(x).overflowX)) { clip = true; break; }
      if (!clip && (r.right > W + 1.5 || r.left < -1.5 || r.bottom > H + 1.5 && cs(document.documentElement).overflowY === "hidden")) add("超出視窗", e, e.title || e.innerText, [r.left, r.right, W].map(Math.round).join(" "));
      if (r.width < 15 && r.height > 20 && e.querySelector("svg")) add("壓扁", e, e.title, Math.round(r.width) + "×" + Math.round(r.height));
      const f = e.parentElement && cs(e.parentElement).display; if (/flex|grid/.test(f || "") && c.position !== "absolute" && c.position !== "fixed") for (let s = e.nextElementSibling; s; s = s.nextElementSibling) { const d = cs(s); if (d.position === "absolute" || d.position === "fixed" || d.display === "none" || d.pointerEvents === "none" || !shown(s)) continue; const q = s.getBoundingClientRect(), ox = Math.min(r.right, q.right) - Math.max(r.left, q.left), oy = Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top); if (ox > 3 && oy > 3 && parseFloat(d.marginLeft) >= 0 && parseFloat(c.marginRight) >= 0) { add("重疊", e, e.title || e.innerText, "和 " + name(s) + " 疊了 " + Math.round(ox) + "×" + Math.round(oy)); break; } }
    }
  });
  // 整塊內容比框寬、又不能捲：右邊那一截永遠看不到（表格最後一欄被切掉）
  document.querySelectorAll("body *").forEach((e) => { const c = cs(e); if (!/hidden|clip/.test(c.overflowX) || c.textOverflow === "ellipsis" || c.maskImage !== "none" || c.webkitLineClamp !== "none" || e.clientWidth < 160 || e.scrollWidth - e.clientWidth < 9 || e.closest("svg," + SKIP) || !shown(e) || !top(e)) return; const b = e.getBoundingClientRect(); const x = Array.from(e.querySelectorAll("td,th,button,input,p,b,span,h1,h2,h3,h4,label")).find((k) => { const r = k.getBoundingClientRect(); return r.width > 8 && r.height > 8 && r.left < b.right - 4 && r.right > b.right + 8 && r.top < b.bottom && r.bottom > b.top && k.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && !k.closest("[aria-hidden=true]"); }); for (let k = x && x.parentElement; k && k !== e; k = k.parentElement) if (cs(k).transform !== "none" || cs(k).translate !== "none") return;  // 可以拖著看的畫布（地圖、白板）
    if (x) add("內容被切", e, x.innerText || x.title, "多 " + (e.scrollWidth - e.clientWidth) + "px"); });
  const se = document.scrollingElement; if (se.scrollWidth > se.clientWidth + 1 && !/hidden|clip/.test(cs(document.documentElement).overflowX + cs(document.body).overflowX)) add("橫向捲動", document.body, "", "多 " + (se.scrollWidth - se.clientWidth) + "px");
  return out; })()`;

app.whenReady().then(async () => {
  ipcMain.handle("easyread:theme", () => true);
  const win = new BrowserWindow({ width: sizes[0][0], height: sizes[0][1], show: false, useContentSize: true, webPreferences: { backgroundThrottling: false, webviewTag: false, partition: "layout-" + Date.now(), preload: path.join(__dirname, "shots-preload.cjs") } });
  const wc = win.webContents, js = (c) => wc.executeJavaScript(c), frame = (re) => wc.mainFrame.framesInSubtree.find((f) => re.test(f.url));
  const until = async (fn, what, ms = 15000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) if (await Promise.resolve().then(fn).catch(() => false)) return; throw new Error("等不到：" + what); };
  await win.loadURL(base + "/library").catch(() => {}); await js('localStorage.setItem("easyread-dock",JSON.stringify({open:false,apps:[]}));localStorage.setItem("easyread-hint-seen","true");localStorage.setItem("easyread-seen-tip","1");1');
  if (winUA) { wc.debugger.attach("1.3"); await wc.debugger.sendCommand("Emulation.setUserAgentOverride", { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) easyread-desktop/2.1.0 Chrome/144.0.0.0 Electron/44.5.1 Safari/537.36", platform: "Win32" }); }
  await win.loadURL(base + "/").catch(() => {});
  const LIB = /\/library/, D = new RegExp("/read/" + doc), N = new RegExp("/note/" + note), lib = (c) => frame(LIB).executeJavaScript(c + ";1"), rd = (c) => frame(D).executeJavaScript(c + ";1"), nt = (c) => frame(N).executeJavaScript(c + ";1");
  await until(() => frame(LIB).executeJavaScript("!!(window.PR&&PR.lib&&PR.lib.goView&&PR.lib.items.length)"), "文獻庫");
  const was = await js("PR.prefs&&PR.prefs.theme||''"), th = opt("--theme", ""); if (th) { await js("PR.setTheme&&PR.setTheme('" + th + "');1"); }
  const need = (k) => !group || group === k;
  if (need("read") || need("talk")) { await js(`window.easyreadOpen("/read/${doc}");1`); await until(() => frame(D).executeJavaScript("!!(window.PR&&PR.state&&PR.state.paper&&PR.pageNodes&&(PR.pageNodes().length||document.querySelector('.blk')))"), "論文"); }
  if (need("note")) { await js(`window.easyreadOpen("/note/${note}");1`); await until(() => frame(N).executeJavaScript("!!document.querySelector('.bk-b')"), "筆記"); }
  await sleep(700);
  const show = (part) => js(`(()=>{const t=PR.shell.tabs().find(x=>x.url.includes("${part}"));if(t)PR.shell.show(t.id);return 1})()`);
  const esc = async (re) => { const f = frame(re); if (f) await f.executeJavaScript("(()=>{document.querySelectorAll('.dialog-backdrop.open').forEach(x=>x.classList.remove('open'));PR.closeMenu&&PR.closeMenu();return 1})()").catch(() => 0); };
  /* [名稱, 哪一頁（l 文獻庫、d 閱讀頁、n 筆記、s 外殼）, 打開, 關掉] */
  const S = require("./layout_scenes.cjs")({ js, lib, rd, nt, sleep, doc, note }).filter((x) => need(x[3] || "") && (!only.length || only.some((o) => x[0].includes(o))));
  const all = new Map(); let n = 0;
  for (const [W, H] of sizes) {
    win.setContentSize(W, H); await sleep(500);
    for (const [title, where, go, , back] of S) {
      step = W + "×" + H + " " + title; const re = { l: LIB, d: D, n: N }[where];
      try { await show({ l: "library", d: doc, n: note, s: "library" }[where]); await go(); } catch (e) { console.log("SKIP  " + step + "  " + String(e.message).slice(0, 110)); continue; }
      await sleep(620); n++;
      const got = (re && frame(re) ? await frame(re).executeJavaScript(FIND) : []).concat((await js(FIND)).map((x) => ({ ...x, s: "外殼 " + x.s })));
      const fresh = got.filter((x) => !all.has(x.k + x.s)); for (const x of fresh) { all.set(x.k + x.s, x); console.log("BAD   " + x.k + "  [" + title + "] " + W + "×" + H + (winUA ? " Win" : "") + (scale !== 1 ? " " + scale * 100 + "%" : "") + "  " + x.s + "  「" + x.t + "」 " + x.i + "  @" + x.r.join(",")); }
      if (shots && (fresh.length || argv.includes("--all"))) { fs.mkdirSync(shots, { recursive: true }); fs.writeFileSync(path.join(shots, W + "-" + title.replace(/[^\w\u3400-\u9fff]/g, "_") + ".png"), (await wc.capturePage()).toPNG()); }
      try { if (back) await back(); if (re) await esc(re); } catch (e) { /* 關不掉就算了：下一個場景會換頁 */ }
      await sleep(160);
    }
  }
  if (th && was) await js("PR.setTheme('" + was + "');1");
  console.log("== " + n + " 個畫面，" + all.size + " 個問題"); app.exit(all.size ? 1 : 0);
});
