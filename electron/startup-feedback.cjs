const fs = require("fs");
const path = require("path");
const { performance } = require("perf_hooks");
const { execFile } = require("child_process");
const started = performance.now();

function mark(app, stage) {
  const line = `${new Date().toISOString()} startup ${stage} +${Math.round(performance.now() - started)}ms\n`;
  // Diagnostic logging must never prevent the window from opening.
  fs.appendFile(path.join(app.getPath("userData"), "startup.log"), line, () => {});
}

function loginShellPath(platform = process.platform, shell = process.env.SHELL || "/bin/zsh", run = execFile) {
  if (platform === "win32") return Promise.resolve("");
  return new Promise(resolve => {
    run(shell, ["-ilc", 'printf "__PATH__%s__PATH__" "$PATH"'],
      { encoding: "utf8", timeout: 5000, maxBuffer: 65536, windowsHide: true }, (error, out) => {
        const match = !error && String(out).match(/__PATH__(.*)__PATH__/);
        resolve(match ? match[1] : "");
      });
  });
}

/* 上次問到的 PATH 先拿來用（存在 userData/shell-path.json），同時在背景再問一次、存起來給下次。
   問登入 shell 要半秒多（.zshrc 載入 nvm、conda 那些），以前每次開 App 都要等它問完才開始啟動後端。
   第一次（還沒存過）只能等。fsx 由呼叫的人給（測試裡是假的，讀寫都會失敗＝當作沒存過、存不進去）。 */
async function fastShellPath(file, ask, fsx) {
  let cached = "";
  try { const d = JSON.parse(fsx.readFileSync(file, "utf8")); if (d && typeof d.path === "string") cached = d.path; } catch (_) { cached = ""; }
  const fresh = Promise.resolve().then(ask).then((p) => {
    if (p && p !== cached) { try { fsx.writeFileSync(file, JSON.stringify({ path: p, at: new Date().toISOString() })); } catch (_) { /* 存不進去：下次再問 */ } }
    return p || "";
  }, () => "");
  return cached || await fresh;
}

/* 啟動畫面：後端起來之前看到的那一秒。標誌放在和 App 一樣的底色上，一道反光慢慢掃過去（代表在動）；
   超過一秒多還沒好才說一句話——平常一閃就過，字來不及讀只是亂。圖直接塞在頁面裡（後端還沒起來，沒有地方可以載）。 */
const markOf = (name) => { try { return "data:image/webp;base64," + fs.readFileSync(path.join(__dirname, "assets", name)).toString("base64"); } catch (_) { return ""; } };
function loadingUrl(zh) {
  const title = zh ? "正在開啟 FOLI" : "Opening FOLI", light = markOf("mark.webp"), dark = markOf("mark-dark.webp") || light;
  const html = `<!doctype html><html lang="${zh ? "zh-TW" : "en"}"><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<title>FOLI</title><style>
:root{color-scheme:light dark;--m:url("${light}");--sh:rgba(255,255,255,.95);--ds:rgba(18,22,32,.24)}
body{margin:0;height:100vh;display:grid;place-content:center;justify-items:center;gap:22px;background:linear-gradient(178deg,#eff1f4 0%,#e1e4e9 46%,#d1d5dc 100%);color:#5b5f68;font:500 13px -apple-system,BlinkMacSystemFont,"SF Pro Text","PingFang TC","Segoe UI","Microsoft JhengHei",system-ui,sans-serif}
.logo{position:relative;width:104px;height:104px;background:var(--m) center/contain no-repeat;filter:drop-shadow(0 18px 22px var(--ds));animation:rise .7s cubic-bezier(.22,1,.36,1)}
.logo::after{content:"";position:absolute;inset:0;background:linear-gradient(112deg,transparent 42%,var(--sh) 50%,transparent 58%) 130% 0/280% 100% no-repeat;-webkit-mask:var(--m) center/contain no-repeat;mask:var(--m) center/contain no-repeat;mix-blend-mode:screen;animation:sheen 2.1s .25s cubic-bezier(.5,0,.2,1) infinite}
p{margin:0;opacity:0;animation:say .5s 1.4s ease-out forwards}
@keyframes sheen{0%{background-position:130% 0}62%,100%{background-position:-30% 0}}@keyframes rise{from{opacity:0;transform:scale(.94)}}@keyframes say{to{opacity:1}}
@media(prefers-color-scheme:dark){:root{--m:url("${dark}");--ds:rgba(0,0,0,.6)}body{background:linear-gradient(180deg,#25272c 0%,#18191d 40%,#0f1013 100%);color:#8b8f99}}
@media(prefers-reduced-motion:reduce){.logo,.logo::after{animation:none}}
</style><main role="status" aria-live="polite" style="display:contents"><div class="logo" aria-hidden="true"></div><p>${title}…</p></main></html>`;
  return "data:text/html;charset=utf-8," + encodeURIComponent(html);
}

module.exports = { mark, loginShellPath, fastShellPath, loadingUrl };
