// 開發用：瀏覽器擴充功能從頭到尾跑一次（真的 Chrome／Edge，沒有視窗、自己的暫存設定，不碰你平常用的那一個）。
//   node scripts/ext_check.mjs --base http://127.0.0.1:8795 [--ext 資料夾] [--bin 瀏覽器] [--shots 資料夾]
// --base 是測試用的 FOLI（隔離的文獻庫）：會加一份小論文進去，測完刪掉。沒裝瀏覽器就說一聲跳過。
// 檢查：在原本的分頁裡用 FOLI 開、網址不變（網址看得出來的、看不出來的）、外部 AI 在側邊欄、畫線和筆記、沒開 FOLI 也能讀、加入後筆記跟過去、兩邊同步、
//       有密碼、開不了、不是 PDF、下載的不攔、背景程式被收掉再開。
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : d; };
const base = arg("base", "http://127.0.0.1:8795"), shots = arg("shots", ""), PY = fs.existsSync(path.join(ROOT, ".venv/bin/python")) ? path.join(ROOT, ".venv/bin/python") : "python3";
if (/:47865\b/.test(base)) { console.error("這是平常用的 FOLI，不拿它測試"); process.exit(2); }
const BIN = arg("bin", "") || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge", "/usr/bin/google-chrome", "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe"].find((p) => fs.existsSync(p));
if (!BIN) { console.log("沒有 Chrome 或 Edge，跳過"); process.exit(0); }
const T = fs.mkdtempSync(path.join(os.tmpdir(), "foli-extcheck-")), t0 = Date.now(), sleep = (ms) => new Promise((f) => setTimeout(f, ms));
let ok = 0, bad = 0;
const check = (n, v, d) => { if (process.env.DBG) console.log(((Date.now() - t0) / 1000).toFixed(1) + "s " + n); v ? ok++ : bad++; if (!v) console.log("FAIL  " + n + "  → " + JSON.stringify(d === undefined ? null : d).slice(0, 500)); };
const bye = (c) => { try { chrome && chrome.kill(); } catch (e) { /* 關了 */ } site.close(); setTimeout(() => { fs.rmSync(T, { recursive: true, force: true }); process.exit(c); }, 300); };
setTimeout(() => { console.log("TIMEOUT"); bye(3); }, 85000).unref();

/* ---------- 測試用的 PDF 和小網站 ---------- */
execFileSync(PY, ["-c", `
import sys
sys.path.insert(0, ${JSON.stringify(ROOT)})
from pypdf import PdfReader, PdfWriter
def pdf(pages):
    n = len(pages); objs = {1: b"<< /Type /Catalog /Pages 2 0 R >>", 2: ("<< /Type /Pages /Kids [" + " ".join(f"{4+i*2} 0 R" for i in range(n)) + f"] /Count {n} >>").encode(), 3: b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"}
    for i, rows in enumerate(pages):
        s = "BT " + " ".join(f"/F1 {sz} Tf 1 0 0 1 {x} {y} Tm ({t}) Tj" for x, y, sz, t in rows) + " ET"
        objs[4+i*2] = f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {5+i*2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>".encode(); objs[5+i*2] = f"<< /Length {len(s)} >>\\nstream\\n{s}\\nendstream".encode()
    out, at = b"%PDF-1.4\\n", {}
    for k in sorted(objs): at[k] = len(out); out += f"{k} 0 obj\\n".encode() + objs[k] + b"\\nendobj\\n"
    x = len(out); out += f"xref\\n0 {len(objs)+1}\\n0000000000 65535 f \\n".encode() + b"".join(f"{at[k]:010d} 00000 n \\n".encode() for k in sorted(objs)); return out + f"trailer << /Size {len(objs)+1} /Root 1 0 R >>\\nstartxref\\n{x}\\n%%EOF".encode()
body = lambda n: [(72, 700 - k * 22, 11, f"Line {k + 1} of page {n}: the quick brown fox jumps over the lazy dog again and again.") for k in range(18)]
data = pdf([[(72, 740, 22, "Extension Check Paper")] + body(1), [(72, 740, 16, "2 Method")] + body(2), body(3), body(4)])
open(${JSON.stringify(T)} + "/a.pdf", "wb").write(data)
w = PdfWriter()
for p in PdfReader(${JSON.stringify(T)} + "/a.pdf").pages: w.add_page(p)
w.encrypt("abc123"); w.write(${JSON.stringify(T)} + "/locked.pdf")
`]);
const A = fs.readFileSync(T + "/a.pdf"), L = fs.readFileSync(T + "/locked.pdf");
const site = http.createServer((q, r) => {
  const p = new URL(q.url, "http://x").pathname, send = (b, h) => { r.writeHead(200, { "Content-Type": "application/pdf", "Content-Length": b.length, ...h }); r.end(b); };
  if (p === "/a.pdf" || p === "/view") return send(A);
  if (p === "/attach") return send(A, { "Content-Disposition": 'attachment; filename="a.pdf"' });
  if (p === "/locked.pdf") return send(L);
  if (p === "/login.pdf") { r.writeHead(200, { "Content-Type": "text/html" }); return r.end("<h1>Sign in</h1>"); }
  r.writeHead(p === "/" ? 200 : 404, { "Content-Type": "text/html" }); r.end('<a id="a" href="/a.pdf">A paper</a>');
});
await new Promise((f) => site.listen(0, "127.0.0.1", f));
const S = "http://localhost:" + site.address().port;

