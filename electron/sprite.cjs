// 桌面精靈（Kelvin）的視窗、快捷鍵、選取的文字。畫面是網頁（web/sprite.html、spritepanel.html、spriteregion.html），AI 在後端（easyread/sprite.py）。
// - 角色：透明小視窗、永遠在最上面、不搶焦點。滑鼠不在它身上時整個視窗穿透，底下的程式照常點得到（在不在身上由這裡每隔幾十毫秒看一次，
//   不裝系統的滑鼠攔截，別的程式不會變鈍）
// - 面板：翻譯、解釋的結果。沒釘住的點旁邊就收起來，下次直接重用；釘住的各自獨立，可以同時開好幾個
// - 選取的文字：按快捷鍵、點角色的時候才讀一次（Windows 直接讀；macOS 要使用者自己在系統設定允許「輔助使用」）。讀不到就說沒有，
//   不拿剪貼簿裡的東西頂替（可能是密碼），面板上有一顆按鈕讓使用者自己決定要不要用。沒有權限才用剪貼簿：先複製，再按快捷鍵。
//   開了「選取文字後顯示工具列」才會一直注意有沒有選字
// - 位置、開關、快捷鍵記在 userData/sprite.json（每台電腦各自的）
const fs = require("fs");
const path = require("path");
const { SIZES, PET, clamp, inside, petBounds, stand, plan, hit, glide, beside } = require("./sprite-body.cjs");

const PANEL = { width: 492, height: 380 }, BAR = { width: 300, height: 84 };
const KEYS = { act: "Control+Alt+K", shot: "Control+Alt+S", say: "Control+Alt+R", ask: "Control+Alt+A" };
const DEFAULT = { on: false, size: "m", auto: false, stay: true, away: true, first: "auto", keys: { ...KEYS }, char: "", model: "", to: "", tools: [], x: null, y: null, v: 2 };
const TEXTS = ["size", "first", "char", "model", "to"], FLAGS = ["on", "auto", "stay", "away"];
// 終端機：選字後的工具列靠「模擬複製」讀字，在這裡面送 Ctrl+C 會把正在跑的程式停掉，所以一律不送
const TERMINALS = ["WindowsTerminal.exe", "cmd.exe", "conhost.exe", "OpenConsole.exe", "powershell.exe", "pwsh.exe", "mintty.exe", "putty.exe", "kitty.exe", "wezterm-gui.exe", "alacritty.exe", "Hyper.exe", "Tabby.exe", "ConEmu.exe", "ConEmu64.exe", "MobaXterm.exe", "Xshell.exe", "SecureCRT.exe", "Warp.exe"];
// 密碼管理程式複製的東西會帶這些記號：不讀
const SECRET = ["org.nspasteboard.ConcealedType", "ExcludeClipboardContentFromMonitorProcessing", "Clipboard Viewer Ignore"];

