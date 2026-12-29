// 風格（設定 → 外觀）：選一個場景，所有開著的頁面一起換（另一個視窗的閱讀頁靠 storage 事件跟上）、存到伺服器；
// 強調色回到風格自己的；存著舊版主題的換成液態鉻，而且一開頭就是（不先閃別的顏色）；「恢復預設外觀」回到液態鉻。跑完把開發用的外觀改回純色。
//   node_modules/.bin/electron scripts/theme_skin_check.cjs [--base URL] <paper id>
const { app, BrowserWindow } = require("electron");
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const base = opt("--base", "http://localhost:8765");
const id = argv.filter((a, i) => !a.startsWith("--") && argv[i - 1] !== "--base")[0] || "4cf6b1e1a402";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let step = "start", restore = null;
process.on("unhandledRejection", async (e) => { console.log("FAILED at " + step + " — " + String((e && e.stack) || e).slice(0, 400)); if (restore) await restore().catch(() => {}); app.exit(2); });
setTimeout(async () => { console.log("TIMEOUT at " + step); if (restore) await restore().catch(() => {}); app.exit(3); }, 150000);
app.whenReady().then(async () => {
  const lib = new BrowserWindow({ width: 1300, height: 900, show: false, webPreferences: { backgroundThrottling: false } });
  const rd = new BrowserWindow({ width: 1300, height: 900, show: false, webPreferences: { backgroundThrottling: false } });
  const L = (c) => lib.webContents.executeJavaScript(c), R = (c) => rd.webContents.executeJavaScript(c);
  const errors = [];
  for (const w of [lib, rd]) w.webContents.on("console-message", (e) => { if ((e.level === "error" || e.level === 3) && !/presence|WebSocket|ResizeObserver loop|Transition was skipped/.test(e.message || "") && !/sandbox_bundle/.test(String(e.sourceId || ""))) errors.push((e.message || "").slice(0, 200)); });
  let bad = 0;
  const check = (name, ok, detail) => { if (!ok) bad++; console.log((ok ? "ok    " : "FAIL  ") + name + (ok ? "" : "  → " + JSON.stringify(detail).slice(0, 600))); };
  const ready = async (w, js) => { for (let i = 0; i < 80 && !(await w.webContents.executeJavaScript(js).catch(() => false)); i++) await sleep(200); await sleep(500); };
  await lib.loadURL(base + "/library").catch(() => {});
  await ready(lib, "!!(window.PR && PR.setSkin && PR.openSettings && document.querySelector('#list .row'))");
  const before = await L('JSON.stringify(PR.look())').then(JSON.parse);
  restore = async () => { await L('PR.setLook("skin", ""); PR.setLook("accent", ' + JSON.stringify(before.accent) + '); PR.setLook("backdrop", "auto"); 1').catch(() => {}); await sleep(1500); };
  await L('PR.setLook("skin", ""); PR.setLook("backdrop", "auto"); localStorage.setItem("easyread-theme-test", "1"); 1');
  await rd.loadURL(base + "/read/" + id).catch(() => {});
  await ready(rd, "!!(window.PR && PR.state && PR.state.paper && PR.applyLook)");
  const look = (w) => w.webContents.executeJavaScript('JSON.stringify((function () { var d = document.documentElement, c = getComputedStyle(d); return { skin: d.dataset.skin || "", accent: d.dataset.accent || "", backdrop: d.dataset.backdrop || "", theme: d.dataset.theme, sheet: c.getPropertyValue("--sheet").trim(), ink: c.getPropertyValue("--ink").trim(), acc: c.getPropertyValue("--accent").trim(), skc: c.getPropertyValue("--skc-l-sheet").trim() }; })())').then(JSON.parse);
  const rgb = (w, v) => w.webContents.executeJavaScript('(function () { var e = document.createElement("i"); e.style.color = "var(' + v + ')"; document.body.append(e); var c = getComputedStyle(e).color; e.remove(); return c; })()');

  step = "pick";
  await L('PR.openSettings("look"); 1');
  await sleep(700);
  const cards = await L('JSON.stringify([PR.FLUX.length, document.querySelectorAll("#settingsDlg .scn").length, PR.LOOKSETS.length, document.querySelectorAll("#settingsDlg .sc").length, (document.querySelector("#settingsDlg .scn.on") || { dataset: {} }).dataset.skinPick])').then(JSON.parse);
  check("外觀：十四個場景＋純色、十二套，選著的是純色", cards[0] === 14 && cards[1] === 15 && cards[2] === 12 && cards[3] === 12 && cards[4] === "", cards);
  await L('document.querySelector(\'.scn[data-skin-pick="flux-ink"]\').click(); 1');
  await sleep(1500);
  const a = await look(lib), b = await look(rd), sheetA = await rgb(lib, "--sheet"), sheetB = await rgb(rd, "--sheet");
  check("點「水墨」：這一頁換過去，強調色是風格自己的、背景跟著風格", a.skin === "flux-ink" && !a.accent && a.backdrop === "auto", a);
  check("另一個視窗的閱讀頁也跟著換（不用重新整理）", b.skin === "flux-ink" && sheetA === sheetB, { b, sheetA, sheetB });
  const saved = await L('fetch("/api/prefs").then(function (r) { return r.json(); }).then(function (p) { return JSON.stringify(p.reader || {}); })').then(JSON.parse);
  check("存到伺服器", saved.skin === "flux-ink" && saved.backdrop === "auto", { skin: saved.skin, backdrop: saved.backdrop });

  step = "old";
  // 以前存著的舊主題（紙本、自訂…）、舊背景：換成液態鉻，一開頭就是，不會先閃
  await L('(function () { var p = JSON.parse(localStorage.getItem("easyread-prefs")); p.skin = "paper"; p.backdrop = "dawn"; p.skinVars = "--skc-l-sheet:red"; localStorage.setItem("easyread-prefs", JSON.stringify(p)); })(); 1');
  await rd.reload();
  let early = null;
  for (let i = 0; i < 50 && !early; i++) { early = await R('document.documentElement && document.documentElement.dataset.skin ? JSON.stringify({ skin: document.documentElement.dataset.skin, bd: document.documentElement.dataset.backdrop }) : ""').catch(() => null); if (!early) await sleep(20); }
  early = JSON.parse(early || "{}");
  check("存著舊主題、舊背景的：一開頭就是液態鉻", early.skin === "flux-metal" && early.bd === "auto", early);

  step = "reset";
  await ready(rd, "!!(window.PR && PR.state && PR.state.paper)");
  await L('document.querySelector("[data-look-reset]").click(); 1');
  await sleep(1000);
  const r1 = await look(lib), r2 = await look(rd);
  check("恢復預設外觀：回到液態鉻（兩個視窗都是）", r1.skin === "flux-metal" && r2.skin === "flux-metal", { r1, r2 });
  await restore();
  restore = null;
  const end = await L('fetch("/api/prefs").then(function (r) { return r.json(); }).then(function (p) { return JSON.stringify(p.reader || {}); })').then(JSON.parse);
  check("跑完改回開發用的外觀（純色）", !end.skin && end.backdrop === "auto", { skin: end.skin, backdrop: end.backdrop });
  check("整個過程主控台沒有錯誤", errors.length === 0, errors.slice(0, 4));
  console.log(bad ? bad + " 項沒過" : "全部通過");
  lib.destroy(); rd.destroy(); app.exit(bad ? 1 : 0);
});
