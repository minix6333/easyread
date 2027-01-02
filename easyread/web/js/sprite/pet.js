/* 桌面上的精靈：角色、圍成兩圈的工具、放檔案進來、專注計時。另外一種樣子是選字後的工具列（?bar=1）。
   視窗的事（在哪裡、穿不穿透、跳到哪裡）在 electron/sprite.cjs；這裡只回報「看得到的地方在哪」（hits），滑鼠到了那裡才收得到點擊。
   畫面在 stage.js（傳送門、觸手、星球、星星，WebGL），角色是匯入的素材（puppet.js）或原本的 Kelvin（kelvin.js），介面一樣。
   這裡的按鈕是透明的：位置和舞台上的星球對齊，負責點、鍵盤和朗讀軟體。沒有 WebGL 就自己顯示成一般的圓鈕（.flat）。 */
(function (PR) {
  "use strict";
  const $ = (s) => document.querySelector(s), t = PR.t, D = window.foliSprite, esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const call = (a, x) => (D ? D.call(a, x) : Promise.resolve(null)), calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let cfg = {}, token = "", info = {};
  const fresh = async () => { const d = await fetch("/api/sprite").then((r) => r.json()).catch(() => null), was = token; if (d) info = d; token = (d && d.token) || token; return token !== was; };
  const api = async (path, body, raw, again) => { const r = await fetch(path, { method: "POST", headers: { "X-Token": token, "Content-Type": raw || "application/json" }, body: raw ? body : JSON.stringify(body || {}) }), d = await r.json().catch(() => ({})); if (r.status === 403 && !again && (await fresh())) return api(path, body, raw, true); if (!r.ok) throw new Error(d.error || r.status); return d; };  // 後端重開過權杖會換：拿新的再送一次

  /* ========== 選字後的工具列 ========== */
  function barPage() {
    const el = $("#bar"); el.hidden = false; document.body.classList.add("bar"); let text = "", shut = 0;
    const show = (s) => { clearTimeout(shut); shut = setTimeout(() => call("off"), 7000); text = s; const k = PR.spKind(s), set = PR.spTools(k).main.filter((x) => x !== "find").slice(0, 5); el.innerHTML = set.concat("more").map((x, i) => '<button type="button" class="lb-orb hv" data-k="' + x + '" style="--i:' + i + ";" + PR.spVars(x) + '" title="' + esc(x === "more" ? t("更多") : PR.spName(x)) + '">' + PR.spIco(x) + "</button>").join(""); el.classList.remove("in"); void el.offsetWidth; el.classList.add("in"); };
    el.addEventListener("pointerenter", () => clearTimeout(shut)); el.addEventListener("pointerleave", () => { shut = setTimeout(() => call("off"), 2600); });
    el.addEventListener("click", (e) => { const b = e.target.closest("[data-k]"); if (b) call("open", { mode: b.dataset.k === "more" ? "pick" : b.dataset.k, text, how: "selection" }); });
    if (D) D.on((m) => { if (m.k === "bar") show(m.text); }); PR._bar = show;
  }
  if (/[?&]bar=1/.test(location.search)) { barPage(); return; }

  /* ========== 角色和舞台 ========== */
  const W = 440, H = 390, CX = 220, CY = 290, IN = 116, OUT = 178, R1 = 25.5, R2 = 23.5;  // 和 electron/sprite-body.cjs 的 PET 一樣大；上面留的空間給選單往上提（底下不夠放的時候）
  const pet = $("#pet"), host = $("#kelvin"), ring = $("#ring"), tag = $("#tape"); pet.hidden = false;
  let st = PR.Stage ? PR.Stage($("#stage"), { w: W, h: H, cx: CX, cy: CY, onlost: () => { if (performance.now() > 8000) location.reload(); else { st = null; pet.classList.add("flat"); dress(true); } } }) : null; if (!st) pet.classList.add("flat");
  const NO = new Proxy({}, { get: (_o, n) => (n === "state" ? "idle" : () => {}) });  // 角色還沒準備好：叫什麼都沒事
  let k = NO, kind = "", custom = null; const S = { open: false, more: false, text: "", how: "none", kind: "none", edge: "", over: false, drag: null, mood: "idle", timer: null, asleep: false, keys: [], up: 0, far: false, busy: false, in: false };
  const kk = (m, ...a) => { const f = k[m]; if (typeof f === "function") f.apply(k, a); }, pack = () => kind === "pack";

  /* ---------- 看得到的地方（選單往上提的時候跟著提） ---------- */
  function hits() {
    const r = [], big = S.open && pack(); if (S.edge && !S.open) r.push({ x: S.edge === "l" ? CX - 12 : CX - 90, y: CY - 62, w: 102, h: 122 }); else r.push(big ? { x: CX - 42, y: CY - 64, w: 84, h: 128 } : pack() ? { x: CX - 22, y: CY - 46, w: 44, h: 92 } : { x: CX - 42, y: CY - 78, w: 84, h: 122 });
    if (S.open) { for (const h of r) h.y -= S.up; for (const b of ring.querySelectorAll("button")) r.push({ x: +b.dataset.x, y: +b.dataset.y - S.up, r: 30 }); r.push({ x: CX, y: CY - 8 - S.up, r: (S.more ? OUT : IN) + 28 }); } call("hits", r);
  }

  /* ---------- 角色頭上那張標籤：工具的名字、選取的字、倒數 ---------- */
  let tagT = 0; const say = (s, ms, cls) => { clearTimeout(tagT); if (s) tag.textContent = s; tag.className = (s ? "on " : "") + (cls || ""); if (s && ms) tagT = setTimeout(() => say(rest(), 0, S.timer ? "clock" : ""), ms); };
  const rest = () => (S.timer ? mmss(S.timer.left / 1000) : ""), quote = $("#quote"), cite = (s) => { s = String(s || "").replace(/\s+/g, " ").trim(); if (s) quote.textContent = s; quote.classList.toggle("on", !!s); };  // 選取的那段字放在門的下面，不擋工具

  /* ---------- 工具圍成兩圈：觸手從門裡一顆一顆遞出來；「更多」再遞一圈 ---------- */
  const ids = (a) => a.map((x) => "u:" + x.id);
  /* 外圈最多十一顆：自訂指令多的時候，先讓選了字比較用不到的那幾個；精靈設定一定留著（其他的在面板的全部工具裡） */
  const fitIn = (mine, more) => { const cut = ["timer", "history", "home", "shot", "find", "check", "formal", "short", "reply", "sheet", "translate"]; more = more.slice(); while (mine.length + more.length > 11 && cut.length) { const i = more.indexOf(cut.shift()); if (i >= 0) more.splice(i, 1); } return mine.slice(0, 11 - more.length).concat(more); };
  function place(keys, out, wait) { const R = out ? OUT : IN; return keys.map((key, i) => { const [dx, dy] = PR.stageMath.spot(i, keys.length, R, out ? 21 : S.timing ? 42 : 30); return { id: key, x: CX + dx, y: CY + dy, r: out ? R2 : R1, ring: out ? 1 : 0, disc: PR.spDisc(key), delay: wait + i * (out ? 0.014 : 0.02) }; }); }
  const ico = (key) => { const mine = (cfg.tools || []).find((x) => "u:" + x.id === key); return mine ? mine.icon : key === "untimer" ? "stop" : key === "resume" ? (S.timer && S.timer.stop ? "play" : "pause") : PR.spIcons2[key] || key; };
  function draw(first) {
    let inner, outer = [];
    if (S.timing) inner = [5, 15, 25, 45, 60].map((n) => "t:" + n);
    else if (S.timer && !S.text && !S.more) inner = ["resume", "untimer", "ask", "shot", "cards", "more"];
    else { const set = PR.spTools(S.kind); if (S.clip && !S.text) set.main.unshift("paste"); const mine = S.text ? ids(cfg.tools || []) : []; inner = set.main.slice(0, 7).concat(set.more.length || mine.length ? ["more"] : []); outer = S.more ? fitIn(mine, set.main.slice(7).concat(set.more)) : []; }
    S.first = S.text && !S.timing ? PR.spFirst(S.kind) : ""; const a = place(inner, false, first ? (pack() ? 0.17 : 0.06) : 0), b = place(outer, true, 0.02), all = a.concat(b);
    ring.innerHTML = all.map((o) => { const n = /^t:/.test(o.id) ? o.id.slice(2) : "", name = n ? t("{n} 分鐘", { n }) : o.id === "untimer" ? t("停止計時") : o.id === "resume" ? (S.timer.stop ? t("繼續計時") : t("暫停計時")) : PR.spName(o.id, cfg.tools); return '<button type="button" role="menuitem" data-k="' + esc(o.id) + '" data-x="' + o.x.toFixed(1) + '" data-y="' + o.y.toFixed(1) + '" aria-label="' + esc(name) + '" class="' + (o.ring ? "o" : "") + (o.id === S.first ? " first" : "") + (n ? " num" : "") + '" style="left:' + o.x.toFixed(1) + "px;top:" + o.y.toFixed(1) + "px;" + PR.spVars(o.id) + ";--d:" + Math.round(o.delay * 1000) + 'ms">' + (n ? "<b>" + n + "</b>" : st ? "" : PR.spIcon(ico(o.id))) + "</button>"; }).join("");
    if (st) st.orbs(all.map((o) => Object.assign(o, { icon: /^t:/.test(o.id) ? "timer" : ico(o.id), arc: /^t:/.test(o.id) ? Math.min(0.999, +o.id.slice(2) / 60) : 0, lit: o.id === S.first || (o.id === "more" && S.more), dim: S.more && !o.ring && o.id !== "more" }))); hits();
  }
  async function open(p) {
    S.more = S.timing = false; S.text = (p && p.text) || ""; S.how = (p && p.how) || "none"; S.clip = !!(p && p.clip); S.kind = PR.spKind(S.text); const first = !S.open; S.open = true; if (first && !S.in) { await enter(); if (!S.open) { if (st) st.portal(false); return; } } pet.classList.add("open");  // 等的時候又被關掉：不打開了
    kk("mood", "idle"); if (first) kk("open", true); if (st && !pack()) st.portal(true); draw(first); if (!pack()) kk("hold", S.text ? "lens" : "");
    cite(S.text || (S.timer ? "" : p && p.trusted === false ? t("複製文字後再按一次") : t("未選取文字"))); say(rest(), 0, S.timer ? "clock" : ""); if (S.text) api("/api/sprite/act", { op: "warm" }).catch(() => 0);
    if (first && !S.over) later(S.far ? 5000 : 2200);  // 打開的途中滑鼠就走了：一樣會自己收起來
  }
  function close(pop) {
    if (!S.open) return; S.open = S.more = S.timing = false; clearTimeout(S.leave); pet.classList.remove("open"); cite(""); say(rest(), 0, S.timer ? "clock" : ""); if (st) { st.clear(pop ? pop.dataset.k : ""); if (!pack()) st.portal(false); } kk("hold", ""); kk("open", false);
    ring.querySelectorAll("button").forEach((b) => b.classList.add(pop === b ? "burst" : "gone")); setTimeout(() => { if (!S.open) ring.innerHTML = ""; }, 230); hits(); leave();
  }
  /* 打開：先看放不放得下（call menu）。底下不夠就整個往上提；左右不夠就先被門吸進去，視窗趁畫面空著搬過去，再從那邊的門出來 */
  const lift = (n) => { S.up = n; pet.style.setProperty("--up", n + "px"); if (st) st.lift(n); };
  const suck = (on) => { if (pack() && st) return st.suck(on); const a = host.animate([{ transform: "none" }, { transform: "scale(.02) rotate(230deg)" }], { duration: calm ? 1 : 150, easing: "cubic-bezier(.5,0,.9,.5)", direction: on ? "normal" : "reverse", fill: "forwards" }); return a.finished.then(() => { if (!on) host.getAnimations().forEach((x) => x.cancel()); }, () => 0); };
  const held = () => !!(S.drag && S.drag.on), shutGate = async () => { if (st) { st.portal(false, "fast"); await st.gone(); } };  // 門先在原地關上，視窗才搬：不會看到門跳過去
  async function enter() { S.in = true; const m = (await call("menu", true)) || {}; if (m.warp && !held()) { S.far = true; if (st) st.portal(true); await suck(true); await shutGate(); if (!held()) await call("warp", true); if (st) st.portal(true); suck(false); } else { lift(held() ? 0 : m.lift || 0); if (st) st.portal(true); } }
  async function leave() { const m = (await call("menu", false)) || {}; if (S.open || S.busy) return; S.in = false; const far = (m.warp || S.far) && !held(); S.far = false; if (far) { S.busy = true; if (st) st.portal(true, "quiet"); await suck(true); await shutGate(); if (!held()) await call("warp", false); if (st) st.portal(true, "quiet"); await suck(false); if (st && !S.open) st.portal(false); S.busy = false; } lift(0); hits(); }
  async function toggle() { if (S.open) return close(); if (S.timer && !S.hungry) return pauseTimer(); if (S.busy) return; S.busy = true; kk("hop"); const pick = call("pick"); await enter(); const p = await pick; S.busy = false; if (held()) return drop_(); open(p); }
  const drop_ = () => { if (st) st.portal(false); leave(); };  // 選單還沒出來就被抓著拖走：不打開了

  const over = (e) => e.target.closest && e.target.closest("#ring button"); let tip = 0;
  ring.addEventListener("pointerover", (e) => { const b = over(e); if (!b) return; if (st) st.hover(b.dataset.k); clearTimeout(tip); const go_ = () => say(b.getAttribute("aria-label"), 0, "name"); if (tag.classList.contains("name")) go_(); else tip = setTimeout(go_, 90); });
  ring.addEventListener("pointerout", (e) => { if (e.relatedTarget && e.relatedTarget.closest && e.relatedTarget.closest("#ring button")) return; clearTimeout(tip); if (st) st.hover(""); say(rest(), 0, S.timer ? "clock" : ""); });
  ring.addEventListener("pointermove", (e) => { if (st) st.point(e.clientX, e.clientY); }); ring.addEventListener("pointerleave", () => { if (st) st.point(-999, -999); });
  ring.addEventListener("pointerdown", (e) => { const b = over(e); if (b && st) st.press(b.dataset.k); }); addEventListener("pointerup", () => { if (st) st.press(""); });
  ring.addEventListener("click", (e) => { const b = over(e); if (b) go(b.dataset.k, b); });
  async function go(key, b) {
    if (key === "more") { S.more = !S.more; kk("hop"); return draw(); }
    if (key === "paste") { const s = await call("clip-text"); return s ? (kk("hop"), open({ text: s, how: "clipboard" })) : say(t("剪貼簿沒有文字"), 2200, "bad"); }
    if (key === "timer") { S.more = false; S.timing = true; cite(t("專注計時")); clearTimeout(tip); say(""); return draw(); }  // 標題放在門的下面：放在頭上會蓋到正上方那一顆
    if (/^t:/.test(key)) { close(b); return startTimer(+key.slice(2)); } if (key === "resume") { close(b); return pauseTimer(); } if (key === "untimer") { close(b); return stopTimer(true); }
    close(b);
    if (key === "shot") { kk("hold", "lens"); setTimeout(() => kk("hold", ""), 1500); return call("shot"); } if (key === "home") return call("main", ""); if (key === "gear") return call("main", "sprite"); if (key === "hide") return call("nap", 60); if (key === "quit") return call("quit");
    if (key === "cards") return call("open", { mode: "cards" });
    if (key === "sheet") { if (!S.text) return call("main", "sheet"); try { await api("/api/sprite/act", { op: "sheet", text: S.text }); kk("mood", "love", 1100); note(t("已存成快速記事")); } catch (x) { fail(x); } return; }
    call("open", { mode: key, text: S.text, how: S.how });
  }
  const note = (s) => say(s, 2200), fail = (x) => { kk("mood", "oops", 1800); say(x.message || String(x), 3200, "bad"); };

  /* ---------- 滑鼠：點、拖、丟 ---------- */
  host.addEventListener("pointerdown", (e) => { if (e.button === 2) return; host.setPointerCapture(e.pointerId); S.drag = { x: e.screenX, y: e.screenY, on: false, lx: e.screenX, ly: e.screenY }; if (st && pack()) st.squash(1.5); });
  host.addEventListener("pointermove", (e) => {
    const d = S.drag; if (!d) return; if (!d.on) { if (Math.hypot(e.screenX - d.x, e.screenY - d.y) < 5) return; d.on = true; close(); call("drag", "start"); pet.classList.add("held"); if (pack()) kk("grab", true); else kk("mood", "wow"); }
    const dx = e.screenX - d.lx, now = performance.now(); call("drag", "move"); kk("shove", dx, e.screenY - d.ly); d.lx = e.screenX; d.ly = e.screenY;
    if (Math.abs(dx) > 5 && Math.sign(dx) !== d.dir) { d.dir = Math.sign(dx); d.turns = (d.turns || []).filter((x) => now - x < 1300).concat(now); if (d.turns.length > 3) kk("fizz", d.turns.length / 9); if (d.turns.length > 8) { d.turns = []; kk("fizz", 0); kk("pop"); S.dizzy = true; if (!pack()) kk("mood", "dizzy", 2600); } }  // 搖太多下：冒泡，放下來之後頭暈
  });
  const up = () => { const d = S.drag; S.drag = null; if (!d) return; if (!d.on) return toggle(); kk("fizz", 0); pet.classList.remove("held"); call("drag", "end"); kk("grab", false); if (S.dizzy && pack()) kk("mood", "dizzy", 2400); else if (k.state !== "dizzy") kk("mood", S.asleep ? "sleep" : "idle"); S.dizzy = false; kk("land"); };
  host.addEventListener("pointerup", up); host.addEventListener("pointercancel", up);
  host.addEventListener("contextmenu", (e) => { e.preventDefault(); if (S.open) return close(); if (S.busy) return; S.busy = true; kk("hop"); enter().then(() => { S.busy = false; if (held()) return drop_(); open({ text: "" }); }); });
  host.addEventListener("dblclick", () => { close(); call("main", ""); });
  addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });

  /* ---------- 把東西丟給他：PDF 匯入，素材包換角色，圖片、文字打開面板 ---------- */
  addEventListener("dragover", (e) => { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; if (!S.hungry) { S.hungry = true; pet.classList.add("hungry"); if (st) { st.scale(1.14); if (!S.open) st.portal(true); } kk("mood", "wow"); } });
  const full = () => { if (S.hungry) { S.hungry = false; pet.classList.remove("hungry"); if (st) { st.scale(1); if (!S.open) st.portal(false); } kk("mood", "idle"); } }; addEventListener("dragleave", (e) => { if (!e.relatedTarget) full(); });
  addEventListener("drop", async (e) => {
    e.preventDefault(); full(); const f = [...e.dataTransfer.files], text = (e.dataTransfer.getData("text/uri-list") || e.dataTransfer.getData("text/plain") || "").trim(), pdf = f.filter((x) => /pdf$/i.test(x.type) || /\.pdf$/i.test(x.name)), zip = f.find((x) => /\.zip$/i.test(x.name)), img = f.find((x) => /^image\//.test(x.type)); if (st) { st.boom(CX, CY, 80); st.burst(CX, CY, 12, "drop", 1.2); } kk("land");
    try {
      if (pdf.length) { kk("mood", "think"); say(t("匯入中")); let id = ""; for (const x of pdf) { const d = await api("/api/import?translate=0&name=" + encodeURIComponent(x.name), x, "application/pdf"); id = d.id || id; } kk("mood", "done", 1800); note(pdf.length > 1 ? t("已匯入 {n} 份文件", { n: pdf.length }) : t("已加入文獻庫")); if (pdf.length === 1 && id) call("main", "/read/" + id); return; }
      if (zip) { kk("mood", "think"); say(t("匯入中")); await api("/api/sprite/pack", zip, "application/zip"); await call("set", { char: "pack" }); await fresh(); await dress(); kk("mood", "done", 1800); return note(t("已換成新的角色")); }
      if (img) { const r = new FileReader(); r.onload = () => call("open", { mode: "look", image: r.result }); r.readAsDataURL(img.type === "image/png" || img.type === "image/jpeg" || img.type === "image/webp" ? img : await toPng(img)); return; }
      if (text) return call("open", { mode: "pick", text, how: "drop" }); if (f.length) { kk("mood", "oops", 1600); say(t("不支援這個檔案格式"), 2600, "bad"); }
    } catch (x) { fail(x); }
  });
  const toPng = async (f) => { const b = await createImageBitmap(f), c = new OffscreenCanvas(b.width, b.height); c.getContext("2d").drawImage(b, 0, 0); return c.convertToBlob({ type: "image/png" }); };

  /* ---------- 專注計時：點角色暫停、再點繼續；時間用結束的時刻算，電腦睡過也是準的 ---------- */
  const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0"); };
  let lastLv = -1; function startTimer(min) { const total = min * 60000; lastLv = -1; clearInterval(S.timer && S.timer.h); S.timer = { end: Date.now() + total, total, left: total, stop: false, h: setInterval(tickTimer, 500) }; pet.classList.add("timing"); kk("mood", "idle"); tickTimer(); hits(); }
  function tickTimer() { const T = S.timer; if (!T) return; if (!T.stop) T.left = T.end - Date.now(); const lv = Math.round(60 * Math.max(0.06, 0.84 * (T.left / T.total))) / 60; if (lv !== lastLv) kk("level", (lastLv = lv)); const s = mmss(T.left / 1000); if (!S.open && (tag.textContent !== s || !tag.classList.contains("clock")) && !/name|bad/.test(tag.className)) { tag.style.setProperty("--p", clamp(T.left / T.total, 0, 1).toFixed(3)); say(s, 0, "clock" + (T.stop ? " stop" : "")); } if (T.left <= 0) { stopTimer(); kk("mood", "done", 5200); kk("pop"); setTimeout(() => kk("pop"), 1300); say(t("時間到"), 6000); chime(); } }
  function pauseTimer() { const T = S.timer; if (!T) return; T.stop = !T.stop; if (!T.stop) T.end = Date.now() + T.left; kk("mood", T.stop ? "sleep" : "idle"); if (!T.stop) kk("hop"); tag.className = ""; tickTimer(); }
  function stopTimer(ask) { const T = S.timer; if (!T) return; clearInterval(T.h); S.timer = null; pet.classList.remove("timing"); kk("level", null); kk("mood", "idle"); if (ask) say(t("已停止計時"), 1600); }
  function chime() { try { const a = new AudioContext(), g = a.createGain(); g.connect(a.destination); g.gain.value = 0.16; [659.3, 830.6, 987.8].forEach((f, i) => { const o = a.createOscillator(), e = a.createGain(); o.type = "triangle"; o.frequency.value = f; o.connect(e); e.connect(g); const n = a.currentTime + i * 0.17; e.gain.setValueAtTime(0.0001, n); e.gain.exponentialRampToValueAtTime(1, n + 0.02); e.gain.exponentialRampToValueAtTime(0.0001, n + 0.9); o.start(n); o.stop(n + 1); }); setTimeout(() => a.close(), 2200); } catch (_) { /* 沒有聲音裝置 */ } }

  /* ---------- 視窗那邊傳來的 ---------- */
  let talkT = 0, rideT = 0;
  function mood(m) {
    if (m.m === "word") { clearTimeout(talkT); const n = Math.max(2, m.n || 4); let i = 0; const go = () => { kk("mouth", i % 2 ? 0.12 : 0.4 + Math.random() * 0.6); if (++i < n) talkT = setTimeout(go, Math.max(45, Math.min(110, (m.d || 300) / n))); else kk("mouth", 0.08); }; return go(); }
    if (S.timer && !["done", "oops", "love"].includes(m.m)) { if (m.hold != null) kk("hold", m.hold); return; }  // 計時中：不因為面板在忙就換姿勢
    S.mood = m.m; if (m.hold != null) kk("hold", m.hold); kk("mood", m.m, m.ms || 0); if (m.m === "done" && !pack()) kk("pop"); if (m.say) say(m.say, 2400);
  }
  function edge() { if (!st || !pack()) return; const e = S.edge, inn = S.over || S.open; st.move(!e || S.open ? 0 : (e === "l" ? 1 : -1) * (inn ? 34 : 7), 0); st.slant(!e || S.open ? 0 : (e === "l" ? 1 : -1) * (inn ? 0.1 : 0.42)); }  // 靠邊：歪著探出半身；滑鼠過來就站出來
  function on(m) {
    if (m.k === "look") return kk("look", m.x, m.y); if (m.k === "over") { S.over = m.on; pet.classList.toggle("over", m.on); edge(); if (st && pack() && !S.open && !S.drag) st.scale(m.on ? 1.05 : 1); if (m.on && !S.open && !S.drag && S.asleep && !S.timer) kk("mood", "idle"); if (!m.on && S.open) later(); else clearTimeout(S.leave); return; }
    if (m.k === "place") { S.edge = m.edge; pet.dataset.edge = m.edge || ""; edge(); setTimeout(hits, 320); return hits(); } if (m.k === "hop") { kk("hop"); return kk("shove", m.vx, -6); } if (m.k === "land") return kk("land"); if (m.k === "slide") { kk("shove", m.vx, m.vy); if (m.bump > 0.25) { kk("land"); if (st) st.burst(CX, CY, 9, "drop", 0.8); kk("mood", "oops", 700); } return; }
    if (m.k === "picked") { if (!S.open && !S.timer) kk("mood", "wow", 480); return; }
    if (m.k === "ride") { if (!m.on) { cancelAnimationFrame(rideT); rideT = 0; return; } const go = () => { rideT = requestAnimationFrame(go); call("ride"); }; if (!rideT) rideT = requestAnimationFrame(go); return; }
    if (m.k === "mood") return mood(m); if (m.k === "sleep") { S.asleep = m.on; if (!S.open && !S.timer) kk("mood", m.on ? "sleep" : "idle"); return; } if (m.k === "config") return setup(m.cfg);
    if (m.k === "pack") return fresh().then(() => dress(true)); if (m.k === "shut") return close();
  }
  const later = (ms) => { clearTimeout(S.leave); S.leave = setTimeout(() => close(), ms || 1500); };  // 滑鼠離開一會兒：選單自己收起來

  /* ---------- 穿哪一個：匯入的素材、自己的圖、Kelvin ---------- */
  /* worn：穿著哪一個、哪一版（同一種角色但檔案換過，也要重來）；turn：載入到一半又換了，舊的那次就作廢 */
  let turn = 0, worn = ""; async function dress(again) {
    const want = cfg.char === "own" && info.char ? "own" : cfg.char !== "kelvin" && info.pack ? "pack" : "kelvin"; const sig = want + ":" + (want === "pack" ? info.pack.v : want === "own" ? info.v : ""); if (sig === worn && !again) return; const me = ++turn; worn = sig; kind = want; kk("stop"); if (st) st.portal(S.open); pet.className = pet.className.replace(/\bis-\w+/g, "").trim() + " is-" + want; host.innerHTML = ""; custom = null; k = NO;
    if (want === "pack" && !st) k = PR.PuppetFlat(host, info.pack); else if (want === "pack") {
      st.theme(PR.spLook(info.pack)); if (info.pack.portal) { const i = new Image(); i.onload = () => { if (me === turn) st.theme(null, i); }; i.src = info.pack.portal; }
      const p = await PR.Puppet(st, info.pack, { live: () => me === turn }).catch(() => null); if (me !== turn) { if (p) p.stop(); return; } if (p) { k = p; if (S.edge) edge(); if (S.open) kk("open", true); } else { worn = ""; cfg.char = "kelvin"; return dress(); }
    } else { if (st) { st.cast(null); st.theme(PR.spLook(null), null); } k = PR.Kelvin(host); if (want === "own") { custom = document.createElement("img"); custom.id = "own"; custom.alt = ""; custom.draggable = false; host.append(custom); custom.src = "/sprite/char?v=" + (info.v || Date.now()); custom.onerror = () => { pet.classList.remove("is-own"); custom.remove(); custom = null; }; } }
    kk("look", S.lx || 0, S.ly || 0); hits();
  }
  function setup(c) { const was = cfg.char; cfg = c || {}; if (kind && cfg.char !== was) fresh().then(() => dress()); hits(); }
  /* 搬到另一個解析度的螢幕、換大小：角色的貼圖照新的解析度重畫一次 */
  let dpr = devicePixelRatio, dprT = 0; addEventListener("resize", () => { if (devicePixelRatio === dpr) return; clearTimeout(dprT); dprT = setTimeout(() => { dpr = devicePixelRatio; if (pack() && st && !S.drag) dress(true); }, 400); });
  async function start() { if (calm) pet.classList.add("calm"); cfg = (await call("config")) || {}; await fresh(); await dress(); if (D) D.on(on); hits(); call("place"); kk("wave"); PR._pet.ready = true; }
  PR._pet = { S, st, get k() { return k; }, get kind() { return kind; }, get info() { return info; }, open, close, go, startTimer, pauseTimer, on, hits, dress, toggle, ready: false }; start();
})(window.PR = window.PR || {});