function createSprite(o) {
  const { app, BrowserWindow, globalShortcut, screen, clipboard, systemPreferences, powerMonitor, shell, preload, getUrl, openMain, quit, hookOf, execFile, desktopCapturer, mainSelection, replaceText, mac = process.platform === "darwin", win32 = process.platform === "win32" } = o;
  const file = () => path.join(app.getPath("userData"), "sprite.json");
  let cfg = JSON.parse(JSON.stringify(DEFAULT)), pet = null, bar = null, hook = null, timer = 0, keysOk = {}, last = null, region = null, hits = [], over = false, menu = false, moving = 0, hidden = 0, seq = 0, asked = false, tries = 0, checked = 0;
  try { const d = JSON.parse(fs.readFileSync(file(), "utf8")); cfg = { ...cfg, ...d, keys: { ...cfg.keys, ...(d.keys || {}) } }; if (!d.v) { cfg.v = 2; if (cfg.char === "kelvin") cfg.char = ""; } } catch (_) { /* 第一次 */ }
  const save = () => { try { fs.writeFileSync(file(), JSON.stringify(cfg)); } catch (_) { /* 記不住就用預設 */ } };
  const panels = new Map(), alive = (w) => !!w && !w.isDestroyed(), send = (w, m) => { if (alive(w)) w.webContents.send("easyread:sprite", m); }, trusted = () => !mac || systemPreferences.isTrustedAccessibilityClient(false);
  const areaAt = (p) => screen.getDisplayNearestPoint({ x: Math.round(p.x), y: Math.round(p.y) }).workArea, K = () => SIZES[cfg.size] || 1;

  /* ---------- 共用的視窗設定 ---------- */
  function make(opts, url, focusable) {
    const win = new BrowserWindow({
      show: false, frame: false, transparent: true, backgroundColor: "#00000000", hasShadow: false, alwaysOnTop: true, skipTaskbar: true, resizable: false, fullscreenable: false, maximizable: false, minimizable: win32 && focusable, focusable, title: "FOLI", ...opts, ...(mac ? { type: "panel" } : {}),
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, preload, spellcheck: false },
    });
    win.setAlwaysOnTop(true, mac ? "floating" : "pop-up-menu");
    if (mac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
    win.webContents.setWindowOpenHandler(({ url: u }) => { link(u); return { action: "deny" }; });
    win.webContents.on("will-navigate", (e, u) => { if ((u || e.url) !== win.webContents.getURL()) e.preventDefault(); });  // 只准自己重新載入（顯示卡重置之後）
    win.webContents.on("did-fail-load", (_e, code, _d, _u, main) => { if (main !== false && code !== -3 && alive(win)) win.destroy(); }); win.webContents.on("render-process-gone", () => { if (alive(win)) win.destroy(); });  // 後端還沒好、已經關了：留著一個空視窗，之後每次都會用到它
    win.loadURL(getUrl() + url);
    return win;
  }
  /* 收起來，焦點還給原本的程式。Windows 上只用 hide() 焦點不會回去（字會打到看不見的視窗裡），要先縮小；下次 show() 會還原 */
  const conceal = (w) => { if (!alive(w)) return; if (win32 && w.isFocused && w.isFocused()) w.minimize(); w.hide(); };
  const link = (u) => { if (/^https?:\/\//i.test(String(u)) && new URL(u).origin !== new URL(getUrl()).origin) shell.openExternal(String(u)); return true; };

  /* ---------- 角色 ---------- */
  let at = null;  // 現在站的地方（x 中間、y 腳底、edge 靠哪一邊）
  function home() {
    const p = Number.isFinite(cfg.x) ? { x: cfg.x, y: cfg.y } : null, a = p ? areaAt(p) : screen.getPrimaryDisplay().workArea; return stand(a, p || { x: a.x + a.width - 236, y: a.y + a.height }, K());  // 預設的位置左右都放得下一圈工具，不用換地方
  }
  const put = (p) => { if (alive(pet)) pet.setBounds(petBounds(p, K())); }, where = () => send(pet, { k: "place", edge: menu ? "" : at.edge });
  function show() {
    if (!getUrl() || alive(pet)) return;
    at = home(); menu = over = false; hits = [];
    const w = (pet = make(petBounds(at, K()), "/sprite", false)); pet.setIgnoreMouseEvents(true);
    pet.webContents.on("did-finish-load", () => { tries = 0; zoom(); }); pet.once("ready-to-show", () => { if (!alive(pet)) return; if (!hidden) pet.showInactive(); put(at); setTimeout(() => { if (!menu && !grab && !moving) put(at); }, 60); });  // 第一次顯示時系統會把視窗擠進螢幕裡（角落站不到）：顯示之後再放一次
    w.on("closed", () => { if (pet !== w) return; pet = null; grab = null; back = null; clearTimeout(timer); timer = 0; stopMove(); if (!w.bye && cfg.on && tries++ < 5) again = setTimeout(() => { if (cfg.on) show(); }, 1500 * tries); });  // bye：自己收掉的。不是的話（載入失敗、那一頁當掉）過一下再開一個
    watch(); if (cfg.auto) startHook(); screens();
  }
  let listening = false, again = 0, waiting = null; const drop = (w) => { if (!alive(w)) return; w.bye = true; w.destroy(); };
  /* 大小：只縮放角色自己。縮放比例平常是同一個網址共用的，不分開的話整個 FOLI 會跟著變大變小 */
  function zoom() { if (!alive(pet)) return; if (pet.webContents.setZoomMode) pet.webContents.setZoomMode("isolated"); pet.webContents.setZoomFactor(K()); }
  /* 螢幕接上、拔掉、換解析度：角色和面板都搬回看得到的地方（拔掉的螢幕接回來，角色會回到原來的位置） */
  function screens() {
    if (listening || !screen.on) return; listening = true; let t = 0;
    for (const e of ["display-added", "display-removed", "display-metrics-changed"]) screen.on(e, () => { clearTimeout(t); t = setTimeout(regroup, 260); });
  }
  function regroup() {
    if (alive(pet) && !grab) { stopMove(); back = aim = null; at = home(); put(at); where(); if (menu) send(pet, { k: "shut" }); }  // 選單開著的話收起來：原本放得下的地方可能已經放不下了
    if (alive(bar) && bar.isVisible()) bar.hide();
    for (const p of panels.values()) if (alive(p.win)) { const b = p.win.getBounds(), a = screen.getDisplayMatching(b).workArea, w = Math.min(b.width, a.width - 16), h = Math.min(b.height, a.height - 16), [x, y] = inside(a, b.x, b.y, w, h); if (x !== b.x || y !== b.y || w !== b.width || h !== b.height) p.win.setBounds({ x, y, width: w, height: h }); }
  }
  const hide = () => { clearTimeout(again); drop(pet); drop(bar); stopHook(); };
  /* 滑鼠在哪裡：離得遠看得少、靠近了看得勤；人離開電腦就幾乎不看。眼睛跟著滑鼠、在不在它身上都靠這個 */
  function watch() {
    clearTimeout(timer); let px = null, near = false;
    const look = () => {
      if (!alive(pet)) return; if (cfg.auto && !hook && Date.now() - checked > 4000) { checked = Date.now(); startHook(); }  // 剛在系統設定裡允許：不用重開就生效
      let wait = 130; const idle = powerMonitor && powerMonitor.getSystemIdleTime ? powerMonitor.getSystemIdleTime() : 0;
      if (idle > 240 !== asleep) { asleep = idle > 240; send(pet, { k: "sleep", on: asleep }); }
      if (idle > 30 || !pet.isVisible()) wait = 600;
      else {
        const c = screen.getCursorScreenPoint(), b = pet.getBounds(), k = K(), dx = c.x - b.x - b.width / 2, dy = c.y - b.y - b.height + PET.eye * k, d = Math.hypot(dx, dy), in_ = c.x >= b.x && c.y >= b.y && c.x < b.x + b.width && c.y < b.y + b.height;
        if (in_) wait = 28; else if (d < 620) wait = 60;
        if (!grab) { const on = in_ && hit(hits, (c.x - b.x) / k, (c.y - b.y) / k); if (on !== over) { over = on; pet.setIgnoreMouseEvents(!on); send(pet, { k: "over", on }); } }
        if (!px || px.x !== c.x || px.y !== c.y) { px = c; if (d < 620) { near = true; send(pet, { k: "look", x: dx, y: dy }); } else if (near) { near = false; send(pet, { k: "look", x: 0, y: 0 }); } }
      }
      timer = setTimeout(look, wait);
    };
    look();
  }
  let asleep = false, grab = null, step_ = null, rode = 0, arrive = null;
  /* 視窗在畫面上移動（放開後站好、丟出去滑一段）：由頁面每畫一格來催一次（ride），每一格走的距離才會一樣，不會忽快忽慢。
     頁面沒有在畫的時候（被遮住）才用計時器補 */
  function glideBy(fn, end) { stopMove(); step_ = fn; arrive = end; rode = Date.now(); send(pet, { k: "ride", on: true }); moving = setInterval(() => { if (Date.now() - rode > 70 && step_) step_(); }, 24); }
  function stopMove() { clearInterval(moving); moving = 0; arrive = null; if (step_) { step_ = null; send(pet, { k: "ride", on: false }); } }
  const ride = () => { rode = Date.now(); if (step_) step_(); return !!step_; };
  /* 從這裡跳到那裡（打開選單要地方、放下來靠邊）：弧線，邊跳邊晃 */
  function hop(to, ms, arc, then) {
    stopMove(); const from = { x: at.x, y: at.y }, d = Math.hypot(to.x - from.x, to.y - from.y), t0 = Date.now(); if (d < 2) { at = { ...at, ...to }; put(at); if (then) then(); return; }
    send(pet, { k: "hop", vx: (to.x - from.x) / 10 });
    glideBy(() => { const q = Math.min(1, (Date.now() - t0) / ms), e = q < 0.5 ? 2 * q * q : 1 - Math.pow(2 - 2 * q, 2) / 2; put({ x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e - Math.sin(q * Math.PI) * arc }); if (q >= 1) { stopMove(); at = { ...at, ...to }; put(at); send(pet, { k: "land" }); if (then) then(); } }, () => { at = { ...at, ...to }; put(at); if (then) then(); });
  }
  const mark = () => { cfg.x = Math.round(at.x); cfg.y = Math.round(at.y); save(); };
  function settle(p) { const s = stand(areaAt(p), p, K()); at = { ...at, edge: s.edge }; where(); hop({ x: s.x, y: s.y }, 200, 0, mark); }
  function drag(step) {
    const c = screen.getCursorScreenPoint();
    if (step === "start") { stopMove(); back = aim = null; grab = { dx: c.x - at.x, dy: c.y - at.y, track: [[Date.now(), c.x, c.y]] }; at.edge = ""; where(); return true; }
    if (!grab) return false;
    at.x = c.x - grab.dx; at.y = c.y - grab.dy; put(at); const now = Date.now(); grab.track.push([now, c.x, c.y]); while (grab.track.length > 2 && now - grab.track[0][0] > 90) grab.track.shift();
    if (step === "end") {
      const [t0, x0, y0] = grab.track[0], dt = Math.max(8, now - t0), v = { vx: clamp((c.x - x0) / dt, -4, 4), vy: clamp((c.y - y0) / dt, -4, 4) }; grab = null;
      if (Math.hypot(v.vx, v.vy) < 0.55) return settle(at), true;
      let s = { x: at.x, y: at.y, ...v }, t = now; const a = areaAt(c);
      glideBy(() => { const n = Date.now(); s = glide(s, a, K(), Math.min(24, n - t)); t = n; at.x = s.x; at.y = s.y; put(at); send(pet, { k: "slide", vx: s.vx * 8, vy: s.vy * 8, bump: s.bump }); if (s.done) { stopMove(); settle(at); } }, () => { at = { ...at, ...stand(a, at, K()) }; put(at); mark(); });  // 還在滑就點了牠：直接站好，位置照樣記住
    }
    return true;
  }
  /* 工具選單：視窗不在畫面上移動（一格一格搬視窗會抖）。底下不夠放，頁面自己往上提；左右不夠放，角色先被門吸進去，
     趁畫面空著的時候視窗一次搬過去，再從那邊的門出來；關掉時照樣回來。什麼時候搬由頁面決定（warp） */
  let back = null, aim = null;
  function setMenu(on) {
    if (on === menu || !alive(pet)) return { warp: false, lift: 0 }; menu = on; where(); if (!on) return { warp: !!back, lift: 0 };
    const end = arrive; stopMove(); if (end) end(); aim = plan(areaAt(at), at, K()); if (aim.warp && !back) back = { x: at.x, y: at.y }; setTimeout(() => { if (menu) warm(); }, 60);  // 建一個視窗要二十幾毫秒：先回覆，動畫才不會晚兩格開始
    return { warp: aim.warp, lift: aim.lift };
  }
  function warp(out) { if (!alive(pet)) return false; if (out) { if (!aim || !aim.warp) return false; at = { ...at, x: aim.x, y: aim.y }; } else { const b = back || home(); back = aim = null; at = { ...at, x: b.x, y: b.y }; } put(at); return true; }

  /* ---------- 選取的文字 ---------- */
  function startHook() {
    if (hook) return true; if (!trusted()) return false;
    try {
      hook = hookOf(); if (!hook) return false;
      hook.on("error", () => 0); hook.on("text-selection", onPick); hook.on("mouse-down", (e) => offBar(e)); hook.on("mouse-wheel", () => offBar()); hook.on("key-down", () => offBar());
      // 按了才讀的那一種不准它碰剪貼簿：它讀不到選取的字時，會把剪貼簿現有的內容當成選取的字交回來
      if (!hook.start({ selectionPassiveMode: !cfg.auto, enableClipboard: !!cfg.auto, clipboardMode: 2, clipboardFilterList: TERMINALS })) { stopHook(); return false; }
    } catch (_) { hook = null; }
    return !!hook;
  }
  function stopHook() { if (!hook) return; const h = hook; hook = null; try { h.stop(); h.cleanup(); } catch (_) { /* 已經停了 */ } }
  const ours = () => BrowserWindow.getFocusedWindow();  // FOLI 自己的視窗在前面：閱讀頁有自己的選字工具列
  function onPick(d) {
    const t = String((d && d.text) || "").trim(); if (!t || ours()) return; last = { text: t, app: d.programName || "", at: Date.now() }; send(pet, { k: "picked" });
    if (cfg.auto) { const p = [d.mousePosEnd, d.endBottom, d.mousePosStart].find((q) => q && q.x > -90000) || screen.getCursorScreenPoint(); onBar(mac ? p : screen.screenToDipPoint ? screen.screenToDipPoint(p) : p); }
  }
  /* 讀一次前面那個程式選取的字 */
  function read() {
    const once = !hook; if (!startHook()) return "";
    try { if (!once) hook.disableClipboard(); const d = hook.getCurrentSelection(); return String((d && d.text) || "").trim(); } catch (_) { return ""; }
    finally { if (once) stopHook(); else if (hook) try { hook.enableClipboard(); } catch (_) { /* 已經停了 */ } }
  }
  /* 剪貼簿裡有沒有字（只看種類，不讀內容）；真的要用才讀 */
  const hasClip = () => { try { return clipboard.availableFormats().some((f) => /^text\//.test(f)) && !SECRET.some((f) => clipboard.has(f)); } catch (_) { return false; } }, clipText = () => (hasClip() ? clipboard.readText().trim().slice(0, 20000) : "");
  async function picked() {
    const own = ours(); if (own) { const t = String((await Promise.resolve(mainSelection(own)).catch(() => "")) || "").trim().slice(0, 20000); return { text: t, how: t ? "selection" : "none", clip: !t && hasClip() }; }
    if (trusted()) {
      let t = read(); if (!t && mac) { await new Promise((r) => setTimeout(r, 220)); t = read(); }  // Chrome、VS Code、Slack 這一類：第一次問的時候才開始準備，過一下再問就有
      if (!t && last && Date.now() - last.at < 15000) t = last.text; return { text: t.slice(0, 20000), how: t ? "selection" : "none", clip: !t && hasClip() };
    }
    const t = clipText(); return { text: t, how: t ? "clipboard" : "none" };
  }

  /* ---------- 選字後的工具列（設定裡打開才有） ---------- */
  function onBar(p) {
    const area = areaAt(p), [x, y] = inside(area, p.x - BAR.width / 2, p.y + BAR.height + 16 > area.y + area.height ? p.y - BAR.height - 20 : p.y + 12, BAR.width, BAR.height);
    if (!alive(bar)) { bar = make({ x, y, ...BAR }, "/sprite?bar=1", false); bar.on("closed", () => { bar = null; }); bar.once("ready-to-show", () => { if (alive(bar)) { bar.showInactive(); send(bar, { k: "bar", text: last.text }); } }); return; }
    bar.setBounds({ x, y, ...BAR }); bar.showInactive(); send(bar, { k: "bar", text: last.text });
  }
  function offBar(e) { if (!alive(bar) || !bar.isVisible()) return; if (e && Number.isFinite(e.x)) { const b = bar.getBounds(), c = screen.getCursorScreenPoint(); if (c.x >= b.x && c.y >= b.y && c.x <= b.x + b.width && c.y <= b.y + b.height) return; } bar.hide(); }

  /* ---------- 面板 ---------- */
  const spare = (job) => (job.pin ? null : [...panels.values()].find((p) => !p.pin && alive(p.win)));
  function open(job) {
    if (!getUrl()) { waiting = job; wakeUp(); return false; }  // 後端不在（正在重開）：開了也是空的。好了再開（rebase）
    const c = screen.getCursorScreenPoint(), it = { ...job, seq: ++seq, at: c }; let p = spare(job); if (alive(bar)) bar.hide();
    if (!p) { p = spawn(c); p.pin = !!job.pin; p.wait = it; p.want = true; } else {
      it.stay = p.ready && !!p.shown && p.win.isVisible() && !p.leave;  // 還在載入的那一個：照樣要把它打開
       p.wait = it; clearTimeout(p.gone); clearTimeout(p.leave); p.leave = 0; if (!p.win.isVisible()) { if (p.win.isMinimized && p.win.isMinimized()) p.win.show(); const b = p.win.getBounds(), h = Math.min(b.height, 360), [x, y] = beside(areaAt(c), c, b.width, h); p.win.setBounds({ x, y, width: b.width, height: h }); } p.want = true; if (p.ready) { flush(p); up(p); }
    }
    return true;
  }
  function spawn(c) {
    const [x, y] = beside(areaAt(c), c, PANEL.width, 470), win = make({ x, y, ...PANEL }, "/sprite/panel", true), p = { win, pin: false, ready: false, wait: null, want: false, busy: 0 }, id = win.webContents.id; panels.set(id, p);
    win.on("closed", () => { clearTimeout(p.gone); clearTimeout(p.leave); panels.delete(id); }); win.on("blur", () => { if (!p.pin && cfg.away && p.shown && !p.hold && Date.now() - p.shown > 350) away(p); }); win.once("ready-to-show", () => { p.drawn = true; if (p.want) up(p); }); return p;
  }
  /* 選單一打開，面板就先在背景載好：點下去馬上出來。三分鐘沒用到就收掉 */
  function warm() { if (!getUrl() || [...panels.values()].some((p) => !p.pin && alive(p.win))) return false; const p = spawn(screen.getCursorScreenPoint()); p.gone = setTimeout(() => { if (alive(p.win) && !p.win.isVisible()) p.win.close(); }, 180000); return true; }
  const wakeUp = () => { if (o.revive) o.revive(); };
  const up = (p) => { if (alive(p.win)) { p.win.show(); p.win.focus(); p.shown = Date.now(); } }, flush = (p) => { if (!p.wait) return; const b = p.win.getBounds(), c = p.wait.at || screen.getCursorScreenPoint(); send(p.win, { k: "job", job: { ...p.wait, from: [c.x - b.x, c.y - b.y] } }); p.wait = null; };  // from：從哪裡打開的（視窗裡的座標），面板從那裡彈出來
  /* 收起來：先留著（馬上再用就不用等），三分鐘沒用才真的關掉，把記憶體還回去 */
  function away(p, now) {
    if (!alive(p.win) || p.leave) return; send(p.win, { k: "away", now: !!now }); clearTimeout(p.gone);
    const gone = () => { p.leave = 0; p.shown = 0; if (!alive(p.win)) return; conceal(p.win); p.gone = setTimeout(() => { if (alive(p.win) && !p.win.isVisible()) p.win.close(); }, 180000); }; if (now) gone(); else p.leave = setTimeout(gone, 225);  // 液體先吸回去，再收
  }

  /* ---------- 快捷鍵 ---------- */
  function bind() {
    for (const k of Object.keys(keysOk)) { globalShortcut.unregister(keysOk[k]); delete keysOk[k]; } if (!cfg.on) return;
    const front = () => { const w = ours(); return w && [...panels.values()].find((p) => p.win === w); }, go = async (mode) => { const mine = front(), p = await picked(); if (mine && !p.text) return mine.pin ? undefined : away(mine); run(mode, p); };
    const fns = { act: () => go(cfg.first || "auto"), say: () => go("say"), ask: async () => { const p = await picked(); open({ mode: "ask", text: p.how === "selection" ? p.text : "", how: p.how }); }, shot: () => shoot() };
    for (const k of Object.keys(fns)) { const key = cfg.keys[k]; if (!key) continue; try { if (globalShortcut.register(key, fns[k])) keysOk[k] = key; } catch (_) { /* 這組鍵不能用：設定頁會說 */ } }
  }
  const run = (mode, p) => open({ mode, text: p.text, how: p.how, trusted: trusted(), clip: !!p.clip });

  /* ---------- 框選畫面 ---------- */
  async function shoot(mode) { const seen = alive(pet) && pet.isVisible(); if (seen) pet.hide(); try { return await grabScreen(mode); } finally { if (seen && alive(pet) && !hidden) { pet.showInactive(); if (!moving && !grab) put(at); } } }  // 精靈自己不入鏡
  async function grabScreen(mode) {
    if (alive(bar)) bar.hide(); if (!mac) await new Promise((r) => setTimeout(r, 60));  // 等畫面真的重畫過
    if (mac) {  // 系統自己的框選（按空白鍵可以選整個視窗）。第一次系統會問要不要允許「螢幕錄製」
      const f = path.join(app.getPath("temp"), "foli-sprite-" + Date.now() + ".png"); await new Promise((r) => execFile("/usr/sbin/screencapture", ["-i", "-x", f], () => r())); let b = null; try { b = fs.readFileSync(f); fs.unlinkSync(f); } catch (_) { return false; }  // 按 Esc 取消：沒有檔案
      return b.length > 100 ? open({ mode: mode || "look", image: "data:image/png;base64," + b.toString("base64"), blank: systemPreferences.getMediaAccessStatus && systemPreferences.getMediaAccessStatus("screen") !== "granted" }) : false;
    }
    if (region || !getUrl()) return false; const c = screen.getCursorScreenPoint(), d = screen.getDisplayNearestPoint(c), k = d.scaleFactor || 1; region = {};
    try {
      const all = await desktopCapturer.getSources({ types: ["screen"], thumbnailSize: { width: Math.round(d.size.width * k), height: Math.round(d.size.height * k) } }), s = all.find((x) => String(x.display_id) === String(d.id)) || all[0]; if (!s) { region = null; return false; }
      const win = make({ ...d.bounds, movable: false }, "/sprite/region", true); region = { img: s.thumbnail, k: s.thumbnail.getSize().width / d.bounds.width, mode: mode || "look", win }; win.setAlwaysOnTop(true, "screen-saver"); win.on("closed", () => { region = null; });
    } catch (_) { region = null; return false; }
    return true;
  }

  /* ---------- 取代原文 ---------- */
  /* 收起面板，原本的程式回到前面 → 小幫手把字貼上去，再把剪貼簿原本的內容（檔案、圖片、任何格式）放回去。貼不了就把面板叫回來，字留在剪貼簿 */
  async function paste(p, text) {
    text = String(text || ""); if (!text) return { ok: false, copied: false }; if (!trusted()) { clipboard.writeText(text); return { ok: false, copied: true }; }
    p.hold = true; conceal(p.win); await new Promise((r) => setTimeout(r, 180)); const own = ours(), ok = !own && (await Promise.resolve(replaceText(text)).catch(() => false)); p.hold = false;
    if (!ok) { clipboard.writeText(text); up(p); return { ok: false, copied: true }; }
    if (p.pin) { if (alive(p.win)) p.win.showInactive(); } else away(p, true); return { ok: true, copied: false };
  }

  /* ---------- 設定 ---------- */
  const status = () => (cfg.on && cfg.auto && alive(pet) && !hook && startHook(), { ...cfg, mac, keysOk: Object.fromEntries(Object.keys(KEYS).map((k) => [k, !cfg.on || !cfg.keys[k] || !!keysOk[k]])), keysDefault: KEYS, trusted: trusted(), screen: !mac || !systemPreferences.getMediaAccessStatus ? "granted" : systemPreferences.getMediaAccessStatus("screen"), login: !!(app.getLoginItemSettings && app.getLoginItemSettings(mac ? undefined : { args: ["--sprite"] }).openAtLogin), open: alive(pet) });
  function set(p) {
    const was = { ...cfg }; for (const k of FLAGS) if (typeof p[k] === "boolean") cfg[k] = p[k]; for (const k of TEXTS) if (typeof p[k] === "string") cfg[k] = p[k].slice(0, 80); if (!SIZES[cfg.size]) cfg.size = "m";
    if (p.keys) for (const k of Object.keys(KEYS)) if (typeof p.keys[k] === "string") cfg.keys[k] = p.keys[k].slice(0, 60);
    if (Array.isArray(p.tools)) cfg.tools = p.tools.filter((x) => x && x.name && x.want).slice(0, 12).map((x) => ({ id: String(x.id || "").slice(0, 20), name: String(x.name).slice(0, 40), icon: String(x.icon || "wand").slice(0, 20), want: String(x.want).slice(0, 2000) }));
    if (typeof p.login === "boolean" && app.setLoginItemSettings) app.setLoginItemSettings(mac ? { openAtLogin: p.login } : { openAtLogin: p.login, args: ["--sprite"] });
    save(); if (cfg.on !== was.on) { hidden = 0; if (cfg.on) show(); else { hide(); for (const x of [...panels.values()]) if (alive(x.win)) x.win.close(); } } bind();
    if (alive(pet) && cfg.on === was.on) { if (cfg.size !== was.size) { zoom(); at = home(); put(at); where(); } if (cfg.auto !== was.auto) { stopHook(); if (alive(bar)) bar.close(); if (cfg.auto) startHook(); } }
    for (const w of [pet, bar, ...[...panels.values()].map((x) => x.win)]) send(w, { k: "config", cfg: status() }); return status();
  }
  /* 使用者按了「開啟系統設定」才做：輔助使用要先請系統把 FOLI 列進清單，那一頁才有開關可以按 */
  function permit(what) { if (!mac) return false; if (what === "access" && !asked && !trusted()) { asked = true; systemPreferences.isTrustedAccessibilityClient(true); } shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_" + (what === "screen" ? "ScreenCapture" : "Accessibility")); return true; }
  function nap(min) { if (alive(pet)) pet.hide(); clearTimeout(hidden); hidden = setTimeout(() => { hidden = 0; if (alive(pet)) pet.showInactive(); }, Math.max(1, min || 60) * 60000); return true; }
  const wake = () => { if (hidden) { clearTimeout(hidden); hidden = 0; } if (alive(pet)) pet.showInactive(); else if (cfg.on) show(); };

  /* ---------- 網頁來的 ---------- */
  async function handle(event, action, arg) {
    const wc = event.sender, isPet = alive(pet) && wc === pet.webContents, p = panels.get(wc.id), isBar = alive(bar) && wc === bar.webContents, isRegion = !!(region && alive(region.win) && wc === region.win.webContents); if (!isPet && !p && !isBar && !isRegion) throw new Error("Untrusted IPC sender");
    switch (action) {
      case "config": return status(); case "set": return set(arg || {}); case "open": return open(arg || {}); case "shot": return shoot(arg); case "link": return link(arg); case "main": return openMain(String(arg || "")); case "quit": return quit(); case "nap": return nap(+arg);
      case "copy": clipboard.writeText(String(arg || "")); return true; case "clip-text": return clipText(); case "mood": send(pet, { ...arg, k: "mood" }); return true;
      case "access": case "screen": return permit(action); default:
    }
    if (isPet) { if (action === "hits") { hits = (Array.isArray(arg) ? arg : []).slice(0, 60); return true; } if (action === "drag") return drag(arg); if (action === "menu") return setMenu(!!arg); if (action === "warp") return warp(!!arg); if (action === "ride") return ride(); if (action === "place") { where(); return true; } if (action === "pick") return { ...(await picked()), trusted: trusted() }; }
    if (isBar && action === "off") return offBar();
    if (p) {
      if (action === "ready") { p.ready = true; flush(p); if (p.want && p.drawn && !p.win.isVisible()) up(p); return true; } if (action === "close") { if (p.pin) p.win.close(); else away(p); return true; } if (action === "pin") { p.pin = !!arg; return p.pin; } if (action === "paste") return paste(p, arg); if (action === "hold") { p.hold = !!arg; return true; }
      if (action === "size") { const b = p.win.getBounds(), a = screen.getDisplayMatching(b).workArea, w = Math.round(clamp(+arg.w || b.width, 340, Math.min(1100, a.width - 20))), room = a.y + a.height - b.y, h = Math.round(clamp(arg.min ? Math.max(+arg.min, Math.min(+arg.h, room)) : +arg.h || b.height, 150, a.height - 16)), [x, y] = inside(a, b.x, b.y, w, h); if (w !== b.width || h !== b.height) p.win.setBounds({ x, y, width: w, height: h }); return { w, h, max: a.height - 16, mx: x - b.x, my: y - b.y }; }
    }
    if (isRegion) { const r = region; if (action === "screen-image") return r.img.toDataURL(); if (action === "screen-show") { r.win.show(); r.win.focus(); return true; } if (action === "region") { const { x, y, w, h } = arg || {}; r.win.close(); if (!(w > 6 && h > 6)) return false; return open({ mode: r.mode, image: r.img.crop({ x: Math.round(x * r.k), y: Math.round(y * r.k), width: Math.round(w * r.k), height: Math.round(h * r.k) }).toDataURL() }); } }
    return null;
  }
  return {
    start() { if (cfg.on) { show(); bind(); } }, set, status, handle, open, shoot, wake, picked, stays: () => cfg.on && cfg.stay, get pet() { return pet; }, get bar() { return bar; }, get at() { return at; }, panels, onPick, setMenu, warp, warm, drag,
    mine: (wc) => (alive(pet) && wc === pet.webContents) || (alive(bar) && wc === bar.webContents) || panels.has(wc.id) || !!(region && alive(region.win) && wc === region.win.webContents),
    permit,
    /* 後端重開過（網址、權杖都換了）：角色重新載入，開著的面板收掉 */
    rebase() { for (const p of [...panels.values()]) { clearTimeout(p.gone); clearTimeout(p.leave); if (alive(p.win)) p.win.destroy(); } const job = waiting; waiting = null; if (!cfg.on) return; hide(); tries = 0; if (!hidden) show(); bind(); if (job) open(job); },
    dispose() { waiting = null; clearTimeout(again); stopHook(); clearTimeout(timer); stopMove(); clearTimeout(hidden); hidden = 0; for (const k of Object.keys(keysOk)) { globalShortcut.unregister(keysOk[k]); delete keysOk[k]; } for (const p of [...panels.values()]) { clearTimeout(p.gone); clearTimeout(p.leave); if (alive(p.win)) p.win.destroy(); } for (const w of [pet, bar, region && region.win]) drop(w); menu = over = false; },
  };
}
module.exports = { createSprite, DEFAULT, KEYS };