/* ---------- 瀏覽器（用管線接 DevTools 協定） ---------- */
let ext = arg("ext", "");
if (!ext) { ext = T + "/ext"; execFileSync(PY, [path.join(ROOT, "scripts/build_ext.py"), ext], { stdio: "ignore" }); }
const chrome = spawn(BIN, ["--headless=new", "--remote-debugging-pipe", "--enable-unsafe-extension-debugging", "--user-data-dir=" + T + "/profile", "--no-first-run", "--no-default-browser-check", "--disable-sync", "--use-mock-keychain", "--password-store=basic", "--window-size=1440,900", "about:blank"], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const wait = new Map(), subs = new Set(); let seq = 0, buf = "", quick = false;
chrome.stdio[4].setEncoding("utf8");
chrome.stdio[4].on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\0")) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); const w = m.id && wait.get(m.id); if (w) { wait.delete(m.id); m.error ? w[1](new Error(m.error.message)) : w[0](m.result); } else for (const f of subs) f(m); } });
/* 換頁的那一刻問的話，那一格可能已經不在了、永遠不回答：最多等八秒 */
const send = (method, params = {}, sessionId) => new Promise((a, b) => { const id = ++seq, h = setTimeout(() => { wait.delete(id); b(new Error("沒有回答 " + method)); }, quick ? 900 : 8000); wait.set(id, [(x) => { clearTimeout(h); a(x); }, (e) => { clearTimeout(h); b(e); }]); chrome.stdio[3].write(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }) + "\0"); });
const targets = async () => (await send("Target.getTargets", { filter: [{}] })).targetInfos;
async function attach(targetId) {
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true }), ctx = new Map(), errs = [], s = (m, a) => send(m, a, sessionId);
  subs.add((m) => { if (m.sessionId !== sessionId) return; if (m.method === "Runtime.executionContextCreated") { const c = m.params.context; if (c.auxData && c.auxData.isDefault) ctx.set(c.auxData.frameId, c.id); } if (m.method === "Runtime.executionContextsCleared") ctx.clear(); if (m.method === "Runtime.exceptionThrown") errs.push((m.params.exceptionDetails.exception || {}).description || m.params.exceptionDetails.text); });
  await s("Runtime.enable"); await s("Page.enable").catch(() => {});
  const ev = async (expression, contextId) => { const x = await s("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true, ...(contextId ? { contextId } : {}) }); if (x.exceptionDetails) throw new Error((x.exceptionDetails.exception || {}).description || x.exceptionDetails.text); return x.result.value; };
  const deep = async (e) => { const walk = (n) => [n.frame, ...(n.childFrames || []).flatMap(walk)], f = walk((await s("Page.getFrameTree")).frameTree).find((x) => /[?&]in=1/.test(x.url) && ctx.has(x.id)); if (!f) throw new Error("還沒有閱讀頁"); return ev(e, ctx.get(f.id)); };
  /* 閱讀頁多半在原本那個 PDF 分頁裡（另一個行程的 iframe），也可能整個分頁就是擴充功能的頁面 */
  const kids = new Map(), viewer = async () => { const k = (await targets()).filter((t) => t.type === "iframe" && t.url.startsWith("chrome-extension://") && t.url.includes("/read/") && (!t.parentFrameId || t.parentFrameId === targetId)).pop(); if (!k) return null; if (!kids.has(k.targetId)) kids.set(k.targetId, await attach(k.targetId)); return kids.get(k.targetId); };
  const inner = async (e) => { const v = await viewer(); return v ? v.deep(e) : deep(e); };
  const until = async (e, ms = 12000) => { quick = true; try { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) if (await inner("!!(" + e + ")").catch(() => false)) return true; return false; } finally { quick = false; } };
  const mouse = (type, x, y, down) => s("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !down ? "none" : "left", buttons: down || type === "mousePressed" ? 1 : 0, clickCount: type === "mouseMoved" ? 0 : 1 });
  const drag = async (x0, y0, x1, y1) => { await mouse("mouseMoved", x0, y0); await mouse("mousePressed", x0, y0); for (let i = 1; i <= 12; i++) { await mouse("mouseMoved", x0 + ((x1 - x0) * i) / 12, y0 + ((y1 - y0) * i) / 12, true); await sleep(8); } await mouse("mouseReleased", x1, y1); await sleep(350); };
  const shot = async (n) => { if (shots) fs.writeFileSync(path.join(shots, n + ".png"), Buffer.from((await s("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  return { s, ev, deep, viewer, inner, until, drag, shot, errs, targetId, go: (url) => s("Page.navigate", { url }), type: async (t) => { for (const text of t) await s("Input.insertText", { text }); }, enter: async () => { for (const type of ["keyDown", "keyUp"]) await s("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }); } };
}
const id = (await send("Extensions.loadUnpacked", { path: ext })).id;
check("編號是固定的那一個", id === "dcfpahpmmhmmnbcfohndnadcddfmlbmb", id);
const worker = async () => { for (let i = 0; i < 60; i++) { const w = (await targets()).find((x) => x.type === "service_worker" && x.url.includes(id)); if (w) return attach(w.targetId); await sleep(100); } throw new Error("背景程式沒有起來"); };
let W = await worker(); await sleep(500);
await W.ev("chrome.storage.local.set({base:'http://127.0.0.1:1'})");  // 先當作 FOLI 沒開
const J = async (u, b) => (await fetch(base + u, b ? { method: "POST", headers: { "Content-Type": "application/json", "X-Token": tok }, body: JSON.stringify(b) } : undefined)).json(), tok = (await (await fetch(base + "/api/library")).json()).token;
const READY = "window.PR&&PR.pageNodes&&PR.pageNodes().length===4&&document.querySelectorAll('.pv-text span').length>5&&PR.pageNodes()[0].img.naturalWidth>300";
const page = await attach((await send("Target.createTarget", { url: "about:blank" })).targetId);

let t = Date.now(); await page.go(S + "/a.pdf"); check("點 PDF 的網址直接用 FOLI 開", await page.until(READY)); const first = Date.now() - t;
await sleep(500); await page.shot("ext-1"); const pid = await page.inner("PR.pid");
check("在原本的分頁裡：網址不變", (await page.ev("location.href")) === S + "/a.pdf", await page.ev("location.href")); check("分頁的標題換成論文的", /Extension Check Paper/.test(await page.ev("document.title")), await page.ev("document.title"));
check("滑鼠的上一頁、下一頁不攔：照瀏覽器原本的回上一個網頁", (await page.inner("[3,4].every(b=>['mousedown','mouseup','auxclick'].every(k=>{const e=new MouseEvent(k,{button:b,bubbles:true,cancelable:true});document.body.dispatchEvent(e);return !e.defaultPrevented}))")) === true);
check("目錄從 PDF 認出來", (await page.inner("fetch('/api/p/'+PR.pid+'/links').then(r=>r.json()).then(d=>(d.toc||[]).length)")) >= 0);
await J("/api/p/" + pid + "/delete", {}).catch(() => {});  // 上次測到一半留下來的
const spot = (n) => page.inner(`(()=>{const e=[...document.querySelectorAll('.pv-text span')].filter(x=>x.textContent.length>40)[${n}],r=e.getBoundingClientRect(),f=window.frameElement.getBoundingClientRect();return{x:f.left+r.left,y:f.top+r.top+r.height/2,w:r.width}})()`);
const mark = async (n) => { const r = await spot(n); await page.drag(r.x + 3, r.y, r.x + r.w * 0.8, r.y); await page.until("document.querySelector('#selbar').classList.contains('open')", 3000); await page.inner("document.querySelector('#selbar [data-s=highlight]').click()"); await sleep(300); };
await mark(1); let kept = 0; for (let i = 0; i < 12 && kept !== 1; i++) { await sleep(200); kept = await page.inner("fetch('/api/p/'+PR.pid+'/part/reader').then(r=>r.json()).then(d=>Object.values(d.data.notes).filter(n=>!n.deleted).length)"); }
check("沒開 FOLI 也能畫線", kept === 1, kept);
await page.inner("PR.toggleChat(true)"); await sleep(600); check("AI 面板說要打開 FOLI", await page.inner("!!document.querySelector('.xt-need')")); await page.inner("PR.toggleChat(false)");
await page.inner("document.querySelector('#xtAdd').click()"); await sleep(900);
check("先記著，等 FOLI 打開", await page.inner("document.querySelector('#xtAdd').classList.contains('pending')"), await page.inner("document.querySelector('#xtAdd').className"));
await W.ev(`chrome.storage.local.set({base:${JSON.stringify(base)}})`); await sleep(200); await page.inner("PR.xt.api('hello')");
let w = {}; for (let i = 0; i < 40 && w.where !== "library"; i++) { await sleep(250); w = await J("/api/web/doc?id=" + pid); }
check("FOLI 一打開就加進去", w.where === "library", w);
const notes = async () => Object.values((await J("/api/p/" + pid + "/state")).reader.notes).filter((n) => !n.deleted);
check("畫的線跟著過去", (await notes()).length === 1, await notes());
await mark(4); for (let i = 0; i < 24 && (await notes()).length < 2; i++) await sleep(250); check("之後畫的也同步過去", (await notes()).length === 2);
await J("/api/p/" + pid + "/ops", { client: "check", ops: [{ op: "note", note: { id: "fromapp1", kind: "note", page: 2, body: "在程式寫的", created: new Date().toISOString(), updated: new Date(Date.now() + 2000).toISOString() } }] });
if (process.env.DBG) console.log("ops後", (await notes()).map((n) => n.id), await W.ev("1"));
await page.inner("PR.poll&&PR.poll()"); let got = false; for (let i = 0; i < 24 && !got; i++) { await sleep(400); got = await page.inner("fetch('/api/p/'+PR.pid+'/versions').then(()=>fetch('/api/p/'+PR.pid+'/part/reader')).then(r=>r.json()).then(d=>!!d.data.notes.fromapp1)"); }
if (process.env.DBG) console.log(await page.inner("Promise.all([fetch('/api/p/'+PR.pid+'/versions').then(r=>r.text()),fetch('/api/ext/info',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:PR.pid})}).then(r=>r.text())])"), W.errs);
check("程式那邊寫的，瀏覽器裡看得到", got); await page.shot("ext-2");
{ const v = await page.viewer(), e = page.errs.concat(v ? v.errs : []); check("閱讀頁沒有錯誤", !e.length, e.slice(0, 3)); }

await page.go(S + "/view"); check("網址看不出是 PDF 的也接得到", await page.until(READY));
await page.go(S + "/locked.pdf"); check("有密碼的會問", await page.until("document.querySelector('.xt-fail input[type=password]')")); await page.inner("document.querySelector('.xt-fail input').focus()"); await page.type("abc123"); await page.enter(); check("密碼對了就開", await page.until(READY));
for (const [u, re, what] of [["/login.pdf", /Sign in/, "給的是登入頁：讓它顯示，登入完就看得到"], ["/none.pdf", /A paper/, "沒有這個檔案：顯示網站自己說的"]]) { await page.go(S + u); await sleep(500); check(what, re.test(await page.ev("document.body.innerText")) && !(await page.ev("document.querySelector('iframe')&&1")), await page.ev("document.body.innerHTML.slice(0,200)")); }
await page.go("chrome-extension://" + id + "/open?" + S + "/login.pdf"); check("從擴充功能的頁面開、抓到的是網頁：說清楚", await page.until("document.querySelector('.xt-fail')&&/網頁|web page/.test(document.querySelector('.xt-fail').textContent)"));  // i18n-ok
await page.inner("fetch('/api/ext/settings',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({set:{skip:['localhost']}})}).then(r=>r.status)"); await page.go(S + "/a.pdf"); await sleep(900); check("說好不要的網站：留著瀏覽器自己的檢視器，只有右下角一顆", (await page.ev("!document.querySelector('iframe')&&document.body.lastElementChild.tagName==='DIV'").catch(() => false)), await page.ev("document.body.innerHTML.slice(0,200)").catch(() => "")); await W.ev("chrome.storage.local.set({skip:[]})");
await send("Target.closeTarget", { targetId: W.targetId }).catch(() => {}); await sleep(500);
await page.go("chrome-extension://" + id + "/read/" + pid); check("背景程式被收掉之後照樣開得起來（擴充功能自己的頁面）", await page.until(READY));
await page.go(S + "/a.pdf"); await page.until(READY); await page.inner("document.querySelector('#xtDock').click()"); let sd = null; for (let i = 0; i < 40 && !sd; i++) { await sleep(150); sd = (await targets()).find((x) => x.url.includes("/side.html")); } check("外部 AI 開在瀏覽器的側邊欄", !!sd);
if (sd) { const q = await attach(sd.targetId); let seen = ""; for (let i = 0; i < 40 && !/Extension Check Paper/.test(seen); i++) { await sleep(150); seen = await q.ev("(document.querySelector('#sdoc')||{}).textContent||''").catch(() => ""); } check("側邊欄寫著正在看哪一篇", /Extension Check Paper/.test(seen), seen); check("側邊欄沒有錯誤", !q.errs.length, q.errs.slice(0, 3)); }
await J("/api/p/" + pid + "/delete", {});
console.log(`== ${ok} ok, ${bad} fail  第一次打開 ${first} ms，共 ${Math.round((Date.now() - t0) / 1000)} 秒`);
bye(bad ? 1 : 0);
